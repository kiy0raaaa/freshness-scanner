"""Pengujian Fase 1: warna terukur, validasi crop, deteksi kertas, dan kontrak /api/scan."""

import io
import os
import sys

import cv2
import numpy as np
import pytest
from fastapi.testclient import TestClient

BACKEND_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
if BACKEND_DIR not in sys.path:
    sys.path.insert(0, BACKEND_DIR)

import main  # noqa: E402
from preprocessing import crop_normalized, extract_features, extract_pipeline_artifacts  # noqa: E402


def _hex_to_bgr(hex_color: str):
    cleaned = hex_color.lstrip("#")
    r, g, b = int(cleaned[0:2], 16), int(cleaned[2:4], 16), int(cleaned[4:6], 16)
    return (b, g, r), (r, g, b)


def _make_indicator_image_bytes(paper_hex: str, bg_hex: str = "#EAE6DF", ext: str = ".jpg") -> bytes:
    """Membuat gambar sintetis wadah berlatar bg_hex dengan kertas indikator paper_hex di tengah."""
    paper_bgr, _ = _hex_to_bgr(paper_hex)
    bg_bgr, _ = _hex_to_bgr(bg_hex)
    img = np.full((320, 320, 3), bg_bgr, dtype=np.uint8)
    img[96:224, 96:224] = paper_bgr
    encode_params = [int(cv2.IMWRITE_JPEG_QUALITY), 92] if ext == ".jpg" else []
    ok, buf = cv2.imencode(ext, img, encode_params)
    assert ok
    return buf.tobytes()


@pytest.mark.parametrize(
    "target_hex,bg_hex,expected_name_part",
    [
        ("#D81B60", "#F3ECE2", "merah muda"),
        ("#8A2BE2", "#D7DFD1", "ungu"),
        ("#00897B", "#E8D5C4", "toska"),
        ("#1E88E5", "#F0E9DF", "biru"),
        ("#2E7D32", "#E2DBD0", "hijau"),
    ],
)
def test_detected_color_matches_synthetic_indicator(target_hex, bg_hex, expected_name_part):
    """detected_color.hex harus mendekati warna asli kertas meski terkompresi JPEG dan berlatar lain."""
    raw = _make_indicator_image_bytes(target_hex, bg_hex=bg_hex, ext=".jpg")
    _, target_rgb = _hex_to_bgr(target_hex)

    with TestClient(main.app) as client:
        resp = client.post(
            "/api/scan",
            files={"file": ("sampel.jpg", io.BytesIO(raw), "image/jpeg")},
            data={"crop_x": "0.25", "crop_y": "0.25", "crop_w": "0.50", "crop_h": "0.50"},
        )

    assert resp.status_code == 200
    body = resp.json()
    assert body["success"] is True
    data = body["data"]

    # Swatch utama (color_code & detected_color.hex) harus identik dengan warna terukur, bukan warna statis skala
    assert data["color_code"] == data["detected_color"]["hex"]
    assert data["paper_found"] is True
    assert expected_name_part in data["detected_color"]["name"]

    dr, dg, db = data["detected_color"]["rgb"]
    tr, tg, tb = target_rgb
    dist = float(np.sqrt((dr - tr) ** 2 + (dg - tg) ** 2 + (db - tb) ** 2))
    assert dist < 25.0, f"Warna terdeteksi {data['detected_color']['hex']} terlalu jauh dari {target_hex} (dist={dist:.1f})"

    # reference_color dan metrik kualitas harus tersedia
    assert "hex" in data["reference_color"]
    assert "brightness" in data["quality"]
    assert "glare_ratio" in data["quality"]
    assert isinstance(data["processing_ms"], float)
    assert data["model_version"]


def test_blank_background_flags_paper_not_found_and_lowers_confidence():
    """Kotak kosong tanpa kertas indikator harus menandai paper_found=False dan menurunkan keyakinan."""
    img = np.full((240, 240, 3), (230, 230, 230), dtype=np.uint8)
    ok, buf = cv2.imencode(".jpg", img)
    assert ok

    with TestClient(main.app) as client:
        resp = client.post(
            "/api/scan",
            files={"file": ("kosong.jpg", io.BytesIO(buf.tobytes()), "image/jpeg")},
            data={"crop_x": "0.25", "crop_y": "0.25", "crop_w": "0.50", "crop_h": "0.50", "auto_detect": "true"},
        )

    assert resp.status_code == 200
    data = resp.json()["data"]
    assert data["paper_found"] is False
    assert data["paper_box"] is None
    if "confidence" in data:
        assert data["confidence"] <= 0.45


def test_crop_normalized_and_single_extract_features():
    """crop_normalized menolak area terlalu kecil, dan extract_features tunggal menerima path & ndarray."""
    img = np.full((100, 100, 3), (96, 27, 216), dtype=np.uint8)
    cropped = crop_normalized(img, 0.2, 0.2, 0.5, 0.5)
    assert cropped.shape == (50, 50, 3)

    with pytest.raises(ValueError):
        crop_normalized(img, 0.0, 0.0, 0.05, 0.05)

    feats = extract_features(img, roi_ratio=0.5, crop=(0.2, 0.2, 0.6, 0.6))
    artifacts = extract_pipeline_artifacts(img, roi_ratio=0.5, crop=(0.2, 0.2, 0.6, 0.6))
    assert np.allclose(feats, artifacts["features"])


def test_scan_api_validation_and_missing_model_errors():
    """Kontrak /health dan /api/scan untuk status 200, 400 (input buruk), dan 500 (tanpa model)."""
    raw = _make_indicator_image_bytes("#D81B60", ext=".png")

    with TestClient(main.app) as client:
        h = client.get("/health")
        assert h.status_code == 200
        h_json = h.json()
        assert h_json["status"] == "ok"
        assert h_json["model_loaded"] is True
        assert h_json["model_version"]

        # Format bukan JPEG/PNG -> 400
        r_bad_type = client.post(
            "/api/scan",
            files={"file": ("catatan.txt", io.BytesIO(b"halo"), "text/plain")},
        )
        assert r_bad_type.status_code == 400
        assert r_bad_type.json()["success"] is False

        # Gambar rusak -> 400
        r_corrupt = client.post(
            "/api/scan",
            files={"file": ("rusak.jpg", io.BytesIO(b"not-an-image"), "image/jpeg")},
        )
        assert r_corrupt.status_code == 400
        assert r_corrupt.json()["success"] is False

        # Crop tidak lengkap -> 400
        r_partial_crop = client.post(
            "/api/scan",
            files={"file": ("ok.png", io.BytesIO(raw), "image/png")},
            data={"crop_x": "0.1", "crop_y": "0.1"},
        )
        assert r_partial_crop.status_code == 400
        assert r_partial_crop.json()["success"] is False

        # Crop di luar rentang -> 400
        r_oob_crop = client.post(
            "/api/scan",
            files={"file": ("ok.png", io.BytesIO(raw), "image/png")},
            data={"crop_x": "0.8", "crop_y": "0.8", "crop_w": "0.5", "crop_h": "0.5"},
        )
        assert r_oob_crop.status_code == 400
        assert r_oob_crop.json()["success"] is False

        # Model tidak termuat -> 500
        prev_snap = main.model_manager.get_snapshot()
        prev_state_model = main.state["model"]
        try:
            main.model_manager.clear()
            main.state["model"] = None
            r_no_model = client.post(
                "/api/scan",
                files={"file": ("ok.png", io.BytesIO(raw), "image/png")},
            )
            assert r_no_model.status_code == 500
            assert r_no_model.json()["success"] is False
        finally:
            main.model_manager.set_snapshot(prev_snap)
            main.state["model"] = prev_state_model
