// src/components/ResultCard.jsx
// Isi panel data hasil pindai (di dalam #result): nama produk, keamanan, dan estimasi sisa waktu.
// Detail teknis (warna terukur vs referensi, keyakinan, probabilitas) diringkas di bagian "Detail analisis".

import { SCALE_STYLES, safetyOf, sisaWaktuOf } from "../constants/scale";

function confidenceLevel(pct) {
  if (pct >= 80) return { text: "tinggi", cls: "text-[var(--a)]" };
  if (pct >= 60) return { text: "sedang", cls: "text-[var(--b)]" };
  return { text: "rendah", cls: "text-[#a8390f] dark:text-[#e79b78]" };
}

export default function ResultCard({
  data,
  loading = false,
  confidenceThreshold = 60,
  sampleName = "",
  onSampleNameChange,
  onCopy,
  shaking = false,
}) {
  if (loading && !data) {
    return (
      <div role="status" aria-label="Memuat hasil">
        <dl>
          <dt>Status</dt>
          <dd>Memindai kertas indikator...</dd>
        </dl>
        <small>Mengekstrak warna ROI lalu mengklasifikasi skala.</small>
      </div>
    );
  }

  if (!data) {
    return (
      <div>
        <dl>
          <dt>Status</dt>
          <dd>Belum ada hasil</dd>
        </dl>
        <small>Arahkan kertas antosianin ke kamera untuk memindai otomatis.</small>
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
    <div className={shaking ? "shake" : ""}>
      <dl>
        <dt>Nama produk</dt>
        <dd>
          <input
            type="text"
            value={sampleName}
            onChange={(e) => onSampleNameChange?.(e.target.value)}
            placeholder="Tanpa nama"
            aria-label="Nama produk"
          />
        </dd>

        <dt>Keamanan</dt>
        <dd>
          {safetyOf(data.skala)} · <b>{data.label}</b>
        </dd>

        <dt>Sisa waktu</dt>
        <dd>{sisaWaktuOf(data.skala)}</dd>
      </dl>

      {lowConfidence && (
        <small role="alert">
          Keyakinan di bawah ambang {confidenceThreshold}%. Pindai ulang dengan cahaya lebih rata.
        </small>
      )}

      {data.paper_found === false && (
        <small role="alert">
          Kertas indikator mungkin di luar kotak. Kepercayaan hasil diturunkan.
        </small>
      )}

      <details>
        <summary>Detail analisis</summary>
        <div>
          <dl>
            <dt>Kertas terukur</dt>
            <dd>
              <span
                data-testid="detected-swatch"
                className="swatch"
                style={{ backgroundColor: detectedHex }}
                title={`Warna terdeteksi: ${detectedHex}`}
              />
              {detectedName} {detectedHex}
            </dd>

            <dt>Referensi skala</dt>
            <dd>
              <span
                data-testid="reference-swatch"
                className="swatch"
                style={{ backgroundColor: referenceHex }}
                title={`Referensi skala ${data.skala}: ${referenceHex}`}
              />
              {referenceName || referenceSource} ({referenceSource})
            </dd>

            <dt>Hue rata-rata</dt>
            <dd>{data.hue_val}</dd>

            {hasConfidence && (
              <>
                <dt>Keyakinan</dt>
                <dd className={level.cls}>
                  {pct}% ({level.text})
                </dd>
              </>
            )}
          </dl>

          <p>{data.description}</p>
          <div className="muted">
            {data.quality && <span>Kecerahan: {data.quality.brightness} · </span>}
            {data.model_version && <span>Model: {data.model_version} · </span>}
            {typeof data.processing_ms === "number" && <span>{data.processing_ms} ms</span>}
          </div>
          {data.quality?.hints?.length > 0 && <p>{data.quality.hints.join(" ")}</p>}
          {data.probabilities && (
            <div className="probs">
              {[5, 4, 3, 2, 1].map((s) => (
                <span key={s}>
                  S{s}
                  <br />
                  {Math.round((data.probabilities[String(s)] || 0) * 100)}%
                </span>
              ))}
            </div>
          )}
        </div>
      </details>

      <div id="hist-actions">
        <button type="button" className="btn" onClick={onCopy}>
          Salin ringkasan
        </button>
        {hasConfidence && (
          <span className={`badge ${style.badge}`} style={{ alignSelf: "center" }}>
            {pct}% yakin
          </span>
        )}
      </div>
    </div>
  );
}
