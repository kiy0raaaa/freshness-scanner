import csv
import json
import os
import numpy as np
import pytest
from sklearn.ensemble import RandomForestClassifier
from sklearn.model_selection import StratifiedKFold, cross_val_score
from sklearn.neighbors import KNeighborsClassifier

from backend.indicator_gate import (
    IndicatorGate,
    V8_DATASET_PATH,
    V8DomainModel,
    analyze_patches,
    bgr_to_lab,
    get_v8_model,
)


@pytest.fixture(scope="module")
def v8_model():
    return get_v8_model()


@pytest.fixture(scope="module")
def gate():
    cal_path = os.path.join(os.path.dirname(__file__), "..", "calibration.json")
    with open(cal_path, encoding="utf-8") as f:
        cal = json.load(f)
    return IndicatorGate(cal)


def test_1_synthetic_103612_passes_and_predicts_segar(gate):
    """Kriteria 1: Foto uji (1659x2212, kertas 119,80,71 di atas tutup+kayu+barcode) lolos & Segar."""
    img = np.full((2212, 1659, 3), (36, 82, 130), dtype=np.uint8)  # kayu BGR
    img[900:1480, 320:1000] = (120, 137, 153)  # tutup plastik
    img[960:1400, 375:940] = (71, 80, 119)  # kertas RGB 119,80,71
    for x in range(50, 1450, 20):
        img[1450:1700, x : x + 10] = (20, 20, 20)
        img[1450:1700, x + 10 : x + 20] = (240, 240, 240)

    res = gate.analyze(img)
    assert res["accepted"] is True, f"Expected accepted=True, got {res}"
    assert res["label"] == "Segar"

    # Cek >= 90% patch area kertas tidak OOD
    paper_crop = img[960:1400, 375:940]
    patch_res = analyze_patches(paper_crop, get_v8_model())
    assert patch_res["accepted"] is True
    assert patch_res["patch_stats"]["in_domain_ratio"] >= 0.90


def test_2_all_v8_rows_not_ood(v8_model):
    """Kriteria 2: Semua 3.995 baris v8 tidak ada yang ditandai OOD."""
    with open(V8_DATASET_PATH, newline="", encoding="utf-8") as f:
        rows = list(csv.DictReader(f))
    assert len(rows) == 3995

    ood_rows = []
    for i, r in enumerate(rows):
        is_ood, dist, reason = v8_model.check_ood(
            float(r["L_star"]),
            float(r["a_star"]),
            float(r["b_star"]),
            float(r["S_norm"]),
        )
        if is_ood:
            ood_rows.append((i, dist, reason))
    assert len(ood_rows) == 0, f"Found OOD rows in v8: {ood_rows[:5]}"


def test_3_synthetic_in_domain_passes(v8_model):
    """Kriteria 3: Sintetis in-domain (kertas di kayu, klaster bergelembung, alas putih) lolos."""
    # 1) Kertas di kayu RGB 119,80,71
    p1 = np.full((80, 80, 3), (71, 80, 119), dtype=np.uint8)
    assert analyze_patches(p1, v8_model)["accepted"] is True

    # 2) Klaster bergelembung di kayu RGB 114-136, 76-108, 66-96
    rng = np.random.default_rng(42)
    r_ch = rng.integers(114, 137, size=(80, 80), dtype=np.uint8)
    g_ch = rng.integers(76, 109, size=(80, 80), dtype=np.uint8)
    b_ch = rng.integers(66, 97, size=(80, 80), dtype=np.uint8)
    p2 = np.stack([b_ch, g_ch, r_ch], axis=-1)
    assert analyze_patches(p2, v8_model)["accepted"] is True

    # 3) Kertas di alas putih (S ~9-14%, C* ~7-9.2), mis. RGB 225, 205, 208
    p3 = np.full((80, 80, 3), (208, 205, 225), dtype=np.uint8)
    lab3 = bgr_to_lab(p3[:1, :1])[0, 0]
    c3 = float(np.hypot(lab3[1], lab3[2]))
    assert 6.5 <= c3 <= 10.0
    assert analyze_patches(p3, v8_model)["accepted"] is True


def test_4_background_and_barcode_rejected(v8_model):
    """Kriteria 4: Kayu murni 130,82,36; tutup plastik 153,137,120; barcode hitam/putih/abu ditolak."""
    wood = np.full((80, 80, 3), (36, 82, 130), dtype=np.uint8)
    assert analyze_patches(wood, v8_model)["accepted"] is False

    lid = np.full((80, 80, 3), (120, 137, 153), dtype=np.uint8)
    assert analyze_patches(lid, v8_model)["accepted"] is False

    barcode = np.full((80, 80, 3), (20, 20, 20), dtype=np.uint8)
    barcode[:, 40:] = (240, 240, 240)
    assert analyze_patches(barcode, v8_model)["accepted"] is False

    gray = np.full((80, 80, 3), (128, 128, 128), dtype=np.uint8)
    assert analyze_patches(gray, v8_model)["accepted"] is False


def test_5_cv_accuracy_preserved(v8_model):
    """Kriteria 5: Akurasi RF/k-NN tidak turun > 0.5 poin dari 97.73% / 95.30%."""
    cv = StratifiedKFold(n_splits=5, shuffle=True, random_state=42)
    rf_acc = cross_val_score(
        RandomForestClassifier(n_estimators=100, random_state=42),
        v8_model.X_train,
        v8_model.y_train,
        cv=cv,
    ).mean()
    knn_acc = cross_val_score(
        KNeighborsClassifier(n_neighbors=5),
        v8_model.X_train,
        v8_model.y_train,
        cv=cv,
    ).mean()
    assert rf_acc * 100 >= 97.73 - 0.5
    assert knn_acc * 100 >= 95.30 - 0.5


def test_6_non_segar_h_le_18_or_ge_320_never_predicted_segar(v8_model):
    """Lindungi 22 baris non-Segar pada H <= 18 atau >= 320 agar tidak pernah jadi Segar."""
    with open(V8_DATASET_PATH, newline="", encoding="utf-8") as f:
        rows = list(csv.DictReader(f))

    non_segar_red = [
        r for r in rows
        if r["label_kesegaran"] != "Segar"
        and (float(r["H_deg"]) <= 18.0 or float(r["H_deg"]) >= 320.0)
    ]
    assert len(non_segar_red) == 22

    for r in non_segar_red:
        pred = v8_model.predict(
            float(r["R"]), float(r["G"]), float(r["B"]),
            float(r["L_star"]), float(r["a_star"]), float(r["b_star"]),
            float(r["H_deg"]), float(r["S_norm"]), float(r["V_norm"]),
        )
        assert pred["label"] != "Segar", f"Non-Segar sample {r['sample_id']} misclassified as Segar: {pred}"


def test_7_explicit_crop_roi_used_by_backend(gate):
    """ROI eksplisit (crop_x, crop_y, crop_w, crop_h) dipakai backend & paper_box akurat."""
    img = np.full((1000, 1000, 3), (36, 82, 130), dtype=np.uint8)  # kayu
    img[400:600, 400:600] = (71, 80, 119)  # kertas Segar di tengah
    res = gate.analyze(img, crop=(0.4, 0.4, 0.2, 0.2))
    assert res["accepted"] is True
    assert res["label"] == "Segar"
    assert res["paper_box"] == {"x": 0.4, "y": 0.4, "w": 0.2, "h": 0.2}


def test_8_api_scan_with_crop_returns_segar():
    """Integrasi FastAPI /api/scan dengan crop_x..crop_h meneruskan keyword crop= dengan benar."""
    import io
    import cv2
    from fastapi.testclient import TestClient
    import backend.main as main

    img = np.full((1000, 1000, 3), (36, 82, 130), dtype=np.uint8)
    img[400:600, 400:600] = (71, 80, 119)
    ok, buf = cv2.imencode(".jpg", img)
    assert ok

    with TestClient(main.app) as client:
        r = client.post(
            "/api/scan",
            files={"file": ("test.jpg", io.BytesIO(buf.tobytes()), "image/jpeg")},
            data={"crop_x": "0.4", "crop_y": "0.4", "crop_w": "0.2", "crop_h": "0.2"},
        )
    assert r.status_code == 200
    body = r.json()["data"]
    assert body["accepted"] is True
    assert body["label"] == "Segar"


def test_9_reject_skin_hair_and_clothes_on_explicit_crop(gate):
    """Kulit tangan, rambut gelap, dan baju abu/hitam pada crop eksplisit tetap ditolak."""
    # Kulit (BGR)
    skin = np.full((300, 300, 3), (128, 158, 204), dtype=np.uint8)
    assert gate.analyze(skin, crop=(0.2, 0.2, 0.6, 0.6))["accepted"] is False

    # Rambut gelap (BGR)
    hair = np.full((300, 300, 3), (25, 22, 20), dtype=np.uint8)
    assert gate.analyze(hair, crop=(0.2, 0.2, 0.6, 0.6))["accepted"] is False

    # Baju abu-abu (BGR)
    shirt = np.full((300, 300, 3), (140, 140, 140), dtype=np.uint8)
    assert gate.analyze(shirt, crop=(0.2, 0.2, 0.6, 0.6))["accepted"] is False


def test_10_purple_shades_map_to_scale_4_and_blue_to_scale_3(gate):
    """Kertas ungu (pucat, sedang, pekat) -> skala 4/5 Cukup Segar; biru dominan -> skala 3/5."""
    for bgr in [
        (165, 90, 138),   # ungu sedang (RGB 138,90,165)
        (195, 145, 175),  # ungu pucat  (RGB 175,145,195)
        (125, 50, 105),   # ungu pekat  (RGB 105,50,125)
    ]:
        img = np.full((300, 300, 3), bgr, dtype=np.uint8)
        res = gate.analyze(img, crop=(0.2, 0.2, 0.6, 0.6))
        assert res["accepted"] is True
        assert res["skala"] == 4, f"Expected skala 4 (Ungu) for BGR {bgr}, got {res}"

    # Biru dominan (RGB 80, 130, 200 -> BGR 200, 130, 80)
    blue = np.full((300, 300, 3), (200, 130, 80), dtype=np.uint8)
    res_b = gate.analyze(blue, crop=(0.2, 0.2, 0.6, 0.6))
    assert res_b["accepted"] is True
    assert res_b["skala"] == 3
