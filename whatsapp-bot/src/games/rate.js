'use strict';

const { header, footer, tag } = require('./_helper');
const { randInt, hashCode, pick, bar } = require('../lib/format');

const COMMENTS = [
  { min: 0, text: 'Yaelah, biasa aja nih.' },
  { min: 3, text: 'Lumayan lah ya.' },
  { min: 5, text: 'Oke, tidak jelek.' },
  { min: 7, text: 'Ganteng juga nih.' },
  { min: 9, text: 'Mantap parah,.idola!' },
];

module.exports = {
  name: 'rate',
  aliases: ['rate', 'nilai', 'skor'],
  emoji: '⭐',
  desc: 'Beri nilai ke orang lain. Hasil acak tapi konsisten (seed by nama).',
  usage:
    '• *rate* — rate diri sendiri\n' +
    '• *rate <nama>* — rate seseorang\n' +
    '• *rate 7/10* — cari nama randomly dengan nilai 7',
  example: 'rate 7/10',
  exampleExtra: '\n💡 Skor 8 ke atas = win streak + bonus koin kecil.',
  groupOnly: false,

  async execute(ctx) {
    if (ctx.getSession('rate')) return ctx.reply('⚠️ Satu rating per 30 menit. Tunggu sebentar.');

    const arg = ctx.rawArgs[0];

    // cari random dengan nilai tertentu
    const score = String(arg || '').match(/^(\d{1,2})\s*\/\s*10$/);
    if (score) {
      const target = parseInt(score[1], 10);
      if (target < 0 || target > 10) return ctx.reply('❌ Nilai harus 0-10.');
      const pool = NAMES;
      const match = pool.find((n) => hashCode(n) % 11 === target);
      return reply(ctx, match || pick(pool), target);
    }

    const target = arg ? arg.replace(/^@/, '').trim() : ctx.name;
    const value = (hashCode(target.toLowerCase()) % 11) / 1; // 0..10, konsisten
    return reply(ctx, target, value);
  },
};

const NAMES = [
  'Budi', 'Siti', 'Andi', 'Dewi', 'Rizki', 'Putri', 'Bagas', 'Nadia',
  'Fajar', 'Intan', 'Galih', 'Rina', 'Dimas', 'Ayu', 'Hendra', 'Maya',
  'Reza', 'Lia', 'Bayu', 'Citra', 'Arif', 'Nanda', 'Tono', 'Wulan',
];

function reply(ctx, target, value) {
  const stars = '★'.repeat(Math.round(value)) + '☆'.repeat(10 - Math.round(value));
  const comment = [...COMMENTS].reverse().find((c) => value >= c.min)?.text || 'Gak ada komentar.';

  const s = { at: Date.now() };
  ctx.setSession('rate', s, 30 * 60 * 1000);

  return ctx.reply(
    `${header('⭐', 'RATE', 0)}\n` +
      `👤 *${target}*\n\n` +
      `${stars}\n` +
      `📊 *${value.toFixed(1)} / 10*\n\n` +
      `💬 ${comment}\n` +
      `📏 Ketepatan: ${bar(value / 10, 10)}\n${footer()}`
  );
}
