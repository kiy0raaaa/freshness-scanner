// src/api/scanApi.js
// Komunikasi REST dengan backend FastAPI (/health, /api/calibration, /api/scan).

import axios from "axios";

const envUrl = import.meta.env.VITE_API_URL;
const DEFAULT_API_URL =
  import.meta.env.PROD && (!envUrl || envUrl.includes("localhost"))
    ? ""
    : envUrl || "http://localhost:8000";

const api = axios.create({
  baseURL: DEFAULT_API_URL,
  timeout: 30000,
});

export function getApiBaseUrl() {
  return api.defaults.baseURL || DEFAULT_API_URL;
}

/** Cek status server dan apakah calibration.json termuat. */
export async function checkHealth() {
  const res = await api.get("/health", { timeout: 4000 });
  return res.data;
}

/** Ambil calibration.json aktif sebagai satu sumber kebenaran ambang & tangga warna. */
export async function getCalibration() {
  const res = await api.get("/api/calibration", { timeout: 6000 });
  return res.data.data;
}

/** Cari data batch berdasarkan kode barcode Code 128 di GET /api/barcode/{code}. */
export async function lookupBarcode(code) {
  const res = await api.get(`/api/barcode/${encodeURIComponent(code)}`, { timeout: 6000 });
  return res.data.data;
}

/** Kirim satu frame ke POST /api/scan untuk analisis gerbang CIELAB otoritatif. */
export async function scanImage(file, { onProgress, crop } = {}) {
  const formData = new FormData();
  formData.append("file", file);
  if (
    crop &&
    typeof crop.x === "number" &&
    typeof crop.y === "number" &&
    typeof crop.w === "number" &&
    typeof crop.h === "number"
  ) {
    formData.append("crop_x", String(crop.x));
    formData.append("crop_y", String(crop.y));
    formData.append("crop_w", String(crop.w));
    formData.append("crop_h", String(crop.h));
  }
  const response = await api.post("/api/scan", formData, {
    onUploadProgress: (e) => {
      if (onProgress && e.total) onProgress(Math.round((e.loaded * 100) / e.total));
    },
  });
  return response.data.data;
}

/** Mengubah error Axios menjadi pesan ringkas bahasa Indonesia. */
export function getErrorMessage(err) {
  const serverMessage = err.response?.data?.error?.message;
  if (serverMessage) return serverMessage;
  if (err.code === "ECONNABORTED") return "Server terlalu lama merespons. Coba lagi.";
  if (!err.response) {
    return "Server belum terhubung";
  }
  return `Kesalahan server (${err.response.status})`;
}

export { api, DEFAULT_API_URL };
