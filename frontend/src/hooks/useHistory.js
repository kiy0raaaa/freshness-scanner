// src/hooks/useHistory.js
// Riwayat pemindaian, disimpan di localStorage. Jumlah maksimum dari Pengaturan.

import { useCallback, useEffect, useState } from "react";

const KEY = "freshness-history-v1";
const DEFAULT_MAX = 50;

function load() {
  try {
    return JSON.parse(localStorage.getItem(KEY)) || [];
  } catch {
    return [];
  }
}

export function useHistory(maxItems = DEFAULT_MAX) {
  const [items, setItems] = useState(load);

  useEffect(() => {
    try {
      localStorage.setItem(KEY, JSON.stringify(items));
    } catch {
      /* penyimpanan penuh / diblokir: abaikan */
    }
  }, [items]);

  // Batasi jumlah data saat batas di Pengaturan diperkecil.
  useEffect(() => {
    setItems((prev) => (prev.length > maxItems ? prev.slice(0, maxItems) : prev));
  }, [maxItems]);

  const add = useCallback((entry) => setItems((prev) => [entry, ...prev].slice(0, maxItems)), [maxItems]);
  const update = useCallback((id, patch) => setItems((prev) => prev.map((i) => (i.id === id ? { ...i, ...patch } : i))), []);
  const remove = useCallback((id) => setItems((prev) => prev.filter((i) => i.id !== id)), []);
  const clear = useCallback(() => setItems([]), []);

  return { items, add, update, remove, clear };
}
