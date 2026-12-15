# janganBasi! — Pemindai Kertas Indikator Antosianin

Aplikasi web (**React + FastAPI + OpenCV**) untuk membaca tingkat kesegaran pangan (skala **1–5**) dari **kertas indikator kimia antosianin** di ruang warna **CIELAB (D65)** menggunakan sudut hue monoton (`h°` terbuka / *unwrapped*) dan gerbang deteksi bertingkat agar wajah, kulit, meja, kardus, serta latar lain tidak memicu pemindaian.

> **Penting:** Sistem ini hanya membaca **indikasi warna kertas antosianin** yang terkalibrasi dari CSV, **bukan** pengenalan jenis produk pangan dan **bukan pengganti uji laboratorium**. Cek bau, tekstur, dan kondisi pangan sebelum dikonsumsi (*"janganBasi! Cek dulu sebelum dimakan"*).

---

## Dasar Riset & Prinsip Warna

1. **Mekanisme kimia:** Antosianin bergeser warna terhadap pH karena amina volatil basa (TVB-N, TMA, NH₃) dari pembusukan daging/seafood: merah pada pH 1–3 (kation flavilium) → ungu/violet pH 4–6 → kebiruan pH 6–8 → hijau pada pH ≥ 9 (Kossyvaki et al. 2022, *Polymers*, https://boa.unimib.it/retrieve/a8794656-9262-4e82-ba61-76e3aff7b6e4/Kossyvaki-2022-Polymers-VoR.pdf).
2. **Ketergantungan pigmen & matriks:** Arah dan rentang pergeseran warna berbeda antar sumber antosianin dan bahan pangan (mis. bunga telang pada udang: hue CIELAB 257° → 197°, https://doi.org/10.3390/foods15213959; kubis ungu, plum pada kertas selulosa, mawar). Karena itu tangga warna dikalibrasi per jenis kertas melalui `tools/calibrate.py` + CSV, bukan tangga universal tunggal.
3. **Pengukuran dari kamera ponsel:** Memakai ruang **CIELAB D65** (bukan RGB mentah atau HSV 0–179 linear yang membelah warna merah di 0/179) dan koreksi **white balance von Kries** dari cincin netral di sekitar kertas untuk meredam variasi antar-perangkat dan pencahayaan (US 9,787,815; US 9,445,749; PMC5539506; https://link.springer.com/article/10.1007/s00216-025-06021-9).
4. **Pemisahan kulit/wajah:** Kulit manusia (Monk 1–10) memiliki chroma rendah (`C*` 4–28) dibanding palet indikator (`C*` 35–102), digabungkan dengan veto kulit YCrCb (`Cr 133–173, Cb 77–127`) dan detektor wajah Haar (`haarcascade_frontalface_default.xml`).

---

## Arsitektur Sistem

```
freshness-scanner/
├── backend/
│   ├── main.py                # FastAPI: /health, /api/calibration, /api/scan
│   ├── indicator_gate.py      # Gerbang Tahap B (CIELAB, segmentasi, WB, veto kulit/wajah, ArUco)
│   ├── calibration.json       # Tabel tangga warna, batas kelas, & ambang gerbang (dari CSV)
│   ├── v9_reference.npz       # Referensi domain/klasifikasi yang dibangun dari dataset v9
│   ├── data/
│   │   └── dataset_gabungan_ayam_sapi_cumi_ikan_udang_upgraded_v9.csv
│   ├── predict.py             # CLI prediksi 1 foto via IndicatorGate
│   ├── requirements.txt       # Dependensi ter-pin (==)
│   ├── requirements-dev.txt
│   └── tests/                 # pytest: gerbang CIELAB, API, ArUco, parity JS<->Python, fixtures/
├── frontend/
│   ├── index.html
│   └── src/
│       ├── App.jsx            # 5 tab: Beranda, Scan, Riwayat, Tutorial, Settings
│       ├── api/scanApi.js     # Klien /health, /api/calibration, /api/scan
│       ├── constants/scale.js # Pemetaan emoji & keamanan (§2.6)
│       ├── utils/imageQuality.js # CIELAB D65 (parity Python), Tahap F, median 5 frame, thumb 192 px
│       └── components/        # Bar, HomePage, ScanPage, CameraCapture, ResultCard, HistPage, TutorialPage, SettingsPage, Toast
├── tools/
│   ├── calibrate.py           # Kalibrasi CSV -> backend/calibration.json (+ LOO & isotonic TVB-N)
│   ├── build_domain_reference.py # Bangun referensi model .npz dari dataset terbaru
│   └── make_marker_sheet.py   # Generator lembar penanda cetak ArUco A4 (PNG + PDF 100%)
└── assets/                    # marker_sheet_a4.png & marker_sheet_a4.pdf
```

---

## Kalibrasi CSV → `backend/calibration.json`

Kalibrasi default memakai `backend/data/dataset_gabungan_ayam_sapi_cumi_ikan_udang_upgraded_v9.csv`. Untuk memperbarui kalibrasi setelah dataset itu diganti:

```powershell
backend\.venv\Scripts\python.exe tools\calibrate.py
backend\.venv\Scripts\python.exe tools\build_domain_reference.py
```

Skrip ini membuang pencilan (`> 3 × MAD`), menghitung median `L* a* b* C* h°`, mengoptimalkan batas kelas di ruang `u`, melaporkan akurasi *leave-one-out*, matriks konfusi, jarak `ΔE*ab` antar kelas bersebelahan, regresi isotonik `u → TVB-N` (bila ada), serta tabel `sisa_waktu_jam` bila CSV memuat kolom waktu dan suhu simpan. Jika chroma CSV di bawah ambang atau ada kelas yang hilang, bagian terkait otomatis ditandai `source: "default-literature"`.

---

## Mode Penanda Cetak ArUco (`REQUIRE_MARKER`, Opsional)

Gerbang warna murni memiliki keterbatasan fisik: objek persegi berwarna jenuh yang kebetulan berada pada tangga warna (mis. sampul buku biru) tidak dapat dibedakan hanya dari warnanya. Untuk demo atau pengujian terkontrol, aktifkan penanda cetak **ArUco `DICT_4X4_50`** (ID 0–3) dengan cincin putih 4 mm:

1. Cetak `assets/marker_sheet_a4.pdf` pada skala **100%** (atau buat ulang dengan `python tools/make_marker_sheet.py`).
2. Potong jendela tengah `24 × 24 mm` dan pasang kertas indikator di belakangnya.
3. Jalankan backend dengan `REQUIRE_MARKER=true`:
   ```powershell
   $env:REQUIRE_MARKER="true"
   uvicorn main:app --host 0.0.0.0 --port 8000
   ```
Saat aktif (`default: false`), backend hanya menerima frame jika 4 penanda ArUco terdeteksi, meluruskan perspektif (`warpPerspective`), dan melakukan white balance dari cincin putih 4 mm.

---

## Cara Menjalankan & Menguji

### Backend
```powershell
cd backend
.\.venv\Scripts\Activate.ps1
pip install -r requirements-dev.txt
uvicorn main:app --reload --host 0.0.0.0 --port 8000
```

### Frontend
```powershell
cd frontend
npm install
npm run dev
```

### Pengujian Otomatis
```powershell
# Backend: gerbang CIELAB, API, ArUco, & parity JS <-> Python
backend\.venv\Scripts\python.exe -m pytest backend\tests -q

# Frontend: unit & komponen (Vitest) + build produksi
cd frontend
npm test
npm run build
```

---

## Batasan yang Masih Ada

- **Objek persegi berwarna jenuh (`REQUIRE_MARKER=false`):** Benda persegi dengan warna homogen di rentang tangga (mis. kartu biru/hijau) dapat lolos gerbang warna murni; gunakan `REQUIRE_MARKER=true` untuk penolakan 100%.
- **Cahaya redup & kilau ekstrem:** Pencahayaan di bawah `L* < 30` ditolak (`too_dark`), dan pantulan lampu berlebih ditolak (`glare`).
- **Variasi kamera antar-ponsel:** Tanpa penanda/cincin netral yang terlihat, koreksi white balance dinonaktifkan (`wb_ok: false`) dan keyakinan diturunkan.
- **Berlaku hanya untuk pigmen terkalibrasi:** Tangga warna pada `calibration.json` hanya berlaku untuk pigmen/kertas yang dipakai pada kalibrasi (atau palet literatur bawaan bila ditandai `default-literature`).
