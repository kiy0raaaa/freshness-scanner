// src/App.jsx
import { useCallback, useEffect, useState } from "react";
import { setApiBaseUrl } from "./api/scanApi";
import GuidePage from "./components/GuidePage";
import HistoryPage from "./components/HistoryPage";
import Navbar from "./components/Navbar";
import ScannerPage from "./components/ScannerPage";
import SettingsPage from "./components/SettingsPage";
import Toast from "./components/Toast";
import { useHistory } from "./hooks/useHistory";
import { useServerStatus } from "./hooks/useServerStatus";
import { SettingsProvider, useSettings } from "./hooks/useSettings";
import { useTheme } from "./hooks/useTheme";

function AppShell() {
  const [tab, setTab] = useState("scan");
  const [toast, setToast] = useState(null);
  const { settings, update } = useSettings();
  const isDark = useTheme(settings.theme, settings.reduceMotion);
  const history = useHistory(settings.historyLimit);
  const { status, modelVersion, check } = useServerStatus();

  // Terapkan URL API dari Pengaturan (berguna saat dibuka dari HP lewat IP laptop).
  useEffect(() => {
    setApiBaseUrl(settings.apiUrl);
  }, [settings.apiUrl]);

  const notify = useCallback((message, type = "success") => {
    setToast({ message, type, id: Date.now() });
  }, []);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 3000);
    return () => clearTimeout(t);
  }, [toast]);

  // Tombol tema cepat: ganti antara terang dan gelap eksplisit.
  const toggleTheme = useCallback(() => update({ theme: isDark ? "light" : "dark" }), [isDark, update]);

  return (
    <div className="min-h-screen bg-bg text-fg">
      <Navbar
        tab={tab}
        onTabChange={setTab}
        historyCount={history.items.length}
        serverStatus={status}
        onRetryServer={check}
        isDark={isDark}
        onToggleTheme={toggleTheme}
      />

      <main className="mx-auto max-w-5xl px-4 pt-6 pb-24 sm:pb-10">
        <div className={tab === "scan" ? "" : "hidden"}>
          <ScannerPage
            onSaveHistory={history.add}
            onUpdateHistory={history.update}
            notify={notify}
            serverStatus={status}
            active={tab === "scan"}
          />
        </div>
        <div className={tab === "history" ? "" : "hidden"}>
          <HistoryPage items={history.items} onRemove={history.remove} onClear={history.clear} notify={notify} />
        </div>
        <div className={tab === "guide" ? "" : "hidden"}>
          <GuidePage />
        </div>
        <div className={tab === "settings" ? "" : "hidden"}>
          <SettingsPage
            items={history.items}
            onClearHistory={history.clear}
            notify={notify}
            serverStatus={status}
            modelVersion={modelVersion}
            onRefreshServer={check}
          />
        </div>

        <footer className="mt-8 text-center text-xs text-muted">
          Proyek FMIPA UGM. Hasil bersifat estimasi, bukan pengganti uji laboratorium.
        </footer>
      </main>

      <Toast toast={toast} />
    </div>
  );
}

export default function App() {
  return (
    <SettingsProvider>
      <AppShell />
    </SettingsProvider>
  );
}
