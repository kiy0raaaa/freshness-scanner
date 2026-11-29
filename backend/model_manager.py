"""
model_manager.py
Pengelola model aktif di memori secara atomik (thread-safe), daftar versi model,
dan profil warna referensi tiap kelas.
"""

from dataclasses import dataclass
import json
import logging
import os
import threading
from typing import Any, Dict, List, Optional

import joblib

from preprocessing import FEATURE_NAMES, hex_to_color_dict

logger = logging.getLogger("freshness-api")

# Informasi bawaan tiap skala kesegaran jika profil dataset belum ada
SCALE_INFO = {
    1: {
        "label": "Tidak Layak Konsumsi (Inedible)",
        "color_code": "#2E7D32",
        "description": "Warna indikator menunjukkan pembusukan lanjut. Gas TVB-N sangat tinggi.",
        "action_recommendation": "Jangan dikonsumsi, segera buang.",
    },
    2: {
        "label": "Basi",
        "color_code": "#00897B",
        "description": "Warna indikator menunjukkan tanda pembusukan yang jelas.",
        "action_recommendation": "Sebaiknya tidak dikonsumsi.",
    },
    3: {
        "label": "Kualitas Menurun",
        "color_code": "#1E88E5",
        "description": "Warna indikator mulai bergeser. Kualitas makanan mulai menurun.",
        "action_recommendation": "Segera olah dan masak dengan matang.",
    },
    4: {
        "label": "Cukup Segar",
        "color_code": "#8A2BE2",
        "description": "Warna indikator masih mendekati kondisi segar.",
        "action_recommendation": "Aman dikonsumsi, sebaiknya segera dimakan.",
    },
    5: {
        "label": "Segar (Fresh)",
        "color_code": "#D81B60",
        "description": "Warna indikator menunjukkan makanan dalam kondisi segar.",
        "action_recommendation": "Aman dikonsumsi.",
    },
}


def default_class_profiles() -> Dict[str, dict]:
    """Membuat profil warna referensi bawaan dari SCALE_INFO."""
    return {
        str(skala): hex_to_color_dict(info["color_code"], source="default")
        for skala, info in SCALE_INFO.items()
    }


def _load_profiles_file(path: str) -> Dict[str, dict]:
    """Memuat class_profiles.json lalu mengisi kelas yang belum ada dari bawaan."""
    profiles = default_class_profiles()
    if os.path.isfile(path):
        with open(path, "r", encoding="utf-8") as f:
            loaded = json.load(f)
        for k, v in loaded.items():
            if isinstance(v, dict) and "hex" in v:
                profiles[str(k)] = {**v, "source": v.get("source", "dataset")}
    return profiles


@dataclass(frozen=True)
class ModelSnapshot:
    """Snapshot immutable model aktif agar request yang berjalan tetap konsisten saat hot reload."""

    model: Any
    version: Optional[str]
    roi_ratio: float
    class_profiles: Dict[str, dict]
    meta: Optional[dict]


class ModelManager:
    """Mengelola pemuatan model awal, pembacaan snapshot atomik, dan penggantian model aktif."""

    def __init__(self, base_dir: str, fallback_model_path: str):
        self.base_dir = base_dir
        self.fallback_model_path = fallback_model_path
        self.models_dir = os.path.join(base_dir, "models")
        self.active_file = os.path.join(self.models_dir, "active.json")
        self._lock = threading.Lock()
        self._snapshot = ModelSnapshot(
            model=None,
            version=None,
            roi_ratio=0.5,
            class_profiles=default_class_profiles(),
            meta=None,
        )

    def get_snapshot(self) -> ModelSnapshot:
        """Mengembalikan referensi snapshot immutable secara cepat."""
        return self._snapshot

    def set_snapshot(self, snapshot: ModelSnapshot) -> None:
        """Mengganti snapshot model aktif secara atomik."""
        with self._lock:
            self._snapshot = snapshot

    def clear(self) -> None:
        """Mengosongkan model aktif saat shutdown."""
        self.set_snapshot(
            ModelSnapshot(
                model=None,
                version=None,
                roi_ratio=0.5,
                class_profiles=default_class_profiles(),
                meta=None,
            )
        )

    def _find_version_pkl(self, version: str) -> Optional[str]:
        version_dir = os.path.join(self.models_dir, version)
        candidates = [
            os.path.join(version_dir, f"{version}.pkl"),
            os.path.join(self.models_dir, f"{version}.pkl"),
        ]
        for cand in candidates:
            if os.path.isfile(cand):
                return cand
        return None

    def _load_from_version_dir(self, version: str) -> ModelSnapshot:
        pkl_path = self._find_version_pkl(version)
        if not pkl_path:
            raise FileNotFoundError(f"File model versi '{version}' tidak ditemukan.")

        version_dir = os.path.join(self.models_dir, version)
        meta_path = os.path.join(version_dir, "model_meta.json")
        profiles_path = os.path.join(version_dir, "class_profiles.json")

        meta = None
        roi_ratio = 0.5
        if os.path.isfile(meta_path):
            with open(meta_path, "r", encoding="utf-8") as f:
                meta = json.load(f)
                roi_ratio = float(meta.get("roi_ratio", 0.5))

        profiles = _load_profiles_file(profiles_path)
        model = joblib.load(pkl_path)
        return ModelSnapshot(
            model=model,
            version=version,
            roi_ratio=roi_ratio,
            class_profiles=profiles,
            meta=meta,
        )

    def _load_baseline_snapshot(self) -> ModelSnapshot:
        if not os.path.isfile(self.fallback_model_path):
            raise FileNotFoundError("Model baseline tidak ditemukan.")
        model = joblib.load(self.fallback_model_path)
        side_profiles = os.path.join(os.path.dirname(self.fallback_model_path) or ".", "class_profiles.json")
        profiles = _load_profiles_file(side_profiles)
        return ModelSnapshot(
            model=model,
            version="baseline",
            roi_ratio=0.5,
            class_profiles=profiles,
            meta={
                "version": "baseline",
                "model_name": type(model).__name__,
                "roi_ratio": 0.5,
                "feature_names": FEATURE_NAMES,
                "path": self.fallback_model_path,
            },
        )

    def load_initial(self) -> None:
        """Memuat model aktif dari models/active.json atau fallback ke model_kesegaran.pkl."""
        if os.path.isfile(self.active_file):
            try:
                with open(self.active_file, "r", encoding="utf-8") as f:
                    data = json.load(f)
                version = data.get("version")
                if version == "baseline":
                    snap = self._load_baseline_snapshot()
                    self.set_snapshot(snap)
                    logger.info("Model aktif dimuat: baseline")
                    return
                if version:
                    snap = self._load_from_version_dir(version)
                    self.set_snapshot(snap)
                    logger.info("Model aktif dimuat: %s", version)
                    return
            except Exception:
                logger.exception("Gagal memuat versi aktif dari %s, mencoba fallback.", self.active_file)

        if os.path.isfile(self.fallback_model_path):
            try:
                snap = self._load_baseline_snapshot()
                self.set_snapshot(snap)
                logger.info("Model bawaan dimuat dari %s", self.fallback_model_path)
                return
            except Exception:
                logger.exception("Gagal memuat model dari %s", self.fallback_model_path)

        logger.warning("Tidak ada model yang berhasil dimuat saat startup.")

    def activate_version(self, version: str) -> ModelSnapshot:
        """Mengaktifkan versi model tertentu secara atomik tanpa restart server."""
        if version == "baseline":
            snap = self._load_baseline_snapshot()
        else:
            snap = self._load_from_version_dir(version)

        os.makedirs(self.models_dir, exist_ok=True)
        with open(self.active_file, "w", encoding="utf-8") as f:
            json.dump({"version": version}, f, indent=2)
        self.set_snapshot(snap)
        return snap

    def list_versions(self) -> List[dict]:
        """Daftar semua versi model terlatih beserta model baseline bawaan."""
        active_ver = self.get_snapshot().version
        versions: List[dict] = []

        if os.path.isdir(self.models_dir):
            for entry in sorted(os.listdir(self.models_dir), reverse=True):
                entry_dir = os.path.join(self.models_dir, entry)
                if not os.path.isdir(entry_dir):
                    continue
                if not self._find_version_pkl(entry):
                    continue

                meta_path = os.path.join(entry_dir, "model_meta.json")
                profiles_path = os.path.join(entry_dir, "class_profiles.json")
                meta = {}
                if os.path.isfile(meta_path):
                    try:
                        with open(meta_path, "r", encoding="utf-8") as f:
                            meta = json.load(f)
                    except Exception:
                        meta = {}

                profiles = {}
                if os.path.isfile(profiles_path):
                    try:
                        with open(profiles_path, "r", encoding="utf-8") as f:
                            profiles = json.load(f)
                    except Exception:
                        profiles = {}

                versions.append(
                    {
                        "version": entry,
                        "active": entry == active_ver,
                        "model_name": meta.get("model_name", "Model Terlatih"),
                        "timestamp": meta.get("timestamp"),
                        "roi_ratio": meta.get("roi_ratio", 0.5),
                        "metrics": meta.get("metrics"),
                        "class_counts": meta.get("class_counts"),
                        "sklearn_version": meta.get("sklearn_version"),
                        "feature_names": meta.get("feature_names", FEATURE_NAMES),
                        "class_profiles": profiles,
                    }
                )

        if os.path.isfile(self.fallback_model_path):
            versions.append(
                {
                    "version": "baseline",
                    "active": active_ver == "baseline",
                    "model_name": "Model Bawaan",
                    "timestamp": None,
                    "roi_ratio": 0.5,
                    "metrics": None,
                    "class_counts": None,
                    "sklearn_version": None,
                    "feature_names": FEATURE_NAMES,
                    "class_profiles": default_class_profiles(),
                }
            )

        return versions
