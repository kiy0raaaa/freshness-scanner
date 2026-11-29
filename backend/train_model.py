"""
train_model.py
Pelatihan model (Random Forest vs k-NN) dengan pemilihan oleh macro-F1 cross-validation,
augmentasi pencahayaan setelah split (tanpa geser Hue), versi model, dan class_profiles.json.

Contoh eksekusi CLI:
    python train_model.py --dataset dataset --output model_kesegaran.pkl
"""

import argparse
from collections import Counter
import json
import logging
import os
import time
from typing import Dict, List, Optional, Tuple

import cv2
import joblib
import numpy as np
import sklearn
from sklearn.ensemble import RandomForestClassifier
from sklearn.metrics import (
    accuracy_score,
    classification_report,
    confusion_matrix,
    f1_score,
)
from sklearn.model_selection import StratifiedKFold, train_test_split
from sklearn.neighbors import KNeighborsClassifier
from sklearn.pipeline import make_pipeline
from sklearn.preprocessing import StandardScaler

from preprocessing import (
    FEATURE_NAMES,
    VALID_EXT,
    _circular_hue_stats,
    bgr_to_hsv,
    compute_features,
    crop_normalized,
    extract_pipeline_artifacts,
    extract_roi,
    load_dataset,
    read_image,
)

logger = logging.getLogger("freshness-training")


# ---------------------------------------------------------------------------
# Augmentasi gambar (hanya brightness, kontras, blur, noise — TANPA geser Hue)
# ---------------------------------------------------------------------------

def augment_image(img_bgr: np.ndarray, seed: Optional[int] = None) -> np.ndarray:
    """Augmentasi variasi cahaya: brightness, kontras, blur, noise. Hue tetap utuh."""
    rng = np.random.RandomState(seed)
    result = img_bgr.astype(np.float32)

    # Geser kecerahan (-22..+22) dan kontras (0.82..1.18) di BGR seragam agar Hue terjaga
    result *= rng.uniform(0.82, 1.18)
    result += rng.uniform(-22, 22)
    result = np.clip(result, 0, 255).astype(np.uint8)

    if rng.random() < 0.4:
        k = int(rng.choice([3, 5]))
        result = cv2.GaussianBlur(result, (k, k), 0)

    if rng.random() < 0.35:
        noise = rng.normal(0, 5.5, result.shape).astype(np.float32)
        result = np.clip(result.astype(np.float32) + noise, 0, 255).astype(np.uint8)

    return result


def _extract_augmented_features(
    records: List[dict],
    indices: np.ndarray,
    multiplier: int = 3,
    roi_ratio: float = 0.5,
) -> Tuple[np.ndarray, np.ndarray]:
    """Membuat fitur teraugmentasi HANYA untuk indeks training (tanpa bocor ke uji/validasi)."""
    X_list: List[np.ndarray] = []
    y_list: List[int] = []

    for pos, idx in enumerate(indices):
        rec = records[int(idx)]
        X_list.append(rec["features"])
        y_list.append(rec["scale"])
        try:
            img = read_image(rec["path"])
            if rec["crop"] is not None:
                img = crop_normalized(img, *rec["crop"])
        except Exception:
            continue

        for j in range(multiplier):
            aug = augment_image(img, seed=pos * 101 + j)
            roi = extract_roi(aug, roi_ratio)
            feats = compute_features(bgr_to_hsv(roi))
            X_list.append(feats)
            y_list.append(rec["scale"])

    return np.array(X_list, dtype=np.float64), np.array(y_list, dtype=np.int64)


# ---------------------------------------------------------------------------
# Pemuatan & Validasi Dataset
# ---------------------------------------------------------------------------

def load_dataset_items(
    dataset_dir: str,
    roi_ratio: float = 0.5,
    crop_map: Optional[dict] = None,
) -> Tuple[np.ndarray, np.ndarray, List[dict]]:
    """Memuat dataset beserta metadata file & fitur melalui pipeline tunggal preprocessing.py."""
    X_list: List[np.ndarray] = []
    y_list: List[int] = []
    records: List[dict] = []
    crop_map = crop_map or {}

    for scale in range(1, 6):
        folder = os.path.join(dataset_dir, str(scale))
        if not os.path.isdir(folder):
            continue
        for name in sorted(os.listdir(folder)):
            if not name.lower().endswith(VALID_EXT):
                continue
            rel_key = f"{scale}/{name}"
            fpath = os.path.join(folder, name)
            crop = crop_map.get(rel_key)
            try:
                art = extract_pipeline_artifacts(fpath, roi_ratio=roi_ratio, crop=crop)
                feats = art["features"]
                X_list.append(feats)
                y_list.append(scale)
                records.append(
                    {
                        "path": fpath,
                        "scale": scale,
                        "rel_key": rel_key,
                        "crop": crop,
                        "features": feats,
                        "detected_hsv": art["detected_color"]["hsv"],
                    }
                )
            except Exception as e:
                logger.warning("Melewati gambar %s: %s", rel_key, e)

    if not X_list:
        raise ValueError("Dataset masih kosong. Unggah atau impor gambar terlebih dahulu.")

    return np.array(X_list, dtype=np.float64), np.array(y_list, dtype=np.int64), records


def validate_dataset_for_training(y: np.ndarray) -> Dict[str, int]:
    """Memastikan minimal 2 kelas ada dan tiap kelas punya cukup sampel untuk split & CV."""
    counts = Counter(int(v) for v in y)
    if len(counts) < 2:
        raise ValueError("Minimal 2 skala kesegaran harus memiliki foto sebelum melatih model.")
    too_few = [f"Skala {k} ({v} foto)" for k, v in sorted(counts.items()) if v < 5]
    if too_few:
        raise ValueError(
            "Dataset belum cukup untuk evaluasi cross-validation (minimal 5 foto per skala yang diisi): "
            + ", ".join(too_few)
        )
    return {str(k): counts.get(k, 0) for k in range(1, 6)}


# ---------------------------------------------------------------------------
# Model & Evaluasi
# ---------------------------------------------------------------------------

def build_models(n_train_samples: int = 10, seed: int = 42) -> dict:
    """Dua kandidat model: Random Forest dan k-NN (dengan StandardScaler)."""
    n_neighbors = max(1, min(5, int(n_train_samples)))
    return {
        "Random Forest": RandomForestClassifier(n_estimators=200, random_state=seed),
        "k-NN": make_pipeline(StandardScaler(), KNeighborsClassifier(n_neighbors=n_neighbors)),
    }


def evaluate_model(name: str, model, X_test: np.ndarray, y_test: np.ndarray) -> dict:
    """Evaluasi akurasi, macro-F1, confusion matrix 5x5, dan classification report."""
    y_pred = model.predict(X_test)
    acc = accuracy_score(y_test, y_pred)
    macro_f1 = f1_score(y_test, y_pred, average="macro", zero_division=0)
    cm = confusion_matrix(y_test, y_pred, labels=[1, 2, 3, 4, 5]).tolist()
    report = classification_report(y_test, y_pred, zero_division=0, output_dict=True)
    return {
        "accuracy": round(float(acc), 4),
        "macro_f1": round(float(macro_f1), 4),
        "confusion_matrix": cm,
        "report": report,
    }


def _run_cv_macro_f1(
    model_name: str,
    X: np.ndarray,
    y: np.ndarray,
    records: Optional[List[dict]],
    cv: StratifiedKFold,
    do_augment: bool,
    roi_ratio: float,
    seed: int = 42,
) -> Tuple[float, float]:
    """Cross-validation bebas kebocoran: augmentasi (bila aktif) hanya pada fold latih."""
    scores: List[float] = []
    for tr_idx, val_idx in cv.split(X, y):
        if do_augment and records is not None:
            X_tr, y_tr = _extract_augmented_features(records, tr_idx, multiplier=2, roi_ratio=roi_ratio)
        else:
            X_tr, y_tr = X[tr_idx], y[tr_idx]
        candidate = build_models(n_train_samples=len(X_tr), seed=seed)[model_name]
        candidate.fit(X_tr, y_tr)
        y_val_pred = candidate.predict(X[val_idx])
        scores.append(float(f1_score(y[val_idx], y_val_pred, average="macro", zero_division=0)))

    arr = np.array(scores, dtype=np.float64)
    return round(float(arr.mean()), 4), round(float(arr.std()), 4)


def train_and_compare(
    X: np.ndarray,
    y: np.ndarray,
    test_size: float = 0.2,
    do_augment: bool = False,
    records: Optional[List[dict]] = None,
    roi_ratio: float = 0.5,
    seed: int = 42,
) -> Tuple[str, dict, int, int]:
    """Split berstrata -> augmentasi data latih -> bandingkan RF vs k-NN -> pilih berdasar CV macro-F1."""
    indices = np.arange(len(y))
    n_classes = len(set(int(v) for v in y))
    # Pastikan test set memuat minimal 1 sampel per kelas
    min_test_frac = n_classes / float(len(y))
    effective_test_size = max(float(test_size), min_test_frac)
    effective_test_size = min(effective_test_size, 0.4)

    train_idx, test_idx = train_test_split(
        indices,
        test_size=effective_test_size,
        stratify=y,
        random_state=seed,
    )

    if do_augment and records is not None:
        X_train, y_train = _extract_augmented_features(records, train_idx, multiplier=3, roi_ratio=roi_ratio)
    else:
        X_train, y_train = X[train_idx], y[train_idx]

    X_test, y_test = X[test_idx], y[test_idx]

    min_class_total = min(Counter(int(v) for v in y).values())
    n_splits = max(2, min(5, int(min_class_total)))
    cv = StratifiedKFold(n_splits=n_splits, shuffle=True, random_state=seed)

    results = {}
    for name, model in build_models(n_train_samples=len(X_train), seed=seed).items():
        model.fit(X_train, y_train)
        metrics = evaluate_model(name, model, X_test, y_test)
        cv_mean, cv_std = _run_cv_macro_f1(name, X, y, records, cv, do_augment, roi_ratio, seed=seed)
        metrics["cv_f1_mean"] = cv_mean
        metrics["cv_f1_std"] = cv_std
        metrics["cv_folds"] = n_splits
        results[name] = {"metrics": metrics, "model": model}

    # Pilih terbaik berdasar macro-F1 cross-validation (tie-break ke macro_f1 uji)
    best_name = max(
        results,
        key=lambda n: (results[n]["metrics"]["cv_f1_mean"], results[n]["metrics"]["macro_f1"]),
    )
    return best_name, results, len(y_train), len(y_test)


# ---------------------------------------------------------------------------
# Profil warna kelas & Penyimpanan versi
# ---------------------------------------------------------------------------

def compute_class_profiles_from_records(records: List[dict]) -> dict:
    """Menghitung warna rata-rata (HSV sirkular -> RGB/hex) tiap kelas dari dataset."""
    from preprocessing import hsv_to_color_dict

    grouped: Dict[int, list] = {}
    for rec in records:
        grouped.setdefault(rec["scale"], []).append(rec["detected_hsv"])

    profiles = {}
    for scale, hsv_list in sorted(grouped.items()):
        arr = np.array(hsv_list, dtype=np.float64)
        mean_h, _ = _circular_hue_stats(arr[:, 0])
        mean_s = float(arr[:, 1].mean())
        mean_v = float(arr[:, 2].mean())
        color = hsv_to_color_dict(mean_h, mean_s, mean_v)
        color["source"] = "dataset"
        color["sample_count"] = len(hsv_list)
        profiles[str(scale)] = color
    return profiles


def compute_class_profiles(dataset_dir: str, roi_ratio: float = 0.5, crop_map: Optional[dict] = None) -> dict:
    """Helper langsung untuk menghitung class_profiles dari folder dataset."""
    _, _, records = load_dataset_items(dataset_dir, roi_ratio=roi_ratio, crop_map=crop_map)
    return compute_class_profiles_from_records(records)


def _unique_version_name(models_dir: str) -> str:
    base = time.strftime("model_%Y%m%d_%H%M%S")
    if not os.path.exists(os.path.join(models_dir, base)):
        return base
    suffix = 2
    while os.path.exists(os.path.join(models_dir, f"{base}_{suffix}")):
        suffix += 1
    return f"{base}_{suffix}"


def save_versioned(
    model,
    model_name: str,
    metrics: dict,
    models_dir: str,
    roi_ratio: float = 0.5,
    class_profiles: Optional[dict] = None,
    class_counts: Optional[dict] = None,
    comparison: Optional[dict] = None,
) -> str:
    """Menyimpan model ke models/model_<timestamp>/ beserta model_meta.json & class_profiles.json."""
    os.makedirs(models_dir, exist_ok=True)
    version = _unique_version_name(models_dir)
    version_dir = os.path.join(models_dir, version)
    os.makedirs(version_dir, exist_ok=True)

    pkl_path = os.path.join(version_dir, f"{version}.pkl")
    joblib.dump(model, pkl_path)

    meta = {
        "version": version,
        "model_name": model_name,
        "timestamp": time.strftime("%Y-%m-%dT%H:%M:%S"),
        "class_counts": class_counts or {},
        "metrics": metrics,
        "comparison": comparison or {},
        "roi_ratio": roi_ratio,
        "feature_names": FEATURE_NAMES,
        "sklearn_version": sklearn.__version__,
    }
    with open(os.path.join(version_dir, "model_meta.json"), "w", encoding="utf-8") as f:
        json.dump(meta, f, indent=2, ensure_ascii=False)

    with open(os.path.join(version_dir, "class_profiles.json"), "w", encoding="utf-8") as f:
        json.dump(class_profiles or {}, f, indent=2, ensure_ascii=False)

    return version


def save_model(model, path: str = "model_kesegaran.pkl") -> None:
    """Menyimpan model terlatih ke file .pkl (kompatibilitas CLI lama)."""
    joblib.dump(model, path)
    print(f"Model disimpan ke: {path}")


# ---------------------------------------------------------------------------
# Job training lengkap untuk background task API
# ---------------------------------------------------------------------------

def run_training_job(
    dataset_dir: str,
    models_dir: str,
    roi_ratio: float = 0.5,
    test_size: float = 0.2,
    do_augment: bool = True,
    crop_map: Optional[dict] = None,
    progress_callback=None,
) -> dict:
    """Pipeline training penuh: muat -> validasi -> split -> augmentasi -> train -> profil -> simpan."""
    if progress_callback:
        progress_callback({"step": "load", "pct": 10, "msg": "Memuat dataset dan mengekstrak fitur..."})

    X, y, records = load_dataset_items(dataset_dir, roi_ratio=roi_ratio, crop_map=crop_map)
    class_counts = validate_dataset_for_training(y)

    if progress_callback:
        progress_callback({"step": "train", "pct": 40, "msg": f"Melatih RF & k-NN dari {len(y)} foto..."})

    best_name, results, train_count, test_count = train_and_compare(
        X,
        y,
        test_size=test_size,
        do_augment=do_augment,
        records=records,
        roi_ratio=roi_ratio,
    )
    best_metrics = results[best_name]["metrics"]
    best_model = results[best_name]["model"]

    if progress_callback:
        progress_callback({"step": "profiles", "pct": 75, "msg": "Menghitung profil warna referensi kelas..."})

    profiles = compute_class_profiles_from_records(records)
    comparison = {name: info["metrics"] for name, info in results.items()}

    if progress_callback:
        progress_callback({"step": "save", "pct": 90, "msg": "Menyimpan model berversi..."})

    version = save_versioned(
        best_model,
        best_name,
        best_metrics,
        models_dir,
        roi_ratio=roi_ratio,
        class_profiles=profiles,
        class_counts=class_counts,
        comparison=comparison,
    )

    return {
        "version": version,
        "best_model": best_name,
        "best_metrics": best_metrics,
        "all_metrics": comparison,
        "class_profiles": profiles,
        "class_counts": class_counts,
        "sample_count": len(y),
        "train_count": train_count,
        "test_count": test_count,
    }


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="Training model kesegaran makanan")
    parser.add_argument("--dataset", default="dataset", help="folder dataset (sub-folder 1-5)")
    parser.add_argument("--output", default="model_kesegaran.pkl", help="file model keluaran")
    parser.add_argument("--roi-ratio", type=float, default=0.5)
    parser.add_argument("--augment", action="store_true", help="aktifkan augmentasi pencahayaan")
    args = parser.parse_args()

    X_cli, y_cli, recs_cli = load_dataset_items(args.dataset, roi_ratio=args.roi_ratio)
    validate_dataset_for_training(y_cli)
    print(f"Jumlah sampel: {len(y_cli)}")
    best, res, _, _ = train_and_compare(
        X_cli, y_cli, do_augment=args.augment, records=recs_cli, roi_ratio=args.roi_ratio
    )
    print(f"Model terbaik: {best} (CV macro-F1 {res[best]['metrics']['cv_f1_mean']:.4f})")
    save_model(res[best]["model"], args.output)
