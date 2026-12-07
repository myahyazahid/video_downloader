# VDownloader

Web app untuk mengunduh video dari link langsung (mp4, dll) di HP, dengan pilihan resolusi
dan pemutar bawaan. Tampilan mengikuti design system XDownloader.

Alur: tempel link → **Download** → video diproses → pilih resolusi → putar atau unduh.

## Fitur
- Mendeteksi file video dari link langsung maupun dari halaman pemutar HTML (`<source>`, `<video>`, pola player JS).
- Pilihan resolusi (kalau tersedia) lengkap dengan ukuran file.
- Pemutar di halaman: play/pause, slider, layar penuh, ganti resolusi tanpa mengulang dari awal.
- Nama file mengikuti nama file video aslinya.
- Daftar blokir situs dan IP yang diatur pemilik lewat Environment Variables.

## Struktur
- `public/index.html` — halaman (HTML/CSS/JS tanpa build)
- `api/info.js` — mencari file video & resolusi yang tersedia
- `api/dl.js` — proxy unduhan/pemutaran (attachment, atau `inline=1` untuk diputar)

## Deploy ke Vercel
Import repo ini di Vercel (Framework: Other, Output Directory: `public`).

## Environment Variables (opsional, pisah koma)
| Nama | Fungsi |
| --- | --- |
| `BLOCKED_HOSTS` | Domain yang selalu ditolak (subdomain ikut terblokir) |
| `BLOCKED_IPS` | IP pengunjung yang diblokir |
| `ALLOWED_HOSTS` | Kalau diisi, hanya domain ini yang boleh diproses |

Setelah mengubah variabel, lakukan **Redeploy** supaya aktif.

## Endpoint
- `GET /api/info?url=<link>&ref=<opsional>` → `{ sources: [{ label, url, size, ref }] }`
- `GET /api/dl?url=<link video>&ref=<opsional>&inline=<1 untuk diputar>` → file video
