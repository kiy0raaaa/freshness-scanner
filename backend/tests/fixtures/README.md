# Fixture Foto Nyata untuk Uji Penerimaan (§7)

Taruh foto nyata kamera ponsel di sini sebelum pengujian lapangan:

- `positive/`: Foto kertas indikator antosianin pada makanan (ayam, sapi, ikan, udang, cumi) untuk tiap skala 1–5 pada berbagai ponsel dan kondisi pencahayaan.
  - Penamaan yang disarankan: `skala5_ayam_terang.jpg`, `skala3_udang_hangat.jpg`, dst.
- `negative/`: Foto non-indikator yang **harus ditolak** (`accepted=false`, tidak masuk riwayat):
  - wajah / selfie (`wajah_*.jpg`)
  - tangan / kulit / kuku (`tangan_*.jpg`, `kulit_*.jpg`)
  - meja kayu, kardus, dinding, baju berwarna, layar monitor (`meja_*.jpg`, `kardus_*.jpg`, `dinding_*.jpg`, `baju_*.jpg`)

> Catatan: Pengujian otomatis di `backend/tests/` menjalankan seluruh set sintetis & kontrak API, serta otomatis memvalidasi foto di `positive/` dan `negative/` jika berkas tersedia.
