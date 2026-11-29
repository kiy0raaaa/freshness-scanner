// src/App.jsx
// Root aplikasi FreshScan: navigasi tab (Dataset tersembunyi di luar Dev Mode), tema Light/Dark, & footer.

import { useCallback, useEffect, useRef, useState } from "react";
import DatasetPage from "./components/DatasetPage";
import HistoryPage from "./components/HistoryPage";
import Navbar from "./components/Navbar";
import ScannerCard from "./components/ScannerCard";
import SettingsPage from "./components/SettingsPage";
import Toast from "./components/Toast";
import { useDevMode } from "./hooks/useDevMode";
import { useHistory } from "./hooks/useHistory";
import { useServerStatus } from "./hooks/useServerStatus";
import { useSettings } from "./hooks/useSettings";
import { exportHistoryCsv } from "./utils/exportCsv";

function applyThemeToDocument(theme) {
  const prefersDark =
    typeof window !== "undefined" &&
    window.matchMedia?.("(prefers-color-scheme: dark)").matches;
  const isDark = theme === "dark" || (theme === "system" && prefersDark);
  document.documentElement.classList.toggle("dark", isDark);
  return isDark;
}

export default function App() {
  const [tab, setTab] = useState("scan");
  const { settings, updateSetting, resetSettings } = useSettings();
  const {
    items: history,
    add: addHistory,
    update: updateHistory,
    remove: removeHistory,
    clear: clearHistory,
  } = useHistory(settings.historyLimit);
  const { status: serverStatus, modelVersion, check: retryServer } = useServerStatus(settings.apiUrl);
  const [toast, setToast] = useState(null);
  const [dark, setDark] = useState(() => document.documentElement.classList.contains("dark"));
  const [datasetRefreshKey, setDatasetRefreshKey] = useState(0);
  const footerTapRef = useRef({ count: 0, lastAt: 0 });

  const notify = useCallback((message, type = "info") => {
    setToast({ message, type });
  }, []);

  const { devMode, disableDevMode, toggleDevMode } = useDevMode(
    useCallback(
      (enabled) => {
        notify(enabled ? "Mode Pengembang aktif (Dataset dibuka)" : "Mode Pengembang dimatikan");
        if (!enabled) setTab((cur) => (cur === "dataset" ? "scan" : cur));
      },
      [notify]
    )
  );

  useEffect(() => {
    if (!toast) return;
    const id = setTimeout(() => setToast(null), 2800);
    return () => clearTimeout(id);
  }, [toast]);

  // Terapkan tema saat pengaturan atau preferensi sistem berubah
  useEffect(() => {
    setDark(applyThemeToDocument(settings.theme));
    if (settings.theme !== "system" || !window.matchMedia) return;
    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    const onChange = () => setDark(applyThemeToDocument("system"));
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, [settings.theme]);

  // Terapkan preferensi pengurangan animasi ke root dokumen
  useEffect(() => {
    document.documentElement.classList.toggle("reduce-motion", !!settings.reduceMotion);
  }, [settings.reduceMotion]);

  function toggleDarkQuick() {
    updateSetting("theme", dark ? "light" : "dark");
  }

  // Ketuk 5 kali pada teks hak cipta di footer untuk membuka/menutup Mode Pengembang
  function handleSecretDevTap() {
    const now = Date.now();
    const prev = footerTapRef.current;
    const count = now - prev.lastAt < 1200 ? prev.count + 1 : 1;
    footerTapRef.current = { count, lastAt: now };
    if (count >= 5) {
      footerTapRef.current = { count: 0, lastAt: 0 };
      toggleDevMode();
    }
  }

  return (
    <div className="flex min-h-[100dvh] flex-col bg-[var(--bg)] text-[var(--text)]">
      <Navbar
        tab={tab}
        onTabChange={setTab}
        devMode={devMode}
        historyCount={history.length}
        serverStatus={serverStatus}
        modelVersion={modelVersion}
        onRetryServer={() => {
          retryServer();
          notify("Memeriksa koneksi server...");
        }}
        dark={dark}
        onToggleDark={toggleDarkQuick}
      />

      <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-4 pb-20 sm:px-6 md:py-5 md:pb-10">
        <div className={tab === "scan" ? "block" : "hidden"}>
          <ScannerCard
            active={tab === "scan"}
            devMode={devMode}
            settings={settings}
            onSettingChange={updateSetting}
            onSaveHistory={addHistory}
            onUpdateHistory={updateHistory}
            notify={notify}
            serverStatus={serverStatus}
            datasetRefreshKey={datasetRefreshKey}
          />
        </div>

        {tab === "history" && (
          <HistoryPage
            items={history}
            devMode={devMode}
            onUpdate={updateHistory}
            onRemove={removeHistory}
            onClear={clearHistory}
            onDatasetUpdated={() => setDatasetRefreshKey((k) => k + 1)}
            notify={notify}
          />
        )}

        {devMode && tab === "dataset" && (
          <DatasetPage
            notify={notify}
            serverStatus={serverStatus}
            onDatasetUpdated={() => setDatasetRefreshKey((k) => k + 1)}
            onModelActivated={() => retryServer()}
          />
        )}

        {tab === "settings" && (
          <SettingsPage
            settings={settings}
            devMode={devMode}
            onDisableDevMode={disableDevMode}
            onOpenDataset={() => setTab("dataset")}
            onSettingChange={updateSetting}
            onResetSettings={resetSettings}
            serverStatus={serverStatus}
            modelVersion={modelVersion}
            onRetryServer={() => {
              retryServer();
              notify("Memeriksa koneksi server...");
            }}
            historyCount={history.length}
            onExportCsv={() => exportHistoryCsv(history)}
            onClearHistory={clearHistory}
            notify={notify}
          />
        )}
      </main>

      {/* Footer editorial gaya referensi */}
      <footer className="mb-14 border-t border-[var(--band-border)] bg-[var(--footer-bg)] text-[var(--band-text)] md:mb-0">
        <div className="mx-auto flex max-w-6xl flex-col items-start justify-between gap-4 px-4 py-6 sm:flex-row sm:items-center sm:px-6">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-[#FDFCF9] text-xs font-extrabold text-[#253D2E]">
              fs
            </div>
            <div className="leading-none">
              <p className="text-sm font-bold tracking-tight">freshscan</p>
              <p className="mt-1 text-[9px] font-bold uppercase tracking-[0.15em] opacity-75">
                Indikator Antosianin
              </p>
            </div>
          </div>

          <p className="text-xs text-[var(--band-muted)]">
            Pindai lebih cerdas. Kurangi limbah pangan bersama spektrum warna alami.
          </p>

          <p
            onClick={handleSecretDevTap}
            className="select-none text-[11px] text-[var(--band-muted)]"
          >
            © 2026 FreshScan • Proyek FMIPA UGM
          </p>
        </div>
      </footer>

      <Toast toast={toast} />
    </div>
  );
}
