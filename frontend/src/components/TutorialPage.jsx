// src/components/TutorialPage.jsx
// Halaman Tutorial: langkah memakai kertas indikator antosianin & catatan pembacaan warna.

const STEPS = [
  {
    title: "1. Buka Scan",
    desc: "Tekan menu Scan, lalu izinkan akses kamera belakang bila diminta. Pastikan kertas indikator antosianin sudah berubah warna setelah kontak dengan uap sampel.",
  },
  {
    title: "2. Arahkan kamera",
    desc: "Posisikan kertas indikator di dalam kotak pemindai dan tahan stabil sekitar 1 detik. Pemindaian berjalan otomatis tanpa perlu menekan tombol.",
  },
  {
    title: "3. Baca hasil",
    desc: "Setelah kertas terkunci, nama warna kertas, tingkat keamanan (skala 1–5), dan sisa waktu (bila tersedia pada kalibrasi) ditampilkan lalu tersimpan ke Riwayat.",
  },
];

const NOTES = [
  {
    title: "Cahaya cukup & merata",
    desc: "Hindari bayangan gelap atau kilau lampu berlebih agar kamera membaca warna kertas secara akurat.",
  },
  {
    title: "Fokus pada kertas indikator",
    desc: "Wajah, tangan, meja, atau kardus tidak akan memicu pemindaian. Pastikan kertas berwarna jelas terlihat di kotak bidik.",
  },
  {
    title: "Satu kertas satu sampel",
    desc: "Gunakan kertas baru untuk setiap sampel dan tetap cek kondisi pangan sebelum dikonsumsi.",
  },
];

export default function TutorialPage({ hidden = false }) {
  return (
    <section id="tutorial" hidden={hidden}>
      <h2>Tutorial</h2>
      <div className="grid">
        {STEPS.map((s) => (
          <article key={s.title} className="info cut">
            <h3>{s.title}</h3>
            <p>{s.desc}</p>
          </article>
        ))}
      </div>

      <h2>Catatan pembacaan warna</h2>
      <div className="grid">
        {NOTES.map((n) => (
          <article key={n.title} className="info cut">
            <h3>{n.title}</h3>
            <p>{n.desc}</p>
          </article>
        ))}
      </div>
    </section>
  );
}
