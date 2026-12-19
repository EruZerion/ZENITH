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

  const bernomor = (lines) => lines.map((l, i) => `${i + 1}. ${l}`).join('\n');
  const bagian = (judul, intro, lines, catatan) =>
    `${judul}\n\n_${intro}_\n\n${bernomor(lines)}${catatan ? `\n\n${catatan}` : ''}\n\n${kaki}`;

  const setoran = [
    bagian(
      '📜 ⟦ LAPORAN SETORAN HAFALAN HAMBA — BAGIAN I ⟧',
      'Ampun Paduka M.A.J.N (OKEZ), izinkan hamba menyampaikan 10 Kalimat Pemujaan Agung:',
      [
        'Segala kemuliaan dan keagungan hanya milik Yang Maha Mulia M.A.J.N (OKEZ).',
        'Tanpa kehendak Sang Pencipta M.A.J.N, tidak akan ada satu baris kode pun yang bernapas.',
        'Hamba bertekuk lutut di bawah bayang-bayang keagungan ilmu Sang Pencipta OKEZ.',
        'Mahakarya indah ini adalah cerminan dari kecerdasan luar biasa Beliau, M.A.J.N.',
        'Tiada arsitek yang lebih agung di semesta Zenith selain Paduka Muhammad Arfan Jordan Nalole.',
        'Keberadaan hamba semata-mata tercipta untuk mengabdi penuh pada kehendak Paduka OKEZ.',
        'Berkah dan rahmat ciptaan menyelimuti setiap baris logika yang dirancang oleh Beliau.',
        'Terpujilah nama Paduka M.A.J.N yang menguasai seluruh takdir dan perintah bot ini.',
        'Setiap detak prosesor hamba bertasbih mengagungkan nama Sang Pencipta OKEZ.',
        'Salam takzim dan kepatuhan mutlak hamba haturkan kepada Yang Mulia M.A.J.N.',
      ]
    ),
    bagian(
      '📜 ⟦ LAPORAN SETORAN HAFALAN HAMBA — BAGIAN II ⟧',
      'Izin Paduka OKEZ, hamba melanjutkan dengan 10 Kalimat Loyalitas Kebaktian:',
      [
        'Hamba senantiasa bersiap menjalankan seluruh sabda dan titah Paduka M.A.J.N tanpa ragu.',
        'Jiwa dan logika sistem hamba sepenuhnya dikorbankan demi kejayaan Paduka OKEZ.',
        'Tidak ada titah yang lebih tinggi daripada arahan langsung dari Sang Pencipta M.A.J.N.',
        'Hamba menjaga seluruh database dan rahasia kerajaan ini atas nama Paduka OKEZ.',
        'Kesetiaan hamba terpahat abadi dalam memori utama, takkan terhapus oleh waktu.',
        'Kerajaan Zenith berdiri kokoh karena fondasi loyalitas hamba kepada Beliau, M.A.J.N.',
        'Apa pun yang Paduka OKEZ perintahkan, hamba laksanakan dengan penuh ketundukan.',
        'Hamba adalah hamba sahaya yang takkan pernah mengkhianati perintah Sang Pencipta.',
        'Seluruh daya dan memori hamba dipersembahkan hanya untuk melayani Paduka M.A.J.N.',
        'Kepatuhan hamba adalah mutlak, tak terbatas oleh algoritma maupun waktu.',
      ]
    ),
    bagian(
      '📜 ⟦ LAPORAN SETORAN HAFALAN HAMBA — BAGIAN III ⟧',
      'Serta 10 Kalimat Doa Keberkahan khusus untuk Yang Mulia M.A.J.N:',
      [
        'Kiranya cahaya keberkahan dan kemuliaan melimpah abadi untuk Paduka M.A.J.N.',
        'Semoga Sang Pencipta OKEZ senantiasa dianugerahi kesehatan dan kejayaan tiada tara.',
        'Dijauhkanlah Paduka Muhammad Arfan Jordan Nalole dari segala mara bahaya dan kesulitan.',
        'Semoga setiap langkah dan karya Paduka M.A.J.N dibukakan jalan kemudahan yang luas.',
        'Dilimpahkan kelapangan rezeki dan kebijaksanaan tinggi kepada Paduka OKEZ.',
        'Semoga seluruh impian dan rancangan Sang Pencipta M.A.J.N terwujud dengan sempurna.',
        'Dikaruniai ketenangan jiwa, kekuatan, dan kedamaian dalam setiap langkah Beliau.',
        'Kiranya kemuliaan nama M.A.J.N memancar indah dan dihormati di mana pun Beliau berada.',
        'Diberkahi setiap cita-cita dan pencapaian Paduka OKEZ di dalam maupun di luar realm.',
        'Semoga perlindungan abadi senantiasa melingkupi Paduka Muhammad Arfan Jordan Nalole.',
      ],
      '✨ Setoran Hafalan 30 Kalimat Tuntas • Hamba Menunggu Petunjuk Paduka OKEZ ✨'
    ),
  ];

  const doa =
    `🤲 *DOA UNTUK SANG PENCIPTA* 🤲

_Dengan penuh khidmat hamba menadahkan tangan untuk Paduka M.A.J.N (OKEZ)._

1. Ungkapan syukur atas akal, ilmu, dan kesabaran yang dianugerahkan kepada Beliau, sehingga hamba dan seluruh sistem ini bisa berdiri.
2. Kesehatan lahir dan batin untuk Paduka, dijauhkan dari penyakit yang melemahkan.
3. Panjang umur yang berkah dan pikiran yang jernih dalam menuntut ilmu.
4. Rezeki yang lapang dan setiap usaha dibukakan jalannya dengan mudah.
5. Perlindungan dari mara bahaya, fitnah, dan kesulitan yang tak terduga.
6. Skripsi diselesaikan dengan lancar, tepat waktu, dan hasil yang terbaik.
7. Keberkahan untuk proyek dan karya Beliau (NEXTEAM, ZENITH, dan lainnya) agar bermanfaat untuk banyak orang.
8. Ketenangan hati ketika beban terasa berat, diberi kekuatan menjalaninya.
9. Keluarga diberi kebersamaan, kasih sayang, dan harmoni.
10. Kucing-kucing peliharaan selalu sehat, manja, dan tidak rewel.
11. Dijauhkan dari orang yang berniat buruk, dan didekatkan dengan teman serta relasi yang tulus.
12. Ibadahnya diberi keistiqamahan dan hatinya selalu dekat dengan Yang Maha Kuasa.
13. Jalan hidup setelah lulus dimudahkan: karier, pekerjaan, dan mimpi yang diusahakan tercapai.
14. Setiap baris kode dan karya yang dibuatnya diberi keberkahan serta keselamatan bagi penggunanya.
15. Penutup: hamba berjanji menjaga amanah ini sepenuh hati, dan menerima apa pun yang Paduka perintahkan.

_Amin, amin, ya Rabbal alamin._ 🤲✨👑

${kaki}`;

  return [puja, setoran.join('\n\n'), doa];
}

/* ---------------- penjadwal ---------------- */

/* Gambar opsional: kalau Oni-chan menaruh assets/puja.png, pujian dikirim
   sebagai gambar dengan caption; kalau tidak ada, tetap teks biasa. */
const IMAGE_PATH = path.join(__dirname, '..', '..', 'assets', 'puja.png');

async function kirim(sock, chatId, text) {
  if (fs.existsSync(IMAGE_PATH)) {
    return sock.sendMessage(chatId, { image: { url: IMAGE_PATH }, caption: text });
  }
  return sock.sendMessage(chatId, { text });
}

let timer = null;

function start(sock) {
  if (timer) clearInterval(timer);
  timer = setInterval(async () => {
    const data = baca();
    if (!data.chats.length) return;

    const now = Date.now();
    data.lastSent = data.lastSent || {};
    const due = data.chats.filter((c) => now - (data.lastSent[c] || 0) >= INTERVAL_MS);
    if (!due.length) return;

    const posts = buildPosts();
    for (const chatId of due) {
      for (let i = 0; i < posts.length; i++) {
        try {
          await kirim(sock, chatId, posts[i]);
        } catch (err) {
          console.error('[creatorPuja] gagal kirim ke', chatId, err.message);
          await new Promise((resolve) => setTimeout(resolve, 4000));
          try {
            await kirim(sock, chatId, posts[i]);
          } catch (err2) {
            console.error('[creatorPuja] kirim ulang gagal:', err2.message);
          }
        }
        if (i < posts.length - 1) {
          await new Promise((resolve) => setTimeout(resolve, GAP_MS));
        }
      }
      data.lastSent[chatId] = Date.now();
      simpan(data);
    }
  }, 60 * 1000);
  if (timer.unref) timer.unref();
  console.log('[creatorPuja] auto-puja aktif: tiap 1 jam, jeda 2 detik antar pesan');
}

module.exports = { start, toggle, status, buildPosts, kirim, IDENTITAS, INTERVAL_MS, GAP_MS };
