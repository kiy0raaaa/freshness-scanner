// src/components/ScanPage.jsx
// Halaman Scan janganBasi!: kamera belakang otomatis -> /api/scan -> #photo (192 px) + #result.

import { useCallback, useEffect, useRef, useState } from "react";
import { getErrorMessage, lookupBarcode, scanImage } from "../api/scanApi";
import { safetyOf, safetyShortOf, sisaWaktuOf } from "../constants/scale";
import { canvasToJpegFile, makeThumbnailFromSource } from "../utils/imageQuality";
import CameraCapture from "./CameraCapture";
import ResultCard from "./ResultCard";

function mapRejectMessage(reason) {
  switch (reason) {
    case "too_dark":
      return "Terlalu gelap, tambah cahaya";
    case "glare":
      return "Terlalu silau, kurangi pantulan cahaya";
    case "blurry":
      return "Gambar kurang fokus";
    case "not_uniform":
      return "Warna kertas belum merata";
    case "low_confidence":
      return "Kertas belum terbaca";
    case "out_of_palette":
      return "Warna di luar domain kalibrasi";
    case "no_paper":
    case "skin":
    case "face":
    default:
      return "Arahkan produk ke kamera";
  }
}

export default function ScanPage({
  hidden = false,
  active = true,
  calibration = null,
  serverStatus = "checking",
  onSaveHistory,
  notify,
}) {
  const inFlightRef = useRef(false);
  const [loading, setLoading] = useState(false);
  const [lastScan, setLastScan] = useState(null);
  const [lastFeedback, setLastFeedback] = useState(null);

  useEffect(() => {
    if (!active) {
      setLastScan(null);
      setLastFeedback(null);
    }
  }, [active]);

  const handleTriggerScan = useCallback(
    async (frameObj) => {
      if (inFlightRef.current || !frameObj?.canvas) return;
      inFlightRef.current = true;
      setLoading(true);
      setLastScan(null);

      try {
        const file = await canvasToJpegFile(frameObj.canvas);
        const data = await scanImage(file, { crop: frameObj.crop });

        if (!data?.accepted) {
          const msg = mapRejectMessage(data?.reason);
          if (data?.reason === "out_of_palette") {
            notify?.("Warna di luar domain kalibrasi!", "err");
          }
          setLastFeedback({
            key: Date.now(),
            accepted: false,
            reason: data?.reason || "no_paper",
            message: msg,
          });
          return;
        }

        const thumb = makeThumbnailFromSource(frameObj.canvas, data.paper_box, 192);
        const scanTime = new Date().toISOString();
        const historyId = Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
        const sisaWaktu = sisaWaktuOf(data.skala, calibration);

        onSaveHistory?.({
          id: historyId,
          time: scanTime,
          skala: data.skala,
          label: data.label,
          index: data.index,
          color: data.color,
          safety: safetyOf(data.skala),
          safetyShort: safetyShortOf(data.skala),
          sisaWaktu,
          thumb,
        });

        setLastScan({ result: data, thumb });
        setLastFeedback({
          key: Date.now(),
          accepted: true,
          index: data.index,
        });
      } catch (err) {
        setLastFeedback({
          key: Date.now(),
          accepted: false,
          reason: "server_error",
          message: getErrorMessage(err),
        });
      } finally {
        inFlightRef.current = false;
        setLoading(false);
      }
    },
    [calibration, onSaveHistory]
  );

  const handleTriggerBarcode = useCallback(
    async (code, frameObj) => {
      if (inFlightRef.current) return;
      inFlightRef.current = true;
      setLoading(true);
      setLastScan(null);

      try {
        const data = await lookupBarcode(code);
        if (!data?.found) {
          setLastFeedback({
            key: Date.now(),
            accepted: false,
            reason: "barcode_not_found",
            message: `Kode ${code} tidak ditemukan`,
          });
          return;
        }

        const thumb = frameObj?.canvas ? makeThumbnailFromSource(frameObj.canvas, null, 192) : "";
        const scanTime = new Date().toISOString();
        const historyId = Date.now().toString(36) + Math.random().toString(36).slice(2, 7);

        onSaveHistory?.({
          id: historyId,
          time: scanTime,
          skala: data.skala,
          label: data.label,
          index: data.skala,
          color: { name: data.name },
          safety: safetyOf(data.skala),
          safetyShort: safetyShortOf(data.skala),
          sisaWaktu: data.sisa_waktu,
          thumb,
        });

        setLastScan({ result: { ...data, isBarcode: true }, thumb });
        setLastFeedback({
          key: Date.now(),
          accepted: true,
          index: data.skala,
        });
      } catch (err) {
        setLastFeedback({
          key: Date.now(),
          accepted: false,
          reason: "server_error",
          message: getErrorMessage(err),
        });
      } finally {
        inFlightRef.current = false;
        setLoading(false);
      }
    },
    [onSaveHistory]
  );

  return (
    <section id="scan" hidden={hidden}>
      <div className="scan-camera-section">
        <CameraCapture
          active={active}
          calibration={calibration}
          loading={loading}
          serverStatus={serverStatus}
          lastFeedback={lastFeedback}
          onTriggerScan={handleTriggerScan}
          onTriggerBarcode={handleTriggerBarcode}
          onAlert={(msg) => notify?.(msg, "err")}
        />
      </div>

      <section className="scan-info-section" aria-label="Informasi hasil pemindaian">
        <div className="prev">
          <figure>
            <div id="photo">
              {lastScan?.thumb ? (
                <img src={lastScan.thumb} alt="Kertas indikator terkunci" />
              ) : (
                <span aria-hidden="true">🧪</span>
              )}
            </div>
            <figcaption>Kertas indikator</figcaption>
          </figure>

          <div className="prev-data">
            <div id="result" aria-live="polite">
              <ResultCard data={lastScan?.result || null} calibration={calibration} />
            </div>
          </div>
        </div>
      </section>
    </section>
  );
}
