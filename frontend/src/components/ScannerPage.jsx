// src/components/ScannerPage.jsx
// Halaman Pindai (§6-§7). Prinsipnya seperti scanner barcode:
// satu aksi = satu hasil. Kamera selalu hidup; hasil baru langsung menggantikan
// hasil lama tanpa tombol "pindai ulang". Pemindaian baru membatalkan request
// lama (AbortController) dengan debounce ±400 ms, dan kamera tidak pernah
// diblokir oleh loading.

import { useEffect, useRef, useState } from "react";
import { getErrorMessage, isCanceled, scanImage } from "../api/scanApi";
import { BOX_SIZES, useSettings } from "../hooks/useSettings";
import { formatTime } from "../utils/historyCsv";
import { captureToFile, fileToImage, makeThumbnail } from "../utils/imageQuality";
import Carousel from "./Carousel";
import Icon from "./Icon";
import ResultPanel from "./ResultPanel";
import ScanViewport from "./ScanViewport";

const MAX_SIZE = 10 * 1024 * 1024; // 10 MB, sama dengan batas backend
const ALLOWED_TYPES = ["image/jpeg", "image/png"];
const FULL_RECT = { x: 0, y: 0, w: 1, h: 1 };
const DEBOUNCE_MS = 400;
const SEQ_KEY = "freshscan-sample-seq";

function boxStyle(rect) {
  return {
    left: `${rect.x * 100}%`,
    top: `${rect.y * 100}%`,
    width: `${rect.w * 100}%`,
    height: `${rect.h * 100}%`,
  };
}

/** Baca nomor sampel terakhir agar penamaan otomatis tetap berurutan. */
function readSeq() {
  try {
    return Number(localStorage.getItem(SEQ_KEY)) || 0;
  } catch {
    return 0;
  }
}

/** Bunyi bip singkat tanpa berkas audio (Web Audio API). */
function beep(stale = false) {
  try {
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return;
    const ctx = new Ctx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "sine";
    osc.frequency.value = stale ? 220 : 880;
    gain.gain.setValueAtTime(0.001, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.18, ctx.currentTime + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + (stale ? 0.32 : 0.15));
    osc.connect(gain).connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + (stale ? 0.34 : 0.16));
    osc.onended = () => ctx.close();
  } catch {
    /* audio diblokir browser: abaikan */
  }
}

export default function ScannerPage({ onSaveHistory, onUpdateHistory, notify, serverStatus, active = true }) {
  const { settings } = useSettings();
  const [facing, setFacing] = useState(settings.camera);
  const [loading, setLoading] = useState(false);
  const [progress, setProgress] = useState(0);
  const [result, setResult] = useState(null);
  const [snapshot, setSnapshot] = useState(null); // { url, hint, time }
  const [name, setName] = useState("");
  const [error, setError] = useState("");
  const [zoom, setZoom] = useState(false);
  const [flashKey, setFlashKey] = useState(0);
  const [dragging, setDragging] = useState(false);

  const entryIdRef = useRef(null);
  const nameTimerRef = useRef(null);
  const abortRef = useRef(null);
  const lastTriggerRef = useRef(0);
  const seqRef = useRef(readSeq());
  const dragDepthRef = useRef(0);
  const galleryRef = useRef(null);
  const cameraRef = useRef(null);
  const resultRef = useRef(null);

  const boxSize = BOX_SIZES[settings.boxSize] ?? BOX_SIZES.medium;
  const thumbSize = settings.historyStorage === "full" ? 720 : 160;

  // Ikuti perubahan pilihan kamera di Pengaturan.
  useEffect(() => {
    setFacing(settings.camera);
  }, [settings.camera]);

  // Bebaskan URL pratinjau saat foto diganti / komponen dibongkar.
  useEffect(() => () => {
    if (snapshot?.url) URL.revokeObjectURL(snapshot.url);
  }, [snapshot]);

  // Batalkan request yang masih berjalan saat halaman ditinggalkan.
  useEffect(() => () => abortRef.current?.abort(), []);

  // Simpan perubahan nama sampel ke riwayat (ditunda agar tidak menulis tiap ketikan).
  useEffect(() => {
    if (!entryIdRef.current) return;
    clearTimeout(nameTimerRef.current);
    nameTimerRef.current = setTimeout(() => {
      onUpdateHistory?.(entryIdRef.current, { name: name.trim() || "Tanpa nama" });
    }, 500);
    return () => clearTimeout(nameTimerRef.current);
  }, [name, onUpdateHistory]);

  /** Umpan balik getar / suara / kilatan setelah hasil muncul. */
  function giveFeedback(data) {
    const stale = data.skala <= 2;
    const wantVibrate = settings.vibrate === "always" || (settings.vibrate === "stale" && stale);
    const canVibrate = typeof navigator !== "undefined" && typeof navigator.vibrate === "function";

    if (wantVibrate && canVibrate) navigator.vibrate(stale ? [200, 100, 200] : 60);
    if (settings.sound) beep(stale);
    if (settings.flash) setFlashKey((k) => k + 1);

    // Getar visual sebagai pengganti bila perangkat tidak mendukung Vibration API.
    if (wantVibrate && !canVibrate) {
      resultRef.current?.animate?.(
        [
          { transform: "translateX(0)" },
          { transform: "translateX(-6px)" },
          { transform: "translateX(6px)" },
          { transform: "translateX(0)" },
        ],
        { duration: 400, easing: "ease-in-out" }
      );
    }
  }

  /**
   * Inti alur: kirim foto + hint kotak panduan, tampilkan hasil (menggantikan
   * yang lama), simpan ke riwayat. `force` melewati debounce (untuk batch galeri).
   */
  async function runScan(file, { hint = null, force = false } = {}) {
    if (!force) {
      const now = performance.now();
      if (now - lastTriggerRef.current < DEBOUNCE_MS) return; // debounce ±400 ms
      lastTriggerRef.current = now;
    }

    // Pemindaian baru membatalkan request yang sedang berjalan.
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    setLoading(true);
    setProgress(0);
    setError("");
    try {
      const data = await scanImage(file, hint, setProgress, {
        detectPaper: settings.detectPaper,
        signal: controller.signal,
      });
      if (controller.signal.aborted) return;

      const loaded = await fileToImage(file);
      if (controller.signal.aborted) {
        URL.revokeObjectURL(loaded.url);
        return;
      }

      setSnapshot((prev) => {
        if (prev?.url) URL.revokeObjectURL(prev.url);
        return { url: loaded.url, hint, time: new Date().toISOString() };
      });
      setResult(data);

      // Nama otomatis berurutan; tidak menghalangi pemindaian.
      seqRef.current += 1;
      try {
        localStorage.setItem(SEQ_KEY, String(seqRef.current));
      } catch {
        /* abaikan */
      }
      const autoName = `Sampel #${seqRef.current}`;

      const roi =
        data.paper_found && data.paper_box
          ? { x: data.paper_box[0], y: data.paper_box[1], w: data.paper_box[2], h: data.paper_box[3] }
          : hint || FULL_RECT;

      const id = Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
      setName("");
      // Gating: hasil dengan keyakinan rendah tidak dipaksakan -> tidak disimpan
      // ke riwayat dan tidak diberi umpan balik "berhasil"; pengguna diminta ulangi.
      const pct = typeof data.confidence === "number" ? Math.round(data.confidence * 100) : null;
      const uncertain = pct != null && pct < settings.confidenceThreshold;
      if (settings.autoSaveHistory && !uncertain) {
        entryIdRef.current = id;
        onSaveHistory({
          id,
          time: new Date().toISOString(),
          name: autoName,
          thumb: makeThumbnail(loaded.img, roi, thumbSize),
          skala: data.skala,
          label: data.label,
          confidence: data.confidence ?? null,
          hue_val: data.hue_val,
          detected_hex: data.detected_color?.hex ?? null,
          reference_hex: data.reference_color?.hex ?? null,
        });
      } else {
        entryIdRef.current = null;
      }

      if (uncertain) {
        notify("Tidak yakin, ulangi foto dengan cahaya lebih merata dan jarak 15-20 cm.", "error");
      } else {
        giveFeedback(data);
        if (data.paper_found === false) {
          notify("Kertas indikator tidak terdeteksi otomatis; hasil memakai area tengah kotak.", "error");
        }
      }
    } catch (err) {
      if (isCanceled(err)) return;
      setError(getErrorMessage(err));
    } finally {
      if (abortRef.current === controller) {
        setLoading(false);
        abortRef.current = null;
      }
    }
  }

  function handleViewportCapture(file, hint) {
    runScan(file, { hint });
  }

  /** Foto dari galeri / kamera bawaan: diperkecil di klien lalu langsung dianalisis. */
  async function analyzeFiles(files) {
    for (const file of files) {
      if (!ALLOWED_TYPES.includes(file.type)) {
        setError("Format file harus JPEG atau PNG.");
        continue;
      }
      if (file.size > MAX_SIZE) {
        setError("Ukuran file melebihi 10 MB.");
        continue;
      }
      try {
        const { img, url } = await fileToImage(file);
        let small;
        try {
          small = await captureToFile(img, { name: "unggahan.jpg" });
        } finally {
          URL.revokeObjectURL(url);
        }
        await runScan(small, { hint: null, force: true });
      } catch (err) {
        setError(err.message || "Gagal memproses gambar.");
      }
    }
  }

  function onPickFiles(e) {
    const files = Array.from(e.target.files || []);
    e.target.value = "";
    if (files.length) analyzeFiles(files);
  }

  // Drag-and-drop berkas ke halaman = langsung dianalisis (satu langkah).
  function onDrop(e) {
    e.preventDefault();
    dragDepthRef.current = 0;
    setDragging(false);
    const files = Array.from(e.dataTransfer?.files || []);
    if (files.length) analyzeFiles(files);
  }

  // Kotak kertas terdeteksi (roi_box) sudah dalam pecahan gambar penuh.
  const paperFull =
    result?.paper_found && result?.paper_box
      ? { x: result.paper_box[0], y: result.paper_box[1], w: result.paper_box[2], h: result.paper_box[3] }
      : null;

  const isFirstLoading = loading && !result;
  const showGrid = Boolean(result) || isFirstLoading;

  return (
    <div
      className="space-y-4"
      onDragEnter={(e) => {
        e.preventDefault();
        dragDepthRef.current += 1;
        setDragging(true);
      }}
      onDragOver={(e) => e.preventDefault()}
      onDragLeave={(e) => {
        e.preventDefault();
        dragDepthRef.current = Math.max(0, dragDepthRef.current - 1);
        if (dragDepthRef.current === 0) setDragging(false);
      }}
      onDrop={onDrop}
    >
      {/* Baris 1: slot kamera + kolom kontrol */}
      <ScanViewport
        active={active}
        facing={facing}
        onFacingChange={setFacing}
        boxSize={boxSize}
        autoScan={settings.autoScan}
        autoTorch={settings.autoTorch}
        busy={loading}
        onCapture={handleViewportCapture}
        onPickCamera={() => cameraRef.current?.click()}
        onPickGallery={() => galleryRef.current?.click()}
      />

      {serverStatus === "offline" && (
        <Banner message="Server belum terhubung. Jalankan backend (uvicorn main:app --reload --host 0.0.0.0 --port 8000), lalu cek ulang status di pojok atas." />
      )}
      {error && <Banner message={error} onDismiss={() => setError("")} />}
      {loading && progress > 0 && progress < 100 && (
        <p className="text-xs text-muted" role="status">
          Mengunggah... {progress}%
        </p>
      )}

      {/* Baris 2: hasil (grid 2 kolom) atau carousel keadaan kosong */}
      {showGrid ? (
        <div ref={resultRef} className="grid gap-4 lg:grid-cols-2">
          <SnapshotCard snapshot={snapshot} paper={paperFull} onZoom={() => setZoom(true)} />
          <section className="rounded-[10px] border border-border bg-surface p-4 sm:p-5">
            <ResultPanel
              data={result}
              loading={isFirstLoading}
              name={name}
              onNameChange={setName}
              threshold={settings.confidenceThreshold}
            />
          </section>
        </div>
      ) : (
        settings.showCarousel && <Carousel variant="full" reducedMotion={settings.reduceMotion} />
      )}

      {/* Setelah pindai pertama: carousel menjadi strip ramping di bawah grid */}
      {result && settings.showCarousel && (
        <Carousel variant="strip" title="Contoh warna indikator per skala" />
      )}

      <input
        ref={cameraRef}
        type="file"
        accept="image/*"
        capture="environment"
        onChange={onPickFiles}
        className="hidden"
      />
      <input
        ref={galleryRef}
        type="file"
        accept="image/jpeg,image/png"
        multiple
        onChange={onPickFiles}
        className="hidden"
      />

      {zoom && snapshot && <Lightbox url={snapshot.url} onClose={() => setZoom(false)} />}

      {/* Kilatan visual sebagai umpan balik pemindaian */}
      {settings.flash && flashKey > 0 && (
        <span key={flashKey} aria-hidden="true" className="anim-flash pointer-events-none fixed inset-0 z-40 bg-fg" />
      )}

      {/* Lapisan drag-and-drop */}
      {dragging && (
        <div className="pointer-events-none fixed inset-0 z-50 flex items-center justify-center bg-fg/80 p-6 text-center text-bg">
          <div className="rounded-[10px] border-2 border-dashed border-bg/60 px-8 py-6">
            <Icon name="image" className="mx-auto h-8 w-8" />
            <p className="mt-2 font-semibold">Lepaskan untuk memindai</p>
            <p className="text-sm opacity-80">JPEG atau PNG, maksimal 10 MB</p>
          </div>
        </div>
      )}
    </div>
  );
}

function SnapshotCard({ snapshot, paper, onZoom }) {
  return (
    <section className="flex min-h-[240px] flex-col rounded-[10px] border border-border bg-surface p-3 sm:p-4">
      <div className="flex items-center justify-between">
        <h3 className="text-sm font-semibold text-fg">Foto terakhir</h3>
        {snapshot?.time && <span className="font-mono text-xs tabular-nums text-muted">{formatTime(snapshot.time)}</span>}
      </div>

      <div className="mt-3 flex flex-1 items-center justify-center">
        {snapshot ? (
          <button type="button" onClick={onZoom} className="relative inline-block" aria-label="Perbesar foto">
            <img
              src={snapshot.url}
              alt="Foto hasil pindai"
              className="block max-h-[30vh] w-auto max-w-full rounded-md lg:max-h-[38vh]"
            />
            <span
              className="pointer-events-none absolute rounded-sm border border-dashed border-white/90"
              style={{ ...boxStyle(snapshot.hint || { x: 0, y: 0, w: 1, h: 1 }), outline: "1px solid rgba(0,0,0,0.6)" }}
            />
            {paper && (
              <span
                className="pointer-events-none absolute rounded-sm border-2 border-scale-5"
                style={{ ...boxStyle(paper), outline: "1px solid rgba(0,0,0,0.6)" }}
              />
            )}
            <span className="absolute bottom-2 right-2 rounded-md bg-black/60 p-1.5 text-white">
              <Icon name="zoomIn" className="h-4 w-4" />
            </span>
          </button>
        ) : (
          <div className="text-center text-muted">
            <Icon name="image" className="mx-auto h-10 w-10" />
            <p className="mt-2 text-sm">Foto hasil pindai akan tampil di sini</p>
          </div>
        )}
      </div>
    </section>
  );
}

function Lightbox({ url, onClose }) {
  useEffect(() => {
    const onKey = (e) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Foto diperbesar"
      onClick={onClose}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 p-4"
    >
      <img src={url} alt="Foto diperbesar" className="max-h-full max-w-full rounded-md" />
      <button
        type="button"
        onClick={onClose}
        aria-label="Tutup"
        className="absolute right-4 top-4 rounded-md bg-white/15 p-2 text-white"
      >
        <Icon name="x" />
      </button>
    </div>
  );
}

function Banner({ message, onDismiss }) {
  return (
    <div
      role="alert"
      className="flex items-start justify-between gap-3 rounded-md border border-border border-l-4 border-l-scale-2 bg-surface-2 p-3 text-sm text-fg"
    >
      <span className="flex items-start gap-2">
        <Icon name="alert" className="mt-0.5 h-4 w-4 shrink-0 text-scale-2" />
        {message}
      </span>
      {onDismiss && (
        <button
          type="button"
          onClick={onDismiss}
          aria-label="Tutup pesan"
          className="shrink-0 rounded-sm p-0.5 text-muted hover:bg-surface"
        >
          <Icon name="x" className="h-4 w-4" />
        </button>
      )}
    </div>
  );
}
