// src/hooks/useHistory.js
// Riwayat pemindaian, disimpan di localStorage browser (maks. 50 data).

import { useCallback, useEffect, useState } from "react";

const KEY = "freshness-history-v1";
const MAX_ITEMS = 50;

function load() {
  try {
    return JSON.parse(localStorage.getItem(KEY)) || [];
  } catch {
    return [];
  }
}

export function useHistory() {
  const [items, setItems] = useState(load);

  useEffect(() => {
    try {
      localStorage.setItem(KEY, JSON.stringify(items));
    } catch {
      /* penyimpanan penuh / diblokir: abaikan */
    }
  }, [items]);

  const add = useCallback((entry) => setItems((prev) => [entry, ...prev].slice(0, MAX_ITEMS)), []);
  const remove = useCallback((id) => setItems((prev) => prev.filter((i) => i.id !== id)), []);
  const clear = useCallback(() => setItems([]), []);

  return { items, add, remove, clear };
}