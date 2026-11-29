// src/utils/feedback.js
// Umpan balik getar (dengan fallback animasi visual untuk iOS/desktop), suara bip, dan kilatan.

export function isVibrationSupported() {
  return typeof navigator !== "undefined" && typeof navigator.vibrate === "function";
}

/** Memicu getaran perangkat jika didukung dan diizinkan pengaturan. */
export function triggerVibration(skala, vibrateMode) {
  if (vibrateMode === "off") return { vibrated: false, shouldShake: false };
  const isStale = skala <= 2;
  const shouldTrigger = vibrateMode === "all" || (vibrateMode === "stale" && isStale);
  if (!shouldTrigger) return { vibrated: false, shouldShake: false };

  let vibrated = false;
  if (isVibrationSupported()) {
    try {
      vibrated = navigator.vibrate(isStale ? [140, 70, 140] : 80);
    } catch {
      vibrated = false;
    }
  }
  return { vibrated, shouldShake: true };
}

/** Memainkan bunyi bip singkat via Web Audio API (tanpa file audio eksternal). */
export function triggerBeep(skala) {
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "sine";
    osc.frequency.value = skala <= 2 ? 440 : 780;
    gain.gain.setValueAtTime(0.08, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.14);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.15);
    osc.onended = () => ctx.close().catch(() => {});
  } catch {
    /* abaikan jika audio diblokir browser */
  }
}
