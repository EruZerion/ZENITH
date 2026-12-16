'use strict';

const { header, footer } = require('./_helper');
const { shuffle, money } = require('../lib/format');
const state = require('../lib/state');

const BANK = [
  { q: 'Berapa jumlah provinsi di Indonesia sekarang?', a: '38', o: ['38', '34', '36', '37'] },
  { q: 'Siapa proklamator kemerdekaan Indonesia?', a: 'Soekarno', o: ['Soekarno', 'Mohammad Hatta', 'Sutan Sjahrir', 'Tan Malaka'] },
  { q: 'Apa lambang negara Indonesia?', a: 'Garuda Pancasila', o: ['Garuda Pancasila', 'Bintang', 'Padma', 'Merah Putih'] },
  { q: 'Danau terbesar di Indonesia?', a: 'Danau Toba', o: ['Danau Toba', 'Danau Sentani', 'Danau Maninjau', 'Danau Tamblingan'] },
  { q: 'Mata uang negara Jepang?', a: 'Yen', o: ['Yen', 'Won', 'Yuan', 'Dollar'] },
  { q: 'Planet terbesar di Tata Surya?', a: 'Jupiter', o: ['Jupiter', 'Saturnus', 'Neptunus', 'Uranus'] },
  { q: 'Lagu Indonesia Raya diciptakan oleh?', a: 'WR Supratman', o: ['WR Supratman', 'Ismail Marzuki', 'Kusbini', 'C Simanjuntak'] },
  { q: 'Apa hasil utama MCU di rumah sakit?', a: 'Penyembuhan pasien', o: ['Penyembuhan pasien', 'Pembangunan rumah', 'Penjualan obat', 'Penyimpanan sampah'] },
  { q: 'Siapa president pertama Indonesia?', a: 'Ir. Soekarno', o: ['Ir. Soekarno', 'Mr. Hatta', 'Sultan Hasanuddin', 'Daeng Sienna'] },
  { q: 'Berapa jumlah sila dalam Pancasila?', a: '5', o: ['5', '3', '4', '6'] },
  { q: 'Gunung tertinggi di Indonesia?', a: 'Puncak Jaya', o: ['Puncak Jaya', 'Gunung Kerinci', 'Gunung Rinjani', 'Gunung Semeru'] },
  { q: 'Hewan yang menghasilkan susu?', a: 'Sapi', o: ['Sapi', 'Ayam', 'Kuda nil', 'Kucing'] },
  { q: 'Zat apa dalam buah yang penting bagi tubuh?', a: 'Vitamin C', o: ['Vitamin C', 'Vitamin A', 'Protein', 'Lemak'] },
  { q: 'Siapa pencipta mesin uap modernize?', a: 'James Watt', o: ['James Watt', 'Isaac Newton', 'Thomas Edison', 'Leonardo da Vinci'] },
  { q: 'Indonesia merdeka pada tahun?', a: '1945', o: ['1945', '1942', '1946', '1939'] },
  { q: 'Berapa warna pelangi?', a: '7', o: ['7', '6', '8', '5'] },
  { q: 'Olahraga dengan 11 pemain per tim?', a: 'Sepak bola', o: ['Sepak bola', 'Voli', 'Basket', 'Futsal'] },
  { q: 'Apa kepanjangan WWW?', a: 'World Wide Web', o: ['World Wide Web', 'World Wide Wait', 'Web Wide World', 'Wide World Web'] },
  { q: 'Satuan internasional untuk arus listrik?', a: 'Ampere', o: ['Ampere', 'Volt', 'Ohm', 'Watt'] },
  { q: 'Puncak tertinggi dunia di Nepal adalah?', a: 'Mount Everest', o: ['Mount Everest', 'K2', 'Kangchenjunga', 'Makalu'] },
  { q: 'Mata uang negara Inggris?', a: 'Poundsterling', o: ['Poundsterling', 'Euro', 'Dollar', 'Yen'] },
  { q: 'Organ tubuh yang menghasilkan insulin?', a: 'Pankreas', o: ['Pankreas', 'Hati', 'Ginjal', 'Paru'] },
  { q: 'Warna daun yang mengandung klorofil?', a: 'Hijau', o: ['Hijau', 'Kuning', 'Merah', 'Oranye'] },
  { q: 'Alat musik petik dari Hawaii?', a: 'Ukulele', o: ['Ukulele', 'Suling', 'Piano', 'Terompet'] },
  { q: 'Apa kepanjangan ASAP?', a: 'American Society of Anesthesiologists', o: ['American Society of Anesthesiologists', 'Aplikasi', 'Alat', 'Aman'] },
  { q: 'Negara dengan kanal paling terkenal?', a: 'Belanda', o: ['Belanda', 'Swiss', 'Austria', 'Jerman'] },
  { q: 'Berapa jumlah huruf abjad Indonesia?', a: '26', o: ['26', '24', '25', '27'] },
  { q: 'Bapak kedokteran Indonesia?', a: 'Dr. Cipto Mangunkusumo', o: ['Dr. Cipto Mangunkusumo', 'Dr. Soetomo', 'Dr. Rajiman', 'Dr. Kusuma'] },
  { q: 'Olahraga asal Jepang dengan raket kecil?', a: 'Bulu tangkis', o: ['Bulu tangkis', 'BWF', 'Tenis', 'Sepak takraw'] },
];

const normalize = (s) => String(s).toLowerCase().replace(/[^a-z0-9]/g, '');


module.exports = {
  name: 'kuis',
  aliases: ['kuis', 'quiz', 'trivia'],
  emoji: '🧠',
  desc: 'Kuis pengetahuan umum. 5 soal beruntun, streak makin panjang makin besar hadiah.',
  usage:
    '• *kuis* — mulai kuis\n' +
    '• Balas *nomor* 1-4 atau ketik jawabannya\n' +
    '• *kuis stop* — berhenti',
  example: 'kuis',
  exampleExtra: '\n💡 Setiap benar dapat 50 + (streak × 20) koin.',
  groupOnly: false,

  async execute(ctx) {
    if (['stop', 'batal'].includes(ctx.lower)) {
      if (!ctx.getSession('kuis')) return ctx.reply('⚠️ Tidak ada kuis aktif.');
      ctx.clearSession('kuis');
      return ctx.reply('🏳️ Kuis diakhiri.');
    }
    if (ctx.getSession('kuis')) return ctx.reply('⚠️ Kuis sedang berjalan. Jawab dulu atau *kuis stop*.');

    const s = {
      questions: shuffle(BANK).slice(0, 5),
      index: 0,
      streak: 0,
      earned: 0,
      startedAt: Date.now(),
    };
    ctx.setSession('kuis', s, 10 * 60 * 1000);
    return askQuestion(ctx, s);
  },

  async onMessage(ctx, s) {
    const item = s.questions[s.index];
    let answer = null;
    const n = parseInt(ctx.text, 10);
    if (!Number.isNaN(n) && n >= 1 && n <= item.o.length) {
      answer = item.o[n - 1];
    } else {
      const clean = normalize(ctx.text);
      answer = item.o.find((o) => normalize(o) === clean) || null;
    }
    if (answer === null) return false;

    const last = s.index === s.questions.length - 1;

    if (normalize(answer) === normalize(item.a)) {
      s.streak += 1;
      const gain = 50 + s.streak * 20;
      s.earned += gain;
      state.addCoins(ctx.sender, gain, 'kuis benar');
      state.addStat(ctx.sender, 'wins');
      await ctx.reply(
        `✅ *Benar!*\n📖 ${item.q}\n🎁 +${money(gain)} · 🔥 Streak ${s.streak}\n` +
          (last ? '\n🏁 Kuis selesai!' : '\n➡️ Lanjut ke soal berikutnya...')
      );
      if (last) return finish(ctx, s);
      s.index += 1;
      ctx.patchSession('kuis', s);
      return askQuestion(ctx, s);
    }

    s.streak = 0;
    state.addStat(ctx.sender, 'losses');
    await ctx.reply(
      `❌ *Salah!*\n📖 ${item.q}\n💡 Jawaban: *${item.a}*\n` + (last ? '\n🏁 Kuis selesai!' : '\n➡️ Lanjut...')
    );
    if (last) return finish(ctx, s);
    s.index += 1;
    ctx.patchSession('kuis', s);
    return askQuestion(ctx, s);
  },
};

function askQuestion(ctx, s) {
  const item = s.questions[s.index];
  const options = item.o.map((o, i) => `${i + 1}. *${o}*`).join('\n');
  return ctx.reply(
    `${header('🧠', `KUIS ${s.index + 1}/${s.questions.length}`, 0)}\n` +
      `❓ *${item.q}*\n\n${options}\n\n` +
      `🔥 Streak: ${s.streak} · 🎁 Koin: ${money(s.earned)}\n${footer()}`
  );
}

function finish(ctx, s) {
  ctx.clearSession('kuis');
  const secs = Math.round((Date.now() - s.startedAt) / 1000);
  ctx.user.points = (ctx.user.points || 0) + s.earned;
  state.save();
  if (s.streak >= 4) state.addBadge(ctx.sender, 'Kuis Master');
  return ctx.reply(
    `${header('🏁', 'KUIS SELESAI', 0)}\n` +
      `🎁 Total hadiah: *${money(s.earned)}*\n⏱️ Waktu: ${secs} detik\n` +
      `💵 Saldo: ${money(ctx.user.coins)}\n\nKetik *kuis* lagi untuk main!\n${footer()}`
  );
}
