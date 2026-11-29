// src/__tests__/app.test.jsx
// Pengujian komponen utama Frontend: alur pindai menggantikan hasil lama, swatch warna terukur,
// penyimpanan pengaturan ke localStorage, dan carousel jeda saat hover/reduce-motion.

import "@testing-library/jest-dom/vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import App from "../App";
import CarouselSection from "../components/CarouselSection";
import ResultCard from "../components/ResultCard";
import * as scanApi from "../api/scanApi";
import * as imageQuality from "../utils/imageQuality";

beforeEach(() => {
  localStorage.clear();
  vi.restoreAllMocks();
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("ResultCard warna terdeteksi vs referensi", () => {
  it("menampilkan warna terukur di swatch utama dan warna referensi di swatch kedua", () => {
    render(
      <ResultCard
        data={{
          skala: 3,
          label: "Kualitas Menurun",
          color_code: "#D81B60",
          detected_color: { hex: "#D81B60", rgb: [216, 27, 96], hsv: [170, 223, 216], name: "merah muda" },
          reference_color: { hex: "#1E88E5", rgb: [30, 136, 229], hsv: [104, 221, 229], name: "biru", source: "dataset" },
          description: "Tes",
          action_recommendation: "Segera olah.",
          hue_val: 170.0,
          confidence: 0.85,
          paper_found: true,
        }}
      />
    );

    const detected = screen.getByTestId("detected-swatch");
    const reference = screen.getByTestId("reference-swatch");
    expect(detected).toHaveStyle({ backgroundColor: "rgb(216, 27, 96)" });
    expect(reference).toHaveStyle({ backgroundColor: "rgb(30, 136, 229)" });
  });
});

describe("Alur scan satu aksi menggantikan hasil sebelumnya", () => {
  it("scan berikutnya langsung menggantikan hasil lama dan tersimpan ke riwayat", async () => {
    vi.spyOn(scanApi, "checkHealth").mockResolvedValue({ status: "ok", model_loaded: true, model_version: "baseline" });
    vi.spyOn(scanApi, "getDatasetSamples").mockResolvedValue({ 1: [], 2: [], 3: [], 4: [], 5: [] });

    vi.spyOn(imageQuality, "prepareImageForUpload").mockResolvedValue({
      file: new File(["a"], "foto.jpg", { type: "image/jpeg" }),
      previewUrl: "data:image/jpeg;base64,abc",
      width: 300,
      height: 300,
      canvas: null,
    });
    vi.spyOn(imageQuality, "makeThumbnailFromSource").mockReturnValue("data:image/jpeg;base64,thumb");

    const scanSpy = vi
      .spyOn(scanApi, "scanImage")
      .mockResolvedValueOnce({
        skala: 5,
        label: "Segar (Fresh)",
        color_code: "#D81B60",
        detected_color: { hex: "#D81B60", name: "merah muda", rgb: [216, 27, 96], hsv: [170, 220, 216] },
        reference_color: { hex: "#D81B60", name: "merah muda", source: "dataset" },
        action_recommendation: "Aman dikonsumsi.",
        description: "Segar.",
        hue_val: 170,
        confidence: 0.92,
        paper_found: true,
      })
      .mockResolvedValueOnce({
        skala: 2,
        label: "Basi",
        color_code: "#00897B",
        detected_color: { hex: "#00897B", name: "toska", rgb: [0, 137, 123], hsv: [87, 255, 137] },
        reference_color: { hex: "#00897B", name: "toska", source: "dataset" },
        action_recommendation: "Sebaiknya tidak dikonsumsi.",
        description: "Basi.",
        hue_val: 87,
        confidence: 0.88,
        paper_found: true,
      });

    const { container } = render(<App />);
    const galleryInput = container.querySelectorAll('input[type="file"]')[1];

    // Scan pertama langsung berjalan tanpa klik Analisis tambahan
    fireEvent.change(galleryInput, {
      target: { files: [new File(["x"], "sampel1.jpg", { type: "image/jpeg" })] },
    });

    await waitFor(() => expect(screen.getByText("Segar (Fresh)")).toBeInTheDocument());
    expect(screen.getByTestId("detected-swatch")).toHaveStyle({ backgroundColor: "rgb(216, 27, 96)" });

    // Scan kedua langsung menggantikan hasil pertama
    fireEvent.change(galleryInput, {
      target: { files: [new File(["y"], "sampel2.jpg", { type: "image/jpeg" })] },
    });

    await waitFor(() => expect(screen.getByText("Basi")).toBeInTheDocument());
    expect(screen.queryByText("Segar (Fresh)")).not.toBeInTheDocument();
    expect(screen.getByTestId("detected-swatch")).toHaveStyle({ backgroundColor: "rgb(0, 137, 123)" });
    expect(scanSpy).toHaveBeenCalledTimes(2);

    // Keduanya tersimpan otomatis ke Riwayat
    const history = JSON.parse(localStorage.getItem("freshness-history-v1") || "[]");
    expect(history).toHaveLength(2);
    expect(history[0].skala).toBe(2);
    expect(history[1].skala).toBe(5);
  });
});

describe("Pengaturan tersimpan di localStorage", () => {
  it("menyimpan tema, mode getaran, pindai otomatis, dan URL server", async () => {
    vi.spyOn(scanApi, "checkHealth").mockResolvedValue({ status: "ok", model_loaded: true, model_version: "baseline" });
    vi.spyOn(scanApi, "getDatasetSamples").mockResolvedValue({ 1: [], 2: [], 3: [], 4: [], 5: [] });

    render(<App />);
    fireEvent.click(screen.getAllByText("Pengaturan")[0]);

    const themeSelect = await screen.findByLabelText("Tema");
    fireEvent.change(themeSelect, { target: { value: "dark" } });

    const vibrateSelect = screen.getByLabelText("Mode getaran");
    fireEvent.change(vibrateSelect, { target: { value: "all" } });

    const autoToggle = screen.getByLabelText("Pindai otomatis");
    fireEvent.click(autoToggle);

    const saved = JSON.parse(localStorage.getItem("freshscan-settings-v1") || "{}");
    expect(saved.theme).toBe("dark");
    expect(saved.vibrateMode).toBe("all");
    expect(saved.autoScan).toBe(true);
    expect(document.documentElement.classList.contains("dark")).toBe(true);
  });
});

describe("Carousel jeda saat hover dan putar otomatis", () => {
  it("berhenti berputar saat mouse berada di atas carousel dan lanjut saat pergi", async () => {
    vi.useFakeTimers();
    vi.spyOn(scanApi, "getDatasetSamples").mockResolvedValue({ 1: [], 2: [], 3: [], 4: [], 5: [] });

    render(<CarouselSection settings={{ reduceMotion: false }} />);

    // Tunggu resolve promise fetchSamples
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });

    const headingInitial = screen.getByRole("heading", { level: 4 }).textContent;
    expect(headingInitial).toContain("Skala 5");

    // Hover menghentikan auto-rotate
    const carousel = screen.getByRole("region", { name: "Contoh spektrum kesegaran" });
    fireEvent.mouseEnter(carousel);
    act(() => {
      vi.advanceTimersByTime(5000);
    });
    expect(screen.getByRole("heading", { level: 4 }).textContent).toContain("Skala 5");

    // Saat mouse keluar, timer berjalan lagi dan berganti ke Skala 4
    fireEvent.mouseLeave(carousel);
    act(() => {
      vi.advanceTimersByTime(4200);
    });
    expect(screen.getByRole("heading", { level: 4 }).textContent).toContain("Skala 4");
  });
});

describe("Mode Pengembang (Dev Mode) & Layout Grid Hasil", () => {
  it("menyembunyikan tab Dataset dari user biasa dan menampilkannya saat Ctrl+Shift+D", async () => {
    vi.spyOn(scanApi, "checkHealth").mockResolvedValue({ status: "ok", model_loaded: true, model_version: "baseline" });
    vi.spyOn(scanApi, "getDatasetSamples").mockResolvedValue({ 1: [], 2: [], 3: [], 4: [], 5: [] });

    render(<App />);

    // Default: Dataset tersembunyi dari navbar desktop & mobile
    expect(screen.queryByRole("button", { name: /^Dataset$/i })).not.toBeInTheDocument();

    // Aktifkan Dev Mode via pintasan Ctrl+Shift+D
    fireEvent.keyDown(window, { key: "D", ctrlKey: true, shiftKey: true });
    expect(screen.getAllByRole("button", { name: /^Dataset$/i }).length).toBeGreaterThan(0);

    // Matikan lagi
    fireEvent.keyDown(window, { key: "D", ctrlKey: true, shiftKey: true });
    expect(screen.queryByRole("button", { name: /^Dataset$/i })).not.toBeInTheDocument();
  });

  it("section kiri foto terakhir tidak ikut memanjang ketika detail kanan dibuka", async () => {
    vi.spyOn(scanApi, "checkHealth").mockResolvedValue({ status: "ok", model_loaded: true, model_version: "baseline" });
    vi.spyOn(scanApi, "getDatasetSamples").mockResolvedValue({ 1: [], 2: [], 3: [], 4: [], 5: [] });
    vi.spyOn(imageQuality, "prepareImageForUpload").mockResolvedValue({
      file: new File(["a"], "foto.jpg", { type: "image/jpeg" }),
      previewUrl: "data:image/jpeg;base64,abc",
      width: 300,
      height: 300,
      canvas: null,
    });
    vi.spyOn(imageQuality, "makeThumbnailFromSource").mockReturnValue("data:image/jpeg;base64,thumb");
    vi.spyOn(scanApi, "scanImage").mockResolvedValue({
      skala: 4,
      label: "Cukup Segar",
      color_code: "#8A2BE2",
      detected_color: { hex: "#8A2BE2", name: "ungu", rgb: [138, 43, 226], hsv: [135, 206, 226] },
      reference_color: { hex: "#8A2BE2", name: "ungu", source: "bawaan" },
      action_recommendation: "Segera konsumsi.",
      description: "Terjadi perubahan awal ringan pada spektrum indikator.",
      hue_val: 153.33,
      confidence: 0.48,
      probabilities: { "5": 0, "4": 0.48, "3": 0.16, "2": 0.36, "1": 0.01 },
      paper_found: true,
    });

    const { container } = render(<App />);
    const galleryInput = container.querySelectorAll('input[type="file"]')[1];
    fireEvent.change(galleryInput, {
      target: { files: [new File(["x"], "sampel.jpg", { type: "image/jpeg" })] },
    });

    await waitFor(() => expect(screen.getByText("Cukup Segar")).toBeInTheDocument());

    const leftSection = screen.getByRole("region", { name: "Foto terakhir yang dipindai" });
    const leftCard = leftSection.firstElementChild;
    expect(leftSection.parentElement.className).toContain("md:items-start");
    expect(leftCard.className).not.toContain("h-full");
    expect(leftCard.className).not.toContain("justify-between");
  });
});
