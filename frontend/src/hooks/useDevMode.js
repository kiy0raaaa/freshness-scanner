// src/hooks/useDevMode.js
// Mengatur status Mode Pengembang (untuk membuka tab Dataset & koreksi label).
// Dapat diaktifkan via URL (?dev=1 / ?dev=0), pintasan Ctrl+Shift+D, atau ketuk 5x di footer.

import { useCallback, useEffect, useState } from "react";

const STORAGE_KEY = "freshscan-dev-mode-v1";

function readInitialDevMode() {
  try {
    if (import.meta.env.VITE_DEV_MODE === "true") return true;
    if (typeof window !== "undefined") {
      const params = new URLSearchParams(window.location.search);
      const q = params.get("dev");
      if (q === "1" || q === "true") {
        localStorage.setItem(STORAGE_KEY, "1");
        return true;
      }
      if (q === "0" || q === "false") {
        localStorage.removeItem(STORAGE_KEY);
        return false;
      }
      return localStorage.getItem(STORAGE_KEY) === "1";
    }
  } catch {
    /* abaikan jika akses storage diblokir */
  }
  return false;
}

export function useDevMode(onChangeNotify) {
  const [devMode, setDevMode] = useState(readInitialDevMode);

  const setMode = useCallback(
    (next) => {
      setDevMode(next);
      try {
        if (next) localStorage.setItem(STORAGE_KEY, "1");
        else localStorage.removeItem(STORAGE_KEY);
      } catch {
        /* abaikan */
      }
      onChangeNotify?.(next);
    },
    [onChangeNotify]
  );

  const toggleDevMode = useCallback(() => {
    setDevMode((prev) => {
      const next = !prev;
      try {
        if (next) localStorage.setItem(STORAGE_KEY, "1");
        else localStorage.removeItem(STORAGE_KEY);
      } catch {
        /* abaikan */
      }
      onChangeNotify?.(next);
      return next;
    });
  }, [onChangeNotify]);

  // Pintasan keyboard pengembang: Ctrl + Shift + D
  useEffect(() => {
    const onKeyDown = (e) => {
      if (e.ctrlKey && e.shiftKey && (e.key === "D" || e.key === "d")) {
        e.preventDefault();
        toggleDevMode();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [toggleDevMode]);

  return {
    devMode,
    enableDevMode: () => setMode(true),
    disableDevMode: () => setMode(false),
    toggleDevMode,
  };
}
