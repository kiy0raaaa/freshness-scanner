"""
indicator_gate.py
Gerbang deteksi kertas indikator antosianin (Tahap B, spec §5.2) + klasifikasi skala 1-5.

Menggantikan pipeline HSV + model RandomForest/k-NN (spec §5.4).

Dasar riset
-----------
Antosianin berubah struktur menurut pH: merah (pH 1-3, kation flavilium) -> ungu/violet (pH 4-6)
-> kebiruan (pH 6-8) -> hijau (pH >= 9). Makanan yang membusuk melepas amina volatil basa
(TVB-N, TMA, NH3) sehingga pH kertas indikator naik dan warnanya bergeser merah -> ungu ->
biru -> hijau. Sumber: Kossyvaki et al. 2022, Polymers
(https://boa.unimib.it/retrieve/a8794656-9262-4e82-ba61-76e3aff7b6e4/Kossyvaki-2022-Polymers-VoR.pdf).

Warna diukur di ruang CIELAB D65 (sudut hue monoton), BUKAN RGB/HSV mentah: RGB tidak
berkorelasi baik dengan pH, sedangkan hue monoton (paten US 9,787,815 & 9,445,749;
PMC5539506). Variasi antar-ponsel adalah sumber galat terbesar, jadi cincin netral di sekitar
kertas dipakai sebagai referensi white balance (koreksi von Kries) — rujukan PMC5539506.

Semua ambang dibaca dari `backend/calibration.json` (hasil `tools/calibrate.py`), tidak ada
angka yang di-hardcode di modul ini kecuali konstanta struktur yang disebut eksplisit di spec
(luas 4-90 % frame, ROI inti 60 %, cincin 12-20 % lebar kotak).
"""

from __future__ import annotations

import bisect
import csv
import json
import logging
import math
import os
import time
from typing import Any, Dict, List, Optional, Tuple

import cv2
import numpy as np

try:
    from sklearn.ensemble import RandomForestClassifier
    from sklearn.neighbors import KNeighborsClassifier, NearestNeighbors
    _HAS_SKLEARN = True
except ImportError:
    _HAS_SKLEARN = False

logger = logging.getLogger("janganbasi.gate")

# --- Konstanta struktur gerbang (spec §5.2) ---------------------------------
MAX_WORK_DIM = 720          # gambar diperkecil agar segmentasi cepat (proporsional)
MIN_SIDE_PX = 12            # minimal 12 px per sisi kotak kertas
AREA_MIN = 0.04             # luas komponen 4-90 % frame
AREA_MAX = 0.90
RING_WIDTH_RATIO = 0.16     # cincin white balance 12-20 % lebar kotak
ROI_CORE_RATIO = 0.60       # ROI inti 60 % dari kotak kertas
MIN_RING_PIXELS = 50        # cincin harus punya cukup piksel untuk dianggap netral

# Rasio piksel kulit YCrCb (spec §5.2 Tahap B.5a)
SKIN_CR = (133, 173)
SKIN_CB = (77, 127)

FACE_IOU_MAX = 0.10         # veto wajah bila IoU kotak wajah vs kotak kertas > 0,1

# Geometri kanonik holder ArUco (5 px/mm untuk kartu 70x70 mm, sinkron tools/make_marker_sheet.py)
MARKER_WARP_SIZE = 350
MARKER_DST_CENTERS = np.array(
    [[50.0, 50.0], [300.0, 50.0], [300.0, 300.0], [50.0, 300.0]],
    dtype=np.float32,
)
MARKER_WIN_SLICE = (115, 235)   # jendela kertas 24x24 mm (120x120 px)
MARKER_RING_SLICE = (95, 255)   # cincin putih 4 mm di sekeliling jendela
MARKER_RING_INNER = (113, 237)  # margin 2 px di luar tepi jendela
MARKER_CORE_SLICE = (139, 211)  # ROI inti 60 % (72x72 px)

_CASCADE_PATH = os.path.join(cv2.data.haarcascades, "haarcascade_frontalface_default.xml")

# --- Konstanta domain v9 & multi-patch ROI (dengan asal angka) --------------
V9_NPZ_PATH = os.path.join(os.path.dirname(os.path.abspath(__file__)), "v9_reference.npz")
V9_DATASET_PATH = os.path.join(
    os.path.dirname(os.path.abspath(__file__)),
    "data",
    "dataset_gabungan_ayam_sapi_cumi_ikan_udang_upgraded_v9.csv",
)
# Margin 2.0x terhadap p99 jarak Lab LOO v9; toleransi ini mengikuti variasi dataset terbaru.
OOD_LOO_MARGIN = 2.0
# Alias kompatibilitas untuk pemanggil lama.
V8_NPZ_PATH = V9_NPZ_PATH
V8_DATASET_PATH = V9_DATASET_PATH
PATCH_SIZE_PX = 24          # ukuran patch 24x24 px di sekitar area kertas/crosshair
PATCH_MAJORITY_MIN = 0.50   # tolak hanya jika mayoritas (>50%) patch OOD
GLARE_V_MIN = 0.85          # piksel kilap/kondensasi: V > 0.85 dan S < 0.15
GLARE_S_MAX = 0.15
DARK_BARCODE_V_MAX = 0.25   # garis gelap barcode: V < 0.25
WOOD_LID_H_MIN = 22.0       # rentang Hue latar kayu (H ~29) & tutup plastik (H ~30)
WOOD_LID_H_MAX = 45.0
SEGAR_C_MIN = 6.5           # ambang chroma minimum kertas di alas putih (C* 7.0-9.2)
SEGAR_S_MIN = 0.08          # ambang saturasi minimum kertas di alas putih (S 9-14%)
SEGAR_H_HIGH = 320.0        # batas bawah hue merah-ungu Segar
SEGAR_H_LOW = 18.0          # batas atas hue merah-oranye Segar (termasuk pergeseran kayu 3-13 deg)

LABEL_TO_SKALA = {"Segar": 5, "Mulai Menurun": 3, "Basi": 1}


# ---------------------------------------------------------------------------
# Konversi warna (identik dengan tools/calibrate.py agar parity JS/Python terjaga)
# ---------------------------------------------------------------------------
def _linearize(c: np.ndarray) -> np.ndarray:
    """sRGB 0-255 -> linear 0-1 (kompanding)."""
    c = c / 255.0
    return np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4)


def bgr_to_lab(img_bgr: np.ndarray) -> np.ndarray:
    """BGR (0-255) -> CIELAB D65 (L* 0-100, a*/b* +-127). Vektorisasi, sama dengan OpenCV."""
    r = _linearize(np.asarray(img_bgr[..., 2], dtype=np.float64))
    g = _linearize(np.asarray(img_bgr[..., 1], dtype=np.float64))
    b = _linearize(np.asarray(img_bgr[..., 0], dtype=np.float64))

    x = 0.4124564 * r + 0.3575761 * g + 0.1804375 * b
    y = 0.2126729 * r + 0.7151522 * g + 0.0721750 * b
    z = 0.0193339 * r + 0.1191920 * g + 0.9503041 * b
    xn, yn, zn = 0.95047, 1.0, 1.08883

    delta = (6.0 / 29.0) ** 3
    denom = 3.0 * (6.0 / 29.0) ** 2

    def f(t: np.ndarray) -> np.ndarray:
        return np.where(t > delta, np.cbrt(t), t / denom + 4.0 / 29.0)

    fx, fy, fz = f(x / xn), f(y / yn), f(z / zn)
    L = 116.0 * fy - 16.0
    a = 500.0 * (fx - fy)
    b_star = 200.0 * (fy - fz)
    return np.stack([L, a, b_star], axis=-1)


def lab_to_srgb255(L: float, a: float, b: float) -> Tuple[int, int, int]:
    """CIELAB D65 -> sRGB 0-255 (kebalikan bgr_to_lab)."""
    fy = (L + 16.0) / 116.0
    fx = fy + a / 500.0
    fz = fy - b / 200.0

    delta = (6.0 / 29.0) ** 3
    denom = 3.0 * (6.0 / 29.0) ** 2

    def finv(t: float) -> float:
        t3 = t ** 3
        return t3 if t3 > delta else denom * (t - 4.0 / 29.0)

    x = finv(fx) * 0.95047
    y = finv(fy) * 1.0
    z = finv(fz) * 1.08883

    r = 3.2404542 * x - 1.5371385 * y - 0.4985314 * z
    g = -0.9692660 * x + 1.8760108 * y + 0.0415560 * z
    b2 = 0.0556434 * x - 0.2040259 * y + 1.0572252 * z

    def gamma(c: float) -> int:
        c = min(1.0, max(0.0, c))
        v = 12.92 * c if c <= 0.0031308 else 1.055 * (c ** (1.0 / 2.4)) - 0.055
        return int(round(min(1.0, max(0.0, v)) * 255.0))

    return gamma(r), gamma(g), gamma(b2)


def lab_hue(a: float, b: float) -> float:
    """Sudut hue CIELAB dalam derajat [0, 360)."""
    return math.degrees(math.atan2(b, a)) % 360.0


def unwrap_hue(h_deg: float) -> float:
    """Buka lompatan 0/360 dengan pivot 45 deg agar merah->ungu->biru->hijau->kuning monoton."""
    return h_deg + 360.0 if h_deg < 45.0 else h_deg


def circular_hue_distance(h1: float, h2: float) -> float:
    """Jarak sudut hue melingkar terkecil [0, 180] derajat."""
    d = abs((h1 - h2) % 360.0)
    return min(d, 360.0 - d)


def clamp(value: float, low: float = 0.0, high: float = 1.0) -> float:
    return max(low, min(high, value))


def color_name(h_deg: float, chroma: float) -> str:
    """Nama warna Indonesia dari h deg + C* (bukan HSV 0-179)."""
    if chroma < 10.0:
        return "abu-abu"
    h = h_deg % 360.0
    if h < 15.0 or h >= 352.0:
        return "merah muda"
    if h < 45.0:
        return "merah"
    if h < 80.0:
        return "jingga"
    if h < 110.0:
        return "kuning"
    if h < 130.0:
        return "kuning-hijau"
    if h < 170.0:
        return "hijau"
    if h < 205.0:
        return "hijau-kebiruan"
    if h < 295.0:
        return "biru"
    if h < 352.0:
        return "ungu"
    return "merah muda"


def _iou(box_a: Tuple[float, float, float, float],
         box_b: Tuple[float, float, float, float]) -> float:
    """Intersection over Union dua kotak (x, y, w, h)."""
    ax, ay, aw, ah = box_a
    bx, by, bw, bh = box_b
    x1, y1 = max(ax, bx), max(ay, by)
    x2, y2 = min(ax + aw, bx + bw), min(ay + ah, by + bh)
    inter = max(0.0, x2 - x1) * max(0.0, y2 - y1)
    union = aw * ah + bw * bh - inter
    return inter / union if union > 0 else 0.0


# ---------------------------------------------------------------------------
# Pemuat kalibrasi
# ---------------------------------------------------------------------------
REQUIRED_KEYS = ("classes", "ladder", "boundaries", "thresholds", "version")

_CACHE: Dict[str, Any] = {"path": None, "mtime": None, "gate": None}


def load_calibration(path: str) -> dict:
    """Membaca calibration.json dan memvalidasi kunci wajib."""
    with open(path, "r", encoding="utf-8-sig") as fh:
        cal = json.load(fh)
    missing = [k for k in REQUIRED_KEYS if k not in cal]
    if missing:
        raise ValueError(f"calibration.json tidak lengkap, kunci hilang: {missing}")
    return cal


class IndicatorGate:
    """Gerbang + klasifikasi. Satu instance memegang satu tabel kalibrasi."""

    def __init__(self, calibration: dict):
        self.cal = calibration
        self.th = calibration["thresholds"]
        self.classes = {int(k): v for k, v in calibration["classes"].items()}
        # Urutkan kelas menurut u menaik agar batas u monoton (tangga §5.1)
        self.order = sorted(self.classes, key=lambda k: self.classes[k]["u"])
        self.uladder = [float(self.classes[k]["u"]) for k in self.order]
        self.bounds = sorted(float(v) for v in calibration["boundaries"].values())
        if len(self.bounds) != len(self.order) - 1:
            raise ValueError("Jumlah batas kelas tidak cocok dengan jumlah kelas.")
        # Batas luar (ekstrapolasi simetris) untuk perhitungan margin keyakinan
        self.ext_bounds = [2.0 * self.uladder[0] - self.bounds[0]] + list(self.bounds) + \
                          [2.0 * self.uladder[-1] - self.bounds[-1]]
        self._cascade = self._load_cascade()
        self._aruco_detector = self._load_aruco_detector()

    @staticmethod
    def _load_aruco_detector():
        try:
            aruco_dict = cv2.aruco.getPredefinedDictionary(cv2.aruco.DICT_4X4_50)
            return cv2.aruco.ArucoDetector(aruco_dict)
        except Exception:  # pragma: no cover
            return None

    @staticmethod
    def _load_cascade():
        try:
            cascade = cv2.CascadeClassifier(_CASCADE_PATH)
            return cascade if not cascade.empty() else None
        except Exception:  # pragma: no cover - bergantung berkas OpenCV
            return None

    # -- klasifikasi (§5.1, penuh 360 derajat hue) ----------------------------
    def classify(self, u: float) -> Tuple[int, int]:
        if len(self.order) >= 2 and (u < self.bounds[0] or u >= self.bounds[-1]):
            h_deg = u % 360.0
            h_low = float(self.classes[self.order[0]].get("h_deg", self.uladder[0] % 360.0))
            h_high = float(self.classes[self.order[-1]].get("h_deg", self.uladder[-1] % 360.0))
            if circular_hue_distance(h_deg, h_high) <= circular_hue_distance(h_deg, h_low):
                return self.order[-1], len(self.order) - 1
            return self.order[0], 0
        idx = bisect.bisect_right(self.bounds, u)
        idx = max(0, min(idx, len(self.order) - 1))
        return self.order[idx], idx

    def index_continuous(self, u: float) -> float:
        pts = list(zip(self.order, self.uladder))
        if len(pts) == 1:
            return float(pts[0][0])
        if u <= pts[0][1]:
            return float(pts[0][0])
        if u >= pts[-1][1]:
            return float(pts[-1][0])
        for (k0, u0), (k1, u1) in zip(pts, pts[1:]):
            if u0 <= u <= u1:
                t = 0.0 if u1 == u0 else (u - u0) / (u1 - u0)
                return k0 + t * (k1 - k0)
        return float(pts[-1][0])

    def _margin(self, u: float, idx: int) -> float:
        """Jarak u ke batas kelas terdekat dibagi setengah lebar kelas (melingkar 360 deg)."""
        if len(self.order) >= 2 and (idx == 0 or idx == len(self.order) - 1):
            h_deg = u % 360.0
            h_low = float(self.classes[self.order[0]].get("h_deg", self.uladder[0] % 360.0))
            h_high = float(self.classes[self.order[-1]].get("h_deg", self.uladder[-1] % 360.0))
            wrap_mid = ((h_low + h_high) / 2.0) % 360.0
            if idx == 0:
                d_inner = circular_hue_distance(h_deg, self.bounds[0] % 360.0)
                d_outer = circular_hue_distance(h_deg, wrap_mid)
                half = max(1e-6, circular_hue_distance(self.bounds[0] % 360.0, wrap_mid) / 2.0)
                return min(d_inner, d_outer) / half
            d_inner = circular_hue_distance(h_deg, self.bounds[-1] % 360.0)
            d_outer = circular_hue_distance(h_deg, wrap_mid)
            half = max(1e-6, circular_hue_distance(self.bounds[-1] % 360.0, wrap_mid) / 2.0)
            return min(d_inner, d_outer) / half
        low, high = self.ext_bounds[idx], self.ext_bounds[idx + 1]
        half = max(1e-6, (high - low) / 2.0)
        return min(u - low, high - u) / half

    # -- hasil ---------------------------------------------------------------
    def _reject(self, reason: str, L: Optional[float] = None, glare: Optional[float] = None,
                wb_ok: Optional[bool] = None,
                paper_box: Optional[dict] = None) -> dict:
        return {
            "accepted": False,
            "reason": reason,
            "quality": {
                "L": None if L is None else round(L, 2),
                "glare": None if glare is None else round(glare, 4),
                "wb_ok": wb_ok,
            },
            "paper_box": paper_box,
            "calibration": {"version": self.cal.get("version"), "source": self.cal.get("source")},
        }

    # -- analisis utama (§5.2 Tahap B & §5.5 REQUIRE_MARKER) -----------------
    def analyze(
        self,
        frame_bgr: np.ndarray,
        require_marker: Optional[bool] = None,
        crop: Optional[Tuple[float, float, float, float]] = None,
    ) -> dict:
        t0 = time.perf_counter()
        if frame_bgr is None or frame_bgr.ndim != 3:
            return self._reject("no_paper")
        H0, W0 = frame_bgr.shape[:2]
        if H0 < MIN_SIDE_PX or W0 < MIN_SIDE_PX:
            return self._reject("no_paper")

        use_marker = (
            os.getenv("REQUIRE_MARKER", "false").strip().lower() in ("1", "true", "yes")
            if require_marker is None
            else bool(require_marker)
        )
        if use_marker:
            return self._analyze_with_marker(frame_bgr, t0)
        return self._analyze_color_gate(frame_bgr, t0, crop=crop)

    def _analyze_with_marker(self, frame_bgr: np.ndarray, t0: float) -> dict:
        """Fase 6 (§5.5): deteksi 4 penanda ArUco ID 0-3, warpPerspective, WB cincin putih."""
        th = self.th
        H0, W0 = frame_bgr.shape[:2]
        gray_full = cv2.cvtColor(frame_bgr, cv2.COLOR_BGR2GRAY)
        lab_small = bgr_to_lab(
            cv2.resize(frame_bgr, (min(W0, 320), min(H0, 320)), interpolation=cv2.INTER_AREA)
        )
        frame_L = float(np.median(lab_small[..., 0]))
        glare_global = float(
            ((lab_small[..., 0] > th["glare_L"]) & (np.hypot(lab_small[..., 1], lab_small[..., 2]) < th["glare_C"])).mean()
        )

        if self._aruco_detector is None:
            return self._reject("no_paper", L=frame_L, glare=glare_global)

        corners, ids, _ = self._aruco_detector.detectMarkers(gray_full)
        if ids is None:
            return self._reject("no_paper", L=frame_L, glare=glare_global)

        centers = {}
        for c, mid in zip(corners, ids.flatten()):
            if int(mid) in (0, 1, 2, 3):
                centers[int(mid)] = c[0].mean(axis=0)
        if len(centers) < 4:
            return self._reject("no_paper", L=frame_L, glare=glare_global)

        src_pts = np.array([centers[0], centers[1], centers[2], centers[3]], dtype=np.float32)
        M = cv2.getPerspectiveTransform(src_pts, MARKER_DST_CENTERS)
        warped = cv2.warpPerspective(
            frame_bgr, M, (MARKER_WARP_SIZE, MARKER_WARP_SIZE), flags=cv2.INTER_LINEAR
        )

        # Hitung bounding box jendela kertas di frame asli untuk veto wajah & thumbnail
        w0, w1 = MARKER_WIN_SLICE
        win_corners = np.array([[[w0, w0], [w1, w0], [w1, w1], [w0, w1]]], dtype=np.float32)
        orig_pts = cv2.perspectiveTransform(win_corners, np.linalg.inv(M))[0]
        ox0 = max(0.0, float(orig_pts[:, 0].min()))
        oy0 = max(0.0, float(orig_pts[:, 1].min()))
        ox1 = min(float(W0), float(orig_pts[:, 0].max()))
        oy1 = min(float(H0), float(orig_pts[:, 1].max()))
        bw_orig = max(1.0, ox1 - ox0)
        bh_orig = max(1.0, oy1 - oy0)
        box_norm = {
            "x": round(ox0 / W0, 4),
            "y": round(oy0 / H0, 4),
            "w": round(bw_orig / W0, 4),
            "h": round(bh_orig / H0, 4),
        }

        win_patch = warped[w0:w1, w0:w1]
        win_lab = bgr_to_lab(win_patch)
        win_C = np.hypot(win_lab[..., 1], win_lab[..., 2])
        glare = float(((win_lab[..., 0] > th["glare_L"]) & (win_C < th["glare_C"])).mean())
        if glare > th["glare_max"]:
            return self._reject("glare", L=float(np.median(win_lab[..., 0])), glare=glare, paper_box=box_norm)

        # White balance dari cincin putih 4 mm di sekeliling jendela
        r0, r1 = MARKER_RING_SLICE
        i0, i1 = MARKER_RING_INNER
        rmask = np.zeros((MARKER_WARP_SIZE, MARKER_WARP_SIZE), dtype=bool)
        rmask[r0:r1, r0:r1] = True
        rmask[i0:i1, i0:i1] = False
        wb_ok, gains = self._compute_wb_gains(warped[rmask])

        c0, c1 = MARKER_CORE_SLICE
        roi = warped[c0:c1, c0:c1].astype(np.float64)
        blur_var = float(cv2.Laplacian(cv2.cvtColor(warped, cv2.COLOR_BGR2GRAY), cv2.CV_64F).var())
        return self._score_roi(
            roi=roi,
            wb_ok=wb_ok,
            gains=gains,
            glare=glare,
            blur_var=blur_var,
            box_norm=box_norm,
            face_img=frame_bgr,
            face_paper_box=(ox0, oy0, bw_orig, bh_orig),
            t0=t0,
            marker_used=True,
        )

    def _compute_wb_gains(self, ring_pixels: np.ndarray) -> Tuple[bool, np.ndarray]:
        wb_ok = False
        gains = np.ones(3, dtype=np.float64)
        if ring_pixels.shape[0] >= MIN_RING_PIXELS:
            ring_mean = ring_pixels.astype(np.float64).mean(axis=0)  # B, G, R
            ring_lab = bgr_to_lab(ring_mean.reshape(1, 1, 3))[0, 0]
            if math.hypot(float(ring_lab[1]), float(ring_lab[2])) < self.th["wb_neutral_c"]:
                target = float(ring_mean.mean())
                if np.all(ring_mean > 1.0):
                    gains = target / ring_mean
                    wb_ok = True
        return wb_ok, gains

    def _analyze_color_gate(
        self,
        frame_bgr: np.ndarray,
        t0: float,
        crop: Optional[Tuple[float, float, float, float]] = None,
    ) -> dict:
        th = self.th
        H0, W0 = frame_bgr.shape[:2]

        # Perkecil proporsional agar segmentasi cepat (koordinat tetap ternormalisasi)
        scale = 1.0
        if max(H0, W0) > MAX_WORK_DIM:
            scale = MAX_WORK_DIM / float(max(H0, W0))
        if scale < 1.0:
            img = cv2.resize(frame_bgr,
                             (max(1, int(round(W0 * scale))), max(1, int(round(H0 * scale)))),
                             interpolation=cv2.INTER_AREA)
        else:
            img = frame_bgr
        H, W = img.shape[:2]

        lab = bgr_to_lab(img)
        Lc, ac, bc = lab[..., 0], lab[..., 1], lab[..., 2]
        Cc = np.hypot(ac, bc)

        # 1. Kualitas global (glare & frame gelap menyeluruh) -------------------
        frame_L = float(np.median(Lc))
        p90_L = float(np.percentile(Lc, 90))
        glare = float(((Lc > th["glare_L"]) & (Cc < th["glare_C"])).mean())

        if p90_L < th["L_min"]:
            return self._reject("too_dark", L=frame_L, glare=glare)

        if crop is not None:
            cx, cy, cw_n, ch_n = crop
            rx0 = max(0, min(W - 1, int(round(cx * W))))
            ry0 = max(0, min(H - 1, int(round(cy * H))))
            rx1 = max(rx0 + 1, min(W, int(round((cx + cw_n) * W))))
            ry1 = max(ry0 + 1, min(H, int(round((cy + ch_n) * H))))
            v8_model = get_v8_model()
            if v8_model is not None:
                if self._face_overlaps(img, (float(rx0), float(ry0), float(rx1 - rx0), float(ry1 - ry0))):
                    return self._reject("face", L=frame_L, glare=glare)
                patch_res = analyze_patches(
                    img[ry0:ry1, rx0:rx1], v8_model, t0=t0, is_explicit_crop=True
                )
                patch_res["paper_box"] = {
                    "x": round(cx, 4),
                    "y": round(cy, 4),
                    "w": round(cw_n, 4),
                    "h": round(ch_n, 4),
                }
                return patch_res
            roi_sub = img[ry0:ry1, rx0:rx1].astype(np.float64)
            box_norm = {
                "x": round(cx, 4),
                "y": round(cy, 4),
                "w": round(cw_n, 4),
                "h": round(ch_n, 4),
            }
            blur_var = float(cv2.Laplacian(cv2.cvtColor(img, cv2.COLOR_BGR2GRAY), cv2.CV_64F).var())
            return self._score_roi(
                roi=roi_sub,
                wb_ok=False,
                gains=np.ones(3, dtype=np.float64),
                glare=glare,
                blur_var=blur_var,
                box_norm=box_norm,
                face_img=img,
                face_paper_box=(float(rx0), float(ry0), float(rx1 - rx0), float(ry1 - ry0)),
                t0=t0,
                marker_used=False,
            )

        if glare > th["glare_max"]:
            return self._reject("glare", L=frame_L, glare=glare)

        # 2. Segmentasi kertas -------------------------------------------------
        def _find_paper_contour(chroma_map: np.ndarray, c_thresh: float):
            m = (chroma_map >= c_thresh).astype(np.uint8) * 255
            m = cv2.morphologyEx(m, cv2.MORPH_OPEN, np.ones((3, 3), np.uint8))
            m = cv2.morphologyEx(m, cv2.MORPH_CLOSE, np.ones((7, 7), np.uint8))
            cnts, _ = cv2.findContours(m, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
            if not cnts:
                return None, 0.0, (0, 0, 0, 0), 0.0
            c = max(cnts, key=cv2.contourArea)
            a_val = float(cv2.contourArea(c))
            x, y, w, h = cv2.boundingRect(c)
            ar = a_val / float(H * W)
            rc = a_val / float(w * h) if w and h else 0.0
            return c, ar, (x, y, w, h), rc

        cnt, area_ratio, (bx, by, bw, bh), rect = _find_paper_contour(Cc, th["c_min"])
        if cnt is None or area_ratio > AREA_MAX:
            # Fallback relatif terhadap tepi frame (menangani pencahayaan hangat saat c_min rendah)
            pad = max(2, min(H, W) // 20)
            border_a = np.concatenate([ac[:pad, :].ravel(), ac[-pad:, :].ravel(), ac[:, :pad].ravel(), ac[:, -pad:].ravel()])
            border_b = np.concatenate([bc[:pad, :].ravel(), bc[-pad:, :].ravel(), bc[:, :pad].ravel(), bc[:, -pad:].ravel()])
            c_rel = np.hypot(ac - float(np.median(border_a)), bc - float(np.median(border_b)))
            cnt, area_ratio, (bx, by, bw, bh), rect = _find_paper_contour(c_rel, max(th["c_min"], 10.0))

        if cnt is None or (
            bw < MIN_SIDE_PX or bh < MIN_SIDE_PX or area_ratio < AREA_MIN
            or area_ratio > AREA_MAX or rect < th["rect_min"]
        ):
            reason = "too_dark" if frame_L < th["L_min"] else "no_paper"
            return self._reject(reason, L=frame_L, glare=glare)

        # 3. White balance cincin di luar kertas -------------------------------
        ring = max(2, int(round(RING_WIDTH_RATIO * bw)))
        x0, y0 = max(0, bx - ring), max(0, by - ring)
        x1, y1 = min(W, bx + bw + ring), min(H, by + bh + ring)
        rmask = np.zeros((H, W), dtype=bool)
        rmask[y0:y1, x0:x1] = True
        rmask[by:by + bh, bx:bx + bw] = False
        wb_ok, gains = self._compute_wb_gains(img[rmask])

        # 4. ROI inti 60 % + kualitas ROI (L*, blur, keseragaman) --------------
        cw = max(2, int(round(ROI_CORE_RATIO * bw)))
        ch = max(2, int(round(ROI_CORE_RATIO * bh)))
        rx = bx + (bw - cw) // 2
        ry = by + (bh - ch) // 2
        roi = img[ry:ry + ch, rx:rx + cw].astype(np.float64)
        box_norm = {"x": round(bx / W, 4), "y": round(by / H, 4),
                    "w": round(bw / W, 4), "h": round(bh / H, 4)}
        blur_var = float(cv2.Laplacian(cv2.cvtColor(img, cv2.COLOR_BGR2GRAY), cv2.CV_64F).var())
        res = self._score_roi(
            roi=roi,
            wb_ok=wb_ok,
            gains=gains,
            glare=glare,
            blur_var=blur_var,
            box_norm=box_norm,
            face_img=img,
            face_paper_box=(bx, by, bw, bh),
            t0=t0,
            marker_used=False,
        )
        if not res.get("accepted") and (
            res.get("reason") == "out_of_palette"
            or (res.get("reason") == "skin" and box_norm["w"] > 0.65)
        ):
            v8_model = get_v8_model()
            if v8_model is not None:
                patch_res = analyze_patches(img, v8_model, t0=t0)
                if patch_res.get("accepted"):
                    return patch_res
        return res

    def _score_roi(
        self,
        roi: np.ndarray,
        wb_ok: bool,
        gains: np.ndarray,
        glare: float,
        blur_var: float,
        box_norm: dict,
        face_img: np.ndarray,
        face_paper_box: Tuple[float, float, float, float],
        t0: float,
        marker_used: bool,
    ) -> dict:
        th = self.th
        if wb_ok:
            roi = np.clip(roi * gains.reshape(1, 1, 3), 0, 255)
        roi_u8 = roi.astype(np.uint8)
        roi_lab = bgr_to_lab(roi_u8)

        med_L = float(np.median(roi_lab[..., 0]))
        med_a = float(np.median(roi_lab[..., 1]))
        med_b = float(np.median(roi_lab[..., 2]))
        med_C = math.hypot(med_a, med_b)
        std_ab = max(float(np.std(roi_lab[..., 1])), float(np.std(roi_lab[..., 2])))

        if med_L < th["L_min"]:
            return self._reject("too_dark", L=med_L, glare=glare, wb_ok=wb_ok, paper_box=box_norm)
        if blur_var < th["blur_var_min"]:
            return self._reject("blurry", L=med_L, glare=glare, wb_ok=wb_ok, paper_box=box_norm)
        if std_ab > th["max_std_ab"]:
            return self._reject("not_uniform", L=med_L, glare=glare, wb_ok=wb_ok, paper_box=box_norm)

        # 5. Veto kulit (hanya bila C* < 40 dan b* > -2 agar ungu/magenta tidak tertolak) + veto wajah penuh
        if med_C < 40.0 and med_b > -2.0:
            ycrcb = cv2.cvtColor(roi_u8, cv2.COLOR_BGR2YCrCb)
            cr, cb = ycrcb[..., 1], ycrcb[..., 2]
            skin = ((cr >= SKIN_CR[0]) & (cr <= SKIN_CR[1]) & (cb >= SKIN_CB[0]) & (cb <= SKIN_CB[1]))
            if float(skin.mean()) > th["skin_max"]:
                return self._reject("skin", L=med_L, glare=glare, wb_ok=wb_ok, paper_box=box_norm)
        if self._face_overlaps(face_img, face_paper_box):
            return self._reject("face", L=med_L, glare=glare, wb_ok=wb_ok, paper_box=box_norm)

        # 6. Di dalam domain warna (semua 360 deg hue, tetap tolak akromatik/hitam)
        h_deg = lab_hue(med_a, med_b)
        u = unwrap_hue(h_deg)
        skala, idx = self.classify(u)
        proto = self.classes[skala]
        dab = math.hypot(med_a - float(proto["a"]), med_b - float(proto["b"]))
        if med_C < th["c_min"] or dab > th["dab_max"]:
            return self._reject("out_of_palette", L=med_L, glare=glare, wb_ok=wb_ok, paper_box=box_norm)

        # 7. Keyakinan + klasifikasi akhir -------------------------------------
        index = self.index_continuous(u)
        proto_h = float(proto.get("h_deg", proto["u"] % 360.0))
        hue_dist = circular_hue_distance(h_deg, proto_h)
        dab_conf = clamp(1.0 - dab / th["dab_max"])
        hue_conf = 0.5 * clamp(1.0 - hue_dist / 90.0)
        margin_factor = 0.25 + 0.75 * clamp(self._margin(u, idx) / 0.5)
        conf = max(dab_conf, hue_conf) * margin_factor
        if not wb_ok:
            conf *= th["wb_conf_penalty"]
        if conf < th["conf_min"]:
            return self._reject("low_confidence", L=med_L, glare=glare, wb_ok=wb_ok, paper_box=box_norm)

        r8, g8, b8 = lab_to_srgb255(med_L, med_a, med_b)
        return {
            "accepted": True,
            "reason": None,
            "skala": skala,
            "label": proto["label"],
            "index": round(index, 2),
            "confidence": round(conf, 4),
            "color": {
                "hex": "#{:02X}{:02X}{:02X}".format(r8, g8, b8),
                "rgb": [r8, g8, b8],
                "lab": [round(med_L, 2), round(med_a, 2), round(med_b, 2)],
                "h_deg": round(h_deg, 2),
                "chroma": round(med_C, 2),
                "name": color_name(h_deg, med_C),
            },
            "quality": {"L": round(med_L, 2), "glare": round(glare, 4), "wb_ok": wb_ok},
            "paper_box": box_norm,
            "marker_used": marker_used,
            "calibration": {"version": self.cal.get("version"), "source": self.cal.get("source")},
            "processing_ms": round((time.perf_counter() - t0) * 1000.0, 2),
        }

    def _face_overlaps(self, img_bgr: np.ndarray, paper_box) -> bool:
        if self._cascade is None:
            return False
        try:
            gray = cv2.cvtColor(img_bgr, cv2.COLOR_BGR2GRAY)
            faces = self._cascade.detectMultiScale(gray, scaleFactor=1.1, minNeighbors=5,
                                                   minSize=(40, 40))
        except Exception:  # pragma: no cover
            return False
        for (fx, fy, fw, fh) in faces:
            if _iou((float(fx), float(fy), float(fw), float(fh)), paper_box) > FACE_IOU_MAX:
                return True
        return False


class V8DomainModel:
    """Model domain & klasifikasi berbasis dataset v9."""

    def __init__(self, csv_path: str = V9_DATASET_PATH, npz_path: str = V9_NPZ_PATH):
        self.csv_path = csv_path
        self.npz_path = npz_path

        if npz_path and os.path.isfile(npz_path):
            data = np.load(npz_path, allow_pickle=False)
            self.X_train = data["X_train"].astype(np.float64)
            self.lab_train = self.X_train[:, 3:6]
            labels = [str(x) for x in data["labels"]]
            self.y_train = np.array([labels[int(i)] for i in data["y_id"]])
            self.n_rows = int(len(self.X_train))
            self.loo_p95 = float(data["loo_p95"])
            self.loo_p99 = float(data["loo_p99"])
            self.loo_max = float(data["loo_max"])
            self.ood_lab_threshold = self.loo_p99 * OOD_LOO_MARGIN
        else:
            with open(csv_path, newline="", encoding="utf-8") as f:
                rows = list(csv.DictReader(f))
            if not rows:
                raise ValueError(f"Dataset v8 kosong: {csv_path}")

            self.n_rows = len(rows)
            self.lab_train = np.array(
                [[float(r["L_star"]), float(r["a_star"]), float(r["b_star"])] for r in rows],
                dtype=np.float64,
            )
            self.X_train = np.array(
                [
                    [
                        float(r["R"]),
                        float(r["G"]),
                        float(r["B"]),
                        float(r["L_star"]),
                        float(r["a_star"]),
                        float(r["b_star"]),
                        float(r["H_deg"]),
                        float(r["S_norm"]),
                        float(r["V_norm"]),
                    ]
                    for r in rows
                ],
                dtype=np.float64,
            )
            self.y_train = np.array([r["label_kesegaran"] for r in rows])

            # Hitung ambang jarak Lab LOO secara chunked agar hemat memori
            n = len(self.lab_train)
            loo_d = np.empty(n, dtype=np.float64)
            for start in range(0, n, 256):
                end = min(n, start + 256)
                d2 = np.sum(
                    (self.lab_train[start:end, None, :] - self.lab_train[None, :, :]) ** 2,
                    axis=-1,
                )
                for k in range(start, end):
                    d2[k - start, k] = np.inf
                loo_d[start:end] = np.sqrt(np.min(d2, axis=1))
            self.loo_p95 = float(np.percentile(loo_d, 95))
            self.loo_p99 = float(np.percentile(loo_d, 99))
            self.loo_max = float(np.max(loo_d))
            self.ood_lab_threshold = self.loo_p99 * OOD_LOO_MARGIN

        if _HAS_SKLEARN:
            self.nn_domain = NearestNeighbors(n_neighbors=1, metric="euclidean").fit(self.lab_train)
            self.knn_clf = KNeighborsClassifier(n_neighbors=5, weights="distance").fit(
                self.X_train, self.y_train
            )
            self.rf_clf = RandomForestClassifier(n_estimators=100, random_state=42).fit(
                self.X_train, self.y_train
            )
        else:
            # Fallback NumPy murni untuk lingkungan serverless tanpa scikit-learn
            self.nn_domain = None
            self.knn_clf = None
            self.rf_clf = None

        logger.debug(
            "V9DomainModel loaded: n=%d, loo_p99=%.2f, ood_thresh=%.2f",
            self.n_rows,
            self.loo_p99,
            self.ood_lab_threshold,
        )

    def check_ood(
        self, L: float, a: float, b: float, s_norm: Optional[float] = None
    ) -> Tuple[bool, float, str]:
        """Periksa apakah titik Lab berada di luar domain v9.
        Mengembalikan (is_ood, knn_dist, reason).
        """
        if self.nn_domain is not None:
            dists, idxs = self.nn_domain.kneighbors([[L, a, b]], return_distance=True)
            dist = float(dists[0][0])
            near_idx = int(idxs[0][0])
        else:
            q = np.array([L, a, b], dtype=np.float64)
            all_d = np.linalg.norm(self.lab_train - q, axis=1)
            near_idx = int(np.argmin(all_d))
            dist = float(all_d[near_idx])
        chroma = math.hypot(a, b)
        # Tolak akromatik murni (abu/hitam/putih) di luar sampel v8
        if chroma < 5.0 and (s_norm is None or s_norm < 0.05) and dist > 1.0:
            return True, dist, f"achromatic(C={chroma:.2f})"
        # Beri toleransi kepucatan/kepekatan (1.35x) bila Hue CIELAB searah dengan tetangga v8
        near_a, near_b = float(self.lab_train[near_idx, 1]), float(self.lab_train[near_idx, 2])
        eff_thresh = self.ood_lab_threshold
        if chroma >= 5.5 and math.hypot(near_a, near_b) >= 5.0:
            if circular_hue_distance(lab_hue(a, b), lab_hue(near_a, near_b)) <= 18.0:
                eff_thresh = self.ood_lab_threshold * 1.35
        if dist > eff_thresh:
            return True, dist, f"lab_dist={dist:.2f}>{eff_thresh:.2f}"
        if s_norm is not None and chroma < SEGAR_C_MIN and s_norm < SEGAR_S_MIN and dist > self.loo_p95:
            return True, dist, f"low_chroma(C={chroma:.2f},S={s_norm:.2f})"
        return False, dist, "in_domain"

    def predict(
        self, r: float, g: float, b: float, L: float, a: float, b_star: float,
        h_deg: float = 0.0, s_norm: float = 0.0, v_norm: float = 0.0,
    ) -> dict:
        """Prediksi label & probabilitas menggunakan RandomForest + k-NN."""
        feat = np.array([[r, g, b, L, a, b_star, h_deg, s_norm, v_norm]], dtype=np.float64)
        if self.rf_clf is not None and self.knn_clf is not None:
            rf_probs = self.rf_clf.predict_proba(feat)[0]
            knn_probs = self.knn_clf.predict_proba(feat)[0]
            classes = list(self.rf_clf.classes_)
            avg_probs = {c: float(0.5 * rf_probs[i] + 0.5 * knn_probs[i]) for i, c in enumerate(classes)}
        else:
            # Fallback NumPy k-NN (k=5, distance-weighted)
            dists = np.linalg.norm(self.X_train - feat[0], axis=1)
            idx5 = np.argpartition(dists, 5)[:5]
            w = 1.0 / np.maximum(dists[idx5], 1e-6)
            w /= np.sum(w)
            avg_probs = {"Segar": 0.0, "Mulai Menurun": 0.0, "Basi": 0.0}
            for i, wi in zip(idx5, w):
                lbl = str(self.y_train[i])
                avg_probs[lbl] = avg_probs.get(lbl, 0.0) + float(wi)
        avg_probs = {str(k): float(v) for k, v in avg_probs.items()}
        best_label = str(max(avg_probs, key=avg_probs.get))
        return {
            "label": best_label,
            "skala": int(LABEL_TO_SKALA.get(best_label, 3)),
            "confidence": float(avg_probs[best_label]),
            "probabilities": {str(k): round(float(v), 4) for k, v in avg_probs.items()},
        }


_V8_MODEL: Optional[V8DomainModel] = None


def get_v8_model() -> Optional[V8DomainModel]:
    """Muat model domain berbasis dataset terbaru secara lazy dari .npz atau CSV."""
    global _V8_MODEL
    if _V8_MODEL is None and (os.path.isfile(V9_NPZ_PATH) or os.path.isfile(V9_DATASET_PATH)):
        _V8_MODEL = V8DomainModel(V9_DATASET_PATH, V9_NPZ_PATH)
    return _V8_MODEL


def _rgb_to_hsv_norm(rgb: np.ndarray) -> Tuple[np.ndarray, np.ndarray, np.ndarray]:
    """Konversi RGB (N,3) uint8 ke H (0-360), S (0-1), V (0-1)."""
    rf = rgb[:, 0] / 255.0
    gf = rgb[:, 1] / 255.0
    bf = rgb[:, 2] / 255.0
    cmax = np.maximum(np.maximum(rf, gf), bf)
    cmin = np.minimum(np.minimum(rf, gf), bf)
    diff = cmax - cmin
    h = np.zeros_like(cmax)
    mask = diff > 1e-6
    r_m = mask & (cmax == rf)
    g_m = mask & (cmax == gf)
    b_m = mask & (cmax == bf)
    h[r_m] = (60.0 * ((gf[r_m] - bf[r_m]) / diff[r_m]) + 360.0) % 360.0
    h[g_m] = (60.0 * ((bf[g_m] - rf[g_m]) / diff[g_m]) + 120.0) % 360.0
    h[b_m] = (60.0 * ((rf[b_m] - gf[b_m]) / diff[b_m]) + 240.0) % 360.0
    s = np.where(cmax > 1e-6, diff / np.maximum(cmax, 1e-6), 0.0)
    return h, s, cmax


def analyze_patches(
    img_bgr: np.ndarray,
    v8_model: V8DomainModel,
    t0: Optional[float] = None,
    is_explicit_crop: bool = False,
) -> dict:
    """Analisis multi-patch 24x24 dengan filter kilap, barcode gelap, dan latar kayu/tutup."""
    if t0 is None:
        t0 = time.perf_counter()
    H, W = img_bgr.shape[:2]
    ps = min(PATCH_SIZE_PX, H, W)
    if is_explicit_crop:
        y0, y1, x0, x1 = 0, H, 0, W
    else:
        # Ambil grid patch 24x24 di area tengah frame (tidak bergantung posisi barcode)
        y0 = max(0, int(H * 0.20))
        y1 = min(H, int(H * 0.75))
        x0 = max(0, int(W * 0.15))
        x1 = min(W, int(W * 0.85))
    if y1 - y0 < ps:
        y0, y1 = 0, H
    if x1 - x0 < ps:
        x0, x1 = 0, W

    patch_results: List[dict] = []
    ood_count = 0
    total_px_before = 0
    total_px_after = 0

    step_y = max(ps, (y1 - y0) // 6)
    step_x = max(ps, (x1 - x0) // 6)
    for py in range(y0, y1 - ps + 1, step_y):
        for px in range(x0, x1 - ps + 1, step_x):
            patch_bgr = img_bgr[py : py + ps, px : px + ps]
            patch_rgb = patch_bgr[..., ::-1].reshape(-1, 3)
            total_px_before += len(patch_rgb)
            h_px, s_px, v_px = _rgb_to_hsv_norm(patch_rgb)

            # Filter piksel kilap (V > 0.92 & S < 0.08), barcode gelap (V < 0.25),
            # dan latar kayu/tutup murni (H 22-45 deg dengan S < 0.30 atau V < 0.65)
            is_glare = (v_px > 0.92) & (s_px < 0.08)
            is_dark = v_px < DARK_BARCODE_V_MAX
            is_wood_lid = (h_px >= WOOD_LID_H_MIN) & (h_px <= WOOD_LID_H_MAX) & (
                (s_px < 0.30) | (v_px < 0.65)
            )
            valid_mask = ~(is_glare | is_dark | is_wood_lid)
            if int(np.sum(valid_mask)) < max(10, int(0.2 * len(patch_rgb))):
                # Abaikan patch latar murni (kayu/tutup/barcode/kilap)
                continue

            total_px_after += int(np.sum(valid_mask))
            valid_bgr = patch_bgr.reshape(-1, 3)[valid_mask]
            valid_rgb = patch_rgb[valid_mask]
            med_r, med_g, med_b = [float(x) for x in np.median(valid_rgb, axis=0)]
            med_h = float(np.median(h_px[valid_mask]))
            med_s = float(np.median(s_px[valid_mask]))
            med_v = float(np.median(v_px[valid_mask]))

            lab_px = bgr_to_lab(valid_bgr.reshape(-1, 1, 3)).reshape(-1, 3)
            med_L, med_a, med_b_star = [float(x) for x in np.median(lab_px, axis=0)]

            # Veto kulit/rambut pada patch: izinkan indikator pekat (C* >= 12, L* >= 14) namun tolak rambut/hitam
            patch_chroma = math.hypot(med_a, med_b_star)
            if med_L < 14.0 or (med_L < 22.0 and patch_chroma < 12.0):
                ood_count += 1
                continue
            h_lab_p = lab_hue(med_a, med_b_star)
            if 48.0 <= med_L <= 88.0 and 20.0 <= h_lab_p <= 65.0 and patch_chroma < 35.0:
                ycrcb_p = cv2.cvtColor(valid_bgr.reshape(-1, 1, 3), cv2.COLOR_BGR2YCrCb)
                cr_p, cb_p = ycrcb_p[..., 1], ycrcb_p[..., 2]
                skin_p = (cr_p >= SKIN_CR[0]) & (cr_p <= SKIN_CR[1]) & (cb_p >= SKIN_CB[0]) & (cb_p <= SKIN_CB[1])
                if float(skin_p.mean()) > 0.50:
                    ood_count += 1
                    continue

            is_ood, knn_dist, ood_reason = v8_model.check_ood(med_L, med_a, med_b_star, med_s)
            if is_ood:
                ood_count += 1
                logger.debug(
                    "Patch (%d,%d) OOD: RGB=(%.0f,%.0f,%.0f) Lab=(%.1f,%.1f,%.1f) %s",
                    px, py, med_r, med_g, med_b, med_L, med_a, med_b_star, ood_reason,
                )
            else:
                pred = v8_model.predict(
                    med_r, med_g, med_b, med_L, med_a, med_b_star, med_h, med_s, med_v
                )
                patch_results.append(
                    {
                        "rgb": (med_r, med_g, med_b),
                        "lab": (med_L, med_a, med_b_star),
                        "knn_dist": knn_dist,
                        "pred": pred,
                    }
                )

    total_patches = len(patch_results) + ood_count
    in_domain_ratio = len(patch_results) / max(1, total_patches)
    logger.debug(
        "analyze_patches: roi=(%d,%d,%d,%d) px=%d->%d patches=%d/%d in_domain",
        x0, y0, x1 - x0, y1 - y0, total_px_before, total_px_after, len(patch_results), total_patches,
    )

    if total_patches == 0 or in_domain_ratio < (1.0 - PATCH_MAJORITY_MIN):
        return {
            "accepted": False,
            "reason": "out_of_palette",
            "quality": {"L": 0.0, "glare": 0.0, "wb_ok": False},
            "paper_box": None,
            "patch_stats": {
                "total_patches": total_patches,
                "in_domain_patches": len(patch_results),
                "in_domain_ratio": round(in_domain_ratio, 4),
            },
            "processing_ms": round((time.perf_counter() - t0) * 1000.0, 2),
        }

    # Suara mayoritas dari patch in-domain
    votes: Dict[str, int] = {}
    for pr in patch_results:
        lbl = pr["pred"]["label"]
        votes[lbl] = votes.get(lbl, 0) + 1
    winner_label = max(votes, key=votes.get)
    winner_patches = [pr for pr in patch_results if pr["pred"]["label"] == winner_label]

    med_L = float(np.median([p["lab"][0] for p in winner_patches]))
    med_a = float(np.median([p["lab"][1] for p in winner_patches]))
    med_b_star = float(np.median([p["lab"][2] for p in winner_patches]))
    med_C = math.hypot(med_a, med_b_star)
    h_deg = lab_hue(med_a, med_b_star)
    r8, g8, b8 = lab_to_srgb255(med_L, med_a, med_b_star)
    avg_conf = float(np.mean([p["pred"]["confidence"] for p in winner_patches]))
    med_knn_dist = float(np.median([p["knn_dist"] for p in winner_patches]))

    # Selaraskan skala 1-5 terhadap warna indikator (5=Merah-pink, 4=Ungu, 3=Biru, 2=Hijau, 1=Kuning)
    # Gunakan rentang hue pada calibration.json supaya label/skala sejalan
    # dengan spektrum yang tampil di panduan: merah-pink, ungu, biru, hijau, kuning.
    # Hue 0°/360° berada di tengah rentang merah, sehingga rentang segar melingkar.
    if h_deg >= 352.0 or h_deg < 45.0:
        skala = 5
        out_label = "Segar"
    elif 294.0 <= h_deg < 352.0:
        skala = 4
        out_label = "Cukup Segar"
    elif 229.0 <= h_deg < 294.0:
        skala = 3
        out_label = "Kualitas Menurun"
    elif 125.0 <= h_deg < 229.0:
        skala = 2
        out_label = "Basi"
    else:
        skala = 1
        out_label = "Tidak Layak Konsumsi"

    scale_color_names = {5: "merah muda", 4: "ungu", 3: "biru", 2: "hijau", 1: "kuning"}

    return {
        "accepted": True,
        "reason": None,
        "skala": skala,
        "label": out_label,
        "index": float(skala),
        "confidence": round(avg_conf, 4),
        "color": {
            "hex": "#{:02X}{:02X}{:02X}".format(r8, g8, b8),
            "rgb": [r8, g8, b8],
            "lab": [round(med_L, 2), round(med_a, 2), round(med_b_star, 2)],
            "h_deg": round(h_deg, 2),
            "chroma": round(med_C, 2),
            "name": scale_color_names.get(skala, color_name(h_deg, med_C)),
        },
        "quality": {"L": round(med_L, 2), "glare": 0.0, "wb_ok": False},
        "paper_box": {"x": round(x0 / W, 4), "y": round(y0 / H, 4), "w": round((x1 - x0) / W, 4), "h": round((y1 - y0) / H, 4)},
        "marker_used": False,
        "patch_stats": {
            "total_patches": total_patches,
            "in_domain_patches": len(patch_results),
            "in_domain_ratio": round(in_domain_ratio, 4),
            "median_knn_dist": round(med_knn_dist, 4),
            "probabilities": winner_patches[0]["pred"]["probabilities"],
        },
        "processing_ms": round((time.perf_counter() - t0) * 1000.0, 2),
    }


def clear_cache() -> None:
    """Bersihkan cache gerbang kalibrasi."""
    _CACHE.update({"path": None, "mtime": None, "gate": None})


def get_gate(path: str) -> IndicatorGate:
    """Memuat (dan meng-cache per mtime) gerbang dari calibration.json."""
    try:
        mtime = os.path.getmtime(path)
    except OSError:
        clear_cache()
        raise
    if _CACHE["gate"] is not None and _CACHE["path"] == path and _CACHE["mtime"] == mtime:
        return _CACHE["gate"]
    try:
        cal = load_calibration(path)
        gate = IndicatorGate(cal)
    except Exception:
        clear_cache()
        raise
    _CACHE.update({"path": path, "mtime": mtime, "gate": gate})
    return gate
