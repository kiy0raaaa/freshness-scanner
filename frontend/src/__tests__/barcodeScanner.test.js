import { describe, expect, it, vi } from "vitest";
import { decodeBarcodeFromCanvas, decodeCode128FromGray } from "../utils/barcodeScanner";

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
  "211412", "211214", "211232", "2331112",
];

function renderCode128Gray(text, { modulePx = 2, quietPx = 2, darkBorderPx = 12, unevenLighting = true } = {}) {
  const codes = [104];
  let checksum = 104;
  for (let i = 0; i < text.length; i++) {
    const val = text.charCodeAt(i) - 32;
    codes.push(val);
    checksum += (i + 1) * val;
  }
  codes.push(checksum % 103);
  codes.push(106);

  const widths = [];
  for (const c of codes) {
    for (const ch of CODE128_PATTERNS[c]) widths.push(Number(ch) * modulePx);
  }
  const barcodeW = widths.reduce((a, b) => a + b, 0);
  const w = darkBorderPx * 2 + quietPx * 2 + barcodeW;
  const h = 120;
  const gray = new Uint8Array(w * h);

  // Isi latar belakang gelap (tepi wadah/meja) dan kertas putih dengan bayangan tak merata
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (x < darkBorderPx || x >= w - darkBorderPx || y < 30 || y >= 95) {
        gray[y * w + x] = 25;
      } else {
        const shade = unevenLighting ? 110 + Math.round((90 * x) / w) : 240;
        gray[y * w + x] = shade;
      }
    }
  }

  let cx = darkBorderPx + quietPx;
  let isBar = true;
  for (const bw of widths) {
    if (isBar) {
      for (let y = 36; y < 88; y++) {
        for (let x = cx; x < cx + bw; x++) {
          gray[y * w + x] = unevenLighting ? 40 + Math.round((30 * x) / w) : 10;
        }
      }
    }
    cx += bw;
    isBar = !isBar;
  }

  return { gray, w, h };
}

describe("barcodeScanner fallback adaptif Code 128", () => {
  it("membaca Code 128 dengan quiet zone sempit dan pencahayaan tidak merata", () => {
    const { gray, w, h } = renderCode128Gray("JB-SCAN-ANTOSIANIN", {
      modulePx: 2,
      quietPx: 2,
      darkBorderPx: 14,
      unevenLighting: true,
    });
    expect(decodeCode128FromGray(gray, w, h)).toBe("JB-SCAN-ANTOSIANIN");
  });

  it("membaca Code 128 yang terbalik 180 derajat", () => {
    const { gray, w, h } = renderCode128Gray("JB-SCAN-ANTOSIANIN");
    const flipped = new Uint8Array(w * h);
    for (let i = 0; i < gray.length; i++) {
      flipped[i] = gray[gray.length - 1 - i];
    }
    expect(decodeCode128FromGray(flipped, w, h)).toBe("JB-SCAN-ANTOSIANIN");
  });

  it("mengembalikan null pada gambar polos/kosong dan memanggil fallback bila ZXing gagal", () => {
    const blank = new Uint8Array(200 * 100).fill(200);
    expect(decodeCode128FromGray(blank, 200, 100)).toBeNull();

    const fakeReader = {
      decodeFromCanvas: vi.fn(() => {
        throw new Error("NotFound");
      }),
    };
    const fakeCanvas = document.createElement("canvas");
    expect(decodeBarcodeFromCanvas(fakeCanvas, fakeReader)).toBeNull();
    expect(fakeReader.decodeFromCanvas).toHaveBeenCalledTimes(1);
  });
});
