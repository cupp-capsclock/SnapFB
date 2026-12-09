<div align="center">

<img src="public/icons/icon-512.png" alt="Logo SnapFB" width="120" height="120" />

# SnapFB

**Download video Facebook HD & MP3 — cepat, gratis, tanpa akun.**

Unduh video (MP4 HD) dan ekstrak audio (MP3) langsung dari browser, dengan tampilan modern, responsif, dan mode gelap/terang.

![Node.js](https://img.shields.io/badge/Node.js-18+-339933?logo=nodedotjs&logoColor=white)
![Express](https://img.shields.io/badge/Express-4-000000?logo=express&logoColor=white)
![Tailwind CSS](https://img.shields.io/badge/Tailwind_CSS-06B6D4?logo=tailwindcss&logoColor=white)
![PWA](https://img.shields.io/badge/PWA-ready-5A0FC8?logo=pwa&logoColor=white)
![Vercel](https://img.shields.io/badge/Deployed_on-Vercel-000000?logo=vercel&logoColor=white)
![License](https://img.shields.io/badge/License-All_Rights_Reserved-red)

[Fitur](#-fitur) · [Cara Pakai](#-cara-menggunakan) · [Tech Stack](#-tech-stack) · [Keamanan](#-keamanan--etika) · [Lisensi](#-lisensi) · [Pembuat](#-pembuat)

</div>

---

> [!IMPORTANT]
> SnapFB **tidak berafiliasi dengan Meta Platforms, Inc. / Facebook.** Unduh hanya konten milikmu atau yang sudah mendapat izin pemiliknya.

## ✨ Fitur

<table>
<tr>
<td width="50%" valign="top">

### Unduhan
- **Video HD** — format MP4.
- **Ekstraksi audio** — simpan sebagai MP3.
- **Preview** — cover dan judul sebelum mengunduh.
- **Riwayat unduhan** — akses cepat ke link sebelumnya.

</td>
<td width="50%" valign="top">

### Pengalaman Pengguna
- **Tempel dari clipboard** dengan satu klik.
- **Validasi URL** Facebook / fb.watch langsung di sisi klien.
- **Mode gelap/terang** dengan tampilan glassmorphism.
- **Responsif** untuk ponsel, tablet, dan desktop.
- **PWA** — dapat dipasang ke layar utama.

</td>
</tr>
</table>

**Stabil by design** — rate limiting bawaan pada endpoint API menjaga layanan tetap andal.

## 📖 Cara Menggunakan

1. Buka video Facebook (harus publik), lalu salin link-nya.
2. Tempel link di kolom yang tersedia (atau klik tombol tempel).
3. Pilih unduhan: **MP4 HD** atau **MP3**.

Tanpa instalasi dan tanpa akun — langsung pakai lewat browser.

## 🧰 Tech Stack

| Bagian | Teknologi |
|---|---|
| Backend | Node.js, Express |
| Frontend | HTML, Tailwind CSS, JavaScript vanilla |
| Hosting | Vercel |
| Font | Poppins (display) + Inter (body) |
| Ekstraksi | Scraper `src/server.js` (membaca halaman publik Facebook; MP3 via ffmpeg) |

## 🔒 Keamanan & Etika

- Rate limiting aktif pada seluruh endpoint `/api/` untuk mencegah penyalahgunaan.
- Layanan bergantung pada provider pihak ketiga tidak resmi, sehingga ketersediaannya dapat berubah sewaktu-waktu.
- Hanya video Facebook **publik** yang dapat diunduh.
- Scraper Facebook dibuat oleh **Razeerh** (lihat header `src/server.js`).
- Seluruh merek dagang adalah milik pemiliknya masing-masing.

## 📜 Lisensi

**© 2026 mkdircup — All Rights Reserved.**

Kode sumber SnapFB dapat dilihat untuk keperluan pribadi dan evaluasi non-komersial. Tanpa izin tertulis dari pembuat, dilarang:

- menyalin, memodifikasi, atau membuat karya turunan;
- mengunggah ulang, mendistribusikan, menjual, atau meng-host ulang sebagai situs/aplikasi;
- memakai nama, logo, atau desain **SnapFB**;
- menghapus atau mengubah atribusi pembuat.

Detail lengkap ada di berkas [LICENSE](LICENSE). Untuk permintaan izin, hubungi pembuat lewat [GitHub](https://github.com/mkdircup).

## 👤 Pembuat

**SnapFB** dibuat oleh [**mkdircup**](https://github.com/mkdircup).

---

<div align="center">

Jika proyek ini membantu, beri ⭐ di GitHub

© 2026 SnapFB — Made with ♥ by **mkdircup**

</div>


## Google AdSense

Integrasi AdSense bersifat opsional dan **nonaktif secara default**. Aktifkan lewat environment variable (Vercel: Project Settings → Environment Variables; lokal: export di shell):

| Variable | Contoh | Keterangan |
|---|---|---|
| `ADSENSE_CLIENT` | `ca-pub-XXXXXXXXXXXXXXXX` | Publisher ID asli. Memasang script di `<head>` dan membuat `/ads.txt` otomatis. |
| `ADSENSE_SLOT_1` | `1234567890` | ID unit iklan (antara Riwayat & Features). |
| `ADSENSE_SLOT_2` | `0987654321` | ID unit iklan (antara Features & FAQ). |

Tanpa `ADSENSE_CLIENT` valid: tidak ada script iklan, tidak ada slot, `/ads.txt` mengembalikan 404.
Tanpa `ADSENSE_SLOT_*`: hanya script AdSense yang dimuat (cukup untuk verifikasi), belum ada iklan tampil.
