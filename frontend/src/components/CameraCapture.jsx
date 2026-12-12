// src/components/CameraCapture.jsx
// Viewfinder kertas indikator: satu kotak pemindai dengan sudut bidik, tombol rana,
// dan pemindaian otomatis. Mengikuti struktur prototipe (.view/.c/#obj/#status).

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
  errorMessage = "",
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

  useEffect(() => {
    if (settings?.cameraFacing) setFacing(settings.cameraFacing);
  }, [settings?.cameraFacing]);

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
        video: { facingMode: { ideal: facing }, width: { ideal: 1600 }, height: { ideal: 1200 } },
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
      const canTorch = !!track?.getCapabilities?.().torch;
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

  useEffect(() => {
    if (active && pageVisible) startStream();
    else stopStream();
    return () => stopStream();
  }, [active, pageVisible, startStream, stopStream]);

  /** Koordinat crop 0-1 dari kotak panduan di atas video yang di-object-cover. */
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
    onCaptureFrame(video, computeViewfinderCrop());
  }, [ready, loading, computeViewfinderCrop, onCaptureFrame]);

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

  // Mode pindai otomatis: kertas stabil di dalam kotak, jeda 2,5 detik antar-scan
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
        setAutoStatus("Isi kotak dengan kertas indikator");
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
      /* abaikan bila torch gagal */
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
  const statusText =
    errorMessage || autoStatus || "Arahkan kertas indikator ke dalam kotak, lalu tekan Pindai";

  return (
    <>
      <div
        ref={containerRef}
        id="view"
        className={`view ${loading ? "busy" : ""}`}
        onClick={() => ready && !loading && triggerScan()}
        style={{ cursor: ready && !loading ? "pointer" : "default" }}
      >
        <video
          ref={videoRef}
          playsInline
          muted
          autoPlay
          style={{ opacity: ready ? 1 : 0 }}
        />

        <span className="vtag">{ready ? "Kamera aktif" : "Kertas indikator"}</span>

        <div className="vctl" onClick={(e) => e.stopPropagation()}>
          {torchSupported && (
            <button
              type="button"
              onClick={toggleTorch}
              className={torchOn ? "on" : ""}
              aria-label={torchOn ? "Matikan senter" : "Nyalakan senter"}
              title={torchOn ? "Matikan senter" : "Nyalakan senter"}
            >
              <Icon name="flash" className="h-4 w-4" />
            </button>
          )}
          <button
            type="button"
            onClick={handleSwitchCamera}
            aria-label="Ganti kamera depan atau belakang"
            title="Ganti kamera"
          >
            <Icon name="switch" className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={() => galleryInputRef.current?.click()}
            disabled={loading}
            aria-label="Unggah foto dari galeri"
            title="Unggah foto dari galeri"
          >
            <Icon name="image" className="h-4 w-4" />
          </button>
        </div>

        {flashCue && <div aria-hidden="true" className="flash" />}

        {ready ? (
          <div ref={viewfinderRef} className={`roi ${boxSizeClass}`}>
            <span className="c" />
            <span className="c" />
            <span className="c" />
            <span className="c" />
            <span id="obj">⌖</span>
          </div>
        ) : (
          <div id="view-empty" onClick={(e) => e.stopPropagation()}>
            {camError ? (
              <>
                <p className="muted">{camError}</p>
                <div id="hist-actions" style={{ justifyContent: "center" }}>
                  <button
                    type="button"
                    className="btn primary"
                    onClick={() => nativeCaptureRef.current?.click()}
                    disabled={loading}
                  >
                    <Icon name="camera" className="h-4 w-4" />
                    Ambil Foto / Pilih File
                  </button>
                  <button type="button" className="btn" onClick={startStream}>
                    <Icon name="refresh" className="h-4 w-4" />
                    Coba Kamera Lagi
                  </button>
                </div>
              </>
            ) : (
              <p className="muted">Menyalakan kamera...</p>
            )}
          </div>
        )}

        <button
          type="button"
          className="shutter"
          onClick={(e) => {
            e.stopPropagation();
            if (ready) triggerScan();
            else nativeCaptureRef.current?.click();
          }}
          disabled={loading}
        >
          {loading ? "Memindai..." : ready ? "Pindai" : "Ambil Foto"}
        </button>
      </div>

      <p id="status" role="status">
        {statusText}
      </p>

      {/* Urutan input file dipertahankan (0: kamera bawaan, 1: galeri) */}
      <input
        ref={nativeCaptureRef}
        type="file"
        accept="image/jpeg,image/png"
        capture="environment"
        onChange={handleInputChange}
        hidden
      />
      <input
        ref={galleryInputRef}
        type="file"
        accept="image/jpeg,image/png"
        onChange={handleInputChange}
        hidden
      />
    </>
  );
}
