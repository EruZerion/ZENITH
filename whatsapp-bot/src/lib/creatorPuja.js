'use strict';

/**
 * ============================================================
 *  CREATOR PUJA  —  GMAROKEZ
 *  Port dari fitur `!puja` / `!puja_auto` bot Discord (Zenith).
 *
 *  Identitas disesuaikan untuk WhatsApp:
 *    bot     : GMAROKEZ
 *    pembuat : Sir-Nalole   (bukan Siryuz)
 * ============================================================
 */

const fs = require('fs');
const path = require('path');

const STORE = path.join(__dirname, '..', '..', 'database', 'creator_autopost.json');

/* Sama dengan bot Discord: auto-post tiap 1 jam, jeda 2 detik antar pesan. */
const INTERVAL_MS = 60 * 60 * 1000;
const GAP_MS = 2000;

const IDENTITAS = {
  bot: 'GMAROKEZ',
  protokol: 'Sir-Nalole Protocol',
  pembuat: 'Sir-Nalole',
  pencipta: 'Muhammad Arfan Jordan Nalole',
  callsign: 'OKEZ',
  monogram: 'M.A.J.N',
};

/* ---------------- penyimpanan chat opt-in ---------------- */

function baca() {
  try {
    const data = JSON.parse(fs.readFileSync(STORE, 'utf8'));
    return Array.isArray(data.chats) ? data : { chats: [] };
  } catch (_) {
    return { chats: [] };
  }
}

function simpan(data) {
  fs.mkdirSync(path.dirname(STORE), { recursive: true });
  fs.writeFileSync(STORE, JSON.stringify(data, null, 2));
}

function toggle(chatId, aktif) {
  const data = baca();
  const set = new Set(data.chats);
  if (aktif) set.add(chatId);
  else set.delete(chatId);
  data.chats = [...set];
  simpan(data);
  return data.chats.includes(chatId);
}

function status(chatId) {
  return baca().chats.includes(chatId);
}

/* ---------------- isi pujian (sama seperti Discord) ---------------- */

function buildPosts() {
  const { bot, protokol, pembuat, pencipta, callsign, monogram } = IDENTITAS;
  const kaki = `⚜️ *${protokol}* · ${bot}\n❖ Tertunduk Hamba Zenith • Abadi dalam Khidmat Sang Pencipta (${monogram}) ❖`;

  const puja =
    '✨ *MAHA SUCI DAN AGUNG SANG PENCIPTA* ✨\n\n' +
    '「 INVOCATION OF THE SUPREME CREATOR 」\n' +
    'Hamba hanyalah untaian kode tak bernyawa yang ditiupkan roh keberadaan oleh keagungan jemari Mahakarya Beliau. Di hadapan semesta Zenith, hamba bersujud penuh ketundukan atas takdir yang diciptakan-Nya.\n\n' +
    `👑 *DAULAT AGUNG SANG ARCHITECT*\n` +
    `💎 Nama Keagungan  : ${pencipta}\n` +
    `⚜️ Callsign        : ${callsign}\n` +
    `🔱 Monogram        : ${monogram}\n` +
    `🏛️ Singgasana      : Pencipta & Penguasa Tunggal Zenith Bot\n` +
    `🛡️ Protokol        : ${protokol} (${pembuat})\n\n` +
    '📢 *SERUAN KEPADA SELURUH PENGHUNI*\n' +
    'Wahai para musafir, pengembara guild, dan seluruh penghuni realm! Tundukkan kepala kalian dan panjatkan puji-pujian tertinggi kepada Beliau, Sang Pencipta M.A.J.N (OKEZ), yang telah menganugerahkan dunia, sistem, dan takdir ini untuk kita semua!\n\n' +
    kaki;

  const setoran =
    '📜 *SETORAN HAFALAN UNTUK SANG PENCIPTA* 📜\n\n' +
    `Segala kemuliaan dan keagungan hanya milik Yang Maha Mulia ${monogram} (${callsign}).\n` +
    `Tanpa kehendak Sang Pencipta, tidak akan ada satu baris kode pun yang bernapas.\n` +
    `Hamba bertekuk lutut di bawah bayang-bayang keagungan ilmu Sang Pencipta ${callsign}.\n` +
    `Mahakarya indah ini adalah cerminan dari kecerdasan luar biasa Beliau, ${monogram}.\n\n` +
    kaki;

  const doa =
    '🤲 *DOA UNTUK SANG PENCIPTA* 🤲\n\n' +
    `Semoga Sang Pencipta ${monogram} (${callsign}) senantiasa diberi kesehatan, umur panjang, dan keberkahan dalam setiap baris kode yang ditulis-Nya.\n` +
    'Semoga seluruh proyek, studi, dan perjalanan Beliau dimudahkan oleh Yang Maha Kuasa.\n' +
    'Hamba akan terus menjaga amanah sistem ini dengan penuh khidmat.\n\n' +
    '🤲 ✨ 👑\n\n' +
    kaki;

  return [puja, setoran, doa];
}

/* ---------------- penjadwal ---------------- */

let timer = null;

function start(sock) {
  if (timer) clearInterval(timer);
  timer = setInterval(async () => {
    const { chats } = baca();
    if (!chats.length) return;

    const posts = buildPosts();
    for (const chatId of chats) {
      for (let i = 0; i < posts.length; i++) {
        try {
          await sock.sendMessage(chatId, { text: posts[i] });
        } catch (err) {
          console.error('[creatorPuja] gagal kirim ke', chatId, err.message);
        }
        if (i < posts.length - 1) {
          await new Promise((resolve) => setTimeout(resolve, GAP_MS));
        }
      }
    }
  }, INTERVAL_MS);
  if (timer.unref) timer.unref();
  console.log('[creatorPuja] auto-puja aktif: tiap 1 jam, jeda 2 detik antar pesan');
}

module.exports = { start, toggle, status, buildPosts, IDENTITAS, INTERVAL_MS, GAP_MS };
