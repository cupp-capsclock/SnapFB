/**
 * Scraper Facebook: membaca halaman video PUBLIK langsung dari Facebook.
 * Tidak memakai cookie/akun dan tidak melewati login atau CAPTCHA.
 */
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

module.exports = { facebook, extract, parseUrl, ScrapeError };

if (require.main === module) {
  facebook(process.argv[2] || '').then(console.log, (e) => console.error(e.code, e.message));
}
