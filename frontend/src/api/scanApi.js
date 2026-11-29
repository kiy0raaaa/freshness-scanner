// src/api/scanApi.js
// Semua komunikasi REST dengan backend FastAPI (pemindaian, dataset, pelatihan, versi model).

import axios from "axios";

const DEFAULT_API_URL = import.meta.env.VITE_API_URL || "http://localhost:8000";

let currentBaseUrl = DEFAULT_API_URL;

const api = axios.create({
  baseURL: currentBaseUrl,
  timeout: 30000,
});

/** Memperbarui base URL API secara dinamis dari Pengaturan. */
export function setApiBaseUrl(url) {
  const cleaned = (url || "").trim().replace(/\/+$/, "");
  currentBaseUrl = cleaned || DEFAULT_API_URL;
  api.defaults.baseURL = currentBaseUrl;
}

export function getApiBaseUrl() {
  return currentBaseUrl;
}

/** Mengubah path relatif API (mis. /api/dataset/thumb/...) menjadi URL penuh. */
export function resolveApiUrl(path) {
  if (!path) return "";
  if (/^https?:\/\//i.test(path) || path.startsWith("data:") || path.startsWith("blob:")) {
    return path;
  }
  const normalized = path.startsWith("/") ? path : `/${path}`;
  return `${currentBaseUrl}${normalized}`;
}

/** Cek apakah server hidup, model termuat, dan versi model aktif. */
export async function checkHealth(overrideUrl) {
  const target = overrideUrl ? overrideUrl.trim().replace(/\/+$/, "") : currentBaseUrl;
  const res = await axios.get(`${target}/health`, { timeout: 4000 });
  return res.data;
}

/** Kirim foto + area kotak pemindai ke POST /api/scan. */
export async function scanImage(file, crop, { onProgress, autoDetect = true } = {}) {
  const formData = new FormData();
  formData.append("file", file);
  formData.append("auto_detect", autoDetect ? "true" : "false");
  if (crop) {
    formData.append("crop_x", crop.x.toFixed(4));
    formData.append("crop_y", crop.y.toFixed(4));
    formData.append("crop_w", crop.w.toFixed(4));
    formData.append("crop_h", crop.h.toFixed(4));
  }
  const response = await api.post("/api/scan", formData, {
    onUploadProgress: (e) => {
      if (onProgress && e.total) onProgress(Math.round((e.loaded * 100) / e.total));
    },
  });
  return response.data.data;
}

/** Ambil statistik jumlah foto dataset & peringatan per kelas. */
export async function getDatasetStats() {
  const res = await api.get("/api/dataset/stats");
  return res.data.data;
}

/** Daftar gambar dataset (semua kelas atau skala tertentu). */
export async function getDatasetImages(scale) {
  const params = scale ? { scale } : undefined;
  const res = await api.get("/api/dataset/images", { params });
  return res.data.data;
}

/** Contoh thumbnail per kelas untuk carousel. */
export async function getDatasetSamples() {
  const res = await api.get("/api/dataset/samples");
  return res.data;
}

/** Unggah banyak gambar sekaligus ke kelas skala 1-5. */
export async function uploadDatasetFiles(scale, files, crop = null) {
  const formData = new FormData();
  formData.append("scale", String(scale));
  for (const file of files) {
    formData.append("files", file);
  }
  if (crop) {
    formData.append("crop_x", crop.x.toFixed(4));
    formData.append("crop_y", crop.y.toFixed(4));
    formData.append("crop_w", crop.w.toFixed(4));
    formData.append("crop_h", crop.h.toFixed(4));
  }
  const res = await api.post("/api/dataset/upload", formData, { timeout: 60000 });
  return res.data.data;
}

/** Perbarui metadata crop satu gambar dataset. */
export async function updateDatasetCrop(imageId, crop) {
  const res = await api.patch(`/api/dataset/${imageId}/crop`, {
    crop_x: Number(crop.x.toFixed(4)),
    crop_y: Number(crop.y.toFixed(4)),
    crop_w: Number(crop.w.toFixed(4)),
    crop_h: Number(crop.h.toFixed(4)),
  });
  return res.data.data;
}

/** Hapus satu gambar dataset berdasarkan ID '<scale>/<filename>'. */
export async function deleteDatasetImage(imageId) {
  const res = await api.delete(`/api/dataset/${imageId}`);
  return res.data.data;
}

/** Pindai folder backend/dataset/1..5/ yang sudah ada. */
export async function importDatasetFolder() {
  const res = await api.post("/api/dataset/import-folder");
  return res.data.data;
}

/** Mulai job pelatihan model ulang di background. */
export async function startTraining(params) {
  const res = await api.post("/api/train", params);
  return res.data.data;
}

/** Cek progres & hasil pelatihan berdasarkan jobId. */
export async function getTrainingStatus(jobId) {
  const res = await api.get(`/api/train/status/${jobId}`);
  return res.data.data;
}

/** Daftar versi model terlatih & model bawaan. */
export async function listModels() {
  const res = await api.get("/api/models");
  return res.data.data;
}

/** Aktifkan versi model tertentu secara atomik tanpa restart server. */
export async function activateModel(version) {
  const res = await api.post(`/api/models/${encodeURIComponent(version)}/activate`);
  return res.data.data;
}

/** Mengubah error Axios menjadi pesan ringkas bahasa Indonesia. */
export function getErrorMessage(err) {
  const serverMessage = err.response?.data?.error?.message;
  if (serverMessage) return serverMessage;
  if (err.code === "ECONNABORTED") return "Server terlalu lama merespons. Coba lagi.";
  if (!err.response) {
    return "Tidak dapat terhubung ke server. Pastikan backend berjalan dan URL server benar.";
  }
  return `Terjadi kesalahan pada server (kode ${err.response.status}).`;
}

export { api, DEFAULT_API_URL };
