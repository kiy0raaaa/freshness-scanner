"""
scripts/build_samples.py
Bangun aset carousel halaman Pindai.

Dataset proyek ini berbentuk CSV (nilai warna tiap sampel), bukan kumpulan foto
makanan. Karena itu aset carousel dibuat sebagai **kartu referensi per skala**:
warna median kelas dari dataset (tersimpan di `model_meta.json`) digambar sebagai
ilustrasi kertas indikator di atas latar netral. Tidak ada foto palsu.

Sisi panjang 1000 px, JPEG kualitas 80, tanpa EXIF (piksel ditulis ulang OpenCV).
Hasil: `frontend/public/samples/skala1..5.jpg` + `manifest.json`.

Perintah (jalankan dari folder backend):
    python -m scripts.build_samples
"""

from __future__ import annotations

import argparse
import json
from pathlib import Path

import cv2
import numpy as np

from ml.features import hex_to_rgb
from ml.meta import BACKEND_DIR, DEFAULT_META_PATH, SCALE_INFO, load_meta

ROOT = BACKEND_DIR.parent
DEFAULT_OUT = ROOT / "frontend" / "public" / "samples"
LONG_SIDE = 1000
JPEG_QUALITY = 80

# Warna latar & garis tepi: token tema terang (spec 9), tanpa gradasi/bayangan.
BG_RGB = (239, 237, 232)       # surface-2
BORDER_RGB = (218, 215, 207)   # border


def _bgr(rgb):
    r, g, b = rgb
    return (int(b), int(g), int(r))


def render_card(hex_color, long_side=LONG_SIDE):
    """Latar netral + ilustrasi kertas indikator berwarna referensi."""
    width = long_side                         # sisi panjang = lebar
    height = round(long_side * 2 / 3)         # rasio 3:2, cocok untuk carousel
    card = np.zeros((height, width, 3), np.uint8)
    card[:] = _bgr(BG_RGB)

    paper_h = round(height * 0.62)
    paper_w = round(paper_h * 2 / 3)
    x = (width - paper_w) // 2
    y = (height - paper_h) // 2

    # Garis tepi 1 px di luar kertas (pengganti bayangan).
    cv2.rectangle(card, (x - 1, y - 1), (x + paper_w, y + paper_h),
                  _bgr(BORDER_RGB), -1)
    cv2.rectangle(card, (x, y), (x + paper_w - 1, y + paper_h - 1),
                  _bgr(hex_to_rgb(hex_color)), -1)
    return card


def build(out_dir: Path, meta: dict, long_side: int = LONG_SIDE) -> list:
    out_dir.mkdir(parents=True, exist_ok=True)
    for stale in out_dir.glob("skala*.jpg"):     # buang sisa versi sebelumnya
        stale.unlink()

    refs = meta.get("reference_colors") or {}
    manifest = []
    for skala in range(1, 6):
        ref = refs.get(str(skala))
        if not ref or not ref.get("hex"):
            print(f"  skala {skala}: warna referensi tidak ada, dilewati")
            continue
        name = f"skala{skala}.jpg"
        cv2.imwrite(str(out_dir / name), render_card(ref["hex"], long_side),
                    [cv2.IMWRITE_JPEG_QUALITY, JPEG_QUALITY])
        manifest.append({
            "src": f"/samples/{name}",
            "skala": skala,
            "color": ref["hex"],
            "caption": f"Skala {skala} - {SCALE_INFO[skala]['label']}",
            "note": "Ilustrasi dari warna referensi dataset (bukan foto)",
        })
        print(f"  skala {skala}: {ref['hex']} (sumber {ref.get('sumber', '-')})")

    with (out_dir / "manifest.json").open("w", encoding="utf-8") as f:
        json.dump(manifest, f, indent=2, ensure_ascii=False)
    return manifest


def main():
    parser = argparse.ArgumentParser(description="Bangun aset carousel FreshScan")
    parser.add_argument("--meta", default=str(DEFAULT_META_PATH))
    parser.add_argument("--out", default=str(DEFAULT_OUT))
    parser.add_argument("--long-side", type=int, default=LONG_SIDE)
    args = parser.parse_args()

    meta = load_meta(args.meta)
    if not meta:
        raise SystemExit(f"Meta model tidak ditemukan: {args.meta}. Jalankan training dulu.")

    print("Membangun aset carousel (kartu referensi per skala)")
    manifest = build(Path(args.out), meta, args.long_side)
    print(f"Selesai: {len(manifest)} kartu -> {args.out}")


if __name__ == "__main__":
    main()
