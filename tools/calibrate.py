#!/usr/bin/env python3
"""Fase 1 - tools/calibrate.py

Membangun `backend/calibration.json` dari CSV kalibrasi kertas indikator antosianin.

Dasar riset
-----------
Antosianin berubah struktur menurut pH: merah (kation flavilium, pH 1-3) -> ungu/violet (pH 4-6)
-> kebiruan (pH 6-8) -> hijau (pH >= 9). Daging/seafood membusuk melepas amina volatil basa
(TVB-N, TMA, NH3) sehingga pH kertas indikator naik dan warnanya bergeser monoton
merah -> ungu -> biru -> hijau. Rujukan: Kossyvaki et al. 2022, Polymers
(https://boa.unimib.it/retrieve/a8794656-9262-4e82-ba61-76e3aff7b6e4/Kossyvaki-2022-Polymers-VoR.pdf).

Pengukuran warna memakai sudut hue CIELAB (D65), BUKAN RGB/HSV mentah: RGB tidak berkorelasi
baik dengan pH, sedangkan hue monoton (paten US 9,787,815 & 9,445,749; PMC5539506).
Koreksi white balance memakai referensi netral (PMC5539506).

Catatan penting: kolom `H_deg`/`H_norm` pada CSV adalah **hue HSV (0-360 deg)**, bukan hue CIELAB.
Semua perhitungan di skrip ini menurunkan Lab dari kolom R,G,B supaya satu sumber kebenaran.

Pemakaian
---------
    python tools/calibrate.py
    python tools/calibrate.py --csv PATH --out PATH --scale-map "Segar=5,Mulai Menurun=3,Basi=1"
"""

from __future__ import annotations

import argparse
import bisect
import csv
import json
import math
import os
import statistics
from collections import Counter, defaultdict
from datetime import datetime, timezone

# ---------------------------------------------------------------------------
# Konstanta default (semuanya akan di-overwrite oleh hasil kalibrasi bila data cukup)
# ---------------------------------------------------------------------------
DEFAULT_CSV = "backend/data/dataset_gabungan_ayam_sapi_cumi_ikan_udang_upgraded_v9.csv"
DEFAULT_OUT = "backend/calibration.json"
DEFAULT_SCALE_MAP = "Segar=5,Cukup Segar=4,Mulai Menurun=3,Basi=1"

# Ambang struktur gerbang (dipakai Fase 2). Nilai awal dari prototipe yang sudah diuji.
DEFAULT_SKIN_MAX = 0.10          # rasio piksel kulit YCrCb di ROI
DEFAULT_RECT_MIN = 0.80          # rectangularity minimum kotak kertas
DEFAULT_L_MIN = 30.0             # kecerahan minimum (median L* ROI)
DEFAULT_GLARE_L = 97.0           # piksel glare: L* > 97
DEFAULT_GLARE_C = 8.0            # dan C* < 8
DEFAULT_GLARE_MAX = 0.05         # rasio piksel glare maksimum
DEFAULT_CONF_MIN = 0.35          # keyakinan minimum agar hasil disimpan

# Prototipe default literatur (§5.1 + Patch Tahap Akhir Kuning-Hijau)
FALLBACK_LADDER_YELLOW = {5: 369.4, 4: 313.1, 3: 275.2, 2: 140.4, 1: 108.0}
FALLBACK_LADDER_GREEN = {5: 369.4, 4: 313.1, 3: 275.2, 2: 182.3, 1: 140.4}
FALLBACK_LADDER = FALLBACK_LADDER_YELLOW

LITERATURE_WINDOWS_YELLOW = {
    5: {"hue_lo": 352.0, "hue_hi": 405.0, "c_floor": 10.0},
    4: {"hue_lo": 294.0, "hue_hi": 352.0, "c_floor": 10.0},
    3: {"hue_lo": 229.0, "hue_hi": 294.0, "c_floor": 10.0},
    2: {"hue_lo": 125.0, "hue_hi": 229.0, "c_floor": 10.0},
    1: {"hue_lo": 45.0, "hue_hi": 125.0, "c_floor": 10.0},
}
LITERATURE_WINDOWS_GREEN = {
    5: {"hue_lo": 352.0, "hue_hi": 405.0, "c_floor": 10.0},
    4: {"hue_lo": 294.0, "hue_hi": 352.0, "c_floor": 10.0},
    3: {"hue_lo": 229.0, "hue_hi": 294.0, "c_floor": 10.0},
    2: {"hue_lo": 165.0, "hue_hi": 229.0, "c_floor": 10.0},
    1: {"hue_lo": 45.0, "hue_hi": 165.0, "c_floor": 10.0},
}

# Palet indikator terdokumentasi repo:
# Cabang A (ujung kuning-hijau/kuning): merah/pink -> ungu -> biru -> hijau -> kuning-hijau
LITERATURE_PALETTE_YELLOW = {
    5: {"label": "Segar", "hex": "#D81B60"},
    4: {"label": "Cukup Segar", "hex": "#8A2BE2"},
    3: {"label": "Kualitas Menurun", "hex": "#1E88E5"},
    2: {"label": "Basi", "hex": "#43A047"},
    1: {"label": "Tidak Layak Konsumsi", "hex": "#C0CA33"},
}
# Cabang B (ujung hijau): teal vs hijau tua
LITERATURE_PALETTE_GREEN = {
    5: {"label": "Segar", "hex": "#D81B60"},
    4: {"label": "Cukup Segar", "hex": "#8A2BE2"},
    3: {"label": "Kualitas Menurun", "hex": "#1E88E5"},
    2: {"label": "Basi", "hex": "#00897B"},
    1: {"label": "Tidak Layak Konsumsi", "hex": "#2E7D32"},
}
LITERATURE_PALETTE = LITERATURE_PALETTE_YELLOW

# Ambang gerbang hasil uji sandbox (§5.2, 0/72 false positive; 23/25 kertas diterima).
# `blur_var_min` tidak disebut di §5.2 (hanya "varian Laplacian < ambang") -> nilai awal CV.
# Semua nilai ini ditandai `source: "spec-tested"` (kecuali blur_var_min: "assumed-default").
LITERATURE_THRESHOLDS = {
    "c_min": 30.0,
    "dab_max": 24.0,
    "max_std_ab": 9.0,
    "skin_max": DEFAULT_SKIN_MAX,
    "rect_min": DEFAULT_RECT_MIN,
    "L_min": DEFAULT_L_MIN,
    "glare_L": DEFAULT_GLARE_L,
    "glare_C": DEFAULT_GLARE_C,
    "glare_max": DEFAULT_GLARE_MAX,
    "conf_min": DEFAULT_CONF_MIN,
    "stable_frames": 5,
    "rearm_missing_s": 1.5,
    "rearm_index_delta": 0.5,
    "blur_var_min": 60.0,
    "wb_neutral_c": 25.0,
    "wb_conf_penalty": 0.8,
}

CLASS_COL_CANDIDATES = ("label_kesegaran", "skala", "level", "kelas", "grade", "label", "class")


# ---------------------------------------------------------------------------
# Utilitas statistik (stdlib saja agar bisa dijalankan di mana pun)
# ---------------------------------------------------------------------------
def percentile(values, p):
    """Persentil dengan interpolasi linear (metode yang sama dengan numpy default)."""
    if not values:
        return float("nan")
    xs = sorted(values)
    if len(xs) == 1:
        return float(xs[0])
    k = (len(xs) - 1) * p
    lo, hi = math.floor(k), math.ceil(k)
    if lo == hi:
        return float(xs[int(k)])
    return float(xs[lo] * (hi - k) + xs[hi] * (k - lo))


def mad(values, center):
    """Median absolute deviation."""
    if not values:
        return 0.0
    return statistics.median([abs(v - center) for v in values])


def unwrap_hue(h_deg):
    """Buka lompatan 0/360 dengan pivot 45 deg agar tangga merah->ungu->biru->hijau->kuning monoton."""
    return h_deg + 360.0 if h_deg < 45.0 else h_deg


def lab_hue(a_star, b_star):
    """Sudut hue CIELAB dalam derajat [0, 360)."""
    return math.degrees(math.atan2(b_star, a_star)) % 360.0


# ---------------------------------------------------------------------------
# Konversi sRGB -> CIELAB (D65). Sama dengan OpenCV cvtColor(BGR2Lab) untuk input /255.
# ---------------------------------------------------------------------------
def _srgb_to_linear(c):
    c = c / 255.0
    return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4


def srgb_to_lab255(r8, g8, b8):
    """sRGB 0-255 -> (L* 0-100, a*, b*) D65."""
    r, g, b = (_srgb_to_linear(v) for v in (r8, g8, b8))
    x = 0.4124564 * r + 0.3575761 * g + 0.1804375 * b
    y = 0.2126729 * r + 0.7151522 * g + 0.0721750 * b
    z = 0.0193339 * r + 0.1191920 * g + 0.9503041 * b
    xn, yn, zn = 0.95047, 1.0, 1.08883

    def f(t):
        return t ** (1.0 / 3.0) if t > (6.0 / 29.0) ** 3 else t / (3.0 * (6.0 / 29.0) ** 2) + 4.0 / 29.0

    fx, fy, fz = f(x / xn), f(y / yn), f(z / zn)
    return (116.0 * fy - 16.0, 500.0 * (fx - fy), 200.0 * (fy - fz))


def srgb_to_hex(r8, g8, b8):
    return "#{:02X}{:02X}{:02X}".format(int(round(r8)), int(round(g8)), int(round(b8)))


def hex_to_rgb255(hex_str):
    s = hex_str.lstrip("#")
    return int(s[0:2], 16), int(s[2:4], 16), int(s[4:6], 16)


def detect_ladder_end(stats):
    """Deteksi ujung tangga dari median h° kelas skala terendah (85..125 -> yellow, 125..200 -> green)."""
    if not stats:
        return "yellow"
    lowest = min(stats.values(), key=lambda st: st["skala"])
    h = lowest["h_deg"]
    if 85.0 <= h <= 125.0:
        return "yellow"
    if 125.0 < h <= 200.0:
        return "green"
    return "yellow"


def build_literature_classes(ladder_end="yellow"):
    """Kelas prototipe dari palet literatur repo (Cabang A yellow atau Cabang B green)."""
    palette = LITERATURE_PALETTE_GREEN if ladder_end == "green" else LITERATURE_PALETTE_YELLOW
    windows = LITERATURE_WINDOWS_GREEN if ladder_end == "green" else LITERATURE_WINDOWS_YELLOW
    ladder = FALLBACK_LADDER_GREEN if ladder_end == "green" else FALLBACK_LADDER_YELLOW
    out = {}
    for skala, info in palette.items():
        r, g, b = hex_to_rgb255(info["hex"])
        L, a, bb = srgb_to_lab255(r, g, b)
        win = windows[skala]
        out[str(skala)] = {
            "skala": skala,
            "label": info["label"],
            "hex": info["hex"],
            "rgb": [r, g, b],
            "L": round(L, 2), "a": round(a, 2), "b": round(bb, 2),
            "C": round(math.hypot(a, bb), 2),
            "h_deg": round(lab_hue(a, bb), 2),
            "u": round(unwrap_hue(lab_hue(a, bb)), 2),
            "hue_lo": win["hue_lo"],
            "hue_hi": win["hue_hi"],
            "c_floor": win["c_floor"],
            "n": 0,
            "source": "default-literature",
        }
    return out, ladder


def literature_bounds(ladder=None):
    """Batas kelas = titik tengah tangga u literatur (dengan batas ungu-magenta 4|5 = 352.0)."""
    lad = ladder or FALLBACK_LADDER_YELLOW
    order = sorted(lad)
    us = [lad[k] for k in order]
    bounds = {f"{order[i]}|{order[i + 1]}": round((us[i] + us[i + 1]) / 2.0, 2)
              for i in range(len(order) - 1)}
    if "4|5" in bounds:
        bounds["4|5"] = 352.0
    return bounds


def hsv_hue_deg(r8, g8, b8):
    """Hue HSV dalam derajat (untuk verifikasi kolom H_deg CSV)."""
    r, g, b = r8 / 255.0, g8 / 255.0, b8 / 255.0
    mx, mn = max(r, g, b), min(r, g, b)
    d = mx - mn
    if d == 0:
        return 0.0
    if mx == r:
        h = 60.0 * (((g - b) / d) % 6.0)
    elif mx == g:
        h = 60.0 * (((b - r) / d) + 2.0)
    else:
        h = 60.0 * (((r - g) / d) + 4.0)
    return h % 360.0


# ---------------------------------------------------------------------------
# Pembacaan CSV
# ---------------------------------------------------------------------------
def _num(row, key):
    v = (row.get(key) or "").strip()
    if v == "":
        return None
    try:
        return float(v)
    except ValueError:
        return None


def load_rows(path):
    with open(path, "r", encoding="utf-8-sig", newline="") as fh:
        reader = csv.DictReader(fh)
        return [r for r in reader if any((v or "").strip() for v in r.values())], list(reader.fieldnames or [])


def detect_class_column(fieldnames):
    for cand in CLASS_COL_CANDIDATES:
        if cand in fieldnames:
            return cand
    lower = {f.lower(): f for f in fieldnames}
    for cand in CLASS_COL_CANDIDATES:
        for lf, orig in lower.items():
            if cand in lf:
                return orig
    raise SystemExit("Kolom kelas tidak terdeteksi. Pakai --class-col untuk menentukannya.")


# ---------------------------------------------------------------------------
# Kalibrasi
# ---------------------------------------------------------------------------
def build_samples(rows, scale_map, include_buffer):
    """Ubah baris CSV menjadi sampel Lab. Mengembalikan (samples, info)."""
    samples = []
    info = {"buffer_rows": 0, "no_rgb": 0, "unmapped_class": Counter()}
    for row in rows:
        domain = (row.get("domain_dataset") or "").strip()
        if domain == "kalibrasi_buffer_pH":
            info["buffer_rows"] += 1
            if not include_buffer:
                continue
        label = (row.get("label_kesegaran") or "").strip()
        if label not in scale_map:
            info["unmapped_class"][label] += 1
            continue
        r, g, b = _num(row, "R"), _num(row, "G"), _num(row, "B")
        if r is None or g is None or b is None:
            info["no_rgb"] += 1
            continue
        L, a, bb = srgb_to_lab255(r, g, b)
        samples.append({
            "label": label, "skala": scale_map[label],
            "L": L, "a": a, "b": bb, "C": math.hypot(a, bb),
            "sv": (row.get("sumber_data") or "").strip(),
        })
    return samples, info


def drop_outliers(samples, k=3.0):
    """Buang pencilan per kelas dengan kriteria 3 x MAD pada a* dan b*."""
    kept, removed = [], []
    by_class = defaultdict(list)
    for s in samples:
        by_class[s["label"]].append(s)
    for label, group in by_class.items():
        ma, mb = statistics.median([s["a"] for s in group]), statistics.median([s["b"] for s in group])
        mada, madb = mad([s["a"] for s in group], ma), mad([s["b"] for s in group], mb)
        for s in group:
            if mada > 0 and abs(s["a"] - ma) > k * mada:
                removed.append(s)
            elif madb > 0 and abs(s["b"] - mb) > k * madb:
                removed.append(s)
            else:
                kept.append(s)
    return kept, removed


def class_stats(samples, scale_map):
    stats = {}
    for label, skala in scale_map.items():
        group = [s for s in samples if s["label"] == label]
        if not group:
            continue
        a = statistics.median([s["a"] for s in group])
        b = statistics.median([s["b"] for s in group])
        L = statistics.median([s["L"] for s in group])
        h = lab_hue(a, b)
        stats[label] = {
            "skala": skala,
            "n": len(group),
            "L": L, "a": a, "b": b,
            "C": math.hypot(a, b),
            "h_deg": h,
            "u": unwrap_hue(h),
            "iqr_a": percentile([s["a"] for s in group], 0.75) - percentile([s["a"] for s in group], 0.25),
            "iqr_b": percentile([s["b"] for s in group], 0.75) - percentile([s["b"] for s in group], 0.25),
            "C_p5": percentile([s["C"] for s in group], 0.05),
            "C_p95": percentile([s["C"] for s in group], 0.95),
            "n_real": sum(1 for s in group if s["sv"] == "eksperimen_jurnal"),
        }
    return stats


def dab(a1, b1, a2, b2):
    return math.hypot(a1 - a2, b1 - b2)


def classify_u(u, ladder):
    """Skala prototipe dengan |u - u_k| terkecil (dipakai untuk validasi leave-one-out)."""
    return min(ladder.items(), key=lambda kv: abs(u - kv[1]))[0]


def classify_by_bounds(u, order, bounds):
    """Skala dari batas u eksplisit. `order` = skala menaik seiring u menaik."""
    return order[bisect.bisect_right(bounds, u)]


def index_continuous(u, ladder):
    """Indeks kontinu dari interpolasi linear u terhadap prototipe.

    Tampilan tetap memakai skala bulat; indeks kontinu dipakai untuk bar progres
    dan gerbang re-arm (scan ulang bila indeks berubah >= 0,5).
    """
    pts = sorted(ladder.items(), key=lambda kv: kv[1])
    if len(pts) == 1:
        return float(pts[0][0])
    if u <= pts[0][1]:
        return float(pts[0][0])
    if u >= pts[-1][1]:
        return float(pts[-1][0])
    for (k0, u0), (k1, u1) in zip(pts, pts[1:]):
        if u0 <= u <= u1:
            t = 0.0 if u1 == u0 else (u - u0) / (u1 - u0)
            return k0 + t * (k1 - k0)
    return float(pts[-1][0])


def _score(samples, rank, pred_of_sample):
    correct = adjacent = 0
    conf = defaultdict(Counter)
    for s in samples:
        pred = pred_of_sample(s)
        conf[s["skala"]][pred] += 1
        if pred == s["skala"]:
            correct += 1
        elif abs(rank[pred] - rank[s["skala"]]) == 1:
            adjacent += 1
    return correct, adjacent, len(samples), conf


def accuracy_by_bounds(samples, order, bounds):
    """Akurasi klasifikasi dengan batas u eksplisit (deterministik, tanpa estimasi prototipe)."""
    rank = {k: i for i, k in enumerate(order)}
    return _score(samples, rank,
                  lambda s: classify_by_bounds(unwrap_hue(lab_hue(s["a"], s["b"])), order, bounds))


def loo_evaluate(samples, order):
    """Validasi leave-one-out: prototipe dibangun ulang tanpa 1 sampel, sampel itu diklasifikasi."""
    rank = {k: i for i, k in enumerate(order)}
    labels = sorted({s["label"] for s in samples})
    scale_of = {l: next(s["skala"] for s in samples if s["label"] == l) for l in labels}
    sorted_a = {l: sorted(s["a"] for s in samples if s["label"] == l) for l in labels}
    sorted_b = {l: sorted(s["b"] for s in samples if s["label"] == l) for l in labels}

    correct = adjacent = 0
    conf = defaultdict(Counter)
    for s in samples:
        ladder = {}
        for l in labels:
            a_list, b_list = sorted_a[l], sorted_b[l]
            if l == s["label"]:
                a_list = list(a_list)
                a_list.pop(bisect.bisect_left(a_list, s["a"]))
                b_list = list(b_list)
                b_list.pop(bisect.bisect_left(b_list, s["b"]))
            if not a_list:
                continue
            ladder[scale_of[l]] = unwrap_hue(lab_hue(statistics.median(a_list),
                                                     statistics.median(b_list)))
        if len(ladder) < 2:
            continue
        pred = classify_u(unwrap_hue(lab_hue(s["a"], s["b"])), ladder)
        conf[s["skala"]][pred] += 1
        if pred == s["skala"]:
            correct += 1
        elif abs(rank[pred] - rank[s["skala"]]) == 1:
            adjacent += 1
    return correct, adjacent, len(samples), conf


def optimize_boundaries(samples, order, ladder, span=60.0, step=1.0, passes=3):
    """Optimasi 1-D batas kelas di ruang u untuk memaksimalkan akurasi klasifikasi.

    Mulai dari titik tengah antar prototipe, lalu coordinate descent.
    """
    bounds = [(ladder[order[i]] + ladder[order[i + 1]]) / 2.0 for i in range(len(order) - 1)]
    if not bounds:
        return bounds, 0.0
    best_acc = accuracy_by_bounds(samples, order, bounds)[0]
    for _ in range(passes):
        improved = False
        for j in range(len(bounds)):
            start = bounds[j]
            lo = bounds[j - 1] + 1.0 if j > 0 else start - span
            hi = bounds[j + 1] - 1.0 if j + 1 < len(bounds) else start + span
            value = max(lo, start - span)
            while value <= min(hi, start + span):
                cand = list(bounds)
                cand[j] = value
                acc = accuracy_by_bounds(samples, order, cand)[0]
                if acc > best_acc:
                    best_acc, bounds[j], improved = acc, value, True
                value += step
        if not improved:
            break
    return bounds, best_acc


def isotonic_pava(xs, ys):
    """Pool Adjacent Violators Algorithm untuk regresi isotonik y terhadap x."""
    order = sorted(range(len(xs)), key=lambda i: xs[i])
    x = [xs[i] for i in order]
    y = [ys[i] for i in order]
    w = [1.0] * len(y)
    i = 0
    while i < len(y) - 1:
        if y[i] > y[i + 1]:
            new_w = w[i] + w[i + 1]
            new_y = (y[i] * w[i] + y[i + 1] * w[i + 1]) / new_w
            y[i:i + 2] = [new_y]
            w[i:i + 2] = [new_w]
            x[i:i + 2] = [x[i]]
            i = max(i - 1, 0)
        else:
            i += 1
    return x, y


def build_sisa_waktu(rows):
    """Tabel sisa waktu tersimpan per skala per rentang suhu (bila CSV menyediakannya)."""
    table = defaultdict(lambda: defaultdict(list))
    for row in rows:
        if (row.get("domain_dataset") or "").strip() == "kalibrasi_buffer_pH":
            continue
        label = (row.get("label_kesegaran") or "").strip()
        temp = _num(row, "suhu_c")
        sisa = _num(row, "sisa_masa_simpan_jam")
        if label and temp is not None and sisa is not None:
            table[label][temp].append(sisa)
    out = {}
    for label, by_temp in table.items():
        out[label] = {str(int(t)): round(statistics.median(v), 1) for t, v in sorted(by_temp.items())}
    return out


# ---------------------------------------------------------------------------
# Main
# ---------------------------------------------------------------------------
def parse_scale_map(text):
    out = {}
    for part in text.split(","):
        part = part.strip()
        if not part:
            continue
        if "=" not in part:
            raise SystemExit(f"--scale-map tidak valid pada '{part}' (format Kelas=Skala)")
        k, v = part.split("=", 1)
        out[k.strip()] = int(v.strip())
    return out


def main():
    ap = argparse.ArgumentParser(description="Kalibrasi tangga warna kertas antosianin dari CSV.")
    ap.add_argument("--csv", default=DEFAULT_CSV)
    ap.add_argument("--out", default=DEFAULT_OUT)
    ap.add_argument("--scale-map", default=DEFAULT_SCALE_MAP,
                    help="Pemetaan kelas CSV ke skala 1-5, contoh: \"Segar=5,Basi=1\"")
    ap.add_argument("--class-col", default=None)
    ap.add_argument("--include-buffer", action="store_true",
                    help="Sertakan baris kalibrasi_buffer_pH ke prototipe kelas")
    ap.add_argument("--ladder-source", choices=["auto", "literature", "csv"], default="auto",
                    help="Tangga aktif: 'auto' pakai CSV bila layak, selain itu palet literatur repo")
    ap.add_argument("--ladder-end", choices=["auto", "yellow", "green"], default="auto",
                    help="Ujung tangga skala 1: 'yellow' (kubis/ubi ungu), 'green' (telang), atau 'auto' dari CSV")
    args = ap.parse_args()

    scale_map = parse_scale_map(args.scale_map)
    if not os.path.exists(args.csv):
        raise SystemExit(f"CSV tidak ditemukan: {args.csv}")

    rows, fieldnames = load_rows(args.csv)
    class_col = args.class_col or detect_class_column(fieldnames)
    if class_col != "label_kesegaran":
        for r in rows:
            r["label_kesegaran"] = r.get(class_col, "")
    print(f"[info] CSV      : {args.csv}")
    print(f"[info] kolom    : {len(fieldnames)} kolom, {len(rows)} baris")
    print(f"[info] kelas    : kolom '{class_col}' -> {scale_map}")

    samples, info = build_samples(rows, scale_map, args.include_buffer)
    if len(samples) < 10:
        raise SystemExit("Sampel pangan terlalu sedikit untuk kalibrasi.")
    print(f"[info] sampel   : {len(samples)} baris pangan "
          f"(buffer dilewati: {info['buffer_rows']}, tanpa RGB: {info['no_rgb']})")

    kept, removed = drop_outliers(samples)
    print(f"[info] pencilan : {len(removed)} baris dibuang (kriteria 3 x MAD pada a*, b*)")

    stats = class_stats(kept, scale_map)
    ladder = {st["skala"]: st["u"] for st in stats.values()}
    print("\n=== STATISTIK KELAS (median, setelah buang pencilan) ===")
    print(f"{'kelas':16s} {'skala':>5s} {'n':>5s} {'real':>5s} {'L*':>7s} {'a*':>8s} {'b*':>8s} "
          f"{'C*':>7s} {'h_deg':>7s} {'u':>7s}")
    for label, st in sorted(stats.items(), key=lambda kv: kv[1]["skala"]):
        print(f"{label:16s} {st['skala']:5d} {st['n']:5d} {st['n_real']:5d} {st['L']:7.2f} "
              f"{st['a']:+8.2f} {st['b']:+8.2f} {st['C']:7.2f} {st['h_deg']:7.1f} {st['u']:7.1f}")

    # --- ambang ---
    palest = min(stats.values(), key=lambda st: st["C_p5"])
    c_min = max(8.0, 0.6 * palest["C_p5"])
    within = [dab(s["a"], s["b"], stats[s["label"]]["a"], stats[s["label"]]["b"]) for s in kept]
    dab_max = 1.5 * percentile(within, 0.95)
    std_by_class = [max(statistics.pstdev([s["a"] for s in kept if s["label"] == l]),
                        statistics.pstdev([s["b"] for s in kept if s["label"] == l]))
                    for l in stats]
    max_std_ab = round(max(std_by_class), 2)

    # --- tangga, batas, validasi ---
    # Hanya kelas yang benar-benar ada di CSV yang dapat dievaluasi. Kelas yang
    # tidak ada tetap ditandai missing dan akan diisi palet literatur jika perlu.
    order = sorted(ladder)                      # skala menaik; pada data ini u juga menaik
    bounds, acc_bounds = optimize_boundaries(kept, order, ladder)
    loo_correct, loo_adj, total, conf = loo_evaluate(kept, order)

    # --- validasi: delta E antar kelas bersebelahan (urutan u) ---
    ordered = sorted(stats.items(), key=lambda kv: kv[1]["u"])
    deltas = []
    for (l0, s0), (l1, s1) in zip(ordered, ordered[1:]):
        d = dab(s0["a"], s0["b"], s1["a"], s1["b"])
        deltas.append({
            "antara": [l0, l1], "skala": [s0["skala"], s1["skala"]],
            "dE_ab": round(d, 2), "terpisah": d >= 12.0,
        })

    print("\n=== TANGGA (u monoton) ===")
    for label, st in ordered:
        print(f"  skala {st['skala']} ({label:15s}) u={st['u']:6.1f}  C*={st['C']:6.2f}")
    print("\n=== BATAS KELAS (optimasi 1-D di ruang u) ===")
    for i, b in enumerate(bounds):
        print(f"  skala {order[i]} | skala {order[i+1]}  ->  batas u = {b:.1f}")

    print("\n=== VALIDASI ===")
    print(f"  akurasi dengan batas teroptimasi : {acc_bounds}/{total} = {100.0 * acc_bounds / total:.1f}%")
    print(f"  akurasi leave-one-out            : {loo_correct}/{total} = {100.0 * loo_correct / total:.1f}%")
    print(f"  akurasi +/- 1 tingkat (LOO)      : {loo_correct + loo_adj}/{total} = "
          f"{100.0 * (loo_correct + loo_adj) / total:.1f}%")
    print("  matriks konfusi (baris=asli, kolom=prediksi):")
    allk = order
    print("        " + "".join(f"{k:>6d}" for k in allk))
    for k in allk:
        print(f"  {k:>4d}  " + "".join(f"{conf[k][p]:6d}" for p in allk))
    print("\n  jarak DeltaE*ab antar kelas bersebelahan:")
    for d in deltas:
        flag = "OK" if d["terpisah"] else "PERINGATAN: < 12, kelas sulit dibedakan kamera"
        print(f"    skala {d['skala'][0]} vs {d['skala'][1]}: dE_ab={d['dE_ab']:6.2f}  {flag}")

    # --- konsistensi tangga kalibrasi vs ambang gerbang ---
    inconsistencies = []
    cs = [st["C"] for st in stats.values()]
    if max(cs) < c_min:
        inconsistencies.append(
            f"semua kelas punya C* {min(cs):.1f}-{max(cs):.1f} < c_min {c_min:.1f}: "
            "gerbang chroma akan menolak sampel CSV-nya sendiri")
    for d in deltas:
        if d["dE_ab"] < dab_max:
            inconsistencies.append(
                f"jarak antar kelas skala {d['skala'][0]}-{d['skala'][1]} "
                f"(dE_ab={d['dE_ab']:.2f}) < dab_max {dab_max:.1f}: kelas saling tumpang tindih")
    if inconsistencies:
        print("\n[PERINGATAN KONSISTENSI]")
        for msg in inconsistencies:
            print("  - " + msg)

    # --- isotonic u -> TVB-N (bila ada) ---
    isotonic = None
    tv = [(unwrap_hue(lab_hue(_num(r, "a_star") or 0, _num(r, "b_star") or 0)), _num(r, "TVBN_mg_100g"))
          for r in rows if _num(r, "TVBN_mg_100g") is not None]
    if len(tv) >= 10:
        xs, ys = isotonic_pava([t[0] for t in tv], [t[1] for t in tv])
        isotonic = {"n": len(tv), "points": [[round(x, 1), round(y, 2)] for x, y in zip(xs, ys)]}
        print("\n=== ISOTONIK u -> TVB-N (mg/100g) ===")
        for x, y in zip(xs[::max(1, len(xs) // 10)], ys[::max(1, len(ys) // 10)]):
            print(f"  u={x:6.1f} -> TVB-N {y:6.2f}")

    sisa_waktu = build_sisa_waktu(rows)
    if sisa_waktu:
        print("\n=== SISA WAKTU SIMPAN (median jam, per kelas per suhu) ===")
        for label, by_temp in sisa_waktu.items():
            print(f"  {label:16s} {by_temp}")

    observed_scales = set(ladder)
    missing_classes = [k for k in range(1, 6) if k not in observed_scales]
    low_sample = sorted(l for l, st in stats.items() if st["n"] < 10)
    if missing_classes:
        print(f"[info] Skala {missing_classes} tidak ada di CSV (ditutup palet literatur bila ladder_source=literature).")
    if low_sample:
        print(f"[info] Kelas dengan sampel < 10: {low_sample}")

    # --- pilih tangga aktif (CSV hanya bila layak; selain itu palet literatur repo) ---
    csv_max_c = max((st["C"] for st in stats.values()), default=0.0)
    ladder_source = args.ladder_source
    if ladder_source == "auto":
        ladder_source = "csv" if csv_max_c >= LITERATURE_THRESHOLDS["c_min"] else "literature"

    ladder_end = detect_ladder_end(stats) if args.ladder_end == "auto" else args.ladder_end
    windows_map = LITERATURE_WINDOWS_GREEN if ladder_end == "green" else LITERATURE_WINDOWS_YELLOW

    if ladder_source == "literature":
        print(f"\n[TANGGA] Palet literatur repo dipakai (ladder_end={ladder_end}). CSV tidak layak: C* max {csv_max_c:.1f} "
              f"< c_min {LITERATURE_THRESHOLDS['c_min']:.0f}.")
        active_classes, lit_ladder = build_literature_classes(ladder_end)
        active_ladder = {str(k): round(lit_ladder[k], 2) for k in sorted(lit_ladder)}
        active_bounds = literature_bounds(lit_ladder)
        active_thresholds = dict(LITERATURE_THRESHOLDS)
        active_source = "default-literature"
    else:
        print(f"\n[TANGGA] Tangga CSV dipakai (ladder_end={ladder_end}, C* max {csv_max_c:.1f} "
              f">= c_min {c_min:.1f}).")
        # Hitung hue_lo / hue_hi dari batas teroptimasi di ruang u
        sorted_by_u = sorted(stats.items(), key=lambda kv: kv[1]["u"])
        class_bounds = {}
        for idx, (lbl, st) in enumerate(sorted_by_u):
            lo = 92.0 if idx == 0 else round(bounds[idx - 1], 2)
            hi = 394.0 if idx == len(sorted_by_u) - 1 else round(bounds[idx], 2)
            class_bounds[st["skala"]] = (lo, hi)

        active_classes = {
            str(st["skala"]): {
                "skala": st["skala"], "label": label, "hex": None, "rgb": None,
                "L": round(st["L"], 2), "a": round(st["a"], 2), "b": round(st["b"], 2),
                "C": round(st["C"], 2), "h_deg": round(st["h_deg"], 2), "u": round(st["u"], 2),
                "hue_lo": class_bounds[st["skala"]][0],
                "hue_hi": class_bounds[st["skala"]][1],
                "c_floor": round(max(6.0, 0.6 * st["C_p5"]), 1),
                "n": st["n"],
                "C_p5": round(st["C_p5"], 2),
                "source": "csv" if st["n"] >= 10 else "csv:low_sample",
            }
            for label, st in stats.items()
        }
        active_ladder = {str(k): round(v, 2) for k, v in sorted(ladder.items())}
        active_bounds = {f"{order[i]}|{order[i+1]}": round(bounds[i], 2) for i in range(len(bounds))}
        active_thresholds = {
            "c_min": round(c_min, 1), "dab_max": round(dab_max, 1),
            "max_std_ab": max_std_ab, "skin_max": DEFAULT_SKIN_MAX,
            "rect_min": DEFAULT_RECT_MIN, "L_min": DEFAULT_L_MIN,
            "glare_L": DEFAULT_GLARE_L, "glare_C": DEFAULT_GLARE_C,
            "glare_max": DEFAULT_GLARE_MAX, "conf_min": DEFAULT_CONF_MIN,
            "stable_frames": 5, "rearm_missing_s": 1.5, "rearm_index_delta": 0.5,
            "blur_var_min": LITERATURE_THRESHOLDS["blur_var_min"],
            "wb_neutral_c": LITERATURE_THRESHOLDS["wb_neutral_c"],
            "wb_conf_penalty": LITERATURE_THRESHOLDS["wb_conf_penalty"],
        }
        active_source = f"csv:{os.path.basename(args.csv)}"

    csv_observed = {
        "n_samples": total,
        "classes": {
            label: {
                "skala": st["skala"], "n": st["n"], "n_real": st["n_real"],
                "L": round(st["L"], 2), "a": round(st["a"], 2), "b": round(st["b"], 2),
                "C": round(st["C"], 2), "h_deg": round(st["h_deg"], 2), "u": round(st["u"], 2),
                "C_p5": round(st["C_p5"], 2), "iqr_a": round(st["iqr_a"], 2), "iqr_b": round(st["iqr_b"], 2),
            }
            for label, st in stats.items()
        },
        "ladder": {str(k): round(v, 2) for k, v in sorted(ladder.items())},
        "boundaries": {f"{order[i]}|{order[i+1]}": round(bounds[i], 2) for i in range(len(bounds))},
        "c_min_formula": round(c_min, 1),
        "dab_max_formula": round(dab_max, 1),
        "accuracy_bounds": round(acc_bounds / total, 4),
        "loo_accuracy": round(loo_correct / total, 4),
        "loo_accuracy_pm1": round((loo_correct + loo_adj) / total, 4),
        "confusion": {str(k): {str(p): conf[k][p] for p in allk} for k in allk},
        "adjacent_deltaE": deltas,
        "inconsistencies": inconsistencies,
    }

    adjacent_similar = any(not d["terpisah"] for d in deltas)
    out = {
        "version": datetime.now(timezone.utc).strftime("%Y-%m-%d"),
        "created_at": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        "source": active_source,
        "ladder_source": ladder_source,
        "ladder_end": ladder_end,
        "class_column": class_col,
        "scale_map": scale_map,
        "color_space": "CIELAB D65; u = h_deg + 360 bila h_deg < 45",
        "ladder": active_ladder,
        "boundaries": active_bounds,
        "classes": active_classes,
        "thresholds": active_thresholds,
        "validation": {
            "n_samples": total,
            "accuracy_bounds": round(acc_bounds / total, 4),
            "loo_accuracy": round(loo_correct / total, 4),
            "loo_accuracy_pm1": round((loo_correct + loo_adj) / total, 4),
            "confusion": {str(k): {str(p): conf[k][p] for p in allk} for k in allk},
            "adjacent_deltaE": deltas,
        },
        "csv_observed": csv_observed,
        "isotonic_tvbn": isotonic,
        "sisa_waktu_jam": sisa_waktu or None,
        "flags": {
            "missing_classes": missing_classes,
            "low_sample_classes": low_sample,
            "buffer_rows_excluded": info["buffer_rows"],
            "csv_max_chroma": round(csv_max_c, 2),
            "freshness_palette_changed": ladder_source == "literature",
            "blur_var_min_source": "assumed-default",
            "adjacent_classes_similar": adjacent_similar,
            "inconsistencies": inconsistencies,
        },
    }

    os.makedirs(os.path.dirname(os.path.abspath(args.out)), exist_ok=True)
    with open(args.out, "w", encoding="utf-8") as fh:
        json.dump(out, fh, indent=2, ensure_ascii=False)
    print(f"\n[simpan] {args.out}")


if __name__ == "__main__":
    main()
