// src/components/HistoryPage.jsx
// Riwayat pemindaian bergaya katalog kartu editorial: pill filter skala, kartu foto, detail & koreksi ke dataset.

import { useState } from "react";
import { getErrorMessage, uploadDatasetFiles } from "../api/scanApi";
import { SCALE_GUIDE, SCALE_STYLES } from "../constants/scale";
import { exportHistoryCsv, formatTimeId } from "../utils/exportCsv";
import Icon from "./Icon";

async function dataUrlToFile(dataUrl, filename) {
  const res = await fetch(dataUrl);
  const blob = await res.blob();
  const type = blob.type || "image/jpeg";
  return new File([blob], filename, { type });
}

export default function HistoryPage({
  items,
  devMode = false,
  onUpdate,
  onRemove,
  onClear,
  onDatasetUpdated,
  notify,
}) {
  const [filter, setFilter] = useState("all");
  const [selectedId, setSelectedId] = useState(null);
  const [sendingScale, setSendingScale] = useState(null);
  const [sending, setSending] = useState(false);

  const shown = filter === "all" ? items : items.filter((i) => String(i.skala) === filter);
  const selectedItem = items.find((i) => i.id === selectedId) || null;

  function openDetail(item) {
    setSelectedId(item.id);
    setSendingScale(item.skala);
  }

  function handleClear() {
    if (window.confirm("Hapus semua riwayat pemindaian?")) {
      onClear();
      notify("Riwayat dihapus");
    }
  }

  async function handleSendToDataset() {
    if (!selectedItem) return;
    const src = selectedItem.fullImage || selectedItem.thumb;
    if (!src) {
      notify("Foto item ini tidak tersedia untuk diunggah.", "error");
      return;
    }
    setSending(true);
    try {
      const file = await dataUrlToFile(src, `riwayat-${selectedItem.id}.jpg`);
      const crop = selectedItem.fullImage ? selectedItem.crop : null;
      await uploadDatasetFiles(sendingScale, [file], crop);
      onUpdate?.(selectedItem.id, { correctedToDataset: sendingScale });
      onDatasetUpdated?.();
      notify(`Foto ditambahkan ke Dataset Skala ${sendingScale}`);
    } catch (err) {
      notify(getErrorMessage(err), "error");
    } finally {
      setSending(false);
    }
  }

  if (items.length === 0) {
    return (
      <div className="space-y-4">
        <div>
          <p className="eyebrow text-[var(--muted)]">Arsip Pemindaian</p>
          <h1 className="mt-0.5 text-2xl font-extrabold tracking-tight text-[var(--text)] sm:text-3xl">
            Riwayat{" "}
            <span className="font-editorial text-[1.2em] text-[var(--accent-italic)]">pemindaian.</span>
          </h1>
        </div>
        <div className="card-editorial rounded-2xl p-12 text-center">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl bg-[var(--accent-soft)] text-[var(--accent)]">
            <Icon name="clock" className="h-6 w-6" />
          </div>
          <p className="mt-4 text-sm font-bold text-[var(--text)]">Belum ada riwayat pemindaian</p>
          <p className="mt-1 text-xs text-[var(--muted)]">
            Setiap hasil pindai dari kamera atau galeri akan tersimpan otomatis di halaman ini.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {/* Header halaman gaya referensi */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="eyebrow text-[var(--muted)]">Arsip Pemindaian</p>
          <h1 className="mt-0.5 text-2xl font-extrabold tracking-tight text-[var(--text)] sm:text-3xl">
            Riwayat{" "}
            <span className="font-editorial text-[1.2em] text-[var(--accent-italic)]">pemindaian.</span>
          </h1>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => exportHistoryCsv(shown)}
            className="flex min-h-[42px] items-center gap-2 rounded-xl border border-[var(--border)] bg-[var(--card)] px-3.5 text-xs font-semibold text-[var(--text)] transition-colors hover:bg-[var(--surface-alt)]"
          >
            <Icon name="download" className="h-4 w-4" />
            Ekspor CSV
          </button>
          <button
            type="button"
            onClick={handleClear}
            className="flex min-h-[42px] items-center gap-2 rounded-xl border border-[var(--danger-border)] bg-[var(--danger-soft)] px-3.5 text-xs font-semibold text-[var(--danger)] transition-opacity hover:opacity-85"
          >
            <Icon name="trash" className="h-4 w-4" />
            Hapus semua
          </button>
        </div>
      </div>

      {/* Bar Pill Filter ala "Semua 8 | Beli | Sewa | Barter" */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1.5" role="tablist" aria-label="Filter skala riwayat">
          <button
            type="button"
            onClick={() => setFilter("all")}
            className={`inline-flex min-h-[38px] items-center gap-1.5 rounded-xl px-3.5 text-xs font-semibold transition-colors ${
              filter === "all"
                ? "bg-[var(--accent)] text-[var(--accent-fg)]"
                : "text-[var(--muted)] hover:bg-[var(--surface-alt)] hover:text-[var(--text)]"
            }`}
          >
            Semua
            <span className={`rounded-md px-1.5 py-0.5 text-[10px] font-bold ${filter === "all" ? "bg-black/15" : "bg-[var(--surface-alt)]"}`}>
              {items.length}
            </span>
          </button>
          {[5, 4, 3, 2, 1].map((n) => {
            const countN = items.filter((i) => i.skala === n).length;
            const active = filter === String(n);
            return (
              <button
                key={n}
                type="button"
                onClick={() => setFilter(String(n))}
                className={`inline-flex min-h-[38px] items-center gap-1.5 rounded-xl px-3 text-xs font-semibold transition-colors ${
                  active
                    ? "bg-[var(--accent)] text-[var(--accent-fg)]"
                    : "text-[var(--muted)] hover:bg-[var(--surface-alt)] hover:text-[var(--text)]"
                }`}
              >
                Skala {n}
                {countN > 0 && <span className="text-[10px] opacity-75">({countN})</span>}
              </button>
            );
          })}
        </div>

        <p className="text-xs text-[var(--muted)]">
          Menampilkan <strong className="text-[var(--text)]">{shown.length}</strong> dari {items.length} data
        </p>
      </div>

      {/* Grid Kartu gaya katalog Mr Thrifter */}
      <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {shown.map((item) => {
          const style = SCALE_STYLES[item.skala] ?? SCALE_STYLES[3];
          const pct = item.confidence != null ? Math.round(item.confidence * 100) : null;
          return (
            <li key={item.id} className="card-editorial flex flex-col overflow-hidden rounded-2xl transition-transform duration-150 hover:-translate-y-0.5">
              {/* Thumbnail di bagian atas kartu dengan sudut tag */}
              <button
                type="button"
                onClick={() => openDetail(item)}
                className="relative block aspect-[16/10] w-full overflow-hidden bg-[#131A16] text-left"
              >
                <img
                  src={item.thumb}
                  alt={item.name || "Thumbnail sampel"}
                  className="h-full w-full object-cover"
                />
                <span className={`absolute left-3 top-3 rounded-lg px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider ${style.pill}`}>
                  Skala {item.skala}
                </span>
                {pct !== null && (
                  <span className="absolute right-3 top-3 rounded-lg bg-[#131A16]/75 px-2 py-1 text-[10px] font-bold text-[#FDFCF9] backdrop-blur-xs">
                    {pct}% yakin
                  </span>
                )}
              </button>

              {/* Konten kartu */}
              <div className="flex flex-1 flex-col justify-between p-4">
                <div>
                  <p className="eyebrow text-[var(--muted)]">
                    {item.food ? item.food : "Sampel Makanan"}
                  </p>
                  <h2 className="mt-1 truncate text-base font-extrabold text-[var(--text)]">{item.label}</h2>
                  <div className="mt-2 flex flex-wrap items-center gap-1.5">
                    {item.detected_color?.hex && (
                      <span className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--surface-alt)] px-2.5 py-1 text-[11px] font-medium text-[var(--text)]">
                        <span
                          className="h-2.5 w-2.5 rounded-full border border-[var(--border-strong)]"
                          style={{ backgroundColor: item.detected_color.hex }}
                        />
                        <span className="capitalize">{item.detected_color.name}</span>
                      </span>
                    )}
                    <span className="rounded-lg bg-[var(--surface-alt)] px-2 py-1 text-[11px] font-medium text-[var(--muted)]">
                      Hue {item.hue_val ?? "-"}
                    </span>
                  </div>
                  <p className="mt-2.5 truncate text-sm font-bold text-[var(--text)]">
                    {item.name}
                  </p>
                </div>

                {/* Footer aksi ala kartu referensi */}
                <div className="mt-3.5 flex items-center justify-between gap-2 border-t border-[var(--border)] pt-3">
                  <span className="truncate text-[11px] text-[var(--muted)]">{formatTimeId(item.time)}</span>
                  <div className="flex shrink-0 items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => openDetail(item)}
                      className="inline-flex min-h-[36px] items-center gap-1 rounded-lg bg-[var(--accent)] px-3 text-xs font-semibold text-[var(--accent-fg)] transition-colors hover:bg-[var(--accent-hover)]"
                    >
                      Detail
                      <Icon name="arrowUpRight" className="h-3 w-3" />
                    </button>
                    <button
                      type="button"
                      onClick={() => onRemove(item.id)}
                      aria-label={`Hapus ${item.name || "data ini"}`}
                      className="inline-flex min-h-[36px] items-center rounded-lg border border-[var(--danger-border)] bg-[var(--danger-soft)] px-2.5 text-xs font-semibold text-[var(--danger)] transition-opacity hover:opacity-80"
                    >
                      Hapus
                    </button>
                  </div>
                </div>
              </div>
            </li>
          );
        })}
      </ul>

      {/* Modal detail riwayat: edit nama sampel & koreksi label ke dataset */}
      {selectedItem && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4"
          onClick={() => setSelectedId(null)}
        >
          <div
            className="card-editorial max-h-[90dvh] w-full max-w-lg overflow-y-auto rounded-2xl p-5"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between pb-3">
              <div className="flex items-center gap-2.5">
                <span className={`flex h-9 w-9 items-center justify-center rounded-xl text-sm font-bold ${(SCALE_STYLES[selectedItem.skala] ?? SCALE_STYLES[3]).badge}`}>
                  {selectedItem.skala}
                </span>
                <div>
                  <h3 className="text-sm font-extrabold text-[var(--text)]">{selectedItem.label}</h3>
                  <p className="text-[11px] text-[var(--muted)]">{formatTimeId(selectedItem.time)}</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setSelectedId(null)}
                aria-label="Tutup detail"
                className="flex h-10 w-10 items-center justify-center rounded-xl border border-[var(--border)] text-[var(--text)] hover:bg-[var(--surface-alt)]"
              >
                <Icon name="x" className="h-4 w-4" />
              </button>
            </div>

            <div className="relative overflow-hidden rounded-xl border border-[var(--border)] bg-[#131A16]">
              <img
                src={selectedItem.fullImage || selectedItem.thumb}
                alt={selectedItem.name}
                className="max-h-56 w-full object-contain"
              />
            </div>

            {/* Info warna & metrik */}
            <div className="mt-3 grid grid-cols-2 gap-2 text-xs">
              <div className="flex items-center gap-2 rounded-xl border border-[var(--border)] bg-[var(--card-subtle)] px-3 py-2">
                <span
                  className="h-6 w-6 shrink-0 rounded-full border border-[var(--border-strong)]"
                  style={{ backgroundColor: selectedItem.detected_color?.hex || "#888" }}
                />
                <div className="min-w-0">
                  <p className="text-[11px] text-[var(--muted)]">Warna terdeteksi</p>
                  <p className="truncate font-bold capitalize text-[var(--text)]">
                    {selectedItem.detected_color?.name || "-"} {selectedItem.detected_color?.hex || ""}
                  </p>
                </div>
              </div>
              <div className="rounded-xl border border-[var(--border)] bg-[var(--card-subtle)] px-3 py-2">
                <p className="text-[11px] text-[var(--muted)]">Keyakinan & Hue</p>
                <p className="font-bold text-[var(--text)]">
                  {selectedItem.confidence != null ? `${Math.round(selectedItem.confidence * 100)}%` : "-"} • Hue{" "}
                  {selectedItem.hue_val ?? "-"}
                </p>
              </div>
            </div>

            {/* Edit nama sampel & jenis */}
            <div className="mt-3 space-y-2 rounded-xl border border-[var(--border)] bg-[var(--card-subtle)] p-3">
              <p className="text-xs font-bold text-[var(--text)]">Edit Informasi Sampel</p>
              <div className="grid gap-2 sm:grid-cols-2">
                <input
                  type="text"
                  value={selectedItem.name === "Tanpa nama" ? "" : selectedItem.name}
                  onChange={(e) => onUpdate?.(selectedItem.id, { name: e.target.value || "Tanpa nama" })}
                  placeholder="Nama sampel"
                  aria-label="Edit nama sampel"
                  className="min-h-[42px] rounded-xl border border-[var(--border)] bg-[var(--card)] px-3 text-xs text-[var(--text)]"
                />
                <input
                  type="text"
                  value={selectedItem.food || ""}
                  onChange={(e) => onUpdate?.(selectedItem.id, { food: e.target.value })}
                  placeholder="Jenis makanan"
                  aria-label="Edit jenis makanan"
                  className="min-h-[42px] rounded-xl border border-[var(--border)] bg-[var(--card)] px-3 text-xs text-[var(--text)]"
                />
              </div>
            </div>

            {/* Koreksi label & kirim sebagai umpan balik dataset (khusus Dev Mode) */}
            {devMode && (
              <div className="mt-3 rounded-xl border border-[var(--border)] bg-[var(--card-subtle)] p-3">
                <p className="text-xs font-bold text-[var(--text)]">Koreksi Label & Tambah ke Dataset</p>
                <p className="mt-0.5 text-[11px] text-[var(--muted)]">
                  Jika prediksi dirasa kurang tepat, pilih skala yang benar untuk melatih ulang model di halaman Dataset.
                </p>
                <div className="mt-2.5 flex flex-wrap items-center gap-2">
                  <select
                    value={sendingScale ?? selectedItem.skala}
                    onChange={(e) => setSendingScale(Number(e.target.value))}
                    aria-label="Pilih skala benar"
                    className="min-h-[42px] flex-1 rounded-xl border border-[var(--border)] bg-[var(--card)] px-3 text-xs text-[var(--text)]"
                  >
                    {SCALE_GUIDE.map((g) => (
                      <option key={g.skala} value={g.skala}>
                        Skala {g.skala} — {g.nama}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    disabled={sending}
                    onClick={handleSendToDataset}
                    className="flex min-h-[42px] items-center gap-1.5 rounded-xl bg-[var(--accent)] px-4 text-xs font-semibold text-[var(--accent-fg)] transition-colors hover:bg-[var(--accent-hover)] disabled:opacity-50"
                  >
                    <Icon name="database" className="h-4 w-4" />
                    {sending ? "Mengunggah..." : "Tambah ke Dataset"}
                  </button>
                </div>
                {selectedItem.correctedToDataset && (
                  <p className="mt-1.5 text-[11px] font-medium text-[var(--accent)]">
                    Sudah ditambahkan ke Dataset Skala {selectedItem.correctedToDataset}.
                  </p>
                )}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
