'use strict';

/**
 * ============================================================
 *  KALKULATOR PASANGAN / WETON / ZODIAK ABAL-ABAL
 * ============================================================
 *
 *  Deterministic: pasangan nama yang sama SELALU menghasilkan persen yang
 *  sama. Dipakai crypto.createHash('sha256') supaya:
 *    - tidak butuh dependency tambahan
 *    - hash stabil lintas restart (node crypto builtin)
 *    - tidak bisa dimanipulasi seperti hashCode 32-bit yang gampang tabrakan
 *
 *  Nama dinormalisasi lebih dulu (lowercase + trim + spasi rapi) supaya
 *  "Okez" dan " okez " dianggap orang yang sama.
 */

const crypto = require('crypto');

/* ---------- Weton Jawa (7 hari) ---------- */
const WETON = ['Kliwon', 'Legasari', 'Pahangan', 'Pon', 'Weling', 'Kemandan', 'Rebo'];

/* ---------- Zodiak ---------- */
const ZODIAC = [
  { name: 'ARIES', emoji: '🐏', el: 'api' },
  { name: 'TAURUS', emoji: '🐂', el: 'bumi' },
  { name: 'GEMINI', emoji: '👯', el: 'angin' },
  { name: 'CANCER', emoji: '🦀', el: 'air' },
  { name: 'LEO', emoji: '🦁', el: 'api' },
  { name: 'VIRGO', emoji: '👧', el: 'bumi' },
  { name: 'LIBRA', emoji: '⚖️', el: 'angin' },
  { name: 'SCORPIO', emoji: '🦂', el: 'air' },
  { name: 'SAGITTARIUS', emoji: '🏹', el: 'api' },
  { name: 'CAPRICORN', emoji: '🐐', el: 'bumi' },
  { name: 'AQUARIUS', emoji: '♒', el: 'angin' },
  { name: 'PISCES', emoji: '🐟', el: 'air' },
];

/* ---------- Elemen weton ---------- */
const ELEMENT = {
  api: '🔥',
  air: '💧',
  bumi: '🌍',
  angin: '🌬️',
};

/* ---------- Ramalan per rentang persen ---------- */
const RAMALAN = [
  { min: 0, max: 24, text: 'Konflik. Basi. Jalur ini perlu ekstensi mental.' },
  { min: 25, max: 44, text: 'Awalnya ribet, tapi ada separuh jalan. Sabar aja.' },
  { min: 45, max: 59, text: 'Middle ground. Nggak ada drama, tapi nggak ada drama juga.' },
  { min: 60, max: 74, text: 'Lumayan sinkron. Perjalanan dan komunikasi adalah kunci.' },
  { min: 75, max: 89, text: 'Strong connection. Tapi jangan sampai sombong.' },
  { min: 90, max: 99, text: 'Jarang ada pasangan kayak gini. Jaga baik-baik.' },
  { min: 100, max: 100, text: '100%. Super langka. Jaga baik-baik.' },
];

/** Normalisasi nama: lowercase, trim, rapatkan spasi. */
function normalizeName(name) {
  return String(name || '').trim().toLowerCase().replace(/\s+/g, ' ');
}

/**
 * Hash deterministik 0..100 dari dua nama.
 * Urutan nama TIDAK berpengaruh (a,b === b,a) supaya "Okez & Citra"
 * sama dengan "Citra & Okez".
 */
function hashPercent(nameA, nameB) {
  const a = normalizeName(nameA);
  const b = normalizeName(nameB);
  if (!a || !b) throw new Error('nama kosong');

  // Urutkan agar simetris.
  const pair = [a, b].sort().join('\u0000');
  const digest = crypto.createHash('sha256').update(pair, 'utf8').digest('hex');
  // Ambil 8 hex pertama -> integer 32-bit -> modulo 101 (0..100).
  const int = parseInt(digest.slice(0, 8), 16);
  return int % 101;
}

/** Zodiak dari nama (deterministik dari hash). */
function zodiacOf(name) {
  const digest = crypto
    .createHash('sha256')
    .update(normalizeName(name), 'utf8')
    .digest('hex');
  return ZODIAC[parseInt(digest.slice(0, 4), 16) % ZODIAC.length];
}

/** Weton dari nama (deterministik dari hash). */
function wetonOf(name) {
  const digest = crypto
    .createHash('sha256')
    .update(normalizeName(name), 'utf8')
    .digest('hex');
  return WETON[parseInt(digest.slice(4, 8), 16) % WETON.length];
}

/** Ramalan teks sesuai persen. */
function ramalanFor(percent) {
  const range = RAMALAN.find((r) => percent >= r.min && percent <= r.max);
  return range ? range.text : RAMALAN[0].text;
}

/** Skor 0..3 per kategori (buat visual). */
function scoreOf(percent, max) {
  return Math.min(3, Math.round((percent / max) * 3));
}

/**
 * Hitung profil kecocokan lengkap.
 * @returns {{percent:number, ramalan:string, weton:{a,b,same},
 *   zodiac:{a,b,same,elementMatch}, bars:object}}
 */
function calculate(nameA, nameB) {
  const percent = hashPercent(nameA, nameB);

  const wetonA = wetonOf(nameA);
  const wetonB = wetonOf(nameB);
  const zodiacA = zodiacOf(nameA);
  const zodiacB = zodiacOf(nameB);

  return {
    percent,
    ramalan: ramalanFor(percent),
    weton: {
      a: wetonA,
      b: wetonB,
      same: wetonA === wetonB,
      element: wetonElement(wetonA),
    },
    zodiac: {
      a: zodiacA,
      b: zodiacB,
      same: zodiacA.name === zodiacB.name,
      elementMatch: zodiacA.el === zodiacB.el,
      element: ELEMENT[zodiacA.el],
    },
    bars: {
      komunikasi: scoreOf(percent, 100),
      kepercayaan: scoreOf((percent + 7) % 101, 100),
      ketawa: scoreOf((percent * 3) % 101, 100),
      kesepakatan: scoreOf((percent + 23) % 101, 100),
    },
  };
}

/** Elemen weton (mapping sederhana 7 hari -> 5 unsur). */
function wetonElement(weton) {
  const map = {
    Kliwon: 'bumi',
    Legasari: 'api',
    Pahangan: 'air',
    Pon: 'angin',
    Weling: 'api',
    Kemandhan: 'air',
    Rebo: 'bumi',
  };
  return ELEMENT[map[weton] || 'bumi'];
}

/** Bar ASCII 0..3 dalam gaya mIRC lama. */
function bar(score) {
  return '█'.repeat(score) + '░'.repeat(3 - score);
}

module.exports = {
  calculate,
  hashPercent,
  zodiacOf,
  wetonOf,
  ramalanFor,
  scoreOf,
  bar,
  normalizeName,
  WETON,
  ZODIAC,
  ELEMENT,
  RAMALAN,
};
