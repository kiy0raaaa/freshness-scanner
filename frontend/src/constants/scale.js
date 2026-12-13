// src/constants/scale.js
// Pemetaan skala 1-5 ke emoji & teks UI sesuai §2.6 (tanpa angka sisa waktu karangan).

export const SCALE_GUIDE = [
  {
    skala: 5,
    nama: "Segar",
    warna: "#D81B60",
    emoji: "🔴",
    arti: "Merah-pink (pH rendah); indikasi warna kertas menunjukkan kondisi segar.",
  },
  {
    skala: 4,
    nama: "Cukup Segar",
    warna: "#8A2BE2",
    emoji: "🟣",
    arti: "Ungu (pH mulai naik); masih aman bila segera disimpan dingin atau diolah.",
  },
  {
    skala: 3,
    nama: "Kualitas Menurun",
    warna: "#1E88E5",
    emoji: "🔵",
    arti: "Biru (pH netral-basa); kualitas menurun, sebaiknya segera dimasak.",
  },
  {
    skala: 2,
    nama: "Basi",
    warna: "#43A047",
    emoji: "🟢",
    arti: "Hijau (pH basa); indikasi warna pembusukan sudah jelas.",
  },
  {
    skala: 1,
    nama: "Tidak Layak Konsumsi",
    warna: "#C0CA33",
    emoji: "🟡",
    arti: "Kuning-hijau (pH basa lanjut); indikasi warna tahap akhir, sampel tidak layak dikonsumsi.",
  },
];

export const EMOJI_BY_SCALE = {
  5: "🔴",
  4: "🟣",
  3: "🔵",
  2: "🟢",
  1: "🟡",
};

export function emojiOf(skala) {
  return EMOJI_BY_SCALE[Number(skala)] || "🔵";
}

export function scaleGuideOf(skala) {
  return SCALE_GUIDE.find((s) => s.skala === Number(skala)) || SCALE_GUIDE[2];
}

/** §2.6: Skala 5-4 -> ✅ Aman; 3 -> ⚠️ Segera olah; 2-1 -> ⛔ Tidak layak */
export function safetyOf(skala) {
  const n = Number(skala);
  if (n >= 4) return "✅ Aman";
  if (n === 3) return "⚠️ Segera olah";
  if (n >= 1) return "⛔ Tidak layak";
  return "—";
}

export function safetyShortOf(skala) {
  const n = Number(skala);
  if (n >= 4) return "aman";
  if (n === 3) return "segera olah";
  if (n >= 1) return "tidak layak";
  return "—";
}

/**
 * §2.6: Sisa waktu hanya berasal dari kalibrasi CSV (bila ada kolom waktu + suhu simpan).
 * Bila sumber masih default-literature atau tidak tersedia di CSV -> "—".
 */
export function sisaWaktuOf(skala, calibration) {
  if (!calibration || !calibration.sisa_waktu_jam) return "—";
  const cls = calibration.classes?.[String(skala)];
  if (!cls || !String(cls.source || "").startsWith("csv")) return "—";
  const byTemp = calibration.sisa_waktu_jam[cls.label];
  if (!byTemp || typeof byTemp !== "object") return "—";
  const tempKey = byTemp["4"] !== undefined ? "4" : Object.keys(byTemp)[0];
  if (tempKey === undefined) return "—";
  const jam = Number(byTemp[tempKey]);
  if (!Number.isFinite(jam)) return "—";
  if (jam <= 0) return `0 jam (${tempKey} °C)`;
  if (jam >= 24 && jam % 24 === 0) return `${jam / 24} hari (${tempKey} °C)`;
  return `${jam} jam (${tempKey} °C)`;
}

export function formatTimeId(iso) {
  if (!iso) return "";
  try {
    return new Date(iso).toLocaleString("id-ID", {
      day: "2-digit",
      month: "short",
      hour: "2-digit",
      minute: "2-digit",
    });
  } catch {
    return String(iso);
  }
}
