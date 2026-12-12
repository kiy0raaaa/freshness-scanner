// src/components/TutorialPage.jsx
// Halaman Tutorial: langkah memakai kertas indikator antosianin & catatan pembacaan warna.

const STEPS = [
  {
    title: "1. Buka Scan",
    desc: "Tekan menu Scan, lalu izinkan akses kamera bila diminta. Kertas indikator antosianin harus sudah berubah warna setelah kontak dengan sampel.",
  },
  {
    title: "2. Arahkan kamera",
    desc: "Posisikan kertas di dalam kotak pemindai hingga memenuhi area bidik. Pemindaian otomatis dapat diaktifkan dari Settings.",
  },
  {
    title: "3. Baca hasil",
    desc: "Skala 1-5, warna kertas terukur, dan warna referensi dataset ditampilkan. Nama sampel bisa langsung diisi lalu hasilnya tersimpan di Riwayat.",
  },
];

const NOTES = [
  {
    title: "Cahaya netral",
    desc: "Hindari cahaya berwarna (lampu kuning pekat) karena dapat menggeser hue kertas indikator.",
  },
  {
    title: "Area kertas saja",
    desc: "Pastikan ROI hanya berisi kertas. Latar selain kertas (mis. meja) bisa menurunkan keyakinan model.",
  },
  {
    title: "Satu kertas satu sampel",
    desc: "Gunakan kertas baru untuk setiap sampel agar warna tidak tercampur dari pengukuran sebelumnya.",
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
