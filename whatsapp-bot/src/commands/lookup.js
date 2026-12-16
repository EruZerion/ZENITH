'use strict';

/**
 * ============================================================
 *  SEARCH & LOOKUP  —  .anime / .kbbi / .jadwalsholat
 * ============================================================
 *
 *  PURE UTILITY: tidak memakai koin/poin/RPG, tidak menyentuh `state`.
 *
 *  Sumber (semuanya gratis, tanpa API key):
 *    .anime         AniList GraphQL  (+ Jikan sebagai cadangan)
 *    .kbbi          Wikipedia ID + Wikidata (KBBI resmi tidak bisa diakses)
 *    .jadwalsholat  MyQuran v2
 */

const anime = require('../lib/animeSearch');
const kamus = require('../lib/kamus');
const sholat = require('../lib/sholat');
const { BRAND } = require('../lib/gmarokezData');

const CREDIT = BRAND.credit;

/** Potong aman untuk WhatsApp. */
function clip(text, max) {
  const s = String(text || '');
  return s.length > max ? s.slice(0, max - 30) + '…(dipotong)' : s;
}

/* ============================================================
 *  .anime <judul>
 * ============================================================ */

/** Terjemahkan status AniList ke bahasa manusia. */
function statusID(status) {
  const map = {
    FINISHED: 'Selesai',
    RELEASING: 'Sedang tayang',
    NOT_YET_RELEASED: 'Belum tayang',
    CANCELLED: 'Dibatalkan',
    HIATUS: 'Hiatus',
  };
  return map[status] || status || '-';
}

/** Terjemahkan format. */
function formatID(f) {
  const map = {
    TV: 'TV', TV_SHORT: 'TV Pendek', MOVIE: 'Film', OVA: 'OVA',
    ONA: 'ONA', SPECIAL: 'Special', MUSIC: 'Musik',
  };
  return map[f] || f || '-';
}

/** Susun card anime. */
function buildAnimeCard(t) {
  const baris = [];

  const judul = [t.title];
  if (t.titleNative && t.titleNative !== t.title) judul.push('(' + t.titleNative + ')');
  baris.push('\u{1F3AC} *' + judul.join(' ') + '*');

  if (t.score != null) {
    // Skala AniList 0-100 -> tampil sebagai 0-10 biar biasa dibaca.
    const nilai = (t.score / 10).toFixed(1);
    baris.push('\u{1F31F} Skor     : *' + nilai + '/10*');
  }
  if (t.episodes) baris.push('\u{1F4E6} Episode  : ' + t.episodes);
  baris.push('\u{1F4CB} Status   : ' + statusID(t.status));
  if (t.year) {
    const musim = t.season ? ' ' + t.season.charAt(0) + t.season.slice(1).toLowerCase() : '';
    baris.push('\u{1F4C5} Rilis    : ' + t.year + musim);
  }
  if (t.format) baris.push('\u{1F3AD} Format   : ' + formatID(t.format));
  if (t.episodeDuration) baris.push('\u23F1️ Durasi   : ' + t.episodeDuration + ' menit/ep');
  if (t.studio) baris.push('\u{1F3E6} Studio   : ' + t.studio);

  if (t.genres && t.genres.length) {
    baris.push('\u{1F3AD} Genre    : ' + t.genres.slice(0, 5).join(', '));
    if (t.genres.length > 5) baris.push('           +' + (t.genres.length - 5) + ' genre lain');
  }

  if (t.nextEpisode) {
    baris.push('\u{1F4E5} Berikutnya: Episode ' + t.nextEpisode.episode
      + ' (' + t.nextEpisode.timeUntil + ')');
  }

  if (t.synopsis) {
    baris.push('', '*Sinopsis:*');
    baris.push(clip(t.synopsis, 700));
  }

  baris.push('', '\u{1F517} ' + (t.url || 'https://anilist.co'));
  if (t.trailer) baris.push('\u{1F3B6} Trailer: ' + t.trailer);
  baris.push('_Sumber: ' + (t.source === 'jikan' ? 'Jikan/MAL' : 'AniList') + '_');

  return baris.join('\n');
}

async function animeCmd(ctx) {
  try {
    const query = (ctx.rawArgs || []).join(' ').trim();
    if (!query) {
      return ctx.reply(
        '\u{1F3AC} *Cari Anime*\n\n' +
          'Format: `.anime <judul>`\n' +
          'Contoh: `.anime Cowboy Bebop` | `.anime Kimetsu no Yaiba`\n' +
          '_Data dari AniList (gratis, tanpa API key)._'
      );
    }

    const res = await anime.searchAnime(query);
    if (!res.found) {
      if (res.reason === 'empty') return ctx.reply('❌ Judulnya kosong.');
      if (res.reason === 'toolong') {
        return ctx.reply('❌ Judul terlalu panjang (maks ' + anime.MAX_QUERY + ' karakter).');
      }
      if (res.reason === 'unavailable') {
        return ctx.reply(
          '⚠️ *Sumber data sedang bermasalah.*\n' +
          'API anime tidak mesedang tidak merespons.\n' +
          'Coba lagi beberapa saat lagi.'
        );
      }
      return ctx.reply(
        '❌ *Anime "' + query + '" tidak ditemukan.*\n' +
        'Coba judul lain, atau pakai judul Inggris/Jepang.'
      );
    }

    const t = res.track;
    const card = buildAnimeCard(t);

    // Kirim cover dulu kalau ada.
    if (t.cover) {
      const img = await anime.fetchCover(t.cover);
      if (img && ctx.sock && ctx.sock.sendMessage) {
        try {
          await ctx.sock.sendMessage(ctx.jid, {
            image: img,
            caption: '\u{1F3AC} ' + t.title,
          });
          return ctx.reply(card + '\n\n' + CREDIT);
        } catch (_) { /* jatuh ke teks saja */ }
      }
    }

    return ctx.reply(card + '\n\n' + CREDIT);
  } catch (err) {
    console.error('[anime] error:', err.message);
    return ctx.reply('❌ Gagal mencari anime: ' + err.message);
  }
}

/* ============================================================
 *  .kbbi <kata>
 * ============================================================ */

async function kbbiCmd(ctx) {
  try {
    const query = (ctx.rawArgs || []).join(' ').trim();
    if (!query) {
      return ctx.reply(
        '\u{1F4D6} *Cari Arti Kata*\n\n' +
          'Format: `.kbbi <kata>`\n' +
          'Contoh: `.kbbi air` | `.kbbi integritas` | `.kbbiintegritas`\n' +
          '_Definisi dari Wikipedia ID + kelas kata dari Wikidata._\n' +
          '_Catatan: KBBI resmi Kemdikbud tidak punya API publik._'
      );
    }

    const res = await kamus.defineWord(query);
    if (!res.ok) {
      if (res.reason === 'empty') return ctx.reply('❌ Kata kosong.');
      if (res.reason === 'toolong') {
        return ctx.reply('❌ Terlalu panjang (maks ' + kamus.MAX_QUERY + ' karakter).');
      }
      return ctx.reply(
        '❌ *Arti "' + query + '" tidak ditemukan.*\n' +
        'Coba huruf besar di awal kata.'
      );
    }

    const baris = [];
    baris.push('\u{1F4D6} *' + res.word + '*');
    if (res.pos) {
      baris.push((res.pos.emoji || '\u{1F4D6}') + ' Kelas kata: ' + res.pos.label);
    }
    baris.push('', clip(res.extract, 1200));
    baris.push('', '\u{1F517} ' + res.url);
    baris.push('_Sumber: Wikipedia ID' + (res.pos ? ' + Wikidata' : '') + '_');

    return ctx.reply(baris.join('\n'));
  } catch (err) {
    console.error('[kbbi] error:', err.message);
    return ctx.reply('❌ Gagal mencari definisi: ' + err.message);
  }
}

/* ============================================================
 *  .jadwalsholat <kota>
 * ============================================================ */

async function jadwalsholatCmd(ctx) {
  try {
    const city = (ctx.rawArgs || []).join(' ').trim();
    if (!city) {
      return ctx.reply(
        '\u{1F54C} *Jadwal Sholat*\n\n' +
          'Format: `.jadwalsholat <kota>`\n' +
          'Contoh: `.jadwalsholat Jakarta` | `.jadwalsholat Bandung`\n' +
          '_Data hari ini dari MyQuran (gratis, tanpa API key)._'
      );
    }

    const res = await sholat.getJadwal(city);
    if (!res.ok) {
      if (res.reason === 'notfound') {
        return ctx.reply(
          '❌ *Kota "' + city + '" tidak ditemukan.*\n' +
          'MyQuran punya 518 kota/kabupaten.\n' +
          'Coba: `.jadwalsholat Jakarta`'
        );
      }
      return ctx.reply('❌ Server jadwal tidak merespons. Coba lagi nanti.');
    }

    const j = res.jadwal;
    const label = res.city.area && res.city.area !== res.city.name
      ? res.city.name + ' (' + res.city.area + ')'
      : res.city.name;

    const baris = [
      '\u{1F54C} *JADWAL SHOLAT*',
      '\u{1F4CD} ' + label,
      j.tanggal ? '\u{1F4C5} ' + j.tanggal : '',
      '',
    ].filter(Boolean);

    for (const row of sholat.wajib(j)) {
      baris.push(row[2] + ' *' + row[0].padEnd(8) + '* : ' + row[1]);
    }

    // Imsak & terbit sebagai info tambahan.
    const extra = [];
    if (j.imsak) extra.push(['Imsak', j.imsak]);
    if (j.terbit) extra.push(['Terbit', j.terbit]);
    if (extra.length) {
      baris.push('');
      for (const e of extra) baris.push('\u{1F550} ' + e[0].padEnd(8) + ' : ' + e[1]);
    }

    baris.push('', '_Sumber: MyQuran_');

    return ctx.reply(baris.join('\n'));
  } catch (err) {
    console.error('[jadwalsholat] error:', err.message);
    return ctx.reply('❌ Gagal mengambil jadwal: ' + err.message);
  }
}

module.exports = {
  anime: animeCmd,
  manga: animeCmd,
  kbbi: kbbiCmd,
  arti: kbbiCmd,
  kamus: kbbiCmd,
  jadwalsholat: jadwalsholatCmd,
  sholat: jadwalsholatCmd,
  // internals untuk test
  _buildAnimeCard: buildAnimeCard,
  _statusID: statusID,
  _clip: clip,
};