"""Fase 6 - Pengujian penanda cetak ArUco & mode REQUIRE_MARKER (§5.5)."""

import io
import os
import sys

import cv2
import numpy as np
import pytest
from fastapi.testclient import TestClient

BACKEND_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ROOT_DIR = os.path.dirname(BACKEND_DIR)
TOOLS_DIR = os.path.join(ROOT_DIR, "tools")
for p in (BACKEND_DIR, TOOLS_DIR):
    if p not in sys.path:
        sys.path.insert(0, p)

import main  # noqa: E402
from indicator_gate import IndicatorGate, load_calibration  # noqa: E402
from make_marker_sheet import (  # noqa: E402
    CARD_MM,
    WINDOW_MM,
    build_a4_sheet,
    render_single_holder,
    write_a4_pdf,
)

CAL_PATH = os.path.join(BACKEND_DIR, "calibration.json")

PALETTE_BGR = {
    5: (96, 27, 216),
    4: (226, 43, 138),
    3: (229, 136, 30),
    2: (71, 160, 67),
    1: (51, 202, 192),
}


def _make_marker_scene(paper_bgr, skew=True, warm_cast=False) -> np.ndarray:
    """Merender holder ArUco dengan kertas berwarna di jendela tengah, opsional miring & cahaya hangat."""
    holder = render_single_holder(dpi=200)
    hs = holder.shape[0]
    win_px = int(round(WINDOW_MM / CARD_MM * hs))
    w0 = (hs - win_px) // 2
    w1 = w0 + win_px
    holder[w0 + 2:w1 - 2, w0 + 2:w1 - 2] = paper_bgr

    canvas = np.full((hs + 160, hs + 160, 3), (210, 215, 220), dtype=np.uint8)
    canvas[80:80 + hs, 80:80 + hs] = holder

    if skew:
        h, w = canvas.shape[:2]
        src = np.array([[80, 80], [80 + hs, 80], [80 + hs, 80 + hs], [80, 80 + hs]], dtype=np.float32)
        dst = np.array(
            [[110, 95], [80 + hs - 20, 75], [80 + hs + 10, 80 + hs - 15], [70, 80 + hs + 10]],
            dtype=np.float32,
        )
        M = cv2.getPerspectiveTransform(src, dst)
        canvas = cv2.warpPerspective(canvas, M, (w, h), borderValue=(205, 210, 215))

    if warm_cast:
        gain = np.array([0.84, 0.96, 1.06], dtype=np.float32).reshape(1, 1, 3)
        canvas = np.clip(canvas.astype(np.float32) * gain, 0, 255).astype(np.uint8)
    return canvas


def test_make_marker_sheet_generates_a4_png_and_pdf(tmp_path):
    sheet = build_a4_sheet(dpi=150)
    assert sheet.shape[1] > 1000 and sheet.shape[0] > 1500
    pdf_path = tmp_path / "sheet.pdf"
    write_a4_pdf(sheet, str(pdf_path))
    raw_pdf = pdf_path.read_bytes()
    assert raw_pdf.startswith(b"%PDF-1.4")
    assert b"/MediaBox [0 0 595.2756 841.8898]" in raw_pdf


def test_require_marker_rejects_unmarked_colored_square():
    """Saat REQUIRE_MARKER=true, objek biru persegi tanpa penanda ArUco wajib ditolak."""
    gate = IndicatorGate(load_calibration(CAL_PATH))
    img = np.full((320, 320, 3), (226, 232, 235), dtype=np.uint8)
    img[96:224, 96:224] = PALETTE_BGR[3]  # Sampul buku biru tanpa penanda
    res = gate.analyze(img, require_marker=True)
    assert res["accepted"] is False
    assert res["reason"] == "no_paper"
    assert "skala" not in res


@pytest.mark.parametrize("skala", [1, 2, 3, 4, 5])
def test_require_marker_accepts_skewed_and_warm_holder(skala):
    """4 penanda ArUco ID 0-3 mengoreksi perspektif miring & WB cincin putih untuk semua 5 skala."""
    gate = IndicatorGate(load_calibration(CAL_PATH))
    scene = _make_marker_scene(PALETTE_BGR[skala], skew=True, warm_cast=True)
    res = gate.analyze(scene, require_marker=True)
    assert res["accepted"] is True, f"Gagal skala={skala}: {res}"
    assert res["skala"] == skala
    assert res["marker_used"] is True
    assert res["quality"]["wb_ok"] is True


def test_api_scan_respects_require_marker_env(monkeypatch):
    """Env REQUIRE_MARKER=true membuat /api/scan menolak gambar tanpa penanda dan menerima holder ArUco."""
    monkeypatch.setenv("REQUIRE_MARKER", "true")
    plain = np.full((320, 320, 3), (226, 232, 235), dtype=np.uint8)
    plain[96:224, 96:224] = PALETTE_BGR[5]
    ok1, buf1 = cv2.imencode(".png", plain)
    assert ok1

    marked = _make_marker_scene(PALETTE_BGR[5], skew=True)
    ok2, buf2 = cv2.imencode(".png", marked)
    assert ok2

    with TestClient(main.app) as client:
        h = client.get("/health")
        assert h.json()["require_marker"] is True

        r_plain = client.post(
            "/api/scan",
            files={"file": ("plain.png", io.BytesIO(buf1.tobytes()), "image/png")},
        )
        assert r_plain.status_code == 200
        assert r_plain.json()["data"]["accepted"] is False

        r_marked = client.post(
            "/api/scan",
            files={"file": ("marked.png", io.BytesIO(buf2.tobytes()), "image/png")},
        )
        assert r_marked.status_code == 200
        d = r_marked.json()["data"]
        assert d["accepted"] is True
        assert d["skala"] == 5
        assert d["marker_used"] is True
