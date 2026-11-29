// src/components/CameraCapture.jsx
// Kamera langsung di browser dengan kotak panduan.
// Butuh HTTPS, atau localhost. Jika gagal, pengguna diarahkan ke kamera bawaan HP.

import { useEffect, useRef, useState } from "react";
import Icon from "./Icon";

export default function CameraCapture({ onCapture, onClose, onFallback }) {
  const videoRef = useRef(null);
  const streamRef = useRef(null);
  const [facing, setFacing] = useState("environment");
  const [ready, setReady] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    let cancelled = false;

    async function start() {
      setReady(false);
      setError("");
      try {
        streamRef.current?.getTracks().forEach((t) => t.stop());
        const stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: facing }, width: { ideal: 1920 }, height: { ideal: 1080 } },
          audio: false,
        });
        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        streamRef.current = stream;
        videoRef.current.srcObject = stream;
        await videoRef.current.play();
        if (!cancelled) setReady(true);
      } catch (err) {
        if (cancelled) return;
        setError(
          err.name === "NotAllowedError"
            ? "Izin kamera ditolak. Aktifkan izin kamera di pengaturan browser."
            : "Kamera tidak dapat dibuka di perangkat ini."
        );
      }
    }

    start();
    return () => {
      cancelled = true;
      streamRef.current?.getTracks().forEach((t) => t.stop());
    };
  }, [facing]);

  function capture() {
    const video = videoRef.current;
    if (!video || !video.videoWidth) return;
    const canvas = document.createElement("canvas");
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    canvas.getContext("2d").drawImage(video, 0, 0);
    canvas.toBlob(
      (blob) => {
        if (blob) onCapture(new File([blob], `foto-${Date.now()}.jpg`, { type: "image/jpeg" }));
      },
      "image/jpeg",
      0.92
    );
  }

  return (
    <div className="fixed inset-0 z-50 flex flex-col bg-black">
      <div className="relative flex-1 overflow-hidden">
        <video ref={videoRef} playsInline muted autoPlay className="h-full w-full object-cover" />

        {ready && (
          <>
            <div className="pointer-events-none absolute left-1/2 top-1/2 h-44 w-44 -translate-x-1/2 -translate-y-1/2 rounded-2xl border-2 border-dashed border-white/80 sm:h-56 sm:w-56" />
            <p className="pointer-events-none absolute inset-x-0 top-20 text-center text-sm font-medium text-white drop-shadow">
              Pastikan kertas indikator terlihat jelas di dalam foto
            </p>
          </>
        )}

        {error && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-4 bg-black/80 p-6 text-center text-white">
            <Icon name="alert" className="h-10 w-10 text-amber-400" />
            <p className="max-w-sm text-sm">{error}</p>
            <div className="flex gap-3">
              <button type="button" onClick={onFallback} className="rounded-xl bg-violet-600 px-4 py-2 text-sm font-semibold">
                Pakai kamera bawaan
              </button>
              <button type="button" onClick={onClose} className="rounded-xl border border-white/40 px-4 py-2 text-sm font-semibold">
                Tutup
              </button>
            </div>
          </div>
        )}

        <button
          type="button"
          onClick={onClose}
          aria-label="Tutup kamera"
          className="absolute left-4 top-4 rounded-full bg-black/50 p-2.5 text-white"
        >
          <Icon name="x" />
        </button>
      </div>

      <div className="flex items-center justify-center gap-10 bg-black py-6">
        <span className="w-12" />
        <button
          type="button"
          onClick={capture}
          disabled={!ready}
          aria-label="Ambil foto"
          className="h-16 w-16 rounded-full border-4 border-white bg-white/20 transition active:scale-95 disabled:opacity-40"
        />
        <button
          type="button"
          onClick={() => setFacing((f) => (f === "environment" ? "user" : "environment"))}
          aria-label="Ganti kamera"
          className="flex h-12 w-12 items-center justify-center rounded-full bg-white/15 text-white"
        >
          <Icon name="switch" />
        </button>
      </div>
    </div>
  );
}