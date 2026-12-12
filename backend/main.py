"""
main.py
Backend REST API untuk Sistem Deteksi Spektrum Kesegaran Makanan
(indikator antosianin + pengolahan citra + model ML).

Menjalankan server (dari folder backend):
    uvicorn main:app --reload --host 0.0.0.0 --port 8000
Dokumentasi interaktif: http://localhost:8000/docs

Alur satu aksi: klien mengirim satu foto (+ opsional kotak panduan kamera
sebagai `hint`). Backend menemukan kertas indikator sendiri, mengukur warna
nyata dari ROI, dan mengembalikan skala kesegaran 1-5.
"""

from __future__ import annotations

import logging
import os
import time
from contextlib import asynccontextmanager
from typing import Optional

import joblib
import numpy as np
from fastapi import FastAPI, File, Form, HTTPException, Request, UploadFile
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from starlette.concurrency import run_in_threadpool

from ml import (
    DEFAULT_FEATURE_SET,
    ROI_INNER_RATIO,
    color_report,
    crop_box,
    delta_e76,
    feature_vector,
    inner_roi,
    locate_indicator,
    measure_roi_color,
    quality_metrics,
    rgb_to_lab,
)
from ml.meta import (
    DEFAULT_CONFIDENCE_THRESHOLD,
    DEFAULT_META_PATH,
    DEFAULT_MODEL_PATH,
    SCALE_INFO,
    build_scale_table,
    estimate_shelf_life,
    load_meta,
)

logger = logging.getLogger("freshness-api")
logging.basicConfig(level=logging.INFO)

# ----------------------------------------------------------------------------
# Konfigurasi (bisa diubah lewat environment variable)
# ----------------------------------------------------------------------------
MODEL_PATH = os.getenv("MODEL_PATH", str(DEFAULT_MODEL_PATH))
META_PATH = os.getenv("META_PATH", str(DEFAULT_META_PATH))
MAX_FILE_SIZE = 10 * 1024 * 1024          # batas upload 10 MB
ALLOWED_TYPES = {"image/jpeg", "image/png"}

# Asal frontend yang diizinkan. Pisahkan dengan koma untuk banyak origin.
# Contoh produksi: CORS_ORIGINS="https://app-saya.com"
CORS_ORIGINS = os.getenv(
    "CORS_ORIGINS",
    "http://localhost:5173,http://localhost:3000,http://127.0.0.1:5173",
).split(",")

# ----------------------------------------------------------------------------
# Startup: model + meta dimuat sekali saja, bukan setiap request
# ----------------------------------------------------------------------------
state = {"model": None, "model_version": None, "meta": None}


def _file_version(path):
    """Versi model dari env MODEL_VERSION, atau waktu ubah file sebagai fallback."""
    env = os.getenv("MODEL_VERSION")
    if env:
        return env
    try:
        return time.strftime("%Y%m%d-%H%M%S", time.localtime(os.path.getmtime(path)))
    except OSError:
        return "unknown"


@asynccontextmanager
async def lifespan(_app: FastAPI):
    del _app
    state["meta"] = load_meta(META_PATH)
    try:
        state["model"] = joblib.load(MODEL_PATH)
        state["model_version"] = _file_version(MODEL_PATH)
        logger.info("Model dimuat dari %s (versi %s)", MODEL_PATH, state["model_version"])
    except Exception:
        # Server tetap hidup; /api/scan akan membalas 500 sampai model tersedia
        logger.exception("Gagal memuat model dari %s", MODEL_PATH)
    if state["meta"]:
        logger.info("Meta model dimuat dari %s", META_PATH)
    yield
    state["model"] = None


app = FastAPI(
    title="API Deteksi Kesegaran Makanan",
    description="Prediksi skala kesegaran (1-5) dari foto indikator antosianin.",
    version="2.1.0",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=[o.strip() for o in CORS_ORIGINS],
    allow_credentials=False,
    allow_methods=["GET", "POST", "OPTIONS"],
    allow_headers=["*"],
)


# ----------------------------------------------------------------------------
# Format error seragam: {"success": false, "error": {...}}
# ----------------------------------------------------------------------------
@app.exception_handler(HTTPException)
async def http_exception_handler(_request: Request, exc: HTTPException):
    del _request
    return JSONResponse(
        status_code=exc.status_code,
        content={"success": False, "error": {"code": exc.status_code, "message": exc.detail}},
    )


@app.exception_handler(RequestValidationError)
async def validation_exception_handler(_request: Request, _exc: RequestValidationError):
    del _request, _exc
    return JSONResponse(
        status_code=400,
        content={"success": False,
        	 "error": {"code": 400,
        	           "message": "Request tidak valid. Kirim file pada field 'file'."}},
    )


# ----------------------------------------------------------------------------
# Fungsi inti
# ----------------------------------------------------------------------------
def decode_image(raw: bytes) -> np.ndarray:
    """Decode bytes gambar langsung di memory (tanpa menyimpan ke disk)."""
    import cv2  # impor lokal: hanya dibutuhkan saat memproses gambar

    buffer = np.frombuffer(raw, dtype=np.uint8)
    img = cv2.imdecode(buffer, cv2.IMREAD_COLOR)
    if img is None:
        raise ValueError("File bukan gambar yang valid atau rusak.")
    return img


def _feature_set() -> str:
    meta = state.get("meta") or {}
    return meta.get("feature_set") or DEFAULT_FEATURE_SET


def reference_color_for(skala):
    """
    Warna referensi kelas hasil prediksi: median warna kelas itu dari dataset
    (tersimpan di model_meta.json). Bila belum tersedia, memakai warna hasil
    pengukuran sebagai keterangan bahwa referensi dataset tidak ada.
    """
    meta = state.get("meta") or {}
    ref = (meta.get("reference_colors") or {}).get(str(skala))
    if ref:
        return {**ref, "source": ref.get("sumber", "dataset")}
    return None


def _hint_from_form(crop_x, crop_y, crop_w, crop_h, hint_x, hint_y, hint_w, hint_h):
    """Gabungkan field kotak panduan baru (`hint_*`) dan lama (`crop_*`)."""
    hint = [hint_x, hint_y, hint_w, hint_h]
    if any(v is not None for v in hint):
        # Field baru dipakai begitu ada isinya; kalau tidak lengkap -> error.
        values = hint
    else:
        values = [crop_x, crop_y, crop_w, crop_h]
        if all(v is None for v in values):
            return None
    if any(v is None for v in values):
        raise HTTPException(status_code=400, detail="Kotak panduan tidak lengkap.")
    x, y, w, h = (float(v) for v in values)
    if not (0 <= x <= 1 and 0 <= y <= 1 and 0 < w <= 1 and 0 < h <= 1
            and x + w <= 1.001 and y + h <= 1.001):
        raise HTTPException(status_code=400, detail="Kotak panduan tidak valid.")
    return (x, y, w, h)


def run_prediction(img_bgr: np.ndarray, hint=None, detect_paper: bool = True) -> dict:
    """
    Deteksi kertas -> ROI dalam -> warna median -> fitur -> prediksi model,
    sekaligus mengukur warna terdeteksi, warna referensi dataset, kualitas citra,
    dan estimasi sisa masa simpan. Dijalankan di threadpool.
    """
    # --- 1. Cari posisi kertas indikator --------------------------------------
    if detect_paper:
        loc = locate_indicator(img_bgr, hint)
    else:
        # Deteksi otomatis dimatikan: pakai kotak panduan / area tengah gambar.
        box = (hint if hint is not None
               else (0.25, 0.25, 0.5, 0.5))
        loc = {"found": True, "roi_box": list(box),
               "roi_method": "hint" if hint else "fallback", "score": 0.0,
               "warnings": []}
    box = loc["roi_box"]

    # --- 2. ROI dalam + warna nyata -------------------------------------------
    box_img = crop_box(img_bgr, box)
    roi = inner_roi(box_img, ROI_INNER_RATIO)
    rgb = measure_roi_color(roi)
    detected = color_report(rgb)
    quality = quality_metrics(roi)

    # --- 3. Prediksi skala -----------------------------------------------------
    model = state["model"]
    X = feature_vector(rgb, _feature_set()).reshape(1, -1)
    skala = int(model.predict(X)[0])
    info = SCALE_INFO[skala]

    # --- 4. Warna referensi + selisih warna -----------------------------------
    reference = reference_color_for(skala)
    if reference is None:
        reference = {**detected, "n": 0, "sumber": "tidak_tersedia",
                     "source": "tidak_tersedia"}
    delta_e = round(delta_e76(rgb_to_lab(*rgb), rgb_to_lab(*reference["rgb"])), 2)

    # --- 5. Keyakinan + estimasi simpan ---------------------------------------
    confidence = None
    probabilities = None
    uncertain = False
    if hasattr(model, "predict_proba"):
        proba = model.predict_proba(X)[0]
        confidence = round(float(proba.max()), 4)
        probabilities = {
            str(int(c)): round(float(p), 4) for c, p in zip(model.classes_, proba)
        }
        # Gating: keyakinan rendah -> jangan paksakan label, minta ulangi foto.
        uncertain = confidence < DEFAULT_CONFIDENCE_THRESHOLD
        if uncertain:
            quality.setdefault("warnings", []).append(
                "Keyakinan model rendah; hasil belum pasti. Ulangi foto."
            )

    quality["ok"] = not quality.get("warnings")

    result = {
        "skala": skala,
        "label": info["label"],
        "color_code": reference["hex"],          # warna referensi dari dataset
        "description": info["description"],
        "action_recommendation": info["action_recommendation"],
        "hue_val": round(float(detected["hsv"]["h_deg"]), 2),
        "detected_color": detected,
        "reference_color": reference,
        "delta_e": delta_e,
        "shelf_life": estimate_shelf_life(skala, state.get("meta")),
        "roi_box": [round(float(v), 4) for v in box],
        "roi_method": loc["roi_method"],
        "quality": quality,
        "paper_found": bool(loc["found"]),
        "paper_box": [round(float(v), 4) for v in box] if loc["found"] else None,
        "uncertain": uncertain,
        "confidence_threshold": DEFAULT_CONFIDENCE_THRESHOLD,
        "model_version": state.get("model_version"),
    }
    if uncertain:
        result["message"] = "Tidak yakin, ulangi foto"
    if confidence is not None:
        result["confidence"] = confidence
        result["probabilities"] = probabilities
    warnings = list(loc.get("warnings") or [])
    if warnings:
        result["warnings"] = warnings
    return result


# ----------------------------------------------------------------------------
# Endpoint
# ----------------------------------------------------------------------------
@app.get("/health")
async def health():
    """Cek server hidup dan model sudah termuat."""
    meta = state.get("meta") or {}
    return {
        "status": "ok",
        "model_loaded": state["model"] is not None,
        "model_version": state.get("model_version"),
        "meta_version": meta.get("version"),
    }


@app.get("/api/meta")
async def api_meta():
    """Label, deskripsi, warna referensi tiap skala, dan info model."""
    meta = state.get("meta") or {}
    reference = meta.get("reference_colors") or {}
    return {
        "success": True,
        "data": {
            "scales": build_scale_table(reference),
            "model": {
                "version": meta.get("version"),
                "model_name": meta.get("model_name"),
                "feature_set": meta.get("feature_set"),
                "feature_names": meta.get("feature_names"),
                "n_samples": meta.get("n_samples"),
                "n_samples_per_scale": meta.get("n_samples_per_scale"),
                "metrics": meta.get("metrics"),
                "dataset_file": meta.get("dataset_file"),
                "caveats": meta.get("caveats", []),
            },
        },
    }


@app.post("/api/scan")
async def scan(
    file: UploadFile = File(...),
    # Kotak panduan kamera (pecahan 0-1). Field baru `hint_*`; `crop_*` lama tetap didukung.
    hint_x: Optional[float] = Form(None),
    hint_y: Optional[float] = Form(None),
    hint_w: Optional[float] = Form(None),
    hint_h: Optional[float] = Form(None),
    crop_x: Optional[float] = Form(None),
    crop_y: Optional[float] = Form(None),
    crop_w: Optional[float] = Form(None),
    crop_h: Optional[float] = Form(None),
    # Deteksi otomatis posisi kertas (bisa dimatikan di Pengaturan).
    detect_paper: bool = Form(True),
):
    """Terima foto (JPEG/PNG) + kotak panduan opsional, kembalikan skala kesegaran."""
    if file.content_type not in ALLOWED_TYPES:
        raise HTTPException(status_code=400, detail="Format file harus JPEG atau PNG.")

    raw = await file.read()
    if not raw:
        raise HTTPException(status_code=400, detail="File kosong.")
    if len(raw) > MAX_FILE_SIZE:
        raise HTTPException(status_code=400, detail="Ukuran file melebihi 10 MB.")

    try:
        img = decode_image(raw)
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))

    hint = _hint_from_form(crop_x, crop_y, crop_w, crop_h,
                           hint_x, hint_y, hint_w, hint_h)

    if state["model"] is None:
        raise HTTPException(status_code=500, detail="Model belum termuat di server.")

    started = time.perf_counter()
    try:
        data = await run_in_threadpool(run_prediction, img, hint, detect_paper)
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))
    except Exception:
        logger.exception("Prediksi gagal")
        raise HTTPException(status_code=500, detail="Terjadi kesalahan saat memproses gambar.")
    data["processing_ms"] = round((time.perf_counter() - started) * 1000, 1)

    return {"success": True, "data": data}


@app.get("/")
def read_root():
    return {"status": "online", "message": "Backend FreshScan berjalan"}