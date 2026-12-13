// src/App.jsx
// Root aplikasi janganBasi!: 5 tab persis (Beranda, Scan, Riwayat, Tutorial, Settings) + tema terang/gelap.

import { useCallback, useEffect, useState } from "react";
import { getCalibration } from "./api/scanApi";
import Bar from "./components/Bar";
import HistPage from "./components/HistPage";
import HomePage from "./components/HomePage";
import ScanPage from "./components/ScanPage";
import SettingsPage from "./components/SettingsPage";
import Toast from "./components/Toast";
import TutorialPage from "./components/TutorialPage";
import { useHistory } from "./hooks/useHistory";
import { useServerStatus } from "./hooks/useServerStatus";
import { useSettings } from "./hooks/useSettings";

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
  const { settings, updateSetting } = useSettings();
  const { items: history, add: addHistory, clear: clearHistory } = useHistory(50);
  const { status: serverStatus } = useServerStatus();
  const [calibration, setCalibration] = useState(null);
  const [toast, setToast] = useState(null);
  const [dark, setDark] = useState(() => resolveDark(settings.theme));

  const notify = useCallback((message, type = "info") => {
    setToast({ message, type });
  }, []);

  // Muat kalibrasi dari GET /api/calibration (satu sumber kebenaran JS & Python)
  useEffect(() => {
    let alive = true;
    if (calibration && serverStatus === "online") return () => { alive = false; };
    getCalibration()
      .then((cal) => {
        if (alive) setCalibration(cal);
      })
      .catch(() => {
        if (alive && serverStatus !== "online") setCalibration(null);
      });
    return () => {
      alive = false;
    };
  }, [serverStatus, calibration]);

  useEffect(() => {
    if (!toast) return;
    const id = setTimeout(() => setToast(null), 2800);
    return () => clearTimeout(id);
  }, [toast]);

  useEffect(() => {
    setDark(applyTheme(settings.theme));
    if (settings.theme !== "system" || !window.matchMedia) return;
    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    const onChange = () => setDark(applyTheme("system"));
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, [settings.theme]);

  useEffect(() => {
    document.body.classList.toggle("home", tab === "home");
    document.body.classList.toggle("scanning", tab === "scan");
    window.scrollTo(0, 0);
  }, [tab]);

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

  return (
    <div className="root">
      <Bar tab={tab} onTabChange={setTab} dark={dark} onToggleTheme={toggleDarkQuick} />

      <main>
        <HomePage hidden={tab !== "home"} />

        <ScanPage
          hidden={tab !== "scan"}
          active={tab === "scan"}
          calibration={calibration}
          serverStatus={serverStatus}
          onSaveHistory={addHistory}
          notify={notify}
        />

        <HistPage
          hidden={tab !== "hist"}
          items={history}
          onClear={clearHistory}
          notify={notify}
        />

        <TutorialPage hidden={tab !== "tutorial"} />

        <SettingsPage
          hidden={tab !== "settings"}
          settings={settings}
          onSettingChange={updateSetting}
          onClearHistory={clearHistory}
          notify={notify}
        />
      </main>

      <Toast toast={toast} />
    </div>
  );
}
