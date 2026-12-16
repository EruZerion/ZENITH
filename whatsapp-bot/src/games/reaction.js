'use strict';

const { betFrom, takeBet, header, footer, tag } = require('./_helper');
const { randInt, money, chance } = require('../lib/format');
const state = require('../lib/state');

const MIN_DELAY = 1500; // jeda sebelum GO (tidak boleh balas sebelum ini)

module.exports = {
  name: 'balapan',
  aliases: ['balapan', 'reaction', 'cepet', 'race'],
  emoji: '⚡',
  desc: 'Balapan k3cepatan di grup. Tunggu tanda GO, baru balas! Yang tercepat dapat pot.',
  usage:
    '• *balapan <taruhan>* — buka balapan\n' +
    '• Ketik *join* untuk ikut\n' +
    '• Jawab sebelum GO = penalti\n' +
    '• Tunggu GO, lalu balas secepat mungkin!',
  example: 'balapan 100',
  exampleExtra: 'Delay < 1,5 detik setelah GO = curang, dihitung gaet.',
  groupOnly: true,

  async execute(ctx) {
    const s0 = ctx.getSession('balapan');
    if (s0) {
      if (s0.phase === 'lobby') {
        if (s0.host === ctx.sender) return ctx.reply('⚠️ Kamu yang membuka balapan ini.');
        return joinRace(ctx, s0);
      }
      return ctx.reply('⚠️ Balapan sedang berjalan.');
    }
    const { bet, err } = betFrom(ctx, 0, 0);
    if (err) return ctx.reply(`❌ ${err}`);
    if (bet > 0) takeBet(ctx, bet);

    const s = { phase: 'lobby', host: ctx.sender, bet, players: {} };
    ctx.setSession('balapan', s, 120000, (d) => {
      if (d && d.bet > 0) Object.keys(d.players || {}).forEach((p) => state.addCoins(p, d.bet, 'balapan batal'));
    });
    return ctx.reply(
      `${header('⚡', 'BALAPAN KECEPATAN', bet)}\n${tag(ctx.sender)} membuka balapan!\n` +
        `Ketik *join* untuk ikut ⏱️ 2 menit\n${footer()}`
    );
  },

  async onMessage(ctx, s) {
    if (s.phase === 'lobby') {
      if (['join', 'gabung', 'ikut'].includes(ctx.lower)) return joinRace(ctx, s);
      if (['batal', 'stop'].includes(ctx.lower) && s.host === ctx.sender) {
        Object.keys(s.players).forEach((p) => state.addCoins(p, s.bet, 'balapan batal'));
        if (s.bet > 0) state.addCoins(s.host, s.bet, 'balapan batal');
        ctx.clearSession('balapan');
        return ctx.reply('🚫 Balapan dibatalkan.');
      }
      return false;
    }

    if (s.phase !== 'racing') return false;
    if (!s.players[ctx.sender]) return false;
    if (s.winner) return ctx.replyTo(ctx.sender, `🏁 Balapan sudah selesai, pemenang ${tag(s.players[s.winner].name)}.`);

    const now = Date.now();
    if (now - s.goAt < MIN_DELAY) {
      return ctx.replyTo(ctx.sender, '🚫 Terlalu cepat! Balasan sebelum 1,5 detik setelah GO dihitung curang.');
    }

    const rt = now - s.goAt;
    s.results[ctx.sender] = rt;
    ctx.patchSession('balapan', s);

    if (!s.winner) {
      s.winner = ctx.sender;
      ctx.clearTimer('race');
      return finish(ctx, s);
    }
    return ctx.replyTo(ctx.sender, `⏱️ Reaksi kamu: *${rt}ms*. Tunggu pemain lain...`);
  },
};

function joinRace(ctx, s) {
  if (s.bet > 0) takeBet(ctx, s.bet);
  s.players[ctx.sender] = { name: ctx.name };
  s.phase = 'racing';
  s.results = {};
  s.winner = null;
  ctx.patchSession('balapan', s);

  const names = Object.values(s.players).map((p) => tag(p.name)).join(', ');
  return ctx
    .reply(
      `${header('⚡', 'BALAPAN SIAP', s.bet)}\n👥 Peserta: ${names}\n\n` +
        `⏳ Siap-siap...\n${footer()}`
    )
    .then(() => delay(2000))
    .then(() => ctx.reply('👀 *Tiga...*'))
    .then(() => delay(1500))
    .then(() => ctx.reply('💨 *Dua...*'))
    .then(() => delay(1500))
    .then(() => {
      s.goAt = Date.now();
      ctx.patchSession('balapan', s);
      return ctx.reply('🏁 *GO!!!*');
    })
    .then(() => {
      ctx.setTimer(
        'race',
        () => {
          const cur = ctx.getSession('balapan');
          if (!cur || cur.phase !== 'racing' || cur.winner) return;
          ctx.clearSession('balapan');
          return ctx.reply(
            `${header('⏱️', 'TIDAK ADA PEMENANG', s.bet)}\n` +
              `😴 Tidak ada yang bereaksi dalam 10 detik!\n` +
              `💸 Semua koin dikembalikan.\n${footer()}`
          );
        },
        10000
      );
    });
}

const delay = (ms) => new Promise((r) => setTimeout(r, ms));

function finish(ctx, s) {
  ctx.clearTimer('race');
  const ranked = Object.entries(s.results).sort((a, b) => a[1] - b[1]);
  const [winJid, winTime] = ranked[0];
  const winner = s.players[winJid];

  let out = `${header('🏁', 'BALAPAN SELESAI', s.bet)}\n\n🏆 *Pemenang: ${tag(winner.name)}* (${winTime}ms)\n\n`;
  out += '📋 *Hasil:*\n';
  ranked.forEach(([jid, t], i) => {
    out += `${i + 1}. ${tag(s.players[jid].name)} — *${t}ms*\n`;
  });

  const others = Object.keys(s.players).filter((j) => j !== winJid);
  if (s.bet > 0 && others.length) {
    const pot = s.bet * others.length;
    const cut = Math.floor(pot * 0.05);
    others.forEach((j) => state.addCoins(j, -s.bet, 'balapan kalah'));
    state.addCoins(winJid, pot - cut, 'balapan menang');
    out += `\n💰 ${tag(winner.name)} dapat ${money(pot - cut)} (pajak ${cut})`;
  }
  state.addStat(winJid, 'wins');
  others.forEach((j) => state.addStat(j, 'losses'));

  ctx.clearSession('balapan');
  out += `\n\n🔄 Balapan lagi? *balapan ${s.bet}*\n${footer()}`;
  return ctx.reply(out);
}
