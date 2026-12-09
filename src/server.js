const express = require('express');
const rateLimit = require('express-rate-limit');
const path = require('path');
const fs = require('fs');
const os = require('os');
const { execFile } = require('child_process');
const { Readable, Transform } = require('stream');
const { pipeline } = require('stream/promises');

const app = express();
const PORT = process.env.PORT || 3000;

// ---------- Middleware ----------
app.set('trust proxy', 1); // wajib di Vercel agar rate limit membaca IP asli
app.use(express.json());

// Struktur: src/server.js (server), views/index.html (halaman), public/ (aset).
const ROOT = path.join(__dirname, '..');
const PUBLIC_DIR = path.join(ROOT, 'public');

// Halaman dibaca sekali saat start (juga memastikan file ikut ter-bundle di Vercel).
let INDEX_HTML = null;
try {
  INDEX_HTML = fs.readFileSync(path.join(__dirname, '..', 'views', 'index.html'), 'utf8');
} catch (e) {
  console.error('[SnapFB] views/index.html tidak ditemukan');
}

// ---------- Google AdSense ----------
// Diaktifkan HANYA jika ADSENSE_CLIENT diisi di environment (Vercel / shell).
// Format: ca-pub-XXXXXXXXXXXXXXXX (Publisher ID asli dari akun AdSense Anda).
// Slot iklan opsional: ADSENSE_SLOT_1 dan ADSENSE_SLOT_2 (ID unit iklan angka).
const ADSENSE_RAW = (process.env.ADSENSE_CLIENT || '').trim();
const ADSENSE_MATCH = /^(?:ca-)?(pub-\d{10,20})$/.exec(ADSENSE_RAW);
const ADSENSE_PUB = ADSENSE_MATCH ? ADSENSE_MATCH[1] : null; // pub-XXXXXXXXXXXXXXXX
const ADSENSE_CLIENT = ADSENSE_PUB ? `ca-${ADSENSE_PUB}` : null; // ca-pub-XXXXXXXXXXXXXXXX
if (ADSENSE_RAW && !ADSENSE_PUB) {
  console.warn('[SnapFB] ADSENSE_CLIENT tidak valid, AdSense dinonaktifkan.');
}

function adSlotHtml(slotId) {
  if (!ADSENSE_CLIENT || !/^\d{6,20}$/.test(slotId || '')) return '';
  return (
    '<aside class="ad-wrap" aria-label="Iklan">' +
    '<span class="ad-label">Iklan</span>' +
    `<ins class="adsbygoogle ad-slot" style="display:block" data-ad-client="${ADSENSE_CLIENT}" ` +
    `data-ad-slot="${slotId}" data-ad-format="auto" data-full-width-responsive="true"></ins>` +
    '<script>(adsbygoogle = window.adsbygoogle || []).push({});</script>' +
    '</aside>'
  );
}

// Penanda di views/index.html diganti saat start; kosong jika AdSense belum aktif.
function renderIndex(html) {
  if (!html) return html;
  const headTag = ADSENSE_CLIENT
    ? `<script async src="https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=${ADSENSE_CLIENT}" crossorigin="anonymous"></script>`
    : '';
  return html
    .replace('<!--ADSENSE_HEAD-->', headTag)
    .replace('<!--ADSENSE_SLOT_1-->', adSlotHtml(process.env.ADSENSE_SLOT_1))
    .replace('<!--ADSENSE_SLOT_2-->', adSlotHtml(process.env.ADSENSE_SLOT_2));
}
INDEX_HTML = renderIndex(INDEX_HTML);

// Sajikan hanya file yang memang dipakai (JANGAN static seluruh folder).
app.get('/css/style.css', (_req, res) => res.sendFile(path.join(PUBLIC_DIR, 'css', 'style.css')));
app.get('/js/app.js', (_req, res) => res.sendFile(path.join(PUBLIC_DIR, 'js', 'app.js')));

// Aset ikon & PWA (hanya file spesifik, bukan seluruh folder public)
app.use('/icons', express.static(path.join(PUBLIC_DIR, 'icons'), { maxAge: '7d' }));
app.get('/favicon.ico', (_req, res) => res.sendFile(path.join(PUBLIC_DIR, 'favicon.ico')));
// SEO: sitemap & robots (harus sebelum fallback '*')
app.get('/sitemap.xml', (_req, res) => {
  res.type('application/xml');
  res.sendFile(path.join(PUBLIC_DIR, 'sitemap.xml'));
});
app.get('/robots.txt', (_req, res) => res.sendFile(path.join(PUBLIC_DIR, 'robots.txt')));
// ads.txt dibuat dari Publisher ID asli (env). Tanpa ID valid -> 404, tidak ada isi karangan.
app.get('/ads.txt', (_req, res) => {
  if (!ADSENSE_PUB) return res.status(404).type('text/plain').send('ads.txt belum dikonfigurasi');
  res.status(200).type('text/plain; charset=utf-8');
  res.set('Cache-Control', 'public, max-age=3600');
  res.send(`google.com, ${ADSENSE_PUB}, DIRECT, f08c47fec0942fa0\n`);
});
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

// ---------- Scraper (halaman publik Facebook, tanpa login) ----------
const TIMEOUT_MS = 15000;
const HEADERS = {
  'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
  'Accept-Language': 'en-US,en;q=0.9',
  'Sec-Fetch-Dest': 'document',
  'Sec-Fetch-Mode': 'navigate',
  'Sec-Fetch-Site': 'none',
};

const ERRORS = {
  INVALID_URL: [400, 'Link Facebook tidak valid.'],
  NOT_FOUND: [404, 'Video tidak ditemukan atau sudah dihapus.'],
  LOGIN_REQUIRED: [403, 'Facebook meminta login untuk link ini. Videonya mungkin tidak publik, atau Facebook membatasi server kami.'],
  BLOCKED: [502, 'Facebook menolak atau meminta verifikasi untuk permintaan server.'],
  RATE_LIMITED: [429, 'Facebook membatasi jumlah permintaan. Coba lagi nanti.'],
  UNREACHABLE: [502, 'Facebook tidak dapat diakses saat ini.'],
  TIMEOUT: [504, 'Permintaan ke Facebook mengalami timeout.'],
  NO_MEDIA: [422, 'Video tidak dapat diproses: data video tidak ditemukan di halaman.'],
};

class ScrapeError extends Error {
  constructor(code, detail) {
    super(detail || code);
    this.code = code;
    [this.status, this.publicMessage] = ERRORS[code];
  }
}

const isFacebookHost = (h) => /(^|\.)(facebook\.com|fb\.com|fb\.watch)$/i.test(h);

function parseUrl(input, base) {
  let u;
  try { u = new URL(String(input).trim(), base); } catch { throw new ScrapeError('INVALID_URL'); }
  if (!/^https?:$/.test(u.protocol) || !isFacebookHost(u.hostname) || u.username || u.port || u.pathname + u.search === '/') {
    throw new ScrapeError('INVALID_URL');
  }
  u.protocol = 'https:';
  if (/^(m|mbasic|mobile|web)\.facebook\.com$/i.test(u.hostname) || /^(facebook|fb)\.com$/i.test(u.hostname)) {
    u.hostname = 'www.facebook.com';
  }
  return u;
}

const videoId = (u) =>
  u.searchParams.get('v') || u.pathname.match(/\/(?:reel|videos)\/(?:[^/]+\/)?(\d+)/)?.[1] || null;

// Redirect diikuti manual agar tidak pernah keluar dari domain Facebook.
async function loadPage(input) {
  let url = parseUrl(input);
  let id = videoId(url);
  for (let hop = 0; hop < 6; hop++) {
    const res = await fetch(url, { headers: HEADERS, redirect: 'manual', signal: AbortSignal.timeout(TIMEOUT_MS) });
    const location = res.headers.get('location');
    if (res.status >= 300 && res.status < 400 && location) {
      if (/\/(login|checkpoint)(\.php|\/|\?|$)/.test(location)) throw new ScrapeError('LOGIN_REQUIRED', `redirect ke login (HTTP ${res.status})`);
      url = parseUrl(location, url);
      id = videoId(url) || id;
      continue;
    }
    if (res.status === 404 || res.status === 410) throw new ScrapeError('NOT_FOUND');
    if (res.status === 429) throw new ScrapeError('RATE_LIMITED');
    if (res.status === 400 || res.status === 403) throw new ScrapeError('BLOCKED', `HTTP ${res.status}`);
    if (!res.ok) throw new ScrapeError('UNREACHABLE', `HTTP ${res.status}`);
    return { html: await res.text(), id };
  }
  throw new ScrapeError('UNREACHABLE', 'redirect terlalu banyak');
}

const decodeEntities = (s) => s
  .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
  .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
  .replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');

const meta = (html, prop) => {
  const m = html.match(new RegExp(`<meta[^>]+property="og:${prop}"[^>]+content="([^"]*)"`, 'i'));
  return m ? decodeEntities(m[1]) : null;
};

function audioFromManifest(xml) {
  for (const [block] of String(xml).matchAll(/<Representation\b[\s\S]*?<\/Representation>/g)) {
    if (!/mimeType="audio\//.test(block)) continue;
    const base = block.match(/<BaseURL>([^<]+)<\/BaseURL>/)?.[1];
    if (base) return decodeEntities(base);
  }
  return null;
}

// Kumpulkan media per ID video, supaya video rekomendasi tidak ikut terambil.
function collect(node, id, found) {
  if (!node || typeof node !== 'object') return;
  if (Array.isArray(node)) return node.forEach((n) => collect(n, id, found));
  const own = node.videoId || node.video_id || node.id;
  if (typeof own === 'string' && /^\d+$/.test(own)) id = own;

  const get = () => {
    const key = id || 'unknown';
    if (!found.has(key)) found.set(key, {});
    return found.get(key);
  };
  const hd = node.browser_native_hd_url || node.playable_url_quality_hd || node.hd_src
    || (node.metadata?.quality === 'HD' && node.progressive_url);
  if (typeof hd === 'string') get().hd ||= hd;
  if (typeof node.manifest_xml === 'string' || typeof node.dash_manifest === 'string') {
    const audio = audioFromManifest(node.manifest_xml || node.dash_manifest);
    if (audio) get().audio ||= audio;
  }
  const thumb = node.preferred_thumbnail?.image?.uri;
  if (thumb) get().cover ||= thumb;
  if (node.playable_duration_in_ms) get().ms ||= node.playable_duration_in_ms;

  Object.values(node).forEach((v) => collect(v, id, found));
}

function extract(html, id) {
  const found = new Map();
  for (const [, json] of html.matchAll(/<script type="application\/json"[^>]*>([\s\S]*?)<\/script>/g)) {
    try { collect(JSON.parse(json), null, found); } catch { /* blok bukan JSON valid */ }
  }
  const withMedia = [...found].filter(([, v]) => v.hd || v.audio);
  // Jangan menebak: tanpa ID, hanya terima bila ada tepat satu video.
  if (id) return found.get(id) || null;
  return withMedia.length === 1 ? withMedia[0][1] : null;
}

async function facebook(input) {
  try {
    const { html, id } = await loadPage(input);
    const media = extract(html, id);
    if (!media || (!media.hd && !media.audio)) {
      if (/id="login_form"|name="login"/.test(html)) throw new ScrapeError('LOGIN_REQUIRED', 'halaman login');
      if (/captcha|checkpoint_title/i.test(html) && html.length < 100000) throw new ScrapeError('BLOCKED', 'halaman verifikasi');
      if (/This (video|content) isn(&#039;|'|’)t available/i.test(html)) throw new ScrapeError('NOT_FOUND');
      throw new ScrapeError('NO_MEDIA', `id=${id} panjangHtml=${html.length}`);
    }
    const sec = Math.round((media.ms || 0) / 1000);
    return {
      title: meta(html, 'title') || meta(html, 'description') || 'Video Facebook',
      cover: media.cover || meta(html, 'image'),
      duration: sec ? `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}` : null,
      hd: media.hd || null,
      // File HD progresif sudah berisi audio, jadi bisa jadi sumber MP3.
      audioSource: media.audio || media.hd || null,
    };
  } catch (err) {
    if (err instanceof ScrapeError) throw err;
    if (err.name === 'TimeoutError') throw new ScrapeError('TIMEOUT');
    throw new ScrapeError('UNREACHABLE', err.cause?.code || err.message);
  }
}

// ---------- Unduhan & konversi MP3 ----------
const MAX_AUDIO_SOURCE = 200 * 1024 * 1024;

function isCdnUrl(value) {
  try {
    const u = new URL(value);
    return u.protocol === 'https:' && !u.port && !u.username && /(^|\.)fbcdn\.net$/i.test(u.hostname);
  } catch { return false; }
}

async function openMedia(src) {
  const res = await fetch(src, { redirect: 'error', signal: AbortSignal.timeout(50000) });
  const type = res.headers.get('content-type') || '';
  if (!res.ok || !res.body || !/^(video|audio)\/|octet-stream/.test(type)) {
    await res.body?.cancel();
    throw new Error(`CDN HTTP ${res.status}, content-type "${type}"`);
  }
  return res;
}

function convertToMp3(input, output) {
  const bin = process.env.FFMPEG_PATH || require('ffmpeg-static');
  return new Promise((resolve, reject) => {
    execFile(bin, ['-y', '-loglevel', 'error', '-i', input, '-vn', '-c:a', 'libmp3lame', '-b:a', '128k', output],
      { timeout: 40000 }, (err, _o, stderr) => (err ? reject(new Error(stderr.slice(-300) || err.message)) : resolve()));
  });
}

async function sendDownload(req, res) {
  const { type, src, name } = req.query;
  if (!['hd', 'mp3'].includes(type) || !isCdnUrl(src)) {
    return res.status(400).json({ success: false, message: 'Permintaan unduhan tidak valid.' });
  }
  const filename = `${String(name || 'snapfb').toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 40) || 'snapfb'}.${type === 'mp3' ? 'mp3' : 'mp4'}`;
  let dir;
  try {
    const media = await openMedia(src);
    let body = Readable.fromWeb(media.body);
    let size = media.headers.get('content-length');
    if (type === 'mp3') {
      dir = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'snapfb-'));
      const input = path.join(dir, 'in');
      const output = path.join(dir, 'out.mp3');
      let total = 0;
      const limit = new Transform({
        transform(chunk, _e, cb) {
          total += chunk.length;
          cb(total > MAX_AUDIO_SOURCE ? new Error('sumber audio terlalu besar') : null, chunk);
        },
      });
      await pipeline(body, limit, fs.createWriteStream(input));
      await convertToMp3(input, output);
      size = (await fs.promises.stat(output)).size;
      if (!size) throw new Error('hasil MP3 kosong');
      body = fs.createReadStream(output);
    }
    res.set('Content-Type', type === 'mp3' ? 'audio/mpeg' : 'video/mp4');
    res.set('Content-Disposition', `attachment; filename="${filename}"`);
    if (size) res.set('Content-Length', String(size));
    await pipeline(body, res);
  } catch (err) {
    console.error(`[SnapFB] Unduhan ${type} gagal:`, err.message);
    if (res.headersSent) return res.destroy();
    res.status(502).json({
      success: false,
      message: type === 'mp3' ? 'Ekstraksi MP3 gagal. Proses ulang link lalu coba lagi.' : 'Unduhan MP4 HD gagal. Proses ulang link lalu coba lagi.',
    });
  } finally {
    if (dir) fs.promises.rm(dir, { recursive: true, force: true }).catch(() => {});
  }
}

// ---------- Routes ----------
app.get('/api/health', (_req, res) => {
  res.json({ success: true, message: 'SnapFB API aktif' });
});

app.post('/api/facebook', async (req, res) => {
  try {
    const url = typeof req.body?.url === 'string' ? req.body.url.trim() : '';
    parseUrl(url);
    const d = await facebook(url);
    const link = (type, src) => (src && isCdnUrl(src)
      ? `/api/download?${new URLSearchParams({ type, src, name: d.title })}`
      : null);
    const videoHd = link('hd', d.hd);
    const audio = link('mp3', d.audioSource);
    if (!videoHd && !audio) {
      return res.status(422).json({ success: false, message: 'Format HD dan audio tidak tersedia untuk video ini.' });
    }
    return res.json({
      success: true,
      title: d.title,
      cover: d.cover,
      duration: d.duration,
      videoHd,
      audio,
      originalUrl: url,
    });
  } catch (err) {
    if (err instanceof ScrapeError) {
      console.error('[SnapFB] Scraper:', err.code, err.message);
      return res.status(err.status).json({ success: false, code: err.code, message: err.publicMessage });
    }
    console.error('[SnapFB] Error:', err);
    return res.status(500).json({ success: false, message: 'Terjadi kesalahan pada server saat memproses link.' });
  }
});

app.get('/api/download', sendDownload);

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
