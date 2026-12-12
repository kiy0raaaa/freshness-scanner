// src/App.jsx
// Root aplikasi janganBasi!: 5 tab (Beranda/Scan/Riwayat/Tutorial/Settings),
// tema terang-gelap via data-theme, dan tab Dataset tersembunyi di balik Dev Mode.

import { useCallback, useEffect, useRef, useState } from "react";
import Bar from "./components/Bar";
import DatasetPage from "./components/DatasetPage";
import HistPage from "./components/HistPage";
import HomePage from "./components/HomePage";
import ScanPage from "./components/ScanPage";
import SettingsPage from "./components/SettingsPage";
import Toast from "./components/Toast";
import TutorialPage from "./components/TutorialPage";
import { useDevMode } from "./hooks/useDevMode";
import { useHistory } from "./hooks/useHistory";
import { useServerStatus } from "./hooks/useServerStatus";
import { useSettings } from "./hooks/useSettings";
import { exportHistoryCsv } from "./utils/exportCsv";

function resolveDark(theme) {
  const prefersDark =
    typeof window !== "undefined" &&
    window.matchMedia?.("(prefers-color-scheme: dark)").matches;
  return theme === "dark" || (theme === "system" && !!prefersDark);
}

function applyTheme(theme) {
  const isDark = resolveDark(theme);
  document.documentElement.dataset.theme = isDark ? "dark" : "light";
  return isDark;
}

export default function App() {
  const [tab, setTab] = useState("home");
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
  const [dark, setDark] = useState(() => resolveDark(settings.theme));
  const [datasetRefreshKey, setDatasetRefreshKey] = useState(0);
  const footerTapRef = useRef({ count: 0, lastAt: 0 });

  const notify = useCallback((message, type = "info") => {
    setToast({ message, type });
  }, []);

  const { devMode, disableDevMode, toggleDevMode } = useDevMode(
    useCallback(
      (enabled) => {
        notify(enabled ? "Mode Pengembang aktif (Dataset dibuka)" : "Mode Pengembang dimatikan");
        if (!enabled) setTab((cur) => (cur === "dataset" ? "settings" : cur));
      },
      [notify]
    )
  );

  useEffect(() => {
    if (!toast) return;
    const id = setTimeout(() => setToast(null), 2800);
    return () => clearTimeout(id);
  }, [toast]);

  // Terapkan tema sebagai atribut data-theme pada <html>
  useEffect(() => {
    setDark(applyTheme(settings.theme));
    if (settings.theme !== "system" || !window.matchMedia) return;
    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    const onChange = () => setDark(applyTheme("system"));
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, [settings.theme]);

  // Kelas pada <body> mengikuti tab aktif (home/scanning) seperti prototipe
  useEffect(() => {
    document.body.classList.toggle("home", tab === "home");
    document.body.classList.toggle("scanning", tab === "scan");
    window.scrollTo(0, 0);
  }, [tab]);

  // Tandai body sebagai "scrolled" untuk efek bilah atas
  useEffect(() => {
    const onScroll = () => document.body.classList.toggle("scrolled", window.scrollY > 200);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  function toggleDarkQuick() {
    const next = applyTheme(settings.theme) ? "light" : "dark";
    updateSetting("theme", next);
  }

  // Ketuk 5 kali pada teks footer untuk membuka/menutup Mode Pengembang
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
    <div className="root">
      <Bar
        tab={tab}
        onTabChange={setTab}
        devMode={devMode}
        dark={dark}
        onToggleTheme={toggleDarkQuick}
      />

      <main>
        <HomePage hidden={tab !== "home"} onSecretTap={handleSecretDevTap} />

        <ScanPage
          hidden={tab !== "scan"}
          active={tab === "scan"}
          devMode={devMode}
          settings={settings}
          onSettingChange={updateSetting}
          onSaveHistory={addHistory}
          onUpdateHistory={updateHistory}
          notify={notify}
          serverStatus={serverStatus}
        />

        <HistPage
          hidden={tab !== "hist"}
          items={history}
          devMode={devMode}
          onUpdate={updateHistory}
          onRemove={removeHistory}
          onClear={clearHistory}
          onDatasetUpdated={() => setDatasetRefreshKey((k) => k + 1)}
          notify={notify}
        />

        <TutorialPage hidden={tab !== "tutorial"} />

        <SettingsPage
          hidden={tab !== "settings"}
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

        {devMode && (
          <section id="dataset" hidden={tab !== "dataset"}>
            <DatasetPage
              notify={notify}
              serverStatus={serverStatus}
              refreshKey={datasetRefreshKey}
              onDatasetUpdated={() => setDatasetRefreshKey((k) => k + 1)}
              onModelActivated={() => retryServer()}
            />
          </section>
        )}
      </main>

      <Toast toast={toast} />
    </div>
  );
}
