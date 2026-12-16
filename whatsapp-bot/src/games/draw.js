'use strict';

const { header, footer, tag } = require('./_helper');
const { shuffle, pick, money } = require('../lib/format');
const state = require('../lib/state');

const COUNTDOWN = 10;

module.exports = {
  name: 'undian',
  aliases: ['undian', 'draw', 'doorprize', 'giveaway'],
  emoji: '🎁',
  desc: 'Undiian acak! Semua peserta punya peluang sama. Cocok untuk give away grup.',
  usage:
    '• *undian* — 1 pemenang\n' +
    '• *undian 5* — 5 pemenang\n' +
    '• Ketik *join* untuk ikut\n' +
    '• *undian spin* — roda keberuntungan',
  example: 'undian 3',
  exampleExtra: '\n💡 1 akun hanya bisa ikut 1x.',
  groupOnly: true,

  async execute(ctx) {
    const s0 = ctx.getSession('undian');
    if (s0) {
      if (s0.phase === 'lobby') {
        if (s0.players[ctx.sender]) return ctx.replyTo(ctx.sender, '⚠️ Kamu sudah ikut.');
        s0.players[ctx.sender] = ctx.name;
        if (Object.keys(s0.players).length >= 2) return startDraw(ctx, s0);
        return ctx.reply(`🎫 ${tag(ctx.sender)} ikut! (${Object.keys(s0.players).length} peserta)`);
      }
      return ctx.reply('⚠️ Undian sedang berjalan.');
    }

    const n = parseInt(ctx.rawArgs[0], 10);
    const winners = Number.isNaN(n) ? 1 : Math.max(1, Math.min(20, n));

    const s = { phase: 'lobby', host: ctx.sender, players: {}, winners };
    ctx.setSession('undian', s, 5 * 60 * 1000);
    return ctx.reply(
      `${header('🎁', 'UNDIAN', 0)}\n${tag(ctx.sender)} membuka undian *${winners}* pemenang!\n` +
        `Ketik *join* untuk ikut ⏱️ 60 detik\n${footer()}`
    );
  },

  async onMessage(ctx, s) {
    if (s.phase !== 'lobby') return false;
    if (!['join', 'ikut', 'gabung', 'undian', 'masuk', 'saya'].includes(ctx.lower)) return false;
    if (s.players[ctx.sender]) return ctx.replyTo(ctx.sender, '⚠️ Kamu sudah ikut dalam undian ini.');

    s.players[ctx.sender] = ctx.name;
    ctx.patchSession('undian', s);
    const total = Object.keys(s.players).length;
    if (total >= 2) {
      return ctx.reply(`🎫 ${tag(ctx.sender)} ikut! (${total} peserta)\n⏳-undian dimulai...`).then(() => startDraw(ctx, s));
    }
    return ctx.reply(`🎫 ${tag(ctx.sender)} ikut! (${total} peserta)\n⏳ TungguUndian dimulai...`);
  },
};

async function startDraw(ctx, s) {
  s.phase = 'drawing';
  ctx.patchSession('undian', s);

  const entries = Object.keys(s.players);
  if (entries.length < 2) {
    ctx.clearSession('undian');
    return ctx.reply('❌ Peserta kurang. Undian dibatalkan.');
  }

  const names = entries.map((j) => s.players[j]);
  let out = `${header('🎁', 'UNDIAN DIMULAI', 0)}\n👥 Peserta (${entries.length}):\n`;
  out += names.map((n) => `• ${tag(n)}`).join('\n');
  out += `\n\n⏳ Acak... 3\n${footer()}`;
  await ctx.reply(out);
  await wait(1500);
  await ctx.reply('⏳ Acak... 2');
  await wait(1500);
  await ctx.reply('⏳ Acak... 1');
  await wait(1500);

  const pool = shuffle(entries);
  const winCount = Math.min(s.winners, pool.length);
  const winners = pool.slice(0, winCount);

  let result = `${header('🎰', 'HASIL UNDIAN', 0)}\n`;
  for (let i = 0; i < winCount; i++) {
    const j = winners[i];
    const prize = 200;
    state.addCoins(j, prize, 'undian menang');
    result += `🥇 ${i + 1}. *${tag(s.players[j])}* — dapat ${money(prize)}\n`;
  }
  state.addBadge(winners[0], 'Undiian Winner');
  result += `\n🎊 Selamat kepada pemenang!\n${footer()}`;

  ctx.clearSession('undian');
  return ctx.reply(result);
}

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
