'use strict';

/**
 * KAMUS — definisi kata Bahasa Indonesia.
 *
 * PENTING SOAL KBBI ASLI
 * ----------------------
 * Draft minta "KBBI API". Setelah diuji, kbbi.kemdikbud.go.id
 * (situs resmi Kemdikbud) TIDAK bisa diakses dari sini sama sekali:
 *   /api/entry/pem.air   -> fetch failed
 *   /api/entries?w=air   -> fetch failed
 *   /                    -> fetch failed
 * Tidak ada API resmi KBBI yang terbuka; yang beredar semuanya
 * scraper pihak ketiga yang mati atau butuh API key.
 *
 * Jadi .kbbi memakai dua sumber yang SUDAH DIVERIFIKASI hidup:
 *   1) Wikipedia Bahasa Indonesia -> definisi / ringkasan artikel
 *   2) Wikidata -> kelas kata (nomina / verba / adjektiva)
 *
 * Hasilnya definisi Wikipedia, BUKAN entri KBBI baku.
 * UI menjelaskan ini supaya user tidak mengira ini definisi resmi.
 */

const { requestJson } = require('./api');

const UA = 'GMAROKEZ-Bot/1.0';
const WIKI_API = 'https://id.wikipedia.org/w/api.php';

/**
 * Prefix Q-ID Wikidata untuk kelas kata. Konvensi ini sama dengan KBBI:
 *   Q7391292 = nomina (n)
 *   Q24905   = verba (v)
 *   Q3524167 = adjektiva
 * Diuji: pencarian "air" -> Q7391292 (nomina).
 */
const POS_PREFIX = {
  Q7391292: { code: 'n', label: 'Nomina (kata benda)', emoji: '\uD83D\uDC7D' },
  Q24905: { code: 'v', label: 'Verba (kata kerja)', emoji: '\uD83C\uDFAC' },
  Q3524167: { code: 'adj', label: 'Adjektiva (kata sifat)', emoji: '\uD83D\uDD24' },
  Q108709739: { code: 'adv', label: 'Adverbia (kata keterangan)', emoji: '\uD83D\uDDE3' },
  Q134830: { code: 'num', label: 'Numeralia (kata bilangan)', emoji: '\uD83D\uDD22' },
};
/** Judul halaman Wikipedia yang perlu dibuang dari hasil. */
const DISAMBIG = /^(.*?)\s*\(([^)]*(disambiguasi|pen disaguisi|lainnya|film|buku|video game|lagu|musik)[^)]*)\)\s*$/i;

/** Bersihkan teks dari markup. */
function tidy(raw) {
  return String(raw || '')
    .replace(/\r/g, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/** Ambil definisi dari Wikipedia ID. */
async function fromWikipedia(word) {
  const url = `${WIKI_API}?action=query&format=json&formatversion=2`
    + '&prop=extracts&exintro=1&explaintext=1&exchars=700'
    + `&redirects=1&titles=${encodeURIComponent(word)}`;

  const json = await requestJson(url, {
    headers: { 'User-Agent': UA },
    timeout: 12000,
    useCache: true,
  });

  const pages = (json && json.query && json.query.pages) || [];
  const page = pages[0];
  if (!page || page.missing !== undefined || page.invalid !== undefined) return null;
  if (!page.extract || !page.extract.trim()) return null;

  const rawTitle = page.title || word;
  const disamb = rawTitle.match(DISAMBIG);

  return {
    word: disamb ? disamb[1].trim() : rawTitle,
    isDisambiguation: Boolean(disamb),
    extract: tidy(page.extract),
    url: 'https://id.wikipedia.org/wiki/' + encodeURIComponent(rawTitle),
  };
}

/** Ambil kelas kata dari Wikidata (prefix Q-ID pada entitas). */
async function fromWikidata(word) {
  const url = 'https://www.wikidata.org/w/api.php'
    + `?action=wbsearchentities&search=${encodeURIComponent(word)}`
    + '&language=id&uselang=id&format=json&limit=5&type=item';

  const json = await requestJson(url, {
    headers: { 'User-Agent': UA },
    timeout: 12000,
    useCache: true,
  });

  const hits = (json && json.search) || [];
  if (!hits.length) return null;

  // Cari entri yang Q-ID-nya punya kelas kata yang kita kenal.
  for (const h of hits) {
    const pos = POS_PREFIX[h.id];
    if (pos) return { qid: h.id, code: pos.code, label: pos.label, emoji: pos.emoji };
  }

  // Tidak ada yang cocok -> tetap kasih keterangan mentah.
  const first = hits[0];
  return {
    qid: first.id,
    code: null,
    label: first.description || first.label || null,
    emoji: '\uD83D\uDCDD',
  };
}

/** Cari definisi kata. */
async function defineWord(query) {
  const raw = String(query || '').trim();
  if (!raw) return { ok: false, reason: 'empty' };
  if (raw.length > 60) return { ok: false, reason: 'toolong' };

  let page = null;
  let wikiErr = null;
  try {
    page = await fromWikipedia(raw);
  } catch (err) {
    wikiErr = String(err.message);
  }

  // Wikidata selalu dicoba (kelas kata itu murah & cepat).
  let pos = null;
  try {
    pos = await fromWikidata(raw);
  } catch (_) { /* kelas kata bersifat opsional */ }

  if (!page) return { ok: false, reason: wikiErr ? 'unavailable' : 'notfound' };

  // Kalau halamannya disambiguasi, coba artikel yang namanya persis.
  let resolved = page;
  if (page.isDisambiguation) {
    const exact = await fromWikipedia(page.word);
    if (exact && !exact.isDisambiguation) resolved = exact;
  }

  return {
    ok: true,
    word: resolved.word,
    pos,
    extract: resolved.extract,
    url: resolved.url,
  };
}

module.exports = {
  defineWord,
  fromWikipedia,
  fromWikidata,
  tidy,
  POS_PREFIX,
  MAX_QUERY: 60,
};