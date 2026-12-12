// src/constants/scale.js
// Skala kesegaran 1-5 diukur dari spektrum warna kertas indikator antosianin (bukan foto makanan).
// Palet kelas diselaraskan dengan design system "janganBasi!" (merah-oranye).

export const SCALE_STYLES = {
  5: {
    badge: "bg-[#d92d14] text-white",
    pill: "bg-[#d92d14] text-white",
    bar: "bg-[#d92d14]",
    soft: "border-[#d92d14]/40 bg-[#d92d14]/10 text-[#8f1f0c] dark:text-[#ff9a80]",
  },
  4: {
    badge: "bg-[#e8551f] text-white",
    pill: "bg-[#e8551f] text-white",
    bar: "bg-[#e8551f]",
    soft: "border-[#e8551f]/40 bg-[#e8551f]/10 text-[#8f3410] dark:text-[#ffa987]",
  },
  3: {
    badge: "bg-[#f4661b] text-white",
    pill: "bg-[#f4661b] text-white",
    bar: "bg-[#f4661b]",
    soft: "border-[#f4661b]/45 bg-[#f4661b]/10 text-[#8a3c0d] dark:text-[#ffb184]",
  },
  2: {
    badge: "bg-[#a8390f] text-white",
    pill: "bg-[#a8390f] text-white",
    bar: "bg-[#a8390f]",
    soft: "border-[#a8390f]/45 bg-[#a8390f]/12 text-[#7d2a0b] dark:text-[#e79b78]",
  },
  1: {
    badge: "bg-[#7d1f30] text-[#dcb5bb]",
    pill: "bg-[#7d1f30] text-[#dcb5bb]",
    bar: "bg-[#7d1f30]",
    soft: "border-[#7d1f30]/60 bg-[#7d1f30]/12 text-[#5e1624] dark:text-[#c4677a]",
  },
};

// Label & warna kelas berasal dari backend (SCALE_INFO) dan wajib tetap sinkron.
export const SCALE_GUIDE = [
  {
    skala: 5,
    nama: "Segar (Fresh)",
    warna: "#D81B60",
    emoji: "🔴",
    arti: "Warna kertas indikator paling pekat; metabolit kesegaran masih dominan.",
  },
  {
    skala: 4,
    nama: "Cukup Segar",
    warna: "#8A2BE2",
    emoji: "🟣",
    arti: "Perubahan spektrum awal terukur, masih aman dengan catatan waktu simpan.",
  },
  {
    skala: 3,
    nama: "Kualitas Menurun",
    warna: "#1E88E5",
    emoji: "🔵",
    arti: "Warna kertas mulai bergeser; kualitas menurun dan sebaiknya segera diolah.",
  },
  {
    skala: 2,
    nama: "Basi",
    warna: "#00897B",
    emoji: "🟢",
    arti: "Pergeseran warna jelas menandakan pembusukan pada kertas indikator.",
  },
  {
    skala: 1,
    nama: "Tidak Layak Konsumsi (Inedible)",
    warna: "#2E7D32",
    emoji: "⚫",
    arti: "Warna akhir spektrum; sampel tidak layak dikonsumsi.",
  },
];

export function scaleGuideOf(skala) {
  return SCALE_GUIDE.find((s) => s.skala === Number(skala)) || SCALE_GUIDE[2];
}

// Ringkasan keamanan & estimasi sisa waktu untuk panel hasil Scan.
// Backend hanya mengembalikan skala 1-5, jadi dua nilai ini adalah interpretasi ringkas
// yang diturunkan dari skala (bukan data tambahan dari server).
export const SAFETY_BY_SCALE = {
  5: "Aman",
  4: "Aman",
  3: "Kurang aman",
  2: "Tidak aman",
  1: "Berbahaya",
};

export const SISA_WAKTU_BY_SCALE = {
  5: "± 3 hari",
  4: "± 2 hari",
  3: "± 1 hari",
  2: "< 12 jam",
  1: "Tidak layak",
};

export function safetyOf(skala) {
  return SAFETY_BY_SCALE[Number(skala)] || "—";
}

export function sisaWaktuOf(skala) {
  return SISA_WAKTU_BY_SCALE[Number(skala)] || "—";
}
