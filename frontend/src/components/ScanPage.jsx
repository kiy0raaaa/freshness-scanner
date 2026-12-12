// src/components/ScanPage.jsx
// Halaman Scan janganBasi!: kotak pemindai kertas indikator -> status -> panel hasil
// (#photo + #result) tersambung ke /api/scan, lengkap dengan koreksi area & zoom.

import { useCallback, useMemo, useRef, useState } from "react";
import { getErrorMessage, scanImage } from "../api/scanApi";
import { safetyOf, sisaWaktuOf } from "../constants/scale";
import { triggerBeep, triggerVibration } from "../utils/feedback";
import { fileToImage, makeThumbnailFromSource, prepareImageForUpload } from "../utils/imageQuality";
import CameraCapture from "./CameraCapture";
import CropSelector from "./CropSelector";
import Icon from "./Icon";
import Modal from "./Modal";
import ResultCard from "./ResultCard";

const MAX_SIZE = 10 * 1024 * 1024;
const ALLOWED_TYPES = ["image/jpeg", "image/png"];
const DEFAULT_CROP = { x: 0.25, y: 0.25, w: 0.5, h: 0.5 };

export default function ScanPage({
  hidden = false,
  active = true,
  devMode = false,
  settings,
  onSettingChange,
  onSaveHistory,
  onUpdateHistory,
  notify,
  serverStatus,
}) {
  const inFlightRef = useRef(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [lastScan, setLastScan] = useState(null);
  const [zoomOpen, setZoomOpen] = useState(false);
  const [manualAdjust, setManualAdjust] = useState(null);
  const [flashCue, setFlashCue] = useState(false);
  const [shaking, setShaking] = useState(false);

  const serverWarning =
    serverStatus === "offline"
      ? "Server backend belum terhubung. Periksa server atau ubah URL di Settings."
      : serverStatus === "no-model"
        ? devMode
          ? "Model belum dimuat di server. Buka tab Dataset untuk melatih atau mengaktifkan model."
          : "Model klasifikasi belum siap di server. Coba lagi nanti atau hubungi pengembang."
        : "";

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

        onSaveHistory({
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
        });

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

  function handleCopy() {
    if (!lastScan?.result) return;
    const r = lastScan.result;
    const text = [
      `Nama produk: ${lastScan.name.trim() || "Tanpa nama"}`,
      `Keamanan: ${safetyOf(r.skala)} - ${r.label}`,
      `Sisa waktu: ${sisaWaktuOf(r.skala)}`,
      `Skala kesegaran: ${r.skala} dari 5`,
      `Rekomendasi: ${r.action_recommendation}`,
      r.detected_color ? `Warna kertas: ${r.detected_color.name} (${r.detected_color.hex})` : null,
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
  const photo = lastScan?.thumb || lastScan?.previewUrl;
  // Halaman Scan selalu memindai otomatis: cukup arahkan kamera ke kertas antosianin.
  const camSettings = useMemo(() => ({ ...settings, autoScan: true }), [settings]);

  return (
    <section id="scan" hidden={hidden}>
      <CameraCapture
        active={active}
        settings={camSettings}
        loading={loading}
        flashCue={flashCue}
        errorMessage={error || serverWarning}
        onCaptureFrame={handleCaptureFrame}
        onFileSelected={handleFileSelected}
        onSettingChange={onSettingChange}
      />

      <div className="prev">
        <figure>
          <div id="photo">
            {photo ? (
              <img
                src={photo}
                alt="Produk pada pemindaian terakhir"
                onLoad={(e) => {
                  const imgEl = e.currentTarget;
                  if (imgEl.naturalWidth && imgEl.naturalHeight) {
                    const ratio = imgEl.naturalWidth / imgEl.naturalHeight;
                    setLastScan((prev) => (prev ? { ...prev, aspectRatio: ratio } : prev));
                  }
                }}
              />
            ) : (
              <span aria-hidden="true">🧪</span>
            )}
          </div>
          <figcaption>Produk sebelum</figcaption>
        </figure>

        <div className="prev-data">
          <div id="result" aria-live="polite">
            <ResultCard
              data={lastScan?.result || null}
              loading={loading}
              confidenceThreshold={settings?.confidenceThreshold ?? 60}
              sampleName={lastScan?.name || ""}
              onSampleNameChange={handleNameChange}
              onCopy={handleCopy}
              shaking={shaking}
            />
          </div>

          {lastScan?.previewUrl && (
            <div id="hist-actions">
              <button type="button" className="btn" onClick={() => setZoomOpen(true)}>
                <Icon name="zoom" className="h-4 w-4" />
                Perbesar
              </button>
              {displayBox && (
                <button
                  type="button"
                  className="btn"
                  onClick={() => setManualAdjust({ ...lastScan, rect: displayBox })}
                >
                  <Icon name="crop" className="h-4 w-4" />
                  Koreksi area
                </button>
              )}
            </div>
          )}
        </div>
      </div>

      {zoomOpen && lastScan && (
        <ZoomModal
          src={lastScan.previewUrl}
          initialRect={displayBox || DEFAULT_CROP}
          onClose={() => setZoomOpen(false)}
          onRescan={handleReanalyzeFromZoom}
        />
      )}

      {manualAdjust && (
        <Modal onClose={() => setManualAdjust(null)} title="Tandai kertas indikator">
          <p className="muted">Sesuaikan kotak agar tepat menutupi kertas antosianin.</p>
          <div className="modal-stage">
            <CropSelector
              src={manualAdjust.previewUrl || lastScan?.previewUrl}
              rect={manualAdjust.rect}
              onChange={(rect) => setManualAdjust((m) => ({ ...m, rect }))}
            />
          </div>
          <div id="hist-actions" style={{ justifyContent: "flex-end" }}>
            <button type="button" className="btn" onClick={() => setManualAdjust(null)}>
              Batal
            </button>
            <button
              type="button"
              className="btn primary"
              onClick={() =>
                manualAdjust.file
                  ? handleConfirmManualCrop()
                  : handleReanalyzeFromZoom(manualAdjust.rect)
              }
            >
              Pindai Sekarang
            </button>
          </div>
        </Modal>
      )}
    </section>
  );
}

function ZoomModal({ src, initialRect, onClose, onRescan }) {
  const [rect, setRect] = useState(initialRect);
  const [editing, setEditing] = useState(false);

  return (
    <Modal title="Detail foto pindai" onClose={onClose}>
      <div className="modal-stage">
        <CropSelector src={src} rect={rect} onChange={setRect} readOnly={!editing} />
      </div>
      <div id="hist-actions" style={{ justifyContent: "flex-end" }}>
        {!editing ? (
          <button type="button" className="btn" onClick={() => setEditing(true)}>
            <Icon name="crop" className="h-4 w-4" />
            Koreksi area kertas
          </button>
        ) : (
          <button type="button" className="btn primary" onClick={() => onRescan(rect)}>
            <Icon name="scan" className="h-4 w-4" />
            Analisis ulang area ini
          </button>
        )}
      </div>
    </Modal>
  );
}
