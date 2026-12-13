"""
predict.py
Prediksi kesegaran dari satu foto kertas indikator antosianin melalui terminal.

Contoh eksekusi:
    python predict.py foto_baru.jpg
    python predict.py foto_baru.jpg calibration.json
"""

import json
import os
import sys

import cv2

from indicator_gate import get_gate

DEFAULT_CAL = os.path.join(os.path.dirname(os.path.abspath(__file__)), "calibration.json")


def predict_freshness(image_path: str, calibration_path: str = DEFAULT_CAL) -> dict:
    """Memprediksi skala kesegaran dari satu foto indikator menggunakan IndicatorGate."""
    img = cv2.imread(image_path)
    if img is None:
        raise ValueError(f"Gambar tidak dapat dibaca: {image_path}")
    gate = get_gate(calibration_path)
    return gate.analyze(img)


if __name__ == "__main__":
    if len(sys.argv) < 2:
        print("Pemakaian: python predict.py <path_foto> [path_calibration.json]")
        sys.exit(1)
    cal_path = sys.argv[2] if len(sys.argv) >= 3 else DEFAULT_CAL
    hasil = predict_freshness(sys.argv[1], cal_path)
    print(json.dumps(hasil, indent=2, ensure_ascii=False))
