// src/components/SettingsPage.jsx
// Halaman pengaturan lengkap dengan desain kartu editorial bersih di tema terang & gelap.

import { useState } from "react";
import { checkHealth, DEFAULT_API_URL } from "../api/scanApi";
import { isVibrationSupported } from "../utils/feedback";
import GuidePage from "./GuidePage";
import Icon from "./Icon";

function Section({ icon, title, desc, children }) {
  return (
    <section className="card-editorial rounded-2xl">
      <div className="flex items-center gap-3 border-b border-[var(--border)] px-4 py-3.5 sm:px-5">
        <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[var(--accent-soft)] text-[var(--accent)]">
          <Icon name={icon} className="h-4 w-4" />
        </div>
        <div>
          <h3 className="text-sm font-extrabold text-[var(--text)]">{title}</h3>
          {desc && <p className="text-xs text-[var(--muted)]">{desc}</p>}
        </div>
      </div>
      <div className="space-y-1 p-4 sm:px-5">{children}</div>
    </section>
  );
}

function Row({ label, hint, children, noBorder }) {
  return (
    <div className={`flex flex-col gap-1.5 py-2.5 sm:flex-row sm:items-center sm:justify-between sm:gap-4 ${noBorder ? "" : "border-b border-[var(--border)] last:border-0"}`}>
      <div className="min-w-0 flex-1">
        <p className="text-sm font-semibold text-[var(--text)]">{label}</p>
        {hint && <p className="text-xs text-[var(--muted)]">{hint}</p>}
      </div>
      <div className="shrink-0">{children}</div>
    </div>
  );
}

function Toggle({ checked, onChange, label }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      onClick={() => onChange(!checked)}
      className={`relative h-7 w-12 shrink-0 rounded-full border transition-colors ${
        checked
          ? "border-[var(--accent)] bg-[var(--accent)]"
          : "border-[var(--border-strong)] bg-[var(--surface-alt)]"
      }`}
    >
      <span
        className={`absolute left-0.5 top-0.5 h-6 w-6 rounded-full bg-white shadow transition-transform ${
          checked ? "translate-x-5" : "translate-x-0"
        }`}
      />
    </button>
  );
}

function Select({ value, onChange, options, label }) {
  return (
    <select
      value={value}
      onChange={(e) => onChange(e.target.value)}
      aria-label={label}
      className="min-h-[42px] rounded-xl border border-[var(--border)] bg-[var(--card-subtle)] px-3 text-sm font-medium text-[var(--text)]"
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
    <div className="flex items-center gap-3">
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        aria-label={label}
        className="h-2 flex-1 cursor-pointer appearance-none rounded-full bg-[var(--surface-alt)] accent-[var(--accent)]"
      />
      <span className="w-12 text-right text-sm font-bold text-[var(--text)]">
        {value}{suffix}
      </span>
    </div>
  );
}

export default function SettingsPage({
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
  const [connTest, setConnTest] = useState(null); // null | "testing" | { ok, msg }
  const [urlDraft, setUrlDraft] = useState(settings.apiUrl || DEFAULT_API_URL);
  const [confirmClear, setConfirmClear] = useState(false);
  const [confirmReset, setConfirmReset] = useState(false);

  async function testConnection() {
    setConnTest("testing");
    try {
      const data = await checkHealth(urlDraft);
      setConnTest({
        ok: true,
        msg: `Terhubung! Model ${data.model_loaded ? "dimuat" : "belum dimuat"}${data.model_version ? ` (${data.model_version})` : ""}.`,
      });
    } catch {
      setConnTest({ ok: false, msg: "Gagal terhubung. Periksa URL dan pastikan server berjalan." });
    }
  }

  function applyUrl() {
    const cleaned = urlDraft.trim().replace(/\/+$/, "") || DEFAULT_API_URL;
    setUrlDraft(cleaned);
    onSettingChange("apiUrl", cleaned);
    notify("URL server diperbarui");
  }

  function handleClearHistory() {
    onClearHistory?.();
    setConfirmClear(false);
    notify("Riwayat dihapus");
  }

  function handleResetAll() {
    onResetSettings?.();
    setUrlDraft(DEFAULT_API_URL);
    setConfirmReset(false);
    notify("Semua pengaturan dikembalikan ke bawaan");
  }

  return (
    <div className="space-y-4">
      <div className="pb-1">
        <p className="eyebrow text-[var(--muted)]">Preferensi Aplikasi</p>
        <h1 className="mt-0.5 text-2xl font-extrabold tracking-tight text-[var(--text)] sm:text-3xl">
          Sesuaikan{" "}
          <span className="font-editorial text-[1.2em] text-[var(--accent-italic)]">pemindaimu.</span>
        </h1>
      </div>

      {/* Tampilan */}
      <Section icon="sun" title="Tampilan" desc="Tema warna berbasis color theory dan preferensi animasi">
        <Row label="Tema" hint="Pilih tema terang, gelap, atau ikuti sistem">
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
        <Row label="Kurangi animasi" hint="Mematikan transisi dan animasi bergerak" noBorder>
          <Toggle
            checked={settings.reduceMotion}
            onChange={(v) => onSettingChange("reduceMotion", v)}
            label="Kurangi animasi"
          />
        </Row>
      </Section>

      {/* Pemindaian */}
      <Section icon="scan" title="Pemindaian" desc="Kamera, kotak pemindai, dan mode otomatis">
        <Row label="Kamera bawaan" hint="Kamera belakang ideal untuk foto wadah makanan">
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
        <Row label="Mode pindai otomatis" hint="Otomatis pindai saat kertas stabil ~1 detik di dalam kotak">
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
              { value: "small", label: "Kecil (K)" },
              { value: "medium", label: "Sedang (S)" },
              { value: "large", label: "Besar (B)" },
            ]}
          />
        </Row>
        <Row label="Senter bawaan menyala" hint="Nyalakan senter saat kamera aktif (jika didukung)">
          <Toggle
            checked={settings.torchDefault}
            onChange={(v) => onSettingChange("torchDefault", v)}
            label="Senter bawaan"
          />
        </Row>
        <Row label="Deteksi kertas otomatis" hint="Backend mencari blob kertas indikator di dalam kotak">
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
          hint="Hasil dengan keyakinan di bawah ambang akan diberi peringatan"
          noBorder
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
      </Section>

      {/* Umpan balik */}
      <Section icon="flash" title="Umpan Balik" desc="Getaran, suara, dan efek visual saat memindai">
        <Row
          label="Mode getaran"
          hint={
            isVibrationSupported()
              ? "Perangkat mendukung getaran"
              : "Perangkat tidak mendukung getaran (akan diganti efek goyang visual)"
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
        <Row label="Kilatan visual" hint="Efek kilatan putih singkat saat memindai" noBorder>
          <Toggle
            checked={settings.visualFlash}
            onChange={(v) => onSettingChange("visualFlash", v)}
            label="Kilatan visual"
          />
        </Row>
      </Section>

      {/* Server */}
      <Section icon="settings" title="Server" desc="Koneksi backend, status model, dan URL API">
        <Row label="URL Server API" hint={`Bawaan: ${DEFAULT_API_URL}`}>
          <div className="flex w-full items-center gap-2 sm:w-auto">
            <input
              type="url"
              value={urlDraft}
              onChange={(e) => setUrlDraft(e.target.value)}
              onBlur={applyUrl}
              onKeyDown={(e) => e.key === "Enter" && applyUrl()}
              placeholder={DEFAULT_API_URL}
              aria-label="URL server API"
              className="min-h-[42px] min-w-0 flex-1 rounded-xl border border-[var(--border)] bg-[var(--card-subtle)] px-3 text-sm text-[var(--text)] placeholder:text-[var(--muted)] sm:w-64 sm:flex-none"
            />
            <button
              type="button"
              onClick={testConnection}
              disabled={connTest === "testing"}
              className="flex min-h-[42px] items-center gap-1.5 rounded-xl border border-[var(--border)] bg-[var(--card)] px-3 text-xs font-semibold text-[var(--text)] hover:bg-[var(--surface-alt)] disabled:opacity-50"
            >
              {connTest === "testing" ? (
                <>
                  <span className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-current/30 border-t-current" />
                  Menguji...
                </>
              ) : (
                <>
                  <Icon name="refresh" className="h-3.5 w-3.5" />
                  Tes
                </>
              )}
            </button>
          </div>
        </Row>
        {connTest && connTest !== "testing" && (
          <div
            className={`rounded-xl border px-3 py-2 text-xs font-medium ${
              connTest.ok
                ? "border-[#BDD1C3] bg-[#E9EFE9] text-[#1D3225] dark:border-[#345440] dark:bg-[#1E3025] dark:text-[#DCECE1]"
                : "border-[var(--danger-border)] bg-[var(--danger-soft)] text-[var(--danger)]"
            }`}
          >
            {connTest.msg}
          </div>
        )}
        <Row
          label="Status server"
          noBorder
          hint={
            serverStatus === "online"
              ? `Terhubung${modelVersion ? ` • Model: ${modelVersion}` : ""}`
              : serverStatus === "no-model"
              ? "Server aktif, tapi model belum dimuat"
              : "Tidak terhubung"
          }
        >
          <div className="flex items-center gap-2">
            <span
              className={`h-2.5 w-2.5 rounded-full ${
                serverStatus === "online"
                  ? "bg-[var(--accent)]"
                  : serverStatus === "no-model"
                  ? "bg-[var(--warm)]"
                  : "bg-[var(--danger)]"
              }`}
            />
            <button
              type="button"
              onClick={onRetryServer}
              className="text-xs font-bold text-[var(--accent)] hover:underline"
            >
              Periksa ulang
            </button>
          </div>
        </Row>
      </Section>

      {/* Data */}
      <Section icon="database" title="Data" desc="Penyimpanan riwayat, ekspor, dan pembersihan">
        <Row label="Mode penyimpanan riwayat" hint="'Thumbnail' hemat ruang, 'Penuh' simpan foto asli">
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
        <Row label={`Riwayat tersimpan: ${historyCount ?? 0} data`} noBorder>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={onExportCsv}
              disabled={!historyCount}
              className="flex min-h-[42px] items-center gap-2 rounded-xl border border-[var(--border)] bg-[var(--card)] px-3 text-xs font-semibold text-[var(--text)] hover:bg-[var(--surface-alt)] disabled:opacity-40"
            >
              <Icon name="download" className="h-4 w-4" />
              Ekspor CSV
            </button>
            {!confirmClear ? (
              <button
                type="button"
                onClick={() => setConfirmClear(true)}
                disabled={!historyCount}
                className="flex min-h-[42px] items-center gap-2 rounded-xl border border-[var(--danger-border)] bg-[var(--danger-soft)] px-3 text-xs font-semibold text-[var(--danger)] hover:opacity-85 disabled:opacity-40"
              >
                <Icon name="trash" className="h-4 w-4" />
                Hapus semua riwayat
              </button>
            ) : (
              <div className="flex items-center gap-2">
                <span className="text-xs text-[var(--danger)]">Yakin hapus?</span>
                <button
                  type="button"
                  onClick={handleClearHistory}
                  className="min-h-[42px] rounded-xl bg-[var(--danger)] px-3 text-xs font-semibold text-white"
                >
                  Ya, hapus
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmClear(false)}
                  className="min-h-[42px] rounded-xl border border-[var(--border)] px-3 text-xs font-semibold text-[var(--text)]"
                >
                  Batal
                </button>
              </div>
            )}
          </div>
        </Row>
      </Section>

      {/* Bantuan */}
      <GuidePage defaultOpen={false} />

      {/* Kontrol Mode Pengembang (hanya tampil saat Dev Mode aktif) */}
      {devMode && (
        <Section icon="database" title="Mode Pengembang Aktif" desc="Akses pengelolaan dataset & pelatihan model ML">
          <Row label="Tab Dataset & Koreksi Label" hint="Tab Dataset saat ini tampil untuk kebutuhan pengembang" noBorder>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={onOpenDataset}
                className="min-h-[42px] rounded-xl bg-[var(--accent)] px-3.5 text-xs font-semibold text-[var(--accent-fg)] hover:bg-[var(--accent-hover)]"
              >
                Buka Dataset
              </button>
              <button
                type="button"
                onClick={onDisableDevMode}
                className="min-h-[42px] rounded-xl border border-[var(--border)] bg-[var(--card)] px-3.5 text-xs font-semibold text-[var(--text)] hover:bg-[var(--surface-alt)]"
              >
                Keluar Dev Mode
              </button>
            </div>
          </Row>
        </Section>
      )}

      {/* Reset semua pengaturan */}
      <div className="flex justify-center py-2">
        {!confirmReset ? (
          <button
            type="button"
            onClick={() => setConfirmReset(true)}
            className="flex min-h-[42px] items-center gap-2 rounded-xl border border-[var(--border)] bg-[var(--card)] px-4 text-sm font-semibold text-[var(--muted)] transition-colors hover:text-[var(--text)]"
          >
            <Icon name="refresh" className="h-4 w-4" />
            Kembalikan semua pengaturan ke bawaan
          </button>
        ) : (
          <div className="flex items-center gap-2">
            <span className="text-xs text-[var(--muted)]">Reset semua pengaturan?</span>
            <button
              type="button"
              onClick={handleResetAll}
              className="min-h-[42px] rounded-xl bg-[var(--accent)] px-4 text-sm font-semibold text-[var(--accent-fg)]"
            >
              Ya, reset
            </button>
            <button
              type="button"
              onClick={() => setConfirmReset(false)}
              className="min-h-[42px] rounded-xl border border-[var(--border)] px-4 text-sm font-semibold text-[var(--text)]"
            >
              Batal
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
