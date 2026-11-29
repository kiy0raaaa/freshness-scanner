// src/hooks/useHistory.js
// Riwayat pemindaian di localStorage dengan dukungan edit inline dan batas ukuran aman.

import { useCallback, useEffect, useState } from "react";

const KEY = "freshness-history-v1";

function load() {
  try {
    return JSON.parse(localStorage.getItem(KEY)) || [];
  } catch {
    return [];
  }
}

function persistSafe(items) {
  try {
    localStorage.setItem(KEY, JSON.stringify(items));
  } catch {
    // Jika melebihi kuota (mis. mode foto penuh), pangkas foto penuh item lama menjadi thumbnail
    try {
      const trimmed = items.slice(0, Math.max(10, Math.floor(items.length / 2))).map((it) => {
        const { fullImage, ...rest } = it;
        return rest;
      });
      localStorage.setItem(KEY, JSON.stringify(trimmed));
    } catch {
      /* abaikan bila storage tetap penuh */
    }
  }
}

export function useHistory(maxItems = 50) {
  const [items, setItems] = useState(load);

  useEffect(() => {
    persistSafe(items.slice(0, maxItems));
  }, [items, maxItems]);

  const add = useCallback(
    (entry) => setItems((prev) => [entry, ...prev].slice(0, maxItems)),
    [maxItems]
  );

  const update = useCallback((id, patch) => {
    setItems((prev) => prev.map((it) => (it.id === id ? { ...it, ...patch } : it)));
  }, []);

  const remove = useCallback((id) => setItems((prev) => prev.filter((i) => i.id !== id)), []);
  const clear = useCallback(() => setItems([]), []);

  return { items, add, update, remove, clear };
}
