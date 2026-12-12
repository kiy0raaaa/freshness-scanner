// src/components/HistoryPage.jsx
// Riwayat pemindaian: daftar padat dengan thumbnail ROI, filter skala, ekspor CSV.

import { useState } from "react";
import { scaleStyle } from "../constants/scale";
import { exportHistoryCsv, formatTime } from "../utils/historyCsv";
import Icon from "./Icon";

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
      <div className="rounded-[10px] border border-border bg-surface p-10 text-center">
        <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-md bg-surface-2 text-muted">
          <Icon name="clock" className="h-7 w-7" />
        </div>
        <p className="mt-4 font-semibold text-fg">Belum ada riwayat</p>
        <p className="mt-1 text-sm text-muted">Hasil pemindaian akan tersimpan otomatis di sini.</p>
      </div>
    );
  }

  return (
    <div className="rounded-[10px] border border-border bg-surface p-5 sm:p-8">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <h2 className="text-lg font-bold text-fg">
          Riwayat <span className="font-mono text-sm font-normal tabular-nums text-muted">({shown.length} data)</span>
        </h2>
        <div className="flex flex-wrap gap-2">
          <select
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
            className="rounded-md border border-border bg-surface px-3 py-2 text-sm text-fg"
          >
            <option value="all">Semua skala</option>
            {[5, 4, 3, 2, 1].map((n) => <option key={n} value={String(n)}>Skala {n}</option>)}
          </select>
          <button
            type="button"
            onClick={() => exportHistoryCsv(shown)}
            className="flex items-center gap-2 rounded-md border border-border px-3 py-2 text-sm font-semibold text-fg hover:bg-surface-2"
          >
            <Icon name="download" className="h-4 w-4" />
            Ekspor CSV
          </button>
          <button
            type="button"
            onClick={handleClear}
            className="flex items-center gap-2 rounded-md border border-border px-3 py-2 text-sm font-semibold text-scale-1 hover:bg-surface-2"
          >
            <Icon name="trash" className="h-4 w-4" />
            Hapus semua
          </button>
        </div>
      </div>

      <ul className="mt-5 grid gap-3 sm:grid-cols-2">
        {shown.map((item) => {
          const style = scaleStyle(item.skala);
          return (
            <li key={item.id} className="flex gap-3 rounded-[10px] border border-border p-3">
              <img src={item.thumb} alt="" className="h-20 w-20 shrink-0 rounded-md border border-border object-cover" />
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2">
                  <span className={`rounded-sm px-2 py-0.5 font-mono text-sm font-bold tabular-nums ${style.badge}`}>{item.skala}</span>
                  <p className="truncate text-sm font-semibold text-fg">{item.label}</p>
                </div>
                <p className="mt-1 truncate text-sm text-muted">
                  {item.name}{item.food ? ` • ${item.food}` : ""}
                </p>
                <p className="mt-0.5 font-mono text-xs tabular-nums text-muted">
                  {formatTime(item.time)}
                  {item.confidence != null && ` • yakin ${Math.round(item.confidence * 100)}%`}
                </p>
              </div>
              <button
                type="button"
                onClick={() => onRemove(item.id)}
                aria-label="Hapus data ini"
                className="self-start rounded-md p-1.5 text-muted hover:bg-surface-2 hover:text-scale-1"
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
