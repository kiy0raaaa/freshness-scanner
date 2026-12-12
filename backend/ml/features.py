"""
ml/features.py
Satu sumber kebenaran untuk konversi warna, pengukuran warna ROI, dan vektor fitur.
Dipakai bersama oleh training (dari CSV dataset) dan inference (dari foto).

Prinsip: semua fitur diturunkan dari SATU warna representatif (median RGB piksel
ROI). Dengan begitu baris CSV (kolom R, G, B) dan foto menghasilkan fitur identik.
"""

from __future__ import annotations

import math

import cv2
import numpy as np

# --------------------------------------------------------------------------- #
# Konstanta pengukuran
# --------------------------------------------------------------------------- #
ROI_INNER_RATIO = 0.65     # ambil 65% bagian dalam kotak kertas (hindari tepi)
SAT_MIN = 40               # saturasi minimum (skala 0-255); konsisten dgn median dataset
V_GLARE = 245              # piksel sangat terang -> pantulan
V_SHADOW = 35              # piksel sangat gelap -> bayangan

# Ambang saturasi 0-1 untuk penamaan warna: di bawah ini warna dianggap pucat
# sehingga disebut "abu-abu <rona>" (mis. abu-abu kebiruan), bukan warna pekat.
S_GRAY = 0.28


# --------------------------------------------------------------------------- #
# Konversi warna
# --------------------------------------------------------------------------- #
def rgb_to_hsv(r, g, b):
    """RGB 0-255 -> (h_deg 0-360, s 0-1, v 0-1)."""
    rf, gf, bf = float(r) / 255.0, float(g) / 255.0, float(b) / 255.0
    mx, mn = max(rf, gf, bf), min(rf, gf, bf)
    d = mx - mn
    if d == 0:
        h = 0.0
    elif mx == rf:
        h = 60.0 * (((gf - bf) / d) % 6.0)
    elif mx == gf:
        h = 60.0 * (((bf - rf) / d) + 2.0)
    else:
        h = 60.0 * (((rf - gf) / d) + 4.0)
    s = 0.0 if mx == 0 else d / mx
    return h % 360.0, s, mx


def hsv_to_rgb(h_deg, s, v):
    """(h 0-360, s 0-1, v 0-1) -> RGB 0-255."""
    h = float(h_deg) % 360.0
    s = max(0.0, min(1.0, float(s)))
    v = max(0.0, min(1.0, float(v)))
    c = v * s
    hp = h / 60.0
    x = c * (1 - abs(hp % 2 - 1))
    if hp < 1:
        r1, g1, b1 = c, x, 0.0
    elif hp < 2:
        r1, g1, b1 = x, c, 0.0
    elif hp < 3:
        r1, g1, b1 = 0.0, c, x
    elif hp < 4:
        r1, g1, b1 = 0.0, x, c
    elif hp < 5:
        r1, g1, b1 = x, 0.0, c
    else:
        r1, g1, b1 = c, 0.0, x
    m = v - c
    return tuple(int(round((ch + m) * 255)) for ch in (r1, g1, b1))


def rgb_to_lab(r, g, b):
    """RGB 0-255 -> Lab baku (L 0-100, a/b ~ -128..127) lewat OpenCV."""
    px = np.uint8([[[int(round(b)), int(round(g)), int(round(r))]]])
    l8, a8, b8 = cv2.cvtColor(px, cv2.COLOR_BGR2LAB)[0, 0].astype(float)
    return l8 * 100.0 / 255.0, a8 - 128.0, b8 - 128.0


def delta_e76(lab1, lab2):
    """Selisih warna CIE76 antara dua nilai Lab."""
    return float(math.sqrt(sum((a - b) ** 2 for a, b in zip(lab1, lab2))))


def rgb_to_hex(rgb):
    """(r, g, b) 0-255 -> '#RRGGBB'."""
    r, g, b = (int(max(0, min(255, round(c)))) for c in rgb)
    return f"#{r:02X}{g:02X}{b:02X}"


def hex_to_rgb(value):
    """'#RRGGBB' (atau 'RRGGBB') -> (r, g, b) 0-255."""
    v = str(value).lstrip("#")
    if len(v) == 3:
        v = "".join(ch * 2 for ch in v)
    if len(v) != 6:
        raise ValueError(f"Hex warna tidak valid: {value}")
    return (int(v[0:2], 16), int(v[2:4], 16), int(v[4:6], 16))


def _hue_tint(deg):
    """Akhiran rona untuk warna pucat ('kebiruan', 'keunguan', ...)."""
    deg = float(deg) % 360.0
    if deg < 15 or deg >= 320:
        return "kemerahan"
    if deg < 45:
        return "kejinggaan"
    if deg < 70:
        return "kekuningan"
    if deg < 165:
        return "kehijauan"
    if deg < 255:
        return "kebiruan"
    return "keunguan"


def color_name_id(h_deg, s, v):
    """
    Nama warna Bahasa Indonesia dari HSV (h derajat, s/v skala 0-1).

    Memakai ketiga komponen, bukan hanya hue:
      - v sangat kecil            -> "hitam"
      - s sangat kecil            -> "putih" / "abu-abu" (menurut kecerahan)
      - s pucat (S_GRAY)          -> "abu-abu <rona>" (mis. abu-abu kebiruan)
      - magenta dengan s sedang   -> "ungu kemerahan"
      - selain itu                -> nama hue pekat biasa
    """
    deg = float(h_deg) % 360.0

    # 1. Sangat gelap: apa pun hue-nya terbaca hitam.
    if v < 0.16:
        return "hitam"

    # 2. Nyaris tanpa warna: putih / abu-abu (terang, sedang, gelap).
    if s < 0.10:
        if v >= 0.80:
            return "putih"
        if v <= 0.35:
            return "abu-abu gelap"
        return "abu-abu"

    # 3. Warna pucat (desaturasi tinggi): abu-abu dengan rona.
    if s < S_GRAY:
        return f"abu-abu {_hue_tint(deg)}"

    # 4. Daerah magenta (ungu-merah) dengan saturasi sedang -> ungu kemerahan.
    if 300 <= deg < 345 and s < 0.55:
        return "ungu kemerahan"

    # 5. Warna pekat: nama hue biasa.
    if deg < 12 or deg >= 345:
        return "merah" if s >= 0.70 else "merah muda"
    if deg < 20:
        return "merah"
    if deg < 40:
        return "jingga"
    if deg < 70:
        return "kuning"
    if deg < 90:
        return "hijau kekuningan"
    if deg < 160:
        return "hijau"
    if deg < 200:
        return "hijau kebiruan"
    if deg < 250:
        return "biru"
    if deg < 300:
        return "ungu"
    return "merah muda"


# --------------------------------------------------------------------------- #
# Vektor fitur (semua diturunkan dari satu warna RGB)
# --------------------------------------------------------------------------- #
FEATURE_SETS = {
    "rgb": ["R", "G", "B"],
    "hsv": ["hue_sin", "hue_cos", "S", "V"],
    "lab": ["L", "lab_a", "lab_b"],
    "all": ["R", "G", "B", "hue_sin", "hue_cos", "S", "V", "L", "lab_a", "lab_b"],
}
DEFAULT_FEATURE_SET = "all"


def describe_color(rgb):
    """Semua besaran warna turunan dari satu RGB 0-255."""
    r, g, b = (float(c) for c in rgb)
    h_deg, s, v = rgb_to_hsv(r, g, b)
    lum, la, lb = rgb_to_lab(r, g, b)
    return {
        "R": r, "G": g, "B": b,
        "hue_sin": math.sin(math.radians(h_deg)),
        "hue_cos": math.cos(math.radians(h_deg)),
        "S": s, "V": v,
        "L": lum, "lab_a": la, "lab_b": lb,
        "h_deg": h_deg,
    }


def feature_vector(rgb, feature_set=DEFAULT_FEATURE_SET):
    """Vektor fitur (numpy float) dari satu warna RGB."""
    desc = describe_color(rgb)
    return np.array([desc[k] for k in FEATURE_SETS[feature_set]], dtype=float)


def feature_names(feature_set=DEFAULT_FEATURE_SET):
    return list(FEATURE_SETS[feature_set])


# --------------------------------------------------------------------------- #
# Ekstraksi ROI dari gambar
# --------------------------------------------------------------------------- #
def crop_box(img, box):
    """box=(x, y, w, h) pecahan 0-1 -> potongan gambar."""
    H, W = img.shape[:2]
    x, y, w, h = box
    x1, y1 = max(0, int(round(x * W))), max(0, int(round(y * H)))
    x2, y2 = min(W, int(round((x + w) * W))), min(H, int(round((y + h) * H)))
    if x2 - x1 < 4 or y2 - y1 < 4:
        raise ValueError("Area kotak terlalu kecil untuk dianalisis.")
    return img[y1:y2, x1:x2]


def inner_roi(box_img, ratio=ROI_INNER_RATIO):
    """Ambil bagian dalam (ratio) di tengah potongan kotak."""
    H, W = box_img.shape[:2]
    rh, rw = max(2, int(H * ratio)), max(2, int(W * ratio))
    y1, x1 = (H - rh) // 2, (W - rw) // 2
    return box_img[y1:y1 + rh, x1:x1 + rw]


def measure_roi_color(roi_bgr):
    """
    Warna representatif area kertas: median tiap kanal setelah membuang piksel
    pantulan (sangat terang) dan bayangan (sangat gelap). Median tahan terhadap
    sisa piksel yang menyimpang.

    Return: (r, g, b) float 0-255.
    """
    if roi_bgr is None or roi_bgr.size == 0:
        raise ValueError("ROI kosong.")
    if roi_bgr.ndim == 2:
        roi_bgr = cv2.cvtColor(roi_bgr, cv2.COLOR_GRAY2BGR)

    hsv = cv2.cvtColor(roi_bgr, cv2.COLOR_BGR2HSV)
    v = hsv[:, :, 2].astype(float)
    keep = (v > V_SHADOW) & (v < V_GLARE)
    if int(keep.sum()) < max(20, int(0.05 * keep.size)):
        keep = np.ones(v.shape, dtype=bool)   # kertas sangat terang/gelap: pakai semua
    bgr = roi_bgr[keep].astype(float)
    med_b, med_g, med_r = np.median(bgr, axis=0)
    return (float(med_r), float(med_g), float(med_b))


def roi_features(roi_bgr, feature_set=DEFAULT_FEATURE_SET):
    """Vektor fitur dari potongan ROI (BGR)."""
    return feature_vector(measure_roi_color(roi_bgr), feature_set)


def quality_metrics(bgr_roi):
    """
    Kualitas citra pada area ROI: kecerahan rata-rata dan rasio pantulan.
    Hanya peringatan, bukan penentu hasil.
    """
    bgr = bgr_roi.astype(np.float32)
    lum = 0.114 * bgr[:, :, 0] + 0.587 * bgr[:, :, 1] + 0.299 * bgr[:, :, 2]
    brightness = float(lum.mean())
    glare_ratio = float((lum > V_GLARE).mean())
    warnings = []
    if brightness < 60:
        warnings.append("Citra terlalu gelap.")
    elif brightness > 220:
        warnings.append("Citra terlalu terang.")
    if glare_ratio > 0.08:
        warnings.append("Banyak pantulan cahaya pada area kertas.")
    return {
        "brightness": round(brightness, 1),
        "glare_ratio": round(glare_ratio, 4),
        "warnings": warnings,
    }


def color_report(rgb):
    """Ringkasan warna untuk API: hex, rgb, hsv, nama."""
    r, g, b = (float(c) for c in rgb)
    h_deg, s, v = rgb_to_hsv(r, g, b)
    return {
        "hex": rgb_to_hex((r, g, b)),
        "rgb": [int(round(r)), int(round(g)), int(round(b))],
        "hsv": {
            "h_deg": round(h_deg, 1),
            "s_pct": round(s * 100, 1),
            "v_pct": round(v * 100, 1),
        },
        "name": color_name_id(h_deg, s, v),
    }
