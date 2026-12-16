'use strict';

/**
 * ============================================================
 *  SONG SEARCH  —  penyedia metadata lagu real-time
 * ============================================================
 *
 *  Kenapa DUA sumber?
 *  -----------------
 *  iTunes Search API itu gratis & tanpa API key, tapi katalognya
 *  TIDAK lengkap untuk musik Asia. Terbukti saat pengujian:
 *  `Racing into the Night` -> iTunes mengembalikan "Skinny Hamster"
 *  dan "INKYMAP", bukan original YOASOBI. Lagunya sendiri tidak ada
 *  di Apple Music (yang ada cuma versi Inggris & cover).
 *
 *  LRCLIB punya metadata + lirik tapi tidak punya artwork/link toko.
 *
 *  Jadi: iTunes untuk artwork & link resmi (kalau ada),
 *        LRCLIB untuk metadata cadangan + lirik.
 *        Metadata terbaik diambil dari skor tertinggi, bukan asal hasil pertama.
 *
 *  Aturan keras:
 *  - TIDAK PERNAH mengunduh file audio apa pun ke server.
 *    Hanya metadata, artwork (cover <=600px), dan link.
 *  - Tidak ada dependency baru. Pakai `requestJson` (native fetch).
 */

const { requestJson } = require('./api');

const UA = 'GMAROKEZ-Bot/1.0 (+https://github.com/)';
const ITUNES = 'https://itunes.apple.com/search';
const LRCLIB_GET = 'https://lrclib.net/api/get';
const LRCLIB_SEARCH = 'https://lrclib.net/api/search';

/** Batas bawah skor agar hasil tak relevan tidak ditampilkan. */
const MIN_SCORE = 34;

/**
 * Ambang lebih tinggi untuk pencarian enrichment (judul + artis).
 * Lebih ketat karena di sini hanya melengkapi, bukan mencari lagu baru.
 */
const ENRICH_MIN_SCORE = 60;

/** Maksimal 4 baris lirik (sesuai permintaan). */
const MAX_LYRIC_LINES = 4;

/* ============================================================
 *  UTILITAS TEKS
 * ============================================================ */

/** Normalisasi: lowercase, tanpa tanda baca, spasi rapi. */
function norm(s) {
  return String(s || '')
    .toLowerCase()
    .replace(/[''`]/g, "'")
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

/** Buang part dalam kurung dari judul: "Idol (Remix)" -> "Idol" */
function baseTitle(s) {
  return String(s || '')
    .replace(/\s*[\(\[][^\)\]]*[\)\]]\s*$/g, '')
    .trim();
}

/**
 * Skor kecocokan query vs sebuah track (0..~165).
 * Mengutamakan KECOCOKAN JUDUL, bukan urutan dari API.
 */
function scoreMatch(query, track) {
  const q = norm(query);
  const title = norm(track.trackName || track.title);
  const artist = norm(track.artistName);
  if (!q || !title) return 0;

  let s = 0;

  // Judul persis = sinyal terkuat.
  if (title === q) s += 100;
  else if (norm(baseTitle(track.trackName || track.title)) === q) s += 90;
  else if (q.includes(title) && title.length >= 4) s += 45;
  else if (title.includes(q) && q.length >= 4) s += 35;

  // Kata kunci yang cocok.
  const qWords = q.split(' ').filter((w) => w.length > 2);
  if (qWords.length) {
    const inTitle = qWords.filter((w) => title.split(' ').includes(w)).length;
    const inArtist = qWords.filter((w) => artist.split(' ').includes(w)).length;
    s += (inTitle / qWords.length) * 30;
    s += (inArtist / qWords.length) * 25;
  }

  // Orisinal lebih disembut daripada "Remix/Cover/Live/Version".
  const penanda = /\b(remix|cover|live|acoustic|instrumental|karaoke|mix)\b/;
  const t = title + ' ' + artist;
  if (penanda.test(t)) s -= 22;

  // "feat"/"ft" Penalty ringan supaya tidak mengalahkan track utama.
  if (/\b(feat|ft|with)\b/.test(title)) s -= 8;

  return Math.round(s);
}

/** Ambil 4 baris lirik terbaik sebagai teaser. Terima string atau array. */
function pickLyricLines(plain, max = MAX_LYRIC_LINES) {
  if (!plain) return [];
  if (!Array.isArray(plain) && typeof plain !== 'string') return [];

  const lines = (Array.isArray(plain) ? plain : String(plain).split('\n'))
    .map((l) => String(l).trim())
    .filter(Boolean);

  if (!lines.length) return [];

  // Kalau lagunya pendek (<= max baris), pakai semuanya.
  if (lines.length <= max) return lines.slice(0, max);

  // Skor tiap baris: Skor tiap baris: yang lebih panjang lebih informatif.
  const scored = lines.map((line, idx) => {
    const words = line.split(/\s+/);
    let s = Math.min(words.length, 12) * 2;
    if (words.length < 4) s -= 18;      // baris terlalu pendek, kurang informatif
    if (line.length < 15) s -= 15;
    if (/^\(.*\)$|^\[.*\]$/.test(line)) s -= 40; // marker (chorus)/(bridge)
    if (/[a-z]{12,}/.test(line)) s -= 25;         // satu kata raksasa (artefak OCR)
    // Seed deterministik supaya hasil sama tiap run.
    s += ((idx * 37) % 7);
    return { line, idx, s };
  });

  // Ambil yang terbaik, lalu urutkan KEMBALI sesuai posisi aslinya
  // supaya teaser tetap terasa seperti urutan lagunya.
  const top = scored
    .sort((a, b) => b.s - a.s)
    .slice(0, max)
    .sort((a, b) => a.idx - b.idx);

  return top.map((x) => x.line);
}

/** Format durasi detik -> "4:21" (gaya yang diminta, bukan "4m 21s"). */
const DASH = '-';

function formatDuration(sec) {
  const n = Number(sec);
  if (!Number.isFinite(n) || n < 0) return DASH;
  const s = Math.round(n);
  if (!s) return '-';
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${m}:${String(r).padStart(2, '0')}`;
}

/** Ambil tahun dari releaseDate iTunes ("2019-01-16T00:00:00Z"). */
function yearOf(releaseDate) {
  const m = String(releaseDate || '').match(/^(\d{4})/);
  return m ? m[1] : null;
}

/** iTunes hanya menyediakan artwork 30/60/100px — naikkan ke 600px. */
function artwork600(url) {
  if (!url) return null;
  return String(url).replace(/\/\d+x\d+bb\.(jpg|png)$/, '/600x600bb.$1');
}

/* ============================================================
 *  SUMBER DATA
 * ============================================================ */

/** Cari di iTunes -> array track mentah (tidak diurutkan). */
async function searchItunes(query, limit = 8) {
  const url = `${ITUNES}?term=${encodeURIComponent(query)}&entity=song&limit=${limit}`;
  const json = await requestJson(url, { headers: { 'User-Agent': UA }, timeout: 12000 });
  return (json && json.results) || [];
}

/** Cari di LRCLIB -> array metadata+lirik. */
async function searchLrclib(query) {
  const url = `${LRCLIB_SEARCH}?q=${encodeURIComponent(query)}`;
  const json = await requestJson(url, { headers: { 'User-Agent': UA }, timeout: 12000 });
  return Array.isArray(json) ? json : [];
}

/** Ambil lirik presisi via /api/get (metadata sudah diketahui). */
async function fetchLyrics({ trackName, artistName, albumName, duration }) {
  if (!trackName || !artistName) return null;
  const params = new URLSearchParams({
    track_name: trackName,
    artist_name: artistName,
  });
  if (albumName) params.set('album_name', albumName);
  if (duration) params.set('duration', String(Math.round(duration)));

  const json = await requestJson(`${LRCLIB_GET}?${params}`, {
    headers: { 'User-Agent': UA },
    timeout: 12000,
  });
  return json || null;
}

/* ============================================================
 *  PENYUSUNAN HASIL
 * ============================================================ */

/**
 * Beberapa sumber (LRCLIB) mengembalikan trackName == artistName
 * berisi "Judul - Artis", mis. "Bohemian Rhapsody - Queen".
 * Kalau tidak dipisah, kartu menampilkan artis yang salah.
 *
 * @returns {{title:string, artist:string}|null}
 */
function splitTitleArtist(rawTitle, rawArtist) {
  const t = String(rawTitle || "").trim();
  const a = String(rawArtist || "").trim();

  // Hanya kalau keduanya identik dan memcontains pemisah " - " / " - " / " - ".
  if (!t || norm(t) !== norm(a)) return null;

  const m = t.match(/^(.+?)\s+[-\u2013\u2014]\s+(.+)$/);
  if (!m) return null;

  const title = m[1].trim();
  const artist = m[2].trim();
  if (!title || !artist || title.length < 2 || artist.length < 2) return null;

  return { title, artist };
}

/** Ubah track iTunes -> bentuk internal yang seragam. */
function fromItunes(t, score) {
  return {
    title: t.trackName,
    artist: t.artistName,
    album: t.collectionName || null,
    year: yearOf(t.releaseDate),
    durationSec: t.trackTimeMillis ? Math.round(t.trackTimeMillis / 1000) : null,
    genre: t.primaryGenreName || null,
    artwork: artwork600(t.artworkUrl100),
    // Preview resmi Apple (30 detik, legal) — BUKAN unduhan lagu penuh.
    previewUrl: t.previewUrl || null,
    appleUrl: t.trackViewUrl || null,
    source: 'itunes',
    score,
  };
}

/** Ubah entri LRCLIB -> bentuk internal. */
function fromLrclib(t, score) {
  // Pisahkan dulu kalau judul & artis tercampur jadi satu string.
  const split = splitTitleArtist(t.trackName || t.name, t.artistName);

  return {
    title: split ? split.title : (t.trackName || t.name),
    artist: split ? split.artist : t.artistName,
    album: t.albumName || null,
    year: null, // LRCLIB tidak menyimpan tahun rilis
    durationSec: t.duration || null,
    genre: null,
    artwork: null,
    previewUrl: null,
    appleUrl: null,
    instrumental: Boolean(t.instrumental),
    lyrics: t.plainLyrics || null,
    lyricsSource: 'lrclib',
    source: 'lrclib',
    score,
  };
}

/**
 * Gabungkan kedua sumber per (judul + artis).
 *
 * Penting: entri dengan skor LEBIH RENDAH tidak boleh di-drop, karena
 * skor iTunes vs LRCLIB bisa beda jauh untuk lagu yang sama. Yang penting
 *dia digabung supaya artwork/link dari satu sumber dan lirik
 * dari sumber lain bisa menyatu.
 */
function merge(itunesItems, lrclibItems, query) {
  const byKey = new Map();

  const add = (item) => {
    const key = norm(item.title) + '|' + norm(item.artist);
    const prev = byKey.get(key);

    if (!prev) {
      byKey.set(key, item);
      return;
    }

    // Skor tertinggi jadi metadata utama.
    const primary = item.score > prev.score ? item : prev;
    const secondary = item.score > prev.score ? prev : item;

    // Lengkapi field kosong dari entri lain.
    for (const k of RICH_FIELDS) {
      if (!primary[k] && secondary[k]) primary[k] = secondary[k];
    }

    // Sumber: tetap iTunes kalau ada (lebih lengkap soal link).
    if (primary.source !== 'itunes' && secondary.source === 'itunes') {
      primary.source = 'itunes';
    }
    if (secondary.lyrics && !primary.lyricsSource) primary.lyricsSource = secondary.lyricsSource;

    byKey.set(key, primary);
  };

  for (const t of itunesItems) add(fromItunes(t, scoreMatch(query, t)));
  for (const t of lrclibItems) {
    add(fromLrclib(t, scoreMatch(query, {
      trackName: t.trackName || t.name,
      artistName: t.artistName,
    })));
  }

  return [...byKey.values()].sort((a, b) => b.score - a.score);
}

/** Field yang bisa dilengkapi dari sumber lain saat merge. */
const RICH_FIELDS = [
  'artwork', 'previewUrl', 'appleUrl', 'lyrics', 'lyricsSource',
  'year', 'genre', 'album', 'durationSec', 'instrumental',
];

/* ============================================================
 *  API UTAMA
 * ============================================================ */

/**
 * Cari satu lagu terbaik + liriknya.
 * @returns {Promise<{found:boolean, reason?:string, track?:object}>}
 */
async function searchSong(query) {
  const q = String(query || '').trim();
  if (!q) return { found: false, reason: 'empty' };

  // Jalankan dua sumber paralel supaya cepat.
  const [itunesItems, lrclibItems] = await Promise.all([
    searchItunes(q).catch(() => []),
    searchLrclib(q).catch(() => []),
  ]);

  const merged = merge(itunesItems, lrclibItems, q);
  const best = merged[0];

  if (!best || best.score < MIN_SCORE) return { found: false, reason: 'notfound' };

  // Isi data yang belum ada (artwork / tahun / link toko).
  await enrich(best);

  // Tekankan lirik: kalau hasil terbaik belum punya lirik, coba /api/get
  // dengan metadata yang tepat (durasi membantu presisi).
  if (!best.lyrics && !best.instrumental) {
    try {
      const lyr = await fetchLyrics({
        trackName: best.title,
        artistName: best.artist,
        albumName: best.album,
        duration: best.durationSec,
      });
      if (lyr && lyr.plainLyrics) {
        best.lyrics = lyr.plainLyrics;
        best.lyricsSource = 'lrclib-get';
        if (!best.album && lyr.albumName) best.album = lyr.albumName;
        if (lyr.instrumental) best.instrumental = true;
      }
    } catch (_) { /* lirik opsional, jangan gagalkan pencarian */ }
  }

  // Year dari iTunes Track; metadata terbaik datang dari LRCLIB, year masih null.
  return { found: true, track: best, candidates: merged.slice(0, 5) };
}


/**
 * Lengkapi field kosong dengan satu pencarian iTunes lagi, memakai
 * "judul + artis" dari hasil terbaik.
 *
 * Kenapa perlu? Karena katalog iTunes tidak selalu memuat lagu dengan
 * query asli. Contoh nyata: "Racing into the Night YOASOBI" tidak ada
 * di iTunes, TAPI ada sebagai "Racing Into The Night - YOASOBI".
 * Tanpa langkah ini kartu kehilangan cover album dan tahun rilis.
 */
async function enrich(track) {
  if (track.artwork && track.year && track.appleUrl) return;

  const probe = baseTitle(track.title) + " " + track.artist;
  const q = probe.trim();
  if (!q) return;

  let items = [];
  try {
    items = await searchItunes(q, 5);
  } catch (_) {
    return;
  }

  let best = null;
  let bestScore = -1;
  for (const t of items) {
    const s = scoreMatch(probe, t);
    if (s > bestScore) {
      bestScore = s;
      best = t;
    }
  }

  // Margin minimal: jangan ambil lagu yang hanya kebetulan mirip.
  if (!best || bestScore < ENRICH_MIN_SCORE) return;

  // JAGA-JAGA: iTunes sering menyatukan judul+artis, mis.
  // trackName = "Bohemian Rhapsody - Queen" (single) sementara
  // artistName = "Bohemian Rhapsody - Queen" juga. Kalau data itu
  // menimpa judul kita, kartu jadi salah (artis ikut jadi QString).
  // Karena itu HANYA field pendukung yang boleh diisi ulang di sini;
  // judul / artis / album dari hasil utama TIDAK boleh diubah.
  // Bandingkan judul TANPA bagian dalam kurung, supaya single
  // ("Bohemian Rhapsody - Queen") tetap bisa melengkapi artwork.
  if (norm(baseTitle(best.trackName)) !== norm(baseTitle(track.title))) return;

  if (!track.artwork && best.artworkUrl100) {
    track.artwork = artwork600(best.artworkUrl100);
  }
  if (!track.appleUrl && best.trackViewUrl) track.appleUrl = best.trackViewUrl;
  if (!track.previewUrl && best.previewUrl) track.previewUrl = best.previewUrl;
  if (!track.year) {
    const y = yearOf(best.releaseDate);
    if (y) track.year = y;
  }
  if (!track.genre && best.primaryGenreName) track.genre = best.primaryGenreName;
  if (!track.album && best.collectionName) track.album = best.collectionName;
}

/** Link pencarian resmi (butuh API key untuk link dalam, jadi pakai URL search). */
function buildLinks(track, query) {
  const q = encodeURIComponent(query || `${track.artist} ${track.title}`);
  const links = [];
  if (track.appleUrl) {
    links.push({ label: 'Apple Music', url: track.appleUrl });
  }
  links.push({ label: 'Spotify', url: `https://open.spotify.com/search/${q}` });
  links.push({ label: 'YouTube', url: `https://www.youtube.com/results?search_query=${q}` });
  links.push({ label: 'YouTube Music', url: `https://music.youtube.com/search?q=${q}` });
  return links;
}

module.exports = {
  searchSong,
  enrich,
  searchItunes,
  searchLrclib,
  fetchLyrics,
  merge,
  scoreMatch,
  pickLyricLines,
  formatDuration,
  yearOf,
  artwork600,
  norm,
  baseTitle,
  splitTitleArtist,
  buildLinks,
  MAX_LYRIC_LINES,
  MIN_SCORE,
  ENRICH_MIN_SCORE,
};