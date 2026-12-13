"""
main.py
Backend REST API untuk janganBasi! (deteksi kertas indikator antosianin berbasis CIELAB).

Menjalankan server:
    uvicorn main:app --reload --host 0.0.0.0 --port 8000
Dokumentasi interaktif otomatis: http://localhost:8000/docs
"""

from contextlib import asynccontextmanager
from datetime import date
import json
import logging
import os
from typing import Optional

import cv2
import numpy as np
from fastapi import FastAPI, File, Form, HTTPException, Request, UploadFile
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from starlette.concurrency import run_in_threadpool

from indicator_gate import IndicatorGate, clear_cache, get_gate

logger = logging.getLogger("freshness-api")
logging.basicConfig(level=logging.INFO)

# ----------------------------------------------------------------------------
# Konfigurasi
# ----------------------------------------------------------------------------
BASE_DIR = os.path.dirname(os.path.abspath(__file__))
CALIBRATION_PATH = os.getenv(
    "CALIBRATION_PATH", os.path.join(BASE_DIR, "calibration.json")
)
BATCHES_PATH = os.getenv(
    "BATCHES_PATH", os.path.join(BASE_DIR, "batches.json")
)
MAX_FILE_SIZE = 10 * 1024 * 1024  # batas upload 10 MB
ALLOWED_TYPES = {"image/jpeg", "image/jpg", "image/png"}

CORS_ORIGINS = os.getenv(
    "CORS_ORIGINS",
    "http://localhost:5173,http://localhost:3000,http://127.0.0.1:5173",
).split(",")


def _resolve_gate() -> Optional[IndicatorGate]:
    """Memuat gerbang kalibrasi secara aman; mengembalikan None bila hilang/rusak."""
    try:
        return get_gate(CALIBRATION_PATH)
    except Exception as exc:
        logger.warning("Kalibrasi gagal dimuat (%s): %s", CALIBRATION_PATH, exc)
        return None


@asynccontextmanager
async def lifespan(app: FastAPI):
    gate = _resolve_gate()
    if gate is not None:
        logger.info(
            "Kalibrasi termuat: version=%s source=%s",
            gate.cal.get("version"),
            gate.cal.get("source"),
        )
    yield
    clear_cache()


app = FastAPI(
    title="API janganBasi!",
    description="Deteksi kertas indikator antosianin berbasis CIELAB dan tabel kalibrasi CSV.",
    version="3.0.0",
    lifespan=lifespan,
)

# ----------------------------------------------------------------------------
# CORS
# ----------------------------------------------------------------------------
app.add_middleware(
    CORSMiddleware,
    allow_origins=[o.strip() for o in CORS_ORIGINS if o.strip()],
    allow_origin_regex=r"https://.*\.vercel\.app",
    allow_credentials=False,
    allow_methods=["GET", "POST", "OPTIONS"],
    allow_headers=["*"],
)


# ----------------------------------------------------------------------------
# Format error seragam: {"success": false, "error": {...}}
# ----------------------------------------------------------------------------
@app.exception_handler(HTTPException)
async def http_exception_handler(request: Request, exc: HTTPException):
    return JSONResponse(
        status_code=exc.status_code,
        content={"success": False, "error": {"code": exc.status_code, "message": exc.detail}},
    )


@app.exception_handler(RequestValidationError)
async def validation_exception_handler(request: Request, exc: RequestValidationError):
    return JSONResponse(
        status_code=400,
        content={
            "success": False,
            "error": {"code": 400, "message": "Request tidak valid. Periksa parameter atau file yang dikirim."},
        },
    )


# ----------------------------------------------------------------------------
# Utilitas
# ----------------------------------------------------------------------------
def decode_image(raw: bytes) -> np.ndarray:
    """Decode bytes gambar langsung di memory."""
    buffer = np.frombuffer(raw, dtype=np.uint8)
    img = cv2.imdecode(buffer, cv2.IMREAD_COLOR)
    if img is None:
        raise ValueError("File bukan gambar yang valid atau rusak.")
    return img


def _validate_crop_values(x: float, y: float, w: float, h: float) -> tuple:
    if not (
        0 <= x <= 1
        and 0 <= y <= 1
        and 0 < w <= 1
        and 0 < h <= 1
        and x + w <= 1.001
        and y + h <= 1.001
    ):
        raise HTTPException(status_code=400, detail="Area kertas indikator tidak valid.")
    return (x, y, w, h)


# ----------------------------------------------------------------------------
# Endpoint Kesehatan, Kalibrasi & Pemindaian
# ----------------------------------------------------------------------------
@app.get("/health")
async def health():
    """Cek server hidup serta status kalibrasi aktif."""
    require_marker = os.getenv("REQUIRE_MARKER", "false").strip().lower() in ("1", "true", "yes")
    gate = _resolve_gate()
    if gate is None:
        return {
            "status": "ok",
            "calibration_loaded": False,
            "calibration_source": None,
            "calibration_version": None,
            "require_marker": require_marker,
        }
    return {
        "status": "ok",
        "calibration_loaded": True,
        "calibration_source": gate.cal.get("source"),
        "calibration_version": gate.cal.get("version"),
        "require_marker": require_marker,
    }


@app.get("/api/calibration")
async def get_calibration():
    """Mengembalikan calibration.json aktif sebagai satu sumber kebenaran frontend/backend."""
    gate = _resolve_gate()
    if gate is None:
        raise HTTPException(
            status_code=500,
            detail="Data kalibrasi belum termuat atau rusak di server.",
        )
    return {"success": True, "data": gate.cal}


@app.post("/api/scan")
async def scan(
    file: UploadFile = File(...),
    crop_x: Optional[float] = Form(None),
    crop_y: Optional[float] = Form(None),
    crop_w: Optional[float] = Form(None),
    crop_h: Optional[float] = Form(None),
):
    """Menerima foto (JPEG/PNG), menjalankan gerbang CIELAB, dan mengembalikan hasil analisis."""
    if file.content_type not in ALLOWED_TYPES:
        raise HTTPException(status_code=400, detail="Format file harus JPEG atau PNG.")

    raw = await file.read()
    if not raw:
        raise HTTPException(status_code=400, detail="File kosong.")
    if len(raw) > MAX_FILE_SIZE:
        raise HTTPException(status_code=400, detail="Ukuran file melebihi 10 MB.")

    try:
        img = decode_image(raw)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))

    values = [crop_x, crop_y, crop_w, crop_h]
    crop_tuple = None
    if any(v is not None for v in values):
        if any(v is None for v in values):
            raise HTTPException(status_code=400, detail="Data area kertas indikator tidak lengkap.")
        crop_tuple = _validate_crop_values(*values)

    gate = _resolve_gate()
    if gate is None:
        raise HTTPException(
            status_code=500,
            detail="Data kalibrasi belum termuat atau rusak di server.",
        )

    try:
        data = await run_in_threadpool(lambda: gate.analyze(img, crop=crop_tuple))
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))
    except Exception:
        logger.exception("Analisis indikator gagal")
        raise HTTPException(status_code=500, detail="Terjadi kesalahan saat memproses gambar.")

    return {"success": True, "data": data}


def _load_batches() -> dict:
    if not os.path.exists(BATCHES_PATH):
        return {}
    with open(BATCHES_PATH, "r", encoding="utf-8") as fh:
        return json.load(fh)


@app.get("/api/barcode/{code}")
async def lookup_barcode(code: str):
    """Mencari kode batch Code 128 di batches.json dan menghitung sisa waktu kedaluwarsa."""
    normalized = code.strip().upper()
    batches = _load_batches()
    item = batches.get(normalized)
    if not item:
        return {"success": True, "data": {"found": False, "code": normalized}}

    exp_str = item["expires_at"]
    exp_date = date.fromisoformat(exp_str)
    days_left = (exp_date - date.today()).days

    if days_left < 0:
        skala = 1
        label = "Kedaluwarsa"
        sisa_waktu = f"Lewat {abs(days_left)} hari"
    elif days_left == 0:
        skala = 2
        label = "Hari terakhir"
        sisa_waktu = "Hari ini (< 24 jam)"
    elif days_left == 1:
        skala = 3
        label = "Segera olah"
        sisa_waktu = "1 hari"
    elif days_left == 2:
        skala = 4
        label = "Cukup Segar"
        sisa_waktu = "2 hari"
    else:
        skala = 5
        label = "Segar"
        sisa_waktu = f"{days_left} hari"

    return {
        "success": True,
        "data": {
            "found": True,
            "code": normalized,
            "name": item["name"],
            "expires_at": exp_str,
            "days_left": days_left,
            "skala": skala,
            "label": label,
            "sisa_waktu": sisa_waktu,
        },
    }
