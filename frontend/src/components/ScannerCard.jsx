// src/components/ScannerCard.jsx
// Halaman utama Pindai: header editorial ringkas -> kamera 1-klik -> grid 2 kolom -> carousel & cara kerja 3 langkah.

import { useCallback, useRef, useState } from "react";
import { getErrorMessage, scanImage } from "../api/scanApi";
import { SCALE_GUIDE, SCALE_STYLES } from "../constants/scale";
import { triggerBeep, triggerVibration } from "../utils/feedback";
import { fileToImage, makeThumbnailFromSource, prepareImageForUpload } from "../utils/imageQuality";
import CameraCapture from "./CameraCapture";
import CarouselSection from "./CarouselSection";
import CropSelector from "./CropSelector";
import Icon from "./Icon";
import ResultCard from "./ResultCard";

const MAX_SIZE = 10 * 1024 * 1024;
const ALLOWED_TYPES = ["image/jpeg", "image/png"];
const DEFAULT_CROP = { x: 0.25, y: 0.25, w: 0.5, h: 0.5 };

const HOW_IT_WORKS = [
  {
    num: "01",
    icon: "camera",
    title: "Arahkan ke indikator",
    desc: "Posisikan kertas antosianin di dalam wadah makanan tepat di tengah kotak pemindai.",
  },
  {
    num: "02",
    icon: "scan",
    title: "Satu klik langsung pindai",
    desc: "Tekan Pindai Sekarang atau Spasi. Warna terukur diekstrak dari ROI HSV tanpa geser manual.",
  },
  {
    num: "03",
    icon: "heart",
    title: "Baca hasil & rekomendasi",
    desc: "Status kesegaran skala 1–5 beserta warna terdeteksi & dataset langsung tampil dan tersimpan.",
  },
];

function formatScanClock(iso) {
  if (!iso) return "";
  return new Date(iso).toLocaleTimeString("id-ID", { hour: "2-digit", minute: "2-digit", second: "2-digit" });
}

export default function ScannerCard({
  active = true,
  devMode = false,
  settings,
  onSettingChange,
  onSaveHistory,
  onUpdateHistory,
  notify,
  serverStatus,
  datasetRefreshKey = 0,
}) {
  const inFlightRef = useRef(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [lastScan, setLastScan] = useState(null);
  const [zoomOpen, setZoomOpen] = useState(false);
  const [manualAdjust, setManualAdjust] = useState(null);
  const [flashCue, setFlashCue] = useState(false);
  const [shaking, setShaking] = useState(false);

  const executeScan = useCallback(
    async ({ file, previewUrl, width, height, crop, sourceForThumb }) => {
      if (inFlightRef.current) return;
      inFlightRef.current = true;
      setLoading(true);
      setError("");

      try {
        const data = await scanImage(file, crop, {
          autoDetect: settings?.autoDetectPaper ?? true,
        });

        const scanTime = new Date().toISOString();
        const historyId = Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
        const boxToDraw = data.paper_box || crop;
        const thumb = sourceForThumb
          ? makeThumbnailFromSource(sourceForThumb, boxToDraw, 240)
          : previewUrl;

        const entry = {
          id: historyId,
          time: scanTime,
          name: "Tanpa nama",
          food: "",
          thumb,
          ...(settings?.historyStorage === "full" ? { fullImage: previewUrl } : {}),
          skala: data.skala,
          label: data.label,
          confidence: data.confidence ?? null,
          hue_val: data.hue_val,
          detected_color: data.detected_color,
          reference_color: data.reference_color,
          crop: boxToDraw,
        };

        onSaveHistory(entry);

        setLastScan({
          previewUrl,
          aspectRatio: width && height ? width / height : 1,
          crop,
          paperBox: data.paper_box,
          paperFound: data.paper_found,
          time: scanTime,
          result: data,
          historyId,
          name: "",
          food: "",
        });

        const vib = triggerVibration(data.skala, settings?.vibrateMode || "stale");
        if (vib.shouldShake) {
          setShaking(true);
          setTimeout(() => setShaking(false), 450);
        }
        if (settings?.soundBeep) triggerBeep(data.skala);
        if (settings?.visualFlash) {
          setFlashCue(true);
          setTimeout(() => setFlashCue(false), 180);
        }
      } catch (err) {
        setError(getErrorMessage(err));
      } finally {
        inFlightRef.current = false;
        setLoading(false);
      }
    },
    [onSaveHistory, settings]
  );

  const handleCaptureFrame = useCallback(
    async (videoEl, crop) => {
      if (inFlightRef.current) return;
      try {
        const prepared = await prepareImageForUpload(videoEl, { maxDim: 1600, quality: 0.85 });
        await executeScan({
          file: prepared.file,
          previewUrl: prepared.previewUrl,
          width: prepared.width,
          height: prepared.height,
          crop,
          sourceForThumb: prepared.canvas,
        });
      } catch (err) {
        setError(err.message || "Gagal mengambil gambar kamera.");
      }
    },
    [executeScan]
  );

  const handleFileSelected = useCallback(
    async (selected) => {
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
        const prepared = await prepareImageForUpload(selected, { maxDim: 1600, quality: 0.85 });
        if (settings?.manualCropOnUpload) {
          setManualAdjust({
            file: prepared.file,
            previewUrl: prepared.previewUrl,
            width: prepared.width,
            height: prepared.height,
            rect: DEFAULT_CROP,
            canvas: prepared.canvas,
          });
          return;
        }
        await executeScan({
          file: prepared.file,
          previewUrl: prepared.previewUrl,
          width: prepared.width,
          height: prepared.height,
          crop: DEFAULT_CROP,
          sourceForThumb: prepared.canvas,
        });
      } catch (err) {
        setError(err.message || "Gagal membuka gambar.");
      }
    },
    [executeScan, settings?.manualCropOnUpload]
  );

  async function handleConfirmManualCrop() {
    if (!manualAdjust) return;
    const { file, previewUrl, width, height, rect, canvas } = manualAdjust;
    setManualAdjust(null);
    await executeScan({ file, previewUrl, width, height, crop: rect, sourceForThumb: canvas });
  }

  async function handleReanalyzeFromZoom(newRect) {
    if (!lastScan?.previewUrl) return;
    setZoomOpen(false);
    const res = await fetch(lastScan.previewUrl);
    const blob = await res.blob();
    const loaded = await fileToImage(blob);
    const file = new File([blob], `rescan-${Date.now()}.jpg`, { type: "image/jpeg" });
    await executeScan({
      file,
      previewUrl: lastScan.previewUrl,
      width: loaded.img.naturalWidth,
      height: loaded.img.naturalHeight,
      crop: newRect,
      sourceForThumb: loaded.img,
    });
    URL.revokeObjectURL(loaded.url);
  }

  function handleNameChange(val) {
    setLastScan((prev) => {
      if (!prev) return prev;
      onUpdateHistory?.(prev.historyId, { name: val.trim() || "Tanpa nama" });
      return { ...prev, name: val };
    });
  }

  function handleFoodChange(val) {
    setLastScan((prev) => {
      if (!prev) return prev;
      onUpdateHistory?.(prev.historyId, { food: val.trim() });
      return { ...prev, food: val };
    });
  }

  function handleCopy() {
    if (!lastScan?.result) return;
    const r = lastScan.result;
    const text = [
      `Sampel: ${lastScan.name.trim() || "Tanpa nama"}${lastScan.food.trim() ? ` (${lastScan.food.trim()})` : ""}`,
      `Skala kesegaran: ${r.skala} dari 5 - ${r.label}`,
      `Rekomendasi: ${r.action_recommendation}`,
      r.detected_color ? `Warna terdeteksi: ${r.detected_color.name} (${r.detected_color.hex})` : null,
      typeof r.confidence === "number" ? `Keyakinan model: ${Math.round(r.confidence * 100)}%` : null,
      `Hue rata-rata: ${r.hue_val}`,
    ]
      .filter(Boolean)
      .join("\n");

    if (!navigator.clipboard) return notify("Salin tidak didukung di browser ini", "error");
    navigator.clipboard
      .writeText(text)
      .then(() => notify("Ringkasan disalin"))
      .catch(() => notify("Gagal menyalin", "error"));
  }

  const displayBox = lastScan?.paperBox || lastScan?.crop;

  return (
    <div className="space-y-4 sm:space-y-5">
      {/* Header editorial ringkas (tetap hemat ruang vertikal agar kamera + hasil muat 1 layar) */}
      <div className="flex flex-wrap items-end justify-between gap-3 pt-0.5">
        <div>
          <p className="eyebrow text-[var(--muted)]">Deteksi Spektrum Antosianin • TVB-N</p>
          <h1 className="mt-0.5 text-xl font-extrabold tracking-tight text-[var(--text)] sm:text-2xl">
            Pindai cepat.{" "}
            <span className="font-editorial text-[1.22em] text-[var(--accent-italic)]">Hasil akurat.</span>
          </h1>
        </div>
        <div className="hidden items-center gap-2.5 sm:flex">
          <div className="flex -space-x-1.5">
            {SCALE_GUIDE.map((s) => (
              <span
                key={s.skala}
                className="h-5 w-5 rounded-full border-2 border-[var(--bg)]"
                style={{ backgroundColor: s.warna }}
                title={`Skala ${s.skala}: ${s.nama}`}
              />
            ))}
          </div>
          <div className="text-right leading-tight">
            <p className="text-[11px] font-bold text-[var(--text)]">5 Skala Kesegaran</p>
            <p className="text-[10px] text-[var(--muted)]">Satu klik langsung analisis</p>
          </div>
        </div>
      </div>

      {/* 1. Kamera viewfinder di paling atas */}
      <CameraCapture
        active={active}
        settings={settings}
        loading={loading}
        flashCue={flashCue}
        onCaptureFrame={handleCaptureFrame}
        onFileSelected={handleFileSelected}
        onSettingChange={onSettingChange}
      />

      {/* Pesan error inline tanpa memutus kamera */}
      {(error || serverStatus === "offline" || serverStatus === "no-model") && (
        <div role="alert" className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--danger-border)] bg-[var(--danger-soft)] px-3.5 py-2.5 text-xs text-[var(--danger)]">
          <div className="flex items-center gap-2 font-medium">
            <Icon name="alert" className="h-4 w-4 shrink-0" />
            <span>
              {error ||
                (serverStatus === "no-model"
                  ? devMode
                    ? "Model belum dimuat di server. Buka tab Dataset untuk melatih atau aktifkan model."
                    : "Model klasifikasi belum siap di server. Silakan coba lagi nanti atau hubungi pengembang."
                  : "Server backend belum terhubung. Periksa server atau ubah URL di Pengaturan.")}
            </span>
          </div>
          {error && (
            <button
              type="button"
              onClick={() => setError("")}
              className="rounded-lg border border-current px-2.5 py-1 font-semibold"
            >
              Tutup
            </button>
          )}
        </div>
      )}

      {/* 2. Grid hasil dua kolom di bawah kamera (items-start agar section kiri tidak melar saat detail kanan dibuka) */}
      <div className="grid gap-4 md:grid-cols-2 md:items-start">
        {/* Kiri: foto makanan sebelumnya dengan kotak area kertas */}
        <section aria-label="Foto terakhir yang dipindai">
          {lastScan ? (
            <div className="card-editorial flex flex-col gap-2.5 rounded-2xl p-4">
              <div className="flex items-center justify-between text-xs text-[var(--muted)]">
                <span className="eyebrow text-[var(--muted)]">Foto terakhir dipindai</span>
                <span className="font-mono text-[11px]">{formatScanClock(lastScan.time)}</span>
              </div>

              <button
                type="button"
                onClick={() => setZoomOpen(true)}
                className="group relative flex h-[150px] w-full items-center justify-center overflow-hidden rounded-xl border border-[var(--border)] bg-[#131A16] p-1 md:h-[260px]"
                aria-label="Perbesar foto makanan terakhir"
              >
                <div
                  className="relative h-full max-w-full"
                  style={{ aspectRatio: String(lastScan.aspectRatio || 1) }}
                >
                  <img
                    src={lastScan.previewUrl}
                    alt="Foto makanan beserta kertas indikator"
                    onLoad={(e) => {
                      const imgEl = e.currentTarget;
                      if (imgEl.naturalWidth && imgEl.naturalHeight) {
                        const r = imgEl.naturalWidth / imgEl.naturalHeight;
                        setLastScan((prev) => (prev ? { ...prev, aspectRatio: r } : prev));
                      }
                    }}
                    className="h-full w-full object-contain"
                  />
                  {displayBox && (
                    <span
                      style={{
                        left: `${displayBox.x * 100}%`,
                        top: `${displayBox.y * 100}%`,
                        width: `${displayBox.w * 100}%`,
                        height: `${displayBox.h * 100}%`,
                      }}
                      className={`pointer-events-none absolute rounded border-2 ${
                        lastScan.paperFound === false ? "border-dashed border-[#DEC38A]" : "border-[#78AD8A]"
                      }`}
                    />
                  )}
                </div>

                {/* Badge gaya kartu katalog di sudut foto */}
                {lastScan.result && (
                  <span
                    className={`absolute left-2.5 top-2.5 rounded-lg px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider ${
                      (SCALE_STYLES[lastScan.result.skala] ?? SCALE_STYLES[3]).pill
                    }`}
                  >
                    Skala {lastScan.result.skala}
                  </span>
                )}
                <span className="absolute bottom-2.5 right-2.5 flex items-center gap-1 rounded-lg bg-[#131A16]/75 px-2.5 py-1 text-[11px] font-semibold text-[#FDFCF9] backdrop-blur-xs">
                  <Icon name="zoom" className="h-3.5 w-3.5" />
                  Perbesar
                </span>
              </button>
            </div>
          ) : (
            <div className="card-editorial flex h-[150px] flex-col items-center justify-center rounded-2xl border-dashed p-5 text-center md:h-[240px]">
              <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-[var(--surface-alt)] text-[var(--muted)]">
                <Icon name="image" className="h-5 w-5" />
              </div>
              <p className="mt-2.5 text-xs font-semibold text-[var(--text)]">Pratinjau foto sampel</p>
              <p className="mt-0.5 text-xs text-[var(--muted)]">
                Foto makanan terakhir & posisi kertas tampil di sini
              </p>
            </div>
          )}
        </section>

        {/* Kanan: info hasil scan */}
        <section aria-label="Hasil analisis kesegaran">
          <ResultCard
            data={lastScan?.result || null}
            loading={loading}
            confidenceThreshold={settings?.confidenceThreshold ?? 60}
            sampleName={lastScan?.name || ""}
            foodType={lastScan?.food || ""}
            onSampleNameChange={handleNameChange}
            onFoodTypeChange={handleFoodChange}
            onCopy={handleCopy}
            shaking={shaking}
          />
        </section>
      </div>

      {/* 3. Carousel di bagian bawah */}
      <CarouselSection settings={settings} devMode={devMode} refreshKey={datasetRefreshKey} />

      {/* 4. Seksi Cara Kerja 3 Langkah (gaya kartu referensi "Simple as one, two, three") */}
      <section className="rounded-2xl border border-[var(--border)] bg-[var(--surface-alt)] px-5 py-7 sm:px-8">
        <div className="text-center">
          <p className="eyebrow text-[var(--muted)]">Sesimpel Satu, Dua, Tiga</p>
          <h2 className="mt-1 text-xl font-extrabold tracking-tight text-[var(--text)] sm:text-2xl">
            Deteksi cerdas{" "}
            <span className="font-editorial text-[1.22em] text-[var(--accent-italic)]">dalam hitungan detik.</span>
          </h2>
        </div>

        <div className="mt-5 grid gap-3 sm:grid-cols-3 sm:gap-4">
          {HOW_IT_WORKS.map((step) => (
            <div key={step.num} className="card-editorial rounded-2xl p-4 sm:p-5">
              <p className="text-[11px] font-bold text-[var(--warm)]">{step.num}</p>
              <div className="mt-2.5 flex h-10 w-10 items-center justify-center rounded-xl bg-[var(--accent-soft)] text-[var(--accent)]">
                <Icon name={step.icon} className="h-5 w-5" />
              </div>
              <h3 className="mt-3 text-sm font-extrabold text-[var(--text)]">{step.title}</h3>
              <p className="mt-1 text-xs leading-relaxed text-[var(--muted)]">{step.desc}</p>
            </div>
          ))}
        </div>
      </section>

      {/* Modal perbesar foto + opsi koreksi kotak */}
      {zoomOpen && lastScan && (
        <ZoomModal
          src={lastScan.previewUrl}
          initialRect={displayBox || DEFAULT_CROP}
          onClose={() => setZoomOpen(false)}
          onRescan={handleReanalyzeFromZoom}
        />
      )}

      {/* Modal crop manual opsional (hanya jika diaktifkan di Pengaturan) */}
      {manualAdjust && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4">
          <div className="card-editorial w-full max-w-xl rounded-2xl p-5">
            <h3 className="text-sm font-extrabold text-[var(--text)]">Tandai kertas indikator</h3>
            <p className="mt-1 text-xs text-[var(--muted)]">Sesuaikan kotak agar tepat menutupi kertas antosianin.</p>
            <div className="mt-3 flex justify-center rounded-xl bg-[#131A16] p-2">
              <CropSelector
                src={manualAdjust.previewUrl}
                rect={manualAdjust.rect}
                onChange={(rect) => setManualAdjust((m) => ({ ...m, rect }))}
              />
            </div>
            <div className="mt-4 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setManualAdjust(null)}
                className="min-h-[42px] rounded-xl border border-[var(--border)] px-4 text-sm font-semibold text-[var(--text)] hover:bg-[var(--surface-alt)]"
              >
                Batal
              </button>
              <button
                type="button"
                onClick={handleConfirmManualCrop}
                className="min-h-[42px] rounded-xl bg-[var(--accent)] px-5 text-sm font-semibold text-[var(--accent-fg)] hover:bg-[var(--accent-hover)]"
              >
                Pindai Sekarang
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function ZoomModal({ src, initialRect, onClose, onRescan }) {
  const [rect, setRect] = useState(initialRect);
  const [editing, setEditing] = useState(false);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4" onClick={onClose}>
      <div
        className="card-editorial w-full max-w-2xl rounded-2xl p-5"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between pb-3">
          <h3 className="text-sm font-extrabold text-[var(--text)]">Detail Foto Pindai</h3>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup"
            className="flex h-10 w-10 items-center justify-center rounded-xl border border-[var(--border)] text-[var(--text)] hover:bg-[var(--surface-alt)]"
          >
            <Icon name="x" className="h-4 w-4" />
          </button>
        </div>

        <div className="flex justify-center rounded-xl bg-[#131A16] p-2">
          <CropSelector src={src} rect={rect} onChange={setRect} readOnly={!editing} />
        </div>

        <div className="mt-3 flex flex-wrap items-center justify-end gap-2">
          {!editing ? (
            <button
              type="button"
              onClick={() => setEditing(true)}
              className="flex min-h-[42px] items-center gap-2 rounded-xl border border-[var(--border)] px-4 text-xs font-semibold text-[var(--text)] hover:bg-[var(--surface-alt)]"
            >
              <Icon name="crop" className="h-4 w-4" />
              Koreksi area kertas
            </button>
          ) : (
            <button
              type="button"
              onClick={() => onRescan(rect)}
              className="flex min-h-[42px] items-center gap-2 rounded-xl bg-[var(--accent)] px-4 text-xs font-semibold text-[var(--accent-fg)] hover:bg-[var(--accent-hover)]"
            >
              <Icon name="scan" className="h-4 w-4" />
              Analisis Ulang Area Ini
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
