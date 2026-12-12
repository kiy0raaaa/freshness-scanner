// src/components/HistPage.jsx
// Halaman Riwayat: daftar pindai kertas indikator, filter skala, ekspor CSV,
// koreksi nama/jenis, dan (Dev Mode) kirim ulang foto ke dataset.

import { useState } from "react";
import { getErrorMessage, uploadDatasetFiles } from "../api/scanApi";
import { SCALE_GUIDE, scaleGuideOf } from "../constants/scale";
import { exportHistoryCsv, formatTimeId } from "../utils/exportCsv";
import Icon from "./Icon";
import Modal from "./Modal";

async function dataUrlToFile(dataUrl, filename) {
  const res = await fetch(dataUrl);
  const blob = await res.blob();
  const type = blob.type || "image/jpeg";
  return new File([blob], filename, { type });
}

export default function HistPage({
  hidden = false,
  items,
  devMode = false,
  onUpdate,
  onRemove,
  onClear,
  onDatasetUpdated,
  notify,
}) {
  const [filter, setFilter] = useState("all");
  const [selectedId, setSelectedId] = useState(null);
  const [sendingScale, setSendingScale] = useState(null);
  const [sending, setSending] = useState(false);

  const shown = filter === "all" ? items : items.filter((i) => String(i.skala) === filter);
  const selected = items.find((i) => i.id === selectedId) || null;

  function openDetail(item) {
    setSelectedId(item.id);
    setSendingScale(item.skala);
  }

  function handleClear() {
    if (window.confirm("Hapus semua riwayat pemindaian?")) {
      onClear();
      notify?.("Riwayat dihapus");
    }
  }

  function handleRemove(item) {
    if (window.confirm("Hapus pindai ini dari riwayat?")) {
      onRemove(item.id);
      setSelectedId(null);
      notify?.("Pindai dihapus");
    }
  }

  async function handleSendToDataset() {
    if (!selected) return;
    const src = selected.fullImage || selected.thumb;
    if (!src) {
      notify?.("Foto item ini tidak tersedia untuk diunggah.", "error");
      return;
    }
    setSending(true);
    try {
      const file = await dataUrlToFile(src, `riwayat-${selected.id}.jpg`);
      const crop = selected.fullImage ? selected.crop : null;
      await uploadDatasetFiles(sendingScale, [file], crop);
      onUpdate?.(selected.id, { correctedToDataset: sendingScale });
      onDatasetUpdated?.();
      notify?.(`Foto ditambahkan ke Dataset Skala ${sendingScale}`);
    } catch (err) {
      notify?.(getErrorMessage(err), "error");
    } finally {
      setSending(false);
    }
  }

  return (
    <section id="hist" hidden={hidden}>
      <h2>Riwayat scan</h2>

      {items.length > 1 && (
        <div id="hist-actions">
          <button
            type="button"
            className={`btn ${filter === "all" ? "primary" : ""}`}
            onClick={() => setFilter("all")}
          >
            Semua ({items.length})
          </button>
          {SCALE_GUIDE.map((s) => {
            const count = items.filter((i) => Number(i.skala) === s.skala).length;
            if (!count) return null;
            return (
              <button
                key={s.skala}
                type="button"
                className={`btn ${filter === String(s.skala) ? "primary" : ""}`}
                onClick={() => setFilter(String(s.skala))}
              >
                S{s.skala} ({count})
              </button>
            );
          })}
        </div>
      )}

      <div id="list">
        {shown.length === 0 ? (
          <p className="note">
            Belum ada riwayat. Buka Scan untuk memindai kertas indikator pertama.
          </p>
        ) : (
          shown.map((item) => {
            const guide = scaleGuideOf(item.skala);
            return (
              <button
                key={item.id}
                type="button"
                className="item cut"
                onClick={() => openDetail(item)}
              >
                <b>
                  {item.thumb ? (
                    <img className="hist-thumb" src={item.thumb} alt="" />
                  ) : (
                    guide.emoji
                  )}
                </b>
                <span>
                  <span className="it">
                    {item.name || "Tanpa nama"}
                    {item.food ? ` · ${item.food}` : ""}
                  </span>
                  <small>
                    Skala {item.skala} · {item.label}
                  </small>
                  <small>{formatTimeId(item.time)}</small>
                </span>
              </button>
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
          <Icon name="trash" className="h-4 w-4" />
          Hapus riwayat
        </button>
        <button
          type="button"
          className="btn"
          onClick={() => exportHistoryCsv(shown)}
          disabled={shown.length === 0}
        >
          <Icon name="download" className="h-4 w-4" />
          Ekspor CSV
        </button>
      </div>

      {selected && (
        <Modal title="Detail pindai" onClose={() => setSelectedId(null)}>
          <div className="hist-detail">
            <div className="hist-detail-photo">
              {selected.fullImage || selected.thumb ? (
                <img src={selected.fullImage || selected.thumb} alt="Foto pindai" />
              ) : (
                <span aria-hidden="true">{scaleGuideOf(selected.skala).emoji}</span>
              )}
            </div>
            <dl>
              <dt>Skala</dt>
              <dd>
                {selected.skala} / 5 · {selected.label}
              </dd>
              <dt>Hue</dt>
              <dd>
                {selected.hue_val}
                {selected.detected_color ? ` · ${selected.detected_color.hex}` : ""}
              </dd>
              <dt>Waktu</dt>
              <dd>{formatTimeId(selected.time)}</dd>
              <dt>Nama</dt>
              <dd>
                <input
                  type="text"
                  value={selected.name || ""}
                  aria-label="Nama sampel riwayat"
                  onChange={(e) => onUpdate?.(selected.id, { name: e.target.value })}
                />
              </dd>
              <dt>Jenis</dt>
              <dd>
                <input
                  type="text"
                  value={selected.food || ""}
                  aria-label="Jenis sampel riwayat"
                  onChange={(e) => onUpdate?.(selected.id, { food: e.target.value })}
                />
              </dd>
              {devMode && (
                <>
                  <dt>Koreksi ke dataset</dt>
                  <dd>
                    <select
                      aria-label="Skala dataset"
                      value={sendingScale ?? selected.skala}
                      onChange={(e) => setSendingScale(Number(e.target.value))}
                    >
                      {[5, 4, 3, 2, 1].map((s) => (
                        <option key={s} value={s}>
                          Skala {s}
                        </option>
                      ))}
                    </select>
                  </dd>
                </>
              )}
            </dl>
          </div>

          <div id="hist-actions" style={{ justifyContent: "flex-end" }}>
            {devMode && (
              <button type="button" className="btn" onClick={handleSendToDataset} disabled={sending}>
                <Icon name="database" className="h-4 w-4" />
                {sending ? "Mengunggah..." : "Kirim ke Dataset"}
              </button>
            )}
            <button type="button" className="btn" onClick={() => handleRemove(selected)}>
              <Icon name="trash" className="h-4 w-4" />
              Hapus
            </button>
            <button type="button" className="btn primary" onClick={() => setSelectedId(null)}>
              Tutup
            </button>
          </div>
        </Modal>
      )}
    </section>
  );
}
