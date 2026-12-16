'use strict';

/**
 * ============================================================
 *  .song <judul>  —  GSKAR INFORMASI LAGU
 * ============================================================
 *
 *  Prinsip:
 *  - TIDAK PERNAH mengunduh file audio/mp3 ke server. Cuma metadata + link.
 *  - Card info disusun rapi,lalu lirik maksimal 4 baris sebagai teaser.
 *  - Semua request lewat `songSearch` (iTunes + LRCLIB, tanpa API key).
 *  - Kalau lagu tidak ketemu / instrumental / lirik kosong, tetap
 *    menampilkan info basicsong — tidak menggagalkan command.
 */

const {
  searchSong,
  pickLyricLines,
  formatDuration,
  buildLinks,
} = require('../lib/songSearch');
const { requestBuffer } = require('../lib/api');
const { BRAND } = require('../lib/gmarokezData');

const CREDIT = BRAND.credit;
const ARTWORK_MAX_BYTES = 400 * 1024; // cukup untuk thumbnail WA

/**
 * Susun teks card informasi.
 * @param {object} t  hasil songSearch.searchSong().track
 * @param {string} query
 */
function buildCard(t, query) {
  const lines = [
    `🎵 *${t.title}*`,
    '',
    `🎤 Artis    : ${t.artist}`,
  ];

  if (t.album) lines.push(`💿 Album    : ${t.album}`);
  if (t.year) lines.push(`📅 Tahun    : ${t.year}`);
  if (t.durationSec) lines.push(`⏱️ Durasi   : ${formatDuration(t.durationSec)}`);
  if (t.genre) lines.push(`🏷️ Genre    : ${t.genre}`);

  // Lirik.
  lines.push('');
  if (t.instrumental) {
    lines.push('🎼 *Lagu instrumental* — tidak ada lirik.');
  } else {
    const teaser = pickLyricLines(t.lyrics);
    if (teaser.length) {
      lines.push(`📜 *Cuplikan Lirik* (${teaser.length} baris):`);
      for (const l of teaser) lines.push(`"${l}"`);
    } else {
      lines.push('📜 Lirik tidak ditemukan untuk lagu ini.');
    }
  }

  // Link.
  lines.push('', '🎧 *Stream / Download:*');
  for (const link of buildLinks(t, query)) {
    lines.push(`• ${link.label}: ${link.url}`);
  }
  lines.push('', '_Metadata: iTunes + LRCLIB. Tidak ada file audio diunduh server._');

  return lines.join('\n');
}

/** Download artwork (hanya gambar, bukan audio) lalu kirim sebagai image. */
async function sendArtwork(ctx, artworkUrl) {
  if (!artworkUrl) return false;
  if (!ctx.sock || !ctx.sock.sendMessage) return false;
  try {
    const buf = await requestBuffer(artworkUrl, {
      maxBytes: ARTWORK_MAX_BYTES,
      useCache: true,
      timeout: 10000,
    });
    if (!buf) return false;
    await ctx.sock.sendMessage(ctx.jid, { image: buf, caption: '🎵' });
    return true;
  } catch (err) {
    console.warn('[song] gagal kirim artwork:', err.message);
    return false;
  }
}

async function songCmd(ctx) {
  try {
    const query = (ctx.rawArgs || []).join(' ').trim();
    if (!query) {
      return ctx.reply(
        '🎵 *Cari info lagu*\n\n' +
          'Format: `.song <judul> [artis]`\n' +
          'Contoh: `.song Racing into the Night YOASOBI`\n' +
          '`.song Bohemian Rhapsody Queen`\n' +
          '_Metadata real-time. Tidak mengunduh file audio._'
      );
    }

    if (query.length > 120) {
      return ctx.reply('❌ Judul terlalu panjang (maks 120 karakter).');
    }

    const res = await searchSong(query);
    if (!res.found) {
      return ctx.reply(
        `❌ *Lagu tidak ditemukan*\n\n` +
          `Kata kunci: _${query}_\n` +
          'Coba: judul + artis, mis. `.song Bohemian Rhapsody Queen`'
      );
    }

    const t = res.track;
    const card = buildCard(t, query);

    // Kirim artwork dulu kalau ada, lalu card-nya.
    await sendArtwork(ctx, t.artwork);

    return ctx.reply(`${card}\n\n${CREDIT}`);
  } catch (err) {
    console.error('[song] error:', err.message);
    return ctx.reply(`❌ Gagal mencari lagu: ${err.message}`);
  }
}

module.exports = {
  song: songCmd,
  judul: songCmd,
  laguku: songCmd,
  lagulagu: songCmd,
  // internals untuk test
  _buildCard: buildCard,
  _sendArtwork: sendArtwork,
};