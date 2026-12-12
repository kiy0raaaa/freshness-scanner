// src/utils/imageQuality.js
// Fungsi bantu gambar di sisi browser (canvas).

/** Membuka file gambar menjadi elemen <img> beserta URL pratinjaunya. */
export function fileToImage(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => resolve({ img, url });
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error("Gambar tidak bisa dibuka. Gunakan foto JPEG atau PNG."));
    };
    img.src = url;
  });
}

/**
 * Mengubah <video> atau <img> menjadi File JPEG, diperkecil agar sisi terpanjang
 * tidak melebihi maxSize (mengurangi ukuran unggahan tanpa mengurangi kualitas
 * yang dibutuhkan deteksi warna).
 */
export function captureToFile(source, { maxSize = 1600, quality = 0.85, name = "foto.jpg" } = {}) {
  const srcW = source.videoWidth || source.naturalWidth || source.width;
  const srcH = source.videoHeight || source.naturalHeight || source.height;
  if (!srcW || !srcH) return Promise.reject(new Error("Sumber gambar tidak siap."));

  const scale = Math.min(1, maxSize / Math.max(srcW, srcH));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(srcW * scale));
  canvas.height = Math.max(1, Math.round(srcH * scale));
  canvas.getContext("2d").drawImage(source, 0, 0, canvas.width, canvas.height);

  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => (blob
        ? resolve(new File([blob], name, { type: "image/jpeg" }))
        : reject(new Error("Gagal memproses gambar."))),
      "image/jpeg",
      quality
    );
  });
}

/** Menggambar area rect (pecahan 0-1) ke canvas persegi, lalu mengembalikan context-nya. */
function drawCrop(img, rect, size) {
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  const sx = rect.x * img.naturalWidth;
  const sy = rect.y * img.naturalHeight;
  const sw = rect.w * img.naturalWidth;
  const sh = rect.h * img.naturalHeight;
  ctx.drawImage(img, sx, sy, sw, sh, 0, 0, size, size);
  return { canvas, ctx };
}

/**
 * Saran kualitas foto pada area yang ditandai (terlalu gelap / terang / pantulan).
 * Hanya saran awal, bukan penentu hasil.
 */
export function analyzeQuality(img, rect) {
  const hints = [];
  if (rect.w * img.naturalWidth < 40 || rect.h * img.naturalHeight < 40) {
    hints.push("Area terlalu kecil. Perbesar kotak agar detail warna terbaca.");
  }
  const size = 64;
  const { ctx } = drawCrop(img, rect, size);
  const { data } = ctx.getImageData(0, 0, size, size);
  let sum = 0;
  let glare = 0;
  const n = size * size;
  for (let i = 0; i < data.length; i += 4) {
    const lum = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
    sum += lum;
    if (lum > 245) glare++;
  }
  const mean = sum / n;
  if (mean < 70) hints.push("Area terlalu gelap. Tambah cahaya atau jangan menutupi kertas dengan bayangan.");
  if (mean > 215) hints.push("Area terlalu terang. Kurangi cahaya langsung.");
  if (glare / n > 0.05) hints.push("Ada pantulan cahaya (glare) pada area ini, mungkin dari plastik wadah. Ubah sudut foto.");
  return hints;
}

/** Thumbnail kecil (data URL) dari area yang dipindai, untuk riwayat. */
export function makeThumbnail(img, rect, size = 160) {
  const { canvas } = drawCrop(img, rect, size);
  return canvas.toDataURL("image/jpeg", 0.7);
}
