// src/components/CameraCapture.jsx
// Viewfinder kamera inline ala pemindai kasir: satu klik langsung ambil frame & analisis.

import { useCallback, useEffect, useRef, useState } from "react";
import { evaluateStabilityAndColor, sampleVideoRegion } from "../utils/imageQuality";
import Icon from "./Icon";

const VIEWFINDER_CLASS = {
  small: "h-28 w-28 sm:h-36 sm:w-36",
  medium: "h-36 w-36 sm:h-44 sm:w-44",
  large: "h-44 w-44 sm:h-52 sm:w-52",
};

export default function CameraCapture({
  active = true,
  settings,
  loading = false,
  flashCue = false,
  onCaptureFrame,
  onFileSelected,
  onSettingChange,
}) {
  const containerRef = useRef(null);
  const viewfinderRef = useRef(null);
  const videoRef = useRef(null);
  const streamRef = useRef(null);
  const galleryInputRef = useRef(null);
  const nativeCaptureRef = useRef(null);

  const [facing, setFacing] = useState(settings?.cameraFacing || "environment");
  const [ready, setReady] = useState(false);
  const [camError, setCamError] = useState("");
  const [torchSupported, setTorchSupported] = useState(false);
  const [torchOn, setTorchOn] = useState(false);
  const [pageVisible, setPageVisible] = useState(() =>
    typeof document !== "undefined" ? !document.hidden : true
  );
  const [autoStatus, setAutoStatus] = useState("");

  // Sinkronkan preferensi kamera depan/belakang dari Pengaturan
  useEffect(() => {
    if (settings?.cameraFacing) setFacing(settings.cameraFacing);
  }, [settings?.cameraFacing]);

  // Pantau visibilitas tab agar baterai hemat
  useEffect(() => {
    const onVis = () => setPageVisible(!document.hidden);
    document.addEventListener("visibilitychange", onVis);
    return () => document.removeEventListener("visibilitychange", onVis);
  }, []);

  const stopStream = useCallback(() => {
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
    if (videoRef.current) videoRef.current.srcObject = null;
    setReady(false);
    setTorchOn(false);
    setTorchSupported(false);
  }, []);

  const startStream = useCallback(async () => {
    const supported =
      typeof navigator !== "undefined" &&
      !!navigator.mediaDevices?.getUserMedia &&
      typeof window !== "undefined" &&
      window.isSecureContext;

    if (!supported) {
      setCamError("Kamera langsung butuh HTTPS atau localhost. Gunakan tombol ambil foto di bawah.");
      setReady(false);
      return;
    }

    setCamError("");
    setReady(false);
    stopStream();

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: { ideal: facing },
          width: { ideal: 1600 },
          height: { ideal: 1200 },
        },
        audio: false,
      });

      streamRef.current = stream;
      const video = videoRef.current;
      if (!video) {
        stream.getTracks().forEach((t) => t.stop());
        return;
      }
      video.srcObject = stream;
      await video.play();

      const track = stream.getVideoTracks()[0];
      const caps = track?.getCapabilities?.();
      const canTorch = !!caps?.torch;
      setTorchSupported(canTorch);

      if (canTorch && settings?.torchDefault) {
        try {
          await track.applyConstraints({ advanced: [{ torch: true }] });
          setTorchOn(true);
        } catch {
          setTorchOn(false);
        }
      }
      setReady(true);
    } catch (err) {
      if (err?.name === "NotAllowedError") {
        setCamError("Izin kamera ditolak. Aktifkan izin kamera browser atau unggah foto langsung.");
      } else if (err?.name === "NotFoundError") {
        setCamError("Perangkat kamera tidak ditemukan. Gunakan tombol unggah atau kamera HP.");
      } else {
        setCamError("Kamera belum dapat diakses. Anda tetap bisa memindai lewat galeri atau kamera bawaan.");
      }
      setReady(false);
    }
  }, [facing, settings?.torchDefault, stopStream]);

  // Nyalakan kamera saat tab Pindai aktif dan terlihat, matikan saat pindah/sembunyi
  useEffect(() => {
    if (active && pageVisible) {
      startStream();
    } else {
      stopStream();
    }
    return () => stopStream();
  }, [active, pageVisible, startStream, stopStream]);

  /** Menghitung koordinat crop 0-1 sesuai area kotak viewfinder di atas video object-cover. */
  const computeViewfinderCrop = useCallback(() => {
    const video = videoRef.current;
    const contEl = containerRef.current;
    const boxEl = viewfinderRef.current;
    if (!video || !contEl || !boxEl || !video.videoWidth || !video.videoHeight) {
      return { x: 0.25, y: 0.25, w: 0.5, h: 0.5 };
    }
    const cont = contEl.getBoundingClientRect();
    const box = boxEl.getBoundingClientRect();
    if (!cont.width || !cont.height) return { x: 0.25, y: 0.25, w: 0.5, h: 0.5 };

    const vw = video.videoWidth;
    const vh = video.videoHeight;
    const scale = Math.max(cont.width / vw, cont.height / vh);
    const rw = vw * scale;
    const rh = vh * scale;
    const ox = (rw - cont.width) / 2;
    const oy = (rh - cont.height) / 2;

    return {
      x: Math.max(0, Math.min(0.95, (ox + (box.left - cont.left)) / rw)),
      y: Math.max(0, Math.min(0.95, (oy + (box.top - cont.top)) / rh)),
      w: Math.max(0.08, Math.min(1, box.width / rw)),
      h: Math.max(0.08, Math.min(1, box.height / rh)),
    };
  }, []);

  const triggerScan = useCallback(() => {
    const video = videoRef.current;
    if (!ready || loading || !video || !video.videoWidth) return;
    const crop = computeViewfinderCrop();
    onCaptureFrame(video, crop);
  }, [ready, loading, computeViewfinderCrop, onCaptureFrame]);

  // Pintasan keyboard Spasi / Enter di desktop
  useEffect(() => {
    if (!active) return;
    const handleKey = (e) => {
      if (e.code !== "Space" && e.code !== "Enter") return;
      const tag = document.activeElement?.tagName;
      if (["INPUT", "TEXTAREA", "SELECT", "BUTTON", "A"].includes(tag)) return;
      if (ready && !loading) {
        e.preventDefault();
        triggerScan();
      }
    };
    window.addEventListener("keydown", handleKey);
    return () => window.removeEventListener("keydown", handleKey);
  }, [active, ready, loading, triggerScan]);

  // Mode pindai otomatis: stabil ~1 detik di dalam kotak, jeda 2,5 detik antar-scan
  useEffect(() => {
    if (!active || !ready || !settings?.autoScan) {
      setAutoStatus("");
      return;
    }

    let prevPixels = null;
    let stableCount = 0;
    let cooldownUntil = 0;
    const sampleCanvas = document.createElement("canvas");

    const timer = setInterval(() => {
      const now = Date.now();
      if (loading) {
        stableCount = 0;
        return;
      }
      if (now < cooldownUntil) {
        setAutoStatus("Jeda singkat antar-scan...");
        return;
      }
      const video = videoRef.current;
      if (!video || !video.videoWidth) return;
      const crop = computeViewfinderCrop();
      const curr = sampleVideoRegion(video, crop, sampleCanvas);
      const { motion, colorfulRatio } = evaluateStabilityAndColor(prevPixels, curr);
      prevPixels = curr;

      if (colorfulRatio < 0.2) {
        stableCount = 0;
        setAutoStatus("Arahkan kertas ke dalam kotak");
        return;
      }
      if (motion < 10.5) {
        stableCount++;
        setAutoStatus(stableCount >= 4 ? "Memindai otomatis..." : "Tahan stabil...");
        if (stableCount >= 5) {
          stableCount = 0;
          cooldownUntil = now + 2500;
          onCaptureFrame(video, crop);
        }
      } else {
        stableCount = 0;
        setAutoStatus("Gerakan terdeteksi, tahan sejenak");
      }
    }, 200);

    return () => clearInterval(timer);
  }, [active, ready, loading, settings?.autoScan, computeViewfinderCrop, onCaptureFrame]);

  async function toggleTorch(e) {
    e.stopPropagation();
    const track = streamRef.current?.getVideoTracks?.()[0];
    if (!track) return;
    const next = !torchOn;
    try {
      await track.applyConstraints({ advanced: [{ torch: next }] });
      setTorchOn(next);
    } catch {
      /* abaikan jika torch gagal */
    }
  }

  function handleSwitchCamera(e) {
    e.stopPropagation();
    const next = facing === "environment" ? "user" : "environment";
    setFacing(next);
    onSettingChange?.("cameraFacing", next);
  }

  function handleInputChange(e) {
    const file = e.target.files?.[0];
    if (file) onFileSelected(file);
    e.target.value = "";
  }

  const boxSizeClass = VIEWFINDER_CLASS[settings?.viewfinderSize] || VIEWFINDER_CLASS.medium;

  return (
    <section aria-label="Kamera pemindai" className="card-editorial overflow-hidden rounded-2xl">
      <div
        ref={containerRef}
        onClick={() => ready && !loading && triggerScan()}
        className={`relative h-[36dvh] min-h-[220px] max-h-[380px] w-full overflow-hidden bg-[#131A16] select-none ${
          ready && !loading ? "cursor-pointer" : ""
        }`}
      >
        <video
          ref={videoRef}
          playsInline
          muted
          autoPlay
          className={`h-full w-full object-cover ${ready ? "opacity-100" : "opacity-0"} transition-opacity duration-150`}
        />

        {/* Label status pojok kiri atas (gaya tag referensi) */}
        <div className="pointer-events-none absolute left-3.5 top-3.5 z-10 flex items-center gap-2">
          <span className="inline-flex items-center gap-1.5 rounded-lg bg-[#16231B]/80 px-2.5 py-1 text-[10px] font-bold uppercase tracking-[0.12em] text-[#FDFCF9] backdrop-blur-xs">
            <span className={`h-1.5 w-1.5 rounded-full ${ready ? "bg-[#78AD8A]" : "bg-[#DEC38A]"}`} />
            {ready ? "Kamera aktif" : "Siapkan sampel"}
          </span>
        </div>

        {/* Efek kilatan singkat saat hasil berhasil dipindai */}
        {flashCue && (
          <div aria-hidden="true" className="pointer-events-none absolute inset-0 z-20 bg-white/45 transition-opacity duration-150" />
        )}

        {/* Kotak panduan pemindai di tengah */}
        {ready && (
          <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
            <div
              ref={viewfinderRef}
              className={`relative rounded-xl border border-white/75 shadow-[0_0_0_9999px_rgba(16,22,19,0.44)] ${boxSizeClass}`}
            >
              <span className="absolute -left-0.5 -top-0.5 h-5 w-5 rounded-tl-lg border-l-[3px] border-t-[3px] border-[#DEC38A]" />
              <span className="absolute -right-0.5 -top-0.5 h-5 w-5 rounded-tr-lg border-r-[3px] border-t-[3px] border-[#DEC38A]" />
              <span className="absolute -bottom-0.5 -left-0.5 h-5 w-5 rounded-bl-lg border-b-[3px] border-l-[3px] border-[#DEC38A]" />
              <span className="absolute -bottom-0.5 -right-0.5 h-5 w-5 rounded-br-lg border-b-[3px] border-r-[3px] border-[#DEC38A]" />
            </div>
            <p className="mt-2.5 rounded-full bg-[#131A16]/75 px-3.5 py-1 text-xs font-medium text-[#FDFCF9] backdrop-blur-xs">
              {autoStatus || "Arahkan kertas indikator ke dalam kotak, lalu klik Pindai"}
            </p>
          </div>
        )}

        {/* Kontrol sekunder di pojok kanan atas kamera */}
        <div
          className="absolute right-3.5 top-3.5 z-10 flex items-center gap-2"
          onClick={(e) => e.stopPropagation()}
        >
          {torchSupported && (
            <button
              type="button"
              onClick={toggleTorch}
              aria-label={torchOn ? "Matikan senter" : "Nyalakan senter"}
              title={torchOn ? "Matikan senter" : "Nyalakan senter"}
              className={`flex h-10 w-10 items-center justify-center rounded-xl border transition-colors ${
                torchOn
                  ? "border-[#DEC38A] bg-[#DEC38A] text-[#1B160A]"
                  : "border-white/20 bg-[#131A16]/65 text-white hover:bg-[#131A16]/85"
              }`}
            >
              <Icon name="flash" className="h-4 w-4" />
            </button>
          )}
          <button
            type="button"
            onClick={handleSwitchCamera}
            aria-label="Ganti kamera depan atau belakang"
            title="Ganti kamera"
            className="flex h-10 w-10 items-center justify-center rounded-xl border border-white/20 bg-[#131A16]/65 text-white transition-colors hover:bg-[#131A16]/85"
          >
            <Icon name="switch" className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={() => galleryInputRef.current?.click()}
            disabled={loading}
            aria-label="Unggah foto dari galeri"
            title="Unggah foto dari galeri"
            className="flex h-10 w-10 items-center justify-center rounded-xl border border-white/20 bg-[#131A16]/65 text-white transition-colors hover:bg-[#131A16]/85 disabled:opacity-50"
          >
            <Icon name="image" className="h-4 w-4" />
          </button>
        </div>

        {/* Fallback inline saat kamera belum siap / ditolak / non-HTTPS */}
        {!ready && (
          <div
            onClick={(e) => e.stopPropagation()}
            className="absolute inset-0 flex flex-col items-center justify-center gap-3 p-5 text-center text-[#F5F2EB]"
          >
            {camError ? (
              <>
                <div className="flex h-12 w-12 items-center justify-center rounded-xl border border-[#3F624C] bg-[#213629] text-[#DEC38A]">
                  <Icon name="camera" className="h-6 w-6" />
                </div>
                <p className="max-w-md text-xs leading-relaxed text-[#D8DFDA] sm:text-sm">{camError}</p>
                <div className="flex flex-wrap justify-center gap-2">
                  <button
                    type="button"
                    onClick={() => nativeCaptureRef.current?.click()}
                    disabled={loading}
                    className="flex min-h-[42px] items-center gap-2 rounded-xl bg-[var(--accent)] px-4 py-2 text-xs font-semibold text-[var(--accent-fg)] transition-colors hover:bg-[var(--accent-hover)] disabled:opacity-50"
                  >
                    <Icon name="camera" className="h-4 w-4" />
                    Ambil Foto / Pilih File
                  </button>
                  <button
                    type="button"
                    onClick={startStream}
                    className="flex min-h-[42px] items-center gap-2 rounded-xl border border-white/25 px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-white/10"
                  >
                    <Icon name="refresh" className="h-4 w-4" />
                    Coba Kamera Lagi
                  </button>
                </div>
              </>
            ) : (
              <div role="status" className="flex items-center gap-2 text-sm text-[#C9D6CD]">
                <span className="h-4 w-4 animate-spin rounded-full border-2 border-[#C9D6CD]/30 border-t-[#DEC38A]" />
                Menyalakan kamera...
              </div>
            )}
          </div>
        )}
      </div>

      {/* Bar aksi satu klik di bawah viewport kamera */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[var(--border)] bg-[var(--card)] px-4 py-3">
        <div className="hidden items-center gap-2 text-xs text-[var(--muted)] sm:flex">
          <span className="inline-block h-2 w-2 rounded-full bg-[var(--warm)]" />
          <span>
            Tekan <kbd className="rounded-md border border-[var(--border)] bg-[var(--bg)] px-1.5 py-0.5 font-mono text-[11px] text-[var(--text)]">Spasi</kbd> atau ketuk kamera untuk pindai cepat
          </span>
        </div>
        <div className="flex flex-1 items-center justify-end gap-2 sm:flex-none">
          <button
            type="button"
            onClick={() => galleryInputRef.current?.click()}
            disabled={loading}
            className="flex min-h-[42px] items-center gap-1.5 rounded-xl border border-[var(--border)] bg-[var(--card)] px-3.5 text-xs font-semibold text-[var(--text)] transition-colors hover:bg-[var(--surface-alt)] disabled:opacity-50 sm:inline-flex"
          >
            <Icon name="upload" className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">Galeri</span>
          </button>
          <button
            type="button"
            onClick={() => (ready ? triggerScan() : nativeCaptureRef.current?.click())}
            disabled={loading}
            className="flex min-h-[42px] flex-1 items-center justify-center gap-2 rounded-xl bg-[var(--accent)] px-6 py-2 text-sm font-semibold text-[var(--accent-fg)] transition-colors hover:bg-[var(--accent-hover)] disabled:opacity-60 sm:flex-none"
          >
            {loading ? (
              <>
                <span role="status" aria-label="Memindai" className="h-4 w-4 animate-spin rounded-full border-2 border-current/35 border-t-current" />
                Memindai...
              </>
            ) : (
              <>
                <Icon name="scan" className="h-4 w-4" />
                {ready ? "Pindai Sekarang" : "Ambil Foto & Pindai"}
                <Icon name="arrowUpRight" className="h-3.5 w-3.5 opacity-80" />
              </>
            )}
          </button>
        </div>
      </div>

      {/* Urutan kedua input file dipertahankan (0: native capture, 1: gallery) */}
      <input
        ref={nativeCaptureRef}
        type="file"
        accept="image/jpeg,image/png"
        capture="environment"
        onChange={handleInputChange}
        className="hidden"
      />
      <input
        ref={galleryInputRef}
        type="file"
        accept="image/jpeg,image/png"
        onChange={handleInputChange}
        className="hidden"
      />
    </section>
  );
}
