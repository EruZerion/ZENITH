'use strict';

const { header, footer } = require('./_helper');
const { pick, shuffle, money } = require('../lib/format');
const state = require('../lib/state');

const WORDS = [
  { w: 'INDONESIA', c: 'Negara' },
  { w: 'MERDEKA', c: 'Kemerdekaan' },
  { w: 'WHATSAPP', c: 'Aplikasi chat' },
  { w: 'KOMPUTER', c: 'Gadget' },
  { w: 'MAKANAN', c: 'Makanan' },
  { w: 'MINUMAN', c: 'Minuman' },
  { w: 'PENCILIT', c: 'Alat tulis' },
  { w: 'SEKOLAH', c: 'Pendidikan' },
  { w: 'PERMAINAN', c: 'Hiburan' },
  { w: 'TELEPON', c: 'Komunikasi' },
  { w: 'JALANAN', c: 'Transportasi' },
  { w: 'LANGIT', c: 'Alam' },
  { w: 'BUMI', c: 'Planet' },
  { w: 'AIR', c: 'Cairan' },
  { w: 'API', c: 'Unsur' },
  { w: 'BUKU', c: 'Bacaan' },
  { w: 'PENSIUN', c: 'Pensiun' },
  { w: 'KESEHATAN', c: 'Kesehatan' },
  { w: 'INDUSTRI', c: 'Ekonomi' },
  { w: 'TEKNOLOGI', c: 'Modern' },
  { w: 'BISNIS', c: 'Usaha' },
  { w: 'PINTAR', c: 'Cerdas' },
  { w: 'KUDA', c: 'Hewan' },
  { w: 'KUCING', c: 'Hewan' },
  { w: 'JANGAN', c: 'Kata' },
  { w: 'SELAMAT', c: 'Ucapan' },
  { w: 'BANGGA', c: 'Perasaan' },
  { w: 'CINTA', c: 'Perasaan' },
  { w: 'SEMANGAT', c: 'Motivasi' },
  { w: 'BERANI', c: 'Sifat' },
  { w: 'HATI', c: 'Tubuh' },
  { w: 'MATA', c: 'Tubuh' },
  { w: 'HATI', c: 'Perasaan' },
];

const ROUND_TIME = 60;

module.exports = {
  name: 'anagram',
  aliases: ['anagram', 'susunkata', 'scramble'],
  emoji: '🔀',
  desc: 'Susun kata dari huruf acak. Ada timer + leaderboard harian!',
  usage:
    '• *anagram* — mulai ronde\n' +
    '• Balas kata yang benar\n' +
    '• *anagram leaderboard* — papan peringkat\n' +
    '• *anagram stop* — berhenti',
  example: 'anagram',
  exampleExtra: '\n💡 Makin cepat = makin banyak koin.',
  groupOnly: false,

  async execute(ctx) {
    if (['leaderboard', 'lb', 'top', 'rank'].includes(ctx.lower)) return board(ctx);

    if (['stop', 'batal'].includes(ctx.lower)) {
      if (!ctx.getSession('anagram')) return ctx.reply('⚠️ Tidak ada sesi anagram aktif.');
      ctx.clearSession('anagram');
      ctx.clearTimer('anagram');
      return ctx.reply('🏳️ Sesi anagram diakhiri.');
    }

    if (ctx.getSession('anagram')) return ctx.reply('⚠️ Sesi masih berjalan. Jawab dulu atau *anagram stop*.');

    const item = pick(WORDS);
    const s = {
      word: item.w,
      category: item.c,
      scrambled: shuffle(item.w.split('')).join(''),
      tries: 0,
      startedAt: Date.now(),
      round: 1,
    };
    // pastikan scrambled tidak sama dengan asli
    if (s.scrambled === s.word) s.scrambled = shuffle(item.w.split('')).join('');

    ctx.setSession('anagram', s, 5 * 60 * 1000, () => {});
    return prompt(ctx, s);
  },

  async onMessage(ctx, s) {
    const guess = ctx.text.toUpperCase().replace(/[^A-Z]/g, '');
    if (!guess) return false;
    s.tries += 1;

    if (guess === s.word) {
      const secs = Math.max(1, Math.round((Date.now() - s.startedAt) / 1000));
      const base = 150;
      const timeBonus = Math.max(0, (ROUND_TIME - secs) * 10);
      const prize = base + timeBonus;
      state.addCoins(ctx.sender, prize, 'anagram menang');
      state.addStat(ctx.sender, 'wins');
      ctx.user.points = (ctx.user.points || 0) + prize;
      state.save();

      const out =
        `${header('🎉', 'BENAR!', 0)}\n` +
        `🏆 Kata: *${s.word}* (${s.category})\n⏱️ ${secs} detik · ${s.tries} percobaan\n` +
        `💰 Hadiah: *${money(prize)}*\n💵 Saldo: ${money(ctx.user.coins)}\n${footer()}`;

      // ronde berikutnya otomatis
      const next = pick(WORDS);
      s.word = next.w;
      s.category = next.c;
      s.scrambled = shuffle(next.w.split('')).join('');
      s.tries = 0;
      s.startedAt = Date.now();
      s.round += 1;
      ctx.patchSession('anagram', s);

      return ctx.reply(`${out}\n\n🔄 *Ronde ${s.round}*\n${scrambleLine(s)}`).then(() => {
        ctx.clearTimer('anagram');
        ctx.setTimer('anagram', () => {
          const cur = ctx.getSession('anagram');
          if (!cur || cur.word !== s.word) return;
          ctx.reply(`⏱️ Waktunya habis! Jawabannya *${cur.word}*.\n🔄 Ronde baru dimulai!`).then(() => {
            const n2 = pick(WORDS);
            cur.word = n2.w;
            cur.category = n2.c;
            cur.scrambled = shuffle(n2.w.split('')).join('');
            cur.tries = 0;
            cur.startedAt = Date.now();
            cur.round += 1;
            ctx.patchSession('anagram', cur);
            prompt(ctx, cur);
          });
        }, ROUND_TIME * 1000);
      });
    }

    ctx.patchSession('anagram', s);
    return ctx.reply(
      `❌ *${guess}* belum tepat.\n${scrambleLine(s)}\n⏱️ Sisa waktu session < 5 menit`
    );
  },
};

function scrambleLine(s) {
  return `🔀 ${s.scrambled.split('').join(' ')}\n📂 Kategori: *${s.category}*`;
}

function prompt(ctx, s) {
  return ctx.reply(
    `${header('🔀', `ANAGRAM RONDE ${s.round}`, 0)}\n${scrambleLine(s)}\n\n` +
      `⏱️ Waktu: ${ROUND_TIME} detik\n✍️ Tulis kata yang benar!\n${footer()}`
  );
}

function board(ctx) {
  const top = state.allUsers().sort((a, b) => (b.points || 0) - (a.points || 0)).slice(0, 10);
  let out = `${header('🏆', 'LEADERBOARD ANAGRAM', 0)}\n`;
  if (!top.length) out += 'Belum ada data.\n';
  top.forEach((u, i) => {
    out += `${['🥇', '🥈', '🥉'][i] || `${i + 1}.`} *${u.name}* — ${money(u.points || 0)}\n`;
  });
  out += `${footer()}`;
  return ctx.reply(out);
}
