'use strict';

/**
 * ============================================================
 *  LINK PREVIEW  —  OpenGraph untuk X/Twitter (bukan Instagram)
 * ============================================================
 *
 *  ⚠️ TEMUAN PENTING DARI UJI NYATA
 *  --------------------------------
 *  - X / Twitter : ✅ OpenGraph masih bisa diambil lewat Microlink.
 *      Contoh: x.com/Interior/status/... -> title "@Interior on X"
 *  - Instagram    : ❌ SELURUH request ditolak HTTP 400.
 *      Instagram menutup OpenGraph untuk scraper sejak 2021; tidak ada
 *      endpoint publik yang bisa Albums/OG-nya. Sudah dicoba:
 *        instagram.com/p/...  -> 400
 *        instagram.com/reel/... -> 400
 *      Jadi preview Instagram TIDAK bisa dibuat tanpa API resmi
 *      (Instagram Basic Display / Graph API, yang butuh app review).
 *  - Situs lain   : ✅ OpenGraph normal (dipakai juga untuk berita,
 *      YouTube, blog, dll).
 *
 *  Microlink dipakai karena bot tidak bisa menjalankan Chromium lokal
 *  (RAM ~300MB, tidak muat di Railway/Discloud free tier).
 */

const { requestJson, requestBuffer } = require('./api');

const UA = 'GMAROKEZ-Bot/1.0';
const API = 'https://api.microlink.io/';

const TIMEOUT = 25000;
const MAX_IMAGE = 2 * 1024 * 1024;

/** Cache hasil supaya link yang sama tidak di-fetch berulang. */
const CACHE_MS = 30 * 60 * 1000;
const _cache = new Map();

/* ---------- Deteksi platform ---------- */

const PLATFORMS = [
  {
    name: 'x',
    label: 'X (Twitter)',
    re: /^https?:\/\/(www\.|mobile\.)?(x|twitter)\.com\//i,
    color: '1D9BF0',
  },
  {
    name: 'instagram',
    label: 'Instagram',
    re: /^https?:\/\/(www\.|m\.)?instagram\.com\//i,
    // PENTING: ditandai unsupported karena OG-nya diblokir Instagram.
    supported: false,
    reason: 'Instagram memblokir OpenGraph untuk scraper (HTTP 400). '
      + 'Tidak ada API publik tanpa app review.',
  },
  {
    name: 'youtube',
    label: 'YouTube',
    re: /^https?:\/\/(www\.|m\.)?(youtube\.com\/watch|youtu\.be\/)/i,
  },
  {
    name: 'tiktok',
    label: 'TikTok',
    re: /^https?:\/\/(www\.|m\.)?tiktok\.com\//i,
  },
  {
    name: 'github',
    label: 'GitHub',
    re: /^https?:\/\/(www\.)?github\.com\//i,
  },
  {
    name: 'facebook',
    label: 'Facebook',
    re: /^https?:\/\/(www\.|m\.)?facebook\.com\//i,
    supported: false,
    reason: 'Facebook memblokir OpenGraph untuk scraper.',
  },
];

function detectPlatform(rawUrl) {
  for (const p of PLATFORMS) {
    if (p.re.test(rawUrl)) return p;
  }
  return null;
}

/** Ambil URL pertama yang ada di dalam teks. */
function extractUrl(text) {
  const m = String(text || '').match(/https?:\/\/[^\s<>"']+/i);
  return m ? m[0].replace(/[.,;:!?)]+$/, '') : null;
}

/* ---------- Pengambilan ---------- */

async function fetchMeta(url) {
  const params = new URLSearchParams({
    url,
    meta: 'true',
    screenshot: 'false',
    // Microlink gagal pada halaman berat, jadi batasi.
    force: 'false',
  });

  const json = await requestJson(`${API}?${params}`, {
    headers: { 'User-Agent': UA },
    timeout: TIMEOUT,
    retries: 0,
    useCache: true,
  });

  if (!json) return null;

  const d = json.data || {};
  return {
    url: d.url || url,
    title: d.title || null,
    description: d.description || null,
    image: d.image && d.image.url ? d.image.url : (d.image || null),
    author: d.author || null,
    publisher: d.publisher || null,
    lang: d.lang || null,
    date: d.date || null,
  };
}

/**
 * Ambil preview untuk URL.
 * @returns {Promise<{ok:true, meta:object, platform:object|null}
 *                 |{ok:false, reason:string, detail?:string, platform?:object}>}
 */
async function preview(url) {
  const raw = String(url || '').trim();
  if (!raw) return { ok: false, reason: 'empty' };

  const platform = detectPlatform(raw);

  // Platform yang OG-nya diblokir: bilang terus terang, jangan diam.
  if (platform && platform.supported === false) {
    return {
      ok: false,
      reason: 'blocked',
      platform,
      detail: platform.reason,
    };
  }

  // Cache dulu.
  const hit = _cache.get(raw);
  if (hit && Date.now() - hit.at < CACHE_MS) {
    return hit.res;
  }

  let meta;
  try {
    meta = await fetchMeta(raw);
  } catch (err) {
    return { ok: false, reason: 'timeout', detail: String(err.message).slice(0, 60) };
  }

  if (!meta || (!meta.title && !meta.description)) {
    return { ok: false, reason: 'nometa', platform };
  }

  const res = { ok: true, meta, platform };
  _cache.set(raw, { at: Date.now(), res });

  // Batasi cache supaya tidak tumbuh.
  if (_cache.size > 100) {
    const first = _cache.keys().next().value;
    _cache.delete(first);
  }

  return res;
}

/** Unduh gambar preview (jika ada). */
async function fetchImage(url) {
  if (!url) return null;
  return requestBuffer(url, { timeout: 15000, maxBytes: MAX_IMAGE, useCache: true });
}

/** Ringkas metadata jadi teks card. */
function cardText(meta, platform) {
  const baris = [];
  if (platform) baris.push(platform.label.toUpperCase());

  if (meta.title) baris.push('\U0001F4F7 ' + meta.title);

  if (meta.description) {
    const d = meta.description.length > 220 ? meta.description.slice(0, 217) + '...' : meta.description;
    baris.push('');
    baris.push(d);
  }

  const meta2 = [];
  if (meta.author) meta2.push('✍️ ' + meta.author);
  if (meta.publisher) meta2.push('📰 ' + meta.publisher);
  if (meta2.length) {
    baris.push('');
    baris.push(meta2.join('  ·  '));
  }

  baris.push('');
  baris.push('🔗 ' + (meta.url || ''));
  baris.push('_Preview OpenGraph · tidak ada video yang diunduh_');

  return baris.join('\n');
}

module.exports = {
  preview,
  fetchImage,
  detectPlatform,
  extractUrl,
  cardText,
  PLATFORMS,
  _cache,
};
