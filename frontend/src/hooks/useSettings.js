// src/hooks/useSettings.js
// Pengaturan aplikasi di localStorage (hanya tema: light | dark | system, sesuai scan-pangan.html).

import { useCallback, useEffect, useState } from "react";

const STORAGE_KEY = "freshscan-settings-v1";

export const DEFAULT_SETTINGS = {
  theme: "system", // light | dark | system
};

function loadSettings() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return { ...DEFAULT_SETTINGS };
    const parsed = JSON.parse(raw);
    const theme = parsed?.theme;
    return {
      theme: theme === "light" || theme === "dark" || theme === "system" ? theme : "system",
    };
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

export function useSettings() {
  const [settings, setSettings] = useState(loadSettings);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
      localStorage.setItem("tema", settings.theme);
    } catch {
      /* abaikan bila penyimpanan browser penuh atau diblokir */
    }
  }, [settings]);

  const updateSetting = useCallback((key, value) => {
    if (key !== "theme") return;
    setSettings({ theme: value });
  }, []);

  return { settings, updateSetting };
}
