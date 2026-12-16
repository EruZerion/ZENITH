'use strict';

/**
 * ============================================================
 *  HUB GAMES  —  output yang lebih hidup
 * ============================================================
 *
 *  Tujuan: supaya daftar game kelihatan hidup, bukan teks datar.
 *  Idenya: setiap game dikelompokkan berdasarkan MOOD, diberi bar
 *  "energi", dan ada `.games acak` untuk rekomendasi.
 *
 *  Gamanya persis sama dengan yang sudah ada (tidak menambah game
 *  baru) - hanya cara menampilkannya yang lebih menarik.
 */

const { randInt } = require('../lib/format');

const NL = String.fromCharCode(10);
// Backtick dipakai lewat konstanta, bukan ditulis langsung di dalam
// string, supaya tidak bentrok dengan kutip string.
const TICK = String.fromCharCode(96);

/**
 * Katalog: mood, energi (1-3), tips singkat.
 * energi 3 = paling ramai, 2 = seru, 1 = santai.
 */
const GAMES = [
  { cmd: 'dadu', name: 'Lempar Dadu', mood: 'seru', energy: 2, tip: 'Bisa betting koin' },
  { cmd: 'suit', name: 'Suit Duel', mood: 'adu', energy: 3, tip: '1v1, paling ramai' },
  { cmd: 'koin', name: 'Coin Flip', mood: 'cepet', energy: 1, tip: 'Bisa dapat streak' },
  { cmd: 'slot', name: 'Jackpot', mood: 'judi', energy: 2, tip: 'Mesin slot' },
  { cmd: 'tebak', name: 'Tebak Angka', mood: 'otak', energy: 1, tip: '1-100, anybody bisa' },
  { cmd: 'matematika', name: 'Duel Hitung', mood: 'otak', energy: 2, tip: 'Head-to-head cepet' },
  { cmd: 'tic', name: 'Tic Tac Toe', mood: 'klasik', energy: 1, tip: 'X versus O' },
  { cmd: 'hangman', name: 'Hangman', mood: 'tebak', energy: 1, tip: 'Tebak kata' },
  { cmd: 'anagram', name: 'Anagram', mood: 'otak', energy: 1, tip: 'Susun kata' },
  { cmd: 'memory', name: 'Memory Card', mood: 'ingat', energy: 1, tip: 'Uji ingatan' },
  { cmd: 'kuis', name: 'Kuis', mood: 'belajar', energy: 1, tip: 'Pengetahuan umum' },
  { cmd: 'familyfeud', name: 'Family Feud', mood: 'grup', energy: 2, tip: 'Paling asyik rame-rame' },
  { cmd: 'truthdare', name: 'Truth or Dare', mood: 'grup', energy: 3, tip: 'Hanya buat yang berani' },
  { cmd: 'siapa', name: 'Siapa Aku', mood: 'tebak', energy: 1, tip: 'Tebak tokoh' },
  { cmd: 'balapan', name: 'Balapan', mood: 'balapan', energy: 2, tip: 'Kecepatan' },
  { cmd: 'undian', name: 'Undian', mood: 'grup', energy: 2, tip: 'Giveaway random' },
  { cmd: 'bowling', name: 'Bowling', mood: 'klasik', energy: 1, tip: '10 frame' },
  { cmd: 'king', name: 'Raja Grup', mood: 'grup', energy: 2, tip: 'Poin tertinggi jadi raja' },
];

/** Emoji per mood - biar cepat dipindai mata. */
const MOOD_EMOJI = {
  seru: '\u{1F3B2}',
  adu: '\u2694\uFE0F',
  cepet: '\u{1FA99}',
  judi: '\u{1F3B0}',
  otak: '\u{1F9E0}',
  klasik: '\u274C',
  tebak: '\u{1F9B0}',
  ingat: '\u{1F9E1}',
  belajar: '\u{1F4A1}',
  grup: '\u{1F465}',
  balapan: '\u{1F3CE}\uFE0F',
};

/** Bar energi. */
function energyBar(n) {
  const v = Math.max(1, Math.min(3, Number(n) || 1));
  return '\u25B0'.repeat(v) + '\u25B1'.repeat(3 - v);
}

const RULE = '\u2500'.repeat(30);

/** Kartu satu game. */
function card(g) {
  const emoji = MOOD_EMOJI[g.mood] || '\u{1F3AE}';
  return emoji + ' *' + g.name + '*  ' + energyBar(g.energy) + NL
    + '   ' + TICK + '.' + g.cmd + TICK + ' - ' + g.tip;
}

/**
 * Susun output HUB GAMES.
 * @param {string} [filter] nama game atau mood
 */
function buildHub(filter) {
  const q = String(filter || '').trim().toLowerCase();
  let list = GAMES;

  if (q) {
    list = GAMES.filter(
      (g) => g.cmd.includes(q)
        || g.name.toLowerCase().includes(q)
        || g.mood.includes(q)
    );
  }

  if (!list.length) {
    return [
      '\u{1F3AE} *GAME "' + filter + '" tidak ditemukan.*',
      '',
      'Coba `.games` untuk daftar semua.',
      'Atau filter, misalnya `.games duel`.',
    ].join(NL);
  }

  const b = [];
  b.push('\u{1F3AE} *HUB GAMES*' + (q ? ' - filter: *' + filter + '*' : ''));
  b.push(RULE);

  // Kelompokkan berdasarkan mood supaya enak dipindai.
  const groups = new Map();
  for (const g of list) {
    if (!groups.has(g.mood)) groups.set(g.mood, []);
    groups.get(g.mood).push(g);
  }

  for (const entry of groups) {
    const mood = entry[0];
    const items = entry[1];
    b.push('');
    b.push((MOOD_EMOJI[mood] || '\u{1F3AE}') + ' *' + mood.toUpperCase() + '*');
    for (const g of items) {
      b.push('  ' + energyBar(g.energy) + ' ' + TICK + '.' + g.cmd + TICK + ' - ' + g.tip);
    }
  }

  b.push('');
  b.push(RULE);
  b.push('\u{1F3B2} Energi: ' + energyBar(3) + ' paling ramai  |  '
    + energyBar(2) + ' seru  |  ' + energyBar(1) + ' santai');
  b.push('');
  b.push('\u{1F3AF} *Acak*: `.games acak` - rekomendasi buat kamu');
  b.push('\u{1F50D} *Filter*: `.games duel` | `.games grup` | `.games otak`');

  return b.join(NL);
}

/** Rekomendasi personal: 3 game acak. */
function buildRandom() {
  const pool = GAMES.slice();
  const pilih = [];
  while (pilih.length < 3 && pool.length) {
    pilih.push(pool.splice(randInt(0, pool.length - 1), 1)[0]);
  }

  return [
    '\u{1F3AF} *REKOMENDASI*\u{1F3AF}*',
    RULE,
    '',
    pilih.map(card).join(NL + NL),
    '',
    RULE,
    '_Mau yang lain? `.games` untuk daftar semua._',
  ].join(NL);
}

/** Command `.games`. */
async function gamesCmd(ctx) {
  const arg = (ctx.rawArgs || []).join(' ').trim();
  if (arg === 'acak' || arg === 'random') {
    return ctx.reply(buildRandom());
  }
  return ctx.reply(buildHub(arg));
}

module.exports = {
  games: gamesCmd,
  game: gamesCmd,
  _GAMES: GAMES,
  _buildHub: buildHub,
  _buildRandom: buildRandom,
  _card: card,
  _energyBar: energyBar,
  _MOOD_EMOJI: MOOD_EMOJI,
};
