// src/hooks/useDarkMode.js
import { useEffect, useState } from "react";

export function useDarkMode() {
  const [dark, setDark] = useState(() => document.documentElement.classList.contains("dark"));

  useEffect(() => {
    document.documentElement.classList.toggle("dark", dark);
    try {
      localStorage.setItem("theme", dark ? "dark" : "light");
    } catch {
      /* abaikan */
    }
  }, [dark]);

  return [dark, () => setDark((d) => !d)];
}