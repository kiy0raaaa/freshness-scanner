// src/components/CameraCapture.jsx
// Viewfinder kamera belakang otomatis tanpa tombol sentuh (§2.3, §2.4, §5.2 Tahap F).

import { useCallback, useEffect, useRef, useState } from "react";
import { BrowserMultiFormatReader } from "@zxing/browser";
import { BarcodeFormat, DecodeHintType } from "@zxing/library";
import {
  captureVideoFrame,
  evaluateTahapF,
  sampleVideoRegion,
  selectMedianFrame,
} from "../utils/imageQuality";
import { decodeBarcodeFromCanvas } from "../utils/barcodeScanner";

const STATUS_OPENING = "Membuka kamera…";
const STATUS_READY = "Arahkan barcode & kertas indikator";
const STATUS_BARCODE_OK = "Barcode terdeteksi — memindai warna kertas…";
const STATUS_SCANNING = "Memindai…";
const STATUS_SAVED = "Tersimpan. Siapkan produk berikutnya";
const BARCODE_GRACE_MS = 3000;

export default function CameraCapture({
  active = true,
  calibration = null,
  loading = false,
  serverStatus = "checking",
  lastFeedback = null,
  onTriggerScan,
  onTriggerBarcode,
  onAlert,
}) {
  const containerRef = useRef(null);
  const viewfinderRef = useRef(null);
  const videoRef = useRef(null);
  const streamRef = useRef(null);

  const [ready, setReady] = useState(false);
  const [camError, setCamError] = useState("");
  const [statusText, setStatusText] = useState(STATUS_OPENING);
  const [scanningLine, setScanningLine] = useState(false);
  const [pageVisible, setPageVisible] = useState(() =>
    typeof document !== "undefined" ? !document.hidden : true
  );

  // State re-arm & stabilitas frame (§5.2 Tahap F) + gerbang barcode sebelum scan warna
  const armedRef = useRef(true);
  const lastSavedIndexRef = useRef(null);
  const missingSinceRef = useRef(null);
  const prevCenterRef = useRef(null);
  const stableFramesRef = useRef([]);
  const cooldownUntilRef = useRef(0);
  const barcodeReaderRef = useRef(null);
  const lastBarcodeRef = useRef(null);
  const barcodeSeenAtRef = useRef(0);
  const lastAlertAtRef = useRef(0);
  const [colorScanEnabled, setColorScanEnabled] = useState(false);

  useEffect(() => {
    const onVis = () => setPageVisible(!document.hidden);
    document.addEventListener("visibilitychange", onVis);
    return () => document.removeEventListener("visibilitychange", onVis);
  }, []);

  // Terima hasil backend (accepted / rejected) untuk mengatur re-arm & pesan status
  useEffect(() => {
    if (!lastFeedback) return;
    if (lastFeedback.accepted) {
      armedRef.current = false;
      lastSavedIndexRef.current = lastFeedback.index ?? null;
      missingSinceRef.current = null;
      stableFramesRef.current = [];
      setScanningLine(false);
      setStatusText(STATUS_SAVED);
    } else if (lastFeedback.message) {
      cooldownUntilRef.current = Date.now() + 700;
      stableFramesRef.current = [];
      setScanningLine(false);
      setStatusText(lastFeedback.message);
    }
  }, [lastFeedback]);

  const stopStream = useCallback(() => {
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
    if (videoRef.current) videoRef.current.srcObject = null;
    setReady(false);
    setScanningLine(false);
    setColorScanEnabled(false);
    lastBarcodeRef.current = null;
    barcodeSeenAtRef.current = 0;
    stableFramesRef.current = [];
    prevCenterRef.current = null;
  }, []);

  const startStream = useCallback(async () => {
    const supported =
      typeof navigator !== "undefined" &&
      !!navigator.mediaDevices?.getUserMedia &&
      typeof window !== "undefined" &&
      window.isSecureContext;

    if (!supported) {
      setCamError("Kamera langsung butuh HTTPS atau localhost");
      setStatusText("Kamera tidak tersedia");
      setReady(false);
      return;
    }

    setCamError("");
    setStatusText(STATUS_OPENING);
    setReady(false);
    stopStream();

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: { ideal: "environment" },
          width: { ideal: 1280 },
          height: { ideal: 960 },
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
      setReady(true);
      setStatusText(STATUS_READY);
    } catch (err) {
      if (err?.name === "NotAllowedError" || err?.name === "PermissionDeniedError") {
        setCamError("Izin kamera ditolak");
        setStatusText("Izin kamera ditolak");
      } else {
        setCamError("Kamera tidak tersedia");
        setStatusText("Kamera tidak tersedia");
      }
      setReady(false);
    }
  }, [stopStream]);

  useEffect(() => {
    if (active && pageVisible) startStream();
    else stopStream();
    return () => stopStream();
  }, [active, pageVisible, startStream, stopStream]);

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

  // Loop Tahap F (~5 fps = 200 ms)
  useEffect(() => {
    if (!active || !ready) return;
    if (!calibration) {
      setStatusText(
        serverStatus === "offline"
          ? "Server belum terhubung"
          : serverStatus === "no-calibration"
            ? "Kalibrasi server belum tersedia"
            : STATUS_READY
      );
      return;
    }

    const sampleCanvas = document.createElement("canvas");
    const th = calibration.thresholds || {};
    const requiredStable = Math.max(2, Math.min(Number(th.stable_frames || 2), 2));
    const rearmMissingMs = Number(th.rearm_missing_s || 0.8) * 1000;
    const rearmIndexDelta = Number(th.rearm_index_delta || 0.5);

    const timer = setInterval(() => {
      if (loading) {
        setScanningLine(true);
        setStatusText(STATUS_SCANNING);
        return;
      }

      const now = Date.now();
      if (now < cooldownUntilRef.current) return;

      const video = videoRef.current;
      if (!video || !video.videoWidth) return;

      // 1. Scan barcode dulu: scan warna hanya aktif (true) jika barcode terdeteksi
      if (!barcodeReaderRef.current) {
        const hints = new Map();
        hints.set(DecodeHintType.POSSIBLE_FORMATS, [
          BarcodeFormat.CODE_128,
          BarcodeFormat.EAN_13,
          BarcodeFormat.EAN_8,
          BarcodeFormat.CODE_39,
          BarcodeFormat.QR_CODE,
        ]);
        hints.set(DecodeHintType.TRY_HARDER, true);
        barcodeReaderRef.current = new BrowserMultiFormatReader(hints);
      }

      const barcodeFrame = captureVideoFrame(video, { maxDim: 1280 });
      const code = decodeBarcodeFromCanvas(barcodeFrame.canvas, barcodeReaderRef.current);
      if (code) {
        lastBarcodeRef.current = code;
        barcodeSeenAtRef.current = now;
        setColorScanEnabled(true);
      }

      const barcodeActive =
        lastBarcodeRef.current !== null && now - barcodeSeenAtRef.current <= BARCODE_GRACE_MS;

      if (!barcodeActive) {
        if (lastBarcodeRef.current !== null) {
          lastBarcodeRef.current = null;
          barcodeSeenAtRef.current = 0;
        }
        setColorScanEnabled(false);
        stableFramesRef.current = [];
        setScanningLine(false);
        if (!armedRef.current) {
          if (missingSinceRef.current === null) missingSinceRef.current = now;
          if (now - missingSinceRef.current >= rearmMissingMs) {
            armedRef.current = true;
            missingSinceRef.current = null;
            setStatusText(STATUS_READY);
          } else {
            setStatusText(STATUS_SAVED);
          }
        } else {
          setStatusText(STATUS_READY);
        }
        return;
      }

      const crop = computeViewfinderCrop();
      const pixels = sampleVideoRegion(video, crop, sampleCanvas);
      const gate = evaluateTahapF(pixels, calibration, prevCenterRef.current);
      prevCenterRef.current = gate.centerAb;

      // Gerbang re-arm (§5.2 Tahap F.5)
      if (!armedRef.current) {
        if (!gate.passed) {
          if (missingSinceRef.current === null) missingSinceRef.current = now;
          if (now - missingSinceRef.current >= rearmMissingMs) {
            armedRef.current = true;
            missingSinceRef.current = null;
            stableFramesRef.current = [];
            setScanningLine(false);
            setStatusText(STATUS_READY);
          } else {
            setScanningLine(false);
            setStatusText(STATUS_SAVED);
          }
          return;
        }
        missingSinceRef.current = null;
        if (
          gate.liveIndex !== null &&
          lastSavedIndexRef.current !== null &&
          Math.abs(gate.liveIndex - lastSavedIndexRef.current) >= rearmIndexDelta
        ) {
          armedRef.current = true;
          stableFramesRef.current = [];
        } else {
          setScanningLine(false);
          setStatusText(STATUS_SAVED);
          return;
        }
      }

      // Belum lolos gerbang CIELAB Tahap F
      if (!gate.passed) {
        stableFramesRef.current = [];
        setScanningLine(false);
        if (gate.reason === "too_dark") {
          setStatusText("Terlalu gelap, tambah cahaya");
        } else if (gate.reason === "out_of_domain") {
          setStatusText("Warna di luar domain kalibrasi");
          if (now - lastAlertAtRef.current >= 3000) {
            lastAlertAtRef.current = now;
            onAlert?.("Warna di luar domain kalibrasi!");
          }
        } else if (gate.reason === "not_uniform") {
          setStatusText("Posisikan kertas lebih merata di kotak");
        } else {
          setStatusText(STATUS_BARCODE_OK);
        }
        return;
      }

      // Lolos warna & keseragaman: kumpulkan frame stabil berturut-turut
      const captured = captureVideoFrame(video);
      const vw = video.videoWidth || captured.width || 1;
      const vh = video.videoHeight || captured.height || 1;
      const cropNorm = {
        x: Math.max(0, Math.min(1, crop.x / vw)),
        y: Math.max(0, Math.min(1, crop.y / vh)),
        w: Math.max(0.01, Math.min(1, crop.w / vw)),
        h: Math.max(0.01, Math.min(1, crop.h / vh)),
      };
      const frameWithCrop = { ...captured, crop: cropNorm };
      if (stableFramesRef.current.length === 0 || !gate.stable) {
        stableFramesRef.current = [{ centerAb: gate.centerAb, frame: frameWithCrop }];
        setScanningLine(true);
        setStatusText("Kertas terdeteksi, tahan sebentar…");
        return;
      }

      stableFramesRef.current.push({ centerAb: gate.centerAb, frame: frameWithCrop });
      setScanningLine(true);
      setStatusText(STATUS_SCANNING);

      if (stableFramesRef.current.length >= requiredStable) {
        const best = selectMedianFrame(stableFramesRef.current);
        stableFramesRef.current = [];
        if (best) onTriggerScan(best.frame);
      }
    }, 200);

    return () => clearInterval(timer);
  }, [active, ready, loading, calibration, serverStatus, computeViewfinderCrop, onTriggerScan, onTriggerBarcode, onAlert]);

  return (
    <>
      <div ref={containerRef} id="view" className={`view ${scanningLine || loading ? "busy" : ""}`}>
        <video
          ref={videoRef}
          playsInline
          muted
          autoPlay
          style={{ opacity: ready ? 1 : 0 }}
        />

        {ready ? (
          <div ref={viewfinderRef} className="roi h-40 w-40 sm:h-48 sm:w-48">
            <span className="c" />
            <span className="c" />
            <span className="c" />
            <span className="c" />
            <span id="obj">⌖</span>
          </div>
        ) : (
          <div id="view-empty">
            <p className="muted">{camError || STATUS_OPENING}</p>
          </div>
        )}
      </div>
      {ready ? (
        <div className="mt-3 flex justify-center">
          <button
            type="button"
            disabled={loading || serverStatus !== "ok"}
            onClick={() => {
              const video = videoRef.current;
              if (!video || !video.videoWidth || loading) return;
              const crop = computeViewfinderCrop();
              const captured = captureVideoFrame(video);
              const vw = video.videoWidth || captured.width || 1;
              const vh = video.videoHeight || captured.height || 1;
              const cropNorm = {
                x: Math.max(0, Math.min(1, crop.x / vw)),
                y: Math.max(0, Math.min(1, crop.y / vh)),
                w: Math.max(0.01, Math.min(1, crop.w / vw)),
                h: Math.max(0.01, Math.min(1, crop.h / vh)),
              };
              onTriggerScan({ ...captured, crop: cropNorm });
            }}
            className="rounded-xl bg-emerald-600 px-5 py-2.5 text-sm font-semibold text-white shadow-sm hover:bg-emerald-700 disabled:opacity-50"
          >
            {loading ? "Memindai…" : "Scan Sekarang"}
          </button>
        </div>
      ) : null}

      <p id="status" role="status" data-color-scan={colorScanEnabled ? "true" : "false"}>
        {statusText}
      </p>
    </>
  );
}
