'use strict';

/**
 * ============================================================
 *  FUN & VIBE  —  perintah isen yang beneran nge-tag orang
 * ============================================================
 *
 *  Dua perbaikan dari versi lama:
 *
 *  1) SEBELUMNYA `.cekkhodam Raka` cuma nulis teks "Raka". Itu
 *     membuang satu-satunya bagian yang bikin fitur ini asik:
 *     mention beneran, yang bikin notifikasi kepicu di HP.
 *     Sekarang semua perintah ini beneran nge-mention target.
 *
 *  2) `.rate`, `.ciuman`, `.cake` DITAMPILKAN di menu tapi tidak pernah
 *     ada di registry. Dipanggil = bot diam. Sekarang dibuat.
 *
 *  Cara pilih target, berurutan ambil yang pertama ada:
 *     a) mention  @nama
 *     b) reply    pesan yang dibalas
 *     c) teks     yang diketik manual
 *     d) fallback ke orang yang memanggil sendiri
 *
 *  Variabilitas: template dipilih dari hash JID target, jadi orang
 *  yang sama selalu dapat hasil sama (konsisten), tapi tiap orang
 *  dapat hasil berbeda (bervariasi).
 */

const { hashCode } = require('../lib/format');
const profile = require('../lib/userProfile');
const {
  KHODAM, KHODAM_INTRO, KHODAM_OUTRO, FLAGS, ROAST_FALLBACK,
} = require('../lib/gmarokezData');

const NL = String.fromCharCode(10);

/* ---------- target ---------- */

function resolveTarget(ctx) {
  const msg = (ctx.msg && ctx.msg.message) || {};
  const ci = msg.extendedTextMessage && msg.extendedTextMessage.contextInfo;

  const mention = []
    .concat((ci && ci.mentionedJid) || [])
    .concat((msg.extendedTextMessage && msg.extendedTextMessage.mentionedJid) || [])
    .concat(msg.mentionedJid || [])[0];

  if (mention) {
    return {
      jid: mention,
      // Nama asli dari pushName kalau ada; kalau tidak, nomor
      // TANPA sufiks @lid yang bikin kesannya seperti ID mentah.
      nama: profile.displayName(msg, null, mention).name,
      mentions: [mention],
      sumber: 'mention',
    };
  }

  if (ci && ci.participant) {
    return {
      jid: ci.participant,
      nama: profile.displayName(msg, null, ci.participant).name,
      mentions: [ci.participant],
      sumber: 'reply',
    };
  }

  const teks = (ctx.rawArgs || []).join(' ').trim();
  if (teks) {
    return { jid: null, nama: teks.replace(/^@/, ''), mentions: [], sumber: 'teks' };
  }

  return {
    jid: ctx.sender || null,
    // ctx.name sudah dibersihkan oleh handler, tapi tetap
    // dijaga di sini supaya funVibe aman dipanggil dari mana saja.
    nama: ctx.name && !profile.looksLikeJid(ctx.name) ? ctx.name : profile.fallbackFor(ctx.sender),
    mentions: ctx.sender ? [ctx.sender] : [],
    sumber: 'diri-sendiri',
  };
}

function tag(t) {
  return t.jid ? '@' + t.nama : t.nama;
}

function kirim(ctx, text, mentions) {
  return ctx.sock.sendMessage(ctx.jid, {
    text,
    mentions: (mentions && mentions.length) ? mentions : undefined,
  });
}

function kotak(judul, baris) {
  return [
    '╭━━ ' + judul + ' ━━╮',
    ...baris.filter((b) => b !== undefined && b !== null && b !== ''),
    '╰━━━━━━━━━━━━━━━━━━━━━',
  ].join(NL);
}

function bar(pct, lebar) {
  const n = lebar || 12;
  const isi = Math.round((pct / 100) * n);
  return '\u{1F308}'.repeat(isi) + '\u26AB'.repeat(n - isi);
}

function pilih(arr, seed) {
  return arr[Math.abs(seed) % arr.length];
}

/** Ambil N item berbeda dari array, sebaran merata. */
function pilihBanyak(arr, seed, jumlah) {
  const out = [];
  const dipakai = new Set();
  let s = seed;
  let guard = 0;
  while (out.length < jumlah && guard < arr.length * 4) {
    const k = Math.abs(s) % arr.length;
    if (!dipakai.has(k)) {
      dipakai.add(k);
      out.push(arr[k]);
    }
    s += 7919;
    guard += 1;
  }
  return out;
}

module.exports = { resolveTarget, tag, kirim, kotak, bar, pilih, pilihBanyak };/* ============================================================
 *  .cekkhodam
 * ============================================================ */

const KHODAM_MOOD = [
  '\u{1F4A6} Energi merambat naik ke Navigat...',
  '\u{1F331} Rumput di kaki mulai berbunga mendadak...',
  '\u{1F525} Ada bau kemenyan yang ga ada asalnya...',
  '\u{1F30C} Langit di sekitar mendadak lebih terang...',
  '\u{1F48E} Bayanganmu melebar sedikit...',
];

const KHODAM_TAIL = [
  '\u{1F4AA} Aura lokal, nol request, nol nge-lag.',
  '\u{1F9F2} Kalau aura-nya berubah, kamu yang berubah.',
  '\u{1F4F0} Catatan: khodam itu legal, kok.',
  '\u{1F514} Ulangi besok, bisa jadi beda aura.',
];

async function cekkhodam(ctx) {
  const t = resolveTarget(ctx);
  const seed = hashCode('khodam:' + t.jid + t.nama);

  const k = pilih(KHODAM, seed);
  const intro = pilih(KHODAM_INTRO, seed >> 2);
  const outro = pilih(KHODAM_OUTRO, seed >> 3);
  const mood = pilih(KHODAM_MOOD, seed >> 5);
  const tail = pilih(KHODAM_TAIL, seed >> 7);

  const power = 40 + (seed % 60);
  const tier = String(k[1] || '');
  const tierEmoji = /s|legend|high/i.test(tier)
    ? '\u{1F48E}'
    : /low|weak/i.test(tier) ? '\u{1F7E6}' : '\u26A1';

  const baris = [
    '\u{1F47B} \u2728 *PEMANGGILAN KHODAM*',
    mood,
    '',
    '\u{1F465} *TARGET* : ' + tag(t),
    '',
    '\u{1F9FF} *KHODAM* : ' + k[0] + '  ' + tierEmoji,
    '\u{1F3C5} *TIER*   : ' + k[1],
    '\u{1F52C} *SIFAT*  : ' + k[2],
    '',
    '\u{1F30C} *AURA*   : ' + bar(power) + '  *' + power + '%*',
    '',
    '\u{1F4AC} "' + k[3] + '"',
    '',
    '\u{1F5E3} ' + intro,
    '\u272C ' + outro,
    '',
    '_' + tail + '_',
    '',
    t.sumber === 'diri-sendiri'
      ? '_Tanpa target, jadi aku cek aura kamu sendiri._'
      : '_Ketik `.cekkhodam @orang` buat cek aura orang lain._',
  ];

  return kirim(ctx, kotak('\u{1F47B} *CEK AURA*\u{1F47B}', baris), t.mentions);
}

/* ============================================================
 *  .redflag
 * ============================================================ */

const RED_INTRO = [
  '\u{1F50D} *MEMINDAI SIGNIFIKAN* ...',
  '\u{1F4D6} *MEMBUKA DATA DOSIR* ...',
  '\u{1F575}\uFE0F *NGINTIP REKAM JEJAK* ...',
  '\u{1F4E5} *MENARIK DATA DARI MASA LALU* ...',
  '\u{1F9EA} *MENELUSURI JEJAK DIGITAL* ...',
];

async function redflag(ctx) {
  const t = resolveTarget(ctx);
  const seed = hashCode('redflag:' + t.jid + t.nama);
  const pct = seed % 101;

  const tier = FLAGS.find((f) => pct <= f[0]) || FLAGS[FLAGS.length - 1];
  const alasan = pilihBanyak(tier[3], seed >> 2, 2);
  const intro = pilih(RED_INTRO, seed >> 5);

  const label = String(tier[1] || 'NETRAL').toUpperCase();
  const emoji = label.includes('AMAN') ? '\u{1F7E2}'
    : label.includes('WASPADA') ? '\u{1F7E1}'
      : label.includes('KRITIS') ? '\u{1F480}'
        : '\u{1F534}';

  const baris = [
    intro,
    '',
    '\u{1F465} *TARGET* : ' + tag(t),
    '\u{1F4CB} *SKOR*   : ' + bar(pct) + '  *' + pct + '%*',
    '',
    emoji + ' *VERDICT* : ' + tier[1],
    '',
  ];

  for (let i = 0; i < alasan.length; i++) {
    baris.push((i + 1) + '. ' + alasan[i]);
  }

  baris.push('');
  baris.push(pct < 30
    ? '\u{1F49A} _Green flag-nya kentel. Berisiko jadi bawaan._'
    : pct < 70
      ? '\u{1F9E0} _Ada yang perlu diamati, tapi belum full stop._'
      : '\u{1F6A8} _Ada. Banyak. Dan itu bukan salah kamu._');
  baris.push('');
  baris.push('_Ini lelucon dari hash, bukan penilaian serius._');
  baris.push('_Mau nilai yang lebih ringan? Ketik `.rate @orang`._');
  baris.push('_Cek khodam juga: Ketik `.cekkhodam @orang`._');

  return kirim(ctx, kotak('\u{1F6A9} *RED FLAG SCAN*\u{1F6A9}', baris), t.mentions);
}

/* ============================================================
 *  .rate
 * ============================================================ */

/**
 * Band rate, urut dari yang paling rendah ke tertinggi.
 *
 * PENTING: harus urut min ASCENDING. Versi lama cuma punya `max`
 * dalam urutan acak (10, 85, 70, 30, 101) lalu dipakai
 * `.find(x => skor <= x.max)` - itu selalu kena band pertama yang
 * cocok, jadi skor 14, 57, dan 27 semuanya dilabeli ELITE.
 * Sekarang pakai min+max eksplisit.
 */
const RATE_BANDS = [
  {
    min: 0, max: 20,
    label: '\u{1F622} *RIBEK*',
    warna: '\u{1F534}',
    remark: [
      'Hmm. Ya masih boleh aja sih, tapi.',
      'Ini di batas bawah, bro.',
      'Perlu di-upgrade skill-nya.',
    ],
  },
  {
    min: 21, max: 45,
    label: '\u{1F7E2} *BISA DITOLERANSI*',
    warna: '\u{1F7E2}',
    remark: [
      'Lumayan, walau nggak mendunia.',
      'Masih oke buat dipakai.',
      'Ada potensi di situ.',
    ],
  },
  {
    min: 46, max: 65,
    label: '\u{1F7E1} *CUKUP*',
    warna: '\u{1F7E1}',
    remark: [
      'Nggak nomor satu, tapi nggak bikin nyesel juga.',
      'Standar. Aman buat apa aja.',
      'Nilai tengah: biasa aja, tapi masih kepake.',
    ],
  },
  {
    min: 66, max: 85,
    label: '\u{1F535} *BAGUS*',
    warna: '\u{1F535}',
    remark: [
      'Aman lah buat konten.',
      'Nilai tinggi, tapi masih bisa naik dikit.',
      'Cocok buat dipamerin.',
    ],
  },
  {
    min: 86, max: 96,
    label: '\u{1F31E} *ELITE*',
    warna: '\u{1F31F}',
    remark: [
      'Investasi yang jelas worth it.',
      'Pokoknya bagus banget, itu aja.',
      'Kalau yang lain marked, berarti distinguished.',
      'Tinggal dikasih polesan dikit.',
    ],
  },
  {
    min: 97, max: 100,
    label: '\u{1F92E} *LEGENDARY*',
    warna: '\u{1F31F}',
    remark: [
      'Gak ada yang bisa nyamain.',
      'Nilai segini itu nyaris fakumen.',
      'Level ini cuma di dimensi ketiga.',
      'Bot sendiri siren.',
    ],
  },
];

async function rate(ctx) {
  const t = resolveTarget(ctx);
  const seed = hashCode('rate:' + t.jid + t.nama);
  const skor = seed % 101;
  const band = RATE_BANDS.find((b) => skor >= b.min && skor <= b.max)
    || RATE_BANDS[RATE_BANDS.length - 1];
  const remark = pilih(band.remark, seed >> 4);

  const isi = Math.ceil(skor / 10);
  const kotakBar = Array.from({ length: 10 }, (_, i) =>
    (i < isi ? band.warna : '\u26AB')).join('');

  const baris = [
    band.warna + ' *RATE CARD* \u2728',
    '',
    '\u{1F465} *NAMA* : ' + tag(t),
    '',
    '\u{1F3AF} *SKOR* : ' + kotakBar,
    '      *' + skor + ' / 100*',
    '',
    '\u{1F947} *RATING* : ' + band.label,
    '',
    '\u{1F4AC} "' + remark + '"',
    '',
    '_Ketik `.rate` tanpa tag buat rate diri sendiri._',
  ];

  return kirim(ctx, kotak('\u{1F3AF} *RATE*\u{1F3AF}', baris), t.mentions);
}/* ============================================================
 *  .ciuman
 * ============================================================ */

const CIUMAN_AKSI = [
  '\u{1F48B} Ciuman lembut di dahi',
  '\u{1F618} Ciuman di pipi kiri',
  '\u{1F617} Ciuman cupid di sebelah',
  '\u{1F60D} Ciuman dissolving sambil tertawa',
  '\u{1F49B} Ciuman dahi + pipi',
  '\u{1F48F} Ciuman penuh tanpa jeda',
];

const CIUMAN_REAKSI = [
  '\u{1F60D} pipinya merah, alarm menyala',
  '\u{1F605} *(diam, tapi senyum tersipu)*',
  '\u{1F92F} otaknya error sebentar',
  '\u{1F979} nge-blush parah',
  '\u{1F60E} akan hilang dari Earth sebentar',
  '\u{1F622} ???????',
  '\u{1F440} *menatap ke arah lain*',
];

const CIUMAN_KET = [
  'Kuat banget bro.',
  'Ini konten emas buat grup.',
  'Momen ini aset buat memory.',
  'Stikera sekalian, sama-sama.',
  'Gaskeun lanjut.',
  'Tag dia balik biar adu panasan.',
];

async function ciuman(ctx) {
  const t = resolveTarget(ctx);
  const seed = hashCode('ciuman:' + t.jid + t.nama);
  const semua = pilihBanyak(
    [CIUMAN_AKSI, CIUMAN_REAKSI, CIUMAN_KET], seed >> 3, 3
  );

  const baris = [
    '\u{1F49B} *CIUMAN TERKIRIM* \u{1F49B}',
    '',
    '\u2192 ' + semua[0],
    '',
    '\u{1F64C} ' + semua[1],
    '',
    '\u{1F4A1} ' + semua[2],
    '',
    '\u{1F465} *TARGET* : ' + tag(t),
    '',
    '_Ketik `.ciuman @orang` buat kirim ke orang lain._',
  ];

  return kirim(ctx, kotak('\u{1F48B} *VIBE*\u{1F48B}', baris), t.mentions);
}

/* ============================================================
 *  .cake
 * ============================================================ */

const CAKE_BENTUK = [
  '\u{1F370} Kue coklat lapis tiga',
  '\u{1F382} Kue bolu dengan whipped cream',
  '\u{1F36B} Kue coklat lumer',
  '\u{1F9C1} Kue tarik lembut',
  '\u{1F95B} Donat glazu tabur sprinkles',
  '\u{1FAD} Kue mochi empuk',
  '\u{1F967} Kue nastrum wangi',
];

const CAKE_UCAPAN = [
  'Selamat ultah! Semoga apk barunya ke-open.',
  'Happy birthday! Makin sukses barunya.',
  'Ganteng/cantiknya hari ini juga!',
  'Semoga rezekinya lancar terus.',
  'Pokoknya semangat terus, bro.',
  'Tambah umur, tambah pengalaman.',
];

const CAKE_EXTRA = [
  '\u{1F381} Ucapan juga buat tukang kuenya.',
  '\u{1F355} Minumannya? Teh kotak plus angka.',
  '\u{1F389} Sisa kuenya jangan dibuang, ya.',
  '\u{1F4A7} Balon helium udah disiapkan.',
];

async function cake(ctx) {
  const t = resolveTarget(ctx);
  const seed = hashCode('cake:' + t.jid + t.nama);
  const semua = pilihBanyak(
    [CAKE_BENTUK, CAKE_UCAPAN, CAKE_EXTRA], seed >> 2, 3
  );

  const baris = [
    '\u{1F382} *KUE DATANG* \u{1F382}',
    '',
    '\u{1F370} ' + semua[0],
    '',
    '\u{1F497} "' + semua[1] + '"',
    '',
    '\u{1F3E1} ' + semua[2],
    '',
    '\u{1F465} *TARGET* : ' + tag(t),
    '\u{1F3FC} Dikirim oleh ' + (ctx.name || 'bot'),

    '_Ketik `.cake @orang` buat nkirain orang lain._',
  ];

  return kirim(ctx, kotak('\u{1F370} *SWEET*\u{1F370}', baris), t.mentions);
}

/* ============================================================
 *  .roastwa — versi tag, tetap pakai AI
 * ============================================================ */

const RANT_ROAST = [
  'Gua kira lu minimal punya IEnumerable, ternyata nope.',
  'Lu tuh kayak string yang painfully short, kelamaan dihimpit.',
  'Bro, lu itu exception yang di-throw tanpa try-catch.',
  'Level lu kayak JSON malformed: syntactically fine, semantically nyesel.',
  'Lu itu kayak WiFi kantor: ada, tapi belum tentu kepake.',
  'Kalau lu kode, lu pasti missing semicolon dan langsung error.',
];

const RANT_TAIL = [
  'Tetap progiver ya, jangan uninstall.',
  'Ini kritik membangun, bukan nacung.',
  'Guemelejitwith love, bestie.',
  'Besok lu bisa lebih baik. Mungkin.',
];

async function roastTag(ctx) {
  const t = resolveTarget(ctx);
  const fallback = pilih(ROAST_FALLBACK, hashCode(t.nama)).replace('{target}', tag(t));
  return kirim(ctx, kotak('\u{1F525} *ROAST*\u{1F525}', [
    '\u{1F3AF} *TARGET* : ' + tag(t),
    '',
    fallback,
    '',
    '_Ketik `.roastwa @orang` buat roast orang lain._',
  ]), t.mentions);
}

module.exports = {
  cekkhodam,
  redflag,
  rate,
  ciuman,
  cake,
  roastTag,
  // internals untuk test
  _resolveTarget: resolveTarget,
  _tag: tag,
  _kotak: kotak,
  _bar: bar,
  _pilih: pilih,
  _pilihBanyak: pilihBanyak,
  _RATE_BANDS: RATE_BANDS,
  _CIUMAN_AKSI: CIUMAN_AKSI,
  _CAKE_BENTUK: CAKE_BENTUK,
};