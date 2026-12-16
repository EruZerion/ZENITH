'use strict';

/**
 * ============================================================
 *  USER PROFILE  —  nama yang benar untuk tiap user
 * ============================================================
 *
 *  MASALAH YANG DIPERBAIKI
 *  -----------------------
 *  Bot menyapa: "Halo, 58734130778358@lid!"
 *
 *  Rantainya:
 *    1. handler.js pushName() mengambil msg.pushName || msg.participant
 *       || msg.key.participant
 *    2. Untuk akun LID (format identitas baru WhatsApp), msg.pushName
 *       SERING KOSONG. Maka yang kepakai participant = JID mentah.
 *    3. JID itu lalu ditulis ke state.users[x].name, menimpa nama asli
 *       yang sudah pernah tersimpan.
 *
 *  Akibatnya: nama bagus Once tertimpa JID, dan seterusnya selamanya
 *  JID - walaupun pushName-nya sudah tersedia lagi.
 *
 *  SOLUSI
 *  ------
 *  - Deteksi kapan "nama" itu sebenarnya JID (bukan nama).
 *  - Kalau iya, pakai nama profil yang tersimpan sebelumnya.
 *  - Kalau tetap tidak ada, pakai sapaan ramah - JID TIDAK PERNAH
 *    boleh tampil ke user.
 *  - Nama asli yang ketemu selalu disimpan balik ke state.
 */

/** Domain yang menandai itu JID, bukan nama. */
const JID_DOMAIN = /@(lid|s\.whatsapp\.net|c\.us|us\.whatsapp\.net|g\.us|broadcast)$/i;

/**
 * Apakah string ini kelihatannya JID, bukan nama orang?
 *_true_ kalau kosong, berakhiran domain WA, atau cuma angka panjang.
 */
function looksLikeJid(value) {
  const s = String(value || '').trim();
  if (!s) return true;
  if (JID_DOMAIN.test(s)) return true;
  // Cuma digit dengan panjang minimal 9 dan tanpa spasi = nomor.
  if (/^\+?\d[\d\s.-]{8,}$/.test(s)) return true;
  return false;
}

/** Buang sufiks JID supaya tidak tampil mentah ke user. */
function stripJid(value) {
  return String(value || '').split('@')[0].trim();
}

/**
 * Sapaan cadangan yang enak dibaca.
 * Dipakai hanya kalau benar-benar tidak ada nama sama sekali.
 */
const FALLBACKS = [
  'Sobat', 'Kak', 'Kawan', 'Sahabat', 'Bos',
  'Ganteng', 'Kanteng', 'Bestie', 'Bro',
];

/** Sapaan cadangan, konsisten per JID (supaya tidak berubah-ubah). */
function fallbackFor(jid) {
  const s = String(jid || '');
  let h = 0;
  for (let i = 0; i < s.length; i++) {
    h = (h * 31 + s.charCodeAt(i)) >>> 0;
  }
  return FALLBACKS[h % FALLBACKS.length];
}

/**
 * Nama yang layak ditampilkan.
 *
 * @param {object} msg    pesan Baileys mentah
 * @param {object} saved  entri user dari state (boleh undefined)
 * @param {string} sender JID pengirim
 * @returns {{name:string, sumber:string,rawl:string|null}}
 */
function displayName(msg, saved, sender) {
  // Kandidat dari pesan, berurutan dari paling dipercaya.
  const kandidat = [
    msg && msg.pushName,
    msg && msg.verifiedBizName,
    msg && msg.notifyName,
    msg && msg.participant,
    msg && msg.key && msg.key.participant,
  ];

  for (const k of kandidat) {
    const v = String(k || '').trim();
    if (v && !looksLikeJid(v)) {
      return { name: v, sumber: 'pesan', raw: v };
    }
  }

  // Tidak ada nama di pesan. Pakai yang tersimpan, kalau bukan JID.
  const lama = saved && saved.name ? String(saved.name).trim() : '';
  if (lama && !looksLikeJid(lama)) {
    return { name: lama, sumber: 'tersimpan', raw: lama };
  }

  // Tampilkan nomor HANYA kalau ini memang nomor telepon.
  //
  // PENTING: LID itu BUKAN nomor telepon. LID adalah identitas
  // terpisah yang WhatsApp buat demi privasi, jadi digitnya tidak
  // bisa dipakai sebagai "nomor" user. Kalau kita strip @lid lalu
  // menampilkan digitnya, itu informasi yang SALAH - orangnya bisa
  // saja punya nomor telepon yang berbeda.
  //
  // Jadi: @s.whatsapp.net/@c.us boleh tampil, @lid tidak.
  const pengirim = String(sender || '');
  const domain = pengirim.split('@')[1] || '';

  if (domain && domain.toLowerCase() !== 'lid') {
    const nomor = stripJid(pengirim);
    if (nomor.length >= 4) {
      return { name: nomor, sumber: 'nomor', raw: null };
    }
  }

  return { name: fallbackFor(sender), sumber: 'cadangan', raw: null };
}

/**
 * Resolusi lengkap + langsung menyimpan nama asli ke state.
 * Fungsi ini yang dipakai handler.
 *
 * @param {object} msg
 * @param {object} state modul lib/state
 * @param {string} sender
 * @returns {{name:string, user:object, sumber:string, berubah:boolean}}
 */
function resolve(msg, state, sender) {
  const key = String(sender || '').split('@')[0];
  const saved = state && state.peekUser ? state.peekUser(key) : null;

  const d = displayName(msg, saved, sender);

  // Simpan nama asli kalau kita baru nemu dari pesan.
  const berubah = d.sumber === 'pesan' && (!saved || saved.name !== d.name);
  if (berubah && state && state.setUserName) {
    state.setUserName(key, d.name);
  }

  const user = state ? state.getUser(key, d.name) : { name: d.name, jid: key };

  return { name: d.name, user, sumber: d.sumber, berubah };
}

module.exports = {
  looksLikeJid,
  stripJid,
  fallbackFor,
  displayName,
  resolve,
  FALLBACKS,
};