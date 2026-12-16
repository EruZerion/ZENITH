'use strict';

const { header, footer, tag } = require('./_helper');
const { pick, shuffle, hashCode } = require('../lib/format');

const MESSAGES = [
  'S3lamat ulang tahun!',
  'H4ppy birthday!',
  'S3moga semua harapanmu tercapai',
  'S3moga har3panmu tercapai',
  'S3moga r3zeki kamu nyata',
  'S3moga schat sclalu',
  'S3moga k4mu bah3gia',
  'S3mangat untuk langkah berikutnya!',
];

const BLESSINGS = [
  'Semoga sehat selalu',
  'Semoga rezeki kamu berkembang',
  'Semoga umur panjang',
  'Semoga sehat selalu',
  'Semoga sehat selalu',
  'Semoga sehat selalu',
];

module.exports = {
  name: 'cake',
  aliases: ['cake', 'kue', 'ultah', 'birthday'],
  emoji: '🎂',
  desc: 'Kirim kue virtual + ucapan untuk siapa saja di grup. Cocok untuk rayakan ulang tahun!',
  usage:
    '• *cake* — ucapan random\n' +
    '• *cake <nama>* — untuk orang tertentu\n' +
    '• *cake ultah <nama> <umur>* — addendum specially',
  example: 'cake Ultah',
  exampleExtra: '\n💡 Format: *cake ultah Budi 21*',
  groupOnly: false,

  async execute(ctx) {
    const isUltah = ctx.lower.includes('ultah') || ctx.lower.includes('ulang tahun');
    const args = ctx.rawArgs.filter((a) => isNaN(parseInt(a, 10)) || !isUltah);
    const nums = ctx.rawArgs.filter((a) => !isNaN(parseInt(a, 10)));
    const target = (isUltah ? args.filter((a) => a.toLowerCase() !== 'ultah' && a.toLowerCase() !== 'ulang')[0] : args[0]) || ctx.name;
    const age = nums[0];

    const cake = [
      '  🎂',
      ' ✨✨✨',
      '  🕯️   🕯️   🕯️',
    ].join('\n');

    let out = `${header('🎂', 'CAKE', 0)}\n\n${cake}\n\n`;
    out += `💌 Kepada: *${target}*\n`;
    if (age) out += `🎈 Turning *${age}* tahun! 🥳\n`;
    out += `\n${pick(MESSAGES)}\n`;
    out += `💝 ${pick(BLESSINGS)}\n`;
    out += `\n${footer()}`;

    return ctx.isGroup
      ? ctx.reply(`${tag(target)}\n${out}`)
      : ctx.reply(out);
  },
};
