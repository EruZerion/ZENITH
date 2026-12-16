'use strict';

const { header, footer } = require('./_helper');
const { pick, money } = require('../lib/format');
const state = require('../lib/state');

const FIGURES = [
  { n: 'Soekarno', c: 'Pahlawan nasional', clues: ['Proklamator kemerdekaan Indonesia', 'Dijuluki Bung Karno', 'Lahir di Surabaya tahun 1906'] },
  { n: 'Mohammad Hatta', c: 'Pahlawan nasional', clues: ['Ketua DPA', 'Bung Karno', '1902'] },
  { n: 'Abraham Lincoln', c: 'Presiden Amerika', clues: ['Presiden ke-16 Amerika Serikat', 'Tinggi badan 1,93 meter', 'Memperjuangkan penghapusan perbudakan'] },
  { n: 'Albert Einstein', c: 'Ilmuwan', clues: ['Merumuskan teori relatifitas', 'Rumus E mc pangkat dua', 'Nobel Fisika tahun 1921'] },
  { n: 'Nelson Mandela', c: 'Pemimpin Afrika Selatan', clues: ['Dipenjara selama 27 tahun', 'Nobel Perdamaian tahun 1993', 'Presiden pertama berkulit hitam di negaranya'] },
  { n: 'Ibu Kartini', c: 'Pahlawan nasional', clues: ['Pendidikan', '1904', 'Raden'] },
  { n: 'Edison', c: 'Penemu', clues: ['Penemu lampu pijar komersial', 'Memiliki patent lebih dari seribu', 'Dikenal dengan kutipan tentang DAO'] },
  { n: 'Marie Curie', c: 'Ilmuwan', clues: ['Penemu radio aktif', 'Hanya wanita yang menerima dua Nobel', 'Ditemukan bersama suaminya Pierre Curie'] },
  { n: 'Bill Gates', c: 'Teknologi', clues: ['MENDIRIKAN Microsoft bersama Paul Allen', 'Mendirikan Bill Gates Foundation', 'Pernah jadi orang terkaya di dunia'] },
  { n: 'Cristiano Ronaldo', c: 'Pemain sepak bola', clues: ['Pernah membela Manchester United dan Real Madrid', 'Nomor 7', 'Dikenal dengan nama CR7'] },
  { n: 'Michael Jordan', c: 'Pemain basket', clues: ['Memakai nomor 23', 'Bermain di Chicago Bulls', 'Dijuluki GOAT'] },
  { n: 'Stephen Hawking', c: 'Ilmuwan', clues: ['Penyakit sclerosis ALS', 'Menulis buku A Brief History of Time', 'Berjalan dengan kursi roda'] },
  { n: 'Kak Lenny', c: 'Komedi', clues: ['Komikus asal Surabaya', 'Bertubuh pendek', 'Rajin share video unik'] },
  { n: 'Tim Cook', c: 'CEO Apple', clues: ['CEO Apple sejak tahun 2011', 'Menggantikan Steve Jobs', 'Dikenal sangat rendah hati'] },
  { n: 'Sun Yat Sen', c: 'Pahlawan China', clues: ['Bapak revolusi modern China', 'Nama aslini Dr. Sun Yat-Sen', 'Xinhai Revolution tahun 1911'] },
  { n: 'Raisa', c: 'Penyanyi', clues: ['Traveler', '2012', 'Jakarta'] },
  { n: 'I Gusti Ngurah Rai', c: 'Pahlawan Bali', clues: ['Bali', '1946', 'Kota'] },
  { n: 'Cut Nyak Dhih', c: 'Pahlawan nasional', clues: ['Aceh', '1888', 'Pahlawan'] },
  { n: 'Sultan Hasanuddin', c: 'Pahlawan nasional', clues: ['Makassar', '1635', 'Gowa'] },
  { n: 'Tuanku Imam Bonjol', c: 'Pahlawan nasional', clues: ['Padri', '1804', 'Sumatera'] },
];

module.exports = {
  name: 'siapa',
  aliases: ['siapa', 'whoami', 'tebaksiapa'],
  emoji: '🕵️',
  desc: 'Siapa aku? 3 petunjuk, 3 kesempatan. Makin cepat = makin banyak koin.',
  usage:
    '• *siapa* — mulai permainan\n' +
    '• Ketik nama tokoh yang kamu tebak\n' +
    '• *siapa stop* — menyerah',
  example: 'siapa',
  exampleExtra: '\n💡 Hadiah 200-400 koin tergantung sisa kesempatan.',
  groupOnly: false,

  async execute(ctx) {
    if (['stop', 'batal', 'menyerah'].includes(ctx.lower)) {
      if (!ctx.getSession('siapa')) return ctx.reply('⚠️ Tidak ada permainan aktif.');
      const s = ctx.getSession('siapa');
      ctx.clearSession('siapa');
      return ctx.reply(`🏳️ Menyerah. Jawaban: *${s.answer}*`);
    }
    if (ctx.getSession('siapa')) return ctx.reply('⚠️ Masih ada permainan. Jawab dulu atau *siapa stop*.');

    const f = pick(FIGURES);
    const s = {
      answer: f.n,
      clues: f.clues,
      category: f.c,
      shown: 0,
      tries: 0,
      startedAt: Date.now(),
    };
    ctx.setSession('siapa', s, 5 * 60 * 1000);
    return prompt(ctx, s, '🤔 *Siapa aku ini?*');
  },

  async onMessage(ctx, s) {
    if (s.tries >= 3) return false;
    const guess = ctx.text.replace(/[^a-zA-Z\s]/g, '').trim();
    if (!guess) return false;

    s.tries += 1;
    s.shown += 1;
    ctx.patchSession('siapa', s);

    const norm = (v) => v.toLowerCase().replace(/\s+/g, ' ').trim();
    if (norm(guess) === norm(s.answer) || norm(s.answer).includes(norm(guess))) {
      const secs = Math.max(1, Math.round((Date.now() - s.startedAt) / 1000));
      const prize = 200 + s.tries * 100;
      ctx.clearSession('siapa');
      state.addCoins(ctx.sender, prize, 'siapa benar');
      state.addStat(ctx.sender, 'wins');
      return ctx.reply(
        `${header('🎉', 'TEBAKAN BENAR', 0)}\n` +
          `🏆 *${s.answer}*\n⏱️ ${secs} detik · ${s.tries} percobaan\n` +
          `💰 Hadiah: *${money(prize)}*\n💵 Saldo: ${money(ctx.user.coins)}\n${footer()}`
      );
    }

    if (s.tries >= 3) {
      ctx.clearSession('siapa');
      state.addStat(ctx.sender, 'losses');
      return ctx.reply(
        `${header('💀', 'GAME OVER', 0)}\nJawaban: *${s.answer}*\n📂 Kategori: ${s.category}\n${footer()}`
      );
    }

    return prompt(ctx, s, `❌ *${guess}* bukan dia. Petunjuk tambahan:\n💡 ${s.clues[s.shown - 1]}`);
  },
};

function prompt(ctx, s, note) {
  const shown = s.clues.slice(0, s.shown).map((c, i) => `${i + 1}. ${c}`).join('\n');
  return ctx.reply(
    `${header('🕵️', 'SIAPA AKU?', 0)}\n${note}\n\n📂 Kategori: *${s.category}*\n\n` +
      `💡 Petunjuk:\n${shown}\n\n❤️ Kesempatan tersisa: ${3 - s.tries}\n${footer()}`
  );
}

