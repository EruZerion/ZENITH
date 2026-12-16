'use strict';

const { header, footer, tag } = require('./_helper');
const { shuffle, money } = require('../lib/format');
const state = require('../lib/state');

const QUESTIONS = [
  { q: 'Makanan paling sering dimakan orang Indonesia?', o: ['Nasi goreng', 'Mie goreng', 'Nasi campur', 'Roti'], a: 0 },
  { q: 'Warna paling disukai di Indonesia?', o: ['Merah', 'Biru', 'Hijau', 'Kuning'], a: 0 },
  { q: 'Hewan peliharaan paling populer?', o: ['Kucing', 'Anjing', 'Ikan', 'Burung'], a: 0 },
  { q: 'Media sosial paling banyak dipakai anak muda?', o: ['Instagram', 'TikTok', 'Facebook', 'Twitter'], a: 1 },
  { q: 'Minuman paling harum?', o: ['Kopi', 'Teh', 'Susu', 'Jus buah'], a: 0 },
  { q: 'Provinsi paling timur di Indonesia?', o: ['Papua', 'Maluku', 'NTT', 'Papua Barat'], a: 2 },
  { q: 'Olahraqq paling digandrungi anak muda?', o: ['Futsal', 'Basket', 'Bola voli', 'Renang'], a: 0 },
  { q: 'Kota|datumFTWARE paling ramai?', o: ['Bali', 'Yogyakarta', 'Jakarta', 'Bandung'], a: 0 },
  { q: 'Pekerjaan paling detain di era digital?', o: ['Content creator', 'Guru', 'Dokter', 'Kurir'], a: 0 },
  { q: 'Makanan paling mengenyangkan?', o: ['Nasi', 'Roti', 'Bubur', 'Mi instan'], a: 0 },
];

const VOTE_TIME = 20000;

module.exports = {
  name: 'familyfeud',
  aliases: ['familyfeud', 'feud', 'survei'],
  emoji: '👨‍👩‍👧‍👦',
  desc: 'Family Feud Indonesia! 5 pertanyaan, grup harus tebak jawaban terbanyak.',
  usage:
    '• *familyfeud* — mulai permainan grup\n' +
    '• Semua orang menjawab dengan *1* / *2* / *3* / *4*\n' +
    '• 20 detik per soal\n' +
    '• Jawaban terbanyak & benar = tiap penghulu +100 koin',
  example: 'familyfeud',
  exampleExtra: '\n💡 Minimal 2 orang untuk mulai.',
  groupOnly: true,

  async execute(ctx) {
    const s0 = ctx.getSession('familyfeud');
    if (s0) {
      if (s0.phase === 'lobby') {
        s0.players[ctx.sender] = ctx.name;
        s0.points[ctx.sender] = s0.points[ctx.sender] || 0;
        if (Object.keys(s0.players).length >= 2) return begin(ctx, s0);
        return ctx.reply(`👥 ${tag(ctx.sender)} ikut! (${Object.keys(s0.players).length}/2)`);
      }
      return ctx.reply('⚠️ Family Feud sedang berlangsung.');
    }

    const s = {
      phase: 'lobby',
      host: ctx.sender,
      players: { [ctx.sender]: ctx.name },
      questions: shuffle(QUESTIONS).slice(0, 5),
      index: 0,
      points: {},
      votes: {},
    };
    ctx.setSession('familyfeud', s, 15 * 60 * 1000);
    return ctx.reply(
      `${header('👨‍👩‍👧‍👦', 'FAMILY FEUD', 0)}\n${tag(ctx.sender)} memulai!\n` +
        `Ketik *familyfeud* atau *join* untuk ikut 📢\n${footer()}`
    );
  },

  async onMessage(ctx, s) {
    if (s.phase === 'lobby') {
      if (!['join', 'familyfeud', 'feud', 'ikut', 'gabung'].includes(ctx.lower)) return false;
      s.players[ctx.sender] = ctx.name;
      s.points[ctx.sender] = s.points[ctx.sender] || 0;
      if (Object.keys(s.players).length < 2) {
        return ctx.reply(`👥 ${tag(ctx.sender)} ikut! (${Object.keys(s.players).length}/2)`);
      }
      return begin(ctx, s);
    }

    if (s.phase !== 'question') return false;
    if (!s.players[ctx.sender]) return false;

    const n = parseInt(ctx.text, 10);
    if (Number.isNaN(n) || n < 1 || n > 4) return false;
    if (s.votes[ctx.sender]) return ctx.reply(`⚠️ Kamu sudah memilih (${s.votes[ctx.sender]}).`);

    s.votes[ctx.sender] = n;
    ctx.patchSession('familyfeud', s);
    return ctx.replyTo(ctx.sender, `✅ Oke! Kamu memilih *${n}*.`);
  },
};

function begin(ctx, s) {
  s.phase = 'question';
  s.index = 0;
  ctx.patchSession('familyfeud', s);
  const names = Object.values(s.players).map((n) => tag(n)).join(', ');
  return ctx
    .reply(
      `${header('👨‍👩‍👧‍👦', 'FAMILY FEUD', 0)}\n` +
        `👥 Pemain (${Object.keys(s.players).length}): ${names}\n` +
        `⚡ Balas *1*, *2*, *3*, atau *4*!\n${footer()}`
    )
    .then(() => ask(ctx, s));
}

function ask(ctx, s) {
  const item = s.questions[s.index];
  s.votes = {};
  s.questionAt = Date.now();
  ctx.patchSession('familyfeud', s);

  const options = item.o.map((o, i) => `${i + 1}. *${o}*`).join('\n');
  return ctx
    .reply(
      `${header('👨‍👩‍👧‍👦', `SOAL ${s.index + 1}/${s.questions.length}`, 0)}\n` +
        `❓ *${item.q}*\n\n${options}\n\n⏱️ 20 detik\n${footer()}`
    )
    .then(() => {
      ctx.clearTimer('feud');
      ctx.setTimer(
        'feud',
        () => {
          const cur = ctx.getSession('familyfeud');
          if (!cur || cur.phase !== 'question' || cur.index !== s.index) return;
          resolve(ctx, cur);
        },
        VOTE_TIME
      );
    });
}

function resolve(ctx, s) {
  ctx.clearTimer('feud');
  const item = s.questions[s.index];
  const counts = [0, 0, 0, 0];
  for (const v of Object.values(s.votes || {})) counts[v - 1] += 1;

  const top = counts.indexOf(Math.max(...counts));
  const correct = top === item.a;
  const voted = Object.keys(s.votes || {}).length;

  let out = `${header('👨‍👩‍👧‍👦', `HASIL SOAL ${s.index + 1}`, 0)}\n`;
  item.o.forEach((o, i) => {
    const bar = '█'.repeat(counts[i]) + '·'.repeat(Math.max(0, voted - counts[i]));
    out += `${i + 1}. *${o}* — ${counts[i]} suara ${bar}\n`;
  });

  if (correct && counts[top] > 0) {
    for (const [jid, vote] of Object.entries(s.votes)) {
      if (vote === top) {
        s.points[jid] = (s.points[jid] || 0) + 100;
        state.addCoins(jid, 100, 'familyfeud benar');
      }
    }
    out += `\n✅ Jawaban benar: *${item.o[top]}*!\n🎁 ${counts[top]} orang dapat ${money(100)}`;
  } else if (voted > 0) {
    out += `\n❌ Tidak ada yang benar! Jawaban: *${item.o[item.a]}*`;
  } else {
    out += `\n⏱️ Tidak ada yang menjawab. Jawaban: *${item.o[item.a]}*`;
  }

  const score = Object.entries(s.points)
    .filter(([, p]) => p > 0)
    .sort((a, b) => b[1] - a[1])
    .map(([jid, p]) => `${tag(s.players[jid] || jid)}=${p}`)
    .join(' | ');
  out += `\n🏆 Skor: ${score || 'belum ada'}\n`;

  s.index += 1;
  if (s.index >= s.questions.length) {
    ctx.clearSession('familyfeud');
    const champ = Object.entries(s.points).sort((a, b) => b[1] - a[1])[0];
    if (champ && champ[1] > 0) {
      out += `\n🥇 JUARA: *${tag(s.players[champ[0]] || champ[0])}* dengan ${champ[1]} poin! 🏆`;
      state.addBadge(champ[0], 'Family Feud Champion');
    } else {
      out += '\n🤝 Tidak ada juara — tidak ada yang menjawab.';
    }
    out += `\n${footer()}`;
    return ctx.reply(out);
  }

  ctx.patchSession('familyfeud', s);
  return ctx.reply(`${out}\n➡️ Lanjut!\n${footer()}`).then(() => ask(ctx, s));
}
