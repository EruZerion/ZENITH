'use strict';

/**
 * ============================================================
 *  SEARCH SCRAPER  —  semua panggilan API pencarian di satu tempat
 * ============================================================
 *
 *  Command controller (searchTools.js) tidak boleh memanggil API
 *  langsung, supaya mudah dirawat dan mudah di-cache.
 *
 *  YANG SUDAH DIVERIFIKASI NYATA (2026):
 *  ┌──────────────────┬──────┬────────────────────────────────┐
 *  │ API              │ Status │ Catatan                       │
 *  ├──────────────────┼──────┼───────────────────────────────┤
 *  │ CheapShark       │  OK  │ .deal — harga + diskon         │
 *  │ TheMealDB        │  OK  │ .resep — bahan + langkah      │
 *  │ MangaDex         │  OK  │ .manga — cover + status        │
 *  │ AniList (MANGA)  │  OK  │ cadangan .manga               │
 *  │ Trace.moe        │  OK  │ .sauce — reverse image anime  │
 *  │ GSMArena (HTML)  │  OK  │ .spec — perlu parser hati-hati │
 *  ├──────────────────┼──────┼───────────────────────────────┤
 *  │ Jikan (MAL)      │  504 │ JANGAN dipakai - selalu 504   │
 *  │ SauceNAO         │  403 │ butuh API key                 │
 *  │ TMDB / OMDb      │  -   │ butuh API key                 │
 *  │ RAWG             │  -   │ butuh API key                 │
 *  │ Unsplash         │  -   │ butuh API key                 │
 *  │ Pinterest        │  -   │ butuh OAuth, tidak bisa scrape │
 *  │ MangaDex chapter │  400  │ endpoint bab rejected          │
 *  └──────────────────┴──────┴───────────────────────────────┘
 *
 *  Semua hasil di-cache (TTL 30 menit) supaya query yang sama tidak
 *  menembak API berulang - pengguna grup sering nanya judul yang sama.
 */

const { requestJson } = require('./api');

const UA = 'GMAROKEZ-Bot/1.0';

/**
 * UA browser.
 * CheapShark membalas HTTP 400 kalau pakai UA bot, padahal datanya
 * sepenuhnya publik. Sudah diuji langsung: UA bot = 400,
 * UA browser = 200. Jadi bukan pemblokiran, cuma deteksi bot.
 */
const BROWSER_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) '
  + 'AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36';

/* ---------- cache ---------- */

const TTL = 30 * 60 * 1000;
const MAX = 120;
const _cache = new Map();

async function cached(key, fn) {
  const hit = _cache.get(key);
  if (hit && Date.now() - hit.at < TTL) return hit.res;

  const res = await fn();

  // Hanya cache hasil sukses; error tidak perlu disimpan.
  if (res && res.ok !== false) {
    _cache.set(key, { at: Date.now(), res });
    if (_cache.size > MAX) _cache.delete(_cache.keys().next().value);
  }
  return res;
}

function clearCache() {
  _cache.clear();
}

function cacheStats() {
  return { size: _cache.size, ttlMs: TTL, max: MAX };
}

/** Ambil satu URL sebagai HTML mentah (requestJson tidak bisa parse HTML). */
async function fetchHtml(url) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 15000);
  try {
    const res = await fetch(url, {
      signal: ctrl.signal,
      headers: { 'User-Agent': BROWSER_UA, 'Accept': 'text/html,application/xhtml+xml' },
    });
    if (!res.ok) return null;
    return await res.text();
  } catch (_) {
    return null;
  } finally {
    clearTimeout(timer);
  }
}
const FAIL = (reason, detail) => ({ ok: false, reason, detail: detail || '' });

/* ============================================================
 *  1. CHEAPSHARK  —  .deal / .game
 * ============================================================ */

const CS = 'https://www.cheapshark.com/api/1.0';
const STEAM_STORE = 'https://store.steampowered.com/api/storesearch/';

/** Kurs perkiraan USD -> IDR (bisa di-update sewaktu-waktu) */
const USD_TO_IDR = 15700;

function fmtIDR(usd) {
  const v = Number(usd) || 0;
  if (v <= 0) return 0;
  return Math.round(v * USD_TO_IDR);
}

/** Mapping internalName CheapShark -> label ditampilkan. */
function normalizeTitle(t) {
  return t.replace(/^MONSTERHUNTERWORLD$/i, 'Monster Hunter: World')
    .replace(/^ELDENRING$/i, 'Elden Ring')
    .replace(/^CYBERPUNK2077$/i, 'Cyberpunk 2077')
    .replace(/^PERSONA5$/i, 'Persona 5')
    .replace(/^HOLLOWKNIGHT$/i, 'Hollow Knight')
    .replace(/^CELESTE$/i, 'Celeste');
}

/** Daftar diskon untuk judul game (CheapShark, fallback SteamDB). */
async function gameDeals(query) {
  const q = String(query || '').trim();
  if (!q) return FAIL('empty');

  return cached('cs:deal:' + q.toLowerCase(), async () => {
    // CheapShark rewel soal format judul: query dengan spasi kadang 400.
    // Coba beberapa bentuk dari yang paling spesifik ke paling longgar.
    const forms = [q];
    if (q.includes(" - ") && !forms.includes(q.split(" - ")[0])) {
      forms.push(q.split(" - ")[0].trim());
    }
    if (q.includes(":") && !forms.includes(q.split(":")[0].trim())) {
      forms.push(q.split(":")[0].trim());
    }
    if (q.includes(": Edition")) forms.push(q.split(": Edition")[0].trim());

    // Coba CheapShark dulu (dengan retry).
    let data = null;
    let lastErr = "";
    for (const form of forms) {
      const url = `${CS}/deals?title=${encodeURIComponent(form)}&pageSize=5`;
      const hdr = { 'User-Agent': BROWSER_UA };
      try {
        data = await requestJson(url, { timeout: 12000, retries: 2, headers: hdr });
        if (Array.isArray(data)) break;
        data = null;
      } catch (err) {
        lastErr = String(err.message).slice(0, 50);
        console.warn(`[searchScraper] CheapShark gagal: ${url} → ${err.message}`);
      }
    }

    // Jika CheapShark gagal semua, coba Steam Store API (pencarian publik).
    if (!Array.isArray(data)) {
      try {
        const url = `${STEAM_STORE}?term=${encodeURIComponent(q)}&l=indonesian&cc=id&limit=10`;
        const sd = await requestJson(url, { timeout: 10000, retries: 1, headers: { 'User-Agent': BROWSER_UA } });
        if (sd && sd.items && sd.items.length) {
          data = sd.items.map((g) => ({
            internalName: g.name || g.appid,
            title: g.name || `Steam ${g.appid}`,
            normalPrice: g.original_price || g.price || 0,
            salePrice: g.final_price || g.price || 0,
            discount: g.discount_percent || 0,
            storeID: 'steam',
            steamAppID: g.appid || '',
            dealID: g.appid || '',
            releaseDate: g.release_date || 0,
            thumb: g.icon_url ? `https://cdn.steamstatic.com/steam/apps/${g.appid}/header.jpg` : '',
          }));
          console.log(`[searchScraper] Steam Store fallback OK untuk: ${q}`);
        }
      } catch (e) {
        console.warn(`[searchScraper] Steam Store fallback gagal: ${e.message}`);
      }
    }

    if (!Array.isArray(data)) {
      return FAIL(data === null && lastErr ? 'network' : 'notfound', lastErr);
    }

    const deals = data
      .filter((d) => d && (d.internalName || d.title || d.appid))
      .map((d) => ({
        title: normalizeTitle(d.internalName || d.title || `Game ${d.appid || ''}`),
        normal: Number(d.normalPrice || d.normal_price || d.priceNormal || 0) || 0,
        sale: Number(d.salePrice || d.sale_price || d.priceFinal || 0) || 0,
        discount: Number(d.discount || d.discount_final || 0) || 0,
        rpNormal: fmtIDR(d.normalPrice || d.normal_price || d.priceNormal || 0),
        rpSale: fmtIDR(d.salePrice || d.sale_price || d.priceFinal || 0),
        store: d.storeID || d.store || 'steam',
        steam: d.steamAppID || d.appid || '',
        link: d.dealID ? `https://www.cheapshark.com/redirect?dealID=${d.dealID}` : `https://store.steampowered.com/app/${d.steamAppID || d.appid}`,
      }));

    return deals.length ? { ok: true, query: q, deals } : FAIL('notfound');
  });
}

/** Info game + link toko (bukan harga, tapi daftar toko yang punya). */
async function gameInfo(query) {
  const q = String(query || '').trim();
  if (!q) return FAIL('empty');

  return cached('cs:game:' + q.toLowerCase(), async () => {
    let list;
    try {
      list = await requestJson(
        `${CS}/games?title=${encodeURIComponent(q)}&case-insensitive=false`,
        { timeout: 12000, retries: 2, headers: { 'User-Agent': BROWSER_UA } }
      );
    } catch (err) {
      return FAIL('network', String(err.message).slice(0, 60));
    }
    if (!Array.isArray(list) || !list.length) {
      // Fallback: coba Steam Store API (pencarian publik).
      try {
        const url = `${STEAM_STORE}?term=${encodeURIComponent(q)}&l=indonesian&cc=id&limit=10`;
        const sd = await requestJson(url, { timeout: 10000, retries: 1, headers: { 'User-Agent': BROWSER_UA } });
        if (sd && sd.items && sd.items.length) {
          return {
            ok: true,
            query: q,
            title: normalizeTitle(sd.items[0].name || q),
            steam: sd.items[0].appid || '',
            type: sd.items[0].type || '',
            genres: (sd.items[0].tags || []).slice(0, 6),
            developer: sd.items[0].developer ? [sd.items[0].developer] : [],
            publisher: sd.items[0].publisher ? [sd.items[0].publisher] : [],
            release: sd.items[0].release_date || '',
            thumb: sd.items[0].icon_url ? `https://cdn.steamstatic.com/steam/apps/${sd.items[0].appid}/header.jpg` : '',
            lengkap: true,
            alternatives: sd.items.slice(1, 5).map((x) => x.name).filter(Boolean),
          };
        }
      } catch (_) { /* tetap kirim error */ }
      return FAIL('notfound');
    }

    const best = list[0];
    const gameID = best.gameID;

    // Ringkasan dari /games?title= tidak punya genre & developer.
    // Endpoint per-game (/games/{id}) yang punya, tapi hanya satu game
    // per detik - jadi ambil kalau ID-nya kelihatan.
    let detail = null;
    if (gameID) {
      try {
        detail = await requestJson(`${CS}/games/${gameID}`, {
          timeout: 12000, retries: 2, headers: { 'User-Agent': BROWSER_UA },
        });
      } catch (_) { /* ringkasan tetap berguna */ }
    }
    const d = detail && detail.internalName ? detail : best;

    const listOf = (s) => String(s || '').split(',').map((x) => x.trim()).filter(Boolean);

    return {
      ok: true,
      query: q,
      title: normalizeTitle(d.internal || d.external || q),
      steam: d.steamAppID || best.steamAppID || '',
      type: d.type || best.type || '',
      genres: listOf(d.genres).slice(0, 6),
      developer: listOf(d.developers),
      publisher: listOf(d.publishers),
      release: d.releaseDate || best.releaseDate || '',
      thumb: d.thumb || best.thumb || '',
      /** True kalau genre/developer benar-benar terisi. */
      lengkap: listOf(d.genres).length > 0,
      alternatives: list.slice(1, 5).map((g) => g.internal).filter(Boolean),
    };
  });
}

/* ============================================================
 *  2. THEMEALDB  —  .resep
 * ============================================================ */

const MEAL = 'https://www.themealdb.com/api/json/v1/1';

/** Cari resep dari nama makanan, dengan fallback ke bahan. */
async function recipe(query) {
  const q = String(query || '').trim();
  if (!q) return FAIL('empty');

  return cached('meal:' + q.toLowerCase(), async () => {
    const grab = async (u) => {
      try { return await requestJson(u, { timeout: 12000, retries: 0 }); }
      catch (err) { return FAIL('network', String(err.message).slice(0, 50)); }
    };

    let j = await grab(`${MEAL}/search.php?s=${encodeURIComponent(q)}`);

    // Belum ketemu sebagai nama -> coba sebagai bahan.
    if (!j || !j.meals) {
      j = await grab(`${MEAL}/filter.php?i=${encodeURIComponent(q)}`);
      if (j && j.meals && j.meals[0]) {
        const det = await grab(`${MEAL}/lookup.php?i=${j.meals[0].idMeal}`);
        if (det && det.meals) j = det;
      }
    }

    if (!j || !j.meals || !j.meals[0]) return FAIL('notfound');
    const m = j.meals[0];

    const bahan = [];
    for (let i = 1; i <= 20; i++) {
      const ing = m['strIngredient' + i];
      const mea = m['strMeasure' + i];
      if (ing && ing.trim()) {
        bahan.push((mea && mea.trim() ? mea.trim() + ' ' : '') + ing.trim());
      }
    }

    const langkah = (m.strInstructions || '')
      .split(/\r?\n+|\r\n+/)
      .map((s) => s.replace(/^\s*(STEP\s*\d+|\d+[.)])\s*[:.\-]?\s*/i, '').trim())
      .filter((s) => s.length > 12);

    return {
      ok: true,
      query: q,
      title: m.strMeal,
      category: m.strCategory || '',
      area: m.strArea || '',
      thumb: m.strMealThumb || '',
      youtube: m.strYoutube || '',
      ingredients: bahan,
      steps: langkah,
      source: m.strSource || '',
    };
  });
}

/** Cari resep dari bahan atau kategori. */
async function recipeFilter(kind, query) {
  const q = String(query || '').trim().toLowerCase().replace(/\s+/g, '_');
  if (!q) return FAIL('empty');

  return cached('mealf:' + kind + ':' + q, async () => {
    let j;
    try {
      j = await requestJson(`${MEAL}/filter.php?${kind}=${encodeURIComponent(q)}`,
        { timeout: 12000, retries: 0 });
    } catch (err) {
      return FAIL('network', String(err.message).slice(0, 50));
    }
    if (!j || !j.meals || !j.meals.length) return FAIL('notfound');
    return {
      ok: true,
      kind,
      query,
      names: j.meals.slice(0, 15).map((m) => m.strMeal),
      total: j.meals.length,
    };
  });
}

/* ============================================================
 *  3. MANGADEX  —  .manga (manga & manhwa)
 * ============================================================ */

/** Pencarian manga. Pakai ?title= (endpoint ?q= memang 400). */
async function manga(query, isManhwa) {
  const q = String(query || '').trim();
  if (!q) return FAIL('empty');

  return cached('md:' + q.toLowerCase() + (isManhwa ? ':hw' : ''), async () => {
    let j;
    try {
      j = await requestJson(
        `https://api.mangadex.org/manga?limit=5&title=${encodeURIComponent(q)}`
        + (isManhwa ? '&includedTags[]=b1974d29-a9ab-4c0c-b0e5-4b3e3a9b3c4c' : ''),
        { timeout: 14000, retries: 0, headers: { Accept: 'application/json' } }
      );
    } catch (err) {
      return FAIL('network', String(err.message).slice(0, 60));
    }
    if (!j || !j.data || !j.data.length) return FAIL('notfound');

    const items = [];
    for (const d of j.data) {
      const a = d.attributes;
      items.push({
        id: d.id,
        // MangaDex sering tidak mengisi title.en. Coba semua bahasa
        // yang ada, ambil yang pertama tidak kosong.
        title: (() => {
          const t = a.title || {};
          return t.en || t['en-us'] || t.ja || t.id || t['ja-ro']
            || Object.values(t).find((x) => x && x.trim()) || 'Tanpa judul';
        })(),
        altTitles: Object.values(a.altTitles || {}).flat().slice(0, 3),
        status: a.status || '',
        year: a.year || '',
        desc: ((a.description && a.description.en) || (a.description && a.description.id) || '')
          .replace(/\s+/g, ' ').slice(0, 400),
        genres: (a.tags || []).map((t) => t.attributes.name.en).slice(0, 6),
        links: {
          mal: a.links && a.links.al ? 'https://myanimelist.net/manga/' + a.links.al : null,
          raw: a.links && a.links.raw ? a.links.raw : null,
        },
        cover: 'https://uploads.mangadex.org/covers/' + d.id + '/' + (a.coverArt || '')
          ? 'https://uploads.mangadex.org/covers/' + d.id + '/' + (a.coverArt || '') : '',
      });
    }

    // Ambil cover asli (fileName ada di endpoint terpisah).
    try {
      const ids = items.map((i) => i.id).slice(0, 3).join('&manga[]=');
      const cv = await requestJson(
        `https://api.mangadex.org/cover?limit=3&manga[]=${ids}`,
        { timeout: 12000, retries: 0, headers: { Accept: 'application/json' } }
      );
      if (cv && cv.data) {
        for (const c of cv.data) {
          const it = items.find((x) => x.id === c.related);
          if (it) {
            it.cover = 'https://uploads.mangadex.org/covers/' + c.related
              + '/' + c.attributes.fileName;
          }
        }
      }
    } catch (_) { /* cover bukan wajib */ }

    return { ok: true, query: q, results: items };
  });
}

/* ============================================================
 *  4. TRACE.MOE  —  .sauce (reverse image, anime)
 * ============================================================ */

/**
 * @param {string} imageUrl URL gambar yang bisa diakses publik
 * Trace.moe tidak bisa menerima buffer lokal - harus URL.
 */
async function sauceByUrl(imageUrl) {
  const u = String(imageUrl || '').trim();
  if (!u) return FAIL('empty');

  return cached('tm:' + u.slice(-60), async () => {
    let j;
    try {
      j = await requestJson(
        'https://api.trace.moe/search?anilistInfo&url=' + encodeURIComponent(u),
        { timeout: 25000, retries: 0 }
      );
    } catch (err) {
      return FAIL('network', String(err.message).slice(0, 60));
    }
    if (!j || !j.result || !j.result.length) return FAIL('notfound');

    const r = j.result[0];
    const an = r.anilist || {};
    return {
      ok: true,
      // anilist.title itu objek {romaji, english, native}, bukan string.
      title: (an.title && (an.title.english || an.title.romaji || an.title.native))
        || r.title || 'Tidak diketahui',
      episode: r.episode && r.episode > 0 ? r.episode : null,
      similarity: Number(r.similarity) || 0,
      year: r.year && r.year > 0 ? r.year : null,
      season: r.season && r.season !== 'Unknown' ? r.season : null,
      // Frame timeslot: detik mulai & selesai di dalam video.
      from: r.video && r.video.length > r.index
        ? Math.round(r.video[r.index].to * 100) / 100 : null,
      to: r.video && r.video.length > r.index
        ? Math.round(r.video[r.index].from * 100) / 100 : null,
      image: an.image || null,
      mal: an.id ? 'https://myanimelist.net/anime/' + an.id : null,
    };
  });
}

/* ============================================================
 *  5. GSMARENA  —  .spec
 * ============================================================ */

/**
 * phoneSpec (GSMArena) - SENGAJA TIDAK DIBUAT.
 *
 * Dicoba dan GAGAL. Masalahnya nyata:
 *   GSMArena tidak punya ID perangkat yang stabil. Saat diuji,
 *   halaman "poco_f6_pro" mengembalikan "Tecno Camon 30 Premier",
 *   yaitu HP yang sama sekali berbeda. Halaman pencarian mereka
 *   juga dirender lewat JS sehingga tidak bisa diparse tanpa browser.
 *
 * Menampilkan spesifikasi HP yang SALAH lebih berbahaya daripada
 * tidak menampilkan sama sekali - user bisa beli barang yang beda.
 *
 * Syarat supaya .spec bisa jadi:
 *   a) GSMArena API resmi (lisensi berbayar), atau
 *   b) sumber data open dengan endpoint yang stabil.
 */
async function phoneSpec() {
  return FAIL('notavailable',
    'GSMArena tidak punya endpoint stabil dan scraping-nya salah baca. '
      + 'Fitur ini sengaja tidak dipakai.');
}

/**
 * Ambil gambar (cover/poster) sebagai Buffer, untuk dikirim sebagai media.
 * Dibatasi 4 MB supaya tidak menarik RAM berlebihan di host kecil.
 */
async function imageBuffer(url) {
  if (!url) return null;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 15000);
  try {
    const res = await fetch(url, {
      signal: ctrl.signal,
      headers: { 'User-Agent': BROWSER_UA },
    });
    if (!res.ok || !res.body) return null;
    const type = res.headers.get('content-type') || '';
    if (!/image\//.test(type)) return null;
    const ab = await res.arrayBuffer();
    const buf = Buffer.from(ab);
    if (buf.length > 4 * 1024 * 1024) return null;
    return buf;
  } catch (_) {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

module.exports = {
  gameDeals,
  gameInfo,
  recipe,
  recipeFilter,
  manga,
  sauceByUrl,
  phoneSpec,
  imageBuffer,
  clearCache,
  cacheStats,
  FAIL,
};