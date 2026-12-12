"""
scripts/validate_features.py
Poin 7: validasi fitur — pastikan fitur yang dihitung lewat PIPELINE APLIKASI
dari sebuah gambar benar-benar sama dengan fitur dari nilai CSV untuk SAMPEL YANG
SAMA.

Konteks dataset: proyek ini TIDAK punya foto asli, hanya 150 gambar sintetis
(`dataset/1..5/sintetis_*.jpg`) yang warnanya pun tidak sama dengan kelas CSV.
Karena itu validasi dilakukan dengan dua cara:

  A. ROUND-TRIP (uji utama): untuk setiap baris CSV (kolom R,G,B), gambar ulang
     "foto" buatan yang berisi warna baris itu sebagai kertas indikator di atas
     latar netral (PNG lossless), lalu jalankan pipeline aplikasi:
         locate_indicator -> crop_box -> inner_roi -> measure_roi_color
         -> feature_vector
     Fitur hasil pipeline dibandingkan dengan `feature_vector(row R,G,B)` dari
     baris yang sama. Bila pipeline konsisten, selisihnya harus ~0.

  B. GAMBAR SINTETIS (uji sekunder): jalankan pipeline pada dataset/1..5 lalu
     bandingkan dengan median kelas CSV. Hasilnya dilaporkan apa adanya; gambar
     sintetis bukan foto sampel CSV sehingga tidak bisa memvalidasi nilai CSV.

Keluaran:
    - ringkasan tabel ke stdout
    - backend/reports/feature_validation.json

Perintah (dari folder backend):
    python -m scripts.validate_features
"""

from __future__ import annotations

import argparse
import csv
import json
from collections import defaultdict
from pathlib import Path

import cv2
import numpy as np

from ml.features import (DEFAULT_FEATURE_SET, ROI_INNER_RATIO, color_report,
                         crop_box, delta_e76, feature_names, feature_vector,
                         inner_roi, measure_roi_color, rgb_to_lab)
from ml.locate import locate_indicator
from ml.meta import BACKEND_DIR, KELAS_TO_SKALA

DATASET_DIR = BACKEND_DIR / "dataset"
REPORT_DIR = BACKEND_DIR / "reports"
REPORT_PATH = REPORT_DIR / "feature_validation.json"

CSV_SCALES = sorted(set(KELAS_TO_SKALA.values()))          # [1, 3, 5]
IMG_SCALES = [1, 2, 3, 4, 5]                                # folder dataset/1..5
FEATS = feature_names(DEFAULT_FEATURE_SET)

# Latar netral (token tema terang) + ukuran uji "foto" buatan.
BG_RGB = (239, 237, 232)        # surface-2, netral (saturasi rendah)
IMG_SIZE = (480, 360)           # (w, h)
PAPER_W, PAPER_H = 0.70, 0.80   # porsi kertas di tengah (menutup ROI fallback 50%)


# --------------------------------------------------------------------------- #
# Sisi CSV
# --------------------------------------------------------------------------- #
def find_csv(dataset_dir: Path) -> Path:
    candidates = sorted((dataset_dir / "data").glob("*.csv"))
    if not candidates:
        candidates = sorted(dataset_dir.glob("*.csv"))
    if not candidates:
        raise SystemExit(f"Tidak ada CSV di {dataset_dir}")
    return max(candidates, key=lambda p: p.stat().st_size)


def load_food_rows(csv_path: Path):
    with csv_path.open(newline="", encoding="utf-8") as f:
        return [r for r in csv.DictReader(f) if r["jenis_makanan"] != "non_makanan"]


def row_rgb(row):
    return (float(row["R"]), float(row["G"]), float(row["B"]))


def csv_class_median(rows):
    """Median RGB per kelas CSV (0/1/2) -> dipetakan ke skala UI."""
    by_class = defaultdict(list)
    for r in rows:
        by_class[int(r["kode_kelas"])].append(row_rgb(r))
    out = {}
    for kelas, rgbs in by_class.items():
        med = tuple(float(v) for v in np.median(np.array(rgbs, dtype=float), axis=0))
        out[KELAS_TO_SKALA[kelas]] = {
            "kelas": kelas, "n": len(rgbs), "median_rgb": med,
            "color": color_report(med),
        }
    return out


# --------------------------------------------------------------------------- #
# Pipeline aplikasi pada satu gambar
# --------------------------------------------------------------------------- #
def measure_image(img_bgr):
    """locate_indicator -> crop_box -> inner_roi -> warna median -> fitur."""
    loc = locate_indicator(img_bgr, None)            # mode aplikasi: deteksi otomatis
    roi = inner_roi(crop_box(img_bgr, loc["roi_box"]), ROI_INNER_RATIO)
    rgb = measure_roi_color(roi)
    return rgb, feature_vector(rgb, DEFAULT_FEATURE_SET), loc


def render_paper(rgb, size=IMG_SIZE):
    """Buat gambar uji: latar netral + satu kertas berwarna `rgb` di tengah."""
    w, h = size
    img = np.zeros((h, w, 3), np.uint8)
    img[:] = (int(BG_RGB[2]), int(BG_RGB[1]), int(BG_RGB[0]))
    pw, ph = int(w * PAPER_W), int(h * PAPER_H)
    x, y = (w - pw) // 2, (h - ph) // 2
    img[y:y + ph, x:x + pw] = (int(rgb[2]), int(rgb[1]), int(rgb[0]))
    return img


def encode_png(img):
    ok, buf = cv2.imencode(".png", img)
    if not ok:
        raise RuntimeError("Gagal encode PNG")
    return buf


def round_trip(rows):
    """
    Untuk tiap baris CSV: render foto dari RGB baris -> pipeline -> fitur,
    lalu bandingkan dengan fitur CSV baris itu. Harus sama (~0).
    """
    per_feat_max = {k: 0.0 for k in FEATS}
    per_feat_sum = {k: 0.0 for k in FEATS}
    de_list = []
    rgb_delta_list = []
    worst = None
    n = 0
    for r in rows:
        rgb = row_rgb(r)
        png = encode_png(render_paper(rgb))
        img = cv2.imdecode(np.frombuffer(png.tobytes(), np.uint8), cv2.IMREAD_COLOR)
        m_rgb, m_feat, _ = measure_image(img)
        c_feat = feature_vector(rgb, DEFAULT_FEATURE_SET)
        d = np.abs(m_feat - c_feat)
        for k, v in zip(FEATS, d):
            per_feat_max[k] = max(per_feat_max[k], float(v))
            per_feat_sum[k] += float(v)
        de = delta_e76(rgb_to_lab(*m_rgb), rgb_to_lab(*rgb))
        de_list.append(de)
        rgb_delta_list.append(max(abs(a - b) for a, b in zip(m_rgb, rgb)))
        if worst is None or de > worst["delta_e76"]:
            worst = {"sample_id": r.get("sample_id"), "csv_rgb": [round(v, 1) for v in rgb],
                     "measured_rgb": [round(v, 2) for v in m_rgb],
                     "delta_e76": round(de, 3)}
        n += 1
    return {
        "n_rows": n,
        "max_abs_delta_per_feature": {k: round(v, 6) for k, v in per_feat_max.items()},
        "mean_abs_delta_per_feature": {k: round(v / n, 6) if n else 0.0
                                       for k, v in per_feat_sum.items()},
        "max_feature_delta": round(max(per_feat_max.values()), 6) if n else 0.0,
        "max_delta_rgb_channel": round(max(rgb_delta_list), 4) if n else 0.0,
        "delta_e76_max": round(max(de_list), 4) if n else 0.0,
        "delta_e76_mean": round(sum(de_list) / n, 4) if n else 0.0,
        "worst_sample": worst,
    }


def image_stats(folder: Path):
    """Ringkasan warna terukur dari semua gambar dalam satu folder skala."""
    files = sorted(folder.glob("*.jpg")) + sorted(folder.glob("*.png"))
    if not files:
        return None
    rgbs, found = [], 0
    for fp in files:
        img = cv2.imread(str(fp), cv2.IMREAD_COLOR)
        if img is None:
            continue
        rgb, _, loc = measure_image(img)
        rgbs.append(rgb)
        found += int(bool(loc["found"]))
    if not rgbs:
        return None
    arr = np.array(rgbs, dtype=float)
    return {
        "n_images": len(rgbs),
        "n_paper_found": found,
        "mean_rgb": tuple(float(v) for v in arr.mean(axis=0)),
        "std_rgb": tuple(float(v) for v in arr.std(axis=0)),
        "color": color_report(arr.mean(axis=0)),
    }


# --------------------------------------------------------------------------- #
# Alur utama
# --------------------------------------------------------------------------- #
def main():
    parser = argparse.ArgumentParser(description="Validasi fitur pipeline vs CSV (Poin 7)")
    parser.add_argument("--dataset", default=str(DATASET_DIR))
    parser.add_argument("--out", default=str(REPORT_PATH))
    parser.add_argument("--max-rows", type=int, default=0,
                        help="batasi jumlah baris CSV untuk round-trip (0 = semua)")
    args = parser.parse_args()

    dataset_dir = Path(args.dataset)
    csv_path = find_csv(dataset_dir)
    rows = load_food_rows(csv_path)
    print("=" * 78)
    print("VALIDASI FITUR: PIPELINE APLIKASI vs CSV")
    print("=" * 78)
    print(f"dataset CSV : {csv_path.name}  ({len(rows)} baris makanan)")
    print(f"fitur ({len(FEATS)}): {', '.join(FEATS)}")

    # --- A. Round-trip: CSV -> gambar -> pipeline -> fitur -------------------- #
    rt_rows = rows[:args.max_rows] if args.max_rows else rows
    print(f"\n--- A. Round-trip (CSV -> gambar PNG -> pipeline -> fitur), "
          f"{len(rt_rows)} baris ---")
    rt = round_trip(rt_rows)
    print(f"  Δfitur maks (semua fitur, semua baris) = {rt['max_feature_delta']}")
    print(f"  ΔRGB maks per kanal                    = {rt['max_delta_rgb_channel']} "
          f"(kanal 0-255)")
    print(f"  ΔE76: maks={rt['delta_e76_max']} rata-rata={rt['delta_e76_mean']}")
    print(f"  baris terburuk: {rt['worst_sample']}")
    print("  Δ rata-rata tiap fitur:")
    for k in FEATS:
        print(f"    {k:>8s}: maks={rt['max_abs_delta_per_feature'][k]:.6f} "
              f"rata2={rt['mean_abs_delta_per_feature'][k]:.6f}")
    # Pipeline dikatakan konsisten bila selisih fitur praktis nol.
    rt_ok = rt["max_feature_delta"] < 1e-6 and rt["max_delta_rgb_channel"] < 0.5
    print(f"  Verdict A: pipeline {'KONSISTEN' if rt_ok else 'MENYIMPANG'} "
          f"dengan definisi fitur CSV.")

    # --- B. Gambar sintetis (sekunder) --------------------------------------- #
    print("\n--- B. Gambar sintetis dataset/1..5 vs median kelas CSV (sekunder) ---")
    csv_med = csv_class_median(rows)
    for s in CSV_SCALES:
        c = csv_med[s]
        print(f"  CSV skala {s} (kelas {c['kelas']}): {c['color']['hex']} "
              f"rgb={tuple(round(v) for v in c['median_rgb'])} n={c['n']} "
              f"-> {c['color']['name']}")
    img_stats = {}
    for s in IMG_SCALES:
        st = image_stats(dataset_dir / str(s))
        img_stats[s] = st
        if not st:
            continue
        print(f"  gambar skala {s}: {st['n_images']} foto, kertas terdeteksi "
              f"{st['n_paper_found']}/{st['n_images']}, warna rata2 "
              f"{st['color']['hex']} -> {st['color']['name']}")

    synth_cmp = {}
    for s in CSV_SCALES:
        st = img_stats.get(s)
        if not st:
            continue
        m_rgb, c_rgb = st["mean_rgb"], csv_med[s]["median_rgb"]
        synth_cmp[str(s)] = {
            "delta_rgb": [round(a - b, 2) for a, b in zip(m_rgb, c_rgb)],
            "delta_e76": round(delta_e76(rgb_to_lab(*m_rgb), rgb_to_lab(*c_rgb)), 2),
            "photo_color_name": st["color"]["name"],
            "csv_color_name": csv_med[s]["color"]["name"],
        }
    for s in CSV_SCALES:
        c = synth_cmp.get(str(s))
        if c:
            print(f"  skala {s}: ΔRGB(G-P)={c['delta_rgb']} ΔE76={c['delta_e76']} | "
                  f"nama foto '{c['photo_color_name']}' vs CSV '{c['csv_color_name']}'")

    # --- laporan -------------------------------------------------------------- #
    report = {
        "dataset_file": csv_path.name,
        "n_food_rows": len(rows),
        "feature_set": DEFAULT_FEATURE_SET,
        "feature_names": FEATS,
        "method": ("A. round-trip render warna baris CSV -> pipeline aplikasi; "
                   "B. pipeline pada 150 gambar sintetis (bukan foto sampel CSV)."),
        "A_round_trip": {**rt, "consistent": bool(rt_ok)},
        "B_synthetic_images": {
            "note": ("Gambar sintetis dataset/1..5 warnanya tidak berasal dari kelas CSV, "
                     "sehingga tidak dapat memvalidasi nilai fitur CSV."),
            "image_stats": {str(k): v for k, v in img_stats.items() if v},
            "vs_csv_median": synth_cmp,
        },
        "csv_class_median": {str(k): v for k, v in csv_med.items()},
    }
    out = Path(args.out)
    out.parent.mkdir(parents=True, exist_ok=True)
    with out.open("w", encoding="utf-8") as f:
        json.dump(report, f, indent=2, ensure_ascii=False)
    print(f"\nLaporan JSON: {out}")


if __name__ == "__main__":
    main()
