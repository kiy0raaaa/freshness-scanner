// src/components/HistPage.jsx
// Halaman Riwayat: daftar pindai kertas indikator sesuai pemetaan §2.6.

import { emojiOf, formatTimeId, safetyShortOf } from "../constants/scale";

export default function HistPage({ hidden = false, items, onClear, notify }) {
  function handleClear() {
    onClear?.();
    notify?.("Riwayat dihapus");
  }

  return (
    <section id="hist" hidden={hidden}>
      <h2>Riwayat scan</h2>

      <div id="list">
        {items.length === 0 ? (
          <p className="note">
            Belum ada riwayat. Buka Scan untuk memindai kertas indikator pertama.
          </p>
        ) : (
          items.map((item) => {
            const nameText = item.color?.name ? `Kertas ${item.color.name}` : "Kertas indikator";
            const safetyText = item.safetyShort || safetyShortOf(item.skala);
            const sisaText = item.sisaWaktu || "—";
            return (
              <div key={item.id} className="item cut">
                {item.thumb ? <img className="hist-thumb" src={item.thumb} alt="" loading="lazy" /> : null}
                <b aria-hidden="true">{emojiOf(item.skala)}</b>
                <span>
                  <span className="it">{nameText}</span>
                  <small>
                    {safetyText}, sisa waktu: {sisaText}
                  </small>
                  <small>{formatTimeId(item.time)}</small>
                </span>
              </div>
            );
          })
        )}
      </div>

      <div id="hist-actions">
        <button
          type="button"
          id="clear"
          className="btn"
          onClick={handleClear}
          disabled={items.length === 0}
        >
          Hapus riwayat
        </button>
      </div>
    </section>
  );
}
