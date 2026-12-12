"""
analyze_dataset.py
Fase 0: mempelajari dataset FreshScan dan menghasilkan angka + gambar pendukung.

Jalankan dari folder backend:
    python scripts/analyze_dataset.py

Keluaran:
    backend/reports/dataset_stats.json     (semua angka mentah)
    backend/reports/ref_colors.png         (swatch warna referensi per skala)
    backend/reports/hue_distribution.png   (sebaran hue per kelas -> cek tumpang tindih)
    backend/reports/feature_scatter.png    (sebaran a*/b* Lab per kelas)
"""

from __future__ import annotations

import csv
import json
import math
import statistics
from collections import Counter, defaultdict
from pathlib import Path

import cv2
import numpy as np
from sklearn.model_selection import LeaveOneOut, cross_val_predict
from sklearn.neighbors import KNeighborsClassifier
from sklearn.preprocessing import StandardScaler

BACKEND = Path(__file__).resolve().parents[1]
DATA_DIR = BACKEND / "dataset" / "data"
IMG_DIR = BACKEND / "dataset"
REPORT_DIR = BACKEND / "reports"

# Pemetaan kelas CSV -> skala kesegaran 1-5 (dasar: lihat dataset_report.md)
KELAS_TO_SKALA = {"0": 5, "1": 3, "2": 1}
KELAS_LABEL = {"0": "Segar", "1": "Mulai Menurun", "2": "Basi"}
# Warna tampilan memakai token skala dari spec (RGB).
SKALA_RGB = {5: (0x2E, 0x9E, 0x5B), 4: (0x2F, 0x7D, 0xD1), 3: (0xE0, 0xA8, 0x00),
             2: (0xE8, 0x59, 0x0C), 1: (0xD6, 0x28, 0x39)}

OUT = {}


# --------------------------------------------------------------------------- #
# Bantu
# --------------------------------------------------------------------------- #
def bgr(rgb):
    """RGB -> BGR untuk OpenCV."""
    return (rgb[2], rgb[1], rgb[0])


def hex_of(rgb):
    return "#{:02X}{:02X}{:02X}".format(*(int(round(c)) for c in rgb))


def median_channel(rows, col):
    return float(statistics.median(float(r[col]) for r in rows))


def median_rgb(rows, cols=("R", "G", "B")):
    return tuple(median_channel(rows, c) for c in cols)


def median_hsv_of_rgb(rgb):
    """HSV dari warna RGB 0-255; H derajat, S/V persen."""
    px = np.uint8([[[rgb[2], rgb[1], rgb[0]]]])  # 1 piksel BGR
    h, s, v = cv2.cvtColor(px, cv2.COLOR_BGR2HSV)[0, 0]
    return {"h_deg": round(float(h) * 2, 1), "s_pct": round(float(s) / 255 * 100, 1),
            "v_pct": round(float(v) / 255 * 100, 1)}


def circular_mean_deg(values):
    """Rata-rata arah untuk hue (menghindari masalah wrap 0/360)."""
    rad = np.radians(np.asarray(values, dtype=float) % 360.0)
    mean = math.degrees(math.atan2(float(np.sin(rad).mean()), float(np.cos(rad).mean())))
    return round(mean % 360.0, 1)


def rgb_to_lab(rgb):
    px = np.uint8([[[rgb[2], rgb[1], rgb[0]]]])
    lab = cv2.cvtColor(px, cv2.COLOR_BGR2LAB)[0, 0].astype(float)
    # OpenCV Lab 8-bit -> skala baku
    return {"L": round(float(lab[0]) * 100 / 255, 1),
            "a": round(float(lab[1]) - 128, 1),
            "b": round(float(lab[2]) - 128, 1)}


# --------------------------------------------------------------------------- #
# 1. Muat CSV
# --------------------------------------------------------------------------- #
csv_files = sorted(DATA_DIR.glob("*.csv"))
if not csv_files:
    raise SystemExit(f"Tidak ada CSV di {DATA_DIR}")
CSV_PATH = max(csv_files, key=lambda p: p.stat().st_size)
with CSV_PATH.open(newline="", encoding="utf-8") as f:
    rows = list(csv.DictReader(f))

food = [r for r in rows if r["jenis_makanan"] != "non_makanan"]

print("=" * 78)
print("FASE 0 - LAPORAN DATASET")
print("=" * 78)
print(f"\nberkas CSV : {CSV_PATH.name}")
print(f"jumlah baris: {len(rows)}   kolom: {len(rows[0])}")
print(f"urut kolom : {', '.join(rows[0].keys())}")

OUT["csv_file"] = CSV_PATH.name
OUT["n_rows"] = len(rows)
OUT["n_food_rows"] = len(food)
OUT["columns"] = list(rows[0].keys())

# --------------------------------------------------------------------------- #
# 2. Statistik kategorial
# --------------------------------------------------------------------------- #
print("\n--- 2. Statistik kategorial (semua baris) ---")
cats = {}
for key in ("domain_dataset", "jenis_makanan", "sumber_data", "label_kesegaran",
            "kode_kelas", "kategori_rekomendasi_simpan"):
    c = Counter(r[key] for r in rows)
    cats[key] = dict(c.most_common())
    print(f"  {key}:")
    for k, v in c.most_common():
        print(f"      {v:4d}  {k}")
OUT["categorical"] = cats

print("\n--- 2b. Baris kalibrasi buffer (non-makanan) ---")
kal = [r for r in rows if r["jenis_makanan"] == "non_makanan"]
print(f"  {len(kal)} baris kalibrasi pH; label kelasnya (0/1/2) TIDAK berkaitan dengan makanan.")
print(f"  -> dikeluarkan dari training; {len(food)} baris makanan tersisa.")
OUT["n_calibration_rows"] = len(kal)

# --------------------------------------------------------------------------- #
# 3. Ketidakseimbangan kelas & duplikat
# --------------------------------------------------------------------------- #
print("\n--- 3. Ketidakseimbangan kelas & duplikat (baris makanan) ---")
kelas_count = Counter(r["kode_kelas"] for r in food)
for k in sorted(kelas_count):
    print(f"  kelas {k} ({KELAS_LABEL[k]}): {kelas_count[k]}")
imbalance = max(kelas_count.values()) / min(kelas_count.values())
print(f"  rasio kelas terbesar/terkecil: {imbalance:.2f}")
OUT["class_counts"] = dict(kelas_count)
OUT["imbalance_ratio"] = round(imbalance, 2)

sig = Counter((r["R"], r["G"], r["B"], r["kode_kelas"]) for r in food)
print(f"  signature (R,G,B,kode_kelas) unik: {len(sig)} dari {len(food)} "
      f"-> {len(food) - len(sig)} baris kembar")

print("\n  sumber_data x kode_kelas (makanan):")
ct = Counter((r["sumber_data"], r["kode_kelas"]) for r in food)
src = defaultdict(dict)
for (s, k), v in sorted(ct.items()):
    src[s][k] = v
    print(f"      {s:24s} kelas {k}: {v}")
OUT["source_by_class"] = {k: dict(v) for k, v in src.items()}
real = sum(v for k, v in ct.items() if k[0] == "eksperimen_jurnal")
print(f"  baris hasil eksperimen nyata: {real} ({real / len(food) * 100:.1f}%)")
OUT["n_real_experiment_rows"] = real

# --------------------------------------------------------------------------- #
# 4. Warna referensi per skala
# --------------------------------------------------------------------------- #
print("\n--- 4. Warna referensi per skala (median kanal warna, baris makanan) ---")
ref = {}
for k in sorted(kelas_count):
    sub = [r for r in food if r["kode_kelas"] == k]
    rgb = median_rgb(sub)
    info = {
        "kode_kelas": k, "skala": KELAS_TO_SKALA[k], "label": KELAS_LABEL[k],
        "n": len(sub), "hex": hex_of(rgb),
        "rgb": [int(round(c)) for c in rgb],
        "hsv": median_hsv_of_rgb(rgb),
        "lab": rgb_to_lab(rgb),
        "hue_circular_mean_deg": circular_mean_deg([float(r["H_deg"]) for r in sub]),
        "hue_raw_median_deg": round(median_channel(sub, "H_deg"), 1),
    }
    ref[k] = info
    print(f"  kelas {k} -> skala {info['skala']} ({info['label']}), n={info['n']}")
    print(f"      hex={info['hex']}  rgb={info['rgb']}  hsv={info['hsv']}")
    print(f"      lab={info['lab']}  hue(circular)={info['hue_circular_mean_deg']} deg  "
          f"hue(median mentah)={info['hue_raw_median_deg']} deg")
OUT["reference_colors"] = ref

print("\n  pembanding: hanya baris eksperimen nyata (eksperimen_jurnal)")
real_ref = {}
for k in sorted(kelas_count):
    sub = [r for r in food if r["kode_kelas"] == k and r["sumber_data"] == "eksperimen_jurnal"]
    if not sub:
        continue
    rgb = median_rgb(sub)
    real_ref[k] = {"n": len(sub), "hex": hex_of(rgb),
                   "rgb": [int(round(c)) for c in rgb]}
    print(f"      kelas {k}: n={len(sub):3d} hex={hex_of(rgb)} rgb={real_ref[k]['rgb']}")
OUT["reference_colors_real_only"] = real_ref

# --------------------------------------------------------------------------- #
# 5. Sebaran & ketumpangtindihan
# --------------------------------------------------------------------------- #
print("\n--- 5. Sebaran warna per kelas (cek tumpang tindih) ---")
dist = {}
for k in sorted(kelas_count):
    sub = [r for r in food if r["kode_kelas"] == k]
    hs = sorted(float(r["H_deg"]) for r in sub)
    n = len(hs)
    q = lambda p: hs[min(n - 1, int(p * n))]
    d = {"min": round(hs[0], 1), "p25": round(q(.25), 1), "median": round(statistics.median(hs), 1),
         "p75": round(q(.75), 1), "max": round(hs[-1], 1),
         "S_median": round(median_channel(sub, "S_norm"), 3),
         "V_median": round(median_channel(sub, "V_norm"), 3),
         "a_median": round(median_channel(sub, "a_star"), 1),
         "b_median": round(median_channel(sub, "b_star"), 1)}
    dist[k] = d
    print(f"  kelas {k}: H min={d['min']:.0f} p25={d['p25']:.0f} med={d['median']:.0f} "
          f"p75={d['p75']:.0f} max={d['max']:.0f} | S={d['S_median']} V={d['V_median']} "
          f"| a*={d['a_median']} b*={d['b_median']}")
OUT["color_distribution"] = dist

print("\n  indikator kuat lain (tidak terlihat dari foto):")
for col, unit in (("TVBN_mg_100g", "mg/100g"), ("waktu_jam", "jam"),
                  ("persentase_masa_simpan", "%")):
    line = []
    for k in sorted(kelas_count):
        vals = [float(r[col]) for r in food
                if r["kode_kelas"] == k and str(r[col]).strip()]
        line.append(f"kelas {k}: med={statistics.median(vals):.1f}" if vals else f"kelas {k}: -")
    print(f"      {col} ({unit}): " + " | ".join(line))

# --------------------------------------------------------------------------- #
# 5b. Estimasi sisa masa simpan per kelas (dipakai untuk "estimasi simpan" di UI)
# --------------------------------------------------------------------------- #
print("\n--- 5b. Estimasi sisa masa simpan (kolom CSV, baris makanan) ---")
shelf = {}
for k in sorted(kelas_count):
    sub = [r for r in food if r["kode_kelas"] == k]
    vals = sorted(float(r["sisa_masa_simpan_jam"]) for r in sub
                  if str(r["sisa_masa_simpan_jam"]).strip())
    batas = [float(r["batas_basi_jam"]) for r in sub if str(r["batas_basi_jam"]).strip()]
    kat = Counter(r["kategori_rekomendasi_simpan"] for r in sub)
    aksi = Counter(r["rekomendasi_tindakan"] for r in sub)
    shelf[k] = {
        "n": len(vals),
        "sisa_jam_min": round(vals[0], 1) if vals else None,
        "sisa_jam_median": round(statistics.median(vals), 1) if vals else None,
        "sisa_jam_max": round(vals[-1], 1) if vals else None,
        "batas_basi_jam_set": sorted({round(b, 1) for b in batas}),
        "kategori": dict(kat.most_common()),
        "tindakan": dict(aksi.most_common()),
    }
    print(f"  kelas {k} (skala {KELAS_TO_SKALA[k]}): n={len(vals)} sisa_jam "
          f"min={shelf[k]['sisa_jam_min']} med={shelf[k]['sisa_jam_median']} "
          f"max={shelf[k]['sisa_jam_max']} | batas_basi_jam={shelf[k]['batas_basi_jam_set']}")
    for name, v in kat.most_common():
        print(f"      {v:4d}  {name}")
OUT["remaining_shelf_life"] = shelf

# --------------------------------------------------------------------------- #
# 6. Separabilitas warna (kNN LOO) - menjawab "apakah kelas tumpang tindih"
# --------------------------------------------------------------------------- #
print("\n--- 6. Separabilitas warna: kNN(k=5) leave-one-out pada baris makanan ---")
y = np.array([int(r["kode_kelas"]) for r in food])
classes = sorted(int(k) for k in kelas_count)
feature_sets = {
    "HSV (H_norm,S_norm,V_norm)": ["H_norm", "S_norm", "V_norm"],
    "Lab (a_star,b_star)": ["a_star", "b_star"],
    "RGB": ["R", "G", "B"],
    "HSV+Lab": ["H_norm", "S_norm", "V_norm", "a_star", "b_star"],
}
sep = {}
for name, cols in feature_sets.items():
    X = np.array([[float(r[c]) for c in cols] for r in food])
    Xs = StandardScaler().fit_transform(X)
    pred = cross_val_predict(KNeighborsClassifier(n_neighbors=5), Xs, y,
                             cv=LeaveOneOut())
    acc = float((pred == y).mean())
    cm = np.zeros((len(classes), len(classes)), dtype=int)
    for t, p in zip(y, pred):
        cm[classes.index(t), classes.index(p)] += 1
    recall = {k: (cm[i, i] / cm[i].sum() if cm[i].sum() else 0.0)
              for i, k in enumerate(classes)}
    sep[name] = {"accuracy": round(acc, 3),
                 "recall": {str(k): round(v, 3) for k, v in recall.items()},
                 "confusion": cm.tolist(), "classes": classes}
    print(f"  {name:28s} akurasi={acc:.3f}  recall=" +
          " ".join(f"k{k}={recall[k]:.2f}" for k in classes))
    print(f"      confusion (baris=aktual, kolom=prediksi) urut {classes}:")
    for i, k in enumerate(classes):
        print(f"        kelas {k}: {cm[i].tolist()}")
OUT["separability"] = sep

# baseline: tebak kelas mayoritas
major = max(kelas_count.values()) / len(food)
print(f"  baseline tebak kelas mayoritas: {major:.3f}")
OUT["majority_baseline"] = round(major, 3)

# --------------------------------------------------------------------------- #
# 6b. Evaluasi group-aware: baris interpolasi berasal dari sampel yang sama,
#     jadi LOO biasa bisa "bocor". Kelompokkan per (jenis, suhu, waktu).
# --------------------------------------------------------------------------- #
from sklearn.model_selection import LeaveOneGroupOut  # noqa: E402

groups = np.array([f'{r["jenis_makanan"]}|{r["suhu_c"]}|{r["waktu_jam"]}' for r in food])
uniq, counts = np.unique(groups, return_counts=True)
print(f"\n--- 6b. Group-aware (kelompok = jenis_makanan|suhu|waktu) ---")
print(f"  jumlah kelompok: {len(uniq)} | ukuran kelompok: "
      f"min={counts.min()} med={int(np.median(counts))} max={counts.max()}")
print(f"  kelompok berisi >1 baris (dugaan replika/interpolasi): "
      f"{int((counts > 1).sum())} -> {int(counts[counts > 1].sum())} baris")
OUT["n_groups"] = int(len(uniq))
OUT["n_groups_multirow"] = int((counts > 1).sum())

group_sep = {}
for name, cols in feature_sets.items():
    X = np.array([[float(r[c]) for c in cols] for r in food])
    Xs = StandardScaler().fit_transform(X)
    pred = cross_val_predict(KNeighborsClassifier(n_neighbors=5), Xs, y,
                             cv=LeaveOneGroupOut(), groups=groups)
    acc = float((pred == y).mean())
    cm = np.zeros((len(classes), len(classes)), dtype=int)
    for t, p in zip(y, pred):
        cm[classes.index(t), classes.index(p)] += 1
    recall = {k: (cm[i, i] / cm[i].sum() if cm[i].sum() else 0.0)
              for i, k in enumerate(classes)}
    group_sep[name] = {"accuracy": round(acc, 3),
                       "recall": {str(k): round(v, 3) for k, v in recall.items()},
                       "confusion": cm.tolist()}
    print(f"  {name:28s} akurasi={acc:.3f}  recall=" +
          " ".join(f"k{k}={recall[k]:.2f}" for k in classes))
    print(f"      confusion (baris=aktual, kolom=prediksi) urut {classes}:")
    for i, k in enumerate(classes):
        print(f"        kelas {k}: {cm[i].tolist()}")
OUT["separability_grouped"] = group_sep

# Evaluasi hanya pada baris eksperimen nyata (latih dari sisa)
print("\n  evaluasi silang pada baris eksperimen nyata saja (latih: interpolasi, uji: eksperimen):")
real_idx = np.array([i for i, r in enumerate(food) if r["sumber_data"] == "eksperimen_jurnal"])
interp_idx = np.array([i for i, r in enumerate(food) if r["sumber_data"] != "eksperimen_jurnal"])
real_eval = {}
if len(real_idx) and len(interp_idx):
    for name, cols in feature_sets.items():
        X = np.array([[float(r[c]) for c in cols] for r in food])
        sc = StandardScaler().fit(X[interp_idx])
        model = KNeighborsClassifier(n_neighbors=5).fit(sc.transform(X[interp_idx]), y[interp_idx])
        pred = model.predict(sc.transform(X[real_idx]))
        acc = float((pred == y[real_idx]).mean())
        real_eval[name] = round(acc, 3)
        print(f"    {name:28s} akurasi={acc:.3f}  (n_uji={len(real_idx)})")
OUT["real_rows_eval"] = real_eval


# --------------------------------------------------------------------------- #
# 7. Deteksi kertas pada gambar
# --------------------------------------------------------------------------- #
print("\n--- 7. Deteksi kertas indikator (bagian 5.1) ---")
print("  CSV tidak memuat gambar, jadi pengujian ini tidak bisa dijalankan pada dataset.")
img_dirs = [d for d in sorted(IMG_DIR.iterdir()) if d.is_dir() and d.name.isdigit()]
n_img = 0
sizes = Counter()
for d in img_dirs:
    for p in d.glob("*.jpg"):
        n_img += 1
        img = cv2.imread(str(p))
        if img is not None:
            sizes[(img.shape[1], img.shape[0])] += 1
print(f"  Gambar yang tersedia hanya di {IMG_DIR.name}/1..5: {n_img} berkas, "
      f"ukuran {dict(sizes)} (sintetis, lihat make_synthetic_dataset.py).")
print("  -> Pengujian locate_indicator menyusul di Fase 1 pada gambar sintetis ini.")
OUT["n_synthetic_images"] = n_img
OUT["synthetic_image_sizes"] = {f"{w}x{h}": c for (w, h), c in sizes.items()}

# --------------------------------------------------------------------------- #
# 8. Gambar pendukung
# --------------------------------------------------------------------------- #
REPORT_DIR.mkdir(parents=True, exist_ok=True)

# 8a. Swatch warna referensi
W, H = 900, 300
canvas = np.full((H, W, 3), 255, np.uint8)
canvas[:] = (246, 245, 242)  # bg terang token desain
block_w = (W - 120) // 3
for i, k in enumerate(sorted(kelas_count)):
    info = ref[k]
    x0 = 60 + i * block_w
    y0, y1 = 60, 200
    cv2.rectangle(canvas, (x0, y0), (x0 + block_w - 30, y1), bgr(info["rgb"]), -1)
    cv2.rectangle(canvas, (x0, y0), (x0 + block_w - 30, y1), (200, 200, 196), 1)
    cv2.putText(canvas, f"skala {info['skala']} - {info['label']}", (x0, y0 - 20),
                cv2.FONT_HERSHEY_SIMPLEX, 0.55, (27, 27, 24), 1, cv2.LINE_AA)
    cv2.putText(canvas, info["hex"], (x0, y1 + 30), cv2.FONT_HERSHEY_SIMPLEX, 0.6,
                (27, 27, 24), 1, cv2.LINE_AA)
    cv2.putText(canvas, f"n={info['n']}  H={info['hsv']['h_deg']}deg", (x0, y1 + 58),
                cv2.FONT_HERSHEY_SIMPLEX, 0.5, (107, 106, 99), 1, cv2.LINE_AA)
cv2.imwrite(str(REPORT_DIR / "ref_colors.png"), canvas)

# 8b. Distribusi hue per kelas
W, H = 900, 440
canvas = np.full((H, W, 3), 255, np.uint8)
canvas[:] = (246, 245, 242)
L, R, T, B = 70, W - 40, 40, H - 60
bins = np.arange(0, 361, 10)
for k in sorted(kelas_count):
    hs = [float(r["H_deg"]) for r in food if r["kode_kelas"] == k]
    hist, _ = np.histogram(hs, bins=bins)
    hist = hist / max(1, hist.max())
    pts = []
    for i, v in enumerate(hist):
        x = int(L + (bins[i] / 360) * (R - L))
        y = int(B - v * (B - T))
        pts.append((x, y))
    cv2.polylines(canvas, [np.array(pts, np.int32)], False, bgr(SKALA_RGB[KELAS_TO_SKALA[k]]), 2)
cv2.line(canvas, (L, B), (R, B), (120, 120, 116), 1)
cv2.line(canvas, (L, T), (L, B), (120, 120, 116), 1)
for deg in range(0, 361, 60):
    x = int(L + (deg / 360) * (R - L))
    cv2.line(canvas, (x, B), (x, B + 5), (120, 120, 116), 1)
    cv2.putText(canvas, f"{deg}", (x - 12, B + 24), cv2.FONT_HERSHEY_SIMPLEX, 0.45,
                (107, 106, 99), 1, cv2.LINE_AA)
cv2.putText(canvas, "Sebaran hue per kelas (sumbu-x: derajat, sumbu-y: frekuensi ternormalisasi)",
            (L, T - 15), cv2.FONT_HERSHEY_SIMPLEX, 0.5, (27, 27, 24), 1, cv2.LINE_AA)
for i, k in enumerate(sorted(kelas_count)):
    cv2.line(canvas, (R - 190, T + 15 + i * 22), (R - 160, T + 15 + i * 22),
             bgr(SKALA_RGB[KELAS_TO_SKALA[k]]), 3)
    cv2.putText(canvas, f"kelas {k} ({KELAS_LABEL[k]})", (R - 152, T + 20 + i * 22),
                cv2.FONT_HERSHEY_SIMPLEX, 0.45, (27, 27, 24), 1, cv2.LINE_AA)
cv2.imwrite(str(REPORT_DIR / "hue_distribution.png"), canvas)

# 8c. Sebaran a*/b* Lab
W, H = 760, 620
canvas = np.full((H, W, 3), 255, np.uint8)
canvas[:] = (246, 245, 242)
L, R, T, B = 70, W - 40, 50, H - 60
avals = [float(r["a_star"]) for r in food]
bvals = [float(r["b_star"]) for r in food]
amin, amax = min(avals) - 2, max(avals) + 2
bmin, bmax = min(bvals) - 2, max(bvals) + 2
for r in food:
    x = int(L + (float(r["b_star"]) - bmin) / (bmax - bmin) * (R - L))
    y = int(B - (float(r["a_star"]) - amin) / (amax - amin) * (B - T))
    k = r["kode_kelas"]
    cv2.circle(canvas, (x, y), 3, bgr(SKALA_RGB[KELAS_TO_SKALA[k]]), -1)
cv2.line(canvas, (L, B), (R, B), (120, 120, 116), 1)
cv2.line(canvas, (L, T), (L, B), (120, 120, 116), 1)
cv2.putText(canvas, "a* (vertikal) vs b* (horizontal) - ruang Lab", (L, T - 20),
            cv2.FONT_HERSHEY_SIMPLEX, 0.55, (27, 27, 24), 1, cv2.LINE_AA)
cv2.putText(canvas, f"a*: {amin:.0f}..{amax:.0f}", (L, B + 24),
            cv2.FONT_HERSHEY_SIMPLEX, 0.45, (107, 106, 99), 1, cv2.LINE_AA)
cv2.putText(canvas, f"b*: {bmin:.0f}..{bmax:.0f}", (R - 120, B + 24),
            cv2.FONT_HERSHEY_SIMPLEX, 0.45, (107, 106, 99), 1, cv2.LINE_AA)
for i, k in enumerate(sorted(kelas_count)):
    cv2.circle(canvas, (R - 180, T + 15 + i * 22), 4, bgr(SKALA_RGB[KELAS_TO_SKALA[k]]), -1)
    cv2.putText(canvas, f"kelas {k} ({KELAS_LABEL[k]})", (R - 168, T + 20 + i * 22),
                cv2.FONT_HERSHEY_SIMPLEX, 0.45, (27, 27, 24), 1, cv2.LINE_AA)
cv2.imwrite(str(REPORT_DIR / "feature_scatter.png"), canvas)

with (REPORT_DIR / "dataset_stats.json").open("w", encoding="utf-8") as f:
    json.dump(OUT, f, indent=2, ensure_ascii=False)

print(f"\nGambar + stats disimpan di: {REPORT_DIR}")
