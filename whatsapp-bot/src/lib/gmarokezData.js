'use strict';

/**
 * Data lokal GMAROKEZ.
 * Dipisah dari logic supaya gampang nambah isi.
 * Total file ini kecil, jadi RAM tetap irit.
 */

const BRAND = {
  name: 'GMAROKEZ',
  creator: 'Sir-Nalole',
  credit: 'Developed with \u2764\uFE0F by Sir-Nalole | GMAROKEZ Bot',
};

/* ============ KHODAM: nama absurd, hasil tetap konsisten per nama ============ */

const KHODAM = [
  ['Kulkas Sharp 2 Pintu', 'Sangat Mistis', 'Pendingin beneran', 'Dingin tapi humor-nya galak.'],
  ['Nasi Uduk Basi', 'Berbau', 'Suka nge-judge', 'Aromanya bikin status berubah.'],
  ['Kucing Garong', 'Legendaris', 'Tidur 18 jam', 'Muncul pas lagi debug.'],
  ['TV Karaoke', 'Berisik', 'Nyanyi tanpa izin', 'Volume auto maksimal.'],
  ['Rice Cooker Paranormal', 'Langka', 'Masak jam 3 pagi', 'Masakannya enak, napasnya bau.'],
  ['Nokia 3310', 'Legenda', 'Baterainya abadi', 'Anti crash, anti signal.'],
  ['Lemari Es Kaca', 'Misterius', 'Bikin beku', 'Apapun yang disimpan jadi dingin.'],
  ['Dispenser Air Minum', 'Sibuk', 'Suka nurut', 'Nakal tapi indispensable.'],
  ['Kipas Angin Dexie', 'Ribut', 'Pusingin kepala', 'Gosip sedunia.'],
  ['Sepeda Motor Japek', 'Berisik', 'Ngebut tanpa rem', 'KefasBuffers terus.'],
  ['Bot Yang Suka Skip', 'Hantu', 'Skip semua invite', 'Absen tapi cuek.'],
  ['Bantalan Kursi Gaming', 'Nyaman', 'Anti kencing', 'Pendukung utama rebound.'],
  ['Kipas Salon', 'Ramai', 'Bikin rambut berantakan', 'Gaya tapi-etika.'],
  ['Es Krim Meleleh', 'Leleh', 'Hilang sendiri', 'Nggak ada yang bisa dipegang.'],
  ['Charger Rusak', 'Ngejelasin', 'Disconnect acak', 'Reason: nggak ada alasan.'],
  ['Pintu Warung', 'Loyal', 'Nutup sendiri', 'Yang keluar harus bayar.'],
  ['Kucing Oren Ngambek', 'Dramatis', 'Marah 11 bulan', 'Marahnya udah kadaluarsa.'],
  ['Rice Cooker Cacat', 'Ngelantur', 'Masak nasi jadi bubur', 'Masalah level negara.'],
  ['Sapu Irit Aneka Ria', 'Ngebut', 'Ganti nama tiap minggu', 'Intinya, dia murah meriah.'],
  ['Lampu TL Mati', 'Redup', 'Mati-mati hidup', 'Watt besar, suara kecil.'],
];

/* Kalimat pembuka & penutup khodam */
const KHODAM_INTRO = [
  'Gue cek aura kamu dulu ya...',
  'Anjir, hasilnya gede nih.',
  'Merapat dulu, in progress...',
  'Sip, data khodam udah ketemu.',
  'Woy, jangan kaget ya.',
];

const KHODAM_OUTRO = [
  'Bawa ke mana-mana, jangan ditinggal.',
  'Rawat baik-baik, dia udah langka.',
  'Share ke grup biar semua kena.',
  'Hook, jangan lupa sebut namanya.',
  'Kalau whatsApp lagi, panggil dia lagi.',
];

/* ============ RED FLAG / GREEN FLAG ============ */

const FLAGS = [
  [15, 'GREEN FLAG TOTAL', '\uD83D\uDFE2', [
    'Auranya hijau banget. Lolos.',
    'Nggak ada red flag, cuma wkwk vibes.',
    'Kamu aman, chilling bareng.',
    'Clean. Tapi bukan boring.',
  ]],
  [35, 'MAYBE GREEN', '\uD83D\uDFE1', [
    'Aman, tapi ada itu loh yang diselipin.',
    'Netral. Tinggal lihat kelanjutannya.',
    'Lumayan lah, tapi perlu diobserve.',
    'Flag-nya ambigu, kayak sinyal di pasar.',
  ]],
  [60, 'YELLOW FLAG', '\uD83D\uDFE0', [
    'Ada yang perlu diwaspadai, cok.',
    'Agak ribet, tapi belum danger.',
    'Hmm, mikirin dulu sebelum commit.',
    'Still oke, tapi masuk zona abu-abu.',
  ]],
  [82, 'RED FLAG MUNCUL', '\uD83D\uDD34', [
    'Bro, red flag-nya keliatan dari sini.',
    'Ini bukan green, tapi mahal.',
    'Run cepat, drama-nya udah kelihatan.',
    'Clue udah aku kasih, DMV-kan kamu.',
  ]],
  [100, 'CRITICAL RED FLAG', '\uD83D\uDEA8', [
    'Ini harus di-unfollow seketika.',
    'Red flag level maksimal, angkatSelector.',
    'Alarm merah! Segera cek ulangEQUL-kan.',
    'Cari yang lain, market masih banyak.',
  ]],
];

/* ============ ROAST FALLBACK kalau AI mati ============ */

const ROAST_FALLBACK = [
  '{target} itu kayak wifi kantoran: sering hilang, tapi tetap ditunggu.',
  'Kalau {target} itu lagu, sering di-skip tapi tetap diputar.',
  '{target} punyaPWOnly charm: gratis tapi sering lemot.',
  'Kalau {target} itu nilai, udah di-warning berkali-kali.',
  '{target} itu kayak ojol jam 3 pagi: nggak ada yang mau pesan.',
  '{target} tipe yang bilang iya tapi nggak pernah acting.',
  '{target} itu wifi kafe: password-nya semua orang tahu.',
];

/* ============ BRAT TONES (fallback kalau API brat mati) ============ */

const BRAT_TONES = [
  '{t} and thats kinda the point',
  '{t} no thoughts just brat',
  '{t} im so back',
  '{t} anyway thats my point',
  '{t} core memory unlocked',
  '{t} (i literally dont care)',
];

module.exports = { BRAND, KHODAM, KHODAM_INTRO, KHODAM_OUTRO, FLAGS, ROAST_FALLBACK, BRAT_TONES };
