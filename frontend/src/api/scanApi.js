// src/api/scanApi.js
// Semua komunikasi dengan backend FastAPI ada di file ini.

import axios from "axios";

const api = axios.create({
  baseURL: import.meta.env.VITE_API_URL || "http://localhost:8000",
  timeout: 30000,
});

/** Cek apakah server hidup dan model sudah termuat. */
export async function checkHealth() {
  const res = await api.get("/health", { timeout: 4000 });
  return res.data; // { status: "ok", model_loaded: true/false }
}

/**
 * Kirim foto + area kertas indikator ke POST /api/scan.
 * crop = { x, y, w, h } berupa pecahan 0-1 dari ukuran gambar.
 * onProgress(persen) dipanggil selama upload.
 */
export async function scanImage(file, crop, onProgress) {
  const formData = new FormData();
  formData.append("file", file);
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

/** Mengubah error Axios menjadi pesan yang mudah dibaca pengguna. */
export function getErrorMessage(err) {
  const serverMessage = err.response?.data?.error?.message;
  if (serverMessage) return serverMessage;
  if (err.code === "ECONNABORTED") return "Server terlalu lama merespons. Coba lagi.";
  if (!err.response) {
    return "Tidak dapat terhubung ke server. Pastikan backend sudah berjalan (uvicorn main:app --reload).";
  }
  return `Terjadi kesalahan (kode ${err.response.status}).`;
}