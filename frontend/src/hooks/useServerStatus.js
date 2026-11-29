// src/hooks/useServerStatus.js
// Mengecek /health secara berkala: checking | online | offline | no-model

import { useCallback, useEffect, useState } from "react";
import { checkHealth } from "../api/scanApi";

export function useServerStatus(intervalMs = 10000) {
  const [status, setStatus] = useState("checking");

  const check = useCallback(async () => {
    try {
      const health = await checkHealth();
      setStatus(health.model_loaded ? "online" : "no-model");
    } catch {
      setStatus("offline");
    }
  }, []);

  useEffect(() => {
    check();
    const id = setInterval(check, intervalMs);
    return () => clearInterval(id);
  }, [check, intervalMs]);

  return { status, check };
}