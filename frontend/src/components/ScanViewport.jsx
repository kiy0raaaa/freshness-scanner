// src/components/ScanViewport.jsx
// Slot kamera (baris 1 halaman Pindai, §7): viewfinder dengan kotak panduan
// + kolom kontrol di sampingnya (desktop) atau di bawahnya (mobile).
// Satu aksi = ambil frame, potong area kotak panduan sebagai `hint`, kirim.
// Kamera tidak pernah diblokir oleh loading.

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { captureToFile } from "../utils/imageQuality";
import Icon from "./Icon";

const clamp01 = (v) => Math.min(Math.max(v, 0), 1);

/**
 * Hitung pecahan kotak panduan (0-1) pada frame video, dipakai sebagai `hint`
 * ke backend. Video ditampilkan object-cover, jadi skala & pergeseran dihitung.
 */
export function computeHint(video, boxSize) {
  const vw = video?.videoWidth || 0;
  const vh = video?.videoHeight || 0;
  const rect = video?.getBoundingClientRect?.() || { width: 0, height: 0 };
  const cw = rect.width || 1;
  const ch = rect.height || 1;
  if (!vw || !vh) return { x: 0.3, y: 0.3, w: 0.4, h: 0.4 };

  const scale = Math.max(cw / vw, ch / vh);
  const offX = (cw - vw * scale) / 2;
  const offY = (ch - vh * scale) / 2;

  const side = Math.min(cw, ch) * boxSize;
  const boxLeft = (cw - side) / 2;
  const boxTop = (ch - side) / 2;

  let x = (boxLeft - offX) / scale / vw;
  let y = (boxTop - offY) / scale / vh;
  const w = Math.min(clamp01(side / scale / vw), 1);
  const h = Math.min(clamp01(side / scale / vh), 1);
  x = Math.min(clamp01(x), 1 - w);
  y = Math.min(clamp01(y), 1 - h);
  return { x, y, w, h };
}

/** Tombol kontrol sekunder (ikon + label), tinggi sasaran sentuh ≥ 44 px. */
function ControlButton({ icon, label, onClick, disabled, pressed, title }) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-pressed={pressed}
      title={title}
      className="flex min-h-[44px] flex-1 items-center justify-center gap-2 rounded-md border border-border bg-surface px-3 text-sm font-medium text-fg transition-colors hover:bg-surface-2 disabled:opacity-40"
    >
      <Icon name={icon} className="h-4 w-4" />
      <span className="hidden sm:inline">{label}</span>
    </button>
  );
}

/** Scrim: gelapkan area di luar kotak panduan (tanpa box-shadow tebal). */
function Scrim({ box }) {
  const outer = `calc(50% - ${box / 2}px)`;
  return (
    <div aria-hidden="true" className="pointer-events-none absolute inset-0">
      <span className="absolute inset-x-0 top-0 bg-black/55" style={{ height: outer }} />
      <span className="absolute inset-x-0 bottom-0 bg-black/55" style={{ height: outer }} />
      <span className="absolute left-0 bg-black/55" style={{ top: outer, width: outer, height: box }} />
      <span className="absolute right-0 bg-black/55" style={{ top: outer, width: outer, height: box }} />
    </div>
  );
}

export default function ScanViewport({
  onCapture,
  onFacingChange,
  onPickCamera,
  onPickGallery,
  facing = "environment",
  boxSize = 0.55,
  autoScan = false,
  autoTorch = false,
  busy = false,
  active = true,
}) {
  const videoRef = useRef(null);
  const wrapRef = useRef(null);
  const streamRef = useRef(null);
  const lastAutoRef = useRef(0);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState("");
  const [box, setBox] = useState(0);
  const [torch, setTorch] = useState({ supported: false, on: false });
  const [hidden, setHidden] = useState(false);

  // Ukuran kotak panduan (px) mengikuti sisi terkecil viewfinder.
  useLayoutEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const update = () => setBox(Math.min(el.clientWidth, el.clientHeight) * boxSize);
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, [boxSize]);

  // Hemat baterai: hentikan kamera saat tab disembunyikan.
  useEffect(() => {
    const onVis = () => setHidden(document.hidden);
    onVis();
    document.addEventListener("visibilitychange", onVis);
    return () => document.removeEventListener("visibilitychange", onVis);
  }, []);

  const live = active && !hidden;

  // Nyalakan / matikan kamera sesuai kebutuhan.
  useEffect(() => {
    if (!live) return;
    if (!navigator.mediaDevices?.getUserMedia || !window.isSecureContext) {
      setError("Kamera langsung tidak tersedia di perangkat ini. Gunakan kamera bawaan atau galeri.");
      return;
    }
    let cancelled = false;

    async function start() {
      setReady(false);
      setError("");
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: facing }, width: { ideal: 1920 }, height: { ideal: 1080 } },
          audio: false,
        });
        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        streamRef.current = stream;
        const video = videoRef.current;
        video.srcObject = stream;
        await video.play();
        const track = stream.getVideoTracks()[0];
        const caps = track?.getCapabilities ? track.getCapabilities() : {};
        if (cancelled) return;
        setTorch({ supported: Boolean(caps?.torch), on: false });
        setReady(true);
      } catch (err) {
        if (cancelled || err?.name === "AbortError") return;
        setError(
          err?.name === "NotAllowedError"
            ? "Izin kamera ditolak. Aktifkan izin kamera di pengaturan browser, atau pakai galeri."
            : "Kamera tidak dapat dibuka di perangkat ini."
        );
      }
    }

    start();
    return () => {
      cancelled = true;
      streamRef.current?.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
      setReady(false);
    };
  }, [live, facing]);

  const capture = useCallback(async () => {
    const video = videoRef.current;
    if (!video || !video.videoWidth) return;
    const hint = computeHint(video, boxSize);
    try {
      const file = await captureToFile(video, { name: `pindai-${Date.now()}.jpg` });
      onCapture?.(file, hint);
    } catch (err) {
      setError(err.message);
    }
  }, [boxSize, onCapture]);

  // Tombol Spasi / Enter di desktop.
  useEffect(() => {
    if (!live || !ready) return;
    function onKey(e) {
      const t = e.target;
      if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.isContentEditable)) return;
      if (e.code === "Space" || e.code === "Enter") {
        e.preventDefault();
        if (e.repeat) return;
        capture();
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [live, ready, capture]);

  // Nyalakan senter otomatis bila didukung dan diaktifkan di Pengaturan.
  useEffect(() => {
    if (!ready || !autoTorch || !torch.supported || torch.on) return;
    const track = streamRef.current?.getVideoTracks()[0];
    track
      ?.applyConstraints({ advanced: [{ torch: true }] })
      .then(() => setTorch((t) => ({ ...t, on: true })))
      .catch(() => {});
  }, [ready, autoTorch, torch.supported, torch.on]);

  // Mode pindai otomatis (stretch, default mati): ambil foto saat gambar di
  // kotak stabil ~0,9 detik, dengan jeda 2,5 detik antar-pindai.
  useEffect(() => {
    if (!autoScan || !live || !ready) return;
    let prev = null;
    let stableSince = 0;
    let timer = null;
    const canvas = document.createElement("canvas");
    canvas.width = 32;
    canvas.height = 32;
    const ctx = canvas.getContext("2d", { willReadFrequently: true });

    const tick = () => {
      const v = videoRef.current;
      if (v?.videoWidth) {
        const side = Math.min(v.videoWidth, v.videoHeight) * boxSize;
        ctx.drawImage(v, (v.videoWidth - side) / 2, (v.videoHeight - side) / 2, side, side, 0, 0, 32, 32);
        const cur = ctx.getImageData(0, 0, 32, 32).data;
        if (prev) {
          let diff = 0;
          for (let i = 0; i < cur.length; i += 4) {
            diff += Math.abs(cur[i] - prev[i]) + Math.abs(cur[i + 1] - prev[i + 1]) + Math.abs(cur[i + 2] - prev[i + 2]);
          }
          diff /= 32 * 32 * 3;
          const now = performance.now();
          if (diff < 6) {
            if (!stableSince) stableSince = now;
          } else {
            stableSince = 0;
          }
          if (stableSince && now - stableSince > 900 && now - lastAutoRef.current > 2500) {
            lastAutoRef.current = now;
            stableSince = 0;
            capture();
          }
        }
        prev = cur;
      }
      timer = setTimeout(tick, 200);
    };
    timer = setTimeout(tick, 250);
    return () => clearTimeout(timer);
  }, [autoScan, live, ready, boxSize, capture]);

  async function toggleTorch() {
    const track = streamRef.current?.getVideoTracks()[0];
    if (!track) return;
    const next = !torch.on;
    try {
      await track.applyConstraints({ advanced: [{ torch: next }] });
      setTorch((t) => ({ ...t, on: next }));
    } catch {
      setTorch({ supported: false, on: false });
    }
  }

  return (
    <section className="rounded-[10px] border border-border bg-surface p-3 sm:p-4">
      <div className="grid gap-3 lg:grid-cols-[1fr_16rem]">
        {/* Viewfinder */}
        <div
          ref={wrapRef}
          onClick={capture}
          className="relative aspect-[4/3] w-full cursor-pointer overflow-hidden rounded-md bg-black lg:aspect-video lg:max-h-[34vh]"
        >
          <video ref={videoRef} playsInline muted autoPlay className="h-full w-full object-cover" />

          {ready && (
            <>
              {/* Kotak panduan: menggelapkan luar kotak + sudut penanda */}
              <Scrim box={box} />
              <div
                aria-hidden="true"
                className="pointer-events-none absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 rounded-md border border-white/70"
                style={{ width: box, height: box }}
              >
                <span className="absolute -left-0.5 -top-0.5 h-7 w-7 rounded-tl-md border-l-2 border-t-2 border-white" />
                <span className="absolute -right-0.5 -top-0.5 h-7 w-7 rounded-tr-md border-r-2 border-t-2 border-white" />
                <span className="absolute -bottom-0.5 -left-0.5 h-7 w-7 rounded-bl-md border-b-2 border-l-2 border-white" />
                <span className="absolute -bottom-0.5 -right-0.5 h-7 w-7 rounded-br-md border-b-2 border-r-2 border-white" />
              </div>
              <p className="pointer-events-none absolute inset-x-0 top-3 px-4 text-center text-xs font-medium text-white">
                {autoScan
                  ? "Pindai otomatis aktif — kertas stabil di dalam kotak akan diambil sendiri"
                  : "Arahkan kertas indikator ke dalam kotak, lalu ketuk untuk memindai"}
              </p>
              {autoScan && (
                <span className="pointer-events-none absolute left-3 top-3 flex items-center gap-1.5 rounded-md bg-black/55 px-2.5 py-1 text-[11px] font-medium text-white">
                  <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-scale-5" />
                  Otomatis
                </span>
              )}
            </>
          )}

          {busy && ready && (
            <span className="pointer-events-none absolute bottom-3 right-3 flex items-center gap-2 rounded-md bg-black/55 px-2.5 py-1 text-[11px] font-medium text-white">
              <span role="status" aria-label="Memproses" className="h-3 w-3 animate-spin rounded-full border-2 border-white/40 border-t-white" />
              Menganalisis…
            </span>
          )}

          {!ready && !error && (
            <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-black">
              <span role="status" aria-label="Menyalakan kamera" className="h-9 w-9 animate-spin rounded-full border-4 border-white/25 border-t-white" />
              <p className="text-sm text-white/70">Menyalakan kamera...</p>
            </div>
          )}

          {error && (
            <div className="absolute inset-0 flex flex-col items-center justify-center gap-4 bg-black/95 p-6 text-center text-white">
              <Icon name="alert" className="h-9 w-9 text-scale-3" />
              <p className="max-w-sm text-sm">{error}</p>
              <div className="flex flex-wrap justify-center gap-3">
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onPickCamera?.();
                  }}
                  className="min-h-[44px] rounded-md border border-white/40 px-4 text-sm font-semibold"
                >
                  Buka kamera bawaan
                </button>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onPickGallery?.();
                  }}
                  className="min-h-[44px] rounded-md bg-white px-4 text-sm font-semibold text-black"
                >
                  Pilih dari galeri
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Kolom kontrol: di samping viewfinder (desktop) / di bawahnya (mobile) */}
        <div className="flex flex-col gap-2">
          <button
            type="button"
            onClick={capture}
            disabled={!ready}
            className="flex min-h-[48px] items-center justify-center gap-2 rounded-md bg-fg px-4 text-sm font-semibold text-bg transition-colors hover:opacity-90 disabled:opacity-40"
          >
            <Icon name="scan" className="h-5 w-5" />
            Pindai
          </button>

          <div className="flex gap-2">
            <ControlButton icon="image" label="Galeri" onClick={() => onPickGallery?.()} />
            <ControlButton
              icon="zap"
              label="Flash"
              onClick={toggleTorch}
              disabled={!torch.supported}
              pressed={torch.on}
              title={torch.supported ? "Nyalakan/matikan flash" : "Flash tidak didukung perangkat ini"}
            />
            <ControlButton
              icon="switch"
              label="Kamera"
              onClick={() => onFacingChange?.(facing === "environment" ? "user" : "environment")}
              title="Ganti kamera depan/belakang"
            />
          </div>

          <p className="text-xs text-muted">
            <span className="hidden lg:inline">Spasi = pindai. </span>
            Ketuk kotak untuk memindai langsung.
          </p>
        </div>
      </div>
    </section>
  );
}
