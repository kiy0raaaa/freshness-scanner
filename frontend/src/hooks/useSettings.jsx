// src/hooks/useSettings.jsx
// Store pengaturan aplikasi (localStorage) + opsi-opsinya.
// Dibagikan ke seluruh komponen lewat Context agar konsisten.

import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";

const KEY = "freshscan-settings-v1";

// Nilai bawaan seluruh pengaturan.
export const DEFAULT_SETTINGS = {
  // Tampilan
  theme: "system", // light | dark | system
  reduceMotion: false,
  showCarousel: true,
  // Pemindaian
  camera: "environment", // environment (belakang) | user (depan)
  autoScan: false,
  boxSize: "medium", // small | medium | large
  autoTorch: false,
  detectPaper: true,
  confidenceThreshold: 60, // %
  // Umpan balik
  vibrate: "stale", // off | stale (skala <= 2) | always
  sound: false,
  flash: true,
  // Server
  apiUrl: "", // kosong = pakai VITE_API_URL
  // Data
  autoSaveHistory: true,
  historyStorage: "thumb", // thumb | full
  historyLimit: 50,
};

// Ukuran kotak pemindai (pecahan sisi terpendek viewport).
export const BOX_SIZES = { small: 0.4, medium: 0.55, large: 0.7 };

export const THEME_LABELS = { light: "Terang", dark: "Gelap", system: "Ikuti sistem" };
export const BOX_LABELS = { small: "Kecil", medium: "Sedang", large: "Besar" };

const SettingsContext = createContext(null);

function load() {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY));
    return saved ? { ...DEFAULT_SETTINGS, ...saved } : { ...DEFAULT_SETTINGS };
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

export function SettingsProvider({ children }) {
  const [settings, setSettings] = useState(load);

  useEffect(() => {
    try {
      localStorage.setItem(KEY, JSON.stringify(settings));
    } catch {
      /* penyimpanan penuh / diblokir: abaikan */
    }
  }, [settings]);

  const update = useCallback((patch) => setSettings((s) => ({ ...s, ...patch })), []);
  const reset = useCallback(() => setSettings({ ...DEFAULT_SETTINGS }), []);

  const value = useMemo(() => ({ settings, update, reset }), [settings, update, reset]);
  return <SettingsContext.Provider value={value}>{children}</SettingsContext.Provider>;
}

export function useSettings() {
  const ctx = useContext(SettingsContext);
  if (!ctx) throw new Error("useSettings harus dipakai di dalam SettingsProvider");
  return ctx;
}
