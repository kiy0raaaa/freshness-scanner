// src/utils/barcodeScanner.js
// Decoder barcode tahan-cetak: fast path via ZXing BrowserMultiFormatReader,
// dengan fallback decoder 1D Code 128 adaptif sub-piksel yang tahan terhadap
// pencahayaan tidak merata, bayangan tepi, dan quiet zone cetak yang sempit.

const CODE128_PATTERNS = [
  "212222", "222122", "222221", "121223", "121322", "131222", "122213", "122312",
  "132212", "221213", "221312", "231212", "112232", "122132", "122231", "113222",
  "123122", "123221", "223211", "221132", "221231", "213212", "223112", "312131",
  "311222", "321122", "321221", "312212", "322112", "322211", "212123", "212321",
  "232121", "111323", "131123", "131321", "112313", "132113", "132311", "211313",
  "231113", "231311", "112133", "112331", "132131", "113123", "113321", "133121",
  "313121", "211331", "231131", "213113", "213311", "213131", "311123", "311321",
  "331121", "312113", "312311", "332111", "314111", "221411", "431111", "111224",
  "111422", "121124", "121421", "141122", "141221", "112214", "112412", "122114",
  "122411", "142112", "142211", "241211", "221114", "413111", "241112", "134111",
  "111242", "121142", "121241", "114212", "124112", "124211", "411212", "421112",
  "421211", "212141", "214121", "412121", "111143", "111341", "131141", "114113",
  "114311", "411113", "411311", "113141", "114131", "311141", "411131",
  "211412", // 103: Start A
  "211214", // 104: Start B
  "211232", // 105: Start C
  "2331112", // 106: Stop
].map((s) => s.split("").map(Number));

const ADAPTIVE_BIASES = [0, 3, -3, 6, -6, 10, -10];

function matchCode128Pattern(runs, idx, isStop = false) {
  const len = isStop ? 7 : 6;
  if (idx + len > runs.length) return -1;
  let total = 0;
  for (let i = 0; i < len; i++) total += runs[idx + i];
  const expectedSum = isStop ? 13 : 11;
  if (total < expectedSum * 0.7) return -1;
  const unit = total / expectedSum;
  const maxVar = unit * 0.65;

  if (isStop) {
    const p = CODE128_PATTERNS[106];
    let err = 0;
    for (let i = 0; i < 7; i++) {
      const d = Math.abs(runs[idx + i] - p[i] * unit);
      if (d > maxVar) return -1;
      err += d;
    }
    return err / total < 0.28 ? 106 : -1;
  }

  let bestCode = -1;
  let bestErr = total * 0.28;
  for (let c = 0; c <= 105; c++) {
    const p = CODE128_PATTERNS[c];
    let err = 0;
    let ok = true;
    for (let i = 0; i < 6; i++) {
      const d = Math.abs(runs[idx + i] - p[i] * unit);
      if (d > maxVar) {
        ok = false;
        break;
      }
      err += d;
    }
    if (ok && err < bestErr) {
      bestErr = err;
      bestCode = c;
    }
  }
  return bestCode;
}

function decodeCode128Runs(runs, startsBlack) {
  const firstBarIdx = startsBlack ? 0 : 1;
  for (let i = firstBarIdx; i + 18 < runs.length; i += 2) {
    const startCode = matchCode128Pattern(runs, i, false);
    if (startCode < 103 || startCode > 105) continue;

    const codes = [startCode];
    let pos = i + 6;
    let foundStop = false;
    while (pos + 6 < runs.length) {
      if (matchCode128Pattern(runs, pos, true) === 106) {
        foundStop = true;
        break;
      }
      const c = matchCode128Pattern(runs, pos, false);
      if (c < 0 || c >= 103) break;
      codes.push(c);
      pos += 6;
    }
    if (!foundStop || codes.length < 3) continue;

    const check = codes[codes.length - 1];
    const data = codes.slice(1, -1);
    let sum = codes[0];
    for (let k = 0; k < data.length; k++) sum += (k + 1) * data[k];
    if (sum % 103 !== check) continue;

    let set = startCode === 103 ? "A" : startCode === 104 ? "B" : "C";
    let out = "";
    let valid = true;
    for (let k = 0; k < data.length; k++) {
      const c = data[k];
      if (set === "B") {
        if (c <= 94) out += String.fromCharCode(c + 32);
        else if (c === 99) set = "C";
        else if (c === 101) set = "A";
        else if (c !== 100 && c !== 98) {
          valid = false;
          break;
        }
      } else if (set === "A") {
        if (c <= 63) out += String.fromCharCode(c + 32);
        else if (c <= 95) out += String.fromCharCode(c - 64);
        else if (c === 99) set = "C";
        else if (c === 100) set = "B";
      } else {
        if (c <= 99) out += String(c).padStart(2, "0");
        else if (c === 100) set = "B";
        else if (c === 101) set = "A";
      }
    }
    if (valid && out.length > 0) return out;
  }
  return null;
}

function scan1DLine(lineBuf, length, prefix, diffBuf, halfWin) {
  prefix[0] = 0;
  for (let i = 0; i < length; i++) {
    prefix[i + 1] = prefix[i] + lineBuf[i];
  }

  for (let b = 0; b < ADAPTIVE_BIASES.length; b++) {
    const bias = ADAPTIVE_BIASES[b];
    for (let i = 0; i < length; i++) {
      const i0 = Math.max(0, i - halfWin);
      const i1 = Math.min(length - 1, i + halfWin);
      const mean = (prefix[i1 + 1] - prefix[i0]) / (i1 - i0 + 1);
      diffBuf[i] = lineBuf[i] - (mean - bias);
    }

    const runs = [];
    let prevEdge = 0;
    let curBlack = diffBuf[0] < 0;
    const startsBlack = curBlack;
    for (let i = 1; i < length; i++) {
      const isBlack = diffBuf[i] < 0;
      if (isBlack !== curBlack) {
        const d0 = diffBuf[i - 1];
        const d1 = diffBuf[i];
        const denom = d0 - d1;
        const t = denom !== 0 ? d0 / denom : 0.5;
        const edge = i - 1 + Math.max(0, Math.min(1, t));
        runs.push(edge - prevEdge);
        prevEdge = edge;
        curBlack = isBlack;
      }
    }
    runs.push(length - prevEdge);

    const fwd = decodeCode128Runs(runs, startsBlack);
    if (fwd) return fwd;

    const revRuns = runs.slice().reverse();
    const endsBlack = runs.length % 2 === 1 ? startsBlack : !startsBlack;
    const rev = decodeCode128Runs(revRuns, endsBlack);
    if (rev) return rev;
  }
  return null;
}

/**
 * Decode Code 128 langsung dari buffer grayscale (Uint8Array) dengan thresholding
 * lokal adaptif dan interpolasi tepi sub-piksel.
 */
export function decodeCode128FromGray(gray, w, h) {
  if (!gray || w < 32 || h < 16) return null;

  const hPrefix = new Float64Array(w + 1);
  const hLine = new Float32Array(w);
  const hDiff = new Float32Array(w);
  const hHalfWin = Math.max(8, Math.round(w / 45));

  for (let frac = 0.08; frac <= 0.95; frac += 0.03) {
    const yc = Math.floor(h * frac);
    const y0 = Math.max(0, yc - 2);
    const y1 = Math.min(h - 1, yc + 2);
    const rows = y1 - y0 + 1;
    for (let x = 0; x < w; x++) {
      let s = 0;
      for (let y = y0; y <= y1; y++) s += gray[y * w + x];
      hLine[x] = s / rows;
    }
    const found = scan1DLine(hLine, w, hPrefix, hDiff, hHalfWin);
    if (found) return found;

    // Upsampling 2x untuk barcode beresolusi rendah (1X < 2 px, seperti di kamera HP/webcam)
    if (w < 1000) {
      const w2 = w * 2 - 1;
      const hLine2 = new Float32Array(w2);
      for (let x = 0; x < w - 1; x++) {
        hLine2[2 * x] = hLine[x];
        hLine2[2 * x + 1] = 0.5 * (hLine[x] + hLine[x + 1]);
      }
      hLine2[w2 - 1] = hLine[w - 1];
      const prefix2 = new Float64Array(w2 + 1);
      const diff2 = new Float32Array(w2);
      const found2 = scan1DLine(hLine2, w2, prefix2, diff2, hHalfWin * 2);
      if (found2) return found2;
    }
  }

  // Fallback orientasi vertikal (90 derajat)
  const vPrefix = new Float64Array(h + 1);
  const vLine = new Float32Array(h);
  const vDiff = new Float32Array(h);
  const vHalfWin = Math.max(8, Math.round(h / 45));

  for (let frac = 0.15; frac <= 0.85; frac += 0.1) {
    const xc = Math.floor(w * frac);
    const x0 = Math.max(0, xc - 2);
    const x1 = Math.min(w - 1, xc + 2);
    const cols = x1 - x0 + 1;
    for (let y = 0; y < h; y++) {
      let s = 0;
      for (let x = x0; x <= x1; x++) s += gray[y * w + x];
      vLine[y] = s / cols;
    }
    const found = scan1DLine(vLine, h, vPrefix, vDiff, vHalfWin);
    if (found) return found;
  }

  return null;
}

/**
 * Decode barcode dari canvas: coba ZXing lebih dulu (mendukung semua format),
 * lalu fallback ke decoder Code 128 adaptif sub-piksel bila ZXing gagal.
 */
export function decodeBarcodeFromCanvas(canvas, reader) {
  if (!canvas) return null;

  if (reader) {
    try {
      const res = reader.decodeFromCanvas(canvas);
      const code = res?.getText?.()?.trim();
      if (code) return code;
    } catch {
      // Lanjut ke fallback adaptif Code 128
    }
  }

  const w = canvas.width;
  const h = canvas.height;
  if (!w || !h || w < 32 || h < 16) return null;

  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) return null;
  const rgba = ctx.getImageData(0, 0, w, h).data;
  if (!rgba || !rgba.length) return null;

  const gray = new Uint8Array(w * h);
  let minL = 255;
  let maxL = 0;
  for (let i = 0, j = 0; i < rgba.length; i += 4, j++) {
    const l = (rgba[i] * 77 + rgba[i + 1] * 150 + rgba[i + 2] * 29) >> 8;
    gray[j] = l;
    if (l < minL) minL = l;
    if (l > maxL) maxL = l;
  }
  if (maxL - minL < 12) return null;

  return decodeCode128FromGray(gray, w, h);
}

/**
 * Deteksi keberadaan pola pita barcode 1D (deretan garis vertikal sejajar dengan kontras tinggi),
 * untuk kasus webcam/HP agak buram di mana string penuh gagal checksum, namun pita barcode nyata hadir.
 * Menolak kulit, rambut, wajah, baju polos, dan teks biasa.
 */
export function hasBarcodePatternFromGray(gray, w, h) {
  if (!gray || w < 64 || h < 32) return false;

  let bestBand = 0;
  let bandLen = 0;
  for (let y = 4; y < h - 4; y += 2) {
    const rowOff = y * w;
    const row3Off = (y + 3) * w;
    let sumGx = 0;
    let sumGy = 0;
    let peaks = 0;
    let sum0 = 0;
    let sum3 = 0;

    for (let x = 0; x < w; x++) {
      sum0 += gray[rowOff + x];
      sum3 += gray[row3Off + x];
      if (x < w - 1) {
        const dx = Math.abs(gray[rowOff + x + 1] - gray[rowOff + x]);
        sumGx += dx;
        if (dx > 10) peaks++;
      }
      sumGy += Math.abs(gray[(y + 1) * w + x] - gray[rowOff + x]);
    }

    const meanGx = sumGx / Math.max(1, w - 1);
    const meanGy = sumGy / w;
    if (peaks < 42 || meanGx <= 1.8 * Math.max(meanGy, 0.5)) {
      bandLen = 0;
      continue;
    }

    const mean0 = sum0 / w;
    const mean3 = sum3 / w;
    let dot = 0;
    let n0 = 0;
    let n3 = 0;
    for (let x = 0; x < w; x++) {
      const a = gray[rowOff + x] - mean0;
      const b = gray[row3Off + x] - mean3;
      dot += a * b;
      n0 += a * a;
      n3 += b * b;
    }
    const corr = dot / (Math.sqrt(n0 * n3) + 1e-6);
    if (corr >= 0.78) {
      bandLen++;
      if (bandLen > bestBand) bestBand = bandLen;
    } else {
      bandLen = 0;
    }
  }
  return bestBand >= 8;
}

export function hasBarcodePatternFromCanvas(canvas) {
  if (!canvas) return false;
  const w = canvas.width;
  const h = canvas.height;
  if (!w || !h || w < 64 || h < 32) return false;
  const ctx = canvas.getContext?.("2d", { willReadFrequently: true });
  if (!ctx) return false;
  const rgba = ctx.getImageData(0, 0, w, h).data;
  if (!rgba || !rgba.length) return false;
  const gray = new Uint8Array(w * h);
  for (let i = 0, j = 0; i < rgba.length; i += 4, j++) {
    gray[j] = (rgba[i] * 77 + rgba[i + 1] * 150 + rgba[i + 2] * 29) >> 8;
  }
  return hasBarcodePatternFromGray(gray, w, h);
}
