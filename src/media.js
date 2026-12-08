// Unduhan media dari CDN Facebook dan konversi ke MP3.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFile } = require('child_process');
const { Readable, Transform } = require('stream');
const { pipeline } = require('stream/promises');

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

module.exports = { sendDownload, isCdnUrl, convertToMp3 };
