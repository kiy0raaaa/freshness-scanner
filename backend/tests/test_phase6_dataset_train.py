"""Pengujian Fase 5 & 6: endpoint dataset, carousel samples, training berversi, class_profiles, dan hot reload atomik."""

from concurrent.futures import ThreadPoolExecutor
import io
import json
import os
import shutil
import sys
import time

import cv2
import numpy as np
import pytest
from fastapi.testclient import TestClient

BACKEND_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
if BACKEND_DIR not in sys.path:
    sys.path.insert(0, BACKEND_DIR)

import main  # noqa: E402
from dataset_manager import DatasetManager  # noqa: E402
from model_manager import ModelManager  # noqa: E402
from train_model import augment_image, compute_class_profiles, load_dataset_items  # noqa: E402


def _make_colored_jpeg(bgr_color, size=300, paper_ratio=0.5, rng=None) -> bytes:
    """Membuat foto wadah berlatar netral dengan kertas indikator berwarna di tengah."""
    img = np.full((size, size, 3), (235, 232, 226), dtype=np.uint8)
    side = int(size * paper_ratio)
    start = (size - side) // 2
    patch = np.full((side, side, 3), bgr_color, dtype=np.int16)
    if rng is not None:
        noise = rng.integers(-6, 7, size=(side, side, 3))
        patch = np.clip(patch + noise, 0, 255)
    img[start : start + side, start : start + side] = patch.astype(np.uint8)
    ok, buf = cv2.imencode(".jpg", img, [int(cv2.IMWRITE_JPEG_QUALITY), 92])
    assert ok
    return buf.tobytes()


@pytest.fixture()
def isolated_env(tmp_path):
    """Mengisolasi dataset_manager dan model_manager ke direktori sementara agar dataset asli aman."""
    prev_dm = main.dataset_manager
    prev_mm = main.model_manager
    prev_state_model = main.state["model"]

    dm = DatasetManager(str(tmp_path))
    mm = ModelManager(str(tmp_path), main.MODEL_PATH)
    mm.load_initial()

    main.dataset_manager = dm
    main.model_manager = mm
    main.state["model"] = mm.get_snapshot().model
    try:
        yield tmp_path, dm, mm
    finally:
        main.dataset_manager = prev_dm
        main.model_manager = prev_mm
        main.state["model"] = prev_state_model


def test_augment_preserves_hue():
    """Augmentasi pencahayaan tidak boleh menggeser Hue secara signifikan."""
    bgr_pink = np.full((80, 80, 3), (96, 27, 216), dtype=np.uint8)  # #D81B60
    orig_h = cv2.cvtColor(bgr_pink, cv2.COLOR_BGR2HSV)[:, :, 0].mean()
    for s in range(5):
        aug = augment_image(bgr_pink, seed=s)
        aug_h = cv2.cvtColor(aug, cv2.COLOR_BGR2HSV)[:, :, 0].mean()
        diff = min(abs(aug_h - orig_h), 180.0 - abs(aug_h - orig_h))
        assert diff < 6.0, f"Hue bergeser terlalu jauh ({diff})"


def test_dataset_upload_samples_thumbs_and_security(isolated_env):
    """Upload, thumbnail <=640px dengan Cache-Control, deteksi kotak otomatis, hapus, dan blok traversal."""
    _, _, _ = isolated_env
    large_raw = _make_colored_jpeg((96, 27, 216), size=900)

    with TestClient(main.app) as client:
        # Upload ke Skala 5
        up = client.post(
            "/api/dataset/upload",
            data={"scale": "5"},
            files=[("files", ("segar1.jpg", io.BytesIO(large_raw), "image/jpeg"))],
        )
        assert up.status_code == 200
        info = up.json()["data"]["uploaded"][0]
        assert info["scale"] == 5
        assert info["paper_found"] is True
        assert info["crop"] is not None

        # Koreksi crop manual
        patch = client.patch(
            f"/api/dataset/{info['id']}/crop",
            json={"crop_x": 0.25, "crop_y": 0.25, "crop_w": 0.5, "crop_h": 0.5},
        )
        assert patch.status_code == 200
        assert patch.json()["data"]["crop"]["w"] == 0.5

        # Endpoint samples untuk carousel
        samp = client.get("/api/dataset/samples")
        assert samp.status_code == 200
        assert "max-age=" in samp.headers.get("cache-control", "")
        assert len(samp.json()["5"]) == 1

        # Thumbnail endpoint harus menghasilkan JPEG <= 640px & Cache-Control
        thumb_resp = client.get(info["thumb_url"])
        assert thumb_resp.status_code == 200
        assert "max-age=" in thumb_resp.headers.get("cache-control", "")
        decoded = cv2.imdecode(np.frombuffer(thumb_resp.content, np.uint8), cv2.IMREAD_COLOR)
        assert max(decoded.shape[:2]) <= 640

        # Traversal harus ditolak (400 / 404)
        bad_del = client.delete("/api/dataset/../main.py")
        assert bad_del.status_code in (400, 404)

        # Hapus foto yang valid
        del_resp = client.delete(f"/api/dataset/{info['id']}")
        assert del_resp.status_code == 200
        assert del_resp.json()["data"]["stats"]["total"] == 0


def test_training_insufficient_data_rejected(isolated_env):
    """Dataset kurang dari batas minimal harus ditolak dengan pesan jelas (400)."""
    raw = _make_colored_jpeg((96, 27, 216), size=200)
    with TestClient(main.app) as client:
        client.post(
            "/api/dataset/upload",
            data={"scale": "5"},
            files=[("files", ("satu.jpg", io.BytesIO(raw), "image/jpeg"))],
        )
        resp = client.post("/api/train", json={"roi_ratio": 0.5, "test_size": 0.2, "augment": False})
        assert resp.status_code == 400
        assert resp.json()["success"] is False


def test_training_class_profiles_and_atomic_hot_reload(isolated_env):
    """Pelatihan dataset sintetis menghasilkan versi model + class_profiles, dan hot reload aman di tengah request paralel."""
    tmp_path, dm, mm = isolated_env
    rng = np.random.default_rng(7)

    # Warna berbeda nyata per kelas 1..5 agar model & class_profiles mudah diverifikasi
    # OpenCV BGR: 5=pink (#D81B60), 4=ungu (#8A2BE2), 3=biru (#1E88E5), 2=toska (#00897B), 1=hijau (#2E7D32)
    class_bgr = {
        5: (96, 27, 216),
        4: (226, 43, 138),
        3: (229, 136, 30),
        2: (123, 137, 0),
        1: (50, 125, 46),
    }
    for scale, bgr in class_bgr.items():
        for i in range(6):
            raw = _make_colored_jpeg(bgr, size=240, paper_ratio=0.5, rng=rng)
            dm.save_upload(scale, f"sampel_{i}.jpg", raw, crop=(0.25, 0.25, 0.5, 0.5), auto_detect=False)

    with TestClient(main.app) as client:
        # Mulai pelatihan ulang via API + auto hot reload
        start_resp = client.post(
            "/api/train",
            json={"roi_ratio": 0.5, "test_size": 0.2, "augment": True, "auto_activate": True},
        )
        assert start_resp.status_code == 200
        job_id = start_resp.json()["data"]["job_id"]

        # Poll sampai selesai (maks ~20 detik)
        status_data = None
        for _ in range(135):
            st = client.get(f"/api/train/status/{job_id}")
            assert st.status_code == 200
            status_data = st.json()["data"]
            if status_data["status"] in ("completed", "failed"):
                break
            time.sleep(0.15)

        assert status_data["status"] == "completed", status_data.get("error")
        res = status_data["result"]
        new_version = res["version"]
        assert res["activated"] is True
        assert res["best_model"] in ("Random Forest", "k-NN")

        # Pastikan file versi, model_meta.json, dan class_profiles.json terbuat
        ver_dir = os.path.join(str(tmp_path), "models", new_version)
        assert os.path.isfile(os.path.join(ver_dir, f"{new_version}.pkl"))
        assert os.path.isfile(os.path.join(ver_dir, "model_meta.json"))
        assert os.path.isfile(os.path.join(ver_dir, "class_profiles.json"))

        with open(os.path.join(ver_dir, "model_meta.json"), "r", encoding="utf-8") as f:
            meta = json.load(f)
        assert meta["sklearn_version"]
        assert meta["feature_names"] == ["Mean_Hue", "Mean_Saturation", "Std_Hue", "Std_Saturation"]

        # Pastikan model baru sudah aktif di /health dan reference_color bersumber dari dataset
        h = client.get("/health").json()
        assert h["model_version"] == new_version

        probe_raw = _make_colored_jpeg((96, 27, 216), size=240)
        scan_resp = client.post(
            "/api/scan",
            files={"file": ("uji.jpg", io.BytesIO(probe_raw), "image/jpeg")},
            data={"crop_x": "0.25", "crop_y": "0.25", "crop_w": "0.50", "crop_h": "0.50"},
        )
        assert scan_resp.status_code == 200
        scan_data = scan_resp.json()["data"]
        assert scan_data["model_version"] == new_version
        assert scan_data["reference_color"]["source"] == "dataset"

        # Daftar versi model + rollback ke baseline + hot reload kembali sambil request berjalan paralel
        models_resp = client.get("/api/models").json()["data"]
        version_ids = [m["version"] for m in models_resp["models"]]
        assert new_version in version_ids
        assert "baseline" in version_ids

        def scan_worker(_):
            r = client.post(
                "/api/scan",
                files={"file": ("uji.jpg", io.BytesIO(probe_raw), "image/jpeg")},
                data={"crop_x": "0.25", "crop_y": "0.25", "crop_w": "0.50", "crop_h": "0.50"},
            )
            assert r.status_code == 200
            d = r.json()["data"]
            assert d["model_version"] in ("baseline", new_version)
            return d["model_version"]

        def swap_worker():
            for v in ("baseline", new_version, "baseline", new_version):
                act = client.post(f"/api/models/{v}/activate")
                assert act.status_code == 200
                time.sleep(0.02)

        with ThreadPoolExecutor(max_workers=5) as pool:
            swap_fut = pool.submit(swap_worker)
            scan_futs = [pool.submit(scan_worker, i) for i in range(12)]
            swap_fut.result()
            versions_seen = [f.result() for f in scan_futs]
        assert len(versions_seen) == 12
