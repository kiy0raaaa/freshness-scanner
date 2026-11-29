// src/hooks/useServerStatus.js
// Mengecek /health secara berkala: checking | online | offline | no-model

import { useCallback, useEffect, useState } from "react";
import { checkHealth } from "../api/scanApi";

export function useServerStatus(apiUrl, intervalMs = 10000) {
  const [status, setStatus] = useState("checking");
  const [modelVersion, setModelVersion] = useState(null);

  const check = useCallback(
    async (targetUrl) => {
      try {
        const health = await checkHealth(targetUrl || apiUrl);
        setModelVersion(health.model_version ?? null);
        setStatus(health.model_loaded ? "online" : "no-model");
        return health;
      } catch {
        setModelVersion(null);
        setStatus("offline");
        return null;
      }
    },
    [apiUrl]
  );

  useEffect(() => {
    check();
    const id = setInterval(() => check(), intervalMs);
    return () => clearInterval(id);
  }, [check, intervalMs]);

  return { status, modelVersion, check };
}
