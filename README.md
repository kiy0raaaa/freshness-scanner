# FreshScan — Sistem Deteksi Spektrum Kesegaran Makanan

Aplikasi web penuh (React + FastAPI + OpenCV + scikit-learn) untuk mendeteksi tingkat kesegaran makanan menggunakan **kertas indikator kimia antosianin**. Foto wadah makanan beserta kertas indikator di dalamnya dianalisis dalam ruang warna HSV untuk memprediksi Skala Kesegaran **1 (Tidak Layak Konsumsi)** sampai **5 (Segar)**.

---

## Fitur Utama

1. **Pindai Sekali Klik (Ala Scanner Kasir)**
   - Kamera belakang langsung terbuka dengan **kotak pemindai** di tengah.
   - Satu klik pada tombol **Pindai Sekarang** (atau ketuk layar kamera / tekan `Spasi`) langsung mengirim crop kotak, menampilkan hasil, menggantikan hasil sebelumnya, dan otomatis tersimpan ke Riwayat.
   - Mode **Pindai Otomatis** opsional (di Pengaturan): memindai otomatis ketika kertas indikator stabil ~1 detik dengan jeda 2,5 detik.
   - Pengukur warna terdeteksi sebenarnya (`detected_color`) bersampingan dengan warna referensi kelas hasil pelatihan dataset (`reference_color`), plus peringatan otomatis bila kertas tidak terdeteksi di dalam kotak.
2. **Carousel Contoh Skala Kesegaran**
   - Memutar otomatis tiap 4 detik, berhenti saat di-hover/fokus/tab disembunyikan, dan menghormati pengaturan `prefers-reduced-motion`.
3. **Pelatihan Ulang Model Langsung dari Web (Tab Dataset)**
   - Unggah banyak foto per skala (drag-and-drop), deteksi kotak otomatis + koreksi kotak manual, impor folder `dataset/1..5/`.
   - Bandingkan Random Forest vs k-NN berdasarkan **macro-F1 cross-validation**, simpan versi model (`models/model_<timestamp>/`) + profil warna kelas (`class_profiles.json`), dan **hot reload** atomik tanpa restart server (plus rollback ke versi sebelumnya / `baseline`).
4. **Riwayat & Pengaturan Lengkap**
   - Detail riwayat (warna terukur, keyakinan, edit nama sampel inline, koreksi label ke Dataset), ekspor CSV.
   - Tema Terang / Gelap / Ikuti Sistem (desain datar tanpa gradien), getar saat basi, suara bip, ukuran viewfinder, dan uji koneksi server.

---

## Arsitektur & Struktur Folder

```
freshness-scanner/
├── backend/
│   ├── main.py                    # REST API FastAPI (scan, dataset, training, hot reload)
│   ├── model_manager.py           # Pengelola snapshot model atomik & class_profiles
│   ├── dataset_manager.py         # Pengelola folder dataset/1..5/, meta.json & thumbnail <=640px
│   ├── preprocessing.py           # Pipeline tunggal crop -> ROI -> HSV -> fitur & warna
│   ├── train_model.py             # Training RF vs k-NN (CV macro-F1 + augmentasi aman Hue)
│   ├── predict.py                 # CLI prediksi 1 foto lewat terminal
│   ├── make_synthetic_dataset.py  # Generator dataset sintetis (hanya untuk tes alur)
│   ├── model_kesegaran.pkl        # Model bawaan (baseline)
│   ├── requirements.txt
│   ├── requirements-dev.txt       # pytest + httpx
│   ├── tests/                     # Pengujian otomatis backend
│   ├── dataset/                   # Foto per skala 1..5/ & meta.json (tidak di-commit)
│   └── models/                    # Versi model terlatih & active.json (tidak di-commit)
└── frontend/
    ├── index.html                 # Skrip anti-FOUC tema & reduce-motion
    ├── vite.config.js             # Vite + React + Tailwind CSS v4
    ├── .env.example
    └── src/
        ├── App.jsx
        ├── api/scanApi.js         # Client REST API
        ├── constants/scale.js
        ├── hooks/                 # useSettings, useHistory, useServerStatus
        ├── utils/                 # imageQuality (kompresi sRGB <=1600px), feedback, exportCsv
        └── components/            # CameraCapture, ScannerCard, ResultCard, CarouselSection,
                                   # DatasetPage, HistoryPage, SettingsPage, GuidePage,
                                   # CropSelector, Navbar, Toast, Icon
```

---

## Cara Menjalankan

Prasyarat: **Python 3.11 atau 3.12** dan **Node.js 18+**.
> **Penting:** jalankan backend dengan `uvicorn main:app` (satu titik dua) dan buka frontend lewat `npm run dev` (bukan Live Server VS Code).

### 1A. Backend — Windows PowerShell

```powershell
cd backend
py -m venv venv
.\venv\Scripts\Activate.ps1
pip install -r requirements.txt
uvicorn main:app --reload --host 0.0.0.0 --port 8000
```

Jika PowerShell menolak aktivasi virtualenv karena policy skrip:
```powershell
Set-ExecutionPolicy -Scope CurrentUser -ExecutionPolicy RemoteSigned
```

### 1B. Backend — Linux / macOS / WSL

```bash
cd backend
python3 -m venv venv
source venv/bin/activate
pip install -r requirements.txt
uvicorn main:app --reload --host 0.0.0.0 --port 8000
```

> **Catatan WSL:** Jika frontend dibuka di browser Windows sementara backend berjalan di WSL, umumnya `http://localhost:8000` dapat diakses langsung. Jika tidak tersambung, cek IP WSL (`hostname -I`) lalu isi di tab **Pengaturan → URL Server API** dan tambahkan origin ke `CORS_ORIGINS`.

Cek backend: buka `http://localhost:8000/health` (harus `"model_loaded": true`) atau dokumentasi interaktif di `http://localhost:8000/docs`.

---

### 2. Frontend (Terminal Kedua)

```bash
cd frontend
cp .env.example .env    # Di PowerShell: copy .env.example .env
npm install
npm run dev
```

Buka `http://localhost:5173`.

---

### 3. Mengakses Kamera Langsung dari HP (HTTPS)

Browser HP mewajibkan **HTTPS** agar kamera langsung (`getUserMedia`) diizinkan saat diakses lewat IP jaringan lokal laptop (misalnya `192.168.1.10`). Ada dua cara:

1. **Opsi A — `@vitejs/plugin-basic-ssl` (HTTPS Lokal):**
   ```bash
   cd frontend
   npm install -D @vitejs/plugin-basic-ssl
   ```
   Tambahkan `basicSsl()` di `frontend/vite.config.js` dan jalankan `npm run dev -- --host`. Lalu di browser laptop/HP atur `CORS_ORIGINS` backend agar mengizinkan `https://<IP-LAPTOP>:5173`, atau gunakan reverse proxy/tunnel.
2. **Opsi B — Tunnel HTTPS (disarankan agar sertifikat tepercaya):**
   Gunakan Cloudflare Tunnel (`cloudflared tunnel --url http://localhost:5173`) atau ngrok untuk mendapatkan URL `https://...` yang otomatis tepercaya oleh Chrome Android dan Safari iOS.
3. **Fallback Tanpa HTTPS:**
   Bila halaman tetap dibuka lewat HTTP non-localhost, aplikasi otomatis menyediakan tombol **Ambil Foto & Pindai** (`<input capture="environment">`) yang memakai aplikasi kamera bawaan HP dan langsung menganalisis setelah foto diambil.

---

## Ringkasan API Backend

- `GET /health` → `{ status, model_loaded, model_version }`
- `POST /api/scan` (`file`, opsional `crop_x/y/w/h`, `auto_detect`) → mengembalikan `skala`, `label`, `color_code`, `detected_color {hex, rgb, hsv, name}`, `reference_color`, `action_recommendation`, `confidence`, `probabilities`, `quality`, `paper_found`, `paper_box`, `model_version`, `processing_ms`.
- `GET /api/dataset/stats`, `GET /api/dataset/images`, `GET /api/dataset/samples`, `GET /api/dataset/thumb/{scale}/{filename}`
- `POST /api/dataset/upload`, `POST /api/dataset/import-folder`, `PATCH /api/dataset/{scale}/{filename}/crop`, `DELETE /api/dataset/{scale}/{filename}`
- `POST /api/train`, `GET /api/train/status/{job_id}`
- `GET /api/models`, `POST /api/models/{version}/activate`

---

## Pengujian Otomatis

```powershell
# Backend (dari folder backend, venv aktif)
pip install -r requirements-dev.txt
pytest tests/ -v

# Frontend (dari folder frontend)
npm test
npm run build
```

---

## Catatan Akademis

- Pengukuran warna menggunakan **Hue sirkular** (skala OpenCV `0–179`), serta rata-rata Saturation & Value dari ROI tengah (`ROI_RATIO` default `0.5`).
- Augmentasi pelatihan ulang hanya memvariasikan kecerahan, kontras, blur, dan noise — **tidak menggeser Hue** agar label kimia tidak rusak, dan diterapkan setelah pemisahan latih/uji.
- Skrip `make_synthetic_dataset.py` hanya untuk memverifikasi alur teknis sistem dan **bukan data penelitian**. Hasil estimasi visual bukan pengganti uji laboratorium.
