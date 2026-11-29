// src/utils/imageQuality.js
// Utilitas gambar sisi klien: kompresi sRGB (<=1600px, JPEG 0.85), thumbnail, dan deteksi stabilitas.

/** Menghitung dimensi baru agar sisi terpanjang <= maxDim tanpa mengubah rasio aspek. */
export function fitDimensions(width, height, maxDim = 1600) {
  const longest = Math.max(width, height);
  if (longest <= maxDim) return { width, height };
  const scale = maxDim / longest;
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
  };
}

/** Membuka File gambar menjadi elemen HTMLImageElement dan Object URL. */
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

/** Mengonversi HTMLCanvasElement menjadi File JPEG. */
function canvasToJpegFile(canvas, filename, quality = 0.85) {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (!blob) reject(new Error("Gagal mengonversi gambar ke JPEG."));
        else resolve(new File([blob], filename, { type: "image/jpeg" }));
      },
      "image/jpeg",
      quality
    );
  });
}

/**
 * Mengambil frame dari video atau File/Image, lalu mengecilkan sisi terpanjang ke <= 1600px
 * (JPEG 0.85) agar upload cepat dari HP tanpa menggeser ruang warna.
 */
export async function prepareImageForUpload(source, { maxDim = 1600, quality = 0.85, filename = `scan-${Date.now()}.jpg` } = {}) {
  let drawable = source;
  let naturalW = source.videoWidth || source.naturalWidth || source.width;
  let naturalH = source.videoHeight || source.naturalHeight || source.height;
  let revokeLater = null;

  if (source instanceof File || source instanceof Blob) {
    const loaded = await fileToImage(source);
    drawable = loaded.img;
    naturalW = loaded.img.naturalWidth;
    naturalH = loaded.img.naturalHeight;
    revokeLater = loaded.url;
  }

  try {
    const { width, height } = fitDimensions(naturalW, naturalH, maxDim);
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d");
    ctx.drawImage(drawable, 0, 0, width, height);

    const uploadFile = await canvasToJpegFile(canvas, filename, quality);
    const previewUrl = canvas.toDataURL("image/jpeg", 0.85);
    return { file: uploadFile, previewUrl, width, height, canvas };
  } finally {
    if (revokeLater) URL.revokeObjectURL(revokeLater);
  }
}

/** Membuat thumbnail ringkas (data URL) dari gambar atau canvas untuk daftar riwayat. */
export function makeThumbnailFromSource(source, cropRect, maxSize = 240) {
  const sw = source.videoWidth || source.naturalWidth || source.width;
  const sh = source.videoHeight || source.naturalHeight || source.height;
  if (!sw || !sh) return "";

  const canvas = document.createElement("canvas");
  if (cropRect) {
    const rx = Math.max(0, cropRect.x * sw);
    const ry = Math.max(0, cropRect.y * sh);
    const rw = Math.max(10, cropRect.w * sw);
    const rh = Math.max(10, cropRect.h * sh);
    const fit = fitDimensions(rw, rh, maxSize);
    canvas.width = fit.width;
    canvas.height = fit.height;
    canvas.getContext("2d").drawImage(source, rx, ry, rw, rh, 0, 0, fit.width, fit.height);
  } else {
    const fit = fitDimensions(sw, sh, maxSize);
    canvas.width = fit.width;
    canvas.height = fit.height;
    canvas.getContext("2d").drawImage(source, 0, 0, fit.width, fit.height);
  }
  return canvas.toDataURL("image/jpeg", 0.72);
}

/** Mengambil sampel kecil (48x48) dari area crop pada video untuk cek stabilitas & keberadaan warna. */
export function sampleVideoRegion(video, cropRect, sampleCanvas) {
  if (!video || !video.videoWidth || !video.videoHeight) return null;
  const size = 48;
  const canvas = sampleCanvas || document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  const sx = Math.max(0, cropRect.x * video.videoWidth);
  const sy = Math.max(0, cropRect.y * video.videoHeight);
  const sw = Math.max(8, cropRect.w * video.videoWidth);
  const sh = Math.max(8, cropRect.h * video.videoHeight);
  ctx.drawImage(video, sx, sy, sw, sh, 0, 0, size, size);
  return ctx.getImageData(0, 0, size, size).data;
}

/** Menghitung perbedaan gerak rata-rata dan proporsi piksel berwarna di area viewfinder. */
export function evaluateStabilityAndColor(prevPixels, currPixels) {
  if (!currPixels) return { motion: 999, colorfulRatio: 0 };
  let diffSum = 0;
  let colorful = 0;
  const totalPixels = currPixels.length / 4;

  for (let i = 0; i < currPixels.length; i += 4) {
    const r = currPixels[i];
    const g = currPixels[i + 1];
    const b = currPixels[i + 2];
    const maxC = Math.max(r, g, b);
    const minC = Math.min(r, g, b);
    const sat = maxC === 0 ? 0 : ((maxC - minC) / maxC) * 255;
    if (sat >= 28 && maxC >= 25) colorful++;

    if (prevPixels) {
      diffSum += Math.abs(r - prevPixels[i]) + Math.abs(g - prevPixels[i + 1]) + Math.abs(b - prevPixels[i + 2]);
    }
  }

  return {
    motion: prevPixels ? diffSum / (totalPixels * 3) : 999,
    colorfulRatio: colorful / totalPixels,
  };
}
