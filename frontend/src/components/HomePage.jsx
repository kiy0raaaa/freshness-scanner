// src/components/HomePage.jsx
// Beranda janganBasi!: konten statis spektrum skala, panduan singkat, catatan contoh, dan footer.

import { useEffect, useState } from "react";
import { SCALE_GUIDE } from "../constants/scale";

const SLIDE_INTERVAL = 4000;
const FOOD_QUOTES = ["Eat well, live well.", "Safe food, safe life.", "Fresh choices, healthy days.", "Good food, good mood.", "Choose safe. Stay healthy.", "Healthy bites, brighter life.", "Check your food!"];
const FOCUS_Y = {
  dark: ["54%", "58%", "50%", "55%", "76%", "54%", "56%"],
  light: ["66%", "64%", "68%", "55%", "50%", "62%", "54%"],
};

const GUIDE_STEPS = [
  {
    title: "1 · Siapkan kertas",
    desc: "Tempelkan kertas indikator antosianin pada uap pangan hingga warnanya stabil.",
  },
  {
    title: "2 · Arahkan kamera",
    desc: "Buka menu Scan dan arahkan kamera belakang ke kertas di pencahayaan yang cukup.",
  },
  {
    title: "3 · Baca otomatis",
    desc: "Sistem mengukur warna kertas di ruang CIELAB untuk memperkirakan skala kesegaran 1–5.",
  },
  {
    title: "4 · Cek sebelum makan",
    desc: "Hasil pindai membantu indikasi awal dan bukan pengganti uji laboratorium atau pemeriksaan bau/tekstur.",
  },
];

const READING_FACTORS = [
  {
    title: "Cahaya",
    desc: "Gunakan cahaya cukup dan merata agar warna kertas terbaca jelas tanpa bayangan gelap atau silau.",
  },
  {
    title: "Fokus & stabil",
    desc: "Tahan kamera sekitar 1 detik sampai garis pemindai bergerak dan hasil tersimpan.",
  },
  {
    title: "Latar netral",
    desc: "Cincin netral di sekitar kertas membantu mengoreksi white balance kamera ponsel.",
  },
];

export default function HomePage({ hidden = false }) {
  const [index, setIndex] = useState(0);
  const [touchStart, setTouchStart] = useState(null);
  const [timerReset, setTimerReset] = useState(0);
  const dark = document.documentElement.dataset.theme === "dark";
  const totalSlides = SCALE_GUIDE.length + FOOD_QUOTES.length;

  useEffect(() => {
    if (hidden) return;
    const timer = setInterval(() => {
      setIndex((i) => (i + 1) % totalSlides);
    }, SLIDE_INTERVAL);
    return () => clearInterval(timer);
  }, [hidden, index, timerReset, totalSlides]);

  const resetAutoplay = () => setTimerReset((value) => value + 1);
  const changeSlide = (next) => {
    setIndex((next + totalSlides) % totalSlides);
    resetAutoplay();
  };

  return (
    <section id="home" hidden={hidden}>
      <div
        className="hero cut"
        onPointerDown={(event) => {
          setTouchStart(event.clientX);
          resetAutoplay();
        }}
        onPointerUp={(event) => {
          if (touchStart === null) return;
          const delta = event.clientX - touchStart;
          if (Math.abs(delta) > 40) changeSlide(index + (delta < 0 ? 1 : -1));
          setTouchStart(null);
        }}
        onPointerCancel={() => setTouchStart(null)}
      >
        <div className="track" id="track" style={{ transform: `translateX(-${index * 100}%)` }}>
          {SCALE_GUIDE.map((s) => (
            <div key={`guide-${s.skala}`} className="slide">
              <i aria-hidden="true">{s.emoji}</i>
              <h3>
                Skala {s.skala} · {s.nama}
              </h3>
              <p>{s.arti}</p>
            </div>
          ))}
          {FOOD_QUOTES.map((quote, i) => (
            <div key={`food-${i}`} className={`slide food-slide ${dark ? "dark" : "light"}`}>
              <img
                className="food-photo"
                src={`/catalog/${dark ? "dark" : "light"}/${dark ? "dark" : "light"}-catalog-${String(i + 1).padStart(2, "0")}.jpg`}
                alt={`Katalog makanan ${i + 1}`}
                style={{ "--focus-y": FOCUS_Y[dark ? "dark" : "light"][i] || "40%" }}
                loading={i === 0 ? "eager" : "lazy"}
                decoding="async"
                draggable="false"
              />
              <p className="food-quote">{quote}</p>
            </div>
          ))}
        </div>
      </div>

      <div className="dots" id="dots">
        {Array.from({ length: totalSlides }, (_, i) => (
          <button
            key={i}
            type="button"
            className={i === index ? "on" : ""}
            aria-label={i < SCALE_GUIDE.length ? `Tampilkan penjelasan skala ${i + 1}` : `Tampilkan foto makanan ${i - SCALE_GUIDE.length + 1}`}
            onClick={() => changeSlide(i)}
          />
        ))}
      </div>

      <h2>Spektrum skala kesegaran</h2>
      <div className="row" id="row">
        {SCALE_GUIDE.map((s) => (
          <div key={s.skala} className="poster cut">
            <i aria-hidden="true">{s.emoji}</i>
            <span className="cap">
              {s.skala} · {s.nama}
            </span>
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

      <div className="box" style={{ marginTop: 24 }}>
        <p className="note" style={{ marginTop: 0 }}>
          Data produk di halaman ini masih contoh. Pemindaian nyata membaca warna kertas indikator antosianin.
        </p>
      </div>

      <footer>
        <p className="note">janganBasi! Cek dulu sebelum dimakan.</p>
      </footer>
    </section>
  );
}
