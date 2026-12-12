// src/hooks/useServerStatus.js
// Mengecek /health secara berkala: checking | online | offline | no-model.
// Juga menyimpan versi model yang sedang aktif.

import { useCallback, useEffect, useState } from "react";
import { checkHealth } from "../api/scanApi";

export function useServerStatus(intervalMs = 10000) {
  const [status, setStatus] = useState("checking");
  const [modelVersion, setModelVersion] = useState(null);

  const check = useCallback(async () => {
    try {
      const health = await checkHealth();
      setStatus(health.model_loaded ? "online" : "no-model");
      setModelVersion(health.model_version ?? null);
    } catch {
      setStatus("offline");
      setModelVersion(null);
    }
  }, []);

  useEffect(() => {
    check();
    const id = setInterval(check, intervalMs);
    return () => clearInterval(id);
  }, [check, intervalMs]);

  return { status, modelVersion, check };
}
