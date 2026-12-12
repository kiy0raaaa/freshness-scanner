"""
ml/locate.py
Deteksi otomatis posisi kertas indikator pada foto (tanpa crop manual).

Urutan sesuai spec 5.1:
  1. Bila ada `hint` (kotak panduan kamera), cari kertas di dalam hint + margin 15%.
  2. Bila tidak ada hint, cari di seluruh gambar.
  3. Bila gagal, fallback ke ROI tengah (hint/gambar) dan beri peringatan.

Metode: segmentasi area berwarna (saturasi cukup, bukan putih/abu), morfologi,
kontur kandidat (luas 1-70% area pencarian, kerataan bentuk, keseragaman warna),
lalu skor tertinggi dipilih. `roi_box` dikembalikan sebagai pecahan 0-1 gambar asli.
"""

from __future__ import annotations

import cv2
import numpy as np

from .features import SAT_MIN, crop_box

SEARCH_MARGIN = 0.15     # perluasan area pencarian di dalam hint
MIN_AREA = 0.01          # luas kandidat minimum (1% area pencarian)
MAX_AREA = 0.70          # luas kandidat maksimum (70% area pencarian)
MIN_RECT = 0.5           # kerataan bentuk minimum (rectangularity)
FALLBACK_RATIO = 0.5     # ROI tengah saat fallback (tanpa hint)


def _fallback_box(hint):
    """ROI tengah: 60% dari hint bila ada, atau 50% tengah gambar."""
    if hint is not None:
        x, y, w, h = (float(v) for v in hint)
        rw, rh = w * 0.6, h * 0.6
        return [round(x + (w - rw) / 2, 4), round(y + (h - rh) / 2, 4),
                round(rw, 4), round(rh, 4)]
    r = FALLBACK_RATIO
    return [round((1 - r) / 2, 4), round((1 - r) / 2, 4), r, r]


def _best_candidate(sub, sat_min):
    """Cari kotak kandidat terbaik di dalam `sub` (ndarray BGR)."""
    H, W = sub.shape[:2]
    area = float(H * W)
    hsv = cv2.cvtColor(sub, cv2.COLOR_BGR2HSV)
    sat, val = hsv[:, :, 1], hsv[:, :, 2]

    # Area berwarna: saturasi cukup, buang piksel sangat gelap/terang (bayangan/pantulan)
    mask = ((sat > sat_min) & (val > 35) & (val < 250)).astype(np.uint8) * 255
    k = max(3, (int(round(min(H, W) * 0.02)) | 1))
    kernel = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (k, k))
    mask = cv2.morphologyEx(mask, cv2.MORPH_OPEN, kernel)
    mask = cv2.morphologyEx(mask, cv2.MORPH_CLOSE, kernel)

    contours, _ = cv2.findContours(mask, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
    best, best_score = None, 0.0
    for c in contours:
        ca = cv2.contourArea(c)
        ratio = ca / area
        if ratio < MIN_AREA or ratio > MAX_AREA:
            continue
        x, y, bw, bh = cv2.boundingRect(c)
        if bw < 8 or bh < 8:
            continue
        rect = ca / float(bw * bh + 1e-6)
        if rect < MIN_RECT:
            continue
        m = np.zeros((H, W), np.uint8)
        cv2.drawContours(m, [c], -1, 255, -1)
        vals = val[m > 0].astype(float)
        uniformity = 1.0 / (1.0 + float(vals.std()) / 40.0)
        score = ratio * rect * uniformity
        if score > best_score:
            best_score, best = score, (x / W, y / H, bw / W, bh / H, score)
    return best


def locate_indicator(img_bgr, hint=None):
    """
    img_bgr : gambar BGR (ndarray).
    hint    : (x, y, w, h) pecahan 0-1 kotak panduan kamera, opsional.

    Return dict: {found, roi_box:[x,y,w,h] pecahan 0-1 gambar asli,
                  roi_method: "auto"|"hint"|"fallback", score, warnings[]}
    """
    if img_bgr is None or getattr(img_bgr, "size", 0) == 0:
        raise ValueError("Gambar kosong.")

    warnings = []
    if hint is not None:
        hx, hy, hw, hh = (float(v) for v in hint)
        mx, my = SEARCH_MARGIN * hw, SEARCH_MARGIN * hh
        sx, sy = max(0.0, hx - mx), max(0.0, hy - my)
        sw = min(1.0, hx + hw + mx) - sx
        sh = min(1.0, hy + hh + my) - sy
        search_box = (sx, sy, sw, sh)
        method = "hint"
    else:
        search_box = (0.0, 0.0, 1.0, 1.0)
        method = "auto"

    sub = crop_box(img_bgr, search_box)
    cand = _best_candidate(sub, SAT_MIN)

    if cand is not None:
        bx, by, bw, bh, score = cand
        roi_box = [
            round(search_box[0] + bx * search_box[2], 4),
            round(search_box[1] + by * search_box[3], 4),
            round(bw * search_box[2], 4),
            round(bh * search_box[3], 4),
        ]
        return {"found": True, "roi_box": roi_box, "roi_method": method,
                "score": round(float(score), 4), "warnings": warnings}

    if hint is not None:
        warnings.append("Kertas indikator tidak terdeteksi di dalam kotak panduan; "
                        "memakai area tengah kotak panduan.")
    else:
        warnings.append("Kertas indikator tidak terdeteksi otomatis; "
                        "memakai area tengah gambar.")
    return {"found": False, "roi_box": _fallback_box(hint), "roi_method": "fallback",
            "score": 0.0, "warnings": warnings}
