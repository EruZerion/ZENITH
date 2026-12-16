'use strict';

const { betFrom, takeBet, header, footer, tag } = require('./_helper');
const { pick, chance, money } = require('../lib/format');
const state = require('../lib/state');

const TRUTH = [
  'Siapa orang yang paling kamu suka di grup ini?',
  'Apa hal paling memalukan yang pernah kamu lakukan?',
  'Berapa umur asli kamu? Semua sudah tahu kok!',
  'Apa kebiasaan buruk yang kamu sembunyikan?',
  'Siapa yang paling di-bully di grup ini?',
  'Ceritakan cerita paling memalukan masa kecilmu.',
  'Siapa yang paling ingin kamu garap di grup ini?',
  'Apa hal yang paling kamu takuti?',
  'Kalau bisa mengubah satu hal di dunia, apa?',
  'Siapa yang paling gorgeous di grup ini?',
  'Pernah chat WHO dan delete karena malu?',
  'Apa masalah terbesarmu yang belum kamu ceritakan?',
  'Siapa orang yang paling annoying di grup ini?',
  'Apa kesalahan terbesar yang pernah kamu buat?',
  'Kalau kamu hilang 1 juta rupiah, apa yang kamu lakukan?',
  'Siapa yang paling steal spotlight di grup?',
  'Apa rahasia yang belum pernah kamu ceritakan ke siapa pun?',
  'Pernah nge-flirt sama crush dan ditolak?',
  'Siapa yang kamu pilih: teman dekat atau crush?',
];

const DARE = [
  'Kirim voice note tertawa paling lucu selama 15 detik.',
  'Ketik teks lucu di status WhatsApp kamu selama 5 menit.',
  'Ganti nama display kamu jadi "Robot Rusak" sampai akhir sesi.',
  'Kirim foto selfie termurah kamu ke sini.',
  'Nyanyi lagu Indonesia Raya 2 baris dengan voice note.',
  'Kirim 5 emoji berurutan yang lucu.',
  'Kirim 10 stiker acak yang ada di keyboard kamu.',
  'Balas semua chat temamu dengan emoji doa selama 1 menit.',
  'Kirim lokasi kamu saat ini.',
  'Buat nickname lucu untuk orang di grup, sebut di sini.',
  'Kirim 3 fakta aneh tentang dirimu.',
  'Nyanyikan lagu favoritmu tanpa teks, hanya emoji.',
  'Tulis 5 kalimat pujian untuk orang pertama di bawah.',
];

module.exports = {
  name: 'truthdare',
  aliases: ['truthdare', 'td', 'truth', 'dare'],
  emoji: '🎭',
  desc: 'Truth or Dare. Seru di grup, bisa dengan wager koin juga!',
  usage:
    '• *truthdare* — acak truth atau dare\n' +
    '• *truthdare <taruhan>* — duel: jawab dare atau bayar\n' +
    '• *truthdare dare* / *truthdare truth* — pilih sendiri\n' +
    '• *truthdare stop* — selesai',
  example: 'truthdare 50',
  exampleExtra: '\n💡 Mode wager: kamu yang kena dare harus menyelesaikakan atau kehilangan koin.',
  groupOnly: false,

  async execute(ctx) {
    if (['stop', 'batal', 'skip'].includes(ctx.lower)) {
      if (!ctx.getSession('truthdare')) return ctx.reply('⚠️ Tidak ada sesi aktif.');
      ctx.clearSession('truthdare');
      return ctx.reply('🏳️ Sesi truth or dare selesai.');
    }

    const s0 = ctx.getSession('truthdare');
    if (s0) return ctx.reply('⚠️ Sesi masih jalan. Selesaikan dulu atau *truthdare stop*.');

    const { bet, err } = betFrom(ctx, 0, 0);
    if (err) return ctx.reply(`❌ ${err}`);
    if (bet > 0) takeBet(ctx, bet);

    const forced = ctx.lower.includes('dare') ? 'dare' : ctx.lower.includes('truth') ? 'truth' : pick(['truth', 'dare']);
    const s = { type: forced, bet, dare: pick(DARE), truth: pick(TRUTH), done: false };
    ctx.setSession('truthdare', s, 30 * 60 * 1000);
    return showChallenge(ctx, s);
  },

  async onMessage(ctx, s) {
    if (s.done) return false;
    if (['done', 'selesai', 'oke', 'berhasil'].includes(ctx.lower)) {
      ctx.clearSession('truthdare');
      const reward = 60 + s.bet;
      state.addCoins(ctx.sender, reward, 'truthdare berhasil');
      state.addStat(ctx.sender, 'wins');
      return ctx.reply(`🎉 Berhasil! Kamu menyelesaikan dare, +${money(reward)}\n💵 Saldo: ${money(ctx.user.coins)}`);
    }
    if (['skip', 'ganti', 'nggak'].includes(ctx.lower)) {
      const cost = Math.max(10, Math.floor((s.bet || 10) * 0.3));
      state.addCoins(ctx.sender, -cost, 'truthdare ganti');
      s.dare = pick(DARE);
      s.truth = pick(TRUTH);
      ctx.patchSession('truthdare', s);
      return ctx.reply(`🔄 Diganti! Bayar ${money(cost)}.\n${challengeText(s)}`);
    }
    return false;
  },
};

function challengeText(s) {
  if (s.type === 'truth') {
    return `🤥 *TRUTH*\n❓ ${s.truth}\n\nJawab jujur di sini! Ketik *done* kalau sudah.`;
  }
  return `😈 *DARE*\n🎯 ${s.dare}\n\nKerjakan! Ketik *done* kalau selesai.`;
}

function showChallenge(ctx, s) {
  return ctx.reply(
    `${header('🎭', s.type === 'truth' ? 'TRUTH' : 'DARE', s.bet)}\n\n${challengeText(s)}\n${footer()}`
  );
}
