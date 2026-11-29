require('dotenv').config();
const express = require('express');
const cors = require('cors');
const compression = require('compression');
const rateLimit = require('express-rate-limit');
const path = require('path');
const { facebook } = require('./scraper/facebook');

const app = express();
const PORT = process.env.PORT || 3000;

// ---------- Middleware ----------
app.set('trust proxy', 1); // wajib di Vercel agar rate limit membaca IP asli
app.use(compression());
app.use(cors());
app.use(express.json());

// Struktur: src/server.js (server), views/index.html (halaman), public/ (aset).
const fs = require('fs');
const ROOT = path.join(__dirname, '..');
const PUBLIC_DIR = path.join(ROOT, 'public');

// Halaman dibaca sekali saat start (juga memastikan file ikut ter-bundle di Vercel).
let INDEX_HTML = null;
try {
  INDEX_HTML = fs.readFileSync(path.join(__dirname, '..', 'views', 'index.html'), 'utf8');
} catch (e) {
  console.error('[SnapFB] views/index.html tidak ditemukan');
}

// Sajikan hanya file yang memang dipakai (JANGAN static seluruh folder).
app.get('/css/style.css', (_req, res) => res.sendFile(path.join(PUBLIC_DIR, 'css', 'style.css')));
app.get('/js/app.js', (_req, res) => res.sendFile(path.join(PUBLIC_DIR, 'js', 'app.js')));

// Aset ikon & PWA (hanya file spesifik, bukan seluruh folder public)
app.use('/icons', express.static(path.join(PUBLIC_DIR, 'icons'), { maxAge: '7d' }));
app.get('/favicon.ico', (_req, res) => res.sendFile(path.join(PUBLIC_DIR, 'favicon.ico')));
app.get('/manifest.webmanifest', (_req, res) => {
  res.type('application/manifest+json');
  res.sendFile(path.join(PUBLIC_DIR, 'manifest.webmanifest'));
});
app.get('/sw.js', (_req, res) => {
  res.set('Cache-Control', 'no-cache');
  res.type('application/javascript');
  res.sendFile(path.join(PUBLIC_DIR, 'sw.js'));
});

const limiter = rateLimit({
  windowMs: Number(process.env.RATE_LIMIT_WINDOW_MS) || 60_000,
  max: Number(process.env.RATE_LIMIT_MAX) || 30,
  standardHeaders: true,
  legacyHeaders: false,
  message: { success: false, message: 'Terlalu banyak permintaan. Coba lagi sebentar lagi.' },
});
app.use('/api/', limiter);

// ---------- Helpers ----------
const FACEBOOK_URL_REGEX =
  /^https?:\/\/((www|m|web|mbasic|mobile)\.)?(facebook\.com|fb\.com|fb\.watch)\/.+$/i;

function isValidFacebookUrl(url) {
  if (typeof url !== 'string') return false;
  return FACEBOOK_URL_REGEX.test(url.trim());
}

// ---------- Routes ----------
app.get('/api/health', (_req, res) => {
  res.json({ success: true, message: 'SnapFB API aktif' });
});

app.post('/api/facebook', async (req, res) => {
  try {
    const { url } = req.body || {};

    if (!url || !isValidFacebookUrl(url)) {
      return res.status(400).json({
        success: false,
        message: 'Link Facebook tidak valid. Pastikan link berasal dari facebook.com atau fb.watch.',
      });
    }

    const [meta, body] = await facebook(url.trim());

    if (meta.status !== 200 || !body.data?.[0]) {
      const notFound = meta.status === 404;
      console.error('[SnapFB] Scraper:', meta.error || meta.response);
      return res.status(notFound ? 404 : 502).json({
        success: false,
        message: notFound
          ? 'Video tidak ditemukan. Video mungkin privat, dihapus, atau link salah.'
          : 'Gagal mengambil data video. Pastikan video bersifat publik lalu coba lagi.',
      });
    }

    const d = body.data[0];
    const { hd, sd, mp3 } = d.downloads;

    return res.json({
      success: true,
      data: {
        title: d.title || 'Video Facebook',
        cover: d.thumbnail || null,
        duration: d.duration || null,
        videoHd: hd || null,
        // SD hanya ditampilkan bila benar-benar berbeda dari HD
        videoSd: sd && sd !== hd ? sd : null,
        audio: mp3 || null,
        formats: d.formats.filter((f) => f.video).map((f) => ({
          quality: f.quality,
          size: f.formattedSize,
          url: f.url,
        })),
        originalUrl: url.trim(),
      },
    });
  } catch (err) {
    console.error('[SnapFB] Error:', err.message);
    return res.status(500).json({
      success: false,
      message: 'Terjadi kesalahan pada server saat memproses link.',
    });
  }
});

// Fallback ke index.html untuk single-page routing sederhana
app.get('*', (_req, res) => {
  if (!INDEX_HTML) return res.status(404).send('Halaman tidak ditemukan');
  res.type('html').send(INDEX_HTML);
});

// Lokal: jalankan server. Vercel: cukup export app (serverless).
if (require.main === module) {
  app.listen(PORT, () => {
    console.log(`✅ SnapFB server berjalan di http://localhost:${PORT}`);
  });
}
module.exports = app;
