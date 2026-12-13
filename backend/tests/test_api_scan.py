"""Pengujian kontrak FastAPI Fase 2: /health, /api/calibration, /api/scan, dan penghapusan endpoint lama."""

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
from indicator_gate import clear_cache  # noqa: E402
from predict import predict_freshness  # noqa: E402


def _hex_to_bgr(hex_color: str):
    cleaned = hex_color.lstrip("#")
    r, g, b = int(cleaned[0:2], 16), int(cleaned[2:4], 16), int(cleaned[4:6], 16)
    return (b, g, r), (r, g, b)


def _make_indicator_bytes(paper_hex: str, bg_hex: str = "#EAE6DF", ext: str = ".jpg") -> bytes:
    paper_bgr, _ = _hex_to_bgr(paper_hex)
    bg_bgr, _ = _hex_to_bgr(bg_hex)
    rng = np.random.default_rng(11)
    img = np.full((320, 320, 3), bg_bgr, dtype=np.float32) + rng.normal(0.0, 2.0, (320, 320, 3))
    img[96:224, 96:224] = np.full((128, 128, 3), paper_bgr, dtype=np.float32)
    img = np.clip(img, 0, 255).astype(np.uint8)
    params = [int(cv2.IMWRITE_JPEG_QUALITY), 92] if ext == ".jpg" else []
    ok, buf = cv2.imencode(ext, img, params)
    assert ok
    return buf.tobytes()


@pytest.mark.parametrize(
    "target_hex,expected_skala,expected_color_name",
    [
        ("#D81B60", 5, "merah muda"),
        ("#8A2BE2", 4, "ungu"),
        ("#1E88E5", 3, "biru"),
        ("#00897B", 2, "hijau-kebiruan"),
        ("#43A047", 2, "hijau"),
        ("#C0CA33", 1, "kuning"),
    ],
)
def test_api_scan_accepts_indicator_and_matches_contract(target_hex, expected_skala, expected_color_name):
    """POST /api/scan mengembalikan kontrak baru (§5.2) dengan skala & warna CIELAB akurat."""
    raw = _make_indicator_bytes(target_hex, ext=".jpg")
    with TestClient(main.app) as client:
        resp = client.post(
            "/api/scan",
            files={"file": ("sampel.jpg", io.BytesIO(raw), "image/jpeg")},
        )

    assert resp.status_code == 200
    body = resp.json()
    assert body["success"] is True
    data = body["data"]
    assert data["accepted"] is True
    assert data["reason"] is None
    assert data["skala"] == expected_skala
    assert 1.0 <= data["index"] <= 5.0
    assert data["confidence"] >= 0.35
    assert expected_color_name in data["color"]["name"]
    assert len(data["color"]["rgb"]) == 3
    assert len(data["color"]["lab"]) == 3
    assert "h_deg" in data["color"]
    assert "chroma" in data["color"]
    assert set(["L", "glare", "wb_ok"]).issubset(data["quality"])
    assert set(["x", "y", "w", "h"]).issubset(data["paper_box"])
    assert data["calibration"]["version"]
    assert data["calibration"]["source"]


def test_api_scan_rejects_non_indicator_without_skala():
    """Objek non-indikator mengembalikan HTTP 200 dengan accepted=false dan TANPA skala."""
    img = np.full((240, 240, 3), (225, 225, 225), dtype=np.uint8)
    ok, buf = cv2.imencode(".png", img)
    assert ok

    with TestClient(main.app) as client:
        resp = client.post(
            "/api/scan",
            files={"file": ("dinding.png", io.BytesIO(buf.tobytes()), "image/png")},
        )

    assert resp.status_code == 200
    body = resp.json()
    assert body["success"] is True
    data = body["data"]
    assert data["accepted"] is False
    assert data["reason"] == "no_paper"
    assert "skala" not in data


def test_health_calibration_and_validation_errors():
    """Cek /health, /api/calibration, error 400 input buruk, dan penghapusan endpoint lama."""
    raw = _make_indicator_bytes("#D81B60", ext=".png")

    with TestClient(main.app) as client:
        h = client.get("/health")
        assert h.status_code == 200
        hj = h.json()
        assert hj["status"] == "ok"
        assert hj["calibration_loaded"] is True
        assert hj["calibration_source"]
        assert hj["calibration_version"]

        cal = client.get("/api/calibration")
        assert cal.status_code == 200
        cj = cal.json()
        assert cj["success"] is True
        assert "ladder" in cj["data"]
        assert "boundaries" in cj["data"]
        assert "thresholds" in cj["data"]
        assert "classes" in cj["data"]

        # Format bukan JPEG/PNG -> 400
        r_bad = client.post("/api/scan", files={"file": ("note.txt", io.BytesIO(b"hi"), "text/plain")})
        assert r_bad.status_code == 400
        assert r_bad.json()["success"] is False

        # File gambar rusak -> 400
        r_corrupt = client.post("/api/scan", files={"file": ("bad.jpg", io.BytesIO(b"not-img"), "image/jpeg")})
        assert r_corrupt.status_code == 400
        assert r_corrupt.json()["success"] is False

        # Crop tidak lengkap -> 400
        r_partial = client.post(
            "/api/scan",
            files={"file": ("ok.png", io.BytesIO(raw), "image/png")},
            data={"crop_x": "0.1", "crop_y": "0.1"},
        )
        assert r_partial.status_code == 400

        # Crop di luar rentang -> 400
        r_oob = client.post(
            "/api/scan",
            files={"file": ("ok.png", io.BytesIO(raw), "image/png")},
            data={"crop_x": "0.8", "crop_y": "0.8", "crop_w": "0.5", "crop_h": "0.5"},
        )
        assert r_oob.status_code == 400

        # Endpoint lama (§5.4) sudah dihapus -> 404
        assert client.get("/api/dataset/stats").status_code == 404
        assert client.post("/api/train").status_code == 404
        assert client.get("/api/models").status_code == 404


def test_missing_or_corrupt_calibration_does_not_crash(tmp_path, monkeypatch):
    """calibration.json hilang atau rusak -> /health calibration_loaded=false; /api/scan 500."""
    raw = _make_indicator_bytes("#D81B60", ext=".png")
    missing_path = str(tmp_path / "missing_cal.json")
    corrupt_path = tmp_path / "corrupt_cal.json"
    corrupt_path.write_text("{not valid json", encoding="utf-8")

    try:
        for bad_path in (missing_path, str(corrupt_path)):
            clear_cache()
            monkeypatch.setattr(main, "CALIBRATION_PATH", bad_path)
            with TestClient(main.app) as client:
                h = client.get("/health")
                assert h.status_code == 200
                assert h.json()["calibration_loaded"] is False
                assert h.json()["calibration_source"] is None

                c = client.get("/api/calibration")
                assert c.status_code == 500
                assert c.json()["success"] is False

                s = client.post("/api/scan", files={"file": ("ok.png", io.BytesIO(raw), "image/png")})
                assert s.status_code == 500
                assert s.json()["success"] is False
    finally:
        clear_cache()


def test_predict_cli_helper(tmp_path):
    """predict.py CLI helper bekerja langsung dengan IndicatorGate tanpa joblib."""
    img_path = tmp_path / "indikator.png"
    img_path.write_bytes(_make_indicator_bytes("#1E88E5", ext=".png"))
    res = predict_freshness(str(img_path))
    assert res["accepted"] is True
    assert res["skala"] == 3
