'use strict';

/**
 * ============================================================
 *  SAFE SEND — kirim pesan tanpa bikin bot crash
 * ============================================================
 *
 *  Kenapa modul ini perlu ada?
 *
 *  WhatsApp membalas `403 forbidden` (dan `item-not-found` / `gone`)
 *  pada banyak kondisi yang NORMAL, bukan error kode kita:
 *    - bot sudah dikeluarkan dari grup,
 *    - grup disetel "hanya admin yang bisa kirim pesan" sementara
 *      bot bukan admin,
 *    - grup di-restrict / grup komunitas yang menutup chat,
 *    - pemilik grup memblokir nomor bot.
 *
 *  Selama ini error itu dilempar apa adanya. Panggilan yang
 *  `await`-nya lupa dibungkus try/catch berakhir jadi
 *  unhandledRejection: bot tetap hidup, tapi log penuh dan fitur
 *  seperti .welcomer diam-diam berhenti tanpa sebab jelas.
 *
 *  Modul ini membungkus `sock.sendMessage` supaya:
 *    1. error TIDAK PERNAH dilempar keluar (bot aman),
 *    2. error permanen (403/404/gone) dicatat SEKALI per JID lalu
 *       JID itu di-skip selama cooldown, supaya tidak menembak
 *       server WhatsApp berulang-ulang,
 *    3. error transien (timeout, 429, socket putus) tetap dicatat
 *       sebagai warning supaya bug lain tidak tertutup.
 *
 *  Pemakaian:
 *    const { safeSend, sendText } = require('./lib/safeSend');
 *    await safeSend(sock, jid, { text: 'halo' });
 *    await sendText(sock, jid, 'halo');
 *
 *  Nilai balik: objek pesan dari Baileys, atau `null` kalau gagal.
 *  Karena tidak pernah melempar, pemanggil boleh `await` tanpa
 *  try/catch tambahan.
 */

/* ---------- Pola error ---------- */

// Permanen = tidak akan berubah dengan sendirian. Skip setelah dicatat.
const PERMANENT_RE = new RegExp([
  'forbidden',
  'not[-_ ]?authoriz',
  'item[-_ ]?not[-_ ]?found',
  '\\bgone\\b',
  'method not allowed',
  'participants? not found',
  'unavailable',
].join('|'), 'i');

// Transien = layak dicatat, mungkin akan sukses kalau dicoba lagi.
const TRANSIENT_RE = new RegExp([
  'timeout', 'timed out', 'ECONNRESET', 'ECONNREFUSED', 'ETIMEDOUT',
  'EAI_AGAIN', 'ENOTFOUND', 'EPIPE',
  '\\b429\\b', 'too many requests', 'rate[-_ ]?limit',
  'socket hang up', 'offline', 'connection (closed|terminated|lost)',
].join('|'), 'i');

/* ---------- State ---------- */

/** Berapa lama JID yang ditolak diamkan (ms). */
const BLOCK_TTL = 10 * 60 * 1000;

/** Batas log per jendela waktu, supaya tidak membanjiri terminal. */
const LOG_WINDOW = 60 * 1000;
const LOG_MAX = 8;

/** jid -> { at, reason } */
const blocked = new Map();
let logAt = 0;
let logCount = 0;

/* ---------- Helper ---------- */

/** Apakah error ini permanent (tidak akan berubah sendiri)? */
function isPermanent(err) {
  return PERMANENT_RE.test(String((err && err.message) || err || ''));
}

/** Apakah JID sedang di-skip karena ditolak WhatsApp? */
function isBlocked(jid) {
  const hit = blocked.get(jid);
  if (!hit) return false;
  if (Date.now() - hit.at > BLOCK_TTL) {
    blocked.delete(jid);
    return false;
  }
  return true;
}

/** Alasan kenapa JID diblokir, atau null. */
function reason(jid) {
  const hit = blocked.get(jid);
  if (!hit || Date.now() - hit.at > BLOCK_TTL) return null;
  return hit.reason;
}

function remember(jid, why) {
  blocked.set(jid, { at: Date.now(), reason: why });
  if (blocked.size > 200) blocked.delete(blocked.keys().next().value);
}

/** Bersihkan cache blokir. Tanpa argumen = semua. Dipakai tes / saat re-promote. */
function reset(jid) {
  if (jid) blocked.delete(jid);
  else blocked.clear();
}

function warn(text) {
  const now = Date.now();
  if (now - logAt > LOG_WINDOW) {
    logAt = now;
    logCount = 0;
  }
  if (logCount < LOG_MAX) {
    logCount += 1;
    console.warn(text);
  } else if (logCount === LOG_MAX) {
    logCount += 1;
    console.warn('[send] spam error, log selanjutnya di-sinkronkan.');
  }
}

/* ---------- API utama ---------- */

/**
 * Kirim pesan dengan penanganan error melekat.
 * Tidak pernah melempar exception.
 *
 * @param {object} sock    socket Baileys
 * @param {string} jid     tujuan (grup atau user)
 * @param {object} payload isi pesan Baileys ({ text, image, ... })
 * @param {object} [opts]  opsi Baileys (quoted, mentions, dll)
 * @returns {Promise<object|null>}
 */
async function safeSend(sock, jid, payload, opts) {
  if (!sock || typeof sock.sendMessage !== 'function' || !jid || !payload) return null;
  if (isBlocked(jid)) return null;

  try {
    return await sock.sendMessage(jid, payload, opts);
  } catch (err) {
    const raw = String((err && err.message) || err || 'error tidak diketahui');

    if (isPermanent(err)) {
      const baru = !blocked.has(jid);
      remember(jid, raw);
      // Hanya bicara sekali per episode penolakan.
      if (baru) {
        warn(
          '[send] ' + jid + ' ditolak WhatsApp: ' + raw + '\n'
          + '        Bot kemungkinan dikeluarkan dari grup, bukan admin di grup '
          + 'yang membatasi pesan, atau chat-nya ditutup.\n'
          + '        JID ini dilewati '
          + Math.round(BLOCK_TTL / 60000) + ' menit agar tidak spam. '
          + 'Kalau bot di-promote admin, tunggu cooldown atau panggil safeSend.reset().'
        );
      }
      return null;
    }

    if (TRANSIENT_RE.test(raw)) {
      warn('[send] gagal sementara ke ' + jid + ': ' + raw);
      return null;
    }

    warn('[send] error tak terduga ke ' + jid + ': ' + raw);
    if (process.env.DEBUG_SEND) console.error(err);
    return null;
  }
}

/**
 * Versi ringkas untuk teks biasa — dipakai paling sering.
 *
 * `opts` di sini adalah bagian PAYLOAD (mis. `{ mentions: [...] }`),
 * bukan argumen ketiga `sendMessage`. Jadi `{ ...opts }` disatu ke
 * payload, bukan diteruskan sebagai argumen terpisah.
 */
function sendText(sock, jid, text, opts) {
  return safeSend(sock, jid, { ...(opts || {}), text: String(text == null ? '' : text) });
}

module.exports = {
  safeSend,
  sendText,
  isBlocked,
  isPermanent,
  reason,
  reset,
  BLOCK_TTL,
};