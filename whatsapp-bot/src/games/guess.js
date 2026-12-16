'use strict';

const { betFrom, takeBet, header, footer } = require('./_helper');
const { randInt, money, bar } = require('../lib/format');
const state = require('../lib/state');

const MAX_TRIES = 7;
const RANGE = 100;

module.exports = {
  name: 'tebak',
  aliases: ['tebak', 'guess', 'tebakangka'],
  emoji: '🔢',
  desc: 'Tebak angka 1-100. Makin dekat = makin besar hadiahnya (borda).',
  usage:
    '• *tebak* — main gratis\n' +
    '• *tebak <taruhan>* — main berduit\n' +
    '• Balas angka 1-100. 7 kesempatan.\n' +
    '• *tebak stop* — menyerah, dapat-half koin',
  example: 'tebak 200',
  groupOnly: false,

  async execute(ctx) {
    if (['stop', 'giveup', 'menyerah', 'nyerah'].includes(ctx.lower)) {
      const s = ctx.getSession('tebak');
      if (!s) return ctx.reply('⚠️ Tidak ada permainan tebak angka aktif.');
      ctx.clearSession('tebak');
      let out = '🏳️ Menyerah. ';
      if (s.bet > 0) {
        const back = Math.floor(s.bet * 0.5);
        state.addCoins(ctx.sender, back, 'tebak menyerah');
        out += `Dapat ${money(back)} (50%).`;
      }
      return ctx.reply(`${out}\n📌 Angkanya: *${s.answer}*`);
    }

    if (ctx.getSession('tebak')) return ctx.reply('⚠️ Masih ada permainan aktif. Ketik *tebak stop* untuk menyerah.');

    const { bet, err } = betFrom(ctx, 0, 0);
    if (err) return ctx.reply(`❌ ${err}`);

    const s = {
      answer: randInt(1, RANGE),
      tries: 0,
      guesses: [],
      bet,
      startedAt: Date.now(),
    };
    if (bet > 0) takeBet(ctx, bet);
    ctx.setSession('tebak', s, 15 * 60 * 1000);

    return ctx.reply(
      `${header('🔢', 'TEBAK ANGKA 1-100', bet)}\n` +
        `Saya pilih angka *1-${RANGE}*. Kamu punya *${MAX_TRIES}* kesempatan.\n` +
        `Hint awal: ${s.answer <= 33 ? '📉 Rendah' : s.answer >= 67 ? '📈 Tinggi' : '⚖️ Tengah'}\n\n` +
        `Balas dengan tebakan angka!\n${footer()}`
    );
  },

  async onMessage(ctx, s) {
    const guess = parseInt(ctx.text, 10);
    if (Number.isNaN(guess)) return false;
    if (guess < 1 || guess > RANGE) {
      return ctx.reply(`❌ Tebakan harus antara 1-${RANGE}.`);
    }
    if (s.guesses.includes(guess)) {
      return ctx.reply(`❌ Kamu sudah menebak *${guess}*. Coba angka lain!`);
    }

    s.guesses.push(guess);
    s.tries += 1;
    const diff = Math.abs(guess - s.answer);

    let out = `${header('🔢', `TEBAK #${s.tries}/${MAX_TRIES}`, s.bet)}\n`;
    out += `Tebakanmu: *${guess}*\n`;

    if (diff === 0) {
      const prize = s.bet > 0 ? Math.floor(s.bet * (1 + s.tries * 0.5)) : 50 + (MAX_TRIES - s.tries) * 20;
      state.addCoins(ctx.sender, prize, 'tebak menang');
      state.addStat(ctx.sender, 'wins');
      ctx.clearSession('tebak');
      out += `\n🎉 *TEBETUL!* Angkanya *${s.answer}*.\n`;
      out += `🏆 Hadiah: *${money(prize)}* (${s.tries} percobaan)\n`;
      out += `💰 Saldo: ${money(ctx.user.coins)}\n${footer()}`;
      return ctx.reply(out);
    }

    const score = 1 - diff / RANGE;
    out += `📊 Ketepatan: ${bar(score, 10)}\n`;
    out += guess > s.answer ? '📉 Terlalu besar!\n' : '📈 Terlalu kecil!\n';

    if (diff <= 5) out += `🔥 SANGAT DEKAT!\n`;

    if (s.tries >= MAX_TRIES) {
      ctx.clearSession('tebak');
      out += `\n💀 Kehabisan kesempatan. Angkanya *${s.answer}*.\n`;
      if (s.bet > 0) {
        const back = Math.floor(s.bet * 0.2);
        state.addCoins(ctx.sender, back, 'tebak kalah');
        out += `💸 consolation: ${money(back)}\n`;
      }
      state.addStat(ctx.sender, 'losses');
      out += `${footer()}`;
      return ctx.reply(out);
    }

    ctx.patchSession('tebak', s);
    out += `\n⏳ Sisa: *${MAX_TRIES - s.tries}* kesempatan\n${footer()}`;
    return ctx.reply(out);
  },
};
