'use strict';

const { betFrom, takeBet, header, footer } = require('./_helper');
const { pick, shuffle, money } = require('../lib/format');
const state = require('../lib/state');

const WORDS = [
  { w: 'INDONESIA', h: 'Negara di Asia Tenggara' },
  { w: 'KOMPUTER', h: 'Alat hitung elektronik' },
  { w: 'WHATSAPP', h: 'Aplikasi chat paling populer di Indonesia' },
  { w: 'JERUK', h: 'Buah berwarna oranye, kaya vitamin C' },
  { w: 'GUNUNG', h: 'Besar tinggi di bumi' },
  { w: 'SEKOLAH', h: 'Tempat belajar formal' },
  { w: 'MAKAN', h: 'Cara mengisi perut' },
  { w: 'TERBANG', h: 'Perjalanan dengan pesawat' },
  { w: 'MUSIK', h: 'Seni suara ritme' },
  { w: 'TAXI', h: 'Kendaraan berpenumpang dengan tarif' },
  { w: 'JAM', h: 'Alat penunjuk waktu' },
  { w: 'PINTU', h: 'Sarana masuk ke ruangan' },
  { w: 'MIE', h: 'Makanan instan yang sangat laris' },
  { w: 'BATU', h: 'Benda keras dari mineral' },
  { w: 'LANGIT', h: 'Ruang di atas bumi' },
  { w: 'AIR', h: 'H2O' },
  { w: 'KACA', h: 'Bening, bisa tembus pandang' },
  { w: 'PADI', h: 'Sumber beras' },
  { w: 'ANGIN', h: 'Udara yang bertiup' },
  { w: 'BUKU', h: 'Kumpulan kertas berjilid' },
  { w: 'MATA', h: 'Alat penglihatan' },
  { w: 'KULIT', h: 'Lapisan luar tubuh' },
  { w: 'API', h: 'Unsur pembakaran' },
  { w: 'HATI', h: 'Organ vital di rongga dada' },
  { w: 'DUNIA', h: 'Planet tempat kita tinggal' },
  { w: 'KULIT', h: 'Lapisan luar tubuh' },
  { w: 'LIMA', h: 'Jumlah jari pada satu tangan' },
  { w: 'NAGA', h: 'Makhluk mitos bersisik' },
  { w: 'PAKAI', h: 'Mengenakan pakaian' },
  { w: 'KOMPUTER', h: 'Alat hitung elektronik' },
  { w: 'TAMAN', h: 'Ruang hijau khas kota' },
  { w: 'SELAMAT', h: 'Ucapan saat hari jadi' },
  { w: 'CINTA', h: 'Perasaan kasih sayang' },
];

const LIVES = 6;

function masked(word, guessed) {
  return word
    .split('')
    .map((c) => (guessed.includes(c) ? c : '_'))
    .join(' ');
}

module.exports = {
  name: 'hangman',
  aliases: ['hangman', 'tebakkata', 'gallows'],
  emoji: '🔤',
  desc: 'Tebak kata dari petunjuk. 6 nyawa. Bonus koin per tebakan benar.',
  usage:
    '• *hangman* — main acak\n' +
    '• *hangman <kata>* — tebak kata sendiri (max 20 huruf)\n' +
    '• Balas *huruf* atau *kata lengkap*\n' +
    '• *hangman stop* — menyerah',
  example: 'hangman',
  exampleExtra: '\n💡 Tebak satu huruf = +10 koin.',
  groupOnly: false,

  async execute(ctx) {
    if (['stop', 'batal', 'menyerah'].includes(ctx.lower)) {
      if (!ctx.getSession('hangman')) return ctx.reply('⚠️ Tidak ada game aktif.');
      ctx.clearSession('hangman');
      return ctx.reply('🏳️ Diberhentikan.');
    }

    const s0 = ctx.getSession('hangman');
    if (s0) return ctx.reply('⚠️ Game masih berjalan. Selesaikan atau *hangman stop*.');

    const { bet, err } = betFrom(ctx, 0, 0);
    if (err) return ctx.reply(`❌ ${err}`);

    let chosen;
    const custom = (ctx.rawArgs[0] || '').toUpperCase().replace(/[^A-Z]/g, '');
    if (custom.length >= 3 && custom.length <= 20) {
      chosen = { w: custom, h: 'Kata pilihanmu' };
    } else {
      chosen = pick(WORDS);
    }
    if (bet > 0) takeBet(ctx, bet);

    const s = {
      word: chosen.w,
      hint: chosen.h,
      guessed: [],
      lives: LIVES,
      bet,
      startedAt: Date.now(),
    };
    ctx.setSession('hangman', s, 10 * 60 * 1000);
    return startBoard(ctx, s, '🎯 Kata siap!');
  },

  async onMessage(ctx, s) {
    const raw = ctx.text.toUpperCase().replace(/[^A-Z]/g, '');
    if (!raw) return false;

    if (raw === s.word) return win(ctx, s);

    if (raw.length === 1) {
      const c = raw;
      if (s.guessed.includes(c)) return ctx.reply(`⚠️ Huruf *${c}* sudah dipakai.`);
      s.guessed.push(c);
      ctx.patchSession('hangman', s);

      if (s.word.includes(c)) {
        const reward = 10 + s.word.length;
        state.addCoins(ctx.sender, reward, 'hangman huruf benar');
        return startBoard(ctx, s, `✅ Huruf *${c}* benar! +${money(reward)}`);
      }
      s.lives -= 1;
      if (s.lives <= 0) return lose(ctx, s);
      return startBoard(ctx, s, `❌ Huruf *${c}* salah! Nyawa: ${'❤️'.repeat(s.lives)}`);
    }

    return ctx.reply(`❓ Balas dengan *satu huruf* atau *kata lengkap*.`);
  },
};

function startBoard(ctx, s, note) {
  const art = ['', '😀', '😃', '😄', '😁', '😆', '😅'][(LIVES - s.lives) % 7] || '🙂';
  return ctx.reply(
    `${header('🔤', 'TEBAK KATA', s.bet)}\n${note}\n\n` +
      `📖 Petunjuk: *${s.hint}*\n\n` +
      `${art}\n\`${masked(s.word, s.guessed)}\`\n\n` +
      `Nyawa: ${'❤️'.repeat(s.lives)}${'🖤'.repeat(LIVES - s.lives)}\n${footer()}`
  );
}

function win(ctx, s) {
  ctx.clearSession('hangman');
  const prize = 100 + s.word.length * 10 + s.lives * 25;
  state.addCoins(ctx.sender, prize, 'hangman menang');
  state.addStat(ctx.sender, 'wins');
  const secs = Math.round((Date.now() - s.startedAt) / 1000);
  return ctx.reply(
    `${header('🎉', 'TEBAK KATA BERHASIL', s.bet)}\n` +
      `🏆 Kata: *${s.word}*\n⏱️ Waktu: ${secs} detik\n❤️ Nyawa tersisa: ${s.lives}\n\n` +
      `💰 Hadiah: *${money(prize)}*\n💵 Saldo: ${money(ctx.user.coins)}\n${footer()}`
  );
}

function lose(ctx, s) {
  ctx.clearSession('hangman');
  state.addStat(ctx.sender, 'losses');
  let out = `${header('💀', 'GAME OVER', s.bet)}\n\nKata yang dimaksud: *${s.word}*\n`;
  if (s.bet > 0) {
    const back = Math.floor(s.bet * 0.3);
    state.addCoins(ctx.sender, back, 'hangman kalah');
    out += `💸 consolation: ${money(back)}\n`;
  }
  out += `${footer()}`;
  return ctx.reply(out);
}
