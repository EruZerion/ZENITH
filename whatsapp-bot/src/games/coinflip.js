'use strict';

const { betFrom, takeBet, header, footer } = require('./_helper');
const { chance, money } = require('../lib/format');
const state = require('../lib/state');

module.exports = {
  name: 'koin',
  aliases: ['koin', 'coin', 'coinflip', 'cf'],
  emoji: '🪙',
  desc: 'Lempar koin heads/tails. 50:50 — momentum streak & bonus streak 5x.',
  usage:
    '• *koin* — lempar gratis\n' +
    '• *koin <taruhan> [h|t]* — lempar berbet\n' +
    '• *koin <taruhan> streak* — tantang 5 lemparan beruntun',
  example: 'koin 100 h',
  exampleExtra: '\n💡 Win streak 5x berturut-turut dapat bonus 50% tambahan.',
  groupOnly: false,

  async execute(ctx) {
    if (ctx.getSession('koin')) {
      ctx.clearSession('koin');
      return ctx.reply('🔄 Sesi koin dibatalkan.');
    }

    const { bet, err } = betFrom(ctx, 0, 0);
    if (err) return ctx.reply(`❌ ${err}`);
    const pick = (ctx.rawArgs[1] || '').toLowerCase();
    const isStreak = ctx.rawArgs.includes('streak') || pick === 'streak';

    if (bet === 0) {
      const h = chance(0.5);
      return ctx.reply(
        `${header('🪙', 'COIN FLIP', 0)}\n🪙 *${h ? 'HEADS' : 'TAILS'}*\n${footer()}`
      );
    }

    // mode streak: harus kombo h/t 5x
    let guess = null;
    if (pick === 'h' || pick === 'head' || pick === 'heads' || pick === 'kepala') guess = true;
    if (pick === 't' || pick === 'tail' || pick === 'tails' || pick === 'ekor') guess = false;

    if (isStreak && !guess) {
      return ctx.reply(`❌ Untuk mode streak, tulis tebakan: *koin 100 h streak* atau *koin 100 t streak*`);
    }
    if (!isStreak && !guess) guess = chance(0.5);

    takeBet(ctx, bet);
    const s = { bet, guess, streakMode: isStreak, need: 5, won: 0, lost: false };
    ctx.setSession('koin', s, 10 * 60 * 1000);
    return flip(ctx, s);
  },

  async onMessage(ctx, s) {
    if (s.lost) return false;
    const t = ctx.lower;
    const g = ['h', 'head', 'heads', 'kepala'].includes(t) ? true
      : ['t', 'tail', 'tails', 'ekor'].includes(t) ? false : null;
    if (g === null) return false;
    s.guess = g;
    ctx.patchSession('koin', s);
    return flip(ctx, s);
  },
};

async function flip(ctx, s) {
  const result = chance(0.5);
  const correct = result === s.guess;
  const face = result ? 'HEADS 🪙' : 'TAILS 🔻';

  if (!correct) {
    s.lost = true;
    ctx.patchSession('koin', s);
    if (!s.streakMode) {
      ctx.clearSession('koin');
      state.addStat(ctx.sender, 'losses');
    } else {
      state.addStat(ctx.sender, 'losses');
    }
    return ctx.reply(
      `${header('🪙', 'COIN FLIP', s.bet)}\n🪙 *${face}*\n❌ Kalah! Tebakanmu ${s.guess ? 'HEADS' : 'TAILS'}.\n` +
        `💰 Saldo: ${money(ctx.user.coins)}\n${footer()}`
    );
  }

  s.won += 1;
  let bonus = 0;
  if (s.streakMode && s.won >= s.need) {
    bonus = Math.floor(s.bet * 0.5);
    state.addCoins(ctx.sender, bonus, 'koin streak bonus');
    ctx.clearSession('koin');
    state.addStat(ctx.sender, 'wins');
    return ctx.reply(
      `${header('🪙', 'COIN STREAK', s.bet)}\n🪙 *${face}*\n` +
        `🎉 WIN STREAK *${s.won}/${s.need}*!\n` +
        `Hadiah: ${money(s.bet)} + bonus ${money(bonus)}\n` +
        `💰 Saldo: ${money(ctx.user.coins)}\n${footer()}`
    );
  }

  state.addCoins(ctx.sender, s.bet, 'koin menang');
  ctx.patchSession('koin', s);

  let out = `${header('🪙', s.streakMode ? `COIN STREAK ${s.won}/${s.need}` : 'COIN FLIP', s.bet)}\n`;
  out += `🪙 *${face}* ✅\n`;
  if (s.streakMode) {
    out += `\nLanjut? Tebakan berikutnya: *h* atau *t*\n`;
    out += `Streak: ${'🔥'.repeat(s.won)}${'⬜'.repeat(s.need - s.won)}\n`;
  }
  out += `💰 Saldo: ${money(ctx.user.coins)}\n${footer()}`;
  return ctx.reply(out);
}
