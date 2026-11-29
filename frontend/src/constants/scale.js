// src/constants/scale.js
// Gaya dan keterangan tiap skala kesegaran.
// Class Tailwind ditulis utuh (tidak disusun dinamis) supaya terbaca Tailwind.

export const SCALE_STYLES = {
  5: {
    badge: "bg-emerald-500 text-white",
    bar: "bg-emerald-500",
    soft: "border-emerald-200 bg-emerald-50 text-emerald-900 dark:border-emerald-800 dark:bg-emerald-950 dark:text-emerald-100",
  },
  4: {
    badge: "bg-blue-500 text-white",
    bar: "bg-blue-500",
    soft: "border-blue-200 bg-blue-50 text-blue-900 dark:border-blue-800 dark:bg-blue-950 dark:text-blue-100",
  },
  3: {
    badge: "bg-yellow-400 text-yellow-950",
    bar: "bg-yellow-400",
    soft: "border-yellow-200 bg-yellow-50 text-yellow-900 dark:border-yellow-800 dark:bg-yellow-950 dark:text-yellow-100",
  },
  2: {
    badge: "bg-orange-500 text-white",
    bar: "bg-orange-500",
    soft: "border-orange-200 bg-orange-50 text-orange-900 dark:border-orange-800 dark:bg-orange-950 dark:text-orange-100",
  },
  1: {
    badge: "bg-red-500 text-white",
    bar: "bg-red-500",
    soft: "border-red-200 bg-red-50 text-red-900 dark:border-red-800 dark:bg-red-950 dark:text-red-100",
  },
};

// Dipakai di halaman Panduan. `warna` adalah warna contoh kertas indikator
// (samakan dengan color_code di SCALE_INFO pada backend/main.py).
export const SCALE_GUIDE = [
  { skala: 5, nama: "Segar (Fresh)", warna: "#D81B60", arti: "Makanan dalam kondisi segar. Aman dikonsumsi." },
  { skala: 4, nama: "Cukup Segar", warna: "#8A2BE2", arti: "Masih aman, sebaiknya segera dimakan." },
  { skala: 3, nama: "Kualitas Menurun", warna: "#1E88E5", arti: "Kualitas mulai turun. Segera olah dan masak matang." },
  { skala: 2, nama: "Basi", warna: "#00897B", arti: "Tanda pembusukan jelas. Sebaiknya tidak dikonsumsi." },
  { skala: 1, nama: "Tidak Layak Konsumsi (Inedible)", warna: "#2E7D32", arti: "Jangan dikonsumsi, segera buang." },
];