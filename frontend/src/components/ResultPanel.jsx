// src/components/ResultPanel.jsx
// Panel info hasil (§7), urut prioritas: skala besar (mono) -> rekomendasi
// (paling menonjol) -> estimasi masa simpan -> keyakinan -> dua swatch warna
// (terdeteksi vs referensi dataset + ΔE) -> deskripsi -> accordion detail teknis.
// Nama sampel bisa diedit setelah hasil muncul dan tidak menghalangi pemindaian.

import { scaleStyle } from "../constants/scale";
import Icon from "./Icon";

/** Jam -> teks singkat ("18 jam", "3 hari"). */
function formatHours(h) {
  if (h == null) return "-";
  if (h <= 0) return "0 jam";
  if (h < 24) return `${Number.isInteger(h) ? h : h.toFixed(1)} jam`;
  const d = h / 24;
  return `${Number.isInteger(d) ? d : d.toFixed(1)} hari`;
}

function Swatch({ color, title, subtitle, hex, name }) {
  return (
    <div className="rounded-md border border-border p-2.5">
      <span
        className="block h-10 w-full rounded border border-border"
        style={{ backgroundColor: color?.hex || "var(--border)" }}
        aria-hidden="true"
      />
      <p className="mt-2 text-xs font-semibold text-fg">{title}</p>
      <p className="font-mono text-xs tabular-nums text-muted">
        {name || color?.name || "-"} • {hex || color?.hex || "-"}
      </p>
      {subtitle && <p className="mt-0.5 text-[11px] text-muted">{subtitle}</p>}
    </div>
  );
}

/** Skala yang benar-benar ada di dataset (model hanya memprediksi 3 tingkat ini). */
const AVAILABLE_SCALES = [1, 3, 5];

export default function ResultPanel({ data, name, onNameChange, threshold = 60, loading = false }) {
  if (loading) return <ResultSkeleton />;
  if (!data) return <ResultEmpty />;

  const style = scaleStyle(data.skala);
  const pct = typeof data.confidence === "number" ? Math.round(data.confidence * 100) : null;
  const refSub = data.reference_color?.sumber === "dataset" ? "dari dataset" : "nilai bawaan";
  const shelf = data.shelf_life;
  const probs = data.probabilities || null;
  // Hanya tampilkan skala yang tersedia (2 & 4 tidak ada datanya).
  const probScales = probs
    ? AVAILABLE_SCALES.filter((s) => probs[String(s)] != null)
    : [];

  // Gating: keyakinan di bawah ambang -> jangan paksakan label.
  const uncertain = pct != null && pct < threshold;
  const levelIdx = AVAILABLE_SCALES.indexOf(data.skala);

  const warnings = [];
  if (data.paper_found === false) {
    warnings.push("Kertas indikator tidak ditemukan otomatis. Hasil memakai area tengah kotak panduan — dekatkan/pertajam kertas lalu pindai lagi.");
  }
  if (data.quality?.ok === false) {
    if (data.quality.brightness < 60) warnings.push("Pencahayaan kurang. Tambah cahaya.");
    else if (data.quality.brightness > 220) warnings.push("Terlalu terang. Kurangi cahaya langsung.");
    if (data.quality.glare_ratio > 0.08) warnings.push("Ada pantulan cahaya (glare) pada area kertas. Ubah sudut foto.");
  }

  return (
    <div aria-live="polite" className="flex h-full flex-col gap-3.5">
      {/* 1. Skala besar + label + meter 3 tingkat, atau kartu "tidak yakin" */}
      {uncertain ? (
        <div className="flex items-center gap-4">
          <div className="flex h-[4.5rem] w-[4.5rem] shrink-0 items-center justify-center rounded-md bg-surface-2 text-muted">
            <Icon name="alert" className="h-8 w-8" />
          </div>
          <div className="min-w-0">
            <p className="text-xs uppercase tracking-wide text-muted">Hasil pemindaian</p>
            <h2 className="text-xl font-bold leading-tight text-fg">Tidak yakin, ulangi foto</h2>
            <p className="mt-1 text-sm text-muted">
              Model belum cukup yakin memilih satu tingkat kesegaran, jadi hasil tidak ditampilkan.
            </p>
          </div>
        </div>
      ) : (
        <div className="flex items-center gap-4">
          <div className={`flex h-[4.5rem] w-[4.5rem] shrink-0 flex-col items-center justify-center rounded-md ${style.badge}`}>
            <span className="font-mono text-4xl font-bold leading-none tabular-nums">{data.skala}</span>
            <span className="text-[11px] opacity-90">dari 5</span>
          </div>
          <div className="min-w-0">
            <p className="text-xs uppercase tracking-wide text-muted">Status kesegaran</p>
            <h2 className="text-xl font-bold leading-tight text-fg">{data.label}</h2>
            <div className="mt-1.5 flex gap-1.5" aria-label="Tingkat kesegaran (3 tingkat tersedia)">
              {AVAILABLE_SCALES.map((n, i) => (
                <span key={n} className={`h-2 w-8 rounded-sm ${i <= levelIdx ? style.bar : "bg-border"}`} />
              ))}
            </div>
          </div>
        </div>
      )}

      {/* 2. Rekomendasi tindakan + perkiraan sisa masa simpan (hanya bila yakin) */}
      {!uncertain && (
        <div className={`rounded-md border p-3.5 ${style.soft}`}>
          <p className="text-xs font-semibold uppercase tracking-wide opacity-80">Rekomendasi</p>
          <p className="mt-1 text-lg font-bold leading-snug">{data.action_recommendation}</p>
          {shelf && (
            <>
              <p className="mt-2 flex items-start gap-1.5 border-t pt-2 text-sm opacity-90">
                <Icon name="clock" className="mt-0.5 h-4 w-4 shrink-0 opacity-80" />
                <span>
                  Perkiraan sisa masa simpan:{" "}
                  <strong className="font-semibold tabular-nums">
                    {data.skala === 1
                      ? "tidak layak"
                      : `${formatHours(shelf.min_jam)}–${formatHours(shelf.max_jam)}`}
                  </strong>
                  {shelf.kategori ? ` • ${shelf.kategori}` : ""}
                </span>
              </p>
              {shelf.catatan && (
                <p className="mt-1 text-[11px] leading-snug opacity-70">{shelf.catatan}</p>
              )}
            </>
          )}
        </div>
      )}

      {/* 3. Keyakinan model */}
      {pct != null && (
        <div>
          <div className="flex items-center justify-between text-sm">
            <span className="text-muted">Keyakinan model</span>
            <span className="font-mono font-semibold tabular-nums text-fg">{pct}%</span>
          </div>
          <div className="mt-1.5 h-2 overflow-hidden rounded-sm bg-border">
            <div className={`h-full rounded-sm ${style.bar}`} style={{ width: `${pct}%` }} />
          </div>
        </div>
      )}

      {/* 4. Dua swatch: terdeteksi vs referensi dataset */}
      <div className="grid grid-cols-2 gap-3">
        <Swatch color={data.detected_color} title="Warna terdeteksi" subtitle="dari foto" />
        <Swatch color={data.reference_color} title={`Referensi skala ${data.skala}`} subtitle={refSub} />
      </div>
      {typeof data.delta_e === "number" && (
        <p className="-mt-2 text-xs text-muted">
          Selisih warna (ΔE): <span className="font-mono tabular-nums text-fg">{data.delta_e}</span>
        </p>
      )}

      {/* 5. Deskripsi indikator (hanya bila yakin) */}
      {!uncertain && (
        <div>
          <h3 className="text-sm font-semibold text-fg">Hasil indikator antosianin</h3>
          <p className="mt-1 text-sm text-muted">{data.description}</p>
          <p className="mt-1 text-xs text-muted">
            Skala 2 dan 4 tidak tersedia karena tidak ada datanya di dataset.
          </p>
        </div>
      )}

      {/* Peringatan */}
      {warnings.length > 0 && (
        <ul className="space-y-1.5">
          {warnings.map((w) => (
            <li key={w} className="flex items-start gap-2 text-xs text-fg">
              <Icon name="alert" className="mt-0.5 h-4 w-4 shrink-0 text-scale-2" />
              {w}
            </li>
          ))}
        </ul>
      )}

      {/* 6. Accordion detail teknis (tertutup) */}
      <details className="group rounded-md border border-border">
        <summary className="flex cursor-pointer items-center justify-between px-3 py-2 text-sm font-medium text-fg">
          Detail teknis
          <Icon name="chevronDown" className="h-4 w-4 text-muted transition-transform group-open:rotate-180" />
        </summary>
        <dl className="space-y-2 border-t border-border px-3 py-3 text-xs">
          {probScales.length > 0 && (
            <div>
              <dt className="font-medium text-fg">Probabilitas per skala</dt>
              <dd className="mt-1.5 space-y-1">
                {probScales.map((s) => {
                  const p = probs[String(s)] ?? 0;
                  return (
                    <div key={s} className="flex items-center gap-2">
                      <span className="w-10 shrink-0 font-mono tabular-nums text-muted">Skala {s}</span>
                      <span className="h-1.5 flex-1 overflow-hidden rounded-sm bg-border">
                        <span
                          className="block h-full rounded-sm bg-fg"
                          style={{ width: `${Math.round(p * 100)}%` }}
                        />
                      </span>
                      <span className="w-10 shrink-0 text-right font-mono tabular-nums text-fg">
                        {Math.round(p * 100)}%
                      </span>
                    </div>
                  );
                })}
                <p className="pt-0.5 text-[11px] text-muted">
                  Skala 2 dan 4 tidak tersedia (tidak ada data).
                </p>
              </dd>
            </div>
          )}
          <div className="grid grid-cols-2 gap-x-4 gap-y-1">
            <dt className="text-muted">Hue (H)</dt>
            <dd className="text-right font-mono tabular-nums text-fg">
              {data.detected_color?.hsv?.h_deg != null ? `${data.detected_color.hsv.h_deg}°` : "-"}
            </dd>
            <dt className="text-muted">Saturasi (S)</dt>
            <dd className="text-right font-mono tabular-nums text-fg">
              {data.detected_color?.hsv?.s_pct != null ? `${data.detected_color.hsv.s_pct}%` : "-"}
            </dd>
            <dt className="text-muted">Value (V)</dt>
            <dd className="text-right font-mono tabular-nums text-fg">
              {data.detected_color?.hsv?.v_pct != null ? `${data.detected_color.hsv.v_pct}%` : "-"}
            </dd>
            <dt className="text-muted">Metode ROI</dt>
            <dd className="text-right font-mono text-fg">{data.roi_method || "-"}</dd>
            <dt className="text-muted">Waktu proses</dt>
            <dd className="text-right font-mono tabular-nums text-fg">
              {data.processing_ms != null ? `${data.processing_ms} ms` : "-"}
            </dd>
            <dt className="text-muted">Versi model</dt>
            <dd className="text-right font-mono text-fg">{data.model_version || "-"}</dd>
          </div>
        </dl>
      </details>

      {/* Nama sampel (opsional, tidak menghalangi pemindaian) */}
      <label className="mt-auto block text-sm">
        <span className="font-medium text-fg">Nama sampel (opsional)</span>
        <input
          value={name}
          onChange={(e) => onNameChange?.(e.target.value)}
          placeholder="mis. Ayam hari ke-2"
          className="mt-1 w-full rounded-md border border-border bg-surface px-3 py-2 text-fg placeholder:text-muted"
        />
      </label>
    </div>
  );
}

function ResultSkeleton() {
  return (
    <div className="flex h-full min-h-[280px] flex-col gap-4" role="status" aria-label="Menganalisis foto">
      <div className="flex items-center gap-4">
        <div className="h-[4.5rem] w-[4.5rem] shrink-0 animate-pulse rounded-md bg-border" />
        <div className="flex-1 space-y-2">
          <div className="h-3 w-24 animate-pulse rounded-sm bg-border" />
          <div className="h-5 w-40 animate-pulse rounded-sm bg-border" />
        </div>
      </div>
      <div className="h-20 animate-pulse rounded-md bg-border" />
      <div className="grid grid-cols-2 gap-3">
        <div className="h-24 animate-pulse rounded-md bg-border" />
        <div className="h-24 animate-pulse rounded-md bg-border" />
      </div>
      <div className="h-12 animate-pulse rounded-sm bg-border" />
    </div>
  );
}

function ResultEmpty() {
  return (
    <div className="flex h-full min-h-[280px] flex-col items-center justify-center text-center text-muted">
      <div className="flex h-14 w-14 items-center justify-center rounded-md bg-surface-2">
        <Icon name="scan" className="h-7 w-7" />
      </div>
      <p className="mt-3 font-semibold text-fg">Belum ada hasil</p>
      <p className="mt-1 max-w-xs text-sm">Arahkan kertas indikator ke kotak di kamera, lalu ketuk untuk memindai.</p>
    </div>
  );
}
