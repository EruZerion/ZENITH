'use strict';

/**
 * ============================================================
 *  SYARAT & KETENTUAN PENGGUNAAN  —  GMAROKEZ Bot
 *  Developer: Sir-Nalole
 * ============================================================
 */

const { BRAND } = require('../lib/gmarokezData');
const { COOLDOWN_MS } = require('../lib/ratelimit');

const CREDIT = BRAND.credit;

const COOLDOWN_SEC = Math.round(COOLDOWN_MS / 1000);

const RULES = [
  [
    '1. DILARANG SPAM COMMAND',
    [
      'Berikan jeda ' + COOLDOWN_SEC + ' detik antar perintah.',
      'Spam beruntun akan memicu Auto-Mute/Cooldown sementara.',
    ],
  ],
  [
    '2. PENGGUNAAN FITUR AI & GENERATOR',
    ['(.roastwa, .brat, .cekkhodam)'],
    [
      'Hasil generator/AI murni untuk hiburan semata (humor/meme).',
      'Dilarang memakai command AI untuk ujaran kebencian, SARA,',
      'atau bullying berlebihan.',
    ],
  ],
  [
    '3. KELOLA CHAT GRUP',
    [
      'Jangan jadikan bot bahan spam di grup umum/formal.',
      'Gunakan di Chat Pribadi (PM) jika perlu.',
    ],
  ],
  [
    '4. DUKUNGAN & LAPORAN BUG',
    [
      'Kalau nemu fitur error atau bot mati,',
      'hubungi developer lewat command .owner',
    ],
  ],
];

function block(title, lines) {
  return ['*' + title + '*', ...lines.map((l) => '   ' + l)].join('\n');
}

const terms = (ctx) => {
  const body = RULES.map((r) => block(r[0], r[r.length - 1])).join('\n\n');

  return ctx.reply(
    [
      '\uD83D\uDCDC *SYARAT & KETENTUAN PENGGUNAAN*',
      '(*' + BRAND.name + ' BOT*)',
      'Developer: ' + BRAND.creator,
      '\uD83D\uDCC3',
      'Dengan memakai bot ini, kamu menyetujui',
      'semua aturan di bawah ini:',
      '\uD83D\uDCC3',
      body,
      '\uD83D\uDCC3',
      'Langsung aja, jangan banyak drama. \uD83D\uDE03',
      '\uD83D\uDCC3',
      '\uD83D\uDC79 Ketik .terms kapan aja buat baca ulang.',
      '\uD83D\uDC79 Butuh bantuan? Ketik .owner',
      '\uD83D\uDC79 Ribet? Baca juga command .help',
      '',
      CREDIT,
    ].join('\n')
  );
};

module.exports = {
  terms,
  sk: terms,
  snk: terms,
  syarat: terms,
};
