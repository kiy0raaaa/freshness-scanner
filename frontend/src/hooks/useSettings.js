// src/hooks/useSettings.js
// Pengaturan aplikasi persisten di localStorage dengan penanganan error aman.

import { useCallback, useEffect, useState } from "react";
import { DEFAULT_API_URL, setApiBaseUrl } from "../api/scanApi";

const STORAGE_KEY = "freshscan-settings-v1";

export const DEFAULT_SETTINGS = {
  // Tampilan
  theme: "system", // light | dark | system
  reduceMotion: false,

  // Pemindaian
  cameraFacing: "environment", // environment | user
  autoScan: false,
  viewfinderSize: "medium", // small | medium | large
  torchDefault: false,
  autoDetectPaper: true,
  manualCropOnUpload: false,
  confidenceThreshold: 60, // persen (0-100)

  // Umpan balik
  vibrateMode: "stale", // off | stale | all
  soundBeep: false,
  visualFlash: true,

  // Server
  apiUrl: DEFAULT_API_URL,

  // Data
  historyStorage: "thumb", // thumb | full
  historyLimit: 50,
};

function loadSettings() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return { ...DEFAULT_SETTINGS };
    const parsed = JSON.parse(raw);
    return { ...DEFAULT_SETTINGS, ...parsed };
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

export function useSettings() {
  const [settings, setSettings] = useState(loadSettings);

  useEffect(() => {
    setApiBaseUrl(settings.apiUrl);
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
      // Sinkronkan preferensi tema untuk skrip anti-FOUC di index.html (key: "tema")
      localStorage.setItem("tema", settings.theme);
    } catch {
      /* abaikan bila penyimpanan browser penuh atau diblokir */
    }
  }, [settings]);

  const updateSetting = useCallback((key, value) => {
    setSettings((prev) => ({ ...prev, [key]: value }));
  }, []);

  const updateSettings = useCallback((patch) => {
    setSettings((prev) => ({ ...prev, ...patch }));
  }, []);

  const resetSettings = useCallback(() => {
    setSettings({ ...DEFAULT_SETTINGS });
  }, []);

  return { settings, updateSetting, updateSettings, resetSettings };
}
