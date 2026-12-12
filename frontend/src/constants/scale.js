// src/constants/scale.js
// Gaya dan keterangan tiap skala kesegaran (§9: warna hanya untuk makna).
// Class Tailwind ditulis utuh (tidak disusun dinamis) supaya terbaca Tailwind.

export const SCALE_STYLES = {
  5: {
    badge: "bg-scale-5 text-white",
    bar: "bg-scale-5",
    soft: "border border-border border-l-4 border-l-scale-5 bg-surface-2 text-fg",
  },
  4: {
    badge: "bg-scale-4 text-white",
    bar: "bg-scale-4",
    soft: "border border-border border-l-4 border-l-scale-4 bg-surface-2 text-fg",
  },
  3: {
    // Kuning butuh teks gelap agar kontras AA terjaga.
    badge: "bg-scale-3 text-[#1b1b18]",
    bar: "bg-scale-3",
    soft: "border border-border border-l-4 border-l-scale-3 bg-surface-2 text-fg",
  },
  2: {
    badge: "bg-scale-2 text-white",
    bar: "bg-scale-2",
    soft: "border border-border border-l-4 border-l-scale-2 bg-surface-2 text-fg",
  },
  1: {
    badge: "bg-scale-1 text-white",
    bar: "bg-scale-1",
    soft: "border border-border border-l-4 border-l-scale-1 bg-surface-2 text-fg",
  },
};

export function scaleStyle(skala) {
  return SCALE_STYLES[skala] ?? SCALE_STYLES[3];
}

// Fallback halaman Panduan bila /api/meta tidak tersedia.
// Warna = warna referensi dataset (median ROI per skala, lihat model_meta.json).
export const SCALE_GUIDE = [
  { skala: 5, nama: "Segar", warna: "#834667", arti: "Warna indikator menunjukkan makanan dalam kondisi segar. Aman dikonsumsi." },
  { skala: 4, nama: "Cukup Segar", warna: "#937E92", arti: "Warna indikator masih mendekati kondisi segar. Aman dikonsumsi, sebaiknya segera dimakan." },
  { skala: 3, nama: "Kualitas Menurun", warna: "#A3B6BD", arti: "Warna indikator mulai bergeser; kualitas menurun. Segera olah dan masak sampai matang." },
  { skala: 2, nama: "Basi", warna: "#9FBAC0", arti: "Warna indikator menunjukkan tanda pembusukan yang jelas. Sebaiknya tidak dikonsumsi." },
  { skala: 1, nama: "Tidak Layak Konsumsi", warna: "#9BBEC2", arti: "Warna indikator sudah jauh bergeser. Jangan dikonsumsi, segera buang." },
];
