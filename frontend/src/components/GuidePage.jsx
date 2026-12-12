// src/components/GuidePage.jsx
// Panduan penggunaan, tips foto, arti skala 1-5, dan info model.
// Warna contoh indikator diambil dari /api/meta (warna referensi dataset).
// Bila server tidak tersedia, dipakai nilai fallback yang juga berasal dari dataset.

import { useEffect, useState } from "react";
import { getMeta } from "../api/scanApi";
import { SCALE_GUIDE, scaleStyle } from "../constants/scale";

const STEPS = [
  "Buka halaman Pindai — kamera langsung menyala (izin diminta sekali).",
  "Arahkan kertas indikator ke dalam kotak panduan di layar.",
  "Ketuk kotak panduan (atau tekan Spasi) untuk memindai. Hasil langsung muncul.",
  "Hasil berikutnya menggantikan yang lama. Pindai lagi tanpa tombol tambahan.",
];

const TIPS = [
  "Gunakan cahaya merata. Hindari bayangan tangan atau HP di atas kertas.",
  "Hindari pantulan cahaya (glare) dari plastik atau penutup wadah.",
  "Ambil foto dari jarak 15-20 cm dengan kamera tegak lurus ke kertas.",
  "Gunakan kondisi cahaya yang sama setiap kali memindai agar hasil konsisten.",
  "Jika keyakinan model rendah, ulangi dengan foto yang lebih jelas.",
];

function Card({ title, children }) {
  return (
    <section className="rounded-[10px] border border-border bg-surface p-5 sm:p-8">
      <h2 className="mb-4 text-lg font-bold text-fg">{title}</h2>
      {children}
    </section>
  );
}

/** Jam -> teks singkat ("18 jam", "3 hari"). */
function formatHours(h) {
  if (h == null || h <= 0) return "-";
  if (h < 24) return `${Number.isInteger(h) ? h : h.toFixed(1)} jam`;
  const d = h / 24;
  return `${Number.isInteger(d) ? d : d.toFixed(1)} hari`;
}

/** Susun daftar skala dari /api/meta; fallback ke SCALE_GUIDE (juga dari dataset). */
function buildScales(meta) {
  const table = meta?.scales;
  if (!table) {
    return SCALE_GUIDE.map((s) => ({
      skala: s.skala,
      nama: s.nama,
      deskripsi: s.arti,
      warna: s.warna,
      sumber: "fallback",
    }));
  }
  return [5, 4, 3, 2, 1].map((n) => {
    const e = table[String(n)] || {};
    const ref = e.reference_color || {};
    return {
      skala: n,
      nama: e.label || SCALE_GUIDE.find((s) => s.skala === n)?.nama || `Skala ${n}`,
      deskripsi: e.description || SCALE_GUIDE.find((s) => s.skala === n)?.arti || "",
      warna: ref.hex || SCALE_GUIDE.find((s) => s.skala === n)?.warna,
      sumber: ref.sumber || "fallback",
      // Skala tanpa sampel di dataset (n = 0 / interpolasi) ditandai tidak tersedia.
      tersedia: ref.n == null ? true : ref.n > 0,
      shelf: e.shelf_life,
    };
  });
}

export default function GuidePage() {
  const [meta, setMeta] = useState(null);

  useEffect(() => {
    let alive = true;
    getMeta()
      .then((d) => { if (alive) setMeta(d); })
      .catch(() => { /* server mati: pakai fallback */ });
    return () => { alive = false; };
  }, []);

  const scales = buildScales(meta);
  const model = meta?.model;

  return (
    <div className="space-y-6">
      <Card title="Cara menggunakan">
        <ol className="space-y-3">
          {STEPS.map((s, i) => (
            <li key={s} className="flex gap-3 text-sm text-fg">
              <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-fg font-mono text-xs font-bold tabular-nums text-bg">
                {i + 1}
              </span>
              {s}
            </li>
          ))}
        </ol>
      </Card>

      <Card title="Tips foto yang baik">
        <ul className="space-y-2 text-sm text-fg">
          {TIPS.map((t) => <li key={t}>• {t}</li>)}
        </ul>
      </Card>

      <Card title="Arti skala kesegaran">
        <ul className="space-y-3">
          {scales.map((s) => (
            <li key={s.skala} className="flex items-center gap-3">
              <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-md font-mono text-lg font-bold tabular-nums ${scaleStyle(s.skala).badge}`}>
                {s.skala}
              </span>
              <div className="min-w-0 flex-1">
                <p className="text-sm font-semibold text-fg">
                  {s.nama}
                  {s.tersedia === false && (
                    <span className="ml-2 font-mono text-[11px] font-normal text-muted">tidak tersedia</span>
                  )}
                </p>
                <p className="text-xs text-muted">{s.deskripsi}</p>
                {s.shelf && (
                  <p className="mt-0.5 font-mono text-xs tabular-nums text-muted">
                    {s.tersedia === false
                      ? "Data: tidak tersedia (nilai interpolasi)"
                      : `perkiraan sisa ± ${formatHours(s.shelf.min_jam)}–${formatHours(s.shelf.max_jam)}`}
                  </p>
                )}
              </div>
              <span
                className="h-6 w-6 shrink-0 rounded-sm border border-border"
                style={{ backgroundColor: s.warna }}
                title={`Warna referensi dataset skala ${s.skala}`}
              />
            </li>
          ))}
        </ul>
        <p className="mt-4 text-xs text-muted">
          Kertas antosianin berubah warna karena gas TVB-N yang dilepas makanan saat membusuk.
          Warna contoh di atas adalah warna referensi median dari dataset (bukan foto).
          Hasil bersifat estimasi, bukan pengganti uji laboratorium.
        </p>
      </Card>

      {model && (
        <Card title="Tentang model">
          <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-sm">
            <dt className="text-muted">Model</dt>
            <dd className="text-right font-medium text-fg">{model.model_name || "-"}</dd>
            <dt className="text-muted">Jumlah sampel</dt>
            <dd className="text-right font-mono tabular-nums text-fg">{model.n_samples ?? "-"}</dd>
            <dt className="text-muted">Akurasi (group-aware)</dt>
            <dd className="text-right font-mono tabular-nums text-fg">
              {model.metrics?.group_aware?.accuracy != null ? `${Math.round(model.metrics.group_aware.accuracy * 100)}%` : "-"}
            </dd>
            <dt className="text-muted">Macro-F1</dt>
            <dd className="text-right font-mono tabular-nums text-fg">
              {model.metrics?.group_aware?.macro_f1 != null ? model.metrics.group_aware.macro_f1.toFixed(3) : "-"}
            </dd>
            <dt className="text-muted">Akurasi (data asli)</dt>
            <dd className="text-right font-mono tabular-nums text-fg">
              {model.metrics?.real_only_group_aware?.accuracy != null
                ? `${Math.round(model.metrics.real_only_group_aware.accuracy * 100)}%`
                : "-"}
            </dd>
            <dt className="text-muted">Versi</dt>
            <dd className="text-right font-mono text-fg">{model.version || "-"}</dd>
          </dl>
          {model.caveats?.length > 0 && (
            <ul className="mt-4 space-y-1.5 border-t border-border pt-3">
              {model.caveats.map((c) => (
                <li key={c} className="text-xs text-muted">• {c}</li>
              ))}
            </ul>
          )}
        </Card>
      )}
    </div>
  );
}
