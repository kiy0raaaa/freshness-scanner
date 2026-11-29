// src/components/ResultCard.jsx
// Kartu hasil pindai bergaya editorial bersih: badge skala, rekomendasi utama, 2 swatch warna, & edit nama inline.

import { SCALE_STYLES } from "../constants/scale";
import Icon from "./Icon";

function confidenceLevel(pct) {
  if (pct >= 80) return { text: "Tinggi", cls: "text-[var(--accent)]" };
  if (pct >= 60) return { text: "Sedang", cls: "text-[var(--warm)]" };
  return { text: "Rendah", cls: "text-[var(--danger)]" };
}

export default function ResultCard({
  data,
  loading = false,
  confidenceThreshold = 60,
  sampleName = "",
  foodType = "",
  onSampleNameChange,
  onFoodTypeChange,
  onCopy,
  shaking = false,
}) {
  if (loading && !data) {
    return (
      <div role="status" aria-label="Memuat hasil" className="card-editorial flex h-full min-h-[240px] flex-col justify-between space-y-3 rounded-2xl p-4">
        <div className="flex items-center gap-3">
          <div className="h-14 w-14 animate-pulse rounded-xl bg-[var(--surface-alt)]" />
          <div className="flex-1 space-y-2">
            <div className="h-3 w-24 animate-pulse rounded bg-[var(--surface-alt)]" />
            <div className="h-5 w-44 animate-pulse rounded bg-[var(--surface-alt)]" />
          </div>
        </div>
        <div className="h-16 animate-pulse rounded-xl bg-[var(--surface-alt)]" />
        <div className="h-14 animate-pulse rounded-xl bg-[var(--surface-alt)]" />
      </div>
    );
  }

  if (!data) {
    return (
      <div className="card-editorial flex h-full min-h-[240px] flex-col items-center justify-center rounded-2xl border-dashed p-6 text-center">
        <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-[var(--accent-soft)] text-[var(--accent)]">
          <Icon name="scan" className="h-5 w-5" />
        </div>
        <p className="mt-3 text-sm font-bold text-[var(--text)]">Belum ada hasil pemindaian</p>
        <p className="mt-1 max-w-xs text-xs leading-relaxed text-[var(--muted)]">
          Arahkan kertas indikator ke kotak pemindai di atas lalu klik <strong className="text-[var(--text)]">Pindai Sekarang</strong>. Hasil langsung tampil di sini.
        </p>
      </div>
    );
  }

  const style = SCALE_STYLES[data.skala] ?? SCALE_STYLES[3];
  const hasConfidence = typeof data.confidence === "number";
  const pct = hasConfidence ? Math.round(data.confidence * 100) : null;
  const level = hasConfidence ? confidenceLevel(pct) : null;
  const lowConfidence = hasConfidence && pct < confidenceThreshold;

  const detectedHex = data.detected_color?.hex || data.color_code;
  const detectedName = data.detected_color?.name || "terukur";
  const referenceHex = data.reference_color?.hex || data.color_code;
  const referenceName = data.reference_color?.name || "";
  const referenceSource = data.reference_color?.source === "dataset" ? "dataset" : "bawaan";

  return (
    <div
      className={`card-editorial flex h-full flex-col justify-between gap-3 rounded-2xl p-4 transition-opacity duration-150 ${
        loading ? "opacity-65" : "opacity-100"
      } ${shaking ? "animate-shake" : ""}`}
    >
      {/* Header skala + status + tombol salin ringkas */}
      <div className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 items-center gap-3">
          <div className={`flex h-14 w-14 shrink-0 flex-col items-center justify-center rounded-xl ${style.badge}`}>
            <span className="text-2xl font-extrabold leading-none">{data.skala}</span>
            <span className="mt-0.5 text-[10px] font-medium opacity-85">dari 5</span>
          </div>
          <div className="min-w-0">
            <p className="eyebrow text-[var(--muted)]">
              Skala {data.skala} • Status Kesegaran
            </p>
            <h2 className="mt-0.5 truncate text-lg font-extrabold tracking-tight text-[var(--text)]">
              {data.label}
            </h2>
          </div>
        </div>
        <button
          type="button"
          onClick={onCopy}
          aria-label="Salin ringkasan hasil"
          title="Salin ringkasan"
          className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-[var(--border)] bg-[var(--card-subtle)] text-[var(--muted)] transition-colors hover:border-[var(--border-strong)] hover:text-[var(--text)]"
        >
          <Icon name="copy" className="h-4 w-4" />
        </button>
      </div>

      {/* Rekomendasi paling menonjol */}
      <div className={`rounded-xl border px-3.5 py-2.5 ${style.soft}`}>
        <p className="eyebrow opacity-80">Rekomendasi Tindakan</p>
        <p className="mt-0.5 text-sm font-bold leading-snug">{data.action_recommendation}</p>
      </div>

      {/* Peringatan posisi kertas tidak terdeteksi */}
      {data.paper_found === false && (
        <div role="alert" className="flex items-start gap-2 rounded-xl border border-[var(--border-strong)] bg-[var(--warm-soft)] px-3 py-2 text-xs text-[var(--text)]">
          <Icon name="alert" className="mt-0.5 h-4 w-4 shrink-0 text-[var(--warm)]" />
          <span>Kertas indikator mungkin tidak berada di dalam kotak. Kepercayaan hasil diturunkan.</span>
        </div>
      )}

      {/* Dua swatch berlabel: warna terukur vs referensi kelas */}
      <div className="grid grid-cols-2 gap-2.5">
        <div className="flex items-center gap-2.5 rounded-xl border border-[var(--border)] bg-[var(--card-subtle)] px-3 py-2">
          <span
            data-testid="detected-swatch"
            className="h-7 w-7 shrink-0 rounded-full border border-[var(--border-strong)]"
            style={{ backgroundColor: detectedHex }}
            title={`Warna terdeteksi: ${detectedHex}`}
          />
          <div className="min-w-0">
            <p className="text-[11px] font-medium text-[var(--muted)]">Warna terdeteksi</p>
            <p className="truncate text-xs font-bold capitalize text-[var(--text)]">
              {detectedName} <span className="font-mono font-normal text-[var(--muted)]">{detectedHex}</span>
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2.5 rounded-xl border border-[var(--border)] bg-[var(--card-subtle)] px-3 py-2">
          <span
            data-testid="reference-swatch"
            className="h-7 w-7 shrink-0 rounded-full border border-[var(--border-strong)]"
            style={{ backgroundColor: referenceHex }}
            title={`Referensi skala ${data.skala}: ${referenceHex}`}
          />
          <div className="min-w-0">
            <p className="text-[11px] font-medium text-[var(--muted)]">Referensi skala {data.skala}</p>
            <p className="truncate text-xs font-bold capitalize text-[var(--text)]">
              {referenceName || referenceSource}{" "}
              <span className="font-mono font-normal text-[var(--muted)]">
                ({referenceSource}) {referenceHex}
              </span>
            </p>
          </div>
        </div>
      </div>

      {/* Keyakinan model & nama sampel inline */}
      <div className="grid gap-2.5 lg:grid-cols-2">
        {hasConfidence && (
          <div className="rounded-xl border border-[var(--border)] bg-[var(--card-subtle)] px-3 py-2">
            <div className="flex items-center justify-between text-xs">
              <span className="font-medium text-[var(--muted)]">Keyakinan</span>
              <span className={`font-bold ${level.cls}`}>
                {pct}% ({level.text})
              </span>
            </div>
            <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-[var(--surface-alt)]">
              <div className={`h-full rounded-full ${style.bar}`} style={{ width: `${pct}%` }} />
            </div>
            {lowConfidence && (
              <p className="mt-1 text-[11px] text-[var(--danger)]">
                Di bawah ambang {confidenceThreshold}%. Coba pindai ulang lebih jelas.
              </p>
            )}
          </div>
        )}

        <div className="flex min-h-[44px] items-center gap-2 rounded-xl border border-[var(--border)] bg-[var(--card-subtle)] px-3 py-1">
          <Icon name="edit" className="h-4 w-4 shrink-0 text-[var(--muted)]" />
          <input
            type="text"
            value={sampleName}
            onChange={(e) => onSampleNameChange?.(e.target.value)}
            placeholder="Nama sampel"
            aria-label="Nama sampel"
            className="min-w-0 flex-1 bg-transparent py-1 text-xs font-medium text-[var(--text)] placeholder:text-[var(--muted)] focus:outline-none"
          />
          <input
            type="text"
            value={foodType}
            onChange={(e) => onFoodTypeChange?.(e.target.value)}
            placeholder="Jenis"
            aria-label="Jenis makanan"
            className="w-16 border-l border-[var(--border)] bg-transparent py-1 pl-2 text-xs font-medium text-[var(--text)] placeholder:text-[var(--muted)] focus:outline-none"
          />
        </div>
      </div>

      {/* Detail analisis & distribusi probabilitas (bisa dilipat) */}
      <details className="group rounded-xl border border-[var(--border)] bg-[var(--card-subtle)] px-3 py-2 text-xs">
        <summary className="flex cursor-pointer list-none items-center justify-between font-semibold text-[var(--muted)] hover:text-[var(--text)]">
          <span>Detail analisis, deskripsi & probabilitas</span>
          <Icon name="chevronDown" className="h-4 w-4 transition-transform group-open:rotate-180" />
        </summary>
        <div className="mt-2 space-y-2 border-t border-[var(--border)] pt-2 text-[var(--muted)]">
          <p className="text-[var(--text)]">{data.description}</p>
          <div className="flex flex-wrap gap-x-4 gap-y-1">
            <span>Hue: {data.hue_val}</span>
            {data.quality && <span>Kecerahan: {data.quality.brightness}</span>}
            {data.model_version && <span>Model: {data.model_version}</span>}
            {typeof data.processing_ms === "number" && <span>{data.processing_ms} ms</span>}
          </div>
          {data.quality?.hints?.length > 0 && (
            <p className="text-[var(--warm)]">{data.quality.hints.join(" ")}</p>
          )}
          {data.probabilities && (
            <div className="space-y-1 pt-1">
              <p className="font-bold text-[var(--text)]">Probabilitas per skala</p>
              <div className="grid grid-cols-5 gap-1.5 text-center">
                {[5, 4, 3, 2, 1].map((s) => {
                  const p = Math.round((data.probabilities[String(s)] || 0) * 100);
                  return (
                    <div key={s} className="rounded-lg border border-[var(--border)] bg-[var(--card)] px-1 py-1.5">
                      <p className="text-[10px] font-bold text-[var(--text)]">S{s}</p>
                      <p className="text-[11px] font-medium text-[var(--muted)]">{p}%</p>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      </details>
    </div>
  );
}
