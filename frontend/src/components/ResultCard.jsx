// src/components/ResultCard.jsx
// Isi panel hasil di dalam #result sesuai pemetaan §2.6:
// Nama (Kertas <warna>), Keamanan (✅ Aman / ⚠️ Segera olah / ⛔ Tidak layak + skala n/5), Sisa waktu.

import { safetyOf, sisaWaktuOf } from "../constants/scale";

export default function ResultCard({ data, calibration }) {
  if (!data) {
    return (
      <div>
        <small>Estimasi dari warna kertas</small>
        <dl>
          <dt>Nama</dt>
          <dd>—</dd>
          <dt>Keamanan</dt>
          <dd>—</dd>
          <dt>Sisa waktu</dt>
          <dd>—</dd>
        </dl>
      </div>
    );
  }

  if (data.isBarcode) {
    const safety = `${safetyOf(data.skala)} (Exp: ${data.expires_at})`;
    return (
      <div>
        <small>Data kemasan (Barcode Code 128)</small>
        <dl>
          <dt>Nama</dt>
          <dd>{`${data.name} (${data.code})`}</dd>

          <dt>Keamanan</dt>
          <dd>{safety}</dd>

          <dt>Sisa waktu</dt>
          <dd>{data.sisa_waktu}</dd>
        </dl>
      </div>
    );
  }

  const colorName = data.color?.name ? `Kertas ${data.color.name}` : "Kertas indikator";
  const safety = `${safetyOf(data.skala)} (skala ${data.skala}/5)`;
  const sisaWaktu = sisaWaktuOf(data.skala, calibration);

  return (
    <div>
      <small>Estimasi dari warna kertas</small>
      <dl>
        <dt>Nama</dt>
        <dd>{colorName}</dd>

        <dt>Keamanan</dt>
        <dd>{safety}</dd>

        <dt>Sisa waktu</dt>
        <dd>{sisaWaktu}</dd>
      </dl>
    </div>
  );
}
