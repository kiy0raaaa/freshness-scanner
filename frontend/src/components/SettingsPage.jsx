// src/components/SettingsPage.jsx
// Halaman Settings janganBasi!: mode terang/gelap/ikut perangkat, kontrol pemindaian,
// umpan balik, server, dan penyimpanan riwayat.

import { useState } from "react";
import { checkHealth, DEFAULT_API_URL } from "../api/scanApi";
import { isVibrationSupported } from "../utils/feedback";
import Icon from "./Icon";

function Toggle({ checked, onChange, label }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      onClick={() => onChange(!checked)}
      className={`sw ${checked ? "on" : ""}`}
    >
      <i />
    </button>
  );
}

function Select({ value, onChange, options, label }) {
  return (
    <select
      value={value}
      onChange={(e) => onChange(e.target.value)}
      aria-label={label}
      className="inp"
    >
      {options.map((o) => (
        <option key={o.value} value={o.value}>
          {o.label}
        </option>
      ))}
    </select>
  );
}

function Slider({ value, onChange, min = 0, max = 100, step = 5, label, suffix = "%" }) {
  return (
    <div className="slider-row">
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        aria-label={label}
        className="inp"
      />
      <span className="slider-val">
        {value}
        {suffix}
      </span>
    </div>
  );
}

function Row({ label, hint, children }) {
  return (
    <div className="rowline">
      <div className="min-w-0">
        <p className="lbl">{label}</p>
        {hint && <p className="hint">{hint}</p>}
      </div>
      <div>{children}</div>
    </div>
  );
}

export default function SettingsPage({
  hidden = false,
  settings,
  devMode = false,
  onDisableDevMode,
  onOpenDataset,
  onSettingChange,
  onResetSettings,
  serverStatus,
  modelVersion,
  onRetryServer,
  historyCount,
  onExportCsv,
  onClearHistory,
  notify,
}) {
  const [connTest, setConnTest] = useState(null);
  const [urlDraft, setUrlDraft] = useState(settings.apiUrl || DEFAULT_API_URL);
  const [confirmClear, setConfirmClear] = useState(false);
  const [confirmReset, setConfirmReset] = useState(false);
  const [note, setNote] = useState("");

  async function testConnection() {
    setConnTest("testing");
    try {
      const data = await checkHealth(urlDraft);
      setConnTest({
        ok: true,
        msg: `Terhubung! Model ${data.model_loaded ? "dimuat" : "belum dimuat"}${
          data.model_version ? ` (${data.model_version})` : ""
        }.`,
      });
    } catch {
      setConnTest({ ok: false, msg: "Gagal terhubung. Periksa URL dan pastikan server berjalan." });
    }
  }

  function applyUrl() {
    const cleaned = urlDraft.trim().replace(/\/+$/, "") || DEFAULT_API_URL;
    setUrlDraft(cleaned);
    onSettingChange("apiUrl", cleaned);
    notify?.("URL server diperbarui");
  }

  function handleClearHistory() {
    onClearHistory?.();
    setConfirmClear(false);
    setNote("Riwayat sudah dihapus.");
    notify?.("Riwayat dihapus");
  }

  function handleResetAll() {
    onResetSettings?.();
    setUrlDraft(DEFAULT_API_URL);
    setConfirmReset(false);
    setNote("Semua pengaturan dikembalikan ke bawaan.");
    notify?.("Semua pengaturan dikembalikan ke bawaan");
  }

  const serverLabel =
    serverStatus === "online"
      ? `Terhubung${modelVersion ? ` • Model: ${modelVersion}` : ""}`
      : serverStatus === "no-model"
        ? "Server aktif, model belum dimuat"
        : "Tidak terhubung";

  return (
    <section id="settings" hidden={hidden}>
      <h2>Settings</h2>
      <p className="eyebrow muted">Preferensi aplikasi</p>

      <div className="set">
        <button
          type="button"
          data-t="light"
          className={settings.theme === "light" ? "on" : ""}
          onClick={() => onSettingChange("theme", "light")}
        >
          Mode terang
        </button>
        <button
          type="button"
          data-t="dark"
          className={settings.theme === "dark" ? "on" : ""}
          onClick={() => onSettingChange("theme", "dark")}
        >
          Mode gelap
        </button>
        <button
          type="button"
          data-t="system"
          className={settings.theme === "system" ? "on" : ""}
          onClick={() => onSettingChange("theme", "system")}
        >
          Ikuti perangkat
        </button>
        <button type="button" id="wipe" onClick={() => setConfirmClear(true)}>
          Hapus riwayat
        </button>
      </div>

      <p id="note" role="status">
        {note}
      </p>

      {/* Aksesibilitas */}
      <div className="box">
        <h3>Tampilan</h3>
        <Row label="Tema" hint="Terang, gelap, atau mengikuti perangkat">
          <Select
            value={settings.theme}
            onChange={(v) => onSettingChange("theme", v)}
            label="Tema"
            options={[
              { value: "system", label: "Ikuti sistem" },
              { value: "light", label: "Terang" },
              { value: "dark", label: "Gelap" },
            ]}
          />
        </Row>
        <Row label="Kurangi animasi" hint="Mematikan transisi dan animasi bergerak">
          <Toggle
            checked={settings.reduceMotion}
            onChange={(v) => onSettingChange("reduceMotion", v)}
            label="Kurangi animasi"
          />
        </Row>
      </div>

      {/* Pemindaian */}
      <div className="box">
        <h3>Pemindaian</h3>
        <Row label="Kamera" hint="Kamera belakang ideal untuk memotret kertas indikator">
          <Select
            value={settings.cameraFacing}
            onChange={(v) => onSettingChange("cameraFacing", v)}
            label="Arah kamera"
            options={[
              { value: "environment", label: "Belakang" },
              { value: "user", label: "Depan" },
            ]}
          />
        </Row>
        <Row label="Mode pindai otomatis" hint="Pindai saat kertas stabil ~1 detik di dalam kotak">
          <Toggle
            checked={settings.autoScan}
            onChange={(v) => onSettingChange("autoScan", v)}
            label="Pindai otomatis"
          />
        </Row>
        <Row label="Ukuran kotak pemindai">
          <Select
            value={settings.viewfinderSize}
            onChange={(v) => onSettingChange("viewfinderSize", v)}
            label="Ukuran kotak"
            options={[
              { value: "small", label: "Kecil" },
              { value: "medium", label: "Sedang" },
              { value: "large", label: "Besar" },
            ]}
          />
        </Row>
        <Row label="Senter bawaan menyala" hint="Nyalakan senter saat kamera aktif bila didukung">
          <Toggle
            checked={settings.torchDefault}
            onChange={(v) => onSettingChange("torchDefault", v)}
            label="Senter bawaan"
          />
        </Row>
        <Row label="Deteksi kertas otomatis" hint="Backend mencari area kertas indikator di dalam kotak">
          <Toggle
            checked={settings.autoDetectPaper}
            onChange={(v) => onSettingChange("autoDetectPaper", v)}
            label="Deteksi kertas otomatis"
          />
        </Row>
        <Row label="Tandai manual saat unggah" hint="Tampilkan penanda kotak untuk foto dari galeri">
          <Toggle
            checked={settings.manualCropOnUpload}
            onChange={(v) => onSettingChange("manualCropOnUpload", v)}
            label="Tandai manual"
          />
        </Row>
        <Row
          label={`Ambang keyakinan: ${settings.confidenceThreshold}%`}
          hint="Hasil di bawah ambang akan diberi peringatan"
        >
          <Slider
            value={settings.confidenceThreshold}
            onChange={(v) => onSettingChange("confidenceThreshold", v)}
            min={20}
            max={95}
            step={5}
            label="Ambang keyakinan"
          />
        </Row>
      </div>

      {/* Umpan balik */}
      <div className="box">
        <h3>Umpan balik</h3>
        <Row
          label="Mode getaran"
          hint={
            isVibrationSupported()
              ? "Perangkat mendukung getaran"
              : "Tanpa getaran: diganti efek goyang visual"
          }
        >
          <Select
            value={settings.vibrateMode}
            onChange={(v) => onSettingChange("vibrateMode", v)}
            label="Mode getaran"
            options={[
              { value: "off", label: "Mati" },
              { value: "stale", label: "Saat skala ≤ 2" },
              { value: "all", label: "Setiap scan" },
            ]}
          />
        </Row>
        <Row label="Bunyi bip saat scan" hint="Nada singkat saat hasil muncul">
          <Toggle
            checked={settings.soundBeep}
            onChange={(v) => onSettingChange("soundBeep", v)}
            label="Bunyi bip"
          />
        </Row>
        <Row label="Kilatan visual" hint="Efek kilatan putih singkat saat memindai">
          <Toggle
            checked={settings.visualFlash}
            onChange={(v) => onSettingChange("visualFlash", v)}
            label="Kilatan visual"
          />
        </Row>
      </div>

      {/* Server */}
      <div className="box">
        <h3>Server</h3>
        <Row label="URL Server API" hint={`Bawaan: ${DEFAULT_API_URL}`}>
          <div id="hist-actions" style={{ marginTop: 0 }}>
            <input
              type="url"
              value={urlDraft}
              onChange={(e) => setUrlDraft(e.target.value)}
              onBlur={applyUrl}
              onKeyDown={(e) => e.key === "Enter" && applyUrl()}
              placeholder={DEFAULT_API_URL}
              aria-label="URL server API"
              className="inp"
            />
            <button type="button" className="btn" onClick={testConnection} disabled={connTest === "testing"}>
              {connTest === "testing" ? "Menguji..." : "Tes"}
            </button>
          </div>
        </Row>
        {connTest && connTest !== "testing" && (
          <p className={connTest.ok ? "conn-ok" : "conn-bad"}>{connTest.msg}</p>
        )}
        <Row label="Status server" hint={serverLabel}>
          <button type="button" className="btn" onClick={onRetryServer}>
            <Icon name="refresh" className="h-4 w-4" />
            Periksa ulang
          </button>
        </Row>
      </div>

      {/* Data */}
      <div className="box">
        <h3>Data</h3>
        <Row label="Mode penyimpanan riwayat" hint="Thumbnail hemat ruang, penuh menyimpan foto asli">
          <Select
            value={settings.historyStorage}
            onChange={(v) => onSettingChange("historyStorage", v)}
            label="Mode penyimpanan"
            options={[
              { value: "thumb", label: "Thumbnail" },
              { value: "full", label: "Penuh" },
            ]}
          />
        </Row>
        <Row label={`Batas riwayat: ${settings.historyLimit} data`}>
          <Slider
            value={settings.historyLimit}
            onChange={(v) => onSettingChange("historyLimit", v)}
            min={10}
            max={200}
            step={10}
            label="Batas riwayat"
            suffix=""
          />
        </Row>
        <Row label={`Riwayat tersimpan: ${historyCount ?? 0} data`}>
          <div id="hist-actions" style={{ marginTop: 0 }}>
            <button type="button" className="btn" onClick={onExportCsv} disabled={!historyCount}>
              <Icon name="download" className="h-4 w-4" />
              Ekspor CSV
            </button>
            {!confirmClear ? (
              <button
                type="button"
                className="btn"
                onClick={() => setConfirmClear(true)}
                disabled={!historyCount}
              >
                <Icon name="trash" className="h-4 w-4" />
                Hapus semua riwayat
              </button>
            ) : (
              <>
                <button type="button" className="btn primary" onClick={handleClearHistory}>
                  Ya, hapus
                </button>
                <button type="button" className="btn" onClick={() => setConfirmClear(false)}>
                  Batal
                </button>
              </>
            )}
          </div>
        </Row>
      </div>

      {devMode && (
        <div className="box">
          <h3>Mode Pengembang aktif</h3>
          <p className="hint">
            Tab Dataset &amp; koreksi label tersembunyi dari pengguna biasa.
          </p>
          <div id="hist-actions">
            <button type="button" className="btn primary" onClick={onOpenDataset}>
              Buka Dataset
            </button>
            <button type="button" className="btn" onClick={onDisableDevMode}>
              Keluar Dev Mode
            </button>
          </div>
        </div>
      )}

      <div id="hist-actions" style={{ justifyContent: "center", marginTop: 20 }}>
        {!confirmReset ? (
          <button type="button" className="btn" onClick={() => setConfirmReset(true)}>
            <Icon name="refresh" className="h-4 w-4" />
            Kembalikan pengaturan bawaan
          </button>
        ) : (
          <>
            <button type="button" className="btn primary" onClick={handleResetAll}>
              Ya, reset
            </button>
            <button type="button" className="btn" onClick={() => setConfirmReset(false)}>
              Batal
            </button>
          </>
        )}
      </div>
    </section>
  );
}
