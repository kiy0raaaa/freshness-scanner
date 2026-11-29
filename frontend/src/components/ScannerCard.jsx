// src/components/ScannerPage.jsx
// Alur 3 langkah: (1) ambil foto -> (2) tandai kertas indikator -> (3) hasil.

import { useEffect, useState } from "react";
import { getErrorMessage, scanImage } from "../api/scanApi";
import { analyzeQuality, fileToImage, makeThumbnail } from "../utils/imageQuality";
import CropSelector from "./CropSelector";
import Icon from "./Icon";
import ResultCard from "./ResultCard";
import UploadArea from "./UploadArea";

const MAX_SIZE = 10 * 1024 * 1024; // 10 MB, sama dengan batas backend
const ALLOWED_TYPES = ["image/jpeg", "image/png"];
const DEFAULT_RECT = { x: 0.3, y: 0.3, w: 0.4, h: 0.4 };
const FOOD_SUGGESTIONS = ["Ayam", "Daging sapi", "Ikan", "Udang", "Cumi"];
const STEPS = ["Ambil foto", "Tandai indikator", "Hasil"];

export default function ScannerPage({ onSaveHistory, notify, serverStatus }) {
  const [phase, setPhase] = useState("pick"); // pick | adjust | result
  const [file, setFile] = useState(null);
  const [image, setImage] = useState(null); // { img, url }
  const [rect, setRect] = useState(DEFAULT_RECT);
  const [meta, setMeta] = useState({ name: "", food: "" });
  const [loading, setLoading] = useState(false);
  const [progress, setProgress] = useState(0);
  const [result, setResult] = useState(null);
  const [error, setError] = useState("");
  const [hints, setHints] = useState([]);

  // Bebaskan URL pratinjau saat foto diganti / halaman ditutup
  useEffect(() => {
    return () => {
      if (image?.url) URL.revokeObjectURL(image.url);
    };
  }, [image]);

  // Saran kualitas foto, dihitung ulang saat kotak digeser
  useEffect(() => {
    setHints(image ? analyzeQuality(image.img, rect) : []);
  }, [image, rect]);

  async function handleFileSelected(selected) {
    setError("");
    if (!ALLOWED_TYPES.includes(selected.type)) {
      setError("Format file harus JPEG atau PNG.");
      return;
    }
    if (selected.size > MAX_SIZE) {
      setError("Ukuran file melebihi 10 MB.");
      return;
    }
    try {
      const loaded = await fileToImage(selected);
      setFile(selected);
      setImage(loaded);
      setRect(DEFAULT_RECT);
      setResult(null);
      setPhase("adjust");
    } catch (err) {
      setError(err.message);
    }
  }

  async function handleAnalyze() {
    setLoading(true);
    setProgress(0);
    setError("");
    try {
      const data = await scanImage(file, rect, setProgress);
      setResult(data);
      setPhase("result");
      onSaveHistory({
        id: Date.now().toString(36) + Math.random().toString(36).slice(2, 7),
        time: new Date().toISOString(),
        name: meta.name.trim() || "Tanpa nama",
        food: meta.food.trim(),
        thumb: makeThumbnail(image.img, rect),
        skala: data.skala,
        label: data.label,
        confidence: data.confidence ?? null,
        hue_val: data.hue_val,
      });
      notify("Hasil disimpan ke riwayat");
    } catch (err) {
      setError(getErrorMessage(err));
    } finally {
      setLoading(false);
    }
  }

  function reset() {
    setPhase("pick");
    setFile(null);
    setImage(null);
    setResult(null);
    setError("");
    setMeta((m) => ({ ...m, name: "" }));
  }

  function handleCopy() {
    const text = [
      `Sampel: ${meta.name.trim() || "Tanpa nama"}${meta.food.trim() ? ` (${meta.food.trim()})` : ""}`,
      `Skala kesegaran: ${result.skala} dari 5 - ${result.label}`,
      `Rekomendasi: ${result.action_recommendation}`,
      typeof result.confidence === "number" ? `Keyakinan model: ${Math.round(result.confidence * 100)}%` : null,
      `Hue rata-rata: ${result.hue_val}`,
    ].filter(Boolean).join("\n");

    if (!navigator.clipboard) return notify("Salin tidak didukung di browser ini", "error");
    navigator.clipboard
      .writeText(text)
      .then(() => notify("Ringkasan disalin"))
      .catch(() => notify("Gagal menyalin", "error"));
  }

  const stepIndex = phase === "pick" ? 0 : phase === "adjust" ? 1 : 2;

  return (
    <div className="space-y-6">
      <Stepper current={stepIndex} />

      <div className="rounded-3xl bg-white p-5 shadow-lg sm:p-8 dark:bg-slate-900">
        {phase === "pick" && (
          <>
            <UploadArea onFileSelected={handleFileSelected} />
            {error && <Banner message={error} />}
          </>
        )}

        {phase === "adjust" && image && (
          <div className="grid gap-6 lg:grid-cols-5">
            <div className="lg:col-span-3">
              <div className="relative flex justify-center rounded-2xl bg-slate-100 p-3 dark:bg-slate-800">
                <CropSelector src={image.url} rect={rect} onChange={setRect} />
                {loading && (
                  <div className="absolute inset-0 z-10 flex flex-col items-center justify-center gap-3 rounded-2xl bg-white/85 backdrop-blur-sm dark:bg-slate-900/85">
                    <div role="status" aria-label="Memproses" className="h-10 w-10 animate-spin rounded-full border-4 border-slate-300 border-t-violet-600" />
                    <p className="text-sm font-medium text-slate-700 dark:text-slate-200">
                      {progress < 100 ? `Mengunggah foto... ${progress}%` : "Menganalisis warna indikator..."}
                    </p>
                    {progress < 100 && (
                      <div className="h-1.5 w-40 overflow-hidden rounded-full bg-slate-200 dark:bg-slate-700">
                        <div className="h-full bg-violet-600 transition-all" style={{ width: `${progress}%` }} />
                      </div>
                    )}
                  </div>
                )}
              </div>
              <p className="mt-2 text-center text-xs text-slate-500 dark:text-slate-400">
                Geser kotak dan tarik sudutnya sampai pas menutupi kertas indikator.
              </p>
            </div>

            <div className="space-y-4 lg:col-span-2">
              <div>
                <h2 className="flex items-center gap-2 text-lg font-bold text-slate-900 dark:text-slate-100">
                  <Icon name="crop" className="h-5 w-5 text-violet-600" />
                  Tandai kertas indikator
                </h2>
                <p className="mt-1 text-sm text-slate-600 dark:text-slate-300">
                  Foto berisi makanan dan wadahnya. Atur kotak agar hanya menutupi kertas antosianin, tanpa makanan atau tepi wadah.
                </p>
              </div>

              <div className="space-y-3">
                <label className="block text-sm">
                  <span className="font-medium text-slate-700 dark:text-slate-200">Nama sampel (opsional)</span>
                  <input
                    value={meta.name}
                    onChange={(e) => setMeta({ ...meta, name: e.target.value })}
                    placeholder="mis. Ayam hari ke-2"
                    className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-slate-900 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-100"
                  />
                </label>
                <label className="block text-sm">
                  <span className="font-medium text-slate-700 dark:text-slate-200">Jenis makanan (opsional)</span>
                  <input
                    list="food-suggestions"
                    value={meta.food}
                    onChange={(e) => setMeta({ ...meta, food: e.target.value })}
                    placeholder="mis. Ikan"
                    className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-slate-900 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-100"
                  />
                  <datalist id="food-suggestions">
                    {FOOD_SUGGESTIONS.map((f) => <option key={f} value={f} />)}
                  </datalist>
                </label>
              </div>

              <ul className="space-y-1.5">
                {hints.length === 0 ? (
                  <li className="flex items-start gap-2 text-xs text-emerald-600 dark:text-emerald-400">
                    <Icon name="check" className="mt-0.5 h-4 w-4 shrink-0" />
                    Pencahayaan pada area ini terlihat cukup baik.
                  </li>
                ) : (
                  hints.map((h) => (
                    <li key={h} className="flex items-start gap-2 text-xs text-amber-600 dark:text-amber-400">
                      <Icon name="alert" className="mt-0.5 h-4 w-4 shrink-0" />
                      {h}
                    </li>
                  ))
                )}
              </ul>

              {serverStatus === "offline" && (
                <Banner message="Server belum terhubung. Jalankan backend dulu (uvicorn main:app --reload), lalu klik indikator status di pojok atas." />
              )}
              {error && <Banner message={error} />}

              <div className="flex flex-col gap-3 sm:flex-row lg:flex-col xl:flex-row">
                <button
                  type="button"
                  onClick={handleAnalyze}
                  disabled={loading}
                  className="flex flex-1 items-center justify-center gap-2 rounded-xl bg-violet-600 px-5 py-3 font-semibold text-white hover:bg-violet-700 disabled:opacity-50"
                >
                  <Icon name="scan" className="h-4 w-4" />
                  {error ? "Coba Lagi" : "Analisis Kesegaran"}
                </button>
                <button
                  type="button"
                  onClick={reset}
                  disabled={loading}
                  className="rounded-xl border border-slate-300 px-5 py-3 font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-50 dark:border-slate-600 dark:text-slate-100 dark:hover:bg-slate-800"
                >
                  Ganti Foto
                </button>
              </div>
            </div>
          </div>
        )}

        {phase === "result" && image && result && (
          <div className="grid gap-6 md:grid-cols-2">
            <div>
              <div className="flex justify-center rounded-2xl bg-slate-100 p-3 dark:bg-slate-800">
                <CropSelector src={image.url} rect={rect} readOnly />
              </div>
              <button
                type="button"
                onClick={() => setPhase("adjust")}
                className="mt-3 flex w-full items-center justify-center gap-2 rounded-xl border border-slate-300 px-4 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-100 dark:border-slate-600 dark:text-slate-100 dark:hover:bg-slate-800"
              >
                <Icon name="crop" className="h-4 w-4" />
                Ubah area dan analisis ulang
              </button>
            </div>
            <ResultCard data={result} onReset={reset} onCopy={handleCopy} />
          </div>
        )}
      </div>
    </div>
  );
}

function Stepper({ current }) {
  return (
    <ol className="flex items-center justify-center gap-2 text-xs sm:text-sm">
      {STEPS.map((label, i) => {
        const done = i < current;
        const active = i === current;
        return (
          <li key={label} className="flex items-center gap-2">
            <span
              className={`flex h-6 w-6 items-center justify-center rounded-full text-xs font-bold ${
                active || done ? "bg-violet-600 text-white" : "bg-slate-200 text-slate-500 dark:bg-slate-700 dark:text-slate-400"
              }`}
            >
              {done ? "✓" : i + 1}
            </span>
            <span className={active ? "font-semibold text-slate-900 dark:text-slate-100" : "text-slate-500 dark:text-slate-400"}>
              {label}
            </span>
            {i < STEPS.length - 1 && <span className="mx-1 h-px w-5 bg-slate-300 sm:w-10 dark:bg-slate-600" />}
          </li>
        );
      })}
    </ol>
  );
}

function Banner({ message }) {
  return (
    <div role="alert" className="mt-4 rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-700 dark:border-red-900 dark:bg-red-950 dark:text-red-300">
      {message}
    </div>
  );
}