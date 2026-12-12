# FreshScan — Sistem Deteksi Spektrum Kesegaran Makanan

Berbasis pengolahan citra dan indikator kimia antosianin. Foto makanan di dalam
wadah beserta **kertas indikator antosianin** dipindai; backend menemukan kertas
itu sendiri, mengukur warna nyata ROI, lalu mengklasifikasikan ke
**Skala Kesegaran 1 (tidak layak) sampai 5 (segar)**.

Proyek kampus FMIPA UGM. Stack: **React + Vite + Tailwind CSS v4 + Axios**
(frontend) dan **FastAPI + OpenCV + scikit-learn + joblib** (backend).

Alur scan dirancang seperti **scanner barcode kasir**: satu aksi = hasil langsung,
lalu langsung bisa memindai item berikutnya. Tidak ada langkah crop manual,
tombol "Analisis", atau dialog konfirmasi.

---

## Arsitektur

```
React (Vite + Tailwind + Axios)  --POST /api/scan-->  FastAPI
                                                       1. decode gambar (OpenCV, di memori)
                                      <--- JSON ----   2. deteksi kertas -> ROI dalam -> warna median
                                                       3. fitur (RGB/HSV/Lab) -> model .pkl -> skala 1-5
                                                       4. warna referensi dataset + ΔE + estimasi simpan
```

Kamera tetap hidup selama analisis. Pindaian baru membatalkan request lama
(`AbortController`) dan ada debounce ±400 ms.

## Struktur Folder

```
freshness-scanner/
├── backend/
│   ├── main.py                     # API FastAPI: /api/scan, /api/meta, /health
│   ├── ml/
│   │   ├── features.py             # satu sumber fitur (training + inference)
│   │   ├── locate.py               # locate_indicator(): deteksi otomatis kertas
│   │   ├── train.py                # training (python -m ml.train)
│   │   └── meta.py                 # skala, estimasi simpan, baca/tulis meta
│   ├── scripts/
│   │   ├── analyze_dataset.py      # analisis dataset (Fase 0)
│   │   └── build_samples.py        # bangun aset carousel ke frontend/public/samples
│   ├── reports/                    # dataset_report.md, confusion matrix, grafik
│   ├── tests/                      # pytest: test_color, test_features, test_scan
│   ├── model_kesegaran.pkl         # dibuat oleh ml.train
│   ├── model_meta.json             # metrik, warna referensi, estimasi simpan
│   ├── requirements.txt
│   └── dataset/                    # CSV + (opsional) gambar; TIDAK di-commit
├── frontend/
│   ├── index.html                  # skrip tema inline (anti-kedip)
│   ├── vite.config.js              # HTTPS opsional untuk uji dari HP
│   ├── public/samples/             # foto carousel + manifest.json
│   └── src/
│       ├── App.jsx, main.jsx, index.css   # token tema (§9)
│       ├── api/scanApi.js          # klien axios ke backend
│       ├── components/             # ScannerPage, ScanViewport, ResultPanel,
│       │                           # Carousel, HistoryPage, GuidePage,
│       │                           # SettingsPage, Navbar, Toast, Icon
│       ├── constants/scale.js      # warna & teks tiap skala
│       ├── hooks/                  # useSettings, useHistory, useTheme, useServerStatus
│       └── utils/                  # ekspor CSV riwayat, kualitas citra
├── .gitignore
└── README.md
```

> Struktur frontend memakai satu folder `components/` (setiap halaman adalah
> komponen), bukan pemisahan `pages/` + `features/`. Fungsinya sama; pemisahan
> lebih rinci belum dilakukan.

---

## Prasyarat

- **Python 3.12** (disarankan; OpenCV/scikit-learn kadang belum siap di 3.14).
- **Node.js 18+** (diuji pada Node 24).
- Kamera langsung (`getUserMedia`) hanya berjalan di **secure context**:
  `localhost` atau **HTTPS**. Lihat bagian "Uji dari HP".

---

## 1. Setup backend (Windows PowerShell)

```powershell
cd backend
py -m venv venv
venv\Scripts\Activate.ps1
pip install -r requirements.txt
```

Jika muncul "running scripts is disabled":
`Set-ExecutionPolicy -Scope CurrentUser -ExecutionPolicy RemoteSigned`

Linux / macOS / WSL:

```bash
cd backend
python3 -m venv venv
source venv/bin/activate
pip install -r requirements.txt
```

## 2. Latih model dari dataset

Dataset berupa **satu CSV tabular** (bukan kumpulan foto):
`backend/dataset/data/dataset_gabungan_ayam_sapi_cumi_ikan_udang_final.csv`.
Latih dari folder `backend`:

```powershell
python -m ml.train --dataset dataset
```

Opsi: `--output` (file `.pkl`), `--meta` (`model_meta.json`), `--features`
(`rgb` | `hsv` | `lab` | `all`). Tanpa opsi, skrip otomatis memilih set fitur
dan model terbaik dari validasi silang, lalu menyimpan `model_kesegaran.pkl`
dan `model_meta.json` (metrik, warna referensi per skala, estimasi simpan).

Untuk membangun ulang aset carousel contoh:

```powershell
python scripts/build_samples.py
```

Analisis ulang dataset (menghasilkan `reports/`):

```powershell
python scripts/analyze_dataset.py
```

## 3. Jalankan server

```powershell
uvicorn main:app --reload --host 0.0.0.0 --port 8000
```

- Status: <http://localhost:8000/health> (harus `"model_loaded": true`).
- Dokumentasi & uji upload: <http://localhost:8000/docs>.
- Info skala + metrik model: <http://localhost:8000/api/meta>.

`--host 0.0.0.0` diperlukan agar HP di jaringan lokal bisa mengaksesnya.

## 4. Jalankan frontend (terminal kedua)

```powershell
cd frontend
npm install
npm run dev
```

Buka <http://localhost:5173>. Backend harus sudah berjalan. URL backend diambil
dari `VITE_API_URL` (lihat `frontend/.env`, salin dari contoh di bawah bila perlu):

```
VITE_API_URL=http://localhost:8000
```

## 5. Uji dari HP lewat jaringan lokal

Kamera butuh HTTPS. Vite sudah menyediakan mode HTTPS dengan sertifikat
self-signed (`@vitejs/plugin-basic-ssl`):

```powershell
cd frontend
npm run dev:https
```

Langkah:

1. Cari IP laptop: `ipconfig` (lihat "IPv4 Address", mis. `192.168.1.10`).
2. Buka `https://192.168.1.10:5173` di HP (satu jaringan Wi-Fi). Terima
   peringatan sertifikat self-signed.
3. Arahkan URL backend ke IP laptop **di halaman Pengaturan** (field "URL backend",
   mis. `http://192.168.1.10:8000`), lalu tekan "Tes koneksi".
4. Tambahkan origin HTTPS frontend ke CORS backend. Set sebelum menjalankan uvicorn:

```powershell
$env:CORS_ORIGINS="https://192.168.1.10:5173,http://localhost:5173"
uvicorn main:app --reload --host 0.0.0.0 --port 8000
```

> Backend memakai HTTP; browser di HP hanya butuh HTTPS untuk **kameranya**,
> bukan untuk panggilan API.

## 6. Tes

```powershell
cd backend
python -m pytest
```

Frontend:

```powershell
cd frontend
npm run build
```

---

## API

Semua respons sukses memakai bentuk `{"success": true, "data": {...}}`, error
memakai `{"success": false, "error": {"code", "message"}}`.

### `POST /api/scan`

`multipart/form-data`: `file` (JPEG/PNG, maks 10 MB), opsional kotak panduan
kamera `hint_x/hint_y/hint_w/hint_h` (pecahan 0-1; `crop_*` lama tetap didukung),
dan `detect_paper` (`true`/`false`, default `true`). Foto diproses **di memori**,
tidak disimpan ke disk.

Field `data` (field lama tetap ada):

```json
{
  "skala": 5,
  "label": "Segar",
  "color_code": "#834667",
  "description": "...",
  "action_recommendation": "Aman dikonsumsi.",
  "hue_val": 327.5,
  "detected_color": { "hex": "#834667", "rgb": [131,70,103],
                      "hsv": { "h_deg": 327.5, "s_pct": 46.6, "v_pct": 51.4 },
                      "name": "merah muda" },
  "reference_color": { "hex": "#834667", "sumber": "dataset" },
  "delta_e": 2.1,
  "shelf_life": { "min_jam": 12, "median_jam": 75, "max_jam": 168,
                  "kategori": "Aman dikonsumsi (>24 jam)", "sumber": "dataset" },
  "roi_box": [0.42, 0.30, 0.18, 0.22],
  "roi_method": "auto",
  "quality": { "brightness": 0.51, "glare_ratio": 0.02, "warnings": [], "ok": true },
  "confidence": 0.93,
  "probabilities": { "1": 0.02, "3": 0.05, "5": 0.93 },
  "processing_ms": 42.7
}
```

- `color_code` = warna referensi dataset (bukan lagi placeholder).
- `roi_method`: `auto` (ditemukan otomatis) | `hint` (kotak panduan) | `fallback`.
- `detected_color` dihitung dari piksel ROI sebenarnya (median setelah membuang
  glare/bayangan), bukan dari tabel statis.

### `GET /api/meta`

`{ "scales": {…}, "model": { version, model_name, n_samples, metrics, caveats, … } }`
— label, deskripsi, warna referensi tiap skala, dan info model.

### `GET /health`

`{ "status": "ok", "model_loaded": true, "model_version": "…", "meta_version": "…" }`.

---

## Halaman

**Pindai · Riwayat · Panduan · Pengaturan.** Pengaturan disimpan di
`localStorage` (`freshscan-settings-v1`) dan diterapkan seketika: tema
(Terang/Gelap/Ikuti sistem), getar saat basi (+ tombol uji), getar/suara tiap
pindaian, kamera (depan/belakang, ukuran kotak panduan, flash), pindai otomatis
(default mati), ambang peringatan keyakinan (default 60%), simpan otomatis ke
riwayat, tampilkan carousel, kurangi animasi, URL backend + tes koneksi, ekspor
riwayat CSV, dan hapus riwayat.

---

## Catatan & keterbatasan (jujur)

Sumber lengkap: [dataset_report.md](file:///d:/Kiara/Projects/freshness-scanner/backend/reports/dataset_report.md).

- **Dataset = 1 CSV tabular, bukan foto asli.** Dari 775 baris, 300 baris
  kalibrasi buffer pH dibuang; **475 baris makanan** yang dipakai.
- **Model dilatih dari data asli**, model terpilih **Gradient Boosting**
  (set fitur `all`). Metrik **group-aware** (bukan cross-validation biasa):
  **accuracy 0.846, macro-F1 0.824, MAE skala 0.362, akurasi toleransi ±1 = 0.846**.
  Baseline kelas mayoritas 0.448. Angka LOO (0.926) **tidak dilaporkan** karena bocor.
- **Hanya 3 kelas** (Segar / Mulai Menurun / Basi). Skala **2 dan 4 tidak punya
  sampel**, jadi model tidak pernah memprediksinya (nilai warnanya diinterpolasi,
  ditandai `sumber: interpolasi`).
- **~88% baris makanan adalah interpolasi/replikasi**, bukan pengukuran asli.
  Kelas "Mulai Menurun" (skala 3) paling sulit dipisahkan dari "Basi" (skala 1)
  (recall skala 3 = 0.717) karena warnanya berhimpit.
- **Estimasi sisa masa simpan** (fitur "simpan lagi berapa lama") **diturunkan dari
  kelas hasil prediksi** (statistik CSV), **bukan pengukuran dari foto**;
  rentangnya lebar (skala 5: 12–168 jam).
- Pencahayaan, glare, dan jenis wadah sangat memengaruhi hasil. Hasil bersifat
  **estimasi**, bukan pengganti uji laboratorium.
- Getar tidak didukung **iOS Safari**; tersedia fallback banner status visual.
- 150 gambar sintetis di `dataset/1..5` hanya untuk menguji alur deteksi kertas,
  bukan untuk klaim akurasi.

### `.gitignore`

`venv/`, `.venv/`, `__pycache__/`, `node_modules/`, `dist/`, `.env`, dan
`backend/dataset/` tidak di-commit (dataset disimpan terpisah).
