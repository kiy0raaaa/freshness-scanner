// src/components/HistoryPage.jsx
// Riwayat pemindaian: filter, hapus, dan ekspor CSV.

import { useState } from "react";
import { SCALE_STYLES } from "../constants/scale";
import Icon from "./Icon";

function formatTime(iso) {
  return new Date(iso).toLocaleString("id-ID", { dateStyle: "medium", timeStyle: "short" });
}

function exportCsv(items) {
  const esc = (v) => `"${String(v ?? "").replace(/"/g, '""')}"`;
  const header = ["Waktu", "Nama Sampel", "Jenis Makanan", "Skala", "Status", "Keyakinan (%)", "Hue"];
  const rows = items.map((i) => [
    formatTime(i.time),
    i.name,
    i.food,
    i.skala,
    i.label,
    i.confidence != null ? Math.round(i.confidence * 100) : "",
    i.hue_val,
  ]);
  const csv = [header, ...rows].map((r) => r.map(esc).join(",")).join("\n");
  // BOM supaya Excel membaca UTF-8 dengan benar
  const blob = new Blob(["\ufeff" + csv], { type: "text/csv;charset=utf-8" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = "riwayat-kesegaran.csv";
  a.click();
  URL.revokeObjectURL(a.href);
}

export default function HistoryPage({ items, onRemove, onClear, notify }) {
  const [filter, setFilter] = useState("all");
  const shown = filter === "all" ? items : items.filter((i) => String(i.skala) === filter);

  function handleClear() {
    if (window.confirm("Hapus semua riwayat pemindaian?")) {
      onClear();
      notify("Riwayat dihapus");
    }
  }

  if (items.length === 0) {
    return (
      <div className="rounded-3xl bg-white p-10 text-center shadow-lg dark:bg-slate-900">
        <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-slate-100 text-slate-400 dark:bg-slate-800">
          <Icon name="clock" className="h-7 w-7" />
        </div>
        <p className="mt-4 font-semibold text-slate-800 dark:text-slate-100">Belum ada riwayat</p>
        <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">Hasil pemindaian akan tersimpan otomatis di sini.</p>
      </div>
    );
  }

  return (
    <div className="rounded-3xl bg-white p-5 shadow-lg sm:p-8 dark:bg-slate-900">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <h2 className="text-lg font-bold text-slate-900 dark:text-slate-100">
          Riwayat <span className="text-sm font-normal text-slate-500">({shown.length} data)</span>
        </h2>
        <div className="flex flex-wrap gap-2">
          <select
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
            className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-600 dark:bg-slate-800 dark:text-slate-100"
          >
            <option value="all">Semua skala</option>
            {[5, 4, 3, 2, 1].map((n) => <option key={n} value={String(n)}>Skala {n}</option>)}
          </select>
          <button
            type="button"
            onClick={() => exportCsv(shown)}
            className="flex items-center gap-2 rounded-xl border border-slate-300 px-3 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-100 dark:border-slate-600 dark:text-slate-100 dark:hover:bg-slate-800"
          >
            <Icon name="download" className="h-4 w-4" />
            Ekspor CSV
          </button>
          <button
            type="button"
            onClick={handleClear}
            className="flex items-center gap-2 rounded-xl border border-red-200 px-3 py-2 text-sm font-semibold text-red-600 hover:bg-red-50 dark:border-red-900 dark:hover:bg-red-950"
          >
            <Icon name="trash" className="h-4 w-4" />
            Hapus semua
          </button>
        </div>
      </div>

      <ul className="mt-5 grid gap-3 sm:grid-cols-2">
        {shown.map((item) => {
          const style = SCALE_STYLES[item.skala] ?? SCALE_STYLES[3];
          return (
            <li key={item.id} className="flex gap-3 rounded-2xl border border-slate-200 p-3 dark:border-slate-700">
              <img src={item.thumb} alt="" className="h-20 w-20 shrink-0 rounded-xl object-cover" />
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2">
                  <span className={`rounded-lg px-2 py-0.5 text-sm font-bold ${style.badge}`}>{item.skala}</span>
                  <p className="truncate text-sm font-semibold text-slate-900 dark:text-slate-100">{item.label}</p>
                </div>
                <p className="mt-1 truncate text-sm text-slate-600 dark:text-slate-300">
                  {item.name}{item.food ? ` • ${item.food}` : ""}
                </p>
                <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                  {formatTime(item.time)}
                  {item.confidence != null && ` • yakin ${Math.round(item.confidence * 100)}%`}
                </p>
              </div>
              <button
                type="button"
                onClick={() => onRemove(item.id)}
                aria-label="Hapus data ini"
                className="self-start rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-red-600 dark:hover:bg-slate-800"
              >
                <Icon name="trash" className="h-4 w-4" />
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}