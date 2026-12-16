'use strict';

const { betFrom, takeBet, header, footer, tag } = require('./_helper');
const { randInt, diceFace, money, chance, shuffle } = require('../lib/format');
const state = require('../lib/state');

/* Babelfish: tebak jumlah dadu (craps) dengan CPC (Casino Points Cost) */
const BETS = {
  kecil: { test: (t) => t <= 7, odds: 1, label: 'KECIL (2-7)' },
  besar: { test: (t) => t >= 8, odds: 1, label: 'BESAR (8-12)' },
  genap: { test: (t) => t % 2 === 0, odds: 1, label: 'GENAP' },
  ganjil: { test: (t) => t % 2 === 1, odds: 1, label: 'GANJIL' },
  blackjack: { test: (t) => t === 11, odds: 6, label: 'BLACKJACK (11)' },
  triple: { test: (d) => d.every((v) => v === d[0]), odds: 25, label: 'TRIPLE (3 sama)' },
};

module.exports = {
  name: 'dadu',
  aliases: ['dadu', 'dice', 'craps'],
  emoji: '🎲',
  desc: 'Lempar 2 dadu, tebak jumlah / sifatnya. Menang berlipat sesuai odds.',
  usage:
    '• *dadu <taruhan>* — lempar 2 dadu, menang jika jumlah > 7 (odds 1:1)\n' +
    '• *dadu <taruhan> kecil|besar|genap|ganjil|blackjack|triple*\n' +
    '• *dadu Triple* — tanpa Plutus, hanya ikut sender',
  example: 'dadu 100 besar',
  groupOnly: false,

  async execute(ctx) {
    if (ctx.getSession('dadu')) return ctx.reply('⚠️ Lemparan dadu kamu belum selesai. Tunggu hasilnya.');

    const { bet, err } = betFrom(ctx, 0, 0);
    if (err) return ctx.reply(`❌ ${err}`);
    const modeArg = (ctx.rawArgs[1] || 'besar').toLowerCase();

    // tanpa betting
    if (bet === 0) {
      const d = [randInt(1, 6), randInt(1, 6)];
      return ctx.reply(
        `${header('🎲', 'LEMPAR DADU', 0)}\n` +
          `🎲 ${diceFace(d[0])}  ${diceFace(d[1])}\n` +
          `Jumlah: *${d[0] + d[1]}*\n${footer()}`
      );
    }

    const betObj = BETS[modeArg];
    if (!betObj) {
      return ctx.reply(
        `❌ Mode tidak dikenal.\nPilihan: ${Object.keys(BETS).join(', ')}\n` +
          `Contoh: *dadu 50 besar*`
      );
    }

    takeBet(ctx, bet);
    const d = [randInt(1, 6), randInt(1, 6)];
    const total = d[0] + d[1];
    const win = betObj.test(total, d);
    let out = `${header('🎲', betObj.label, bet)}\n🎲 ${diceFace(d[0])}  ${diceFace(d[1])}\nJumlah: *${total}*\n\n`;

    if (win) {
      const prize = bet * betObj.odds;
      state.addCoins(ctx.sender, prize, 'dadu menang');
      state.addStat(ctx.sender, 'wins');
      out += `🎉 *MENANG!* dapat ${money(prize)} (odds ${betObj.odds}x)\n`;
    } else {
      state.addStat(ctx.sender, 'losses');
      out += `💀 *Kalah.* Koin ${money(bet)} hilang.\n`;
    }
    out += `💰 Saldo: ${money(ctx.user.coins)}\n${footer()}`;
    return ctx.reply(out);
  },
};
