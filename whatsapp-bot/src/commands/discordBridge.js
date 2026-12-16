'use strict';

/**
 * ============================================================
 *  DISCORD CLOUD BRIDGE — COMMAND ROUTER
 *  Perintah `.dc-xxx` meneruskan request ke bot Discord GMARBINI
 *  lalu mengirim balasan teksnya balik ke WhatsApp.
 *
 *  MODE: READ-ONLY MIRROR (Opsi A)
 *  Discord adalah satu-satunya sumber data. Bot WA hanya MEMBACA.
 *  Command yang mengubah koin/progress (quest, hunt, roll) SENGAJA
 *  TIDAK diekspos lewat WA supaya tidak mungkin terjadi data dobel.
 *
 *  Semua handler dibungkus try/catch agar error tidak pernah
 *  mematikan proses bot (pola sama dengan src/handler.js).
 * ============================================================
 */

const {
  bridgeExecute,
  normalizeSender,
  isConfigured,
  bridgeUrl,
} = require('../lib/discordBridge');

const CHUNK_DELAY_MS = 400;

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Jalankan satu perintah bridge dan kirim hasilnya ke chat.
 * @param {object} ctx  context dari handler.js
 * @param {string} command  nama command pada bridge_api (whitelist read-only)
 */
async function runBridge(ctx, command) {
  try {
    if (!isConfigured()) {
      return ctx.reply(
        '⚙️ *Bridge belum dikonfigurasi.*\n' +
          'Owner belum mengisi `DISCORD_BRIDGE_URL` dan `BRIDGE_SECRET_KEY` di `.env`.\n' +
          'Ketik *.dc-help* untuk info.'
      );
    }

    await ctx.reply('⏳ Menghubungkan *GMARBINI*...');

    const result = await bridgeExecute(command, ctx.sender, ctx.rawArgs || []);

    if (!result.ok) {
      return ctx.reply(result.message || '❌ Bridge gagal.');
    }

    for (const chunk of result.chunks) {
      await ctx.reply(chunk);
      await sleep(CHUNK_DELAY_MS);
    }
  } catch (err) {
    console.error(`[bridge:${command}] error:`, err.message);
    return ctx.reply(`❌ Bridge error: ${err.message}`);
  }
}

/* ============================================================
 *  DAFTAR COMMAND (read-only, cermin bridge_api.ALLOWED_COMMANDS)
 *  Nama TIDAK memakai titik karena handler.js sudah melepas prefix.
 * ============================================================ */

const bridgeCommands = {
  'dc-profile': (ctx) => runBridge(ctx, 'profile'),
  'dc-inventory': (ctx) => runBridge(ctx, 'inventory'),
  'dc-bank': (ctx) => runBridge(ctx, 'bank'),
  'dc-shop': (ctx) => runBridge(ctx, 'shop'),
  'dc-recipes': (ctx) => runBridge(ctx, 'recipes'),
  'dc-ach': (ctx) => runBridge(ctx, 'achievements'),
  'dc-lb': (ctx) => runBridge(ctx, 'leaderboard'),
  'dc-title': (ctx) => runBridge(ctx, 'title'),
  'dc-monster': (ctx) => runBridge(ctx, 'monster'),
  'dc-cmd': (ctx) => runBridge(ctx, 'cmd'),
};

/* Alias pendek supaya cepat diketik di chat pribadi. */
const BRIDGE_ALIAS = {
  dcz: 'dc-cmd',
  dcg: 'dc-help',
};

const HELP_TEXT = [
  '*🌌 ZENITH GATEWAY — DISCORD CLOUD BRIDGE*',
  '',
  'Jembatan baca-saja antara WhatsApp (GMAROKEZ) dan Discord (GMARBINI).',
  'Semua data pemain disimpan di Discord — jadi yang tampil di sini',
  'selalu sama dengan yang kamu punya di Discord.',
  '',
  '*Profil & Tas*',
  '• *dc-profile* — kartu citizen ZGSX',
  '• *dc-inventory* — isi tas & resource',
  '• *dc-bank* — saldo dompet vs bank',
  '',
  '*Ekonomi & Referensi*',
  '• *dc-shop* — daftar item toko',
  '• *dc-recipes* — resep warung',
  '• *dc-title* — title hunter yang kamu punya',
  '',
  '*RPG & Gacha*',
  '• *dc-lb* — leaderboard hunter',
  '• *dc-monster* — ensiklopedia monster',
  '• *dc-ach* — gallery achievement',
  '',
  '*Lainnya*',
  '• *dc-cmd* — menu lengkap engine GMARBINI',
  '',
  '_Shortcut: dcz = dc-cmd, dcg = dc-help_',
  '',
  '⚠️ *dc-quest / dc-hunt / dc-roll* sengaja tidak ada di sini.',
  'Command itu mengubah koin & progress, jadi harus dimainkan di',
  'Discord supaya data tidak jadi dobel.',
].join('\n');

bridgeCommands['dc-help'] = async (ctx) => {
  const status = isConfigured()
    ? `🟢 Terhubung ke \`${bridgeUrl()}\``
    : '🔴 Belum dikonfigurasi (owner perlu isi .env)';
  const id = normalizeSender(ctx.sender) || '?';
  return ctx.reply(`${HELP_TEXT}\n\n${status}\n_ID kamu: ${id}_`);
};

module.exports = { ...bridgeCommands, BRIDGE_ALIAS, HELP_TEXT };