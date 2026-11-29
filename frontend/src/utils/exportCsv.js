// src/utils/exportCsv.js
// Helper tunggal ekspor data riwayat pemindaian ke file CSV (UTF-8 BOM untuk Excel).

export function formatTimeId(iso) {
  return new Date(iso).toLocaleString("id-ID", { dateStyle: "medium", timeStyle: "short" });
}

export function exportHistoryCsv(items) {
  const esc = (v) => `"${String(v ?? "").replace(/"/g, '""')}"`;
  const header = [
    "Waktu",
    "Nama Sampel",
    "Jenis Makanan",
    "Skala",
    "Status",
    "Keyakinan (%)",
    "Hue",
    "Warna Terdeteksi",
    "Hex Warna",
  ];
  const rows = items.map((i) => [
    formatTimeId(i.time),
    i.name,
    i.food,
    i.skala,
    i.label,
    i.confidence != null ? Math.round(i.confidence * 100) : "",
    i.hue_val,
    i.detected_color?.name || "",
    i.detected_color?.hex || "",
  ]);
  const csv = [header, ...rows].map((r) => r.map(esc).join(",")).join("\n");
  const blob = new Blob(["\ufeff" + csv], { type: "text/csv;charset=utf-8" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = "riwayat-kesegaran.csv";
  a.click();
  URL.revokeObjectURL(a.href);
}
