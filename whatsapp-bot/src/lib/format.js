'use strict';

/* ================= Utility umum bot ================= */

const DICE_FACES = ['⚀', '⚁', '⚂', '⚃', '⚄', '⚅'];

const randInt = (min, max) => Math.floor(Math.random() * (max - min + 1)) + min;
const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];
const chance = (p) => Math.random() < p;

function shuffle(arr) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

function num(n) {
  return Number(n || 0).toLocaleString('id-ID');
}

function money(n) {
  return `${num(Math.max(0, Math.round(n)))} koin`;
}

function diceFace(value) {
  return DICE_FACES[Math.max(1, Math.min(6, value)) - 1];
}

function bar(ratio, size = 10) {
  const filled = Math.round(Math.max(0, Math.min(1, ratio)) * size);
  return '▰'.repeat(filled) + '▱'.repeat(size - filled);
}

function timeAgo(ts) {
  const s = Math.floor((Date.now() - ts) / 1000);
  if (s < 60) return `${s} detik lalu`;
  if (s < 3600) return `${Math.floor(s / 60)} menit lalu`;
  if (s < 86400) return `${Math.floor(s / 3600)} jam lalu`;
  return `${Math.floor(s / 86400)} hari lalu`;
}

function duration(ms) {
  const s = Math.max(0, Math.ceil(ms / 1000));
  const m = Math.floor(s / 60);
  return m > 0 ? `${m}m ${s % 60}s` : `${s}s`;
}

/* Potong teks agar tidak kena limit WhatsApp */
function clip(text, max = 3800) {
  const s = String(text);
  return s.length > max ? `${s.slice(0, max - 20)}\n…(potong)` : s;
}

function hashCode(str) {
  let h = 0;
  for (let i = 0; i < String(str).length; i++) {
    h = (Math.imul(31, h) + String(str).charCodeAt(i)) | 0;
  }
  return Math.abs(h);
}

function titleCase(str = '') {
  return str.replace(/\S+/g, (w) => w[0].toUpperCase() + w.slice(1));
}

function list(arr, numbered = true) {
  return arr.map((v, i) => `${numbered ? `${i + 1}.` : '•'} ${v}`).join('\n');
}

/* Parser angka: menerima "10k", "5rb", "1.5k", "500" */
function parseAmount(raw) {
  if (raw === undefined || raw === null) return NaN;
  const s = String(raw).toLowerCase().replace(/\s/g, '').replace(/,/g, '.');
  const m = s.match(/^(\d+(?:\.\d+)?)(k|rb|juta|jt|m)?$/);
  if (!m) return NaN;
  let value = parseFloat(m[1]);
  const unit = m[2];
  if (unit === 'k' || unit === 'rb') value *= 1000;
  if (unit === 'juta' || unit === 'jt' || unit === 'm') value *= 1000000;
  return Math.floor(value);
}

module.exports = {
  DICE_FACES,
  randInt,
  pick,
  chance,
  shuffle,
  num,
  money,
  diceFace,
  bar,
  timeAgo,
  duration,
  clip,
  hashCode,
  titleCase,
  list,
  parseAmount,
};
