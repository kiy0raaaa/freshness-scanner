// src/utils/historyCsv.js
// Pemformatan waktu dan ekspor riwayat ke CSV (dipakai Riwayat & Pengaturan).

/** Format waktu ISO menjadi teks Indonesia yang mudah dibaca. */
export function formatTime(iso) {
  return new Date(iso).toLocaleString("id-ID", { dateStyle: "medium", timeStyle: "short" });
}

/** Mengunduh daftar riwayat sebagai berkas CSV (kompatibel Excel). */
export function exportHistoryCsv(items) {
  const esc = (v) => `"${String(v ?? "").replace(/"/g, '""')}"`;
  const header = ["Waktu", "Nama Sampel", "Jenis Makanan", "Skala", "Status", "Keyakinan (%)", "Hue"];
  const rows = items.map((i) => [
    formatTime(i.time),
    i.name,
    i.food,
    i.skala,
    i.label,
    i.confidence != null ? Math.round(i.confidence * 100) : "",
    i.hue_val,
  ]);
  const csv = [header, ...rows].map((r) => r.map(esc).join(",")).join("\n");
  // BOM supaya Excel membaca UTF-8 dengan benar
  const blob = new Blob(["\ufeff" + csv], { type: "text/csv;charset=utf-8" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = "riwayat-kesegaran.csv";
  a.click();
  URL.revokeObjectURL(a.href);
}
