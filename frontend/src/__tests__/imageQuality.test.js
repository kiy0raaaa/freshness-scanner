import { describe, expect, it } from "vitest";
import { evaluateTahapF } from "../utils/imageQuality";

const CALIBRATION = {
  ladder: { 1: 108.0, 2: 140.4, 3: 275.2, 4: 313.1, 5: 369.4 },
  thresholds: {
    c_min: 10.0,
    max_std_ab: 28.0,
    L_min: 20.0,
  },
};

function makePixels(r, g, b, count = 48 * 48) {
  const arr = new Uint8ClampedArray(count * 4);
  for (let i = 0; i < count; i++) {
    arr[i * 4] = r;
    arr[i * 4 + 1] = g;
    arr[i * 4 + 2] = b;
    arr[i * 4 + 3] = 255;
  }
  return arr;
}

describe("evaluateTahapF domain 360 derajat hue", () => {
  it("menolak kertas hitam dan kertas abu-abu (di luar domain)", () => {
    const black = evaluateTahapF(makePixels(15, 15, 15), CALIBRATION);
    expect(black.passed).toBe(false);
    expect(black.reason).toBe("too_dark");

    const gray = evaluateTahapF(makePixels(140, 140, 140), CALIBRATION);
    expect(gray.passed).toBe(false);
    expect(gray.reason).toBe("no_paper");
  });

  it("menerima kertas ungu-magenta dengan hue tidak merata (360 derajat hue)", () => {
    const pixels = new Uint8ClampedArray(48 * 48 * 4);
    for (let i = 0; i < 48 * 48; i++) {
      // Campuran piksel ungu-magenta (h ~ 341 deg) dan sedikit kemerahan (h ~ 355 deg)
      const even = i % 2 === 0;
      pixels[i * 4] = even ? 137 : 150;
      pixels[i * 4 + 1] = even ? 89 : 82;
      pixels[i * 4 + 2] = even ? 118 : 108;
      pixels[i * 4 + 3] = 255;
    }
    const res = evaluateTahapF(pixels, CALIBRATION);
    expect(res.passed).toBe(true);
    expect(res.reason).toBeNull();
  });

  it("menerima warna merah-jingga (h ~ 47 deg) dalam domain 360 derajat hue", () => {
    const orangeRed = evaluateTahapF(makePixels(205, 95, 55), CALIBRATION);
    expect(orangeRed.passed).toBe(true);
  });
});
