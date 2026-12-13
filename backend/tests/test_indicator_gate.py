"""Pengujian gerbang deteksi kertas indikator antosianin (CIELAB D65, §5.1, §5.2, §7)."""

import copy
import os
import sys

import cv2
import numpy as np
import pytest

BACKEND_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
if BACKEND_DIR not in sys.path:
    sys.path.insert(0, BACKEND_DIR)

from indicator_gate import (  # noqa: E402
    IndicatorGate,
    bgr_to_lab,
    lab_hue,
    load_calibration,
    unwrap_hue,
)

CAL_PATH = os.path.join(BACKEND_DIR, "calibration.json")

# Palet default literatur (5 -> 1) dari calibration.json
PALETTE_BGR = {
    5: (96, 27, 216),   # #D81B60 merah muda
    4: (226, 43, 138),  # #8A2BE2 ungu
    3: (229, 136, 30),  # #1E88E5 biru
    2: (71, 160, 67),   # #43A047 hijau
    1: (51, 202, 192),  # #C0CA33 kuning-hijau
}

# 10 tingkat warna kulit skala Monk (RGB -> BGR) dari terang ke gelap
MONK_SKIN_BGR = [
    (228, 236, 246),  # MST-1
    (216, 228, 243),  # MST-2
    (200, 221, 247),  # MST-3
    (178, 207, 234),  # MST-4
    (142, 184, 215),  # MST-5
    (96, 137, 160),   # MST-6
    (73, 104, 130),   # MST-7
    (52, 74, 96),     # MST-8
    (36, 49, 58),     # MST-9
    (26, 32, 41),     # MST-10
]

# 5 variasi pencahayaan (gain B, G, R)
LIGHTING_GAINS = {
    "neutral": (1.00, 1.00, 1.00),
    "warm": (0.82, 0.96, 1.08),
    "cool": (1.08, 0.98, 0.86),
    "bright": (1.15, 1.15, 1.15),
    "dim_ok": (0.88, 0.88, 0.88),
}


def _make_paper_frame(
    paper_bgr,
    bg_bgr=(195, 200, 205),
    lighting=(1.0, 1.0, 1.0),
    size=320,
    noise_seed=7,
    bg_texture=3.0,
):
    rng = np.random.default_rng(noise_seed)
    img = np.full((size, size, 3), bg_bgr, dtype=np.float32)
    # Tambah tekstur halus realistis pada latar agar mencerminkan foto kamera
    img += rng.normal(0.0, bg_texture, size=(size, size, 3))
    s0, s1 = int(size * 0.3), int(size * 0.7)
    patch = np.full((s1 - s0, s1 - s0, 3), paper_bgr, dtype=np.float32)
    patch += rng.normal(0.0, 1.5, size=patch.shape)
    img[s0:s1, s0:s1] = patch

    gain = np.array(lighting, dtype=np.float32).reshape(1, 1, 3)
    img = np.clip(img * gain, 0, 255).astype(np.uint8)
    ok, buf = cv2.imencode(".jpg", img, [int(cv2.IMWRITE_JPEG_QUALITY), 92])
    assert ok
    return cv2.imdecode(buf, cv2.IMREAD_COLOR)


def _make_non_indicator_frame(bgr, lighting=(1.0, 1.0, 1.0), size=320, texture=5.0, seed=1):
    rng = np.random.default_rng(seed)
    img = np.full((size, size, 3), (226, 232, 235), dtype=np.float32)
    s0, s1 = int(size * 0.25), int(size * 0.75)
    patch = np.full((s1 - s0, s1 - s0, 3), bgr, dtype=np.float32)
    patch += rng.normal(0.0, texture, size=patch.shape)
    img[s0:s1, s0:s1] = patch
    gain = np.array(lighting, dtype=np.float32).reshape(1, 1, 3)
    return np.clip(img * gain, 0, 255).astype(np.uint8)


@pytest.fixture(scope="module")
def gate():
    return IndicatorGate(load_calibration(CAL_PATH))


def test_bgr_to_lab_matches_opencv():
    """Konversi CIELAB D65 custom harus identik dengan OpenCV cvtColor(float32 BGR2Lab)."""
    rng = np.random.default_rng(42)
    sample = rng.integers(0, 256, size=(20, 20, 3), dtype=np.uint8)
    lab_custom = bgr_to_lab(sample)
    lab_cv = cv2.cvtColor(sample.astype(np.float32) / 255.0, cv2.COLOR_BGR2Lab)
    max_diff = float(np.max(np.abs(lab_custom - lab_cv)))
    assert max_diff < 0.5


def test_unwrap_hue_handles_red_boundary():
    """Sudut hue di sekitar 0/360 tidak boleh terbelah (K8)."""
    u_355 = unwrap_hue(355.0)
    u_5 = unwrap_hue(5.0)
    assert abs(u_5 - u_355) == pytest.approx(10.0)
    assert unwrap_hue(140.4) == pytest.approx(140.4)


@pytest.mark.parametrize("skala", [1, 2, 3, 4, 5])
@pytest.mark.parametrize("light_name", ["neutral", "warm", "cool", "bright", "dim_ok"])
def test_positive_indicator_all_scales_and_lighting(gate, skala, light_name):
    """Semua 5 skala x 5 pencahayaan diterima dengan skala tepat (25/25)."""
    frame = _make_paper_frame(
        PALETTE_BGR[skala],
        lighting=LIGHTING_GAINS[light_name],
        noise_seed=skala * 10,
    )
    res = gate.analyze(frame)
    assert res["accepted"] is True, f"Ditolak pada skala={skala}, light={light_name}: {res}"
    assert res["reason"] is None
    assert res["skala"] == skala
    assert res["confidence"] >= 0.35
    assert res["paper_box"] is not None
    assert res["color"]["hex"].startswith("#")
    assert res["calibration"]["version"]


def test_positive_dark_table_with_lit_paper(gate):
    """Kertas terang di atas meja gelap (L* latar < 30) tetap diterima jika ROI terang."""
    frame = _make_paper_frame(
        PALETTE_BGR[5], bg_bgr=(28, 28, 28), noise_seed=12, bg_texture=6.0
    )
    res = gate.analyze(frame)
    assert res["accepted"] is True
    assert res["skala"] == 5


def test_negative_monk_skin_all_tones_and_lighting(gate):
    """10 tingkat kulit Monk x 5 pencahayaan = 50 kasus kulit -> 0 false positive."""
    for idx, skin_bgr in enumerate(MONK_SKIN_BGR):
        for lname, gain in LIGHTING_GAINS.items():
            frame = _make_non_indicator_frame(skin_bgr, lighting=gain, seed=idx + 1)
            res = gate.analyze(frame)
            assert res["accepted"] is False, f"Kulit Monk-{idx + 1} ({lname}) lolos: {res}"
            assert "skala" not in res


@pytest.mark.parametrize(
    "name,bgr",
    [
        ("kardus", (115, 145, 180)),
        ("meja_kayu", (70, 105, 145)),
        ("dinding_abu", (195, 198, 200)),
        ("dinding_krem", (205, 222, 232)),
        ("kertas_putih", (245, 245, 245)),
        ("coklat_luar_tangga", (45, 75, 115)),
        ("kertas_hitam", (18, 18, 18)),
    ],
)
def test_negative_common_objects_rejected(gate, name, bgr):
    """Kardus, meja kayu, dinding, dan warna di luar tangga harus ditolak tanpa skala."""
    frame = _make_non_indicator_frame(bgr, texture=4.0, seed=99)
    res = gate.analyze(frame)
    assert res["accepted"] is False, f"Objek {name} lolos: {res}"
    assert "skala" not in res


def test_negative_blank_background_returns_no_paper(gate):
    """Latar polos tanpa kertas indikator ditolak sebagai no_paper (bukan blurry)."""
    img = np.full((240, 240, 3), (230, 230, 230), dtype=np.uint8)
    res = gate.analyze(img)
    assert res["accepted"] is False
    assert res["reason"] == "no_paper"
    assert "skala" not in res


def test_negative_too_dark(gate):
    """Cahaya redup (L* < 30) harus ditolak dengan reason='too_dark'."""
    frame = _make_paper_frame(PALETTE_BGR[5], lighting=(0.45, 0.45, 0.45))
    res = gate.analyze(frame)
    assert res["accepted"] is False
    assert res["reason"] == "too_dark"
    assert "skala" not in res


def test_negative_glare(gate):
    """Frame silau berlebih (L* > 97, C* < 8 melebihi 5%) ditolak dengan reason='glare'."""
    frame = _make_paper_frame(PALETTE_BGR[4])
    frame[0:80, :] = (255, 255, 255)  # 25% area silau putih
    res = gate.analyze(frame)
    assert res["accepted"] is False
    assert res["reason"] == "glare"
    assert "skala" not in res


def test_negative_blurry(gate):
    """Foto kertas indikator yang sangat blur ditolak dengan reason='blurry'."""
    frame = _make_paper_frame(PALETTE_BGR[3])
    blurred = cv2.GaussianBlur(frame, (31, 31), 10)
    res = gate.analyze(blurred)
    assert res["accepted"] is False
    assert res["reason"] == "blurry"
    assert "skala" not in res


def test_negative_not_uniform(gate):
    """Objek belang-belang / tidak seragam di dalam kotak ditolak dengan reason='not_uniform'."""
    frame = _make_paper_frame(PALETTE_BGR[5])
    # Buat separuh atas kotak pink, separuh bawah kotak hijau agar std_ab tinggi
    frame[160:224, 96:224] = PALETTE_BGR[1]
    res = gate.analyze(frame)
    assert res["accepted"] is False
    assert res["reason"] == "not_uniform"
    assert "skala" not in res


def test_negative_face_veto(gate, monkeypatch):
    """Jika detektor wajah Haar beririsan dengan kotak kertas (IoU > 0.1), harus ditolak 'face'."""
    frame = _make_paper_frame(PALETTE_BGR[5])

    class _FakeCascade:
        def detectMultiScale(self, *args, **kwargs):
            # Kotak wajah tepat di area kertas (96, 96, 128, 128) pada frame 320x320
            return np.array([[96, 96, 128, 128]])

    monkeypatch.setattr(gate, "_cascade", _FakeCascade())
    res = gate.analyze(frame)
    assert res["accepted"] is False
    assert res["reason"] == "face"
    assert "skala" not in res


def test_negative_low_confidence():
    """Keyakinan di bawah ambang conf_min ditolak dengan reason='low_confidence'."""
    cal = copy.deepcopy(load_calibration(CAL_PATH))
    cal["thresholds"]["conf_min"] = 0.99
    strict_gate = IndicatorGate(cal)
    # Warna sedikit bergeser dari prototipe skala 5 (masih dalam dab_max=24) agar conf < 0.99
    frame = _make_paper_frame((108, 36, 206), bg_bgr=(205, 210, 215))
    res = strict_gate.analyze(frame)
    assert res["accepted"] is False
    assert res["reason"] == "low_confidence"
    assert "skala" not in res


def test_real_fixtures_when_present(gate):
    """Validasi foto nyata di tests/fixtures/{positive,negative} jika sudah diisi pengguna."""
    pos_dir = os.path.join(BACKEND_DIR, "tests", "fixtures", "positive")
    neg_dir = os.path.join(BACKEND_DIR, "tests", "fixtures", "negative")
    exts = (".jpg", ".jpeg", ".png")

    if os.path.isdir(neg_dir):
        for fname in sorted(os.listdir(neg_dir)):
            if fname.lower().endswith(exts):
                img = cv2.imread(os.path.join(neg_dir, fname))
                assert img is not None, f"Gagal baca fixture negatif {fname}"
                res = gate.analyze(img)
                assert res["accepted"] is False, f"Fixture negatif {fname} lolos: {res}"
                assert "skala" not in res

    if os.path.isdir(pos_dir):
        for fname in sorted(os.listdir(pos_dir)):
            if fname.lower().endswith(exts):
                img = cv2.imread(os.path.join(pos_dir, fname))
                assert img is not None, f"Gagal baca fixture positif {fname}"
                res = gate.analyze(img)
                assert res["accepted"] is True, f"Fixture positif {fname} ditolak: {res}"


def test_negative_black_paper_rejected(gate):
    """Kertas hitam (L* < L_min, C* < c_min) tetap dianggap di luar domain."""
    frame = _make_paper_frame((18, 18, 18), bg_bgr=(220, 220, 220), noise_seed=77)
    res = gate.analyze(frame)
    assert res["accepted"] is False
    assert "skala" not in res


def test_positive_semitransparent_magenta_purple_uneven_hue_as_ungu(gate):
    """Kertas ungu-magenta sedikit transparan dengan hue tidak merata tetap terdeteksi sebagai ungu (skala 4)."""
    frame = _make_paper_frame((118, 89, 137), bg_bgr=(205, 200, 195), noise_seed=42)
    # Tambahkan variasi hue/tekstur lokal di area kertas seperti efek transparan
    rng = np.random.default_rng(42)
    patch = frame[96:224, 96:224].astype(np.int16)
    patch[..., 0] += rng.integers(-12, 13, size=(128, 128))
    patch[..., 2] += rng.integers(-12, 13, size=(128, 128))
    frame[96:224, 96:224] = np.clip(patch, 0, 255).astype(np.uint8)
    res = gate.analyze(frame)
    assert res["accepted"] is True, f"Kertas ungu-magenta ditolak: {res}"
    assert res["skala"] == 4
    assert res["color"]["name"] == "ungu"


def test_positive_full_360_hue_nearest_key(gate):
    """Hue di seluruh 360 derajat (mis. merah-jingga h~47 deg) diterima dan dipetakan ke kunci terdekat."""
    frame = _make_paper_frame((55, 95, 205), bg_bgr=(215, 215, 215), noise_seed=19)
    res = gate.analyze(frame)
    assert res["accepted"] is True, f"Hue di luar jendela lama ditolak: {res}"
    assert res["skala"] == 5
