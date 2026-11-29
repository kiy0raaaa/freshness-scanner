// src/components/GuidePage.jsx
// Panduan penggunaan, tips foto, dan arti skala 1-5.

import { SCALE_GUIDE, SCALE_STYLES } from "../constants/scale";

const STEPS = [
  "Foto makanan di wadahnya, pastikan kertas antosianin terlihat jelas.",
  "Tandai kertas indikator dengan kotak seleksi (hanya kertasnya, tanpa makanan).",
  "Tekan Analisis Kesegaran dan tunggu hasilnya.",
  "Baca skala, rekomendasi, dan tingkat keyakinan model.",
];

const TIPS = [
  "Gunakan cahaya merata. Hindari bayangan tangan atau HP di atas kertas.",
  "Hindari pantulan cahaya (glare) dari plastik atau penutup wadah.",
  "Ambil foto dari jarak 15-20 cm, tegak lurus ke kertas.",
  "Gunakan kondisi cahaya yang sama setiap kali memindai agar hasil konsisten.",
  "Jika keyakinan model rendah, ulangi dengan foto yang lebih jelas.",
];

function Card({ title, children }) {
  return (
    <section className="rounded-3xl bg-white p-5 shadow-lg sm:p-8 dark:bg-slate-900">
      <h2 className="mb-4 text-lg font-bold text-slate-900 dark:text-slate-100">{title}</h2>
      {children}
    </section>
  );
}

export default function GuidePage() {
  return (
    <div className="space-y-6">
      <Card title="Cara menggunakan">
        <ol className="space-y-3">
          {STEPS.map((s, i) => (
            <li key={s} className="flex gap-3 text-sm text-slate-700 dark:text-slate-300">
              <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-violet-600 text-xs font-bold text-white">
                {i + 1}
              </span>
              {s}
            </li>
          ))}
        </ol>
      </Card>

      <Card title="Tips foto yang baik">
        <ul className="space-y-2 text-sm text-slate-700 dark:text-slate-300">
          {TIPS.map((t) => <li key={t}>• {t}</li>)}
        </ul>
      </Card>

      <Card title="Arti skala kesegaran">
        <ul className="space-y-3">
          {SCALE_GUIDE.map((s) => (
            <li key={s.skala} className="flex items-center gap-3">
              <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-lg font-bold ${SCALE_STYLES[s.skala].badge}`}>
                {s.skala}
              </span>
              <div className="min-w-0 flex-1">
                <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">{s.nama}</p>
                <p className="text-xs text-slate-600 dark:text-slate-400">{s.arti}</p>
              </div>
              <span
                className="h-6 w-6 shrink-0 rounded-full border border-slate-300 dark:border-slate-600"
                style={{ backgroundColor: s.warna }}
                title="Warna contoh indikator"
              />
            </li>
          ))}
        </ul>
        <p className="mt-4 text-xs text-slate-500 dark:text-slate-400">
          Kertas antosianin berubah warna terhadap gas TVB-N yang dilepas makanan saat membusuk.
          Hasil bersifat estimasi, bukan pengganti uji laboratorium.
        </p>
      </Card>
    </div>
  );
}