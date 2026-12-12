// src/components/Carousel.jsx
// Carousel contoh warna indikator per skala (§7), sumber frontend/public/samples/manifest.json.
// Varian "full" (keadaan kosong): satu item, autoplay ±4 detik, prev/next, dots,
// swipe, panah keyboard. Varian "strip" (setelah pindai pertama): strip ramping
// scroll-snap. Autoplay berhenti saat hover/fokus/sentuh dan saat tab tidak aktif,
// serta dimatikan bila prefers-reduced-motion.

import { useCallback, useEffect, useRef, useState } from "react";
import Icon from "./Icon";

const BASE = import.meta.env.BASE_URL || "/";
const srcOf = (src) => `${BASE.replace(/\/$/, "")}${src}`;

export default function Carousel({ variant = "full", reducedMotion = false, title = "Contoh warna indikator per skala" }) {
  const strip = variant === "strip";
  const [items, setItems] = useState(null);
  const [index, setIndex] = useState(0);
  const [paused, setPaused] = useState(false); // hover / fokus / sentuh
  const [docHidden, setDocHidden] = useState(false);
  const touchRef = useRef(null);

  // Muat manifest sekali; gagal -> sembunyikan carousel (tidak menghalangi).
  useEffect(() => {
    let alive = true;
    fetch(`${BASE.replace(/\/$/, "")}/samples/manifest.json`)
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error("manifest tidak ditemukan"))))
      .then((d) => { if (alive) setItems(Array.isArray(d) ? d : []); })
      .catch(() => { if (alive) setItems([]); });
    return () => { alive = false; };
  }, []);

  const count = items?.length || 0;

  // Jeda saat tab tidak aktif.
  useEffect(() => {
    const onVis = () => setDocHidden(document.hidden);
    onVis();
    document.addEventListener("visibilitychange", onVis);
    return () => document.removeEventListener("visibilitychange", onVis);
  }, []);

  const next = useCallback(() => setIndex((p) => (count ? (p + 1) % count : 0)), [count]);
  const prev = useCallback(() => setIndex((p) => (count ? (p - 1 + count) % count : 0)), [count]);

  // Autoplay hanya untuk varian penuh.
  useEffect(() => {
    if (strip || reducedMotion || paused || docHidden || count < 2) return;
    const t = setInterval(next, 4000);
    return () => clearInterval(t);
  }, [strip, reducedMotion, paused, docHidden, count, next]);

  function onKeyDown(e) {
    if (e.key === "ArrowRight") { e.preventDefault(); next(); }
    else if (e.key === "ArrowLeft") { e.preventDefault(); prev(); }
  }

  function onTouchStart(e) {
    touchRef.current = e.touches[0].clientX;
    setPaused(true);
  }

  function onTouchEnd(e) {
    const start = touchRef.current;
    touchRef.current = null;
    setPaused(false);
    if (start == null) return;
    const dx = e.changedTouches[0].clientX - start;
    if (Math.abs(dx) > 40) (dx < 0 ? next : prev)();
  }

  if (items && count === 0) return null; // tidak ada aset contoh

  // --- Varian strip: baris kecil yang bisa di-scroll ---
  if (strip) {
    return (
      <section className="rounded-[10px] border border-border bg-surface p-3">
        <h2 className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted">{title}</h2>
        <div
          tabIndex={0}
          aria-label={title}
          className="flex gap-3 overflow-x-auto pb-1"
          style={{ scrollSnapType: "x mandatory" }}
        >
          {(items || []).map((it) => (
            <figure key={it.src} className="w-40 shrink-0" style={{ scrollSnapAlign: "start" }}>
              <img
                src={srcOf(it.src)}
                alt={it.caption}
                loading="lazy"
                className="h-16 w-full rounded border border-border object-cover"
              />
              <figcaption className="mt-1 truncate text-[11px] text-muted" title={it.caption}>
                {it.caption}
              </figcaption>
            </figure>
          ))}
        </div>
      </section>
    );
  }

  // --- Varian penuh ---
  return (
    <section
      tabIndex={0}
      aria-roledescription="carousel"
      aria-label={title}
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      onFocusCapture={() => setPaused(true)}
      onBlurCapture={() => setPaused(false)}
      onTouchStart={onTouchStart}
      onTouchEnd={onTouchEnd}
      onKeyDown={onKeyDown}
      className="rounded-[10px] border border-border bg-surface p-3 outline-none focus-visible:ring-2 focus-visible:ring-fg sm:p-4"
    >
      <div className="mb-2 flex items-center justify-between gap-2">
        <h2 className="text-sm font-semibold text-fg">{title}</h2>
        <div className="flex gap-1">
          <button
            type="button"
            onClick={prev}
            disabled={count < 2}
            aria-label="Contoh sebelumnya"
            className="flex h-8 w-8 items-center justify-center rounded-md border border-border text-fg transition-colors hover:bg-surface-2 disabled:opacity-40"
          >
            <Icon name="chevronDown" className="h-4 w-4 rotate-90" />
          </button>
          <button
            type="button"
            onClick={next}
            disabled={count < 2}
            aria-label="Contoh berikutnya"
            className="flex h-8 w-8 items-center justify-center rounded-md border border-border text-fg transition-colors hover:bg-surface-2 disabled:opacity-40"
          >
            <Icon name="chevronDown" className="h-4 w-4 -rotate-90" />
          </button>
        </div>
      </div>

      <div className="overflow-hidden rounded-md border border-border">
        {items === null ? (
          <div className="aspect-[3/2] w-full animate-pulse bg-surface-2" role="status" aria-label="Memuat contoh" />
        ) : (
          <div
            className="flex"
            style={{
              transform: `translateX(-${index * 100}%)`,
              transition: reducedMotion ? "none" : "transform 300ms ease-out",
            }}
          >
            {items.map((it) => (
              <figure key={it.src} className="w-full shrink-0">
                <img
                  src={srcOf(it.src)}
                  alt={it.caption}
                  loading="lazy"
                  className="aspect-[3/2] w-full bg-surface-2 object-cover"
                />
                <figcaption className="px-3 py-2 text-xs text-muted">
                  <span className="font-medium text-fg">{it.caption}</span>
                  {it.note ? ` — ${it.note}` : ""}
                </figcaption>
              </figure>
            ))}
          </div>
        )}
      </div>

      {count > 1 && (
        <div className="mt-2 flex justify-center gap-1.5">
          {items.map((it, i) => (
            <button
              key={it.src}
              type="button"
              onClick={() => setIndex(i)}
              aria-label={`Tampilkan ${it.caption}`}
              aria-current={i === index ? "true" : undefined}
              className={`h-1.5 rounded-full transition-colors ${i === index ? "w-5 bg-fg" : "w-1.5 bg-border"}`}
            />
          ))}
        </div>
      )}
    </section>
  );
}
