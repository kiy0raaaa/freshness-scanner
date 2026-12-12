// src/api/scanApi.js
// Semua komunikasi dengan backend FastAPI ada di file ini.

import axios from "axios";

const api = axios.create({
  baseURL: import.meta.env.VITE_API_URL || "http://localhost:8000",
  timeout: 30000,
});

/** URL backend bawaan (dari VITE_API_URL atau localhost). */
export const DEFAULT_API_URL = import.meta.env.VITE_API_URL || "http://localhost:8000";

/**
 * Mengubah URL backend saat aplikasi berjalan (dari halaman Pengaturan),
 * berguna saat membuka dari HP memakai IP laptop. Kosong = kembali ke bawaan.
 */
export function setApiBaseUrl(url) {
  api.defaults.baseURL = (url || "").trim() || DEFAULT_API_URL;
}

/** Cek apakah server hidup dan model sudah termuat. */
export async function checkHealth() {
  const res = await api.get("/health", { timeout: 4000 });
  return res.data; // { status: "ok", model_loaded: true/false, model_version }
}

/**
 * Ambil info skala + model dari GET /api/meta: label, deskripsi, warna
 * referensi (dari dataset) tiap skala, dan metrik model.
 */
export async function getMeta() {
  const res = await api.get("/api/meta", { timeout: 6000 });
  return res.data.data; // { scales, model }
}

/**
 * Kirim foto + kotak panduan kamera ke POST /api/scan.
 * hint = { x, y, w, h } berupa pecahan 0-1 dari ukuran gambar (kotak panduan
 * di viewfinder). Backend tetap mencari kertas sendiri; hint hanya mempersempit
 * area pencarian. onProgress(persen) dipanggil selama upload.
 * detectPaper = deteksi otomatis posisi kertas (bisa dimatikan di Pengaturan).
 * signal = AbortSignal agar pemindaian baru dapat membatalkan request lama.
 */
export async function scanImage(file, hint, onProgress, { detectPaper = true, signal } = {}) {
  const formData = new FormData();
  formData.append("file", file);
  formData.append("detect_paper", detectPaper ? "true" : "false");
  if (hint) {
    formData.append("hint_x", hint.x.toFixed(4));
    formData.append("hint_y", hint.y.toFixed(4));
    formData.append("hint_w", hint.w.toFixed(4));
    formData.append("hint_h", hint.h.toFixed(4));
  }
  const response = await api.post("/api/scan", formData, {
    signal,
    onUploadProgress: (e) => {
      if (onProgress && e.total) onProgress(Math.round((e.loaded * 100) / e.total));
    },
  });
  return response.data.data;
}

/** True bila error berasal dari request yang dibatalkan (AbortController). */
export function isCanceled(err) {
  return err?.code === "ERR_CANCELED" || err?.name === "CanceledError";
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