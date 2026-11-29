// src/components/UploadArea.jsx
// Area unggah: kamera langsung, kamera bawaan (fallback), galeri, dan drag-and-drop.

import { useRef, useState } from "react";
import CameraCapture from "./CameraCapture";
import Icon from "./Icon";

export default function UploadArea({ onFileSelected, disabled }) {
  const nativeCameraRef = useRef(null);
  const galleryRef = useRef(null);
  const [dragging, setDragging] = useState(false);
  const [cameraOpen, setCameraOpen] = useState(false);

  // Kamera langsung hanya jalan di HTTPS/localhost
  const liveCameraSupported =
    typeof navigator !== "undefined" &&
    !!navigator.mediaDevices?.getUserMedia &&
    typeof window !== "undefined" &&
    window.isSecureContext;

  function openCamera() {
    if (liveCameraSupported) setCameraOpen(true);
    else nativeCameraRef.current?.click(); // fallback: kamera bawaan HP
  }

  function handleInputChange(e) {
    const file = e.target.files?.[0];
    if (file) onFileSelected(file);
    e.target.value = "";
  }

  function handleDrop(e) {
    e.preventDefault();
    setDragging(false);
    if (disabled) return;
    const file = e.dataTransfer.files?.[0];
    if (file) onFileSelected(file);
  }

  return (
    <>
      <div
        onDragOver={(e) => {
          e.preventDefault();
          if (!disabled) setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={handleDrop}
        className={`rounded-2xl border-2 border-dashed p-6 text-center transition-colors sm:p-10 ${
          dragging
            ? "border-violet-500 bg-violet-50 dark:bg-violet-950"
            : "border-slate-300 bg-slate-50 dark:border-slate-700 dark:bg-slate-800/50"
        }`}
      >
        <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-violet-100 text-violet-600 dark:bg-violet-950 dark:text-violet-300">
          <Icon name="upload" className="h-7 w-7" />
        </div>

        <p className="mt-4 text-lg font-semibold text-slate-800 dark:text-slate-100">
          Foto makanan beserta kertas indikator
        </p>
        <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
          Seret foto ke sini, atau ambil langsung (JPEG / PNG, maks. 10 MB)
        </p>

        <div className="mt-6 flex flex-col gap-3 sm:flex-row sm:justify-center">
          <button
            type="button"
            disabled={disabled}
            onClick={openCamera}
            className="flex items-center justify-center gap-2 rounded-xl bg-violet-600 px-5 py-3 font-semibold text-white shadow hover:bg-violet-700 disabled:opacity-50"
          >
            <Icon name="camera" />
            Buka Kamera / Ambil Foto
          </button>
          <button
            type="button"
            disabled={disabled}
            onClick={() => galleryRef.current?.click()}
            className="flex items-center justify-center gap-2 rounded-xl border border-slate-300 bg-white px-5 py-3 font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-50 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-100 dark:hover:bg-slate-700"
          >
            <Icon name="image" />
            Pilih dari Galeri
          </button>
        </div>

        <ul className="mx-auto mt-6 max-w-md space-y-1 text-left text-xs text-slate-500 dark:text-slate-400">
          <li>• Kertas antosianin harus terlihat jelas di dalam foto (tidak tertutup makanan).</li>
          <li>• Hindari pantulan cahaya dari plastik atau penutup wadah.</li>
          <li>• Gunakan cahaya merata, jarak sekitar 15-20 cm.</li>
        </ul>

        <input ref={nativeCameraRef} type="file" accept="image/*" capture="environment" onChange={handleInputChange} className="hidden" />
        <input ref={galleryRef} type="file" accept="image/jpeg,image/png" onChange={handleInputChange} className="hidden" />
      </div>

      {cameraOpen && (
        <CameraCapture
          onClose={() => setCameraOpen(false)}
          onCapture={(file) => {
            setCameraOpen(false);
            onFileSelected(file);
          }}
          onFallback={() => {
            setCameraOpen(false);
            nativeCameraRef.current?.click();
          }}
        />
      )}
    </>
  );
}