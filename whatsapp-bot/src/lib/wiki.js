'use strict';

/**
 * ============================================================
 *  WIKIPEDIA — ringkasan artikel + gambar, TANPA API key
 * ============================================================
 *
 *  Prioritas Bahasa Indonesia (id.wikipedia.org), lalu fallback ke
 *  Inggris (en.wikipedia.org) kalau artikelnya tidak ada.
 *
 *  Dua tahap:
 *    1) search  : query  -> judul artikel paling cocok
 *    2) query   : judul  -> extract + thumbnail + URL
 *
 *  Catatan penting soal API:
 *  - WAJIB mengirim User-Agent. Wikipedia memblokir request tanpa UA
 *    dan bisa memblokir IP kalau terlalu sering.
 *  - Kalau `titles` tidak ditemukan, Wikipedia mengembalikan
 *    page dengan key "-1" dan `missing: true` — BUKAN halaman kosong.
 *    Ini yang sering bikin kodeibi error diam-diam.
 */

const { requestJson } = require('./api');

const UA = 'GMAROKEZ-Bot/1.0 (+https://github.com/; WhatsApp bot)';

/** Bahasa yang dicoba berurutan. */
const LANGS = ['id', 'en'];

/** Panjang ringkasan yang diambil (karakter). */
const EXTRACT_CHARS = 900;

/** Cari judul artikel yang paling cocok di satu wikipedia. */
async function searchLang(lang, query) {
  const url = `https://${lang}.wikipedia.org/w/api.php`
    + `?action=query&format=json&formatversion=2&list=search`
    + `&srsearch=${encodeURIComponent(query)}&srlimit=3&srnamespace=0`;

  const json = await requestJson(url, { headers: { 'User-Agent': UA }, timeout: 12000 });
  const hits = (json && json.query && json.query.search) || [];
  if (!hits.length) return [];

  return hits.map((h) => ({
    title: h.title,
    // Wikipedia memberi "snippet" dengan tag <span class="searchmatch">.
    snippet: String(h.snippet || '').replace(/<[^>]+>/g, ''),
    wordcount: h.wordcount,
  }));
}

/** Ambil extract + gambar + URL artikel dari satu judul. */
async function fetchPage(lang, title) {
  const url = `https://${lang}.wikipedia.org/w/api.php`
    + `?action=query&format=json&formatversion=2&prop=extracts|pageimages`
    + `&exintro=1&explaintext=1&exchars=${EXTRACT_CHARS}`
    + `&piprop=original|thumbnail&pithumbsize=800&redirects=1`
    + `&titles=${encodeURIComponent(title)}`;

  const json = await requestJson(url, { headers: { 'User-Agent': UA }, timeout: 12000 });
  const pages = (json && json.query && json.query.pages) || [];

  // formatversion=2 -> array, bukan object ber-key.
  const page = pages[0];
  if (!page || page.missing !== undefined || page.invalid !== undefined) return null;
  if (!page.extract) return null;

  const image = (page.original && page.original.source) || (page.thumbnail && page.thumbnail.source) || null;

  return {
    title: page.title,
    lang,
    extract: page.extract.trim(),
    image,
    // pageid dipakai untuk URL kanonik yang bebas karakter aneh.
    url: `https://${lang}.wikipedia.org/wiki/?curid=${page.pageid}`,
  };
}

/**
 * Cari artikel: id -> en.
 * @returns {Promise<{ok:true, article:object, alternatives:string[]}|{ok:false, reason:string}>}
 */
async function lookup(query) {
  const q = String(query || '').trim();
  if (!q) return { ok: false, reason: 'empty' };
  if (q.length > 120) return { ok: false, reason: 'toolong' };

  const alternatives = [];

  for (const lang of LANGS) {
    let hits;
    try {
      hits = await searchLang(lang, q);
    } catch (_) {
      continue; // satu bahasa gagal -> coba yang berikutnya
    }
    if (!hits.length) continue;

    // Coba kandidat terbaik lebih dulu bila gagal.
    for (const hit of hits) {
      let page;
      try {
        page = await fetchPage(lang, hit.title);
      } catch (_) {
        page = null;
      }
      if (page) {
        return { ok: true, article: page, alternatives };
      }
      alternatives.push(hit.title);
    }
  }

  return {
    ok: false,
    reason: alternatives.length ? 'noextract' : 'notfound',
    alternatives: alternatives.slice(0, 5),
  };
}

module.exports = { lookup, searchLang, fetchPage, LANGS, EXTRACT_CHARS };