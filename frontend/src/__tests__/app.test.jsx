// src/__tests__/app.test.jsx
// Pengujian Frontend janganBasi! (Fase 3 & 4): gerbang CIELAB Tahap F, re-arm,
// kontrak ScanPage/ResultCard/HistPage (§2.6), Settings 4 tombol (§2.3), dan 5 tab tanpa Dev Mode.

import "@testing-library/jest-dom/vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { BrowserMultiFormatReader } from "@zxing/browser";
import App from "../App";
import HistPage from "../components/HistPage";
import ResultCard from "../components/ResultCard";
import ScanPage from "../components/ScanPage";
import { emojiOf, safetyOf, sisaWaktuOf } from "../constants/scale";
import * as scanApi from "../api/scanApi";
import * as imageQuality from "../utils/imageQuality";

const CALIBRATION = {
  version: "2026-12-12",
  source: "default-literature",
  ladder: { 1: 140.4, 2: 182.3, 3: 275.2, 4: 313.1, 5: 369.4 },
  boundaries: { "1|2": 161.35, "2|3": 228.75, "3|4": 294.15, "4|5": 341.25 },
  classes: {
    5: { skala: 5, label: "Segar", source: "default-literature" },
    4: { skala: 4, label: "Cukup Segar", source: "default-literature" },
    3: { skala: 3, label: "Kualitas Menurun", source: "default-literature" },
    2: { skala: 2, label: "Basi", source: "default-literature" },
    1: { skala: 1, label: "Tidak Layak Konsumsi", source: "default-literature" },
  },
  thresholds: {
    c_min: 30.0,
    dab_max: 24.0,
    max_std_ab: 9.0,
    L_min: 30.0,
    stable_frames: 5,
    rearm_missing_s: 1.5,
    rearm_index_delta: 0.5,
  },
  sisa_waktu_jam: null,
};

const HEALTH = {
  status: "ok",
  calibration_loaded: true,
  calibration_source: "default-literature",
  calibration_version: "2026-12-12",
};

function makeSolidPixels(r, g, b, count = 48 * 48) {
  const arr = new Uint8ClampedArray(count * 4);
  for (let i = 0; i < arr.length; i += 4) {
    arr[i] = r;
    arr[i + 1] = g;
    arr[i + 2] = b;
    arr[i + 3] = 255;
  }
  return arr;
}

function mockCameraStream() {
  const track = { stop: vi.fn() };
  const stream = { getTracks: () => [track] };
  Object.defineProperty(window, "isSecureContext", { value: true, configurable: true });
  Object.defineProperty(navigator, "mediaDevices", {
    value: {
      getUserMedia: vi.fn().mockResolvedValue(stream),
    },
    configurable: true,
  });
  vi.spyOn(HTMLMediaElement.prototype, "play").mockImplementation(function playMock() {
    Object.defineProperty(this, "videoWidth", { value: 640, configurable: true });
    Object.defineProperty(this, "videoHeight", { value: 480, configurable: true });
    return Promise.resolve();
  });
  return { stream, track };
}

beforeEach(() => {
  localStorage.clear();
  vi.restoreAllMocks();
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("Tahap F CIELAB gate (evaluateTahapF & selectMedianFrame)", () => {
  it("meloloskan 5 warna kertas antosianin dan menolak kulit Monk/kardus/gelap/tidak seragam", () => {
    const palette = [
      [216, 27, 96],
      [138, 43, 226],
      [30, 136, 229],
      [0, 137, 123],
      [46, 125, 50],
    ];
    for (const [r, g, b] of palette) {
      const px = makeSolidPixels(r, g, b);
      const first = imageQuality.evaluateTahapF(px, CALIBRATION, null);
      expect(first.passed).toBe(true);
      const second = imageQuality.evaluateTahapF(px, CALIBRATION, first.centerAb);
      expect(second.passed).toBe(true);
      expect(second.stable).toBe(true);
    }

    // Kulit Monk terang, sedang, gelap + kardus + dinding + gelap + kuning luar tangga
    const negatives = [
      [246, 236, 228],
      [215, 184, 142],
      [58, 49, 36],
      [180, 145, 115],
      [200, 200, 200],
      [255, 215, 0],
      [25, 5, 10],
    ];
    for (const [r, g, b] of negatives) {
      const res = imageQuality.evaluateTahapF(makeSolidPixels(r, g, b), CALIBRATION, null);
      expect(res.passed).toBe(false);
    }

    // Tidak seragam (separuh pink, separuh hijau) -> ditolak
    const split = makeSolidPixels(216, 27, 96);
    for (let i = split.length / 2; i < split.length; i += 4) {
      split[i] = 46;
      split[i + 1] = 125;
      split[i + 2] = 50;
    }
    expect(imageQuality.evaluateTahapF(split, CALIBRATION, null).passed).toBe(false);
    expect(imageQuality.evaluateTahapF(makeSolidPixels(216, 27, 96), null, null).passed).toBe(false);
  });

  it("selectMedianFrame memilih frame terdekat dari median (a*, b*)", () => {
    const picked = imageQuality.selectMedianFrame([
      { id: 1, centerAb: { a: 70, b: 10 } },
      { id: 2, centerAb: { a: 72, b: 12 } },
      { id: 3, centerAb: { a: 71, b: 11 } },
      { id: 4, centerAb: { a: 60, b: 25 } },
      { id: 5, centerAb: { a: 80, b: -5 } },
    ]);
    expect(picked.id).toBe(3);
  });
});

describe("Pemetaan UI §2.6 (ResultCard, HistPage, emoji, sisa waktu jujur)", () => {
  it("memakai emoji 🟡 untuk skala 1 (bukan ⚫) dan menampilkan '—' tanpa data CSV", () => {
    expect(emojiOf(5)).toBe("🔴");
    expect(emojiOf(4)).toBe("🟣");
    expect(emojiOf(3)).toBe("🔵");
    expect(emojiOf(2)).toBe("🟢");
    expect(emojiOf(1)).toBe("🟡");

    expect(safetyOf(5)).toBe("✅ Aman");
    expect(safetyOf(4)).toBe("✅ Aman");
    expect(safetyOf(3)).toBe("⚠️ Segera olah");
    expect(safetyOf(2)).toBe("⛔ Tidak layak");
    expect(safetyOf(1)).toBe("⛔ Tidak layak");

    expect(sisaWaktuOf(5, CALIBRATION)).toBe("—");

    const csvCal = {
      ...CALIBRATION,
      source: "csv:uji.csv",
      classes: {
        ...CALIBRATION.classes,
        5: { skala: 5, label: "Segar", source: "csv" },
      },
      sisa_waktu_jam: { Segar: { 4: 96, 25: 25 } },
    };
    expect(sisaWaktuOf(5, csvCal)).toBe("4 hari (4 °C)");
  });

  it("ResultCard dan HistPage memetakan nama warna kertas, keamanan, dan sisa waktu sesuai §2.6", () => {
    const { container } = render(
      <>
        <ResultCard
          calibration={CALIBRATION}
          data={{
            accepted: true,
            skala: 5,
            label: "Segar",
            color: { name: "merah muda", hex: "#D81B60" },
          }}
        />
        <HistPage
          items={[
            {
              id: "h1",
              time: "2026-12-13T08:00:00.000Z",
              skala: 1,
              color: { name: "hijau" },
              safetyShort: "tidak layak",
              sisaWaktu: "—",
            },
          ]}
        />
      </>
    );

    expect(container).toHaveTextContent("Estimasi dari warna kertas");
    expect(container).toHaveTextContent("Kertas merah muda");
    expect(container).toHaveTextContent("✅ Aman (skala 5/5)");
    expect(container).toHaveTextContent("Kertas hijau");
    expect(container).toHaveTextContent("tidak layak, sisa waktu: —");
    expect(container).toHaveTextContent("🟡");
  });
});

describe("Alur Scan otomatis, penolakan tanpa riwayat, dan re-arm (§5.2 & §7)", () => {
  it("menolak hasil accepted=false tanpa menyimpan riwayat, dan menerapkan re-arm pada objek sama", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    mockCameraStream();

    const fakeCanvas = document.createElement("canvas");
    vi.spyOn(BrowserMultiFormatReader.prototype, "decodeFromCanvas").mockReturnValue({
      getText: () => "BATCH-001",
    });
    vi.spyOn(imageQuality, "sampleVideoRegion").mockReturnValue(makeSolidPixels(216, 27, 96));
    vi.spyOn(imageQuality, "captureVideoFrame").mockReturnValue({
      canvas: fakeCanvas,
      width: 640,
      height: 480,
    });
    vi.spyOn(imageQuality, "canvasToJpegFile").mockResolvedValue(
      new File(["x"], "frame.jpg", { type: "image/jpeg" })
    );
    vi.spyOn(imageQuality, "makeThumbnailFromSource").mockReturnValue("data:image/jpeg;base64,thumb");

    // 1) Pertama ditolak backend (wajah/non-indikator) -> 2) Diterima skala 5 -> 3) Kertas baru skala 2
    const scanSpy = vi
      .spyOn(scanApi, "scanImage")
      .mockResolvedValueOnce({ accepted: false, reason: "face" })
      .mockResolvedValueOnce({
        accepted: true,
        reason: null,
        skala: 5,
        label: "Segar",
        index: 4.95,
        color: { name: "merah muda", hex: "#D81B60" },
        paper_box: { x: 0.3, y: 0.3, w: 0.4, h: 0.4 },
      })
      .mockResolvedValueOnce({
        accepted: true,
        reason: null,
        skala: 2,
        label: "Basi",
        index: 2.0,
        color: { name: "toska", hex: "#00897B" },
        paper_box: { x: 0.3, y: 0.3, w: 0.4, h: 0.4 },
      });

    const onSave = vi.fn();
    render(
      <ScanPage
        active={true}
        calibration={CALIBRATION}
        serverStatus="online"
        onSaveHistory={onSave}
      />
    );

    // Pastikan kamera belakang diminta
    await waitFor(() => expect(navigator.mediaDevices.getUserMedia).toHaveBeenCalled());
    const camArgs = navigator.mediaDevices.getUserMedia.mock.calls[0][0];
    expect(camArgs.video.facingMode).toEqual({ ideal: "environment" });

    // Tunggu 5 frame stabil -> scan ke-1 (ditolak)
    await act(async () => {
      vi.advanceTimersByTime(1200);
    });
    await waitFor(() => expect(scanSpy).toHaveBeenCalledTimes(1));
    expect(onSave).not.toHaveBeenCalled();
    expect(document.getElementById("status")).toHaveTextContent("Arahkan produk ke kamera");

    // Lewati cooldown 700ms + 5 frame stabil -> scan ke-2 (diterima skala 5)
    await act(async () => {
      vi.advanceTimersByTime(2200);
    });
    await waitFor(() => expect(scanSpy).toHaveBeenCalledTimes(2));
    expect(onSave).toHaveBeenCalledTimes(1);
    expect(document.getElementById("status")).toHaveTextContent(
      "Tersimpan. Siapkan produk berikutnya"
    );

    // Kertas yang sama tetap di tempat selama 2 detik -> TIDAK boleh scan ulang (re-arm)
    await act(async () => {
      vi.advanceTimersByTime(2200);
    });
    expect(scanSpy).toHaveBeenCalledTimes(2);

    // Ganti kertas ke warna skala 2 (perubahan indeks >= 0.5) -> langsung re-arm & pindai
    imageQuality.sampleVideoRegion.mockReturnValue(makeSolidPixels(0, 137, 123));
    await act(async () => {
      vi.advanceTimersByTime(1400);
    });
    await waitFor(() => expect(scanSpy).toHaveBeenCalledTimes(3));
    expect(onSave).toHaveBeenCalledTimes(2);
  });

  it("menampilkan 'Izin kamera ditolak' bila izin kamera browser ditolak", async () => {
    Object.defineProperty(window, "isSecureContext", { value: true, configurable: true });
    Object.defineProperty(navigator, "mediaDevices", {
      value: {
        getUserMedia: vi.fn().mockRejectedValue(
          Object.assign(new Error("Permission denied"), { name: "NotAllowedError" })
        ),
      },
      configurable: true,
    });

    render(<ScanPage active={true} calibration={CALIBRATION} serverStatus="online" />);
    await waitFor(() =>
      expect(document.getElementById("status")).toHaveTextContent("Izin kamera ditolak")
    );
  });

  it("tidak memindai warna (scan warna false) sebelum barcode terdeteksi", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    mockCameraStream();

    const fakeCanvas = document.createElement("canvas");
    vi.spyOn(BrowserMultiFormatReader.prototype, "decodeFromCanvas").mockImplementation(() => {
      throw new Error("No barcode");
    });
    vi.spyOn(imageQuality, "sampleVideoRegion").mockReturnValue(makeSolidPixels(216, 27, 96));
    vi.spyOn(imageQuality, "captureVideoFrame").mockReturnValue({
      canvas: fakeCanvas,
      width: 640,
      height: 480,
    });
    const scanSpy = vi.spyOn(scanApi, "scanImage");

    render(
      <ScanPage
        active={true}
        calibration={CALIBRATION}
        serverStatus="online"
        onSaveHistory={vi.fn()}
      />
    );

    await waitFor(() => expect(navigator.mediaDevices.getUserMedia).toHaveBeenCalled());
    await act(async () => {
      vi.advanceTimersByTime(1000);
    });

    expect(scanSpy).not.toHaveBeenCalled();
    expect(screen.getByRole("status")).toHaveAttribute("data-color-scan", "false");
  });
});

describe("Struktur 5 tab, Settings 4 tombol, tanpa Dev Mode (§2.2 & §2.3)", () => {
  it("hanya punya 5 tab, Ctrl+Shift+D tidak memunculkan Dataset, dan Settings punya 4 tombol", async () => {
    vi.spyOn(scanApi, "checkHealth").mockResolvedValue(HEALTH);
    vi.spyOn(scanApi, "getCalibration").mockResolvedValue(CALIBRATION);

    const { container } = render(<App />);

    // Tepat 5 tombol navigasi
    const navButtons = container.querySelectorAll(".bar nav button");
    expect(navButtons).toHaveLength(5);

    // Ctrl+Shift+D tidak boleh memunculkan Dataset
    fireEvent.keyDown(window, { key: "D", ctrlKey: true, shiftKey: true });
    expect(screen.queryByRole("button", { name: /^Dataset$/i })).not.toBeInTheDocument();

    // Buka Settings -> tepat 4 tombol
    fireEvent.click(screen.getByRole("button", { name: "Settings" }));
    const setButtons = container.querySelectorAll("#settings .set button");
    expect(setButtons).toHaveLength(4);
    expect([...setButtons].map((b) => b.textContent)).toEqual([
      "Mode terang",
      "Mode gelap",
      "Ikuti perangkat",
      "Hapus riwayat",
    ]);

    // Ubah tema ke gelap -> data-theme berubah & tersimpan
    fireEvent.click(screen.getByRole("button", { name: "Mode gelap" }));
    expect(document.documentElement.dataset.theme).toBe("dark");
    const saved = JSON.parse(localStorage.getItem("freshscan-settings-v1") || "{}");
    expect(saved.theme).toBe("dark");
  });
});
