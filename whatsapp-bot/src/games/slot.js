'use strict';

const { betFrom, takeBet, header, footer } = require('./_helper');
const { randInt, pick, money, shuffle } = require('../lib/format');
const state = require('../lib/state');

/* Simbol & bobot peluang */
const SYMBOLS = [
  { s: '🍒', w: 30, pay: 2 },
  { s: '🍋', w: 25, pay: 3 },
  { s: '🍊', w: 20, pay: 4 },
  { s: '🍉', w: 15, pay: 5 },
  { s: '🔔', w: 10, pay: 8 },
  { s: '⭐', w: 7, pay: 12 },
  { s: '💎', w: 3, pay: 25 },
];

const TOTAL_W = SYMBOLS.reduce((a, b) => a + b.w, 0);
function rollSymbol() {
  let r = Math.random() * TOTAL_W;
  for (const sym of SYMBOLS) {
    r -= sym.w;
    if (r <= 0) return sym;
  }
  return SYMBOLS[0];
}

const PAYLINES = [
  { name: 'Tengah', get: (r) => [r[0].s, r[1].s, r[2].s] },
  { name: 'Atas', get: (r) => [r[0].s, r[0].s, r[0].s] },
  { name: 'Bawah', get: (r) => [r[2].s, r[2].s, r[2].s] },
  { name: 'Kiri', get: (r) => [r[0].s, r[0].s, r[1].s] },
  { name: 'Kanan', get: (r) => [r[2].s, r[1].s, r[2].s] },
];

module.exports = {
  name: 'slot',
  aliases: ['slot', 'mesinslot', 'judit'],
  emoji: '🎰',
  desc: 'Mesin slot 3 reels dengan jackpot & free spin.',
  usage:
    '• *slot <taruhan>* — putar 1x\n' +
    '• *slot <taruhan> turbo* — tanpa animasi\n' +
    '• *slot max* — all-in dengan seluruh saldo',
  example: 'slot 100',
  exampleExtra: '\n💡 3 simbol sama menang. Jackpot 💎💎💎 = 25x.',
  groupOnly: false,

  async execute(ctx) {
    if (ctx.getSession('slot')) return ctx.reply('⚠️ Putaran sedang berjalan. Tunggu sebentar.');

    const raw = (ctx.rawArgs[0] || '0').toLowerCase();
    let bet = 0;
    if (raw === 'max' || raw === 'all') bet = ctx.user.coins;
    else bet = betFrom(ctx, 0, 0).bet;

    if (raw !== 'max' && raw !== 'all' && betFrom(ctx, 0, 0).err) {
      return ctx.reply(`❌ ${betFrom(ctx, 0, 0).err}`);
    }
    const turbo = ctx.lower.includes('turbo');

    if (bet <= 0) {
      const reels = [rollSymbol(), rollSymbol(), rollSymbol()];
      return ctx.reply(
        `${header('🎰', 'FREE SPIN', 0)}\n${reels.map((r) => r.s).join(' | ')}\n` +
          `🍀 Taruh koin untuk bermain!\n${footer()}`
      );
    }

    takeBet(ctx, bet);
    const reels = [rollSymbol(), rollSymbol(), rollSymbol()];

    const spin = async () => {
      const r1 = pick(SYMBOLS).s;
      const r2 = pick(SYMBOLS).s;
      const r3 = pick(SYMBOLS).s;
      await ctx.reply(`🎰 *${r1}* | ${r2} | ${r3}`);
    };

    if (!turbo) {
      for (let i = 0; i < 5; i++) await spin();
    }

    let line = `${header('🎰', reels.length ? 'PUTARAN SELESAI' : 'PUTARAN', bet)}\n`;
    line += `${reels[0].s} | ${reels[1].s} | ${reels[2].s}\n\n`;

    let total = 0;
    for (const pl of PAYLINES) {
      const syms = pl.get(reels);
      if (syms.every((s) => s === syms[0])) {
        const def = SYMBOLS.find((x) => x.s === syms[0]);
        const win = bet * def.pay;
        total += win;
        line += `✅ *${pl.name}* — ${syms[0]}${syms[0]}${syms[0]} ×${def.pay} = ${money(win)}\n`;
      }
    }

    if (reels.every((r) => r.s === '💎')) {
      const jackpot = bet * 100;
      total += jackpot;
      line += `\n🎆 *JACKPOT* ${money(jackpot)}!!!\n`;
      state.addBadge(ctx.sender, '🎆 Jackpot Hunter');
    }

    if (total > 0) {
      state.addCoins(ctx.sender, total, 'slot menang');
      state.addStat(ctx.sender, 'wins');
      line += `\n🎉 Total kemenangan: *${money(total)}*\n`;
    } else {
      state.addStat(ctx.sender, 'losses');
      line += `\n💀 Belum menang. Coba lagi!\n`;
    }
    line += `💰 Saldo: ${money(ctx.user.coins)}\n${footer()}`;
    return ctx.reply(line);
  },
};
