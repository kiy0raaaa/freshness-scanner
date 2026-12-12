"""
ml/train.py
Latih model kesegaran dari dataset (CSV tabular) dan simpan model + meta.

Perintah (jalankan dari folder backend):
    python -m ml.train --dataset dataset

Prosedur:
  1. Muat CSV, buang baris non-makanan (kalibrasi buffer), petakan kelas -> skala.
  2. Bangun fitur dari kolom R,G,B (satu sumber kebenaran dengan inference).
  3. Bandingkan beberapa set fitur x beberapa model dengan validasi silang
     group-aware (kelompok = jenis_makanan|suhu|waktu) supaya tidak bocor.
  4. Latih ulang model terbaik pada seluruh data + kalibrasi probabilitas.
  5. Hitung warna referensi tiap skala (median kanal) dan simpan ke model_meta.json.
  6. Simpan gambar confusion matrix ke reports/confusion_matrix.png.
"""

from __future__ import annotations

import argparse
import csv
import json
from collections import Counter, defaultdict
from pathlib import Path

import cv2
import joblib
import numpy as np
from sklearn.calibration import CalibratedClassifierCV
from sklearn.ensemble import GradientBoostingClassifier, RandomForestClassifier
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import (accuracy_score, confusion_matrix, f1_score,
                             mean_absolute_error, recall_score)
from sklearn.model_selection import (LeaveOneGroupOut, LeaveOneOut,
                                     cross_val_predict)
from sklearn.neighbors import KNeighborsClassifier
from sklearn.pipeline import Pipeline
from sklearn.preprocessing import StandardScaler
from sklearn.svm import SVC

from .features import (DEFAULT_FEATURE_SET, FEATURE_SETS, color_report,
                       feature_names, feature_vector)
from .meta import (BACKEND_DIR, DEFAULT_CONFIDENCE_THRESHOLD, DEFAULT_META_PATH,
                   DEFAULT_MODEL_PATH, KELAS_LABEL, KELAS_TO_SKALA, SCALE_INFO,
                   SHELF_LIFE, SHELF_LIFE_NOTE, version_stamp)

REPORT_DIR = BACKEND_DIR / "reports"
CLASSES = [1, 3, 5]           # skala yang ada di dataset (kelas 0/1/2 dipetakan kesini)


# --------------------------------------------------------------------------- #
# Data
# --------------------------------------------------------------------------- #
def find_csv(dataset_dir: Path) -> Path:
    candidates = sorted((dataset_dir / "data").glob("*.csv"))
    if not candidates:
        candidates = sorted(dataset_dir.glob("*.csv"))
    if not candidates:
        raise SystemExit(f"Tidak ada CSV di {dataset_dir}")
    return max(candidates, key=lambda p: p.stat().st_size)


def load_rows(csv_path: Path):
    """Baris makanan saja (buang kalibrasi buffer non-makanan)."""
    with csv_path.open(newline="", encoding="utf-8") as f:
        rows = [r for r in csv.DictReader(f) if r["jenis_makanan"] != "non_makanan"]
    return rows


def row_rgb(row):
    return (float(row["R"]), float(row["G"]), float(row["B"]))


def build_matrix(rows, feature_set):
    X = np.array([feature_vector(row_rgb(r), feature_set) for r in rows])
    y = np.array([KELAS_TO_SKALA[int(r["kode_kelas"])] for r in rows])
    groups = np.array([f'{r["jenis_makanan"]}|{r["suhu_c"]}|{r["waktu_jam"]}' for r in rows])
    return X, y, groups


# --------------------------------------------------------------------------- #
# Model
# --------------------------------------------------------------------------- #
def candidate_models(seed=42):
    # n_jobs=1 sengaja: CV memanggil fit ratusan kali, banyak thread justru
    # saling berebut CPU (terutama di WSL) dan membuat proses jauh lebih lambat.
    return {
        "Random Forest": RandomForestClassifier(n_estimators=200, n_jobs=1, random_state=seed),
        "k-NN (k=5)": Pipeline([("scaler", StandardScaler()),
                                ("clf", KNeighborsClassifier(n_neighbors=5, n_jobs=1))]),
        "SVM RBF": Pipeline([("scaler", StandardScaler()),
                             ("clf", SVC(C=3.0, gamma="scale", random_state=seed))]),
        "Logistic Regression": Pipeline([("scaler", StandardScaler()),
                                         ("clf", LogisticRegression(max_iter=2000))]),
        "Gradient Boosting": GradientBoostingClassifier(random_state=seed),
    }


def scores(y_true, y_pred, labels=CLASSES):
    """Akurasi, macro-F1, MAE skala, akurasi toleransi +-1, recall per kelas."""
    y_true, y_pred = np.asarray(y_true), np.asarray(y_pred)
    rec = recall_score(y_true, y_pred, labels=labels, average=None, zero_division=0)
    return {
        "accuracy": round(float(accuracy_score(y_true, y_pred)), 3),
        "macro_f1": round(float(f1_score(y_true, y_pred, labels=labels,
                                         average="macro", zero_division=0)), 3),
        "mae_skala": round(float(mean_absolute_error(y_true, y_pred)), 3),
        "akurasi_toleransi_1": round(float(np.mean(np.abs(y_true - y_pred) <= 1)), 3),
        "recall": {int(l): round(float(r), 3) for l, r in zip(labels, rec)},
        "confusion": confusion_matrix(y_true, y_pred, labels=labels).tolist(),
    }


def evaluate_real_only(rows, feature_set, model_name, threshold=DEFAULT_CONFIDENCE_THRESHOLD):
    """
    Evaluasi jujur pada baris data ASLI saja (`sumber_data == "eksperimen_jurnal"`),
    group-aware (LeaveOneGroupOut) supaya tidak bocor antar-sampel.

    Selain akurasi/macro-F1/confusion matrix, dihitung juga gating: berapa sampel
    yang keyakinan modelnya di bawah `threshold` (ditandai "tidak yakin"), dan
    berapa sampel basi (skala 1) yang justru diprediksi segar (skala 5).
    """
    sub = [r for r in rows if r.get("sumber_data") == "eksperimen_jurnal"]
    if len(sub) < 4:
        return None

    X, y, groups = build_matrix(sub, feature_set)
    model = candidate_models()[model_name]
    logo = LeaveOneGroupOut()
    pred = cross_val_predict(model, X, y, cv=logo, groups=groups)

    out = scores(y, pred)
    out.update({
        "n_real": int(len(y)),
        "n_groups": int(len(set(groups))),
        "n_per_scale": {str(int(k)): int(v) for k, v in
                        sorted(Counter(int(v) for v in y).items())},
        "stale_total": int(np.sum(y == 1)),
        "stale_predicted_fresh": int(np.sum((y == 1) & (pred == 5))),
        "confidence_threshold": float(threshold),
    })

    # Gating: baris dengan keyakinan < ambang dianggap "tidak yakin" (label tak dipaksa).
    try:
        proba = cross_val_predict(model, X, y, cv=logo, groups=groups,
                                  method="predict_proba")
        conf = proba.max(axis=1)
        gated = conf < threshold
        keep = ~gated
        out.update({
            "n_uncertain": int(gated.sum()),
            "coverage": round(float(keep.mean()), 3),
            "accuracy_gated": round(float(accuracy_score(y[keep], pred[keep])), 3)
                              if keep.any() else None,
            "stale_predicted_fresh_after_gating": int(np.sum((y == 1) & (pred == 5) & keep)),
        })
    except (ValueError, AttributeError):
        # Model terpilih tidak punya predict_proba (mis. SVM tanpa probability).
        pass
    return out


# --------------------------------------------------------------------------- #
# Warna referensi
# --------------------------------------------------------------------------- #
def reference_colors(rows):
    """Median kanal RGB per kelas dari dataset, lalu interpolasi skala 2 & 4."""
    by_class = defaultdict(list)
    for r in rows:
        by_class[int(r["kode_kelas"])].append(row_rgb(r))

    ref = {}
    for kelas, rgbs in by_class.items():
        arr = np.array(rgbs, dtype=float)
        median_rgb = np.median(arr, axis=0)
        skala = KELAS_TO_SKALA[kelas]
        ref[str(skala)] = {
            **color_report(median_rgb),
            "n": len(rgbs),
            "kelas": kelas,
            "kelas_label": KELAS_LABEL[kelas],
            "sumber": "dataset",
        }

    # Skala 4 (antara 5 dan 3) dan skala 2 (antara 3 dan 1) tidak punya sampel.
    for skala, (a, b) in ((4, ("5", "3")), (2, ("3", "1"))):
        if a in ref and b in ref:
            rgb = [(ra + rb) / 2.0 for ra, rb in zip(ref[a]["rgb"], ref[b]["rgb"])]
            ref[str(skala)] = {
                **color_report(rgb), "n": 0, "kelas": None,
                "kelas_label": None, "sumber": "interpolasi",
            }
    return ref


# --------------------------------------------------------------------------- #
# Gambar pendukung
# --------------------------------------------------------------------------- #
def save_confusion_png(matrix, labels, path):
    W = H = 60 + 90 * len(labels)
    canvas = np.full((H + 40, W, 3), 255, np.uint8)
    canvas[:] = (246, 245, 242)
    flat = np.array(matrix, dtype=float)
    mx = max(1.0, flat.max())
    for i, _ in enumerate(labels):
        for j, _ in enumerate(labels):
            v = flat[i, j] / mx
            shade = int(255 - 140 * v)
            x0, y0 = 60 + j * 90, 60 + i * 90
            cv2.rectangle(canvas, (x0, y0), (x0 + 84, y0 + 84), (shade, shade, shade), -1)
            cv2.rectangle(canvas, (x0, y0), (x0 + 84, y0 + 84), (200, 200, 196), 1)
            cv2.putText(canvas, str(int(flat[i, j])), (x0 + 26, y0 + 50),
                        cv2.FONT_HERSHEY_SIMPLEX, 0.7, (27, 27, 24), 2, cv2.LINE_AA)
    for i, lab in enumerate(labels):
        cv2.putText(canvas, f"{lab}", (20, 105 + i * 90), cv2.FONT_HERSHEY_SIMPLEX,
                    0.6, (27, 27, 24), 1, cv2.LINE_AA)
        cv2.putText(canvas, f"{lab}", (60 + i * 90 + 30, 45), cv2.FONT_HERSHEY_SIMPLEX,
                    0.6, (27, 27, 24), 1, cv2.LINE_AA)
    cv2.putText(canvas, "Confusion matrix (baris=aktual, kolom=prediksi), skala",
                (20, H + 20), cv2.FONT_HERSHEY_SIMPLEX, 0.5, (107, 106, 99), 1, cv2.LINE_AA)
    cv2.imwrite(str(path), canvas)


# --------------------------------------------------------------------------- #
# Alur utama
# --------------------------------------------------------------------------- #
def main():
    import sys
    try:                                    # agar progres terlihat walau output di-pipe
        sys.stdout.reconfigure(line_buffering=True)
    except (AttributeError, ValueError):
        pass
    parser = argparse.ArgumentParser(description="Latih model kesegaran FreshScan")
    parser.add_argument("--dataset", default=str(BACKEND_DIR / "dataset"),
                        help="folder dataset (CSV di dalam data/)")
    parser.add_argument("--output", default=str(DEFAULT_MODEL_PATH), help="file model .pkl")
    parser.add_argument("--meta", default=str(DEFAULT_META_PATH), help="file model_meta.json")
    parser.add_argument("--features", default=None,
                        help=f"paksa set fitur ({', '.join(FEATURE_SETS)})")
    args = parser.parse_args()

    dataset_dir = Path(args.dataset)
    csv_path = find_csv(dataset_dir)
    rows = load_rows(csv_path)
    print("=" * 78)
    print("TRAINING MODEL KESEGARAN")
    print("=" * 78)
    print(f"dataset   : {csv_path}")
    print(f"baris makanan: {len(rows)}")
    print(f"kelas->skala : {KELAS_TO_SKALA}")

    # --- 1. Pilih set fitur + model terbaik dengan CV group-aware -------------- #
    print("\n--- Perbandingan set fitur x model (CV group-aware, kelompok=jenis|suhu|waktu) ---")
    logo = LeaveOneGroupOut()
    grid = []
    best = None
    feature_sets = {args.features: FEATURE_SETS[args.features]} if args.features else FEATURE_SETS
    for fs_name in feature_sets:
        X, y, groups = build_matrix(rows, fs_name)
        for m_name, model in candidate_models().items():
            pred = cross_val_predict(model, X, y, cv=logo, groups=groups)
            f1 = float(f1_score(y, pred, labels=CLASSES, average="macro", zero_division=0))
            acc = float(accuracy_score(y, pred))
            grid.append({"feature_set": fs_name, "model": m_name,
                         "macro_f1": round(f1, 3), "accuracy": round(acc, 3)})
            print(f"  {fs_name:6s} | {m_name:20s} akurasi={acc:.3f} macroF1={f1:.3f}")
            if best is None or f1 > best["macro_f1"]:
                best = {"feature_set": fs_name, "model": m_name,
                        "macro_f1": f1, "accuracy": acc}

    fs_name, m_name = best["feature_set"], best["model"]
    print(f"\n  TERBAIK: set fitur '{fs_name}' + model '{m_name}' "
          f"(macroF1={best['macro_f1']:.3f})")
    X, y, groups = build_matrix(rows, fs_name)

    # --- 2. Metrik jujur: LOO biasa vs group-aware ---------------------------- #
    print("\n--- Metrik model terbaik ---")
    grid_metrics = {}
    for tag, cv, grp in (("loo", LeaveOneOut(), None),
                         ("group_aware", LeaveOneGroupOut(), groups)):
        pred = cross_val_predict(candidate_models()[m_name], X, y, cv=cv, groups=grp)
        grid_metrics[tag] = scores(y, pred)
        m = grid_metrics[tag]
        print(f"  [{tag:11s}] akurasi={m['accuracy']:.3f} macroF1={m['macro_f1']:.3f} "
              f"MAE={m['mae_skala']:.3f} toleransi+-1={m['akurasi_toleransi_1']:.3f} "
              f"recall={m['recall']}")

    majority = max(Counter(y).values()) / len(y)
    print(f"  baseline kelas mayoritas: {majority:.3f}")
    print("  CATATAN: LOO optimistis (baris interpolasi dari sampel yang sama -> bocor);")
    print("          angka group-aware yang dipakai sebagai laporan jujur.")

    # --- 2b. Evaluasi hanya pada baris data ASLI (eksperimen_jurnal) ----------- #
    print("\n--- Evaluasi group-aware pada baris ASLI (eksperimen_jurnal) -----------")
    real_metrics = evaluate_real_only(rows, fs_name, m_name)
    if real_metrics:
        print(f"  n baris asli = {real_metrics['n_real']} "
              f"(skala: {real_metrics['n_per_scale']}), kelompok = {real_metrics['n_groups']}")
        print(f"  akurasi={real_metrics['accuracy']:.3f} "
              f"macroF1={real_metrics['macro_f1']:.3f} "
              f"MAE={real_metrics['mae_skala']:.3f} "
              f"recall={real_metrics['recall']}")
        print(f"  confusion (baris=aktual, kolom=prediksi; urutan {CLASSES}):")
        for lab, row_ in zip(CLASSES, real_metrics["confusion"]):
            print(f"    aktual {lab}: {row_}")
        print(f"  sampel basi (skala 1) diprediksi segar (skala 5): "
              f"{real_metrics['stale_predicted_fresh']} dari {real_metrics['stale_total']}")
        if "n_uncertain" in real_metrics:
            print(f"  gating (keyakinan < {real_metrics['confidence_threshold']}): "
                  f"{real_metrics['n_uncertain']} ditandai 'tidak yakin' "
                  f"(cakupan {real_metrics['coverage']:.3f}, "
                  f"akurasi sisa {real_metrics['accuracy_gated']}); "
                  f"basi->segar setelah gating: "
                  f"{real_metrics['stale_predicted_fresh_after_gating']}")
    else:
        print("  (baris asli tidak cukup untuk dievaluasi)")

    # --- 3. Latih model final + kalibrasi probabilitas ------------------------ #
    print("\n--- Latih model final pada seluruh data + kalibrasi probabilitas ---")
    base = candidate_models()[m_name]
    n_min = min(Counter(y).values())
    cv_cal = max(2, min(5, n_min))
    final = CalibratedClassifierCV(base, cv=cv_cal, method="sigmoid")
    final.fit(X, y)
    print(f"  model: {m_name} + kalibrasi sigmoid (cv={cv_cal})")

    # --- 4. Warna referensi + meta ------------------------------------------- #
    ref = reference_colors(rows)
    print("\n--- Warna referensi tiap skala ---")
    for skala in range(1, 6):
        r = ref.get(str(skala))
        if r:
            print(f"  skala {skala}: {r['hex']}  rgb={r['rgb']}  "
                  f"nama={r['name']}  ({r['sumber']})")

    per_class = Counter(int(x) for x in y)
    meta = {
        "version": version_stamp(),
        "feature_set": fs_name,
        "feature_names": feature_names(fs_name),
        "model_name": m_name,
        "labels": CLASSES,
        "class_mapping": {str(k): v for k, v in KELAS_TO_SKALA.items()},
        "n_samples": int(len(y)),
        "n_samples_per_scale": {str(k): int(v) for k, v in sorted(per_class.items())},
        "metrics": {
            "group_aware": grid_metrics["group_aware"],
            "real_only_group_aware": real_metrics,
            "loo_optimistic": grid_metrics["loo"],
            "majority_baseline": round(float(majority), 3),
            "model_grid": grid,
        },
        "reference_colors": ref,
        "shelf_life": {str(k): {**v, "catatan": SHELF_LIFE_NOTE}
                       for k, v in SHELF_LIFE.items()},
        "scale_info": {str(k): v for k, v in SCALE_INFO.items()},
        "dataset_file": csv_path.name,
        "caveats": [
            "Dataset hanya berisi 3 kelas (Segar/Mulai Menurun/Basi) -> skala 2 dan 4 tidak pernah diprediksi.",
            "Sekitar 88% baris makanan adalah hasil interpolasi/replikasi, bukan pengukuran asli.",
            "Kelas 'Mulai Menurun' (skala 3) paling sulit dipisahkan dari 'Basi' (skala 1).",
            "Angka akurasi yang dilaporkan adalah group-aware, bukan cross-validation biasa.",
            "Metrik real_only_group_aware hanya memakai baris eksperimen asli (jumlahnya kecil) sehingga rentan variasi.",
        ],
    }
    joblib.dump(final, args.output)
    with open(args.meta, "w", encoding="utf-8") as f:
        json.dump(meta, f, indent=2, ensure_ascii=False)
    REPORT_DIR.mkdir(parents=True, exist_ok=True)
    save_confusion_png(grid_metrics["group_aware"]["confusion"], CLASSES,
                       REPORT_DIR / "confusion_matrix.png")

    print(f"\nModel disimpan : {args.output}")
    print(f"Meta disimpan  : {args.meta}")
    print(f"Confusion mat. : {REPORT_DIR / 'confusion_matrix.png'}")


if __name__ == "__main__":
    main()
