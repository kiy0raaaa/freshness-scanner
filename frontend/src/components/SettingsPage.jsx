// src/components/SettingsPage.jsx
// Halaman Pengaturan (§8): tampilan, pemindaian, umpan balik, server, data, bantuan.
// Semua nilai disimpan di localStorage lewat useSettings dan langsung berlaku.
// Desain mengikuti token §9: hampir monokrom, tanpa aksen berwarna.

import { useState } from "react";
import { checkHealth, DEFAULT_API_URL, getErrorMessage, getMeta, setApiBaseUrl } from "../api/scanApi";
import { BOX_LABELS, useSettings } from "../hooks/useSettings";
import { exportHistoryCsv } from "../utils/historyCsv";
import GuidePage from "./GuidePage";
import Icon from "./Icon";

function Section({ icon, title, children }) {
  return (
    <section className="rounded-[10px] border border-border bg-surface p-5">
      <h2 className="mb-1 flex items-center gap-2 text-base font-bold text-fg">
        <Icon name={icon} className="h-5 w-5 text-muted" />
        {title}
      </h2>
      <div className="divide-y divide-border">{children}</div>
    </section>
  );
}

function ToggleRow({ label, hint, checked, onChange, disabled = false }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className="flex w-full items-center justify-between gap-3 py-3 text-left disabled:opacity-50"
    >
      <span className="min-w-0">
        <span className="block text-sm font-medium text-fg">{label}</span>
        {hint && <span className="mt-0.5 block text-xs text-muted">{hint}</span>}
      </span>
      <span className={`relative h-6 w-11 shrink-0 rounded-full border transition-colors ${checked ? "border-fg bg-fg" : "border-border bg-surface-2"}`}>
        <span className={`absolute left-0.5 top-0.5 h-4.5 w-4.5 rounded-full transition-transform ${checked ? "translate-x-5 bg-bg" : "bg-muted"}`} style={{ height: "1.125rem", width: "1.125rem" }} />
      </span>
    </button>
  );
}

function SelectRow({ label, hint, value, onChange, options }) {
  return (
    <div className="flex items-center justify-between gap-3 py-3">
      <span className="min-w-0">
        <span className="block text-sm font-medium text-fg">{label}</span>
        {hint && <span className="mt-0.5 block text-xs text-muted">{hint}</span>}
      </span>
      <select
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="shrink-0 rounded-md border border-border bg-surface px-3 py-2 text-sm text-fg"
      >
        {options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
      </select>
    </div>
  );
}

function Segmented({ label, value, options, onChange }) {
  return (
    <div className="py-3">
      <span className="mb-2 block text-sm font-medium text-fg">{label}</span>
      <div role="radiogroup" aria-label={label} className="flex rounded-md border border-border p-1">
        {options.map((o) => (
          <button
            key={o.value}
            type="button"
            role="radio"
            aria-checked={value === o.value}
            onClick={() => onChange(o.value)}
            className={`flex-1 rounded-sm px-3 py-2 text-sm font-medium transition-colors ${
              value === o.value ? "bg-fg text-bg" : "text-muted hover:bg-surface-2 hover:text-fg"
            }`}
          >
            {o.label}
          </button>
        ))}
      </div>
    </div>
  );
}

export default function SettingsPage({ items, onClearHistory, notify, serverStatus, modelVersion, onRefreshServer }) {
  const { settings, update, reset } = useSettings();
  const [urlDraft, setUrlDraft] = useState(settings.apiUrl);
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState("");
  const [helpOpen, setHelpOpen] = useState(false);
  const [meta, setMeta] = useState(null);

  const vibrateSupported = typeof navigator !== "undefined" && "vibrate" in navigator;

  /** Simpan URL API lalu uji koneksi ke /health dan ambil info model dari /api/meta. */
  async function testConnection() {
    const url = urlDraft.trim();
    update({ apiUrl: url });
    setApiBaseUrl(url);
    setTesting(true);
    setTestResult("");
    try {
      const health = await checkHealth();
      setTestResult(
        health.model_loaded
          ? `Terhubung. Model ${health.model_version || "tanpa versi"} siap.`
          : "Server terhubung, tetapi model belum dimuat."
      );
      try {
        const info = await getMeta();
        setMeta(info?.model || null);
      } catch {
        /* info model opsional */
      }
      notify("Koneksi server berhasil");
    } catch (err) {
      setTestResult(getErrorMessage(err));
    } finally {
      setTesting(false);
      onRefreshServer?.();
    }
  }

  /** Uji getar: pola getar data (bukan pengukuran). */
  function testVibrate() {
    if (vibrateSupported) navigator.vibrate([200, 100, 200]);
  }

  function handleReset() {
    if (!window.confirm("Kembalikan semua pengaturan ke nilai bawaan?")) return;
    reset();
    setUrlDraft("");
    notify("Pengaturan direset");
  }

  const accuracy = meta?.metrics?.group_aware?.accuracy;
  const macroF1 = meta?.metrics?.group_aware?.macro_f1;

  return (
    <div className="space-y-6">
      {/* Tampilan */}
      <Section icon="sun" title="Tampilan">
        <Segmented
          label="Tema"
          value={settings.theme}
          onChange={(v) => update({ theme: v })}
          options={[
            { value: "light", label: "Terang" },
            { value: "dark", label: "Gelap" },
            { value: "system", label: "Ikuti sistem" },
          ]}
        />
        <ToggleRow
          label="Kurangi animasi"
          hint="Matikan transisi dan animasi agar tampilan lebih tenang."
          checked={settings.reduceMotion}
          onChange={(v) => update({ reduceMotion: v })}
        />
        <ToggleRow
          label="Tampilkan carousel contoh"
          hint="Carousel warna indikator per skala di halaman Pindai."
          checked={settings.showCarousel}
          onChange={(v) => update({ showCarousel: v })}
        />
      </Section>

      {/* Pemindaian */}
      <Section icon="scan" title="Pemindaian">
        <SelectRow
          label="Kamera"
          hint="Kamera belakang disarankan untuk memindai kertas indikator."
          value={settings.camera}
          onChange={(v) => update({ camera: v })}
          options={[
            { value: "environment", label: "Belakang" },
            { value: "user", label: "Depan" },
          ]}
        />
        <ToggleRow
          label="Mode pindai otomatis"
          hint="Ambil foto sendiri saat kertas stabil di dalam kotak (±1 detik)."
          checked={settings.autoScan}
          onChange={(v) => update({ autoScan: v })}
        />
        <Segmented
          label="Ukuran kotak pemindai"
          value={settings.boxSize}
          onChange={(v) => update({ boxSize: v })}
          options={[
            { value: "small", label: BOX_LABELS.small },
            { value: "medium", label: BOX_LABELS.medium },
            { value: "large", label: BOX_LABELS.large },
          ]}
        />
        <ToggleRow
          label="Nyalakan senter otomatis"
          hint="Jika perangkat mendukung lampu kilat kamera."
          checked={settings.autoTorch}
          onChange={(v) => update({ autoTorch: v })}
        />
        <ToggleRow
          label="Deteksi otomatis posisi kertas"
          hint="Cari kertas indikator di dalam kotak. Matikan bila kertas sulit terdeteksi."
          checked={settings.detectPaper}
          onChange={(v) => update({ detectPaper: v })}
        />
        <div className="py-3">
          <div className="flex items-center justify-between">
            <span className="text-sm font-medium text-fg">Ambang keyakinan</span>
            <span className="font-mono text-sm font-semibold tabular-nums text-fg">{settings.confidenceThreshold}%</span>
          </div>
          <input
            type="range"
            min="40"
            max="95"
            step="5"
            value={settings.confidenceThreshold}
            onChange={(e) => update({ confidenceThreshold: Number(e.target.value) })}
            aria-label="Ambang keyakinan"
            className="mt-3 w-full"
            style={{ accentColor: "var(--fg)" }}
          />
          <p className="mt-1 text-xs text-muted">Muncul peringatan bila keyakinan model di bawah nilai ini.</p>
        </div>
      </Section>

      {/* Umpan balik */}
      <Section icon="heart" title="Umpan balik">
        <SelectRow
          label="Getar"
          hint={vibrateSupported ? "Bergetar sesuai kondisi hasil." : "Perangkat ini tidak mendukung getar (mis. iOS Safari)."}
          value={settings.vibrate}
          onChange={(v) => update({ vibrate: v })}
          options={[
            { value: "off", label: "Mati" },
            { value: "stale", label: "Saat basi" },
            { value: "always", label: "Setiap scan" },
          ]}
        />
        <div className="flex items-center justify-between gap-3 py-3">
          <span className="text-xs text-muted">
            Uji getar memakai pola [200, 100, 200] ms.
          </span>
          <button
            type="button"
            onClick={testVibrate}
            disabled={!vibrateSupported}
            className="shrink-0 rounded-md border border-border px-3 py-1.5 text-sm font-semibold text-fg hover:bg-surface-2 disabled:opacity-50"
          >
            Uji getar
          </button>
        </div>
        <ToggleRow
          label="Suara bip"
          hint="Bip pendek saat berhasil, nada berbeda saat basi."
          checked={settings.sound}
          onChange={(v) => update({ sound: v })}
        />
        <ToggleRow
          label="Kilatan visual"
          hint="Kedipan singkat sebagai umpan balik (juga pengganti getar)."
          checked={settings.flash}
          onChange={(v) => update({ flash: v })}
        />
        {!vibrateSupported && (
          <p className="py-3 text-xs text-muted">
            Catatan: getar tidak didukung di sebagian perangkat (mis. iOS Safari). Gunakan kilatan visual sebagai gantinya.
          </p>
        )}
      </Section>

      {/* Server */}
      <Section icon="server" title="Server">
        <div className="py-3">
          <label className="block text-sm font-medium text-fg" htmlFor="api-url">URL API</label>
          <input
            id="api-url"
            type="url"
            inputMode="url"
            value={urlDraft}
            onChange={(e) => setUrlDraft(e.target.value)}
            placeholder={DEFAULT_API_URL}
            className="mt-2 w-full rounded-md border border-border bg-surface px-3 py-2 text-sm text-fg placeholder:text-muted"
          />
          <p className="mt-1 text-xs text-muted">
            Kosongkan untuk memakai bawaan. Isi alamat IP laptop (mis. http://192.168.1.10:8000) saat dibuka dari HP.
          </p>
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={testConnection}
              disabled={testing}
              className="rounded-md bg-fg px-4 py-2 text-sm font-semibold text-bg disabled:opacity-50"
            >
              {testing ? "Menguji..." : "Tes koneksi"}
            </button>
            <span className="flex items-center gap-2 text-xs text-muted" role="status">
              <span className={`h-2 w-2 rounded-full ${serverStatus === "online" ? "bg-scale-5" : serverStatus === "offline" ? "bg-scale-1" : serverStatus === "no-model" ? "bg-scale-3" : "bg-muted animate-pulse"}`} />
              {serverStatus === "online" ? "terhubung" : serverStatus === "no-model" ? "model belum dimuat" : serverStatus === "offline" ? "terputus" : "memeriksa..."}
              {modelVersion ? ` • model ${modelVersion}` : ""}
            </span>
          </div>
          {testResult && <p className="mt-2 text-xs text-fg">{testResult}</p>}
          {accuracy != null && (
            <p className="mt-1 font-mono text-xs tabular-nums text-muted">
              Akurasi group-aware {Math.round(accuracy * 100)}%
              {macroF1 != null ? ` • macro-F1 ${macroF1.toFixed(3)}` : ""}
              {meta?.n_samples ? ` • ${meta.n_samples} sampel` : ""}
            </p>
          )}
        </div>
      </Section>

      {/* Data */}
      <Section icon="database" title="Data">
        <ToggleRow
          label="Simpan otomatis ke riwayat"
          hint="Matikan bila tidak ingin hasil pemindaian tersimpan."
          checked={settings.autoSaveHistory}
          onChange={(v) => update({ autoSaveHistory: v })}
        />
        <SelectRow
          label="Simpanan riwayat"
          hint="Foto penuh memakai ruang penyimpanan lebih besar."
          value={settings.historyStorage}
          onChange={(v) => update({ historyStorage: v })}
          options={[
            { value: "thumb", label: "Thumbnail" },
            { value: "full", label: "Foto penuh" },
          ]}
        />
        <SelectRow
          label="Batas jumlah riwayat"
          value={String(settings.historyLimit)}
          onChange={(v) => update({ historyLimit: Number(v) })}
          options={[20, 50, 100, 200].map((n) => ({ value: String(n), label: `${n} data` }))}
        />
        <div className="flex flex-wrap gap-2 py-3">
          <button
            type="button"
            onClick={() => exportHistoryCsv(items)}
            disabled={items.length === 0}
            className="flex items-center gap-2 rounded-md border border-border px-3 py-2 text-sm font-semibold text-fg hover:bg-surface-2 disabled:opacity-50"
          >
            <Icon name="download" className="h-4 w-4" />
            Ekspor CSV
          </button>
          <button
            type="button"
            onClick={() => {
              if (window.confirm("Hapus semua riwayat pemindaian?")) {
                onClearHistory();
                notify("Riwayat dihapus");
              }
            }}
            disabled={items.length === 0}
            className="flex items-center gap-2 rounded-md border border-border px-3 py-2 text-sm font-semibold text-scale-1 hover:bg-surface-2 disabled:opacity-50"
          >
            <Icon name="trash" className="h-4 w-4" />
            Hapus riwayat
          </button>
          <button
            type="button"
            onClick={handleReset}
            className="flex items-center gap-2 rounded-md border border-border px-3 py-2 text-sm font-semibold text-fg hover:bg-surface-2"
          >
            <Icon name="refresh" className="h-4 w-4" />
            Reset pengaturan
          </button>
        </div>
      </Section>

      {/* Bantuan */}
      <section className="rounded-[10px] border border-border bg-surface p-5">
        <button
          type="button"
          onClick={() => setHelpOpen((o) => !o)}
          aria-expanded={helpOpen}
          className="flex w-full items-center justify-between gap-3 text-left"
        >
          <span className="flex items-center gap-2 text-base font-bold text-fg">
            <Icon name="help" className="h-5 w-5 text-muted" />
            Bantuan
          </span>
          <Icon name="chevronDown" className={`h-5 w-5 text-muted transition-transform ${helpOpen ? "rotate-180" : ""}`} />
        </button>
        {helpOpen && <div className="mt-4"><GuidePage /></div>}
      </section>
    </div>
  );
}
