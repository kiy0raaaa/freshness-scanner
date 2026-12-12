// src/components/DatasetPage.jsx
// Halaman pengelolaan dataset & pelatihan model ML (mengadopsi blok sorotan & kartu kalkulator dari desain referensi).

import { useCallback, useEffect, useRef, useState } from "react";
import {
  activateModel,
  deleteDatasetImage,
  getDatasetImages,
  getDatasetStats,
  getErrorMessage,
  getTrainingStatus,
  importDatasetFolder,
  listModels,
  resolveApiUrl,
  startTraining,
  updateDatasetCrop,
  uploadDatasetFiles,
} from "../api/scanApi";
import { SCALE_GUIDE, SCALE_STYLES } from "../constants/scale";
import CropSelector from "./CropSelector";
import Icon from "./Icon";

const DEFAULT_CROP = { x: 0.25, y: 0.25, w: 0.5, h: 0.5 };

function sufficiencyBadge(count) {
  if (count >= 30) {
    return {
      text: "Cukup",
      cls: "border-[#BDD1C3] bg-[#E9EFE9] text-[#1D3225] dark:border-[#345440] dark:bg-[#1E3025] dark:text-[#DCECE1]",
    };
  }
  if (count >= 10) {
    return {
      text: "Terbatas (< 30)",
      cls: "border-[#E3D5B6] bg-[#F7F1E3] text-[#433415] dark:border-[#5D4C29] dark:bg-[#2C2516] dark:text-[#F4E6C8]",
    };
  }
  return {
    text: "Kurang (< 10)",
    cls: "border-[var(--danger-border)] bg-[var(--danger-soft)] text-[var(--danger)]",
  };
}

export default function DatasetPage({ notify, onDatasetUpdated, onModelActivated, serverStatus, refreshKey = 0 }) {
  const [stats, setStats] = useState({ counts: {}, total: 0, warnings: [] });
  const [imagesByScale, setImagesByScale] = useState({});
  const [expandedScale, setExpandedScale] = useState(null);
  const [uploadingScale, setUploadingScale] = useState(null);
  const [dragScale, setDragScale] = useState(null);
  const [cropTarget, setCropTarget] = useState(null); // { id, thumbUrl, rect }

  // Pelatihan & versi model
  const [roiRatio, setRoiRatio] = useState(0.5);
  const [testSize, setTestSize] = useState(0.2);
  const [doAugment, setDoAugment] = useState(true);
  const [autoActivate, setAutoActivate] = useState(true);
  const [trainJob, setTrainJob] = useState(null);
  const [modelsData, setModelsData] = useState({ active_version: null, models: [] });
  const [loadingPage, setLoadingPage] = useState(true);
  const [busyAction, setBusyAction] = useState(false);

  const pollRef = useRef(null);

  const refreshAll = useCallback(async () => {
    try {
      const [sData, imgs, mData] = await Promise.all([
        getDatasetStats(),
        getDatasetImages(),
        listModels(),
      ]);
      setStats(sData);
      const grouped = { 1: [], 2: [], 3: [], 4: [], 5: [] };
      for (const item of imgs) {
        grouped[item.scale]?.push(item);
      }
      setImagesByScale(grouped);
      setModelsData(mData);
    } catch {
      /* server mungkin sedang offline; status di banner */
    } finally {
      setLoadingPage(false);
    }
  }, []);

  useEffect(() => {
    refreshAll();
    return () => clearInterval(pollRef.current);
  }, [refreshAll, refreshKey]);

  async function handleUploadFiles(scale, fileList) {
    const files = Array.from(fileList || []).filter((f) =>
      ["image/jpeg", "image/png"].includes(f.type) || /\.(jpe?g|png)$/i.test(f.name)
    );
    if (!files.length) {
      notify("Pilih file foto berformat JPEG atau PNG.", "error");
      return;
    }
    setUploadingScale(scale);
    try {
      const res = await uploadDatasetFiles(scale, files);
      const count = res.uploaded?.length || files.length;
      notify(`${count} foto diunggah ke Skala ${scale}`);
      await refreshAll();
      onDatasetUpdated?.();
      setExpandedScale(scale);
    } catch (err) {
      notify(getErrorMessage(err), "error");
    } finally {
      setUploadingScale(null);
    }
  }

  async function handleImportFolder() {
    setBusyAction(true);
    try {
      const res = await importDatasetFolder();
      notify(`Impor selesai: ${res.imported} thumbnail baru diproses`);
      await refreshAll();
      onDatasetUpdated?.();
    } catch (err) {
      notify(getErrorMessage(err), "error");
    } finally {
      setBusyAction(false);
    }
  }

  async function handleDeleteImage(img) {
    if (!window.confirm(`Hapus foto "${img.filename}" dari Skala ${img.scale}?`)) return;
    try {
      await deleteDatasetImage(img.id);
      notify("Foto dihapus dari dataset");
      await refreshAll();
      onDatasetUpdated?.();
    } catch (err) {
      notify(getErrorMessage(err), "error");
    }
  }

  async function handleSaveCrop() {
    if (!cropTarget) return;
    try {
      await updateDatasetCrop(cropTarget.id, cropTarget.rect);
      notify("Kotak kertas indikator disimpan");
      setCropTarget(null);
      await refreshAll();
    } catch (err) {
      notify(getErrorMessage(err), "error");
    }
  }

  async function handleStartTrain() {
    clearInterval(pollRef.current);
    try {
      const { job_id } = await startTraining({
        roi_ratio: roiRatio,
        test_size: testSize,
        augment: doAugment,
        auto_activate: autoActivate,
      });
      setTrainJob({ job_id, status: "running", pct: 5, msg: "Memulai pelatihan...", result: null });

      pollRef.current = setInterval(async () => {
        try {
          const st = await getTrainingStatus(job_id);
          setTrainJob(st);
          if (st.status === "completed" || st.status === "failed") {
            clearInterval(pollRef.current);
            if (st.status === "completed") {
              notify(`Pelatihan selesai (${st.result?.version})`);
              await refreshAll();
              if (st.result?.activated) onModelActivated?.();
            } else {
              notify(st.error || "Pelatihan gagal", "error");
            }
          }
        } catch {
          clearInterval(pollRef.current);
        }
      }, 650);
    } catch (err) {
      notify(getErrorMessage(err), "error");
    }
  }

  async function handleActivateVersion(version) {
    setBusyAction(true);
    try {
      await activateModel(version);
      notify(`Model ${version} aktif dipakai tanpa restart server`);
      await refreshAll();
      onModelActivated?.();
    } catch (err) {
      notify(getErrorMessage(err), "error");
    } finally {
      setBusyAction(false);
    }
  }

  if (loadingPage) {
    return (
      <div role="status" className="card-editorial rounded-2xl p-8 text-center text-sm text-[var(--muted)]">
        Memuat data dataset & model...
      </div>
    );
  }

  const isTraining = trainJob && ["queued", "running"].includes(trainJob.status);
  const completedResult = trainJob?.status === "completed" ? trainJob.result : null;

  return (
    <div className="space-y-5">
      {serverStatus === "offline" && (
        <div role="alert" className="flex items-center gap-2 rounded-xl border border-[var(--danger-border)] bg-[var(--danger-soft)] px-4 py-3 text-xs font-medium text-[var(--danger)]">
          <Icon name="alert" className="h-4 w-4 shrink-0" />
          Server backend tidak terhubung. Pengelolaan dataset & pelatihan membutuhkan server aktif.
        </div>
      )}

      {/* Header halaman gaya editorial */}
      <section className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="eyebrow text-[var(--muted)]">Bank Foto & Pelatihan ML</p>
          <h1 className="mt-0.5 text-2xl font-extrabold tracking-tight text-[var(--text)] sm:text-3xl">
            Latih model{" "}
            <span className="font-editorial text-[1.2em] text-[var(--accent-italic)]">dengan fotomu.</span>
          </h1>
          <p className="mt-1 max-w-2xl text-xs leading-relaxed text-[var(--muted)]">
            Dataset berisi foto contoh kertas antosianin per skala 1–5 agar model Random Forest / k-NN mengenali warna indikator di kondisi cahaya nyatamu. Total tersimpan:{" "}
            <strong className="text-[var(--text)]">{stats.total || 0} foto</strong>.
          </p>
        </div>
        <button
          type="button"
          onClick={handleImportFolder}
          disabled={busyAction || serverStatus === "offline"}
          className="flex min-h-[42px] shrink-0 items-center justify-center gap-2 rounded-xl border border-[var(--border)] bg-[var(--card)] px-4 text-xs font-semibold text-[var(--text)] transition-colors hover:bg-[var(--surface-alt)] disabled:opacity-50"
        >
          <Icon name="folder" className="h-4 w-4" />
          Impor dari folder dataset/
        </button>
      </section>

      {stats.warnings?.length > 0 && (
        <div className="rounded-xl border border-[var(--border-strong)] bg-[var(--warm-soft)] p-3.5 text-xs text-[var(--text)]">
          <p className="font-bold">Catatan kecukupan data:</p>
          <ul className="mt-1 space-y-0.5 text-[var(--muted)]">
            {stats.warnings.map((w) => (
              <li key={w}>• {w}</li>
            ))}
          </ul>
        </div>
      )}

      {/* Lima kartu kelas (Skala 5 sampai 1) */}
      <div className="grid gap-3.5 sm:grid-cols-2 lg:grid-cols-3">
        {SCALE_GUIDE.map((g) => {
          const items = imagesByScale[g.skala] || [];
          const count = stats.counts?.[String(g.skala)] ?? items.length;
          const badge = sufficiencyBadge(count);
          const style = SCALE_STYLES[g.skala];
          const isDragOver = dragScale === g.skala;
          const isOpen = expandedScale === g.skala;

          return (
            <section
              key={g.skala}
              onDragOver={(e) => {
                e.preventDefault();
                setDragScale(g.skala);
              }}
              onDragLeave={() => setDragScale(null)}
              onDrop={(e) => {
                e.preventDefault();
                setDragScale(null);
                handleUploadFiles(g.skala, e.dataTransfer.files);
              }}
              className={`card-editorial flex flex-col justify-between rounded-2xl p-4 transition-colors ${
                isDragOver ? "border-[var(--accent)] bg-[var(--accent-soft)]" : ""
              }`}
            >
              <div>
                <div className="flex items-start justify-between gap-2">
                  <div className="flex min-w-0 items-center gap-2.5">
                    <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-sm font-extrabold ${style.badge}`}>
                      {g.skala}
                    </span>
                    <div className="min-w-0">
                      <h3 className="truncate text-sm font-extrabold text-[var(--text)]">{g.nama}</h3>
                      <p className="text-xs text-[var(--muted)]">{count} foto sampel</p>
                    </div>
                  </div>
                  <span className={`shrink-0 rounded-lg border px-2 py-0.5 text-[11px] font-semibold ${badge.cls}`}>
                    {badge.text}
                  </span>
                </div>

                {/* Strip thumbnail contoh */}
                <div className="mt-3 flex min-h-[54px] items-center gap-1.5 overflow-x-auto rounded-xl bg-[var(--card-subtle)] p-2">
                  {items.length > 0 ? (
                    items.slice(0, 4).map((img) => (
                      <img
                        key={img.id}
                        src={resolveApiUrl(img.thumb_url)}
                        alt={img.filename}
                        loading="lazy"
                        className="h-11 w-11 shrink-0 rounded-lg border border-[var(--border)] object-cover"
                      />
                    ))
                  ) : (
                    <p className="px-1 text-xs text-[var(--muted)]">Seret foto ke kartu ini atau klik Unggah</p>
                  )}
                </div>
              </div>

              <div className="mt-3.5 flex flex-wrap gap-2 border-t border-[var(--border)] pt-3">
                <label className="flex min-h-[40px] flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-xl bg-[var(--accent)] px-3 text-xs font-semibold text-[var(--accent-fg)] transition-colors hover:bg-[var(--accent-hover)]">
                  <Icon name="upload" className="h-4 w-4" />
                  {uploadingScale === g.skala ? "Mengunggah..." : "Unggah Foto"}
                  <input
                    type="file"
                    multiple
                    accept="image/jpeg,image/png"
                    disabled={uploadingScale === g.skala}
                    onChange={(e) => {
                      handleUploadFiles(g.skala, e.target.files);
                      e.target.value = "";
                    }}
                    className="hidden"
                  />
                </label>

                <button
                  type="button"
                  onClick={() => setExpandedScale(isOpen ? null : g.skala)}
                  disabled={items.length === 0}
                  className="min-h-[40px] rounded-xl border border-[var(--border)] bg-[var(--card)] px-3 text-xs font-semibold text-[var(--text)] transition-colors hover:bg-[var(--surface-alt)] disabled:opacity-40"
                >
                  {isOpen ? "Tutup Galeri" : `Galeri (${items.length})`}
                </button>
              </div>
            </section>
          );
        })}
      </div>

      {/* Galeri kelas yang dipilih (periksa crop & hapus foto) */}
      {expandedScale !== null && (
        <section className="card-editorial rounded-2xl p-4 sm:p-5">
          <div className="flex items-center justify-between gap-2 pb-3">
            <h3 className="text-sm font-extrabold text-[var(--text)]">
              Galeri Dataset Skala {expandedScale} ({(imagesByScale[expandedScale] || []).length} foto)
            </h3>
            <button
              type="button"
              onClick={() => setExpandedScale(null)}
              className="flex h-10 w-10 items-center justify-center rounded-xl border border-[var(--border)] text-[var(--text)] hover:bg-[var(--surface-alt)]"
              aria-label="Tutup galeri"
            >
              <Icon name="x" className="h-4 w-4" />
            </button>
          </div>

          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 md:grid-cols-5">
            {(imagesByScale[expandedScale] || []).map((img) => (
              <div key={img.id} className="overflow-hidden rounded-xl border border-[var(--border)] bg-[var(--card-subtle)] p-2">
                <div className="relative aspect-square w-full overflow-hidden rounded-lg bg-[#131A16]">
                  <img
                    src={resolveApiUrl(img.thumb_url)}
                    alt={img.filename}
                    loading="lazy"
                    className="h-full w-full object-contain"
                  />
                  {img.crop && (
                    <span
                      style={{
                        left: `${img.crop.x * 100}%`,
                        top: `${img.crop.y * 100}%`,
                        width: `${img.crop.w * 100}%`,
                        height: `${img.crop.h * 100}%`,
                      }}
                      className="pointer-events-none absolute rounded border-2 border-[#DEC38A]"
                    />
                  )}
                </div>
                <p className="mt-1.5 truncate text-[11px] font-semibold text-[var(--text)]" title={img.filename}>
                  {img.filename}
                </p>
                <div className="mt-1.5 flex gap-1.5">
                  <button
                    type="button"
                    onClick={() =>
                      setCropTarget({
                        id: img.id,
                        thumbUrl: resolveApiUrl(img.thumb_url),
                        rect: img.crop || DEFAULT_CROP,
                      })
                    }
                    className="flex min-h-[34px] flex-1 items-center justify-center gap-1 rounded-lg border border-[var(--border)] bg-[var(--card)] text-[11px] font-semibold text-[var(--text)] hover:bg-[var(--surface-alt)]"
                  >
                    <Icon name="crop" className="h-3.5 w-3.5" />
                    Kotak
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDeleteImage(img)}
                    aria-label={`Hapus ${img.filename}`}
                    className="flex min-h-[34px] w-9 items-center justify-center rounded-lg border border-[var(--danger-border)] bg-[var(--danger-soft)] text-[var(--danger)]"
                  >
                    <Icon name="trash" className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Blok Highlight Pelatihan Model (gaya blok Forest Green + kartu putih seperti screenshot 2 referensi) */}
      <section className="rounded-2xl border border-[var(--band-border)] bg-[var(--band-bg)] p-5 text-[var(--band-text)] sm:p-8">
        <div className="grid items-center gap-6 lg:grid-cols-12">
          {/* Sisi kiri: Copywriting editorial & tombol aksi utama */}
          <div className="space-y-3 lg:col-span-5">
            <p className="eyebrow text-[var(--band-italic)]">Latih Ulang Klasifikasi</p>
            <h2 className="text-2xl font-extrabold leading-tight tracking-tight sm:text-3xl">
              Data nyata.{" "}
              <span className="font-editorial block text-[1.18em] text-[var(--band-italic)]">
                Prediksi lebih akurat.
              </span>
            </h2>
            <p className="text-xs leading-relaxed text-[var(--band-muted)] sm:text-sm">
              Sistem membandingkan Random Forest dan k-NN menggunakan macro-F1 cross-validation, lalu menyimpan profil warna asli dari setiap kelas skala.
            </p>

            <div className="pt-2">
              <button
                type="button"
                onClick={handleStartTrain}
                disabled={isTraining || serverStatus === "offline"}
                className="flex min-h-[44px] items-center gap-2 rounded-xl bg-[#FDFCF9] px-5 text-sm font-bold text-[#253D2E] transition-opacity hover:opacity-90 disabled:opacity-50"
              >
                {isTraining ? (
                  <>
                    <span className="h-4 w-4 animate-spin rounded-full border-2 border-[#253D2E]/30 border-t-[#253D2E]" />
                    Melatih Model...
                  </>
                ) : (
                  <>
                    <Icon name="scan" className="h-4 w-4" />
                    Latih Model Baru
                    <Icon name="arrowUpRight" className="h-3.5 w-3.5" />
                  </>
                )}
              </button>
            </div>

            {trainJob && (
              <div className="mt-3 rounded-xl border border-[var(--band-border)] bg-black/20 p-3">
                <div className="flex items-center justify-between text-xs font-semibold">
                  <span>{trainJob.msg}</span>
                  <span>{trainJob.pct ?? 0}%</span>
                </div>
                <div className="mt-2 h-2 overflow-hidden rounded-full bg-white/15">
                  <div
                    className="h-full rounded-full bg-[var(--band-italic)] transition-all"
                    style={{ width: `${trainJob.pct ?? 0}%` }}
                  />
                </div>
              </div>
            )}
          </div>

          {/* Sisi kanan: Kartu putih/elevated ala "Thrift savings calculator" */}
          <div className="rounded-2xl border border-[var(--border)] bg-[var(--band-card)] p-5 text-[var(--text)] lg:col-span-7" style={{ boxShadow: "var(--shadow-float)" }}>
            <div className="flex items-center justify-between gap-2 pb-4">
              <div className="flex items-center gap-2.5">
                <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-[var(--accent-soft)] text-[var(--accent)]">
                  <Icon name="sparkles" className="h-4 w-4" />
                </div>
                <div>
                  <h3 className="text-sm font-extrabold text-[var(--text)]">Parameter Pelatihan</h3>
                  <p className="text-[11px] text-[var(--muted)]">Sesuaikan ekstraksi fitur HSV</p>
                </div>
              </div>
              <span className="rounded-lg bg-[var(--surface-alt)] px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider text-[var(--muted)]">
                LIVE TRAIN
              </span>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <label className="block rounded-xl border border-[var(--border)] bg-[var(--card-subtle)] p-3 text-xs">
                <span className="font-semibold text-[var(--text)]">Rasio ROI tengah ({Math.round(roiRatio * 100)}%)</span>
                <input
                  type="range"
                  min={0.3}
                  max={0.8}
                  step={0.05}
                  value={roiRatio}
                  onChange={(e) => setRoiRatio(Number(e.target.value))}
                  className="mt-2 w-full accent-[var(--accent)]"
                />
              </label>

              <label className="block rounded-xl border border-[var(--border)] bg-[var(--card-subtle)] p-3 text-xs">
                <span className="font-semibold text-[var(--text)]">Proporsi data uji</span>
                <select
                  value={testSize}
                  onChange={(e) => setTestSize(Number(e.target.value))}
                  className="mt-1.5 min-h-[38px] w-full rounded-lg border border-[var(--border)] bg-[var(--card)] px-2.5 text-xs text-[var(--text)]"
                >
                  <option value={0.15}>15% uji</option>
                  <option value={0.2}>20% uji (disarankan)</option>
                  <option value={0.25}>25% uji</option>
                  <option value={0.3}>30% uji</option>
                </select>
              </label>

              <label className="flex min-h-[44px] cursor-pointer items-center gap-2 rounded-xl border border-[var(--border)] bg-[var(--card-subtle)] px-3 text-xs font-medium text-[var(--text)]">
                <input
                  type="checkbox"
                  checked={doAugment}
                  onChange={(e) => setDoAugment(e.target.checked)}
                  className="h-4 w-4 accent-[var(--accent)]"
                />
                <span>Augmentasi cahaya (tanpa geser Hue)</span>
              </label>

              <label className="flex min-h-[44px] cursor-pointer items-center gap-2 rounded-xl border border-[var(--border)] bg-[var(--card-subtle)] px-3 text-xs font-medium text-[var(--text)]">
                <input
                  type="checkbox"
                  checked={autoActivate}
                  onChange={(e) => setAutoActivate(e.target.checked)}
                  className="h-4 w-4 accent-[var(--accent)]"
                />
                <span>Langsung aktifkan (hot reload)</span>
              </label>
            </div>

            {/* Hasil metrik setelah pelatihan selesai */}
            {completedResult ? (
              <div className="mt-4 space-y-3 rounded-xl border border-[var(--border)] bg-[var(--accent-soft)] p-3.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="text-[11px] font-medium text-[var(--muted)]">Model terpilih otomatis</p>
                    <p className="text-sm font-extrabold text-[var(--text)]">
                      {completedResult.best_model} ({completedResult.version})
                    </p>
                  </div>
                  <span className="rounded-lg bg-[var(--card)] px-2.5 py-1 text-xs font-bold text-[var(--accent)]">
                    CV Macro-F1: {Math.round(completedResult.best_metrics.cv_f1_mean * 100)}% • Akurasi:{" "}
                    {Math.round(completedResult.best_metrics.accuracy * 100)}%
                  </span>
                </div>

                {/* Perbandingan RF vs k-NN */}
                <div className="overflow-x-auto rounded-lg bg-[var(--card)] p-2.5">
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="border-b border-[var(--border)] text-[var(--muted)]">
                        <th className="py-1 pr-3">Model</th>
                        <th className="py-1 pr-3">CV Macro-F1</th>
                        <th className="py-1 pr-3">Macro-F1 Uji</th>
                        <th className="py-1">Akurasi Uji</th>
                      </tr>
                    </thead>
                    <tbody>
                      {Object.entries(completedResult.all_metrics || {}).map(([name, m]) => (
                        <tr key={name} className="border-b border-[var(--border)] last:border-0">
                          <td className="py-1 pr-3 font-bold text-[var(--text)]">
                            {name} {name === completedResult.best_model ? "✓" : ""}
                          </td>
                          <td className="py-1 pr-3 text-[var(--text)]">
                            {(m.cv_f1_mean * 100).toFixed(1)}% ± {(m.cv_f1_std * 100).toFixed(1)}%
                          </td>
                          <td className="py-1 pr-3 text-[var(--text)]">{(m.macro_f1 * 100).toFixed(1)}%</td>
                          <td className="py-1 text-[var(--text)]">{(m.accuracy * 100).toFixed(1)}%</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                {/* Confusion Matrix 5x5 */}
                {completedResult.best_metrics?.confusion_matrix && (
                  <div className="overflow-x-auto">
                    <p className="mb-1 text-[11px] font-bold text-[var(--text)]">
                      Confusion Matrix (baris = aktual, kolom = prediksi)
                    </p>
                    <table className="border-collapse rounded-lg bg-[var(--card)] text-center text-xs">
                      <thead>
                        <tr>
                          <th className="border border-[var(--border)] px-2 py-1 text-[var(--muted)]">A \ P</th>
                          {[1, 2, 3, 4, 5].map((c) => (
                            <th key={c} className="border border-[var(--border)] px-2.5 py-1 text-[var(--text)]">
                              S{c}
                            </th>
                          ))}
                        </tr>
                      </thead>
                      <tbody>
                        {completedResult.best_metrics.confusion_matrix.map((row, rIdx) => (
                          <tr key={rIdx}>
                            <td className="border border-[var(--border)] px-2.5 py-1 font-bold text-[var(--text)]">
                              S{rIdx + 1}
                            </td>
                            {row.map((val, cIdx) => (
                              <td
                                key={cIdx}
                                className={`border border-[var(--border)] px-2.5 py-1 ${
                                  rIdx === cIdx && val > 0
                                    ? "bg-[var(--accent-soft)] font-bold text-[var(--accent)]"
                                    : "text-[var(--muted)]"
                                }`}
                              >
                                {val}
                              </td>
                            ))}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}

                {/* Profil warna referensi */}
                {completedResult.class_profiles && (
                  <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
                    {[5, 4, 3, 2, 1].map((s) => {
                      const prof = completedResult.class_profiles[String(s)];
                      if (!prof) return null;
                      return (
                        <div key={s} className="flex items-center gap-1.5 rounded-lg border border-[var(--border)] bg-[var(--card)] px-2 py-1.5">
                          <span
                            className="h-4 w-4 shrink-0 rounded-full border border-[var(--border-strong)]"
                            style={{ backgroundColor: prof.hex }}
                          />
                          <div className="min-w-0 text-[10px]">
                            <p className="font-bold text-[var(--text)]">Skala {s}</p>
                            <p className="truncate font-mono text-[var(--muted)]">{prof.hex}</p>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            ) : (
              <div className="mt-4 rounded-xl bg-[var(--accent-soft)] px-4 py-3 text-xs text-[var(--text)]">
                <span className="font-semibold">Tips kualitas dataset:</span> Minimal 10 foto per skala (disarankan ≥ 30) dengan pencahayaan mirip kondisi nyata saat memindai.
              </div>
            )}
          </div>
        </div>
      </section>

      {/* Daftar versi model & rollback */}
      <section className="card-editorial rounded-2xl p-4 sm:p-5">
        <h3 className="text-sm font-extrabold text-[var(--text)]">Daftar Versi Model (Hot Reload / Rollback)</h3>
        <p className="mt-0.5 text-xs text-[var(--muted)]">
          Model aktif saat ini: <strong className="text-[var(--text)]">{modelsData.active_version || "belum dimuat"}</strong>
        </p>

        <ul className="mt-3 space-y-2">
          {(modelsData.models || []).map((m) => (
            <li
              key={m.version}
              className={`flex flex-col gap-2 rounded-xl border p-3 sm:flex-row sm:items-center sm:justify-between ${
                m.active ? "border-[var(--accent)] bg-[var(--accent-soft)]" : "border-[var(--border)] bg-[var(--card-subtle)]"
              }`}
            >
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-sm font-extrabold text-[var(--text)]">{m.version}</span>
                  <span className="rounded-md border border-[var(--border)] bg-[var(--card)] px-2 py-0.5 text-[11px] font-semibold text-[var(--text)]">
                    {m.model_name}
                  </span>
                  {m.active && (
                    <span className="rounded-md bg-[var(--accent)] px-2 py-0.5 text-[11px] font-bold text-[var(--accent-fg)]">
                      Aktif
                    </span>
                  )}
                </div>
                <p className="mt-1 text-xs text-[var(--muted)]">
                  {m.timestamp ? `Dilatih: ${m.timestamp}` : "Model bawaan proyek"}
                  {m.metrics?.cv_f1_mean != null && ` • CV Macro-F1: ${(m.metrics.cv_f1_mean * 100).toFixed(1)}%`}
                  {m.metrics?.accuracy != null && ` • Akurasi: ${(m.metrics.accuracy * 100).toFixed(1)}%`}
                </p>
              </div>
              {!m.active && (
                <button
                  type="button"
                  disabled={busyAction}
                  onClick={() => handleActivateVersion(m.version)}
                  className="min-h-[40px] shrink-0 rounded-xl border border-[var(--border)] bg-[var(--card)] px-4 text-xs font-semibold text-[var(--text)] transition-colors hover:border-[var(--accent)] hover:text-[var(--accent)]"
                >
                  Aktifkan Versi Ini
                </button>
              )}
            </li>
          ))}
        </ul>
      </section>

      {/* Modal koreksi kotak kertas pada gambar dataset */}
      {cropTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4" onClick={() => setCropTarget(null)}>
          <div
            className="card-editorial w-full max-w-xl rounded-2xl p-5"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between pb-2">
              <h3 className="text-sm font-extrabold text-[var(--text)]">Koreksi Area Kertas Indikator</h3>
              <button
                type="button"
                onClick={() => setCropTarget(null)}
                aria-label="Tutup"
                className="flex h-10 w-10 items-center justify-center rounded-xl border border-[var(--border)] text-[var(--text)] hover:bg-[var(--surface-alt)]"
              >
                <Icon name="x" className="h-4 w-4" />
              </button>
            </div>
            <p className="text-xs text-[var(--muted)]">Geser atau ubah ukuran kotak tepat di area kertas antosianin.</p>
            <div className="mt-3 flex justify-center rounded-xl bg-[#131A16] p-2">
              <CropSelector
                src={cropTarget.thumbUrl}
                rect={cropTarget.rect}
                onChange={(rect) => setCropTarget((prev) => ({ ...prev, rect }))}
              />
            </div>
            <div className="mt-3 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setCropTarget(null)}
                className="min-h-[42px] rounded-xl border border-[var(--border)] px-4 text-xs font-semibold text-[var(--text)] hover:bg-[var(--surface-alt)]"
              >
                Batal
              </button>
              <button
                type="button"
                onClick={handleSaveCrop}
                className="min-h-[42px] rounded-xl bg-[var(--accent)] px-5 text-xs font-semibold text-[var(--accent-fg)] hover:bg-[var(--accent-hover)]"
              >
                Simpan Area Kertas
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
