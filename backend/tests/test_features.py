"""Pengujian pipeline fitur, pengukuran warna ROI, kualitas citra, dan deteksi kertas."""

import cv2
import numpy as np
import pytest

from ml.features import (FEATURE_SETS, ROI_INNER_RATIO, color_report, crop_box,
                         delta_e76, feature_vector, hex_to_rgb, inner_roi,
                         measure_roi_color, quality_metrics, rgb_to_lab)
from ml.locate import locate_indicator

PATCH = (80, 60, 240, 180)                       # x, y, w, h pada gambar 400x300


def _bgr(rgb):
    r, g, b = rgb
    return (b, g, r)


def _image(bg_rgb, fg_rgb, rect=PATCH, size=(400, 300)):
    """Gambar dengan warna latar tertentu dan satu persegi warna lain di dalamnya."""
    w, h = size
    img = np.zeros((h, w, 3), np.uint8)
    img[:] = _bgr(bg_rgb)
    if rect is not None:
        x, y, bw, bh = rect
        img[y:y + bh, x:x + bw] = _bgr(fg_rgb)
    return img


# --------------------------------------------------------------------------- #
# Fitur
# --------------------------------------------------------------------------- #
def test_feature_vector_dimensions():
    for name, cols in FEATURE_SETS.items():
        vec = feature_vector((131, 70, 103), name)
        assert vec.shape == (len(cols),)
        assert np.all(np.isfinite(vec))


# --------------------------------------------------------------------------- #
# Warna terdeteksi (bagian 3.1 spec)
# --------------------------------------------------------------------------- #
@pytest.mark.parametrize("rgb", [(194, 24, 91), (30, 136, 229), (46, 158, 91)])
def test_measure_roi_color_accurate_png(rgb):
    """Warna ROI dari piksel nyata harus persis (tanpa kompresi)."""
    roi = _image(rgb, rgb, rect=None, size=(120, 120))
    measured = measure_roi_color(roi)
    assert max(abs(a - b) for a, b in zip(measured, rgb)) <= 6


@pytest.mark.parametrize("rgb", [(194, 24, 91), (30, 136, 229), (46, 158, 91)])
def test_measure_roi_color_accurate_after_jpeg(rgb):
    """Setelah JPEG, selisih tiap kanal tetap <= 6 (kriteria spec 3.1)."""
    roi = _image(rgb, rgb, rect=None, size=(160, 160))
    ok, buf = cv2.imencode(".jpg", roi, [cv2.IMWRITE_JPEG_QUALITY, 85])
    assert ok
    decoded = cv2.imdecode(buf, cv2.IMREAD_COLOR)
    measured = measure_roi_color(decoded)
    assert max(abs(a - b) for a, b in zip(measured, rgb)) <= 6


def test_inner_roi_ignores_edges():
    """Sisi kertas berwarna lain tidak boleh menggeser warna ROI dalam."""
    img = _image((20, 20, 20), (194, 24, 91), rect=PATCH)
    box_img = crop_box(img, (PATCH[0] / 400, PATCH[1] / 300, PATCH[2] / 400, PATCH[3] / 300))
    roi = inner_roi(box_img, ROI_INNER_RATIO)
    measured = measure_roi_color(roi)
    assert max(abs(a - b) for a, b in zip(measured, (194, 24, 91))) <= 6


def test_detected_color_differs_for_different_inputs():
    a = measure_roi_color(_image((194, 24, 91), (194, 24, 91), rect=None))
    b = measure_roi_color(_image((0, 137, 123), (0, 137, 123), rect=None))
    assert color_report(a)["hex"] != color_report(b)["hex"]


def test_color_report_fields():
    rep = color_report((194, 24, 91))
    assert rep["hex"].startswith("#")
    assert rep["rgb"] == [194, 24, 91]
    assert {"h_deg", "s_pct", "v_pct"} <= set(rep["hsv"])
    assert rep["name"] == "merah muda"


def test_delta_e_zero_for_same_color():
    assert delta_e76(rgb_to_lab(131, 70, 103), rgb_to_lab(131, 70, 103)) == 0.0


# --------------------------------------------------------------------------- #
# Kualitas citra
# --------------------------------------------------------------------------- #
def test_quality_metrics_bright_and_dark():
    bright = np.full((50, 50, 3), 200, np.uint8)
    dark = np.full((50, 50, 3), 10, np.uint8)
    assert quality_metrics(bright)["warnings"] == []
    assert quality_metrics(dark)["warnings"]
    assert quality_metrics(dark)["brightness"] < 60


# --------------------------------------------------------------------------- #
# Deteksi kertas indikator
# --------------------------------------------------------------------------- #
@pytest.mark.parametrize("rect", [
    (60, 40, 220, 160), (150, 90, 180, 130), (30, 120, 200, 120),
])
def test_locate_indicator_finds_patch(rect):
    img = _image((128, 128, 128), (194, 24, 91), rect=rect)
    out = locate_indicator(img)
    assert out["found"] is True
    assert out["roi_method"] == "auto"
    bx, by, bw, bh = out["roi_box"]
    cx, cy = bx + bw / 2, by + bh / 2
    ex, ey = (rect[0] + rect[2] / 2) / 400, (rect[1] + rect[3] / 2) / 300
    assert abs(cx - ex) < 0.08 and abs(cy - ey) < 0.08


def test_locate_indicator_absent_on_flat_grey():
    img = _image((128, 128, 128), (128, 128, 128), rect=None)
    out = locate_indicator(img)
    assert out["found"] is False
    assert out["roi_method"] == "fallback"
    assert out["warnings"]


def test_locate_indicator_respects_hint():
    img = _image((128, 128, 128), (194, 24, 91), rect=(120, 80, 160, 120))
    hint = (120 / 400, 80 / 300, 160 / 400, 120 / 300)
    out = locate_indicator(img, hint=hint)
    assert out["found"] is True
    assert out["roi_method"] == "hint"


def test_crop_box_rejects_tiny_area():
    img = _image((128, 128, 128), (194, 24, 91))
    with pytest.raises(ValueError):
        crop_box(img, (0.5, 0.5, 0.001, 0.001))
