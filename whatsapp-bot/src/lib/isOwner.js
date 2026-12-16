'use strict';

/**
 * ============================================================
 *  OWNER IDENTIFIER  —  GMAROKEZ
 *  Creator: Sir-Nalole
 * ============================================================
 *  Mengambil nomor Sir-Nalole dari:
 *    1. process.env.OWNER_NUMBER  (dipisah koma)
 *    2. fallback DEFAULT_OWNER_NUMBER
 *
 *  Mendukung format:
 *    - 6281282378763          (mentah)
 *    - 6281282378763@s.whatsapp.net
 *    - 6281282378763@lid      (WhatsApp baru)
 * ============================================================
 */

const fs = require('fs');
const path = require('path');

const DEFAULT_OWNER_NUMBER = '6281282378763';
const OFFICIAL_NAME = 'Sir-Nalole';

/* Buang semua karakter non-digit */
const digitsOnly = (v) => String(v).replace(/\D/g, '');

/* Kumpulan nomor owner, bentuk digit saja */
const OWNER_NUMBERS = new Set(
  (process.env.OWNER_NUMBER || DEFAULT_OWNER_NUMBER)
    .split(',')
    .map((s) => digitsOnly(s))
    .filter((s) => s.length >= 10)
);

/**
 * Ambil identitas dasar dari JID apa pun (s.whatsapp.net / lid / dsb).
 *
 * PENTING: device suffix dibuang DULU ("213845:12@lid" -> "213845"),
 * baru sisanya dibersihkan dari non-digit. Kalau urutannya dibalik,
 * angka device ikut teracik dan hasil perbandingan jadi salah.
 */
function digitsOf(jid) {
  const bare = normalizeJid(jid);
  return bare ? digitsOnly(bare.split('@')[0]) : '';
}

/* ============================================================
 *  OWNER LID  (WhatsApp identitas baru)
 * ============================================================
 *
 * BUG LAMA: `isOwner()` hanya bisa mengenali owner lewat NOMOR
 * telepon. Kalau akun owner pakai format LID (akun baru WhatsApp),
 * JID-nya jadi "213845...@lid" dan TIDAK mengandung nomor telepon
 * sama sekali. Akibatnya owner asli ditolak dengan pesan
 * "hanya untuk owner" - padahal dialah owner.
 *
 * SOLUSI (3 lapis, semua aman):
 *
 *  1) OWNER_LID dari .env   -> ditulis manual, selalu jadi acuan.
 *  2) Auto-learn            -> bot menghafal LID owner saat owner
 *                              BENAR-BENAR mengirim pesan. Yang
 *                              dipakai hanya data dari WhatsApp
 *                              (msg.key.participant / remoteJid),
 *                              NEVER dari teks atau nama yang diketik
 *                              siapa pun. Jadi tidak bisa dipalsukan.
 *  3) Nomor telepon          -> jalur lama, tetap jalan.
 *
 * Auto-learn disimpan di file kecil supaya tidak hilang tiap restart.
 */

const LID_FILE = path.join(__dirname, '..', '..', 'database', 'owner-lid.json');
let ownerLids = loadLids();

function loadLids() {
  try {
    if (fs.existsSync(LID_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(LID_FILE, 'utf8'));
      return new Set((parsed.lids || []).map(String).filter(Boolean));
    }
  } catch (err) {
    console.error('[isOwner] gagal baca owner-lid.json:', err.message);
  }
  return new Set(
    (process.env.OWNER_LID || '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean)
  );
}

function saveLids() {
  try {
    fs.mkdirSync(path.dirname(LID_FILE), { recursive: true });
    fs.writeFileSync(LID_FILE, JSON.stringify({ lids: [...ownerLids] }, null, 2));
  } catch (err) {
    console.error('[isOwner] gagal simpan owner-lid.json:', err.message);
  }
}

/**
 * Hafal JID/LID milik owner.
 *
 * SUMBER KEBENARAN HANYA metadata WhatsApp, tidak pernah dari teks:
 *   - key.participantPn / key.senderPn  -> nomor telepon pengirim
 *     (dipakai WhatsApp khusus untuk kasus LID)
 *   - key.participant / key.remoteJid    -> JID itu sendiri
 *
 * Kalau nomor telepon dari metadata cocok dengan nomor owner, maka
 * JID/LID di sebelahnya adalah milik owner. Kalau tidak ada nomor
 * telepon di metadata, JID itu TIDAK bisa diikat ke owner sama
 * sekali - jadi tidak dihafal. Ini yang mencegah akun lain ikut
 * ter-register sebagai owner.
 *
 * @returns {boolean} true kalau ada JID baru yang tersimpan
 */
function rememberOwnerJid(msg) {
  if (!msg || !msg.key) return false;
  const k = msg.key;

  // Nomor telepon pengirim, kalau WhatsApp menyertakan (kasus LID).
  const nomorDari = [k.participantPn, k.senderPn]
    .filter(Boolean).map(digitsOf);
  const nomorDikenal = nomorDari.find((d) => OWNER_NUMBERS.has(d));

  if (!nomorDikenal) return false; // tidak ada bukti -> jangan hafal

  // JID yang mungkin milik owner. JID GRUP (@g.us) dan status
  // broadcast TIDAK PERNAH disimpan - itu identitas percakapan,
  // bukan identitas orang.
  const jids = [k.participant, k.remoteJid]
    .map(normalizeJid)
    .filter(Boolean);

  let added = false;
  for (const clean of jids) {
    if (ownerLids.has(clean)) continue;
    ownerLids.add(clean);
    added = true;
  }
  if (added) saveLids();
  return added;
}

/**
 * Normalkan JID ke bentuk baku: buang device suffix ("123:45" ->
 * "123") tapi JANGAN buang domain ("@lid" tetap disimpan), buang
 * juga JID grup dan status broadcast.
 *
 * Cara: hapus hanya bagian ":<angka>". Kalau pakai split(':')[0],
 * maka "123:45@lid" jadi "123" sementara yang tersimpan "123@lid",
 * sehingga tidak ketemu.
 */
function normalizeJid(jid) {
  const s = String(jid || '').trim();
  if (!s || s === 'status@broadcast' || s.includes('@g.us')) return null;
  return s.replace(/:\d+(?=@|$)/g, '');
}

function isOwnerLid(jid) {
  const clean = normalizeJid(jid);
  if (!clean) return false;
  return ownerLids.has(clean);
}

/**
 * Apakah deretan digit ini milik owner?
 *
 * `longgar` diaktifkan HANYA untuk nomor telepon realistis, dan
 * hanya untuk menutup satu digit typo di depan (mis. "062812...").
 * Tanpa syarat panjang minimum, digit pendek apa pun bisa cocok
 * dan akun lain ikut dianggap owner.
 */
function digitsAreOwner(d, longgar) {
  if (!d) return false;
  if (OWNER_NUMBERS.has(d)) return true;
  if (!longgar) return false;
  // Hanya tolerate kalau panjangnya realistis untuk nomor telepon.
  if (d.length < 10) return false;
  return [...OWNER_NUMBERS].some((n) => d.endsWith(n) || n.endsWith(d));
}

/** Panjang >= 10 dianggap nomor telepon (bukan LID pendek). */
const isPhoneDigits = (d) => d.length >= 10 && d.length <= 15;

/**
 * Semua identitas yang diketahui milik owner, termasuk nomor
 * telepon dan LID yang sudah dihafal.
 */
function ownerIdentityMatches(jid) {
  const clean = normalizeJid(jid);
  if (!clean) return false;
  if (ownerLids.has(clean)) return true;
  const d = digitsOf(clean);
  return digitsAreOwner(d, isPhoneDigits(d));
}

/**
 * Apakah JID ini milik owner?
 * @param {string} jid contoh: 6281282378763@s.whatsapp.net
 */
function isOwner(jid) {
  if (!jid) return false;

  // Jalur 1: LID / device yang sudah dihafal (sudah terbukti).
  if (isOwnerLid(jid)) return true;

  // Jalur 2: nomor telepon.
  const d = digitsOf(jid);
  return digitsAreOwner(d, isPhoneDigits(d));
}

/**
 * Cek pengirim pesan. Di grup, identitas diambil dari participant.
 *
 * Perhatikan `key.participantPn` / `key.senderPn`: WhatsApp
 * mengirim nomor telepon pengirim DI SAMPING JID LID-nya. Tanpa
 * dua field ini, akun owner berformat LID selalu gagal dikenali -
 * karena JID-nya tidak mengandung nomor telepon sama sekali.
 *
 * @param {object} ctx
 * @param {object} msg pesan mentah Baileys (opsional)
 */
function isOwnerMsg(ctx, msg) {
  const k = (msg && msg.key) || (ctx && ctx.msg && ctx.msg.key) || null;
  const candidates = [
    k && k.participantPn,   // nomor telepon pengirim (kal LID)
    k && k.senderPn,        // nomor telepon pengirim (chat pribadi)
    k && k.participant,
    k && k.remoteJid,
    ctx && ctx.sender,
    ctx && ctx.msg && ctx.msg.key && ctx.msg.key.participant,
  ];
  return candidates.some((c) => c && c !== 'status@broadcast' && isOwner(c));
}

/** Nama resmi developer */
function ownerName() {
  return OFFICIAL_NAME;
}

/** Balasan penolak standar */
const DENY_TEXT =
  '⚠️ Akses ditolak!\n' +
  'Perintah ini hanya dapat dijalankan oleh\n' +
  'Creator ' + OFFICIAL_NAME + '.';

/**
 * Guard untuk command owner.
 * @returns {boolean} true kalau HARUS lanjut (owner)
 */
function requireOwner(ctx, msg) {
  if (isOwnerMsg(ctx, msg)) return true;
  ctx.reply(DENY_TEXT);
  return false;
}

function ownerList() {
  return [...OWNER_NUMBERS];
}

/** Semua JID owner yang dikenal (nomor + LID/device yang dihafal). */
function ownerJids() {
  return [...OWNER_NUMBERS, ...ownerLids];
}

module.exports = {
  isOwner,
  isOwnerMsg,
  requireOwner,
  ownerName,
  ownerList,
  ownerJids,
  rememberOwnerJid,
  isOwnerLid,
  normalizeJid,
  digitsOf,
  DENY_TEXT,
  OFFICIAL_NAME,
  DEFAULT_OWNER_NUMBER,
};
