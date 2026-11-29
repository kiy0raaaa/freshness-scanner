// src/components/GuidePage.jsx
// Panel Bantuan (panduan singkat, tips cahaya & pantulan, arti skala 1-5, dan disclaimer).

import { useState } from "react";
import { SCALE_GUIDE, SCALE_STYLES } from "../constants/scale";
import Icon from "./Icon";

const STEPS = [
  "Letakkan kertas indikator antosianin di dalam wadah bersama makanan (terlihat jelas dari atas).",
  "Arahkan kamera sehingga kertas berada di tengah kotak pemindai.",
  "Tekan tombol Pindai Sekarang (atau ketuk kamera / Spasi). Hasil langsung tampil.",
  "Beri nama sampel secara opsional setelah hasil muncul, lalu lanjutkan ke sampel berikutnya.",
];

const TIPS = [
  "Gunakan cahaya merata dan hindari bayangan tangan atau HP di atas kertas.",
  "Miringkan sedikit sudut kamera jika ada pantulan cahaya (glare) dari plastik wadah.",
  "Jaga jarak sekitar 15–20 cm dengan posisi kertas cukup mengisi kotak pemindai.",
  "Gunakan kondisi pencahayaan konsisten saat mengumpulkan dataset pelatihan.",
];

export default function GuidePage({ defaultOpen = false }) {
  const [open, setOpen] = useState(defaultOpen);

  return (
    <section className="card-editorial rounded-2xl">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        className="flex min-h-[56px] w-full items-center justify-between gap-3 px-4 py-3 text-left sm:px-5"
      >
        <div className="flex items-center gap-3">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[var(--accent-soft)] text-[var(--accent)]">
            <Icon name="help" className="h-4 w-4" />
          </div>
          <div>
            <h3 className="text-sm font-extrabold text-[var(--text)]">Bantuan & Panduan Pemakaian</h3>
            <p className="text-xs text-[var(--muted)]">Cara memotret, tips cahaya, dan arti skala 1–5</p>
          </div>
        </div>
        <Icon
          name="chevronDown"
          className={`h-4 w-4 text-[var(--muted)] transition-transform ${open ? "rotate-180" : ""}`}
        />
      </button>

      {open && (
        <div className="space-y-4 border-t border-[var(--border)] p-4 text-sm sm:px-5">
          <div>
            <h4 className="font-bold text-[var(--text)]">Cara memotret</h4>
            <ol className="mt-2 space-y-2 text-xs text-[var(--muted)]">
              {STEPS.map((s, i) => (
                <li key={s} className="flex items-start gap-2.5">
                  <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[var(--accent)] text-[11px] font-bold text-[var(--accent-fg)]">
                    {i + 1}
                  </span>
                  <span className="text-[var(--text)]">{s}</span>
                </li>
              ))}
            </ol>
          </div>

          <div>
            <h4 className="font-bold text-[var(--text)]">Tips pencahayaan & pantulan plastik</h4>
            <ul className="mt-2 space-y-1.5 text-xs text-[var(--muted)]">
              {TIPS.map((t) => (
                <li key={t}>• {t}</li>
              ))}
            </ul>
          </div>

          <div>
            <h4 className="font-bold text-[var(--text)]">Arti skala kesegaran</h4>
            <ul className="mt-2 space-y-2">
              {SCALE_GUIDE.map((s) => (
                <li key={s.skala} className="flex items-center gap-3 rounded-xl border border-[var(--border)] bg-[var(--card-subtle)] p-2.5">
                  <span
                    className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-sm font-extrabold ${SCALE_STYLES[s.skala].badge}`}
                  >
                    {s.skala}
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="text-xs font-bold text-[var(--text)]">{s.nama}</p>
                    <p className="text-[11px] text-[var(--muted)]">{s.arti}</p>
                  </div>
                  <span
                    className="h-5 w-5 shrink-0 rounded-full border border-[var(--border-strong)]"
                    style={{ backgroundColor: s.warna }}
                    title={`Contoh warna bawaan: ${s.warna}`}
                  />
                </li>
              ))}
            </ul>
          </div>

          <p className="rounded-xl border border-[var(--border)] bg-[var(--surface-alt)] p-3 text-xs text-[var(--muted)]">
            Kertas antosianin berubah warna karena gas TVB-N saat makanan mengalami pembusukan.{" "}
            <strong className="text-[var(--text)]">Hasil bersifat estimasi, bukan pengganti uji laboratorium.</strong>
          </p>
        </div>
      )}
    </section>
  );
}
