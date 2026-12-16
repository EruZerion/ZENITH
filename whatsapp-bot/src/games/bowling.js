'use strict';

const { header, footer } = require('./_helper');
const { randInt, money } = require('../lib/format');
const state = require('../lib/state');

const FRAMES = 10;
const PINS = 10;

function roll() {
  if (Math.random() < 0.25) return PINS; // strike
  let first = randInt(0, PINS);
  let second = randInt(0, PINS - first);
  return first + second;
}

module.exports = {
  name: 'bowling',
  aliases: ['bowling', 'bok', 'gelinding'],
  emoji: '🎳',
  desc: 'Bowling 10 frame. Makin sedikit pin tersisa, makin besar hadiah!',
  usage:
    '• *bowling* — main\n' +
    '• *bowling 3x* — lempar 3 bola (bonus koin kecil tiap lemparan)',
    example: 'bowling 3x',
  exampleExtra: '\n💡 Strike dapat 150 koin! Turunan 7+ pin dapat 50 koin.',
  groupOnly: false,

  async execute(ctx) {
    if (ctx.getSession('bowling')) return ctx.reply('⚠️ Bowling sedang berjalan.');

    const s = {
      frames: [],
      total: 0,
      current: 0,
      bonusRolls: ctx.lower.includes('3x') ? 2 : 0,
      bonusUsed: 0,
      startedAt: Date.now(),
    };
    ctx.setSession('bowling', s, 20 * 60 * 1000);
    return playFrame(ctx, s);
  },
};

async function playFrame(ctx, s) {
  if (s.frames.length >= FRAMES) return finish(ctx, s);

  const frameNo = s.frames.length + 1;
  const hit = roll();
  const first = Math.min(PINS, hit);
  const second = Math.max(0, hit - PINS);
  const isStrike = hit >= PINS;

  let gain = 0;
  if (isStrike) gain = 150;
  else if (hit >= 7) gain = 50;
  else if (hit >= 4) gain = 20;

  if (gain > 0) state.addCoins(ctx.sender, gain, 'bowling hit');

  s.frames.push({ hit, isStrike });
  s.total += hit;
  ctx.patchSession('bowling', s);

  const pinsLeft = Math.max(0, PINS - first - second);
  let out = `${header('🎳', `BOWLING — Frame ${frameNo}/${FRAMES}`, 0)}\n`;
  out += `🎳 Lemparan: *${hit}* pin${isStrike ? ' — STRIKE! 🎉' : ''}\n`;
  out += `📌 Sisa pin: *${pinsLeft}*\n`;
  out += `🏆 Total sementara: *${s.total}*\n`;
  if (gain > 0) out += `💰 Bonus: *${money(gain)}*\n`;
  out += `${footer()}`;

  await ctx.reply(out);
  await new Promise((r) => setTimeout(r, 1200));

  // bonus roll
  if (s.bonusRolls > 0 && s.bonusUsed < s.bonusRolls) {
    s.bonusUsed += 1;
    const bonus = randInt(0, PINS);
    s.total += bonus;
    ctx.patchSession('bowling', s);
    await ctx.reply(`🎁 *Bonus roll!* ${bonus} pin\n🏆 Total: *${s.total}*`);
    await new Promise((r) => setTimeout(r, 1000));
  }

  return playFrame(ctx, s);
}

function finish(ctx, s) {
  ctx.clearSession('bowling');
  const secs = Math.round((Date.now() - s.startedAt) / 1000);
  const strikes = s.frames.filter((f) => f.isStrike).length;
  const reward = s.total * 3 + strikes * 30;
  state.addCoins(ctx.sender, reward, 'bowling selesai');
  state.addStat(ctx.sender, 'wins');
  if (strikes >= 5) state.addBadge(ctx.sender, 'Strike Master');

  let out = `${header('🏆', 'BOWLING SELESAI', 0)}\n`;
  out += `📊 ${s.frames.map((f, i) => (f.isStrike ? 'X' : f.hit)).join(' | ')}\n\n`;
  out += `🎳 Total pin: *${s.total}*\n`;
  out += `💥 Strike: *${strikes}*\n`;
  out += `⏱️ ${secs} detik\n\n`;
  out += `💰 Hadiah: *${money(reward)}*\n💵 Saldo: ${money(ctx.user.coins)}\n${footer()}`;
  return ctx.reply(out);
}
