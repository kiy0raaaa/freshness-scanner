// src/components/ResultCard.jsx
// Hasil pemindaian: badge skala, meter 1-5, keyakinan model, dan rekomendasi.

import { SCALE_STYLES } from "../constants/scale";
import Icon from "./Icon";

function ScaleMeter({ value }) {
  const style = SCALE_STYLES[value] ?? SCALE_STYLES[3];
  return (
    <div>
      <div className="flex gap-1.5">
        {[1, 2, 3, 4, 5].map((n) => (
          <div
            key={n}
            className={`h-2.5 flex-1 rounded-full ${n <= value ? style.bar : "bg-slate-200 dark:bg-slate-700"}`}
          />
        ))}
      </div>
      <div className="mt-1 flex justify-between text-[11px] text-slate-500 dark:text-slate-400">
        <span>1 Inedible</span>
        <span>5 Fresh</span>
      </div>
    </div>
  );
}

function confidenceLevel(pct) {
  if (pct >= 80) return { text: "Tinggi", color: "text-emerald-600 dark:text-emerald-400" };
  if (pct >= 60) return { text: "Sedang", color: "text-amber-600 dark:text-amber-400" };
  return { text: "Rendah", color: "text-red-600 dark:text-red-400" };
}

export default function ResultCard({ data, onReset, onCopy }) {
  const style = SCALE_STYLES[data.skala] ?? SCALE_STYLES[3];
  const hasConfidence = typeof data.confidence === "number";
  const pct = hasConfidence ? Math.round(data.confidence * 100) : null;
  const level = hasConfidence ? confidenceLevel(pct) : null;

  return (
    <div className="space-y-5">
      <div className="flex items-center gap-4">
        <div className={`flex h-20 w-20 shrink-0 flex-col items-center justify-center rounded-2xl shadow ${style.badge}`}>
          <span className="text-4xl font-bold leading-none">{data.skala}</span>
          <span className="text-xs opacity-80">dari 5</span>
        </div>
        <div>
          <p className="text-xs uppercase tracking-wide text-slate-500 dark:text-slate-400">Status kesegaran</p>
          <h2 className="text-xl font-bold text-slate-900 dark:text-slate-100">{data.label}</h2>
        </div>
      </div>

      <ScaleMeter value={data.skala} />

      <div>
        <h3 className="text-sm font-semibold text-slate-700 dark:text-slate-200">Hasil indikator antosianin</h3>
        <p className="mt-1 text-sm text-slate-600 dark:text-slate-300">{data.description}</p>
      </div>

      <div className={`rounded-xl border p-4 ${style.soft}`}>
        <p className="text-xs font-semibold uppercase tracking-wide">Rekomendasi</p>
        <p className="mt-1 font-medium">{data.action_recommendation}</p>
      </div>

      {hasConfidence && (
        <div>
          <div className="flex items-center justify-between text-sm">
            <span className="text-slate-600 dark:text-slate-300">Keyakinan model</span>
            <span className={`font-semibold ${level.color}`}>{pct}% ({level.text})</span>
          </div>
          <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-slate-200 dark:bg-slate-700">
            <div className="h-full rounded-full bg-violet-500" style={{ width: `${pct}%` }} />
          </div>
          {pct < 60 && (
            <p className="mt-2 flex items-start gap-2 text-xs text-red-600 dark:text-red-400">
              <Icon name="alert" className="mt-0.5 h-4 w-4 shrink-0" />
              Model kurang yakin. Pastikan kotak hanya menutupi kertas indikator, lalu ulangi dengan foto yang lebih jelas.
            </p>
          )}
        </div>
      )}

      <div className="flex items-center gap-3 text-sm text-slate-500 dark:text-slate-400">
        <span
          className="inline-block h-5 w-5 rounded-full border border-slate-300 dark:border-slate-600"
          style={{ backgroundColor: data.color_code }}
          title={data.color_code}
        />
        <span>Hue rata-rata: {data.hue_val}</span>
      </div>

      <div className="flex flex-col gap-3 sm:flex-row">
        <button
          type="button"
          onClick={onReset}
          className="flex flex-1 items-center justify-center gap-2 rounded-xl bg-slate-900 px-5 py-3 font-semibold text-white hover:bg-slate-700 dark:bg-violet-600 dark:hover:bg-violet-500"
        >
          <Icon name="refresh" className="h-4 w-4" />
          Pindai Sampel Lain
        </button>
        <button
          type="button"
          onClick={onCopy}
          className="flex items-center justify-center gap-2 rounded-xl border border-slate-300 px-5 py-3 font-semibold text-slate-700 hover:bg-slate-100 dark:border-slate-600 dark:text-slate-100 dark:hover:bg-slate-800"
        >
          <Icon name="copy" className="h-4 w-4" />
          Salin
        </button>
      </div>
    </div>
  );
}