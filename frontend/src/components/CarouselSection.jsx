// src/components/CarouselSection.jsx
// Carousel spektrum kesegaran bergaya editorial (dalam container permukaan lembut seperti section referensi).

import { useCallback, useEffect, useRef, useState } from "react";
import { getDatasetSamples, resolveApiUrl } from "../api/scanApi";
import { SCALE_GUIDE, SCALE_STYLES } from "../constants/scale";
import Icon from "./Icon";

const SLIDE_INTERVAL = 4000;

/** Ilustrasi SVG lokal wadah makanan + kertas indikator (dipakai bila dataset masih kosong). */
function PlaceholderIllustration({ skala, warna }) {
  return (
    <svg
      viewBox="0 0 120 120"
      className="h-full w-full rounded-xl border border-[var(--border)] bg-[var(--card)]"
      aria-label={`Ilustrasi indikator skala ${skala}`}
    >
      <rect x="14" y="22" width="92" height="76" rx="14" fill="none" stroke="currentColor" strokeOpacity="0.18" strokeWidth="2.5" />
      <rect x="26" y="34" width="68" height="52" rx="10" fill={warna} fillOpacity="0.14" />
      {/* Representasi strip kertas indikator antosianin */}
      <rect x="44" y="42" width="32" height="36" rx="6" fill={warna} />
      <text x="60" y="65" textAnchor="middle" fill="#ffffff" fontSize="16" fontWeight="700">
        {skala}
      </text>
    </svg>
  );
}

export default function CarouselSection({ settings, devMode = false, refreshKey = 0 }) {
  const [slides, setSlides] = useState([]);
  const [current, setCurrent] = useState(0);
  const [paused, setPaused] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [systemReducedMotion, setSystemReducedMotion] = useState(() =>
    typeof window !== "undefined" && !!window.matchMedia?.("(prefers-reduced-motion: reduce)").matches
  );
  const timerRef = useRef(null);
  const touchStartX = useRef(0);

  // Pantau preferensi sistem prefers-reduced-motion
  useEffect(() => {
    if (typeof window === "undefined" || !window.matchMedia) return;
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    const onChange = () => setSystemReducedMotion(mq.matches);
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, []);

  // Muat daftar contoh thumbnail terkompresi dari backend
  useEffect(() => {
    let cancelled = false;
    async function fetchSamples() {
      try {
        const data = await getDatasetSamples();
        if (cancelled) return;
        setSlides(
          SCALE_GUIDE.map((g) => ({
            skala: g.skala,
            nama: g.nama,
            warna: g.warna,
            arti: g.arti,
            images: (data[String(g.skala)] || []).map((item) => ({
              ...item,
              resolvedUrl: resolveApiUrl(item.url),
            })),
          }))
        );
      } catch {
        if (!cancelled) {
          setSlides(
            SCALE_GUIDE.map((g) => ({
              skala: g.skala,
              nama: g.nama,
              warna: g.warna,
              arti: g.arti,
              images: [],
            }))
          );
        }
      } finally {
        if (!cancelled) setLoaded(true);
      }
    }
    fetchSamples();
    return () => {
      cancelled = true;
    };
  }, [refreshKey]);

  const totalSlides = slides.length || 5;
  const disableAuto = paused || settings?.reduceMotion || systemReducedMotion || totalSlides <= 1;

  const goTo = useCallback(
    (idx) => setCurrent(((idx % totalSlides) + totalSlides) % totalSlides),
    [totalSlides]
  );

  // Putar otomatis ~4 detik per slide (berhenti saat hover, fokus, disentuh, tab tersembunyi, atau reduce-motion)
  useEffect(() => {
    if (disableAuto) {
      clearInterval(timerRef.current);
      return;
    }
    timerRef.current = setInterval(() => {
      setCurrent((c) => (c + 1) % totalSlides);
    }, SLIDE_INTERVAL);
    return () => clearInterval(timerRef.current);
  }, [disableAuto, totalSlides]);

  useEffect(() => {
    const onVis = () => setPaused(document.hidden);
    document.addEventListener("visibilitychange", onVis);
    return () => document.removeEventListener("visibilitychange", onVis);
  }, []);

  function onTouchStart(e) {
    touchStartX.current = e.touches[0].clientX;
    setPaused(true);
  }

  function onTouchEnd(e) {
    const dx = e.changedTouches[0].clientX - touchStartX.current;
    if (Math.abs(dx) > 40) goTo(current + (dx < 0 ? 1 : -1));
    setPaused(false);
  }

  function handleKeyDown(e) {
    if (e.key === "ArrowLeft") {
      e.preventDefault();
      goTo(current - 1);
    } else if (e.key === "ArrowRight") {
      e.preventDefault();
      goTo(current + 1);
    }
  }

  if (!loaded) {
    return (
      <section className="rounded-2xl border border-[var(--border)] bg-[var(--surface-alt)] p-5">
        <div className="flex h-[140px] items-center justify-center gap-2 text-xs text-[var(--muted)]">
          <span className="h-4 w-4 animate-spin rounded-full border-2 border-current/30 border-t-current" />
          Memuat contoh spektrum kesegaran...
        </div>
      </section>
    );
  }

  const slide = slides[current] || SCALE_GUIDE[0];
  const st = SCALE_STYLES[slide.skala] ?? SCALE_STYLES[3];

  return (
    <section
      tabIndex={0}
      aria-roledescription="carousel"
      aria-label="Contoh spektrum kesegaran"
      onKeyDown={handleKeyDown}
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      onFocus={() => setPaused(true)}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) setPaused(false);
      }}
      onTouchStart={onTouchStart}
      onTouchEnd={onTouchEnd}
      className="rounded-2xl border border-[var(--border)] bg-[var(--surface-alt)] p-5 sm:p-6"
    >
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="eyebrow text-[var(--muted)]">Panduan Spektrum Warna</p>
          <h3 className="mt-1 text-lg font-extrabold tracking-tight text-[var(--text)] sm:text-xl">
            Contoh indikator <span className="font-editorial text-[1.2em] text-[var(--accent-italic)]">setiap skala.</span>
          </h3>
        </div>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => goTo(current - 1)}
            aria-label="Slide sebelumnya"
            className="flex h-10 w-10 items-center justify-center rounded-xl border border-[var(--border)] bg-[var(--card)] text-[var(--muted)] transition-colors hover:border-[var(--border-strong)] hover:text-[var(--text)]"
          >
            <Icon name="chevronLeft" className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={() => goTo(current + 1)}
            aria-label="Slide berikutnya"
            className="flex h-10 w-10 items-center justify-center rounded-xl border border-[var(--border)] bg-[var(--card)] text-[var(--muted)] transition-colors hover:border-[var(--border-strong)] hover:text-[var(--text)]"
          >
            <Icon name="chevronRight" className="h-4 w-4" />
          </button>
        </div>
      </div>

      {/* Kontainer kartu putih elevated di atas surface-alt (gaya kartu referensi) */}
      <div
        role="group"
        aria-roledescription="slide"
        aria-label={`Skala ${slide.skala} - ${slide.nama}`}
        className="card-editorial mt-4 overflow-hidden rounded-2xl p-4 sm:p-5"
      >
        <div className="flex flex-col items-center gap-4 sm:flex-row">
          <div className="relative aspect-square h-24 w-24 shrink-0 overflow-hidden rounded-xl sm:h-28 sm:w-28">
            {slide.images?.length > 0 ? (
              <img
                src={slide.images[0].resolvedUrl}
                alt={`Skala ${slide.skala} - ${slide.nama}`}
                loading="lazy"
                className="h-full w-full rounded-xl object-cover"
              />
            ) : (
              <PlaceholderIllustration skala={slide.skala} warna={slide.warna} />
            )}
          </div>

          <div className="min-w-0 flex-1 text-center sm:text-left">
            <div className="flex flex-wrap items-center justify-center gap-2 sm:justify-start">
              <span className={`inline-flex items-center rounded-lg px-2.5 py-0.5 text-[11px] font-bold uppercase tracking-wider ${st.pill}`}>
                Skala {slide.skala}
              </span>
              <span
                className="h-3.5 w-3.5 rounded-full border border-[var(--border-strong)]"
                style={{ backgroundColor: slide.warna }}
                title={`Warna rujukan: ${slide.warna}`}
              />
            </div>

            <h4 className="mt-1.5 text-base font-extrabold text-[var(--text)]">
              Skala {slide.skala} - {slide.nama}
            </h4>
            <p className="mt-1 text-xs leading-relaxed text-[var(--muted)]">{slide.arti}</p>

            {slide.images?.length > 1 ? (
              <div className="mt-3 flex justify-center gap-2 overflow-x-auto sm:justify-start">
                {slide.images.slice(1, 5).map((img) => (
                  <img
                    key={img.filename}
                    src={img.resolvedUrl}
                    alt={`Contoh ${img.filename}`}
                    loading="lazy"
                    className="aspect-square h-11 w-11 shrink-0 rounded-lg border border-[var(--border)] object-cover"
                  />
                ))}
              </div>
            ) : (
              <p className="mt-2.5 text-[11px] text-[var(--muted)]">
                {slide.images?.length === 1
                  ? "1 contoh dataset tersimpan"
                  : devMode
                  ? "Ilustrasi bawaan — unggah foto asli di tab Dataset"
                  : "Ilustrasi spektrum warna indikator antosianin"}
              </p>
            )}
          </div>
        </div>
      </div>

      <div className="mt-3.5 flex items-center justify-center gap-1" role="tablist" aria-label="Pilih skala">
        {slides.map((s, i) => (
          <button
            key={s.skala}
            type="button"
            role="tab"
            aria-selected={i === current}
            aria-label={`Skala ${s.skala} - ${s.nama}`}
            onClick={() => goTo(i)}
            className="flex h-7 items-center justify-center px-1"
          >
            <span
              className={`block h-2 rounded-full transition-all ${
                i === current ? "w-6 bg-[var(--accent)]" : "w-2 bg-[var(--border-strong)]"
              }`}
            />
          </button>
        ))}
      </div>
    </section>
  );
}
