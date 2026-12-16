'use strict';

const { betFrom, takeBet, header, footer, tag } = require('./_helper');
const { randInt, money } = require('../lib/format');
const state = require('../lib/state');

const rnd = (a, b) => randInt(a, b);

function makeQuestion() {
  switch (rnd(1, 4)) {
    case 1: {
      const a = rnd(10, 99), b = rnd(10, 99);
      return { text: `${a} + ${b}`, answer: a + b };
    }
    case 2: {
      const a = rnd(20, 99), b = rnd(2, Math.min(9, a - 1));
      return { text: `${a} - ${b}`, answer: a - b };
    }
    case 3: {
      const b = rnd(3, 12), ans = rnd(2, 12);
      return { text: `${b * ans} × ${b}`, answer: b * ans };
    }
    default: {
      const n1 = rnd(2, 12), n2 = rnd(2, 12);
      const total = n1 * n2;
      const a = rnd(1, total - 1);
      return { text: `${a} + ${total - a}`, answer: total };
    }
  }
}

module.exports = {
  name: 'matematika',
  aliases: ['matematika', 'math', 'mathduel', 'otak'],
  emoji: '🧮',
  desc: 'Duel hitung cepat di grup. 5 soal, siapa paling cepat & benar menang.',
  usage:
    '• *matematika <taruhan>* — buka duel\n' +
    '• Ketik *join* untuk ikut\n' +
    '• Balas *jawaban* secepat mungkin\n' +
    '• Salah jawab = 25% dari duel hangus',
  example: 'matematika 100',
  exampleExtra: '\n💡 Salah jawab mengurangi 25% dari nilai duel.',
  groupOnly: true,

  async execute(ctx) {
    const s0 = ctx.getSession('matematika');
    if (s0) {
      if (s0.phase === 'lobby') {
        if (s0.host === ctx.sender) return ctx.reply('⚠️ Kamu yang membuka duel ini.');
        return joinAndStart(ctx, s0);
      }
      return ctx.reply('⚠️ Duel matematika sedang berjalan.');
    }
    const { bet, err } = betFrom(ctx, 0, 0);
    if (err) return ctx.reply(`❌ ${err}`);
    if (bet > 0) takeBet(ctx, bet);

    const s = { phase: 'lobby', host: ctx.sender, bet, players: {} };
    ctx.setSession('matematika', s, 120000, (d) => {
      if (d && d.bet > 0) {
        Object.keys(d.players || {}).forEach((p) => state.addCoins(p, d.bet, 'matematika batal'));
      }
    });
    return ctx.reply(
      `${header('🧮', 'DUEL MATEMATIKA', bet)}\n${tag(ctx.sender)} membuka duel!\n` +
        `Ketik *join* untuk ikut ⏱️ 2 menit\n${footer()}`
    );
  },

  async onMessage(ctx, s) {
    if (s.phase === 'lobby') {
      if (['join', 'gabung', 'ikut'].includes(ctx.lower)) return joinAndStart(ctx, s);
      if (['batal', 'stop'].includes(ctx.lower) && s.host === ctx.sender) {
        if (s.bet > 0) state.addCoins(s.host, s.bet, 'matematika batal');
        ctx.clearSession('matematika');
        return ctx.reply('🚫 Duel dibatalkan.');
      }
      return false;
    }
    if (s.phase !== 'quiz') return false;
    if (!s.players[ctx.sender]) return false;

    const ans = parseInt(String(ctx.text).replace(/[^0-9-]/g, ''), 10);
    if (Number.isNaN(ans)) return false;

    const player = s.players[ctx.sender];
    player.attempts += 1;
    const elapsed = Date.now() - s.questionAt;
    const penalty = Math.floor(s.bet * 0.25);

    if (ans === s.answer) {
      const gained = 100 + Math.max(0, 3000 - elapsed);
      player.score += gained;
      player.correct += 1;
      player.streak += 1;
      player.bestStreak = Math.max(player.bestStreak, player.streak);
      return nextQuestion(ctx, s, `${tag(ctx.sender)} benar! +${gained} poin ⏱️ ${elapsed}ms`);
    }
    player.streak = 0;
    if (s.bet > 0) state.addCoins(ctx.sender, -penalty, 'matematika salah');
    await ctx.reply(`❌ ${tag(ctx.sender)} salah! (-${penalty} koin)\n📢 Jawaban: *${s.answer}*`);
    return nextQuestion(ctx, s, null);
  },
};
function joinAndStart(ctx, s) {
  if (s.bet > 0) takeBet(ctx, s.bet);
  s.players[ctx.sender] = { name: ctx.name, score: 0, correct: 0, attempts: 0, streak: 0, bestStreak: 0 };
  s.phase = 'quiz';
  s.round = 0;
  s.total = 5;
  ctx.patchSession('matematika', s);
  ctx.reply(
    `${header('🧮', 'DUEL MATEMATIKA', s.bet)}\n👥 Pemain: ${Object.values(s.players).map((p) => tag(p.name)).join(', ')}\n` +
      `📝 5 soal. Balas angka!\n${footer()}`
  );
  return nextQuestion(ctx, s, null);
}

function nextQuestion(ctx, s, note) {
  s.round += 1;
  if (s.round > s.total) return finish(ctx, s);
  const q = makeQuestion();
  s.answer = q.answer;
  s.questionAt = Date.now();
  ctx.patchSession('matematika', s);

  return ctx
    .reply(
      `${header('🧮', `SOAL ${s.round}/${s.total}`, s.bet)}\n` +
        `🧠 *${q.text} = ?*\n\n${note ? `${note}\n\n` : ''}⚡ Balas secepat mungkin!\n${footer()}`
    )
    .then(() => {
      ctx.clearTimer('math');
      ctx.setTimer(
        'math',
        () => {
          const cur = ctx.getSession('matematika');
          if (!cur || cur.phase !== 'quiz' || cur.round !== s.round) return;
          ctx.reply(`⏱️ Waktu habis! Jawaban: *${s.answer}*`).then(() => nextQuestion(ctx, cur, null));
        },
        20000
      );
    });
}

function finish(ctx, s) {
  ctx.clearSession('matematika');
  ctx.clearTimer('math');

  const ranked = Object.entries(s.players).sort((a, b) => b[1].score - a[1].score);
  let out = `${header('🏁', 'DUEL SELESAI', s.bet)}\n\n🏆 *Hasil akhir:*\n`;
  ranked.forEach(([, p], i) => {
    out += `${['🥇', '🥈', '🥉'][i] || '•'} ${tag(p.name)} — *${p.score}* poin (${p.correct}/${s.total} benar)\n`;
  });

  if (ranked.length >= 2) {
    const [champJid, champ] = ranked[0];
    const runner = ranked[1][1];
    if (champ.score === runner.score) {
      out += `\n🤝 Seri! Koin dikembalikan.`;
      Object.keys(s.players).forEach((p) => state.addCoins(p, s.bet, 'matematika seri'));
    } else {
      const losers = Object.keys(s.players).filter((p) => p !== champJid);
      const pot = s.bet * losers.length;
      const cut = Math.floor(pot * 0.05);
      losers.forEach((p) => {
        state.addCoins(p, -Math.floor(pot / losers.length), 'matematika kalah');
        state.addStat(p, 'losses');
      });
      state.addCoins(champJid, pot - cut, 'matematika menang');
      state.addStat(champJid, 'wins');
      out += `\n🏆 PEMENANG: *${tag(champ.name)}* dapat ${money(pot - cut)}!`;
    }
  }
  out += `\n${footer()}`;
  return ctx.reply(out);
}
