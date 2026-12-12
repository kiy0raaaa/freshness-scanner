// src/hooks/useTheme.js
// Menerapkan tema (light / dark / system) dan opsi "kurangi animasi" ke <html>.

import { useEffect, useState } from "react";

export function useTheme(theme, reduceMotion) {
  const [systemDark, setSystemDark] = useState(
    () => window.matchMedia?.("(prefers-color-scheme: dark)").matches ?? false
  );

  // Ikuti perubahan tema sistem bila mode "system".
  useEffect(() => {
    const mq = window.matchMedia?.("(prefers-color-scheme: dark)");
    if (!mq?.addEventListener) return;
    const onChange = (e) => setSystemDark(e.matches);
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, []);

  const isDark = theme === "dark" || (theme === "system" && systemDark);

  // Terapkan lewat atribut data-theme di <html> (sama seperti skrip di index.html
  // agar tidak berkedip saat halaman dimuat).
  useEffect(() => {
    document.documentElement.setAttribute("data-theme", isDark ? "dark" : "light");
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute("content", isDark ? "#121211" : "#f6f5f2");
    try {
      localStorage.setItem("theme", theme);
    } catch {
      /* abaikan */
    }
  }, [isDark, theme]);

  useEffect(() => {
    document.documentElement.classList.toggle("reduce-motion", Boolean(reduceMotion));
  }, [reduceMotion]);

  return isDark;
}
