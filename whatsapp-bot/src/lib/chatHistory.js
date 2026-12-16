'use strict';

/**
 * ============================================================
 *  CHAT HISTORY — buffer pesan per grup (untuk .rekap / .sidang)
 * ============================================================
 *
 *  Kenapa perlu modul ini?
 *  -----------------------
 *  `MessageStore` di waSession.js TIDAK bisa dipakai: isinya ciphertext
 *  untuk retry-receipt Baileys, TTL 10 menit, dan tidak menyimpan siapa
 *  pengirimnya. Jadi kita butuh recorder sendiri.
 *
 *  Sifat penting (DEMI PRIVASI & RAM KECIL):
 *  - Hanya di memori (RAM). Tidak pernah ditulis ke disk.
 *  - Maks 60 pesan per grup, hanya pesan TEKS.
 *  - TTL 3 jam -> pesan lama otomatis hilang.
 *  - Maks 40 grup terlacak; grup yang paling lama tidak dipakai dibuang.
 *  -who pun tidak bisa membacakan histori lewat bot.
 *    Command hanya bisa MERINGKAS (AI baca), tidak bisa menampilkan
 *    raw history.
 */

const MAX_PER_CHAT = 60;
const MAX_CHATS = 40;
const TTL_MS = 3 * 60 * 60 * 1000; // 3 jam
const MAX_LEN = 400;               // potong per pesan

/** jid -> { items: [{t, sender, name, text}], touched } */
const chats = new Map();

/**
 * Bersihkan semua entri kedaluwarsa.
 * Dipanggil setiap N detik supaya tidak memakai timer per grup.
 */
function sweep(now = Date.now()) {
  for (const [jid, entry] of chats) {
    if (now - entry.touched > TTL_MS) chats.delete(jid);
  }
  while (chats.size > MAX_CHATS) {
    // Buang chat yang paling lama tidak disentuh.
    let oldestKey = null;
    let oldest = Infinity;
    for (const [k, v] of chats) {
      if (v.touched < oldest) {
        oldest = v.touched;
        oldestKey = k;
      }
    }
    if (oldestKey === null) break;
    chats.delete(oldestKey);
  }
}

let lastSweep = 0;

/**
 * Catat satu pesan teks ke histori.
 * @param {string} jid  remoteJid grup (atau chat pribadi)
 * @param {string} sender  JID pengirim
 * @param {string} name  pushName
 * @param {string} text  isi pesan
 */
function record(jid, sender, name, text) {
  const body = String(text || '').trim();
  if (!body || body.length > MAX_LEN * 2) return false;
  // Abaikan pesan yang cuma perintah bot (dimulai titik).
  if (body.startsWith('.')) return false;

  const now = Date.now();
  if (now - lastSweep > 60 * 1000) {
    sweep(now);
    lastSweep = now;
  }

  let entry = chats.get(jid);
  if (!entry) {
    entry = { items: [], touched: now };
    chats.set(jid, entry);
  }

  entry.items.push({
    t: now,
    sender: String(sender || ''),
    name: String(name || 'Anonim').slice(0, 40),
    text: body.slice(0, MAX_LEN),
  });

  if (entry.items.length > MAX_PER_CHAT) {
    entry.items.splice(0, entry.items.length - MAX_PER_CHAT);
  }
  entry.touched = now;
  return true;
}

/**
 * Ambil N pesan terakhir sebagai teks siap kirim ke AI.
 * @returns {string} baris "nama: pesan", atau "" kalau kosong.
 */
function digest(jid, limit = 40) {
  const entry = chats.get(jid);
  if (!entry || !entry.items.length) return '';

  const now = Date.now();
  const fresh = entry.items.filter((i) => now - i.t <= TTL_MS);
  if (!fresh.length) return '';

  const slice = fresh.slice(-Math.max(1, Math.min(limit, MAX_PER_CHAT)));
  return slice
    .map((i) => `${i.name}: ${i.text}`)
    .join('\n')
    .slice(0, 12000);
}

/**
 * Statistik sederhana: siapa yang paling aktif.
 * Dipakai sebagai konteks tambahan untuk AI.
 */
function activity(jid) {
  const entry = chats.get(jid);
  if (!entry || !entry.items.length) return { total: 0, top: [] };

  const now = Date.now();
  const fresh = entry.items.filter((i) => now - i.t <= TTL_MS);
  const byName = new Map();
  for (const i of fresh) {
    byName.set(i.name, (byName.get(i.name) || 0) + 1);
  }
  const top = [...byName.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 5)
    .map(([name, count]) => ({ name, count }));

  return { total: fresh.length, top };
}

/** Jumlah pesan per orang untuk satu nama (konteks .sidang). */
function messagesBy(jid, name) {
  const entry = chats.get(jid);
  if (!entry) return [];
  const target = String(name || '').toLowerCase();
  const now = Date.now();
  return entry.items
    .filter((i) => now - i.t <= TTL_MS)
    .filter((i) => i.name.toLowerCase() === target || i.sender === name)
    .slice(-12)
    .map((i) => i.text);
}

function clear(jid) {
  if (jid) chats.delete(jid);
  else chats.clear();
}

function stats() {
  return {
    chats: chats.size,
    messages: [...chats.values()].reduce((a, e) => a + e.items.length, 0),
  };
}

module.exports = {
  record,
  digest,
  activity,
  messagesBy,
  clear,
  stats,
  sweep,
  MAX_PER_CHAT,
  MAX_CHATS,
  TTL_MS,
};
