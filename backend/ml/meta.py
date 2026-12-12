"""
ml/meta.py
Satu tempat untuk: info tiap skala kesegaran (label, deskripsi, tindakan),
estimasi sisa masa simpan, pemetaan kelas dataset -> skala, dan baca/tulis
model_meta.json.

Angka estimasi masa simpan diambil dari analisis dataset (lihat
reports/dataset_report.md bagian 6b) dan diturunkan dari kelas hasil prediksi,
bukan pengukuran langsung dari foto.
"""

from __future__ import annotations

import json
import time
from pathlib import Path

# --------------------------------------------------------------------------- #
# Pemetaan kelas dataset (0/1/2) -> skala kesegaran UI (1-5)
# Disetujui pengguna: 0->5 (Segar), 1->3 (Mulai Menurun), 2->1 (Basi)
# --------------------------------------------------------------------------- #
KELAS_TO_SKALA = {0: 5, 1: 3, 2: 1}
SKALA_TO_KELAS = {v: k for k, v in KELAS_TO_SKALA.items()}
KELAS_LABEL = {0: "Segar", 1: "Mulai Menurun", 2: "Basi"}

# --------------------------------------------------------------------------- #
# Info tiap skala (dipakai API + halaman Panduan)
# --------------------------------------------------------------------------- #
SCALE_INFO = {
    1: {
        "label": "Tidak Layak Konsumsi",
        "description": "Warna indikator sudah jauh bergeser, menandakan pembusukan lanjut "
                       "dan gas TVB-N sangat tinggi.",
        "action_recommendation": "Jangan dikonsumsi. Segera buang.",
    },
    2: {
        "label": "Basi",
        "description": "Warna indikator menunjukkan tanda pembusukan yang jelas.",
        "action_recommendation": "Sebaiknya tidak dikonsumsi.",
    },
    3: {
        "label": "Kualitas Menurun",
        "description": "Warna indikator mulai bergeser; kualitas makanan menurun.",
        "action_recommendation": "Segera olah dan masak sampai matang.",
    },
    4: {
        "label": "Cukup Segar",
        "description": "Warna indikator masih mendekati kondisi segar.",
        "action_recommendation": "Aman dikonsumsi, sebaiknya segera dimakan.",
    },
    5: {
        "label": "Segar",
        "description": "Warna indikator menunjukkan makanan dalam kondisi segar.",
        "action_recommendation": "Aman dikonsumsi.",
    },
}

# --------------------------------------------------------------------------- #
# Estimasi sisa masa simpan per skala (jam). Diukur "dari kelas", bukan dari foto.
# skala 4 dan 2 tidak punya sampel di dataset -> nilai hasil interpolasi.
# --------------------------------------------------------------------------- #
SHELF_LIFE_NOTE = ("Perkiraan kasar: diturunkan dari kelas hasil prediksi (statistik dataset), "
                   "bukan pengukuran langsung dari foto. Rentangnya lebar.")
SHELF_LIFE = {
    5: {"min_jam": 12.0, "median_jam": 75.0, "max_jam": 168.0,
        "kategori": "Aman dikonsumsi (>24 jam)", "sumber": "dataset"},
    4: {"min_jam": 7.5, "median_jam": 45.0, "max_jam": 120.0,
        "kategori": "Aman dikonsumsi (>24 jam)", "sumber": "interpolasi"},
    3: {"min_jam": 3.0, "median_jam": 15.0, "max_jam": 72.0,
        "kategori": "Segera konsumsi (6-24 jam)", "sumber": "dataset"},
    2: {"min_jam": 1.5, "median_jam": 7.5, "max_jam": 36.0,
        "kategori": "Kritis (<=6 jam)", "sumber": "interpolasi"},
    1: {"min_jam": 0.0, "median_jam": 0.0, "max_jam": 0.0,
        "kategori": "Jangan dikonsumsi", "sumber": "dataset"},
}

# Ambang peringatan keyakinan (bisa dioverride dari Pengaturan frontend)
DEFAULT_CONFIDENCE_THRESHOLD = 0.6

BACKEND_DIR = Path(__file__).resolve().parents[1]
DEFAULT_MODEL_PATH = BACKEND_DIR / "model_kesegaran.pkl"
DEFAULT_META_PATH = BACKEND_DIR / "model_meta.json"


# --------------------------------------------------------------------------- #
# Baca / tulis meta
# --------------------------------------------------------------------------- #
def load_meta(path=DEFAULT_META_PATH):
    """Muat model_meta.json. Return None bila belum ada / rusak."""
    try:
        with open(path, "r", encoding="utf-8") as f:
            return json.load(f)
    except (OSError, ValueError):
        return None


def save_meta(meta, path=DEFAULT_META_PATH):
    path = Path(path)
    path.parent.mkdir(parents=True, exist_ok=True)
    with path.open("w", encoding="utf-8") as f:
        json.dump(meta, f, indent=2, ensure_ascii=False)
    return path


def build_scale_table(reference_colors):
    """
    Gabungkan info skala + warna referensi + estimasi simpan menjadi satu tabel
    untuk API (/api/meta) dan halaman Panduan.
    """
    table = {}
    for skala in range(1, 6):
        info = SCALE_INFO[skala]
        ref = reference_colors.get(str(skala)) or reference_colors.get(skala) or {}
        shelf = SHELF_LIFE[skala]
        table[str(skala)] = {
            "skala": skala,
            "label": info["label"],
            "description": info["description"],
            "action_recommendation": info["action_recommendation"],
            "reference_color": ref,
            "shelf_life": {**shelf, "catatan": SHELF_LIFE_NOTE},
        }
    return table


def version_stamp():
    return time.strftime("%Y-%m-%d %H:%M:%S")


def estimate_shelf_life(skala, meta=None):
    """Estimasi sisa masa simpan untuk satu skala."""
    table = SHELF_LIFE
    if meta and isinstance(meta.get("shelf_life"), dict):
        entry = meta["shelf_life"].get(str(skala))
        if entry:
            return {**entry, "catatan": SHELF_LIFE_NOTE}
    return {**table[skala], "catatan": SHELF_LIFE_NOTE}
