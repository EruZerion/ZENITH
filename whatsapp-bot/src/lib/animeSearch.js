'use strict';

/**
 * ============================================================
 *  PENCARIAN ANIME — AniList GraphQL (utama) + Jikan (cadangan)
 * ============================================================
 *
 *  Kenapa BUKAN Jikan saja (draft minta Jikan)?
 *  --------------------------------------------
 *  Saat pengujian nyata, endpoint SEARCH Jikan balas 504 "Jikan failed to
 *  connect to MyAnimeList" — 4 dari 4 percobaan. Endpoint detail
 *  (/anime/{id}) masih hidup, tapi tanpa search tidak ada gunanya.
 *  Jadi Jikan hanya dipakai sebagai cadangan.
 *
 *  AniList (graphql.anilist.co) diuji: 4/4 request sukses, 311-372ms,
 *  tanpa API key, dan datanya LEBIH lengkap dari Jikan:
 *  judul romaji/Inggris/native, skor, episode, status, tahun+musim,
 *  genre, studio, trailer YouTube, dan link AniList.
 *
 *  Batas: AniList free 90 request/menit (cukup untuk bot grup kecil).
 */

const { requestJson, requestBuffer } = require('./api');

const UA = 'GMAROKEZ-Bot/1.0';
const ANILIST = 'https://graphql.anilist.co';
const JIKAN = 'https://api.jikan.moe/v4';

/** Timeout GraphQL: AniList kadang lambat saat cache miss. */
const TIMEOUT = 12000;

/** Batas judul/cover. */
const MAX_QUERY = 80;
const COVER_MAX_BYTES = 4 * 1024 * 1024;

/* ---------- AniList GraphQL ---------- */

/**
 * Query AniList.
 *
 * CATATAN: field `url` TIDAK ADA di tipe `Media` AniList (uji pertama gagal
 * dengan 'Cannot query field "url" on type "Media"'). Yang dipakai `siteUrl`.
 * Field `description` juga harus eksplisit `asHtml: false`, kalau tidak
 * hasilnya berisi HTML mentah.
 */
const SEARCH_QUERY = `query ($s: String, $limit: Int) {
  Page(perPage: $limit) {
    pageInfo { total }
    media(search: $s, type: ANIME, sort: SEARCH_MATCH, isAdult: false) {
      id
      title { romaji english native }
      averageScore
      episodes
      duration
      status
      seasonYear
      season
      format
      genres
      popularity
      coverImage { large medium }
      description(asHtml: false)
      studios(isMain: true) { nodes { name } }
      trailer { id site }
      siteUrl
      nextAiringEpisode { airingAt timeUntilAiring episode }
    }
  }
}`;

/** Bersihkan deskripsi AniList: buang tag HTML & entitas. */
function cleanDesc(raw) {
  return String(raw || '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&quot;/g, '"')
    .replace(/&#039;/g, "'")
    .replace(/&amp;/g, '&')
    .replace(/&mdash;|&#8212;/g, '-')
    .replace(/\r/g, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/** Judul terbaik: English > Romaji > Native. */
function pickTitle(titles) {
  if (!titles) return 'Tanpa Judul';
  return titles.english || titles.romaji || titles.native || 'Tanpa Judul';
}

/** Ubah entri AniList -> bentuk internal. */
function fromAnilist(m) {
  const airing = m.nextAiringEpisode;
  return {
    id: String(m.id),
    title: pickTitle(m.title),
    titleRomaji: (m.title && m.title.romaji) || null,
    titleNative: (m.title && m.title.native) || null,
    // AniList pakai skala 0-100, sama seperti Jikan yang dikali 10.
    score: m.averageScore || null,
    episodes: m.episodes || null,
    episodeDuration: m.duration || null,
    status: m.status || null,
    year: m.seasonYear || null,
    season: m.season || null,
    format: m.format || null,
    genres: m.genres || [],
    popularity: m.popularity || 0,
    cover: (m.coverImage && (m.coverImage.large || m.coverImage.medium)) || null,
    synopsis: cleanDesc(m.description),
    studio: (m.studios && m.studios.nodes && m.studios.nodes[0] && m.studios.nodes[0].name) || null,
    trailer: m.trailer && m.trailer.site === 'youtube'
      ? 'https://www.youtube.com/watch?v=' + m.trailer.id
      : null,
    url: m.siteUrl || null,
    nextEpisode: airing
      ? { episode: airing.episode, timeUntil: airing.timeUntilAiring }
      : null,
    source: 'anilist',
  };
}

/* ---------- Jikan (cadangan) ---------- */

async function searchJikan(query, limit) {
  const url = `${JIKAN}/anime?q=${encodeURIComponent(query)}&limit=${limit || 3}&order_by=score`;
  const json = await requestJson(url, {
    headers: { 'User-Agent': UA, Accept: 'application/json' },
    timeout: 10000,
    retries: 0,
  });
  const list = (json && json.data) || [];
  return list.map((a) => ({
    id: String(a.mal_id),
    title: a.title || a.title_english || a.title_japanese,
    titleRomaji: a.title || null,
    titleNative: a.title_japanese || null,
    score: a.score ? a.score * 10 : null, // skala Jikan 0-10 -> 0-100
    episodes: a.episodes || null,
    episodeDuration: a.duration ? String(a.duration).replace(' per ep', '') : null,
    status: a.status || null,
    year: a.year || null,
    season: a.season || null,
    format: a.type || null,
    genres: (a.genres || []).map((g) => g.name),
    popularity: a.members || 0,
    cover: (a.images && a.images.jpg && a.images.jpg.large_image_url) || null,
    synopsis: cleanDesc(a.synopsis),
    studio: (a.studios && a.studios[0] && a.studios[0].name) || null,
    trailer: null,
    url: a.url || null,
    nextEpisode: null,
    source: 'jikan',
  }));
}

/* ---------- Pencarian ---------- */

/** Cari anime. AniList dulu, Jikan sebagai cadangan. */
async function searchAnime(query) {
  const q = String(query || '').trim();
  if (!q) return { found: false, reason: 'empty' };
  if (q.length > MAX_QUERY) return { found: false, reason: 'toolong' };

  let results = [];
  const errors = [];

  try {
    const data = await requestJson(ANILIST, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'User-Agent': UA },
      timeout: TIMEOUT,
      retries: 0,
      body: { query: SEARCH_QUERY, variables: { s: q, limit: 3 } },
    });
    const media = data && data.data && data.data.Page && data.data.Page.media;
    if (Array.isArray(media)) results = media.map(fromAnilist);
    if (!results.length && data && data.errors) {
      errors.push('anilist: ' + JSON.stringify(data.errors).slice(0, 80));
    }
  } catch (err) {
    errors.push('anilist: ' + String(err.message).slice(0, 60));
  }

  // Jikan hanya dicoba kalau AniList tidak memberi apa-apa.
  if (!results.length) {
    try {
      results = await searchJikan(q, 3);
    } catch (err) {
      errors.push('jikan: ' + String(err.message).slice(0, 60));
    }
  }

  if (!results.length) {
    return { found: false, reason: errors.length ? 'unavailable' : 'notfound', errors };
  }

  return { found: true, track: results[0], alternatives: results.slice(1), errors };
}

/** Unduh cover untuk dikirim sebagai gambar. */
async function fetchCover(url) {
  if (!url) return null;
  return requestBuffer(url, { timeout: 12000, maxBytes: COVER_MAX_BYTES, useCache: true });
}

module.exports = {
  searchAnime,
  fetchCover,
  cleanDesc,
  pickTitle,
  fromAnilist,
  MAX_QUERY,
};