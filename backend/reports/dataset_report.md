# Laporan Dataset — Fase 0

Dokumen ini merangkum temuan Fase 0 (mempelajari dataset) untuk revamp FreshScan.
Semua angka di bawah dihasilkan oleh satu skrip yang dapat dijalankan ulang:

```powershell
# dari folder backend
wsl -e bash -lc "cd /mnt/d/Kiara/Projects/freshness-scanner/backend && ./venv/bin/python scripts/analyze_dataset.py"
```

Keluaran skrip: [dataset_stats.json](file:///d:/Kiara/Projects/freshness-scanner/backend/reports/dataset_stats.json),
[ref_colors.png](file:///d:/Kiara/Projects/freshness-scanner/backend/reports/ref_colors.png),
[hue_distribution.png](file:///d:/Kiara/Projects/freshness-scanner/backend/reports/hue_distribution.png),
[feature_scatter.png](file:///d:/Kiara/Projects/freshness-scanner/backend/reports/feature_scatter.png).

---

## 1. Apa isi dataset ini (temuan jujur)

Dataset yang tersedia **bukan kumpulan foto asli**. Isinya:

| Berkas | Isi | Catatan |
| --- | --- | --- |
| `backend/dataset/data/dataset_gabungan_ayam_sapi_cumi_ikan_udang_final.csv` | 775 baris, 34 kolom | Data **tabular** (angka), bukan gambar |
| `backend/dataset/1` … `backend/dataset/5` | 150 gambar `sintetis_*.jpg`, 240×240 | Dibuat `make_synthetic_dataset.py`; berkas itu sendiri menyatakan **"BUKAN untuk hasil penelitian"** |

Konsekuensi langsung:

- **Langkah "buka-lihat foto per skala" dan "contact sheet" tidak dapat dijalankan**, karena tidak ada foto asli. Yang ada hanya 150 gambar sintetis (5 folder × 30, warna buatan, 0 duplikat hash) yang tujuannya hanya untuk menguji alur.
- Semua analisis warna di bawah diambil dari **kolom R/G/B pada CSV**, bukan dari piksel foto.
- Pengujian `locate_indicator` (deteksi kertas, bagian 5.1) **ditunda ke Fase 1** dan hanya bisa dicoba pada gambar sintetis.

Keputusan pengguna: **gunakan CSV sebagai dataset**.

---

## 2. Struktur & kolom

Kolom CSV:

```
sample_id, domain_dataset, jenis_makanan, sumber_data, suhu_c, waktu_jam,
pH_referensi, TVBN_mg_100g, R, G, B, L_star, a_star, b_star,
H_deg, H_norm, S_norm, V_norm,
dR, dG, dB, dL, da, db, dH_deg, delta_E, sensitivitas_S_pct,
label_kesegaran, kode_kelas, batas_basi_jam, sisa_masa_simpan_jam,
persentase_masa_simpan, kategori_rekomendasi_simpan, rekomendasi_tindakan
```

Artinya CSV sudah menyediakan warna (RGB + Lab + HSV) dan label sekaligus, jadi Fase 1 tidak perlu mengekstraksi fitur dari gambar untuk *training* — cukup dari CSV. Ekstraksi dari foto hanya diperlukan saat **prediksi** (foto baru dari pengguna).

### Label (`kode_kelas`)

| `kode_kelas` | `label_kesegaran` | Jumlah (semua baris) |
| --- | --- | --- |
| 0 | Segar | 363 |
| 1 | Mulai Menurun | 166 |
| 2 | Basi | 246 |

Hanya **3 kelas**. UI spec baru memakai skala 1–5. Pemetaan sementara di skrip: `{"0": 5, "1": 3, "2": 1}` — **menunggu konfirmasi pengguna** (lihat §7).

### Jenis makanan & sumber data

| `jenis_makanan` | baris | | `sumber_data` | baris |
| --- | --- | --- | --- | --- |
| non_makanan | 300 | | interpolasi_replikasi | 420 |
| ayam | 150 | | kalibrasi_buffer_sintetis | 300 |
| sapi | 140 | | eksperimen_jurnal | 55 |
| ikan | 120 | | | |
| cumi | 40 | | | |
| udang | 25 | | | |

---

## 3. Pembersihan: 300 baris bukan makanan

300 baris pertama (`jenis_makanan = non_makanan`, `domain_dataset = kalibrasi_buffer_pH`) adalah **kalibrasi buffer pH**, bukan sampel pangan. Label kelasnya (0/1/2) **tidak berkaitan dengan kesegaran makanan** (`rekomendasi_tindakan` = "Data kalibrasi larutan buffer pH (bukan sampel pangan)").

**300 baris ini dikeluarkan dari analisis/training.** Sisa **475 baris makanan**.

---

## 4. Ketidakseimbangan & duplikat (475 baris makanan)

- Kelas 0 (Segar) 213 · Kelas 1 (Mulai Menurun) 106 · Kelas 2 (Basi) 156
- Rasio kelas terbesar/terkecil: **2.01**
- Baris kembar (signature `R,G,B,kode_kelas` identik): **7 dari 475**
- **`eksperimen_jurnal` hanya 55 baris (11.6%)**; sisanya (420 baris) adalah `interpolasi_replikasi`.

Perbandingan sumber data vs nyata:

| `sumber_data` | kelas 0 | kelas 1 | kelas 2 |
| --- | --- | --- | --- |
| eksperimen_jurnal (nyata) | 26 | 12 | 17 |
| interpolasi_replikasi | 187 | 94 | 139 |

Artinya **~88% data "makanan" adalah hasil interpolasi/replikasi**, bukan pengukuran asli. Ini penting: baris interpolasi berasal dari sampel yang sama dengan baris nyata, sehingga dapat "bocor" saat evaluasi (lihat §6).

---

## 5. Warna referensi per skala

Median tiap kanal warna (baris makanan), dihitung dengan statistik sirkular untuk hue:

| Kelas | Skala | Label | n | Hex | RGB | HSV | Lab (L,a,b) | Hue (sirkular) |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 0 | 5 | Segar | 213 | `#834667` | 131,70,103 | 328°, S 46.7%, V 51.4% | 38.0, 31.0, -8.0 | 254.8° |
| 1 | 3 | Mulai Menurun | 106 | `#A3B6BD` | 163,182,189 | 196°, S 13.7%, V 74.1% | 72.9, -5.0, -6.0 | 203.0° |
| 2 | 1 | Basi | 156 | `#9BBEC2` | 155,190,194 | 188°, S 20.0%, V 76.1% | 74.5, -10.0, -6.0 | 161.7° |

Pembanding (hanya 55 baris `eksperimen_jurnal`):

| Kelas | n | Hex | RGB |
| --- | --- | --- | --- |
| 0 | 26 | `#90748C` | 144,116,140 |
| 1 | 12 | `#A2B6B7` | 162,182,183 |
| 2 | 17 | `#9CBFB4` | 156,191,180 |

**Catatan penting:** kelas 0 (skala 5, Segar) berwarna **ungu-merah tua** (`#834667`), sedangkan kelas 1 dan 2 keduanya **abu-biru pucat** yang sangat mirip (`#A3B6BD` vs `#9BBEC2`, ΔH ≈ 11°). Warna ini adalah **warna indikator antosianin yang terdeteksi**, bukan warna "tampilan skala" di UI. UI tetap memakai token skala dari spec (§9).

→ Kandidat `REFERENCE_COLORS` (bagian 5.1) akan diisi dari tabel ini, tapi **belum final** sampai pemetaan kelas→skala dikonfirmasi (§7).

---

## 6. Sebaran & separabilitas warna

Sebaran hue per kelas (derajat):

| Kelas | min | p25 | median | p75 | max | S median | V median | a* | b* |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 0 (Segar) | 0 | 196 | 228 | 275 | 356 | 0.167 | 0.514 | 2.9 | -7.1 |
| 1 (Mulai Menurun) | 6 | 178 | 203 | 221 | 354 | 0.198 | 0.757 | -3.1 | -7.4 |
| 2 (Basi) | 15 | 70 | 192 | 198 | 300 | 0.224 | 0.788 | -7.5 | -5.5 |

- **Kelas 1 vs kelas 2 tumpang tindih** (hue median 203° vs 192°, hanya beda ~11°).
- **Kelas 0 terpisah jelas** dari keduanya dan punya sebaran hue lebar (hue mentah 0–356°, tidak melingkar rapi).
- Nilai saturasi umumnya rendah (S ≈ 0.17–0.22), yaitu warna indikator cenderung **pucat/desaturasi**.

Indikator kuat lain yang **tidak bisa dilihat dari foto** (hanya ada di CSV):

| Kolom | Kelas 0 | Kelas 1 | Kelas 2 |
| --- | --- | --- | --- |
| TVBN (mg/100g) | 10.5 | 18.1 | 32.2 |
| waktu_jam | 18.0 | 30.0 | 55.5 |
| persentase_masa_simpan | 72.5 | 28.6 | 0.0 |

### Separabilitas kNN(k=5)

**Leave-one-out biasa (optimistis — ada kebocoran):**

| Fitur | Akurasi | recall k0 | k1 | k2 |
| --- | --- | --- | --- | --- |
| HSV | 0.914 | 0.93 | 0.92 | 0.88 |
| Lab (a*,b*) | 0.916 | 0.95 | 0.83 | 0.92 |
| RGB | 0.949 | 0.96 | 0.92 | 0.96 |
| HSV+Lab | 0.924 | 0.94 | 0.92 | 0.90 |

Baseline kelas mayoritas: **0.448**.

**Group-aware (`LeaveOneGroupOut`, kelompok = `jenis_makanan|suhu|waktu`) — realistis:**

| Fitur | Akurasi | recall k0 | k1 | k2 |
| --- | --- | --- | --- | --- |
| HSV | 0.815 | 0.89 | 0.65 | 0.82 |
| Lab (a*,b*) | 0.773 | 0.84 | 0.51 | 0.86 |
| RGB | 0.842 | 0.91 | 0.63 | 0.89 |
| HSV+Lab | 0.794 | 0.87 | 0.58 | 0.84 |

- 112 kelompok; **semua** kelompok berisi >1 baris (min 3, median 5, maks 10) — menguatkan bahwa baris **interpolasi/replika** memang berkelompok.
- Setelah grup dipisahkan, akurasi turun ke **77–84%**. Jadi angka LOO 91–95% **memang bocor** dan tidak boleh dilaporkan sebagai hasil.
- **Kelas 1 (Mulai Menurun) paling sulit** (recall 0.51–0.65) karena berhimpit dengan kelas 2.
- RGB sedikit terbaik, tapi perbedaannya kecil dan tidak layak dijadikan klaim kuat.

**Evaluasi silang (latih: baris interpolasi, uji: 55 baris eksperimen nyata):** akurasi **0.982** untuk semua set fitur. Angka ini **sangat tinggi dan meragukan** — kemungkinan baris interpolasi dibangkitkan *dari* baris nyata sehingga titik uji praktis ada di dalam data latih. **Jangan dipakai sebagai klaim performa.**

**Kesimpulan jujur:** warna saja **tidak cukup** memisahkan "Mulai Menurun" dari "Basi". Ini keterbatasan dataset, bukan sekadar pilihan model.

---

## 6b. Estimasi sisa masa simpan (untuk fitur "estimasi simpan")

CSV ternyata sudah memuat estimasi masa simpan per baris. Setelah dibersihkan (475 baris makanan):

| Kelas | Skala | n | sisa_jam min–median–maks | `kategori_rekomendasi_simpan` |
| --- | --- | --- | --- | --- |
| 0 Segar | 5 | 213 | 12 – **75** – 168 | >24 Jam: 180 · 6–24 Jam: 33 |
| 1 Mulai Menurun | 3 | 106 | 3 – **15** – 72 | 6–24 Jam: 50 · ≤6 Jam: 31 · >24 Jam: 25 |
| 2 Basi | 1 | 156 | 0 – **0** – 0 | 0 Jam: 156 |

Rencana pemakaian di UI/API (Fase 1): hasil `/api/scan` menampilkan **estimasi rentang sisa masa simpan** yang diturunkan dari kelas hasil prediksi:

- skala 5 → "±75 jam (12–168 jam) — aman beberapa hari"
- skala 3 → "±15 jam (3–72 jam) — segera konsumsi"
- skala 1 → "0 jam — jangan dikonsumsi"

**Peringatan jujur:** angka ini **bukan hasil pengukuran dari foto**, melainkan rentang statistik kelas pada CSV. Foto hanya menentukan kelas; rentangnya lebar (kelas 5: 12–168 jam). Karena itu UI harus menampilkan bentuk **rentang/estimasi** + catatan, bukan angka presisi.

---

## 7. Keputusan yang sudah ditetapkan

1. **Pemetaan `kode_kelas` → skala:** `0→5 (Segar)`, `1→3 (Mulai Menurun)`, `2→1 (Basi)`. **Disetujui pengguna.**
2. **Data latih Fase 1:** **semua 475 baris makanan**. Akurasi dilaporkan dengan angka group-aware (77–84%), bukan LOO yang bocor.
3. **Fitur tambahan (permintaan pengguna) "estimasi simpan lagi berapa lama"** — diturunkan dari kelas hasil prediksi (lihat §6b), ditampilkan sebagai rentang + catatan.
4. **Skala 2 dan 4 tidak punya data.** Model tidak akan pernah memprediksi 2/4; UI tetap punya definisi teks untuk keduanya (legenda/riwayat) meski model tak menghasilkannya.

---

## 8. Kesimpulan & rekomendasi untuk Fase 1

- Dataset = **1 CSV tabular** (475 baris makanan setelah membersihkan 300 baris kalibrasi). **Tanpa foto asli.**
- Warna indikator hanya memisahkan kelas 0 (Segar) dengan baik; kelas 1 & 2 berhimpit (**akurasi realistis 77–84%, bukan 91–95%**).
- Karena itu, laporan/training Fase 1 harus: (a) tidak mengarang metrik, (b) melaporkan akurasi group-aware sebagai angka jujur, (c) menyebut keterbatasan ini secara eksplisit di README dan UI.
- Warna referensi per skala (median kanal, dengan pemetaan §7) akan disimpan di `model_meta.json` (bagian 5.1) saat Fase 1.
- **Fitur estimasi sisa masa simpan** akan ditambahkan ke keluaran `/api/scan` sebagai rentang per kelas (lihat §6b), dengan catatan bahwa itu turunan statistik kelas, bukan pengukuran.

---

## 9. Evaluasi deteksi kertas `locate_indicator` (5.1)

Karena dataset **tidak berisi foto asli**, evaluasi deteksi kertas hanya dapat
dijalankan pada **150 gambar sintetis** (`dataset/1..5/sintetis_*.jpg`, 240×240)
— gambar uji alur, bukan bukti performa lapangan.

Hasil (mode `auto`, tanpa `hint`):

| Skala | Berhasil | Total |
| --- | --- | --- |
| 1 | 30 | 30 |
| 2 | 30 | 30 |
| 3 | 30 | 30 |
| 4 | 30 | 30 |
| 5 | 30 | 30 |
| **Total** | **150** | **150** |

- **Tingkat keberhasilan: 150/150 = 1.000 (100%)**; tidak ada `fallback`.
- Skor kandidat: min 0.184 · median 0.194 · maks 0.215.
- Contact sheet dengan kotak `roi_box` (hijau = terdeteksi): [paper_detection.png](file:///d:/Kiara/Projects/freshness-scanner/backend/reports/paper_detection.png).
- **Tidak ada kasus gagal**, jadi daftar "20 kasus gagal terburuk" kosong.

**Peringatan jujur:** angka 100% ini **tidak boleh** dianggap mewakili foto
nyata. Latar sintetis polos dan kertas buatan sangat mudah disegmentasi. Pada
foto asli (wadah, plastik, glare, cahaya tidak rata) tingkat keberhasilan
diperkirakan jauh lebih rendah dan **belum terukur** — perlu dataset foto nyata.
Deteksi pada foto uji nyata masih menjadi keterbatasan terbuka.
