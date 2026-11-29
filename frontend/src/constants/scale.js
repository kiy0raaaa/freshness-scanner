// src/constants/scale.js
// Gaya datar berbasis Color Theory (harmonis dengan palet Forest Botanical di tema terang & gelap)
// sambil menjaga pembedaan semantik yang tegas untuk keamanan pangan.

export const SCALE_STYLES = {
  5: {
    badge: "bg-[#32523D] text-[#FDFCF9] dark:bg-[#78AD8A] dark:text-[#0D1510]",
    pill: "bg-[#32523D] text-[#FDFCF9] dark:bg-[#78AD8A] dark:text-[#0D1510]",
    bar: "bg-[#32523D] dark:bg-[#78AD8A]",
    soft: "border-[#BDD1C3] bg-[#E9EFE9] text-[#1D3225] dark:border-[#345440] dark:bg-[#1E3025] dark:text-[#DCECE1]",
  },
  4: {
    badge: "bg-[#466376] text-[#FDFCF9] dark:bg-[#7EA5BF] dark:text-[#0C161D]",
    pill: "bg-[#466376] text-[#FDFCF9] dark:bg-[#7EA5BF] dark:text-[#0C161D]",
    bar: "bg-[#466376] dark:bg-[#7EA5BF]",
    soft: "border-[#C2D2DD] bg-[#ECF1F5] text-[#223542] dark:border-[#365063] dark:bg-[#1B2933] dark:text-[#DAE6EE]",
  },
  3: {
    badge: "bg-[#B5975C] text-[#1B160A] dark:bg-[#DEC38A] dark:text-[#1B160A]",
    pill: "bg-[#B5975C] text-[#FFFFFF] dark:bg-[#DEC38A] dark:text-[#1B160A]",
    bar: "bg-[#B5975C] dark:bg-[#DEC38A]",
    soft: "border-[#E3D5B6] bg-[#F7F1E3] text-[#433415] dark:border-[#5D4C29] dark:bg-[#2C2516] dark:text-[#F4E6C8]",
  },
  2: {
    badge: "bg-[#C76C3D] text-[#FFFFFF] dark:bg-[#E7986E] dark:text-[#211007]",
    pill: "bg-[#C76C3D] text-[#FFFFFF] dark:bg-[#E7986E] dark:text-[#211007]",
    bar: "bg-[#C76C3D] dark:bg-[#E7986E]",
    soft: "border-[#EBC8B5] bg-[#FAEEE7] text-[#4F240F] dark:border-[#663720] dark:bg-[#311C12] dark:text-[#F8DCD0]",
  },
  1: {
    badge: "bg-[#BF5236] text-[#FFFFFF] dark:bg-[#EE957B] dark:text-[#240B06]",
    pill: "bg-[#BF5236] text-[#FFFFFF] dark:bg-[#EE957B] dark:text-[#240B06]",
    bar: "bg-[#BF5236] dark:bg-[#EE957B]",
    soft: "border-[#EFC7BD] bg-[#FCEDEA] text-[#541C10] dark:border-[#6A2E22] dark:bg-[#361A15] dark:text-[#FAD9D1]",
  },
};

export const SCALE_GUIDE = [
  { skala: 5, nama: "Segar (Fresh)", warna: "#D81B60", arti: "Makanan dalam kondisi segar. Aman dikonsumsi." },
  { skala: 4, nama: "Cukup Segar", warna: "#8A2BE2", arti: "Masih aman, sebaiknya segera dimakan." },
  { skala: 3, nama: "Kualitas Menurun", warna: "#1E88E5", arti: "Kualitas mulai turun. Segera olah dan masak matang." },
  { skala: 2, nama: "Basi", warna: "#00897B", arti: "Tanda pembusukan jelas. Sebaiknya tidak dikonsumsi." },
  { skala: 1, nama: "Tidak Layak Konsumsi (Inedible)", warna: "#2E7D32", arti: "Jangan dikonsumsi, segera buang." },
];
