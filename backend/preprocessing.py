"""
preprocessing.py
Tahap 1: Preprocessing citra indikator antosianin (OpenCV) dan pengukuran warna.

Alur tunggal (training & inference):
    baca foto -> (crop area) -> (opsional deteksi blob kertas) -> ROI tengah -> BGR ke HSV -> fitur.

Catatan skala HSV di OpenCV:
    Hue 0-179 (setara 0-358 derajat, dibagi 2), Saturation 0-255, Value 0-255.
"""

import os
from typing import Optional, Tuple

import cv2
import numpy as np

# Nama fitur, urutannya harus sama di training dan inference
FEATURE_NAMES = ["Mean_Hue", "Mean_Saturation", "Std_Hue", "Std_Saturation"]
VALID_EXT = (".jpg", ".jpeg", ".png", ".bmp")


def read_image(image_path: str) -> np.ndarray:
    """Membaca satu foto dalam format BGR. Error jika file tidak ada/rusak."""
    img = cv2.imread(image_path)
    if img is None:
        raise FileNotFoundError(f"Gambar tidak bisa dibaca: {image_path}")
    return img


def extract_roi(img: np.ndarray, ratio: float = 0.5) -> np.ndarray:
    """
    Mengambil area tengah gambar (center crop) agar background tepi terabaikan.
    ratio = proporsi sisi gambar yang diambil (0.5 = separuh lebar & tinggi).
    """
    if not 0 < ratio <= 1:
        raise ValueError("ratio harus di antara 0 dan 1")
    h, w = img.shape[:2]
    roi_h, roi_w = max(1, int(h * ratio)), max(1, int(w * ratio))
    y1 = (h - roi_h) // 2
    x1 = (w - roi_w) // 2
    return img[y1:y1 + roi_h, x1:x1 + roi_w]


def crop_normalized(img: np.ndarray, x: float, y: float, w: float, h: float) -> np.ndarray:
    """
    Memotong area kertas indikator dengan koordinat pecahan 0-1 terhadap gambar asli.
    Dipakai karena foto berisi makanan + wadah, bukan hanya kertas indikator.
    """
    H, W = img.shape[:2]
    x1, y1 = max(0, int(round(x * W))), max(0, int(round(y * H)))
    x2, y2 = min(W, int(round((x + w) * W))), min(H, int(round((y + h) * H)))
    if (x2 - x1) < 10 or (y2 - y1) < 10:
        raise ValueError("Area kertas indikator terlalu kecil. Perbesar kotak seleksi.")
    return img[y1:y2, x1:x2]


def bgr_to_hsv(roi_bgr: np.ndarray) -> np.ndarray:
    """Konversi ROI dari BGR ke HSV (skala OpenCV)."""
    return cv2.cvtColor(roi_bgr, cv2.COLOR_BGR2HSV)


def _circular_hue_stats(hue: np.ndarray) -> Tuple[float, float]:
    """
    Mean dan std Hue dengan statistik sirkular (skala OpenCV 0-179).
    Hue bersifat melingkar (0 dan 179 sama-sama merah).
    """
    rad = hue.astype(np.float64) * np.pi / 90.0  # 0-179 -> 0-2*pi
    s, c = np.sin(rad).mean(), np.cos(rad).mean()
    mean_rad = np.arctan2(s, c) % (2 * np.pi)
    r = min(np.hypot(s, c), 1.0)
    std_rad = np.sqrt(-2.0 * np.log(max(r, 1e-12)))
    mean_h = (mean_rad * 90.0 / np.pi) % 180.0
    std_h = std_rad * 90.0 / np.pi
    return float(mean_h), float(std_h)


def compute_features(hsv_roi: np.ndarray) -> np.ndarray:
    """
    Menghitung [Mean_Hue, Mean_Saturation, Std_Hue, Std_Saturation]
    dari ROI berformat HSV.
    """
    hue = hsv_roi[:, :, 0]
    sat = hsv_roi[:, :, 1].astype(np.float64)
    mean_h, std_h = _circular_hue_stats(hue)
    return np.array([mean_h, float(sat.mean()), std_h, float(sat.std())], dtype=np.float64)


def describe_color_id(h: float, s: float, v: float) -> str:
    """Memetakan nilai HSV OpenCV (H 0-179, S/V 0-255) ke nama warna Indonesia."""
    if v < 35:
        return "hitam"
    if s < 28:
        if v > 205:
            return "putih"
        return "abu-abu terang" if v > 125 else "abu-abu gelap"

    h_mod = h % 180.0
    if h_mod < 7 or h_mod >= 174:
        return "merah muda" if (s < 150 and v > 170) else "merah"
    if h_mod < 20:
        return "jingga"
    if h_mod < 33:
        return "kuning"
    if h_mod < 45:
        return "kuning kehijauan"
    if h_mod < 80:
        return "hijau"
    if h_mod < 95:
        return "toska"
    if h_mod < 115:
        return "biru"
    if h_mod < 128:
        return "biru keunguan"
    if h_mod < 152:
        return "ungu"
    if h_mod < 163:
        return "magenta"
    return "merah muda"


def hsv_to_color_dict(mean_h: float, mean_s: float, mean_v: float) -> dict:
    """Mengonversi nilai rata-rata HSV OpenCV ke hex, RGB, HSV, dan nama warna."""
    h_u8 = int(round(mean_h)) % 180
    s_u8 = int(np.clip(round(mean_s), 0, 255))
    v_u8 = int(np.clip(round(mean_v), 0, 255))
    hsv_px = np.array([[[h_u8, s_u8, v_u8]]], dtype=np.uint8)
    rgb_px = cv2.cvtColor(hsv_px, cv2.COLOR_HSV2RGB)[0, 0]
    r, g, b = int(rgb_px[0]), int(rgb_px[1]), int(rgb_px[2])
    return {
        "hex": f"#{r:02X}{g:02X}{b:02X}",
        "rgb": [r, g, b],
        "hsv": [round(float(mean_h % 180.0), 1), round(float(mean_s), 1), round(float(mean_v), 1)],
        "name": describe_color_id(mean_h, mean_s, mean_v),
    }


def hex_to_color_dict(hex_code: str, source: str = "default") -> dict:
    """Mengubah kode hex #RRGGBB menjadi struktur warna lengkap (RGB, HSV, nama)."""
    cleaned = hex_code.lstrip("#")
    r = int(cleaned[0:2], 16)
    g = int(cleaned[2:4], 16)
    b = int(cleaned[4:6], 16)
    bgr_px = np.array([[[b, g, r]]], dtype=np.uint8)
    hsv_px = cv2.cvtColor(bgr_px, cv2.COLOR_BGR2HSV)[0, 0]
    h, s, v = float(hsv_px[0]), float(hsv_px[1]), float(hsv_px[2])
    return {
        "hex": f"#{r:02X}{g:02X}{b:02X}",
        "rgb": [r, g, b],
        "hsv": [round(h, 1), round(s, 1), round(v, 1)],
        "name": describe_color_id(h, s, v),
        "source": source,
    }


def measure_color(hsv_roi: np.ndarray) -> dict:
    """Mengukur warna representatif dari ROI HSV (Hue sirkular, S dan V rata-rata)."""
    mean_h, _ = _circular_hue_stats(hsv_roi[:, :, 0])
    mean_s = float(hsv_roi[:, :, 1].mean())
    mean_v = float(hsv_roi[:, :, 2].mean())
    return hsv_to_color_dict(mean_h, mean_s, mean_v)


def assess_quality(hsv_roi: np.ndarray) -> dict:
    """Mengevaluasi kecerahan dan pantulan cahaya (glare) pada ROI."""
    sat = hsv_roi[:, :, 1].astype(np.float64)
    val = hsv_roi[:, :, 2].astype(np.float64)
    brightness = round(float(val.mean()), 1)
    # Glare ditandai piksel sangat terang sekaligus kehilangan saturasi
    glare_mask = (val > 245) & (sat < 35)
    glare_ratio = round(float(glare_mask.mean()), 4)

    hints = []
    if brightness < 65:
        hints.append("Area terlalu gelap. Tambah cahaya atau hindari bayangan.")
    elif brightness > 240 and glare_ratio > 0.05:
        hints.append("Area terlalu terang atau overexposed.")
    if glare_ratio > 0.06:
        hints.append("Terdeteksi pantulan cahaya (glare). Ubah sedikit sudut kamera.")

    ok = brightness >= 65 and glare_ratio <= 0.06
    return {
        "brightness": brightness,
        "glare_ratio": glare_ratio,
        "ok": ok,
        "hints": hints,
    }


def detect_paper_box(img_bgr: np.ndarray) -> Tuple[bool, Optional[Tuple[float, float, float, float]]]:
    """
    Mendeteksi blob kertas indikator di dalam area gambar/crop.
    Return: (paper_found, (x, y, w, h) pecahan 0-1 terhadap img_bgr).
    """
    H, W = img_bgr.shape[:2]
    if H < 12 or W < 12:
        return False, None

    # Perkecil sementara agar segmentasi morfologi cepat dan tahan noise
    max_dim = max(H, W)
    scale = 240.0 / max_dim if max_dim > 240 else 1.0
    sw = max(16, int(round(W * scale)))
    sh = max(16, int(round(H * scale)))
    small = cv2.resize(img_bgr, (sw, sh), interpolation=cv2.INTER_AREA)

    hsv = cv2.cvtColor(small, cv2.COLOR_BGR2HSV)
    lab = cv2.cvtColor(small, cv2.COLOR_BGR2LAB).astype(np.float32)

    # Kasus 1: crop sudah pas membungkus kertas berwarna seragam
    center_hsv = extract_roi(hsv, 0.6)
    center_lab = extract_roi(lab, 0.6)
    sat_med = float(np.median(center_hsv[:, :, 1]))
    val_med = float(np.median(center_hsv[:, :, 2]))
    lab_std = float(center_lab[:, :, 1].std() + center_lab[:, :, 2].std())
    if sat_med >= 28 and 20 <= val_med <= 252 and lab_std <= 18.0:
        return True, (0.0, 0.0, 1.0, 1.0)

    # Kasus 2: kertas indikator berada di tengah/dalam latar makanan atau wadah
    pad_y = max(2, int(sh * 0.08))
    pad_x = max(2, int(sw * 0.08))
    border_pixels = np.concatenate([
        lab[:pad_y, :, :].reshape(-1, 3),
        lab[-pad_y:, :, :].reshape(-1, 3),
        lab[:, :pad_x, :].reshape(-1, 3),
        lab[:, -pad_x:, :].reshape(-1, 3),
    ], axis=0)
    bg_med = np.median(border_pixels, axis=0)
    dist_bg = np.linalg.norm(lab - bg_med, axis=2)

    sat = hsv[:, :, 1]
    val = hsv[:, :, 2]
    mask = (((sat >= 28) & (val >= 20)) | ((dist_bg >= 22.0) & (sat >= 16))).astype(np.uint8) * 255

    kernel_open = np.ones((3, 3), np.uint8)
    kernel_close = np.ones((5, 5), np.uint8)
    mask = cv2.morphologyEx(mask, cv2.MORPH_OPEN, kernel_open)
    mask = cv2.morphologyEx(mask, cv2.MORPH_CLOSE, kernel_close)

    contours, _ = cv2.findContours(mask, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
    total_area = float(sw * sh)
    best_score = -1.0
    best_box = None

    for cnt in contours:
        area = cv2.contourArea(cnt)
        area_ratio = area / total_area
        if area_ratio < 0.03 or area_ratio > 0.94:
            continue
        bx, by, bw, bh = cv2.boundingRect(cnt)
        if bw < 6 or bh < 6:
            continue
        aspect = bw / float(bh)
        if aspect < 0.25 or aspect > 4.0:
            continue
        rectangularity = area / float(bw * bh)
        if rectangularity < 0.42:
            continue

        # Nilai kekompakan + saturasi + kedekatan ke pusat kotak pemindai
        patch_hsv = hsv[by:by + bh, bx:bx + bw]
        patch_lab = lab[by:by + bh, bx:bx + bw]
        patch_sat = float(patch_hsv[:, :, 1].mean())
        patch_spread = float(patch_lab[:, :, 1].std() + patch_lab[:, :, 2].std())
        if patch_sat < 22 and patch_spread > 38:
            continue

        cx_norm = (bx + bw * 0.5) / sw
        cy_norm = (by + bh * 0.5) / sh
        center_bonus = max(0.2, 1.0 - np.hypot(cx_norm - 0.5, cy_norm - 0.5))
        uniformity_bonus = max(0.3, 1.0 - patch_spread / 60.0)
        score = area_ratio * rectangularity * center_bonus * uniformity_bonus * (1.0 + patch_sat / 255.0)

        if score > best_score:
            best_score = score
            best_box = (bx / float(sw), by / float(sh), bw / float(sw), bh / float(sh))

    if best_box is not None:
        return True, best_box

    return False, None


def _combine_boxes(
    outer: Optional[Tuple[float, float, float, float]],
    inner: Tuple[float, float, float, float],
) -> Tuple[float, float, float, float]:
    """Menggabungkan koordinat box lokal di dalam outer ke koordinat gambar penuh 0-1."""
    if outer is None:
        return inner
    ox, oy, ow, oh = outer
    ix, iy, iw, ih = inner
    return (
        max(0.0, min(1.0, ox + ix * ow)),
        max(0.0, min(1.0, oy + iy * oh)),
        max(0.0, min(1.0, iw * ow)),
        max(0.0, min(1.0, ih * oh)),
    )


def _to_bgr_array(image_or_path) -> np.ndarray:
    """Memuat gambar menjadi ndarray BGR dari path atau ndarray."""
    if isinstance(image_or_path, (str, os.PathLike)):
        return read_image(str(image_or_path))
    if isinstance(image_or_path, np.ndarray):
        return image_or_path
    raise TypeError("Input harus path gambar atau numpy.ndarray BGR.")


def extract_pipeline_artifacts(
    image_or_path,
    roi_ratio: float = 0.5,
    crop: Optional[Tuple[float, float, float, float]] = None,
    auto_detect: bool = False,
) -> dict:
    """
    Pipeline sumber kebenaran tunggal untuk training dan inference:
    gambar -> (crop) -> (opsional deteksi kertas) -> ROI -> HSV -> fitur, warna, kualitas.
    """
    img = _to_bgr_array(image_or_path)
    base_crop = crop
    cropped = crop_normalized(img, *crop) if crop is not None else img

    paper_found = True
    paper_box = base_crop if base_crop is not None else (0.0, 0.0, 1.0, 1.0)
    target_region = cropped

    if auto_detect:
        found, local_box = detect_paper_box(cropped)
        paper_found = found
        if found and local_box is not None:
            paper_box = _combine_boxes(base_crop, local_box)
            # Gunakan hasil segmentasi jika ukurannya memadai untuk ROI
            lx, ly, lw, lh = local_box
            if lw * cropped.shape[1] >= 12 and lh * cropped.shape[0] >= 12:
                target_region = crop_normalized(cropped, lx, ly, lw, lh)
        else:
            paper_box = None

    roi = extract_roi(target_region, roi_ratio)
    hsv = bgr_to_hsv(roi)
    features = compute_features(hsv)
    detected_color = measure_color(hsv)
    quality = assess_quality(hsv)

    return {
        "features": features,
        "detected_color": detected_color,
        "quality": quality,
        "paper_found": paper_found,
        "paper_box": (
            {
                "x": round(paper_box[0], 4),
                "y": round(paper_box[1], 4),
                "w": round(paper_box[2], 4),
                "h": round(paper_box[3], 4),
            }
            if paper_box is not None
            else None
        ),
    }


def extract_features(
    image_or_path,
    roi_ratio: float = 0.5,
    crop: Optional[Tuple[float, float, float, float]] = None,
    auto_detect: bool = False,
) -> np.ndarray:
    """
    Fungsi tunggal ekstraksi 4 fitur HSV [Mean_Hue, Mean_Saturation, Std_Hue, Std_Saturation].
    Dipakai bersama oleh training, CLI predict.py, dan REST API.
    """
    artifacts = extract_pipeline_artifacts(
        image_or_path,
        roi_ratio=roi_ratio,
        crop=crop,
        auto_detect=auto_detect,
    )
    return artifacts["features"]


def load_dataset(dataset_dir: str, roi_ratio: float = 0.5, crop_map: Optional[dict] = None):
    """
    Membaca seluruh dataset dari sub-folder 1..5.
    crop_map opsional memetakan path relatif (mis. '5/foto.jpg') ke tuple (x, y, w, h).
    """
    X, y = [], []
    crop_map = crop_map or {}
    for scale in range(1, 6):
        folder = os.path.join(dataset_dir, str(scale))
        if not os.path.isdir(folder):
            print(f"[peringatan] folder tidak ada: {folder}")
            continue
        for name in sorted(os.listdir(folder)):
            if not name.lower().endswith(VALID_EXT):
                continue
            rel_key = f"{scale}/{name}"
            crop = crop_map.get(rel_key)
            try:
                feats = extract_features(os.path.join(folder, name), roi_ratio=roi_ratio, crop=crop)
                X.append(feats)
                y.append(scale)
            except (FileNotFoundError, ValueError) as e:
                print(f"[dilewati] {e}")
    if not X:
        raise RuntimeError(f"Tidak ada gambar valid di {dataset_dir}")
    return np.array(X), np.array(y)


if __name__ == "__main__":
    import sys

    if len(sys.argv) < 2:
        print("Pemakaian: python preprocessing.py <path_foto>")
        sys.exit(1)
    feats = extract_features(sys.argv[1])
    for n, v in zip(FEATURE_NAMES, feats):
        print(f"{n}: {v:.2f}")
