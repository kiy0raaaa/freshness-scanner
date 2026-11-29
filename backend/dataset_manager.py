"""
dataset_manager.py
Pengelola dataset gambar indikator antosianin: upload, hapus, metadata crop, thumbnail, statistik.
"""

import hashlib
import json
import logging
import os
import re
from typing import Dict, List, Optional, Tuple

import cv2
import numpy as np

from preprocessing import detect_paper_box

logger = logging.getLogger("freshness-api")

VALID_EXT = (".jpg", ".jpeg", ".png")
MAX_FILE_SIZE = 10 * 1024 * 1024  # 10 MB
THUMB_MAX_DIM = 640
SAFE_NAME_RE = re.compile(r"^[A-Za-z0-9._-]+$")


class DatasetManager:
    """Mengelola folder dataset/1..5/ beserta metadata crop dan thumbnail cache."""

    def __init__(self, base_dir: str):
        self.base_dir = base_dir
        self.dataset_dir = os.path.join(base_dir, "dataset")
        self.meta_path = os.path.join(self.dataset_dir, "meta.json")
        self.thumb_dir = os.path.join(self.dataset_dir, ".thumbs")
        self._meta = self._load_meta()

    def _load_meta(self) -> dict:
        """Memuat metadata crop dan catatan dari meta.json."""
        if os.path.isfile(self.meta_path):
            try:
                with open(self.meta_path, "r", encoding="utf-8") as f:
                    data = json.load(f)
                    if isinstance(data, dict):
                        data.setdefault("crops", {})
                        data.setdefault("notes", {})
                        return data
            except Exception:
                logger.warning("Gagal membaca meta.json, mulai dari kosong.")
        return {"crops": {}, "notes": {}}

    def _save_meta(self) -> None:
        """Menyimpan metadata ke meta.json."""
        os.makedirs(self.dataset_dir, exist_ok=True)
        with open(self.meta_path, "w", encoding="utf-8") as f:
            json.dump(self._meta, f, indent=2, ensure_ascii=False)

    def _validate_parts(self, scale: int, filename: str) -> str:
        """Memvalidasi skala 1-5 dan nama file agar bebas path traversal."""
        if not 1 <= int(scale) <= 5:
            raise ValueError("Skala harus antara 1 sampai 5.")
        if not filename or filename in (".", "..") or "/" in filename or "\\" in filename:
            raise ValueError("Nama file tidak valid.")
        if not SAFE_NAME_RE.match(filename):
            raise ValueError("Nama file mengandung karakter tidak diizinkan.")
        return f"{int(scale)}/{filename}"

    def _validate_image_id(self, image_id: str) -> Tuple[int, str, str]:
        """Memecah image_id '<scale>/<filename>' secara aman."""
        parts = image_id.split("/")
        if len(parts) != 2 or not parts[0].isdigit():
            raise ValueError("ID gambar tidak valid.")
        scale = int(parts[0])
        filename = parts[1]
        rel_key = self._validate_parts(scale, filename)
        return scale, filename, rel_key

    def ensure_dirs(self) -> None:
        """Membuat folder dataset/1..5/ dan cache thumbnail jika belum ada."""
        for s in range(1, 6):
            os.makedirs(os.path.join(self.dataset_dir, str(s)), exist_ok=True)
        os.makedirs(self.thumb_dir, exist_ok=True)

    def stats(self) -> dict:
        """Statistik per kelas: jumlah gambar dan peringatan kecukupan data."""
        self.ensure_dirs()
        counts: Dict[str, int] = {}
        warnings: List[str] = []
        total = 0

        for s in range(1, 6):
            folder = os.path.join(self.dataset_dir, str(s))
            count = (
                len([f for f in os.listdir(folder) if f.lower().endswith(VALID_EXT)])
                if os.path.isdir(folder)
                else 0
            )
            counts[str(s)] = count
            total += count
            if count < 10:
                warnings.append(f"Skala {s}: hanya {count} gambar (minimal 10 gambar disarankan)")
            elif count < 30:
                warnings.append(f"Skala {s}: {count} gambar (minimal 30 gambar ideal untuk akurasi stabil)")

        non_zero = [c for c in counts.values() if c > 0]
        if total > 0 and len(non_zero) >= 2 and max(counts.values()) > 3 * max(min(non_zero), 1):
            warnings.append("Distribusi kelas tidak seimbang. Usahakan jumlah foto tiap skala relatif merata.")

        return {"counts": counts, "total": total, "warnings": warnings}

    @staticmethod
    def _crop_to_dict(crop_vals) -> Optional[dict]:
        if not crop_vals or len(crop_vals) != 4:
            return None
        return {
            "x": round(float(crop_vals[0]), 4),
            "y": round(float(crop_vals[1]), 4),
            "w": round(float(crop_vals[2]), 4),
            "h": round(float(crop_vals[3]), 4),
        }

    def list_images(self, scale: Optional[int] = None) -> List[dict]:
        """Daftar gambar di kelas tertentu atau seluruh kelas 5..1."""
        scales = [scale] if scale is not None else [5, 4, 3, 2, 1]
        result: List[dict] = []
        crops = self._meta.get("crops", {})

        for sc in scales:
            if not 1 <= int(sc) <= 5:
                raise ValueError("Skala harus antara 1 sampai 5.")
            folder = os.path.join(self.dataset_dir, str(sc))
            if not os.path.isdir(folder):
                continue
            for name in sorted(os.listdir(folder)):
                if not name.lower().endswith(VALID_EXT):
                    continue
                rel_key = f"{sc}/{name}"
                crop_vals = crops.get(rel_key)
                result.append(
                    {
                        "id": rel_key,
                        "filename": name,
                        "scale": int(sc),
                        "has_crop": crop_vals is not None,
                        "crop": self._crop_to_dict(crop_vals),
                        "thumb_url": f"/api/dataset/thumb/{sc}/{name}",
                    }
                )
        return result

    def save_upload(
        self,
        scale: int,
        filename: str,
        data: bytes,
        crop: Optional[Tuple[float, float, float, float]] = None,
        auto_detect: bool = True,
    ) -> dict:
        """Menyimpan gambar upload ke dataset/{scale}/ dan mendeteksi kotak kertas otomatis."""
        if not 1 <= int(scale) <= 5:
            raise ValueError("Skala harus antara 1 sampai 5.")
        if not data:
            raise ValueError("File kosong.")
        if len(data) > MAX_FILE_SIZE:
            raise ValueError("Ukuran file melebihi 10 MB.")

        buf = np.frombuffer(data, dtype=np.uint8)
        img = cv2.imdecode(buf, cv2.IMREAD_COLOR)
        if img is None:
            raise ValueError("File bukan gambar yang valid atau rusak.")

        ext = os.path.splitext(filename or "")[1].lower()
        if ext not in VALID_EXT:
            ext = ".jpg"
        stem = os.path.splitext(os.path.basename(filename or "sampel"))[0][:28]
        stem = "".join(c if (c.isalnum() or c in "._-") else "_" for c in stem).strip("_") or "sampel"
        digest = hashlib.md5(data).hexdigest()[:10]
        safe_name = f"{digest}_{stem}{ext}"

        self.ensure_dirs()
        dest = os.path.join(self.dataset_dir, str(scale), safe_name)
        with open(dest, "wb") as f:
            f.write(data)

        rel_key = f"{scale}/{safe_name}"
        paper_found = True
        saved_crop = None

        if crop is not None:
            saved_crop = [round(float(v), 4) for v in crop]
        elif auto_detect:
            found, local_box = detect_paper_box(img)
            paper_found = found
            if found and local_box is not None:
                saved_crop = [round(float(v), 4) for v in local_box]

        if saved_crop is not None:
            self._meta.setdefault("crops", {})[rel_key] = saved_crop
            self._save_meta()

        self._make_thumbnail(img, scale, safe_name)

        return {
            "id": rel_key,
            "filename": safe_name,
            "scale": int(scale),
            "has_crop": saved_crop is not None,
            "crop": self._crop_to_dict(saved_crop),
            "paper_found": paper_found,
            "thumb_url": f"/api/dataset/thumb/{scale}/{safe_name}",
        }

    def delete_image(self, image_id: str) -> bool:
        """Menghapus gambar dari dataset berdasarkan ID '<scale>/<filename>'."""
        scale, filename, rel_key = self._validate_image_id(image_id)
        path = os.path.join(self.dataset_dir, str(scale), filename)
        if not os.path.isfile(path):
            return False
        os.remove(path)

        for thumb_name in (f"{filename}.jpg", filename):
            thumb = os.path.join(self.thumb_dir, str(scale), thumb_name)
            if os.path.isfile(thumb):
                os.remove(thumb)

        self._meta.get("crops", {}).pop(rel_key, None)
        self._save_meta()
        return True

    def update_crop(self, image_id: str, crop: Tuple[float, float, float, float]) -> dict:
        """Memperbarui metadata crop untuk gambar tertentu."""
        scale, filename, rel_key = self._validate_image_id(image_id)
        path = os.path.join(self.dataset_dir, str(scale), filename)
        if not os.path.isfile(path):
            raise FileNotFoundError("Gambar tidak ditemukan di dataset.")
        saved = [round(float(v), 4) for v in crop]
        self._meta.setdefault("crops", {})[rel_key] = saved
        self._save_meta()
        return self._crop_to_dict(saved)

    def get_crop_map(self) -> Dict[str, Tuple[float, float, float, float]]:
        """Mengembalikan pemetaan crop untuk training dan perhitungan profil kelas."""
        crops = self._meta.get("crops", {})
        result = {}
        for k, v in crops.items():
            if isinstance(v, (list, tuple)) and len(v) == 4:
                result[k] = tuple(float(x) for x in v)
        return result

    def import_folder(self) -> dict:
        """Memindai folder dataset/1..5/ yang sudah ada dan menyiapkan cache thumbnail."""
        self.ensure_dirs()
        imported = 0
        for scale in range(1, 6):
            folder = os.path.join(self.dataset_dir, str(scale))
            if not os.path.isdir(folder):
                continue
            for name in sorted(os.listdir(folder)):
                if not name.lower().endswith(VALID_EXT):
                    continue
                thumb_path = os.path.join(self.thumb_dir, str(scale), f"{name}.jpg")
                if not os.path.isfile(thumb_path):
                    img = cv2.imread(os.path.join(folder, name))
                    if img is not None:
                        self._make_thumbnail(img, scale, name)
                        imported += 1
        return {"imported": imported, "stats": self.stats()}

    def get_samples(self, max_per_class: int = 5) -> Dict[str, list]:
        """Mengembalikan contoh URL thumbnail terkompresi per kelas untuk carousel."""
        result = {}
        for scale in range(1, 6):
            images = self.list_images(scale)[:max_per_class]
            result[str(scale)] = [
                {"filename": img["filename"], "url": img["thumb_url"]}
                for img in images
            ]
        return result

    def get_thumb_path(self, scale: int, filename: str) -> Optional[str]:
        """Mendapatkan path file thumbnail terkompresi <= 640px (tidak menyajikan foto mentah)."""
        self._validate_parts(scale, filename)
        thumb = os.path.join(self.thumb_dir, str(scale), f"{filename}.jpg")
        if os.path.isfile(thumb):
            return thumb
        original = os.path.join(self.dataset_dir, str(scale), filename)
        if os.path.isfile(original):
            img = cv2.imread(original)
            if img is not None:
                self._make_thumbnail(img, scale, filename)
                if os.path.isfile(thumb):
                    return thumb
        return None

    def _make_thumbnail(self, img: np.ndarray, scale: int, filename: str) -> None:
        """Membuat thumbnail JPEG <= 640px untuk galeri & carousel."""
        h, w = img.shape[:2]
        resized = img
        if max(h, w) > THUMB_MAX_DIM:
            factor = THUMB_MAX_DIM / max(h, w)
            resized = cv2.resize(
                img,
                (max(1, int(round(w * factor))), max(1, int(round(h * factor)))),
                interpolation=cv2.INTER_AREA,
            )
        thumb_folder = os.path.join(self.thumb_dir, str(scale))
        os.makedirs(thumb_folder, exist_ok=True)
        cv2.imwrite(
            os.path.join(thumb_folder, f"{filename}.jpg"),
            resized,
            [int(cv2.IMWRITE_JPEG_QUALITY), 85],
        )
