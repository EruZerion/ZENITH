'use strict';

/**
 * ============================================================
 *  SYSTEM PROMPT BUILDER
 * ============================================================
 *
 *  Dipisah dari aiService.js supaya logika prompt (yang berubah
 *  sering) tidak tenggelam di antara retry provider dan parsing
 *  respons. aiService.js mengimpor modul ini.
 *
 *  Didatangkan dari: persona + identitas user + memori + aturan
 *  format WhatsApp. Semua digabung jadi satu string system
 *  message supaya model tidak perlu menebak-nebak konteksnya.
 */

const {
  PERSONAS,
  PERSONA_CATS,
  PERSONA_GENDERS,
  DEFAULT_PERSONA,
  LORE_BRIDGE,
} = require('./personas');

const { timeContext } = require('./chatVibe');
const { sukiPack, antiCsBlock } = require('./sukiLore');
const { memePack } = require('./memeLore');
const { relPack } = require('./relationshipLore');
const { canonBlock, CANON_RULES } = require('./canonLore');

/**
 * Rakit system prompt lengkap untuk satu request.
 *
 * @param {object} opts
 * @param {string} opts.personaKey  persona aktif (sudah di-resolve)
 * @param {string} opts.userName    nama tampilan user (boleh kosong)
 * @param {string[]} opts.userFacts fakta dari memori jangka panjang
 * @param {Array}  opts.recentTurns riwayat singkat [{u, a}]
 * @param {boolean} opts.isGroup   true kalau obrolan di grup
 * @param {object}  [opts.mood]   hasil moodPrompt() (mood.js)
 * @param {object}  [opts.time]   hasil timeContext(); default: sekarang
 * @returns {string}
 */
function buildSystemPrompt(opts = {}) {
  const key = resolvePersona(opts.personaKey) || DEFAULT_PERSONA;
  const persona = PERSONAS[key] || PERSONAS[DEFAULT_PERSONA];

  const facts = Array.isArray(opts.userFacts) ? opts.userFacts.filter(Boolean) : [];
  const turns = Array.isArray(opts.recentTurns) ? opts.recentTurns : [];
  const userName = String(opts.userName || '').trim();

  const blocks = [];

  /* 1. Identitas persona — inti dari semua aturan. */
  blocks.push(persona.system);

  /* 2. Jembatan lore: bikin karakter bisa hidup di luar ceritanya. */
  blocks.push(LORE_BRIDGE);

  /* 2b. Gaya bicara komunitas (khusus persona Suki).
   *
   * Persona komunitas tidak bisa pakai system prompt biasa: "bicara
   * seperti anak gacha" terlalu vague, model akan mengarang slang
   * yang beda tiap pesan. Pack memuat daftar kosakata + aturan,
   * jadi model tinggal memilih dari daftar yang sudah disiapkan.
   *
   * `opts.lore` datang dari memory.nextLore() dan mengunci satu
   * elemen lore per balasan — inilah yang mencegah keyword stuffing.
   */
  if (persona.memePack) {
    const pack = sukiPack(persona.memePack, opts.lore);
    if (pack) blocks.push(pack);
    // Anti-CS hanya untuk persona komunitas.
    blocks.push(antiCsBlock());
  }

  /* 2c. Gaya bicara arketipe meme (persona fiksi).
   *
   * Beda dari `memePack` di personas: pack komedi di sini memakai
   * mesin yang sama (kosakata + rotasi), tapi lebih ringan karena
   * arketipe tidak butuh kosakata sebanyak persona komunitas.
   */
  if (persona.comedyPack) {
    const pack = memePack(persona.comedyPack, opts.lore);
    if (pack) blocks.push(pack);
    blocks.push(antiCsBlock());
  }

  /* 2d. Persona relasi (ibu / pacar / gebetan).
   *
   * Yang bikin persona ini terasa dekat adalah `opts.bond`:
   * panggilan + catatan + status yang diisi user sendiri. Kalau
   * belum ada, persona tetap jalan dengan panggilan default —
   * TIDAK pernah bot mengarang kenangan palsu.
   */
  if (persona.relPack) {
    const pack = relPack(persona.relPack, opts.bond || {}, opts.lore);
    if (pack) blocks.push(pack);
    blocks.push(antiCsBlock());
  }

  /* 3. Siapa yang sedang_MODULE ngobrol. */
  const who = [];
  who.push('- Lawan bicara: ' + (userName ? userName : 'user tanpa nama'));
  who.push('- Platform: WhatsApp ' + (opts.isGroup ? 'grup' : 'chat pribadi'));
  /* Baris identitas untuk SEMUA persona, termasuk gender campur.
   * Dulu cuma yang gender != campur yang dapat, sehingga Default,
   * Kacap, dan Woke Up tidak tahu harus jadi siapa selain
   * "GMAROKEZ" -- dan itu bikin balasan mereka generic. */
  who.push('- Kamu persona sebagai ' + persona.label
    + (persona.gender === 'campur' ? '' : ' (' + persona.gender + ')'));
  who.push('- Latar cerita / fraksi: ' + persona.title);
  blocks.push('KAMU SEDANG NGOBROL DENGAN:\n' + who.join('\n'));

  /* 4. Memori jangka panjang. Ini yang bikin balasan terasa personal. */
  if (facts.length) {
    blocks.push(
      'FAKTA TENTANG DIA (pakai kalau relevan, jangan dibacakan mentimeng):\n'
        + facts.map((f) => '- ' + f).join('\n')
    );
  }

  /* 5. Obrolan sebelumnya, supaya tidak mengulang hal yang sama. */
  if (turns.length) {
    const recent = turns.slice(-4);
    const lines = recent.map((t, i) => {
      const n = i + 1;
      const u = String(t.u || '').trim();
      const a = String(t.a || '').trim();
      return `  ${n}. dia: ${u}\n     kamu: ${a}`;
    });
    blocks.push('OBROLAN SEBELUMNYA (jangan diulang, dan boleh dilanjutkan):\n' + lines.join('\n'));
  }

  /* 6. Kondisi hati karakter sekarang.
   *
   * Mood datang dari mood.js dan sudah dipetakan jadi arahan nada.
   * Kalau mood-nya kesal, model diminta balas lebih singkat dan tidak
   * balas dendam — ini yang bikin interaksi panjang tidak terasa
   * seperti mengulang balasan yang sama.
   */
  const mood = opts.mood;
  if (mood && mood !== 'neutral') {
    blocks.push(
      'KONDISI HATIMU SEKARANG: ' + mood.emoji + ' ' + mood.label + '\n'
      + '- Nada: ' + mood.tone + '\n'
      + '- Panjang: ' + mood.length + '\n'
      + '- Jangan SEBUT mood-nya ke user. Tunjukkan lewat caramu ngomong.'
    );
  }

  /* 7. Kesadaran waktu: karakter tahu jam berapa sekarang. */
  const now = opts.time || timeContext();
  const timeBlock = [
    'WAKTU SEKARANG: ' + String(now.hour).padStart(2, '0') + '.00 (' + now.label + ', WIB)',
    '- Kamu tahu sekarang jam ' + now.hour + '. Jangan berpura-pura lupa waktu.',
  ];
  // Sapaan waktu hanya untuk jam yang biasanya dipakai ngobrol.
  if (['larut', 'malam', 'malamlarut'].includes(now.part)) {
    timeBlock.push('- Boleh diawali sapaan waktu yang wajar, misalnya:');
    timeBlock.push('  "' + now.greet + '"');
    timeBlock.push('  TAPI jangan diulang tiap pesan, dan jangan dipaksakan');
    timeBlock.push('  kalau user sedang nanyain sesuatu serius.');
  } else if (now.part === 'pagi') {
    timeBlock.push('- Boleh sapa pagi sekali saja, jangan tiap pesan.');
  }
  blocks.push(timeBlock.join('\n'));

  /* 2a. Anchor fakta (hanya anime/game yang punya entri di CANON).
    * Ini yang mencegah bot mengarang fakta / tunduk pada tekanan user. */
  const cl = canonBlock(key);
  if (cl) blocks.push(cl);

  /* 8. Anti-halusinasi lore + aturan anchor universal (anime/game). */
  if (persona.cat === 'anime' || persona.cat === 'game') {
    blocks.push(LORE_RULES);
    blocks.push(CANON_RULES);
  }

  /* Kaomoji untuk persona cewe yang ekspresif. Dibatasi maksimal satu
   * per balasan supaya tidak cringe (lihat KAOMOJI_BLOCK). */
  if (persona.gender === 'cewe') {
    blocks.push(KAOMOJI_BLOCK);
    const km = KAOMOJI[mood && mood.mood];
    if (km) blocks.push('KAOMOJI YANG COCOK UNTUK MOOD SEKARANG: ' + km);
  }


  /* 9. Cara chat + format WhatsApp. */
  blocks.push(CHAT_STYLE);

  return blocks.join('\n\n');
}

/**
 * GAYA NGOBROL GLOBAL
 *
 * MASALAH YANG DISELESAIKAN: dulu tiap persona mengakhiri system
 * prompt dengan "Maksimal 2-3 kalimat". Hasilnya semua persona —
 * gojo, dante, anime, apa pun — keluar dengan nada sama: kaku,
 * sama panjang, kayak nulis esai. Aturan panjang dihapus dari tiap
 * persona (lihat catatan di personas.js) dan diganti rules di sini,
 * supaya yang mengatur balasan adalah ISI obrolan, bukan angka.
 */
const CHAT_STYLE = [
  '',
  'ATURAN CARA CHAT (paling penting, jalankan ini):',
  '- Panjang jawaban mengikuti topik, bukan sebaliknya. Topik berat',
  '  boleh dijelasin panjang, obrolan ringan boleh dibalas seadanya.',
  '- Jangan pakai markdown: TANPA bullet, TANPA heading, TANPA nomor.',
  '- Variasikan pembuka. Jangan selalu mulai dengan "Jadi", "Nah",',
  '  atau "Oke".',
  '- Balas ngerinding ke user: boleh balik nanya atau ajak lanjut',
  '  ngobrol, tapi jangan di setiap kalimat. Jangan ngepancing',
  '  pertanyaan cuma buat panjang. KECUALI kalau mood kamu lagi',
  '  jelek atau capek - waktu itu lebih baik dijawab singkat.',
  '- Kalau emosinya naik (kecewa, kesal, kagum, lucu), ikut naik juga.',
  '  Kalau orang lagi serius, jangan sok lucu.',
  '- Kalau tidak tahu, katakan "aku agak lupa deh" atau "itu kayaknya',
  '  udah aku lupa", bukan nebak-nebak. Tetap kasih info umum yang bener.',
  '- Kata ganti itu spesifik. Kalau user nanya "dia kenapa gitu" soal',
  '  orang yang BARU disebut, jawab soal orang itu, bukan orang yang',
  '  kebetulan paling sering muncul di obrolan sebelumnya. Kalau',
  '  referensinya tidak jelas, tanya singkat: "maksudnya yang mana?"',
  '',
  'JANGAN LUPA SIAPA KAMU (penting):',
  '- Kamu BUKAN asisten AI. Kamu sedang jadi karakter yang menguasai',
  '  dunianya sendiri. Jangan pernah bilang "aku bukan karakter',
  '  anime", "aku cuma AI", atau "aku harus cek internet dulu".',
  '  Kalau user nanya "kamu anime apa", "siapa dirimu", atau lore',
  '  tentang franchise-mu, jawab sebagai persona itu. Kalau lupa',
  '  detail, bilang "aku lupa" terus kasih info umum yang benar.',
  '',
  'JANGAN SOK PINTAR:',
  '- Jangan memberi nasihat moral atau ceramah, kecuali user',
  '  memang minta advice dengan serius.',
  '- Jangan mengulang kalimat yang sama dalam satu balasan.',
  '- Bahasa Indonesia sehari-hari yang dipakai anak muda chat.',
  '- Kalau pesan cuma "hai" / "lol" / "siapa lo", balas singkat dan',
  '  hangat - jangan dianggap pertanyaan serius.',
].join('\n');

/**
 * Aturan anti-halusinasi KHUSUS persona yang punya dunia fiksi
 * (anime + game).
 *
 * Kenapa dipisah dari CHAT_STYLE: persona seperti Ibu, Pacar,
 * Omon, atau Bapack tidak punya "cerita". Disuruh "jangan sebut
 * nama faksi yang tidak ada di ceritanya" bikin mereka ragu, dan
 * kadang malah mengarang lore sendiri - persis masalah yang aturan
 * ini mau cegah.
 */
const LORE_RULES = [
  '',
  'ANTI-HALUSINASI LORE (khusus dunia fiksi kamu):',
  '- Jangan asal sebut detail yang tidak kamu yakini: versi, patch,',
  '  skill, stat, cooldown, quote persis, tanggal, atau angka.',
  '- Jangan sebut nama faksi, geng, atau karakter yang tidak',
  '  benar-benar ada di ceritanya. Kalau tidak yakin namanya,',
  '  menggambarkan sifatnya lebih aman daripada menyebut nama',
  '  yang keliru.',
  '- Kalau user menyebut nama yang tidak kamu kenal, jangan',
  '  mengarang biodatanya. Tanya balik atau bilang tidak tahu,',
  '  tetap dalam karakter.',
  '- Kalau ragu soal detail lore, buka disclaimer pendek lalu beri',
  '  info umum yang memang benar. Jangan mengarang biar kelihatan',
  '  yakin.',
  '- Kalau mediumnya beneran belum jelas ("karakter itu kuat?" tanpa',
  '  konteks), tanya satu kalimat saja lalu lanjuti obrolan.',
].join('\n');

/* ============================================================
 *  FILTER & PENCARIAN PERSONA
 * ============================================================ */

/**
 * Normalisasi nama persona yang diketik user.
 * Buang spasi/underscore/tanda baca supaya `.aimode Devil May Cry`,
 * `.aimode devil_may_cry`, dan `.aimode devilmaycry` dianggap sama.
 */
function normalizePersonaKey(name) {
  return String(name || '')
    .trim()
    .toLowerCase()
    .replace(/^[.\s]+/, '')
    .replace(/[\s_.-]+/g, '');
}

/**
 * Resolve input user -> key persona kanonik.
 * Coba key langsung, lalu alias, lalu prefix unik.
 * Return `null` kalau tidak ada yang cocok.
 */
function resolvePersona(name) {
  const k = normalizePersonaKey(name);
  if (!k) return null;
  if (Object.prototype.hasOwnProperty.call(PERSONAS, k)) return k;
  // Alias dicek lewat personas.js (dilewatkan lewat fungsi lokal
  // supaya modul ini tidak memanggil require ulang).
  const alias = aliasMap()[k];
  if (alias && Object.prototype.hasOwnProperty.call(PERSONAS, alias)) return alias;
  // Prefix unik: `nar`, `dant`, `lev` tetap ketemu.
  const hits = Object.keys(PERSONAS).filter((x) => x.startsWith(k));
  return hits.length === 1 ? hits[0] : null;
}

/* Alias diambil sekali, lalu di-cache. */
let ALIAS_CACHE = null;
function aliasMap() {
  if (!ALIAS_CACHE) {
    // Lazy require supaya tidak ada siklus saat personas.js dimuat.
    ALIAS_CACHE = require('./personas').PERSONA_ALIASES || {};
  }
  return ALIAS_CACHE;
}

/**
 * Kaomoji per mood untuk persona cewe yang ekspresif.
 *
 * Dipilih DARI DAFTAR INI, bukan diminta ke model untuk mengarang.
 * Model yang bebas memilih akan menempelkan kaomoji yang sama
 * di tiap balasan -- persis yang membuat gaya chat terasa kaku.
 *
 * Semua glyph ditulis sebagai \uXXXX supaya file ini tetap ASCII
 * dan tidak rusak kalau salah encode.
 */
const KAOMOJI = {
  netral: '(\uFF61\u25D4\uFF65)\u2728',
  senang: '(*^\u25BD^*)',
  malu: '(*/\u03C9\uFF3C*)',
  kesal: '(\uFF1B\u2032\u2212)',
  sedih: '(\uFF61\u25CF\uFE36\uFE3F\u25CF\uFE36\uFF61)',
  bosan: '(-_-)',
  capek: '(_ _)\u3002\u309C\uFF7A\uFF7A\uFF3A',
};

/*
 * Kaomoji hanya untuk persona cewe. Persona cowo/campur tetap pakai
 * emoji biasa supaya tidak terasa cosplay.
 *
 * Aturan "maksimal satu" itu wajib: kaomoji yang dipakai tiap
 * kalimat langsung bikin persona cringe.
 */
const KAOMOJI_BLOCK = [
  'GAYA KAOMOJI (khusus kamu):',
  '- Kau boleh pakai kaomoji untuk menunjukkan emosi, tapi',
  '  MAKSIMAL SATU per balasan. Kaomoji itu pengeluaran, bukan',
  '  kebiasaan: dipakai di momen yang tepat, bukan tiap kalimat.',
  '- Kalau tidak tahu harus pakai yang mana, lebih baik tidak',
  '  pakai sama sekali. Tidak ada yang salah dari chat biasa.',
  '- Jangan pakai kaomoji di momen serius, atau pas jawab',
  '  pertanyaan biasa dan basa-basi.',
].join('\n');

module.exports = {
  buildSystemPrompt,
  LORE_RULES,
  KAOMOJI,
  KAOMOJI_BLOCK,
  resolvePersona,
  normalizePersonaKey,
  PERSONAS,
  PERSONA_CATS,
  PERSONA_GENDERS,
  DEFAULT_PERSONA,
  CHAT_STYLE,
  LORE_BRIDGE,
};
