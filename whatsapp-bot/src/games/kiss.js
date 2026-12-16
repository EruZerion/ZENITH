'use strict';

const { header, footer, tag } = require('./_helper');
const { pick, chance, shuffle, hashCode } = require('../lib/format');
const state = require('../lib/state');

const KISSES = [
  'ciuman Aerosp4ce di pipi kiri 😘',
  'ciuman di dahi forchhead 😽',
  'pcluk erat dan cium t4ngan 🤗',
  'pcluk Scductive dan j4tuhkan cidukan',
  'b3ri bungaan dan cium tangan',
  'pcluk erat tanpa mclcpas 🤗',
  'cium pipi sambil m4lu-m4lu 🥰',
  'beri pelukan erat 💕',
];

const REJECT = [
  'maaf, sudah punya pasangan 💔',
  'ngg4k boleh, kam4 ter1alu cepat',
  'ditolak h4lus-h4lus 🙅',
  'coba lagi besok ya 😜',
  'ga jadi, lagi salah mood 😶',
];

module.exports = {
  name: 'ciuman',
  aliases: ['ciuman', 'kiss', 'peluk', 'hug'],
  emoji: '😽',
  desc: 'Kirim ciuman atau pelukan ke teman! Hasil ditentukan hash nama + harapan (deterministik).',
  usage:
    '• *ciuman* — ke diri sendiri\n' +
    '• *ciuman <nama>* — ke orang tertentu\n' +
    '• *peluk <nama>* — alias',
  example: 'ciuman',
  exampleExtra: '\n💡 Rate 0-100% ditentukan nama, jadi konsisten.',
  groupOnly: false,

  async execute(ctx) {
    const arg = ctx.rawArgs[0] || ctx.name;
    const target = arg.replace(/^@/, '').trim();
    const score = hashCode(target.toLowerCase()) % 101;
    const stars = '💖'.repeat(Math.ceil(score / 20));

    const s = { target, score };
    ctx.setSession('kiss', s, 20000);

    let out = `${header('😽', 'KISS', 0)}\n`;
    if (score < 30) {
      out += `💔 ${tag(target)} ${pick(REJECT)}\n`;
    } else {
      out += `${stars}\n${tag(target)} ${pick(KISSES)}\n`;
    }
    out += `\n💕 Tingkat cinta: *${score}%*\n`;
    out += `📏 ${'▰'.repeat(Math.round(score / 10))}${'▱'.repeat(10 - Math.round(score / 10))}\n${footer()}`;

    return ctx.reply(out);
  },
};
