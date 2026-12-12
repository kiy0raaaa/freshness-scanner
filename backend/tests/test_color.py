"""Pengujian konversi warna, penamaan warna, dan selisih warna (ml.features)."""

import math

import pytest

from ml.features import (color_name_id, delta_e76, hex_to_rgb, hsv_to_rgb,
                         rgb_to_hex, rgb_to_hsv, rgb_to_lab)


def test_hex_roundtrip():
    for hx in ["#D81B60", "#8A2BE2", "#00897B", "#000000", "#FFFFFF"]:
        assert rgb_to_hex(hex_to_rgb(hx)) == hx


def test_hex_accepts_short_and_bare_forms():
    assert hex_to_rgb("fff") == (255, 255, 255)
    assert hex_to_rgb("D81B60") == (216, 27, 96)


def test_hex_rejects_invalid():
    with pytest.raises(ValueError):
        hex_to_rgb("#12345")


@pytest.mark.parametrize("rgb", [
    (216, 27, 96), (138, 43, 226), (0, 137, 123), (250, 250, 250), (12, 12, 12),
])
def test_hsv_rgb_roundtrip(rgb):
    h, s, v = rgb_to_hsv(*rgb)
    back = hsv_to_rgb(h, s, v)
    assert max(abs(a - b) for a, b in zip(rgb, back)) <= 2


def test_hue_is_degrees():
    """Hue harus dalam derajat 0-360, bukan skala OpenCV 0-179."""
    h, _, _ = rgb_to_hsv(0, 137, 123)
    assert 0 <= h < 360
    assert math.isclose(h, 173.9, abs_tol=1.0)


@pytest.mark.parametrize("hexc,expected", [
    ("#D81B60", "merah muda"),
    ("#8A2BE2", "ungu"),
    ("#00897B", "hijau kebiruan"),
    ("#1E88E5", "biru"),
    ("#2E7D32", "hijau"),
])
def test_color_name_id(hexc, expected):
    h, s, v = rgb_to_hsv(*hex_to_rgb(hexc))
    assert color_name_id(h, s, v) == expected


def test_color_name_grey_scale():
    assert color_name_id(0, 0.0, 1.0) == "putih"
    assert color_name_id(0, 0.0, 0.5) == "abu-abu"
    assert color_name_id(0, 0.196, 0.078) == "hitam"


# Nama warna dari nilai HSV yang tersimpan di backend/model_meta.json
# (reference_colors tiap skala). Fungsi harus memakai saturasi & value, bukan
# hanya hue, sehingga warna pucat disebut "abu-abu <rona>".
@pytest.mark.parametrize("hexc,expected", [
    ("#834667", "ungu kemerahan"),    # skala 5: h 327.5, S 46.6%, V 51.4%
    ("#A3B6BD", "abu-abu kebiruan"),  # skala 3: h 195.0, S 13.8%, V 74.1%
    ("#9BBEC2", "abu-abu kebiruan"),  # skala 1: h 186.9, S 20.1%, V 76.1%
    ("#937E92", "abu-abu keunguan"),  # skala 4 (interpolasi): h 302.9, S 14.3%
    ("#9FBAC0", "abu-abu kebiruan"),  # skala 2 (interpolasi): h 190.2, S 17.0%
])
def test_color_name_meta_reference_values(hexc, expected):
    h, s, v = rgb_to_hsv(*hex_to_rgb(hexc))
    assert color_name_id(h, s, v) == expected


def test_color_name_low_saturation_is_greyish():
    """Saturasi rendah harus menghasilkan 'abu-abu <rona>', apa pun hue-nya."""
    assert color_name_id(200, 0.05, 0.7) == "abu-abu"
    assert color_name_id(210, 0.2, 0.8).startswith("abu-abu")


def test_color_name_uses_value_for_darkness():
    """Value rendah menandakan warna gelap, bukan sekadar hue."""
    assert color_name_id(320, 0.5, 0.1) == "hitam"
    assert color_name_id(0, 0.0, 0.3) == "abu-abu gelap"


def test_delta_e_identity_and_range():
    lab = rgb_to_lab(131, 70, 103)
    assert delta_e76(lab, lab) == 0.0
    assert delta_e76(rgb_to_lab(0, 0, 0), rgb_to_lab(255, 255, 255)) > 50
