'use strict';

/**
 * ============================================================
 *  STEAM COMMAND  —  .steam .steamdeal
 * ============================================================
 *
 *  Cari harga game dan promo di Steam Store Indonesia.
 *  Menggunakan Steam Store API publik (tanpa API key).
 */

const { searchSteamGame } = require('../lib/steam');
const hooks = require('../listeners/hooks');
const { BRAND } = require('../lib/gmarokezData');

const NL = String.fromCharCode(10);
const TICK = String.fromCharCode(96);
const CREDIT = BRAND.credit;

/**
 * Helper: React dengan emoji untuk status
 */
async function mark(ctx, emoji) {
  try {
    await hooks.react(ctx.sock, ctx.jid, ctx.msg.key, emoji);
  } catch (_) {
    // Reaksi itu bonus, jangan crash kalau gagal
  }
}

/**
 * Helper: Format box untuk panduan
 */
function guideBox() {
  const lines = [
    '╭━━━ 🎮 *STEAM STORE SEARCH* ━━━╮',
    '📌 Cari harga game di Steam Indonesia',
    '',
    '*Cara pakai:*',
    '  ' + TICK + '.steam Monster Hunter World' + TICK,
    '  ' + TICK + '.steam Elden Ring' + TICK,
    '  ' + TICK + '.steam Persona 5' + TICK,
    '',
    '💡 *Tips:*',
    '• Gunakan nama lengkap game',
    '• Harga otomatis dalam Rupiah',
    '• Diskon ditampilkan jika ada promo',
    '╰────────────────────────────',
  ];
  return lines.join(NL) + NL + CREDIT;
}

/**
 * Helper: Format pesan hasil pencarian
 */
function formatResult(game) {
  const lines = [
    '🎮 *STEAM STORE SEARCH*',
    '',
    '📌 *Judul:* ' + game.title,
  ];

  // Tampilkan diskon jika ada
  if (game.discount > 0) {
    lines.push('🔥 *Diskon:* ' + game.discount + '%');
    lines.push('💰 *Harga Asli:* ~' + game.initialPrice + '~');
    lines.push('✨ *Harga Akhir:* *' + game.finalPrice + '*');
  } else {
    // Tidak ada diskon
    if (game.finalPrice === 'Gratis / Belum Ada Harga') {
      lines.push('💰 *Harga:* ' + game.finalPrice);
    } else {
      lines.push('💰 *Harga:* *' + game.finalPrice + '*');
    }
  }

  lines.push('🔗 *Link Store:* ' + game.link);
  lines.push('');
  lines.push(CREDIT);

  return lines.join(NL);
}

/**
 * Command: .steam <nama game>
 * Alias: .steamdeal
 */
async function steamCmd(ctx) {
  const query = (ctx.rawArgs || []).join(' ').trim();

  // Validasi input
  if (!query) {
    return ctx.reply(guideBox());
  }

  try {
    // React loading
    await mark(ctx, '⏳');

    // Cari game di Steam
    const game = await searchSteamGame(query);

    // Game tidak ditemukan
    if (!game) {
      await mark(ctx, '❌');
      return ctx.reply(
        '❌ Game *"' + query + '"* tidak ditemukan di Steam Store Indonesia.' +
        NL + NL +
        '💡 *Tips:*' + NL +
        '• Cek ejaan nama game' + NL +
        '• Gunakan nama lengkap atau versi bahasa Inggris' + NL +
        '• Contoh: ' + TICK + '.steam Hollow Knight' + TICK +
        NL + NL + CREDIT
      );
    }

    // React success
    await mark(ctx, '✅');

    // Kirim gambar banner + caption
    const caption = formatResult(game);

    try {
      // Kirim dengan gambar header
      await ctx.sock.sendMessage(ctx.jid, {
        image: { url: game.headerImage },
        caption: caption,
      });
    } catch (imgError) {
      // Fallback jika gambar gagal: kirim teks saja
      console.error('[Steam Command] Image send failed, fallback to text:', imgError.message);
      await ctx.reply(caption);
    }

  } catch (error) {
    // Handle error global
    await mark(ctx, '❌');
    console.error('[Steam Command] Error:', error);

    return ctx.reply(
      '❌ *Gagal mencari game di Steam*' +
      NL + NL +
      'Terjadi kesalahan saat mengakses Steam Store API.' +
      NL +
      'Silakan coba lagi nanti.' +
      NL + NL + CREDIT
    );
  }
}

module.exports = {
  steam: steamCmd,
  steamdeal: steamCmd, // Alias
};
