"""
main.py
Backend REST API untuk Sistem Deteksi Kesegaran Makanan
(indikator antosianin + pengolahan citra HSV + model ML + pengelolaan dataset & pelatihan).

Menjalankan server:
    uvicorn main:app --reload --host 0.0.0.0 --port 8000
Dokumentasi interaktif otomatis: http://localhost:8000/docs
"""

from contextlib import asynccontextmanager
import logging
import os
import threading
import time
from typing import Dict, List, Optional
import uuid

import cv2
import numpy as np
from fastapi import FastAPI, File, Form, HTTPException, Query, Request, UploadFile
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, JSONResponse
from pydantic import BaseModel, Field
from starlette.concurrency import run_in_threadpool

from dataset_manager import DatasetManager
from model_manager import ModelManager, ModelSnapshot, SCALE_INFO, default_class_profiles
from preprocessing import extract_pipeline_artifacts
from train_model import load_dataset_items, run_training_job, validate_dataset_for_training

logger = logging.getLogger("freshness-api")
logging.basicConfig(level=logging.INFO)

# ----------------------------------------------------------------------------
# Konfigurasi
# ----------------------------------------------------------------------------
BASE_DIR = os.path.dirname(os.path.abspath(__file__))
DATA_DIR = os.getenv("FRESHSCAN_DATA_DIR", BASE_DIR)
MODEL_PATH = os.getenv("MODEL_PATH", os.path.join(BASE_DIR, "model_kesegaran.pkl"))
MAX_FILE_SIZE = 10 * 1024 * 1024  # batas upload 10 MB
ALLOWED_TYPES = {"image/jpeg", "image/png"}

CORS_ORIGINS = os.getenv(
    "CORS_ORIGINS",
    "http://localhost:5173,http://localhost:3000,http://127.0.0.1:5173",
).split(",")

model_manager = ModelManager(DATA_DIR, MODEL_PATH)
dataset_manager = DatasetManager(DATA_DIR)

# Status job training di background
_jobs_lock = threading.Lock()
_training_jobs: Dict[str, dict] = {}

# Kompatibilitas referensi state lama untuk skrip/test yang mengaksesnya langsung
state = {"model": None}


class TrainRequest(BaseModel):
    roi_ratio: float = Field(default=0.5, gt=0.1, le=1.0)
    test_size: float = Field(default=0.2, ge=0.1, le=0.45)
    augment: bool = True
    auto_activate: bool = True


class CropUpdateRequest(BaseModel):
    crop_x: float = Field(..., ge=0.0, le=1.0)
    crop_y: float = Field(..., ge=0.0, le=1.0)
    crop_w: float = Field(..., gt=0.0, le=1.0)
    crop_h: float = Field(..., gt=0.0, le=1.0)


@asynccontextmanager
async def lifespan(app: FastAPI):
    model_manager.load_initial()
    state["model"] = model_manager.get_snapshot().model
    yield
    model_manager.clear()
    state["model"] = None


app = FastAPI(
    title="API Deteksi Kesegaran Makanan",
    description="Prediksi skala kesegaran (1-5), pengelolaan dataset, dan pelatihan ulang model.",
    version="2.0.0",
    lifespan=lifespan,
)

# ----------------------------------------------------------------------------
# CORS
# ----------------------------------------------------------------------------
app.add_middleware(
    CORSMiddleware,
    allow_origins=[o.strip() for o in CORS_ORIGINS if o.strip()],
    allow_credentials=False,
    allow_methods=["GET", "POST", "PATCH", "DELETE", "OPTIONS"],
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
# Fungsi inti
# ----------------------------------------------------------------------------
def decode_image(raw: bytes) -> np.ndarray:
    """Decode bytes gambar langsung di memory."""
    buffer = np.frombuffer(raw, dtype=np.uint8)
    img = cv2.imdecode(buffer, cv2.IMREAD_COLOR)
    if img is None:
        raise ValueError("File bukan gambar yang valid atau rusak.")
    return img


def _resolve_snapshot() -> ModelSnapshot:
    """Mengambil snapshot aktif, tetap menghormati injeksi state['model'] langsung."""
    snap = model_manager.get_snapshot()
    if snap.model is not None:
        return snap
    if state.get("model") is not None:
        return ModelSnapshot(
            model=state["model"],
            version="custom",
            roi_ratio=0.5,
            class_profiles=default_class_profiles(),
            meta=None,
        )
    return snap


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


def run_prediction(
    img_bgr: np.ndarray,
    crop=None,
    auto_detect: bool = True,
    snapshot: Optional[ModelSnapshot] = None,
) -> dict:
    """Pipeline tunggal dengan snapshot immutable yang aman terhadap hot reload."""
    t0 = time.perf_counter()
    snap = snapshot or _resolve_snapshot()
    model = snap.model
    if model is None:
        raise RuntimeError("Model belum termuat di server.")

    artifacts = extract_pipeline_artifacts(
        img_bgr,
        roi_ratio=snap.roi_ratio,
        crop=crop,
        auto_detect=auto_detect,
    )
    features = artifacts["features"]
    detected_color = artifacts["detected_color"]
    quality = artifacts["quality"]
    paper_found = artifacts["paper_found"]

    X = features.reshape(1, -1)
    skala = int(model.predict(X)[0])
    info = SCALE_INFO[skala]
    ref_color = snap.class_profiles.get(str(skala)) or default_class_profiles()[str(skala)]

    result = {
        "skala": skala,
        "label": info["label"],
        "color_code": detected_color["hex"],
        "detected_color": detected_color,
        "reference_color": ref_color,
        "description": info["description"],
        "action_recommendation": info["action_recommendation"],
        "hue_val": round(float(features[0]), 2),
        "quality": quality,
        "paper_found": paper_found,
        "paper_box": artifacts["paper_box"],
        "model_version": snap.version or "baseline",
    }

    if hasattr(model, "predict_proba"):
        proba = model.predict_proba(X)[0]
        raw_conf = float(proba.max())
        effective_conf = raw_conf if paper_found else min(raw_conf * 0.55, 0.45)
        result["confidence"] = round(effective_conf, 4)
        result["probabilities"] = {
            str(int(c)): round(float(p), 4) for c, p in zip(model.classes_, proba)
        }

    result["processing_ms"] = round((time.perf_counter() - t0) * 1000.0, 2)
    return result


# ----------------------------------------------------------------------------
# Endpoint Pemindaian & Kesehatan
# ----------------------------------------------------------------------------
@app.get("/health")
async def health():
    """Cek server hidup, status model, dan versi model aktif."""
    snap = _resolve_snapshot()
    return {
        "status": "ok",
        "model_loaded": snap.model is not None,
        "model_version": snap.version if snap.model is not None else None,
    }


@app.post("/api/scan")
async def scan(
    file: UploadFile = File(...),
    crop_x: Optional[float] = Form(None),
    crop_y: Optional[float] = Form(None),
    crop_w: Optional[float] = Form(None),
    crop_h: Optional[float] = Form(None),
    auto_detect: bool = Form(True),
):
    """Menerima foto (JPEG/PNG) + area kotak pemindai, mengembalikan analisis kesegaran."""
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

    crop = None
    values = [crop_x, crop_y, crop_w, crop_h]
    if any(v is not None for v in values):
        if any(v is None for v in values):
            raise HTTPException(status_code=400, detail="Data area kertas indikator tidak lengkap.")
        crop = _validate_crop_values(*values)

    snap = _resolve_snapshot()
    if snap.model is None:
        raise HTTPException(status_code=500, detail="Model belum termuat di server.")

    try:
        data = await run_in_threadpool(run_prediction, img, crop, auto_detect, snap)
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))
    except Exception:
        logger.exception("Prediksi gagal")
        raise HTTPException(status_code=500, detail="Terjadi kesalahan saat memproses gambar.")

    return {"success": True, "data": data}


# ----------------------------------------------------------------------------
# Endpoint Dataset
# ----------------------------------------------------------------------------
@app.get("/api/dataset/stats")
async def dataset_stats():
    """Statistik jumlah foto per skala dan peringatan kecukupan data."""
    return {"success": True, "data": dataset_manager.stats()}


@app.get("/api/dataset/images")
async def dataset_images(scale: Optional[int] = Query(None, ge=1, le=5)):
    """Daftar foto dalam dataset per skala (atau semua skala)."""
    try:
        items = dataset_manager.list_images(scale=scale)
        return {"success": True, "data": items}
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))


@app.get("/api/dataset/samples")
async def dataset_samples():
    """Contoh thumbnail per kelas (<=640px) untuk carousel."""
    samples = dataset_manager.get_samples(max_per_class=5)
    return JSONResponse(
        content=samples,
        headers={"Cache-Control": "public, max-age=60"},
    )


@app.get("/api/dataset/thumb/{scale}/{filename}")
async def dataset_thumb(scale: int, filename: str):
    """Mengirim thumbnail terkompresi (<=640px), bukan berkas mentah dataset."""
    try:
        path = dataset_manager.get_thumb_path(scale, filename)
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))
    if not path:
        raise HTTPException(status_code=404, detail="Thumbnail tidak ditemukan.")
    return FileResponse(
        path,
        media_type="image/jpeg",
        headers={"Cache-Control": "public, max-age=3600"},
    )


@app.post("/api/dataset/upload")
async def dataset_upload(
    scale: int = Form(...),
    files: List[UploadFile] = File(...),
    crop_x: Optional[float] = Form(None),
    crop_y: Optional[float] = Form(None),
    crop_w: Optional[float] = Form(None),
    crop_h: Optional[float] = Form(None),
    auto_detect: bool = Form(True),
):
    """Unggah satu atau banyak foto sekaligus ke kelas skala 1-5."""
    if not 1 <= scale <= 5:
        raise HTTPException(status_code=400, detail="Skala harus antara 1 sampai 5.")

    crop = None
    values = [crop_x, crop_y, crop_w, crop_h]
    if any(v is not None for v in values):
        if any(v is None for v in values):
            raise HTTPException(status_code=400, detail="Koordinat crop tidak lengkap.")
        crop = _validate_crop_values(*values)

    uploaded = []
    for f in files:
        if f.content_type and f.content_type not in ALLOWED_TYPES:
            raise HTTPException(status_code=400, detail=f"Format '{f.filename}' harus JPEG atau PNG.")
        raw = await f.read()
        try:
            saved = dataset_manager.save_upload(
                scale,
                f.filename or "sampel.jpg",
                raw,
                crop=crop,
                auto_detect=auto_detect,
            )
            uploaded.append(saved)
        except ValueError as e:
            raise HTTPException(status_code=400, detail=f"{f.filename}: {e}")

    return {"success": True, "data": {"uploaded": uploaded, "stats": dataset_manager.stats()}}


@app.post("/api/dataset/import-folder")
async def dataset_import_folder():
    """Memindai folder backend/dataset/1..5/ yang sudah ada."""
    data = await run_in_threadpool(dataset_manager.import_folder)
    return {"success": True, "data": data}


@app.patch("/api/dataset/{scale}/{filename}/crop")
async def dataset_update_crop(scale: int, filename: str, body: CropUpdateRequest):
    """Memperbarui koordinat kotak kertas indikator pada satu gambar dataset."""
    crop = _validate_crop_values(body.crop_x, body.crop_y, body.crop_w, body.crop_h)
    try:
        updated = dataset_manager.update_crop(f"{scale}/{filename}", crop)
        return {"success": True, "data": {"id": f"{scale}/{filename}", "crop": updated}}
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))
    except FileNotFoundError as e:
        raise HTTPException(status_code=404, detail=str(e))


@app.delete("/api/dataset/{image_id:path}")
async def dataset_delete(image_id: str):
    """Menghapus gambar dataset berdasarkan ID '<scale>/<filename>'."""
    try:
        ok = dataset_manager.delete_image(image_id)
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))
    if not ok:
        raise HTTPException(status_code=404, detail="Gambar dataset tidak ditemukan.")
    return {"success": True, "data": {"deleted": image_id, "stats": dataset_manager.stats()}}


# ----------------------------------------------------------------------------
# Endpoint Pelatihan & Versi Model (Hot Reload)
# ----------------------------------------------------------------------------
def _execute_training_worker(job_id: str, params: TrainRequest, crop_map: dict):
    def on_progress(info: dict):
        with _jobs_lock:
            if job_id in _training_jobs:
                _training_jobs[job_id].update(info)

    try:
        with _jobs_lock:
            _training_jobs[job_id]["status"] = "running"

        result = run_training_job(
            dataset_manager.dataset_dir,
            model_manager.models_dir,
            roi_ratio=params.roi_ratio,
            test_size=params.test_size,
            do_augment=params.augment,
            crop_map=crop_map,
            progress_callback=on_progress,
        )

        activated = False
        if params.auto_activate:
            snap = model_manager.activate_version(result["version"])
            state["model"] = snap.model
            activated = True

        result["activated"] = activated
        with _jobs_lock:
            _training_jobs[job_id].update(
                {
                    "status": "completed",
                    "step": "done",
                    "pct": 100,
                    "msg": f"Model {result['version']} ({result['best_model']}) siap dipakai!",
                    "result": result,
                }
            )
    except Exception as e:
        logger.exception("Pelatihan model gagal (job %s)", job_id)
        with _jobs_lock:
            _training_jobs[job_id].update(
                {
                    "status": "failed",
                    "step": "error",
                    "msg": str(e),
                    "error": str(e),
                }
            )


@app.post("/api/train")
async def start_training(body: Optional[TrainRequest] = None):
    """Memulai pelatihan ulang model di background setelah validasi dataset."""
    params = body or TrainRequest()
    crop_map = dataset_manager.get_crop_map()

    try:
        _, y, _ = await run_in_threadpool(
            load_dataset_items,
            dataset_manager.dataset_dir,
            params.roi_ratio,
            crop_map,
        )
        validate_dataset_for_training(y)
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))

    job_id = uuid.uuid4().hex[:12]
    with _jobs_lock:
        _training_jobs[job_id] = {
            "job_id": job_id,
            "status": "queued",
            "step": "queued",
            "pct": 0,
            "msg": "Menyiapkan pelatihan model...",
            "result": None,
            "error": None,
        }

    thread = threading.Thread(
        target=_execute_training_worker,
        args=(job_id, params, crop_map),
        daemon=True,
    )
    thread.start()

    return {"success": True, "data": {"job_id": job_id}}


@app.get("/api/train/status/{job_id}")
async def training_status(job_id: str):
    """Memantau progres dan hasil pelatihan model."""
    with _jobs_lock:
        job = _training_jobs.get(job_id)
        snapshot = dict(job) if job else None
    if not snapshot:
        raise HTTPException(status_code=404, detail="Job pelatihan tidak ditemukan.")
    return {"success": True, "data": snapshot}


@app.get("/api/models")
async def list_models():
    """Daftar versi model terlatih + baseline beserta status aktifnya."""
    return {
        "success": True,
        "data": {
            "active_version": _resolve_snapshot().version,
            "models": model_manager.list_versions(),
        },
    }


@app.post("/api/models/{version}/activate")
async def activate_model(version: str):
    """Mengganti model aktif secara atomik di memori (hot reload / rollback)."""
    try:
        snap = model_manager.activate_version(version)
        state["model"] = snap.model
        return {
            "success": True,
            "data": {
                "active_version": snap.version,
                "roi_ratio": snap.roi_ratio,
                "class_profiles": snap.class_profiles,
            },
        }
    except FileNotFoundError as e:
        raise HTTPException(status_code=404, detail=str(e))
