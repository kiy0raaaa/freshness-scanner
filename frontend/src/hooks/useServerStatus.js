// src/hooks/useServerStatus.js
// Mengecek /health secara berkala: checking | online | offline | no-calibration

import { useCallback, useEffect, useState } from "react";
import { checkHealth } from "../api/scanApi";

export function useServerStatus(intervalMs = 10000) {
  const [status, setStatus] = useState("checking");
  const [calibrationInfo, setCalibrationInfo] = useState(null);

  const check = useCallback(async () => {
    try {
      const health = await checkHealth();
      setCalibrationInfo({
        source: health.calibration_source ?? null,
        version: health.calibration_version ?? null,
      });
      setStatus(health.calibration_loaded ? "online" : "no-calibration");
      return health;
    } catch {
      setCalibrationInfo(null);
      setStatus("offline");
      return null;
    }
  }, []);

  useEffect(() => {
    check();
    const id = setInterval(() => check(), intervalMs);
    return () => clearInterval(id);
  }, [check, intervalMs]);

  return { status, calibrationInfo, check };
}
