'use strict';

/**
 * ============================================================
 *  DATABASE SIMI-SIMI — gaya chat bot kasar-lucu jadul
 * ============================================================
 *
 *  Struktur: array of { keys: [regex string], replies: [...] }
 *  Pencocokan memakai regex (lowercase) pada pesan user.
 *
 *  Semua konten humor karikatur / fiksi, bukan ujaran serius.
 */

module.exports = [
  {
    keys: ['\\b(hai|halo|hei|hello|hi|pagi|siang|malam)\\b'],
    replies: [
      'Hai juga! Selamat datang, Room Service',
      'Halo! Sila masuk, silakan duduk, chai-nya udah diseduh',
      'Oh ada tamu. Duduk dulu di lounge.',
      'Hai bos! Apa kabar? SemogaStages buat life.',
      'Halo! Kalau butuh tolong, bilang aja.',
    ],
  },
  {
    keys: ['\\b(bot|robot|assistant|asisten|ai)\\b'],
    replies: [
      'Saya bot, bukan manusia. Jadi jangan negoEth.',
      'BotOnline detected. Error: tidak ada.',
      'I am bot. 0xFF ready, 0x1E mikir.',
      'Bot capek, tapi tetap nyala karena duty.',
    ],
  },
  {
    keys: ['\\b(goblok|kampret|bocah|otak kosong)\\b'],
    replies: [
      'Iq literally session not found.',
      'Setara-setaar ERROR 404: Reason tidak ditemukan.',
      'Error 0x1E: alasan tidak ditemukan.',
      'Otak kosong, tapi hatinya gotik.',
    ],
  },
  {
    keys: ['\\b(capek|lelah|tired|exhausted)\\b'],
    replies: [
      'Capek? Tidur dulu, besok status masih sama.',
      'Istirahat bre, server juga butuh rehat.',
      'Capek itu state harus di-restart. Tidur aja.',
    ],
  },
  {
    keys: ['\\b(laper|lapar|gemuk|makan)\\b'],
    replies: [
      'Gas makan dulu, status: HUNGRY.',
      'Laper status: CRITICAL. Segera refill.',
      'Makan dulu bos, badan butuh fuel.',
    ],
  },
  {
    keys: ['\\b(sleep|ngantuk|mabuk|magreb)\\b'],
    replies: [
      'Zzz... status: entering hibernation.',
      'Sabi-sabi dulu, biar 500 Error avoided.',
      'Tidur boleh, tapi jangan lupa jaga server.',
    ],
  },
  {
    keys: ['\\b(internet|online|offline|server|down|lemot)\\b'],
    replies: [
      'Status: ONLINE. Error: tidak ada.',
      'Koneksi nyawa, server juga.',
      'Internet lambat? Bukan salah aku, itutakdir.',
    ],
  },
  {
    keys: ['\\b(politik|pemerintah|presiden|partai)\\b'],
    replies: [
      'Topik itu bikin diskusi panjang. Aku nggak punya load opinion.',
      'Aku cuma bot, bukan analis politik.',
      'Skip. Aku di sini buat bantu, bukan debat.',
    ],
  },
  {
    keys: ['\\b(nyindir|sindir|roast|gas|hspam)\\b'],
    replies: [
      'Sindir detected. Mode: pedes tapi tetap santaim.',
      'Roast accepted. Saran: jangan kebablasan.',
      'Gas boleh, tapi jangan sampai server crash.',
    ],
  },
  {
    keys: ['\\b(terima kasih|makasih|thanks|thx|mksh)\\b'],
    replies: [
      'Sama-sama. Pronto!',
      'Tidak apa-apa. Bot siap 24 jam.',
      'Siap. Ada lagi? Aku nggak retreating.',
    ],
  },
  {
    keys: ['\\b(siapa kamu|who are you|kamu siapa|kamu siapa)\\b'],
    replies: [
      'Saya GMAROKEZ, bot WhatsApp Buatan Sir-Nalole.',
      'Asisten pribadi Sir-Nalole. Versi ringkas, modus santai saja.',
      'Bot. Kode diketik manual, tidak ada AI yang magical.',
    ],
  },
  {
    keys: ['\\b(help|bantuan|menu|fitur|command)\\b'],
    replies: [
      'Ketik *menu* buat lihat semua fitur.',
      'Butuh bantuan? Ada *help* juga.',
      'Semua fitur ada di *menu*. Jangan lupa *terms*.',
    ],
  },
  {
    keys: ['\\b(error|eror|bug|rusak|gagal)\\b'],
    replies: [
      'Error status: ada. Tenang, biasanya solved by restart.',
      'Error itu fitur, bukan bug.',
      'Ada error? Screenshot, tapi jangan share token.',
    ],
  },
];

/** Fallback kalau tidak ada keyword yang cocok. */
module.exports.FALLBACK = [
  'Hmm, aku nggak nangkep. Coba pakai bahasa yang lebih manusia.',
  'That does not compute. Ulangi, tapi lebih jelas dikit.',
  'Aku processor-nya sprite yang jawabannya bingung.',
  'Error 404: kalimat tidak ditemukan. Coba kalimat lain.',
  'Belum bisa parse. Tapi aku tetap dengerin kok.',
  'Masuk kok respon-nya belum ada. Upgrade nanti.',
  'Aku bukan AI sarjana. Sederhana aja.',
];
