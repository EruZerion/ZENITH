'use strict';

/**
 * ============================================================
 *  SCREENSHOT WEBSITE
 * ============================================================
 *
 *  employing Screenshot API pihak ketiga (Microlink) — bukan
 *  Playwright/Puppeteer lokal, karena:
 *    - Railway/Discloud free tier tidak bisa menjalankan Chromium
 *      (butuh ~300MB RAM + banyak dependency native),
 *    - Chromium lokal sering diblokir sandbox di container.
 *
 *  ⚠️ KETERBATASAN YANG HARUS DIPAHAMI PENGGUNA:
 *  - URL yang dikirim user DIKIRIM ke server Microlink. Jadi siapa pun
 *    yang menjalankan bot ini harus tahu: jangan pakai `.ssweb` untuk
 *    URL internal/rahasia.
 *  - Free tier Microlink dibatasi (sekitar 50 request/hari per IP).
 *    Itu alasan limiter di bawah.
 *
 *  Garda keamanan URL (WAJIB, bukan opsional):
 *  Tanpa validasi, `.ssweb http://127.0.0.1:3000` dipakai bot untuk
 *  memindai jaringan internal server. Semua alamat privat & loopback
 *  ditolak di sini.
 */

const { requestBuffer, requestJson } = require('./api');

const UA = 'GMAROKEZ-Bot/1.0 (+https://github.com/)';
const API = 'https://api.microlink.io/';

/** Timeout: render halaman butuh lama. */
const RENDER_TIMEOUT = 45000;

/** Batas ukuran screenshot. */
const MAX_BYTES = 3 * 1024 * 1024;

/**
 * Host yang tidak boleh diakses (jaringan privat / metadata cloud).
 * Ini_exists_to_mencegah SSRF lewat bot.
 */
const BLOCKED_HOSTS = [
  'localhost',
  'localhost.localdomain',
  '127.0.0.1',
  '0.0.0.0',
  '::1',
  '[::1]',
  '169.254.169.254', // AWS/GCP/Azure metadata — paling penting
  'metadata.google.internal',
  '100.100.100.200', // Alibaba Cloud metadata
  'metadata.goog',
];

/**
 * Validasi & normalisasi URL dari user.
 * @returns {{ok:true, url:string, host:string}|{ok:false, reason:string}}
 */
function validateUrl(raw) {
  let input = String(raw || '').trim();
  if (!input) return { ok: false, reason: 'empty' };
  if (input.length > 500) return { ok: false, reason: 'toolong' };

  // Cek skema yang sudah ada SEBELUM menambah skema default.
  // Kalau tidak, `file:///etc/passwd` akan menjadi `https://file:///etc/passwd`
  // lalu ditolak dengan alasan yang menyesatkan (hostinvalid), bukan protocol.
  const schemeMatch = input.match(/^([a-z][a-z0-9+.-]*):/i);
  if (schemeMatch) {
    const scheme = schemeMatch[1].toLowerCase();
    if (scheme !== 'http' && scheme !== 'https') {
      return { ok: false, reason: 'protocol' };
    }
  } else {
    // Benar-benar tanpa skema -> tambahkan default.
    input = 'https://' + input;
  }

  let u;
  try {
    u = new URL(input);
  } catch (_) {
    return { ok: false, reason: 'invalid' };
  }

  if (u.protocol !== 'http:' && u.protocol !== 'https:') {
    return { ok: false, reason: 'protocol' };
  }

  const hostLower = u.hostname.toLowerCase();
  const host = hostLower.replace(/^\[|\]$/g, '');
  if (!host) return { ok: false, reason: 'hostinvalid' };

  // Blocklist dicek sebelum syarat "harus ada titik", supaya `localhost`
  // dilaporkan `blocked` (sengaja dilarang) bukan `hostinvalid`.
  if (BLOCKED_HOSTS.includes(host) || BLOCKED_HOSTS.includes(hostLower)) {
    return { ok: false, reason: 'blocked' };
  }

  if (!host.includes('.')) {
    // Domain tanpa titik hampir selalu jaringan internal.
    return { ok: false, reason: 'hostinvalid' };
  }

  // Cegah IP privat: 10.x, 172.16-31.x, 192.168.x, 169.254.x, CGNAT.
  const ipMatch = host.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (ipMatch) {
    const p = ipMatch.slice(1).map(Number);
    if (p.some((n) => n > 255)) return { ok: false, reason: 'invalidip' };
    const [a, b] = p;
    const isPrivate =
      a === 0 || a === 10 ||
      a === 127 ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) ||
      (a === 169 && b === 254) ||
      (a === 100 && b >= 64 && b <= 127) || // CGNAT 100.64-100.127
      a >= 224; // multicast & reserved
    if (isPrivate) return { ok: false, reason: 'blocked' };
  }

  // Suffiks jaringan internal: .local / .internal / .lan / .corp / .home
  if (/\.(local|internal|lan|home|corp)$/i.test(host)) {
    return { ok: false, reason: 'blocked' };
  }

  return { ok: true, url: u.toString(), host };
}

/**
 * Ambil screenshot sebuah URL.
 *
 * Dua jalur, tries the cheap one first:
 *  A) `embed=screenshot.url` -> Microlink mengirim PNG LANGSUNG (1 request).
 *     Balasannya bukan JSON: byte PNG didahului BOM UTF-8.
 *  B) Tanpa embed -> Microlink membalas JSON berisi URL gambar,
 *     lalu gambarnya diunduh (2 request).
 *
 * Jalur A dicoba lebih dulu karena lebih cepat dan hanya memakai 1 kuota.
 *
 * @returns {Promise<{ok:true, buffer:Buffer, meta:object}|{ok:false, reason:string, detail?:string}>}
 */
async function capture(rawUrl, options = {}) {
  const check = validateUrl(rawUrl);
  if (!check.ok) return check;

  const base = { url: check.url, screenshot: 'true', meta: 'false' };

  /* ---------- Jalur A: embed (PNG langsung) ---------- */
  try {
    const buf = await fetchImage(`${API}?${new URLSearchParams({ ...base, embed: 'screenshot.url' })}`, RENDER_TIMEOUT);
    if (buf) {
      return {
        ok: true,
        buffer: buf,
        meta: { url: check.url, host: check.host, bytes: buf.length, mode: 'embed' },
      };
    }
  } catch (_) { /* jatuh ke jalur B */ }

  /* ---------- Jalur B: JSON lalu unduh ---------- */
  let json;
  try {
    json = await requestJson(`${API}?${new URLSearchParams(base)}`, {
      headers: { 'User-Agent': UA },
      timeout: RENDER_TIMEOUT,
      retries: 0, // render web sudah lama, jangan diulang diam-diam
      useCache: true,
    });
  } catch (err) {
    return { ok: false, reason: 'timeout', detail: err.message };
  }

  if (!json) return { ok: false, reason: 'unreachable' };

  // Microlink selalu balas 200; status sebenarnya ada di json.status.
  const st = json.status && String(json.status.data || '');
  if (st && st !== 'success') {
    const code = (json.status && json.status.code) || '?';
    return { ok: false, reason: 'render', detail: `microlink ${code}: ${st}` };
  }

  const shotUrl = json.data && json.data.screenshot && json.data.screenshot.url;
  if (!shotUrl) return { ok: false, reason: 'noshot' };

  // Microlink meng-host gambarnya di domain sendiri; tetap validasi lagi
  // supaya URL pihak ketiga tidak bisa mengarahkan ke jaringan internal.
  const shotCheck = validateUrl(shotUrl);
  if (!shotCheck.ok) return { ok: false, reason: 'blocked' };

  const buffer = await requestBuffer(shotUrl, {
    timeout: 20000,
    maxBytes: MAX_BYTES,
    useCache: true,
  });
  if (!buffer) return { ok: false, reason: 'download' };

  return {
    ok: true,
    buffer,
    meta: { url: check.url, host: check.host, bytes: buffer.length, mode: 'json' },
  };
}

/**
 * Ambil gambar biner dari Microlink (dipakai jalur embed).
 * Menangani BOM UTF-8 yang ditambahkan Microlink sebelum byte PNG.
 * @returns {Promise<Buffer|null>}
 */
async function fetchImage(url, timeout) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeout);
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      headers: { 'User-Agent': UA },
    });
    if (!res.ok) return null;

    const type = String(res.headers.get('content-type') || '');
    const raw = Buffer.from(await res.arrayBuffer());

    // Kalau ternyata JSON (fallback), biarkan jalur B yang menangani.
    if (type.includes('json')) return null;

    // Buang BOM (EF BB BF) kalau ada di depan.
    let start = 0;
    if (raw.length > 3 && raw[0] === 0xef && raw[1] === 0xbb && raw[2] === 0xbf) {
      start = 3;
    }

    const buf = raw.slice(start);
    // Deteksi PNG/JPEG supaya tidak kirim rubbish ke WhatsApp.
    const isPng = buf.length > 8 && buf[0] === 0x89 && buf[1] === 0x50;
    const isJpg = buf.length > 3 && buf[0] === 0xff && buf[1] === 0xd8;
    if (!isPng && !isJpg) return null;
    if (buf.length > MAX_BYTES) return null;
    if (buf.length < 1000) return null; // terlalu kecil untuk screenshot

    return buf;
  } catch (_) {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

module.exports = { capture, validateUrl, BLOCKED_HOSTS, MAX_BYTES };