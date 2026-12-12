// src/components/HomePage.jsx
// Beranda janganBasi!: hero carousel & baris poster bersumber dari foto dataset backend
// (kertas indikator antosianin), plus panduan singkat dan footer.

import { useEffect, useMemo, useRef, useState } from "react";
import { getDatasetSamples, resolveApiUrl } from "../api/scanApi";
import { SCALE_GUIDE } from "../constants/scale";

const SLIDE_INTERVAL = 4000;

const GUIDE_STEPS = [
  {
    title: "1 · Siapkan kertas",
    desc: "Rendam/tempel kertas indikator antosianin pada uap sampel hingga warnanya berubah stabil.",
  },
  {
    title: "2 · Tangkap foto",
    desc: "Letakkan kertas di dalam kotak pemindai, jaga cahaya rata dan hindari bayangan atau kilau.",
  },
  {
    title: "3 · Pindai otomatis",
    desc: "Warna kertas diekstrak (Hue/HSV) lalu diklasifikasi ke skala 1-5 oleh model dataset.",
  },
  {
    title: "4 · Simpan hasil",
    desc: "Hasil masuk ke riwayat, bisa diekspor CSV atau dikoreksi ke dataset saat Dev Mode aktif.",
  },
];

const READING_FACTORS = [
  {
    title: "Cahaya",
    desc: "Gunakan cahaya yang cukup dan netral agar warna kertas tidak terbaca terlalu gelap.",
  },
  {
    title: "Jarak & fokus",
    desc: "Isi kotak pemindai dengan kertas, jangan terlalu jauh agar ROI tetap tajam.",
  },
  {
    title: "Sudut kertas",
    desc: "Hadapkan permukaan kertas sejajar kamera supaya refleksi tidak mengubah hue.",
  },
];

export default function HomePage({ hidden = false, onSecretTap }) {
  const [index, setIndex] = useState(0);
  const [samples, setSamples] = useState({});
  const tapRef = useRef({ count: 0, lastAt: 0 });

  useEffect(() => {
    let alive = true;
    getDatasetSamples()
      .then((data) => {
        if (alive) setSamples(data || {});
      })
      .catch(() => {
        /* server offline: pakai tampilan cadangan */
      });
    return () => {
      alive = false;
    };
  }, []);

  // Satu slide/poster per skala kesegaran, memakai foto dataset bila tersedia
  const slides = useMemo(
    () =>
      SCALE_GUIDE.map((s) => {
        const first = samples?.[String(s.skala)]?.[0];
        return {
          ...s,
          photo: first ? resolveApiUrl(first.url) : null,
        };
      }),
    [samples]
  );

  useEffect(() => {
    if (hidden) return;
    const timer = setInterval(() => {
      setIndex((i) => (i + 1) % slides.length);
    }, SLIDE_INTERVAL);
    return () => clearInterval(timer);
  }, [hidden, slides.length]);

  useEffect(() => {
    if (index >= slides.length) setIndex(0);
  }, [slides.length, index]);

  function handleTap() {
    const now = Date.now();
    const prev = tapRef.current;
    const count = now - prev.lastAt < 1200 ? prev.count + 1 : 1;
    tapRef.current = { count, lastAt: now };
    if (count >= 5) {
      tapRef.current = { count: 0, lastAt: 0 };
      onSecretTap?.();
    }
  }

  return (
    <section id="home" hidden={hidden}>
      <div className="hero cut">
        <div className="track" id="track" style={{ transform: `translateX(-${index * 100}%)` }}>
          {slides.map((s) => (
            <div key={s.skala} className={`slide ${s.photo ? "has-img" : ""}`}>
              {s.photo && <img className="bg" src={s.photo} alt="" loading="lazy" />}
              {!s.photo && <i aria-hidden="true">{s.emoji}</i>}
              <h3>
                Skala {s.skala} · {s.nama}
              </h3>
              <p>{s.arti}</p>
            </div>
          ))}
        </div>
      </div>

      <div className="dots" id="dots">
        {slides.map((s, i) => (
          <button
            key={s.skala}
            type="button"
            className={i === index ? "on" : ""}
            aria-label={`Tampilkan skala ${s.skala}`}
            onClick={() => setIndex(i)}
          />
        ))}
      </div>

      <h2>Spektrum skala kesegaran</h2>
      <div className="row" id="row">
        {slides.map((s) => (
          <div key={s.skala} className={`poster cut ${s.photo ? "has-img" : ""}`}>
            {s.photo ? (
              <>
                <img src={s.photo} alt={`Contoh kertas indikator skala ${s.skala}`} loading="lazy" />
                <span className="cap">
                  {s.skala} · {s.nama}
                </span>
              </>
            ) : (
              <>
                <i aria-hidden="true">{s.emoji}</i>
                <span className="cap">{s.skala}</span>
              </>
            )}
          </div>
        ))}
      </div>

      <h2>Cara memakai kertas indikator</h2>
      <div className="grid">
        {GUIDE_STEPS.map((step) => (
          <article key={step.title} className="info cut">
            <h3>{step.title}</h3>
            <p>{step.desc}</p>
          </article>
        ))}
      </div>

      <h2>Yang memengaruhi pembacaan warna</h2>
      <div className="grid">
        {READING_FACTORS.map((f) => (
          <article key={f.title} className="info cut">
            <h3>{f.title}</h3>
            <p>{f.desc}</p>
          </article>
        ))}
      </div>

      <footer>
        <p onClick={handleTap} className="note" style={{ cursor: "default" }}>
          janganBasi! Cek dulu sebelum dimakan. Pengukuran memakai kertas indikator antosianin &
          dataset internal.
        </p>
      </footer>
    </section>
  );
}
