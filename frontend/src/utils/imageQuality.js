// src/utils/imageQuality.js
// Konversi CIELAB D65 (parity identik dengan backend/indicator_gate.py),
// gerbang Tahap F (§5.2), pemilihan median 5 frame, dan thumbnail 192 px.

function linearize(c) {
  const v = c / 255.0;
  return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
}

/** sRGB (0-255) -> CIELAB D65 (L* 0-100, a*, b* +-127). Parity dengan indicator_gate.bgr_to_lab. */
export function rgbToLab(r8, g8, b8) {
  const r = linearize(r8);
  const g = linearize(g8);
  const b = linearize(b8);

  const x = (0.4124564 * r + 0.3575761 * g + 0.1804375 * b) / 0.95047;
  const y = (0.2126729 * r + 0.7151522 * g + 0.0721750 * b) / 1.0;
  const z = (0.0193339 * r + 0.1191920 * g + 0.9503041 * b) / 1.08883;

  const delta = Math.pow(6.0 / 29.0, 3);
  const denom = 3.0 * Math.pow(6.0 / 29.0, 2);
  const f = (t) => (t > delta ? Math.cbrt(t) : t / denom + 4.0 / 29.0);

  const fx = f(x);
  const fy = f(y);
  const fz = f(z);
  return {
    L: 116.0 * fy - 16.0,
    a: 500.0 * (fx - fy),
    b: 200.0 * (fy - fz),
  };
}

/** Sudut hue CIELAB [0, 360). */
export function labHue(a, b) {
  const deg = (Math.atan2(b, a) * 180.0) / Math.PI;
  return ((deg % 360.0) + 360.0) % 360.0;
}

/** Unwrap hue dengan pivot 45 deg agar tangga merah->ungu->biru->hijau->kuning monoton (identik dengan indicator_gate.unwrap_hue). */
export function unwrapHue(hDeg) {
  return hDeg < 45.0 ? hDeg + 360.0 : hDeg;
}

/** Indeks kontinu 1.0-5.0 dari interpolasi linear u terhadap tangga kalibrasi. */
export function indexContinuous(u, ladder) {
  if (!ladder) return null;
  const pts = Object.entries(ladder)
    .map(([k, val]) => [Number(k), Number(val)])
    .sort((a, b) => a[1] - b[1]);
  if (pts.length === 0) return null;
  if (pts.length === 1 || u <= pts[0][1]) return pts[0][0];
  if (u >= pts[pts.length - 1][1]) return pts[pts.length - 1][0];
  for (let i = 0; i < pts.length - 1; i++) {
    const [k0, u0] = pts[i];
    const [k1, u1] = pts[i + 1];
    if (u0 <= u && u <= u1) {
      const t = u1 === u0 ? 0 : (u - u0) / (u1 - u0);
      return k0 + t * (k1 - k0);
    }
  }
  return pts[pts.length - 1][0];
}

function medianOf(arr) {
  if (!arr.length) return 0;
  const sorted = [...arr].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

function stdOf(arr, mean) {
  if (!arr.length) return 0;
  let sumSq = 0;
  for (let i = 0; i < arr.length; i++) {
    const d = arr[i] - mean;
    sumSq += d * d;
  }
  return Math.sqrt(sumSq / arr.length);
}

function inLadderWindow(u, ladderValues, windowDeg = 30.0) {
  for (let i = 0; i < ladderValues.length; i++) {
    const uk = ladderValues[i];
    const diff = Math.abs(u - uk);
    if (diff <= windowDeg || Math.abs(diff - 360.0) <= windowDeg) return true;
  }
  return false;
}

/**
 * Gerbang Tahap F (§5.2): evaluasi sampel 48x48 di dalam kotak viewfinder memakai ambang dari
 * GET /api/calibration (tidak ada konstanta duplikat di JS).
 */
export function evaluateTahapF(pixels, calibration, prevCenterAb = null) {
  if (!pixels || !pixels.length || !calibration?.thresholds || !calibration?.ladder) {
    return {
      passed: false,
      stable: false,
      reason: "no_calibration",
      validRatio: 0,
      stdAb: 999,
      medianL: 0,
      centerAb: null,
      liveIndex: null,
    };
  }

  const th = calibration.thresholds;
  // Di frontend viewfinder, user sudah mengarahkan kotak ke kertas; longgarkan cMin agar warna antosianin pucat tetap terdeteksi
  const cMin = Math.min(Number(th.c_min), 10.0);
  const maxStdAb = Number(th.max_std_ab);
  const lMin = Number(th.L_min);
  const ladderVals = Object.values(calibration.ladder).map(Number);
  const classList = calibration.classes ? Object.values(calibration.classes) : [];
  const hasExplicitWindows = classList.some(
    (c) => c && c.hue_lo != null && c.hue_hi != null
  );

  const total = pixels.length / 4;
  const Ls = new Array(total);
  const As = new Array(total);
  const Bs = new Array(total);
  let sumA = 0;
  let sumB = 0;
  let validCount = 0;
  let anyChromaCount = 0;

  const validLs = [];
  const validAs = [];
  const validBs = [];
  let sumValidA = 0;
  let sumValidB = 0;

  for (let i = 0, p = 0; i < pixels.length; i += 4, p++) {
    const { L, a, b } = rgbToLab(pixels[i], pixels[i + 1], pixels[i + 2]);
    Ls[p] = L;
    As[p] = a;
    Bs[p] = b;
    sumA += a;
    sumB += b;
    const chroma = Math.hypot(a, b);
    const u = unwrapHue(labHue(a, b));
    let matchesClass = false;
    if (hasExplicitWindows) {
      for (let k = 0; k < classList.length; k++) {
        const cls = classList[k];
        const minC =
          cls.skala === 1 && Number(cls.c_floor) >= 40
            ? Number(cls.c_floor)
            : cMin;
        if (
          chroma >= minC &&
          u >= Number(cls.hue_lo) &&
          u <= Number(cls.hue_hi)
        ) {
          matchesClass = true;
          break;
        }
      }
    } else if (chroma >= cMin && inLadderWindow(u, ladderVals, 45.0)) {
      matchesClass = true;
    }

    if (chroma >= cMin) {
      anyChromaCount++;
    }
    if (matchesClass) {
      validCount++;
      validLs.push(L);
      validAs.push(a);
      validBs.push(b);
      sumValidA += a;
      sumValidB += b;
    }
  }

  const validRatio = validCount / total;
  const hasColor = validRatio >= 0.25;
  const useValid = validCount > 0 && hasColor;
  const evalAs = useValid ? validAs : As;
  const evalBs = useValid ? validBs : Bs;
  const evalLs = useValid ? validLs : Ls;
  const meanA = useValid ? sumValidA / validCount : sumA / total;
  const meanB = useValid ? sumValidB / validCount : sumB / total;
  const stdAb = Math.max(stdOf(evalAs, meanA), stdOf(evalBs, meanB));
  const medianL = medianOf(evalLs);
  const centerA = medianOf(evalAs);
  const centerB = medianOf(evalBs);
  const centerU = unwrapHue(labHue(centerA, centerB));
  const liveIndex = indexContinuous(centerU, calibration.ladder);

  const uniform = stdAb <= maxStdAb;
  const brightEnough = medianL >= lMin;
  const passed = hasColor && uniform && brightEnough;

  const shift = prevCenterAb
    ? Math.hypot(centerA - prevCenterAb.a, centerB - prevCenterAb.b)
    : 999;
  const stable = passed && shift <= 6.0;

  let reason = null;
  if (!brightEnough) reason = "too_dark";
  else if (!hasColor) reason = anyChromaCount / total >= 0.25 ? "out_of_domain" : "no_paper";
  else if (!uniform) reason = "not_uniform";

  return {
    passed,
    stable,
    reason,
    validRatio,
    stdAb,
    medianL,
    centerAb: { a: centerA, b: centerB },
    liveIndex,
  };
}

/** Memilih satu frame yang paling dekat dengan median (a*, b*) dari kumpulan 5 frame stabil. */
export function selectMedianFrame(frames) {
  if (!frames || !frames.length) return null;
  if (frames.length === 1) return frames[0];
  const medA = medianOf(frames.map((f) => f.centerAb.a));
  const medB = medianOf(frames.map((f) => f.centerAb.b));
  let best = frames[0];
  let bestDist = Infinity;
  for (const f of frames) {
    const d = Math.hypot(f.centerAb.a - medA, f.centerAb.b - medB);
    if (d < bestDist) {
      bestDist = d;
      best = f;
    }
  }
  return best;
}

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

/** Mengambil frame penuh video ke canvas dan File JPEG untuk dikirim ke POST /api/scan. */
export function captureVideoFrame(video, { maxDim = 1280, quality = 0.88 } = {}) {
  const vw = video.videoWidth;
  const vh = video.videoHeight;
  const { width, height } = fitDimensions(vw, vh, maxDim);
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  canvas.getContext("2d").drawImage(video, 0, 0, width, height);
  return { canvas, width, height, quality };
}

export function canvasToJpegFile(canvas, filename = `scan-${Date.now()}.jpg`, quality = 0.88) {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (!blob) reject(new Error("Gagal mengonversi frame ke JPEG."));
        else resolve(new File([blob], filename, { type: "image/jpeg" }));
      },
      "image/jpeg",
      quality
    );
  });
}

/** Membuat thumbnail 192 px dari crop paper_box (§2.6). */
export function makeThumbnailFromSource(source, cropRect, maxSize = 192) {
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
  return canvas.toDataURL("image/jpeg", 0.8);
}

/** Mengambil sampel kecil (48x48) dari area kotak viewfinder pada video. */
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
