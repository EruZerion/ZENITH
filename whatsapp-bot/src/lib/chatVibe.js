'use strict';

/**
 * ============================================================
 *  CHAT VIBE — mood, typing habit, dan kesadaran waktu
 * ============================================================
 *
 *  Tiga "bumbu" yang bikin karakter terasa hidup, bukan sekadar
 * .bot yang ngetik teks panjang:
 *
 *  1. MOOD STATE      -> `src/lib/mood.js`
 *     Kalau user meledek terus, karakter jadi kesal dan balasannya
 *     memendek. Kalau dipuji, jadi lebih hangat.
 *
 *  2. TYPING HABIT    -> modul ini (`typingStyle`, `applyTyping`)
 *     Tiap persona punya cara ngetik sendiri: ada yang suka kapital
 *     semua, ada yang memecah pesan panjang jadi beberapa bubble.
 *
 *  3. TIME AWARENESS  -> modul ini (`timeContext`)
 *     Karakter tahu sekarang jam berapa. "Jam segini belum tidur?"
 *     keluar otomatis kalau memang jam 2 pagi.
 *
 *  Semua fungsi di sini MURNI (tidak memanggil AI, tidak memanggil
 *  jaringan), jadi aman dipakai di setiap pesan tanpa latency.
 */

/* ============================================================
 *  1. TIME CONTEXT
 * ============================================================ */

/** Zona waktu bot: WIB. Server sering UTC, jadi jangan pakai jam lokal. */
const TZ = 'Asia/Jakarta';

const DAYPARTS = [
  { from: 0, to: 4, key: 'larut', label: 'larut malam', greet: 'Jam segini belum tidur juga ya?' },
  { from: 4, to: 10, key: 'pagi', label: 'pagi', greet: 'Pagi, sg baru bangun?' },
  { from: 10, to: 15, key: 'siang', label: 'siang hari', greet: 'Siang nih, udah makan belum?' },
  { from: 15, to: 18, key: 'sore', label: 'sore', greet: 'Sore, gimana kabarnya?' },
  { from: 18, to: 22, key: 'malam', label: 'malam', greet: 'Malam, aktivitas apa?' },
  { from: 22, to: 24, key: 'malamlarut', label: 'malam', greet: 'Malem, jangan begadang ya.' },
];

/**
 * Konteks waktu sekarang untuk disuntik ke prompt.
 * @returns {{hour:number, part:object, label:string, greet:string}}
 */
function timeContext(now = new Date()) {
  // Pakai formatter timezone supaya benar walau server di UTC.
  let hour = now.getHours();
  try {
    const s = new Intl.DateTimeFormat('en-GB', {
      timeZone: TZ, hour: 'numeric', hour12: false,
    }).format(now);
    const h = parseInt(s, 10);
    if (Number.isFinite(h)) hour = h % 24;
  } catch (_) { /* fallback ke jam lokal */ }

  const part = DAYPARTS.find((d) => hour >= d.from && hour < d.to) || DAYPARTS[0];
  return {
    hour,
    part: part.key,
    label: part.label,
    greet: part.greet,
  };
}

/* ============================================================
 *  2. TYPING HABIT
 * ============================================================ */

/**
 * Kebiasaan ngetik tiap persona.
 *
 * Diturunkan dari `gender` + `cat` supaya tidak perlu menambah
 * field baru ke 122 persona. Override per-persona dipakai untuk
 * karakter yang cirinya benar-benar khas.
 *
 * - caps     :kadang teriak kapital ( Naruto, Vegeta, Rengoku)
 * - split    : memecah jawaban jadi 2-3 bubble
 * - emoji    : sering menutup/ membuka dengan emoji
 * - typo     : sesekali ketik salah (cuma untuk yang cewek/casual)
 */
const TYPING_OVERRIDE = {
  naruto: { caps: 0.3, split: 0.5, emoji: 0.1 },
  vegeta: { caps: 0.4, split: 0.1, emoji: 0 },
  rengoku: { caps: 0.5, split: 0.4, emoji: 0.2 },
  inosuke: { caps: 0.6, split: 0.2, emoji: 0 },
  goku: { caps: 0.2, split: 0.3, emoji: 0.1 },
  sukuna: { caps: 0.2, split: 0, emoji: 0 },
  levi: { caps: 0, split: 0, emoji: 0 },
  gojo: { caps: 0.2, split: 0.3, emoji: 0.1 },
  megumin: { caps: 0.5, split: 0.3, emoji: 0.1 },
  power: { caps: 0.5, split: 0.2, emoji: 0.1 },
  dante: { caps: 0.1, split: 0.4, emoji: 0.1 },
  puppy: { caps: 0.3, split: 0.5, emoji: 0.3, typo: 0.2 },
  bapack: { caps: 0.2, split: 0.4, emoji: 0.1 },
  intel: { caps: 0.3, split: 0.1, emoji: 0 },
  wokeup: { caps: 0.6, split: 0.4, emoji: 0.2 },
  /* --- Persona komunitas (Suki) ---
   * Cirinya: bubble pendek, banyak emoji, sering terputus kalimat.
   * Semua pack pakai pola yang mirip tapi dibedakan biar tidak
   * terasa seragam. */
  suki: { caps: 0, split: 0.85, emoji: 0.75, typo: 0.12, maxBubble: 180 },
  sepuh: { caps: 0.02, split: 0.6, emoji: 0.45, typo: 0.05, maxBubble: 200 },
  ngawi: { caps: 0.05, split: 0.7, emoji: 0.6, typo: 0.08, maxBubble: 190 },
  gorengan: { caps: 0.05, split: 0.8, emoji: 0.7, typo: 0.1, maxBubble: 170 },
  jmk48: { caps: 0.1, split: 0.75, emoji: 0.8, typo: 0.05, maxBubble: 170 },

  /* --- Tokoh standalone Ngawi ---
   * Gaya tiap tokoh sengaja dibedakan, bukan seragam:
   *  - Rusdi  tenang & wibawa   -> jarang pecah, jarang emoji
   *  - Amba   heboh & meluap   -> paling banyak pecah + emoji
   *  - Ironi  dingin & singkat -> nyaris tidak pecah, tanpa emoji
   *  - Imut   ceplas-ceplos    -> pecah + emoji, kayak anak kecil
   *  - Gatot  keras & percaya diri -> sedang-sedang
       *  - Faiz   dagang &promosi -> sedikit emoji, jedanya rapi
   */
  rusdi: { caps: 0, split: 0.3, emoji: 0.2, typo: 0, maxBubble: 260 },
  amba: { caps: 0.25, split: 0.9, emoji: 0.85, typo: 0.15, maxBubble: 150 },
  ironi: { caps: 0, split: 0.05, emoji: 0.12, typo: 0, maxBubble: 320 },
  imut: { caps: 0.15, split: 0.85, emoji: 0.9, typo: 0.2, maxBubble: 150 },
  gatot: { caps: 0.3, split: 0.55, emoji: 0.45, typo: 0.05, maxBubble: 210 },
  faiz: { caps: 0.05, split: 0.6, emoji: 0.5, typo: 0.05, maxBubble: 200 },

  /* --- Arketipe komedi ---
   * Bedanya tipis tapi terasa: Si Sepeda kalimatnya PANJANG dan
   * sedikit pecah (banyak jeda), Joget pendek dan bursty.
   */
  sepeda: { caps: 0.05, split: 0.35, emoji: 0.3, typo: 0.03, maxBubble: 240 },
  joget: { caps: 0.35, split: 0.75, emoji: 0.7, typo: 0.06, maxBubble: 175 },
  omon: { caps: 0.15, split: 0.5, emoji: 0.35, typo: 0.04, maxBubble: 220 },

  /* --- Persona relasi ---
   * Ibu  : gelembung pendek & banyak (chat sambil masak)
   * Pacar: cepat dan bursty, kadang nge-send satu bubble
   * Gebet: agak lambat dan malas ngetik (itu bagian gengsinya)
   */
  ibu: { caps: 0.1, split: 0.9, emoji: 0.45, typo: 0.1, maxBubble: 120 },
  pacar: { caps: 0.15, split: 0.5, emoji: 0.7, typo: 0.05, maxBubble: 150 },
  gebetan: { caps: 0.1, split: 0.7, emoji: 0.6, typo: 0.08, maxBubble: 180 },
};

/**
 * Gaya ngetik default dari gender + kategori.
 * Karakter "dingin/stoik" (biasanya cowo kategori game) tidak
 * memecah pesan; yang cerewet (cewe/ori) lebih sering memecah.
 */
function typingStyle(persona) {
  const key = persona.key || '';
  const base = {
    caps: 0.05,
    split: 0.15,
    emoji: 0.05,
    typo: 0,
    maxBubble: 320,
  };

  if (persona.gender === 'cewe') {
    base.split = 0.35;
    base.emoji = 0.15;
    base.typo = 0.08;
  } else if (persona.gender === 'cowo') {
    base.split = 0.12;
    base.emoji = 0.04;
  }

  if (persona.cat === 'ori') { base.split = 0.4; base.emoji = 0.12; }
  if (persona.cat === 'umum') { base.split = 0.2; base.emoji = 0.08; }

  // Override per-persona.
  const o = TYPING_OVERRIDE[key];
  if (o) Object.assign(base, o);

  return base;
}

/* ---------- Random dengan seed (supaya bisa dites) ---------- */

function makeRng(seed) {
  // LCG sederhana: deterministik kalau seed diberikan.
  let s = seed === undefined ? Math.floor(Math.random() * 2 ** 31) : seed >>> 0;
  return function next() {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 2 ** 32;
  };
}

/* ============================================================
 *  3. SPLIT & POLISH
 * ============================================================ */

/**
 * Pecah satu balasan panjang jadi beberapa bubble pendek,
 * seperti orang yang ngetik pesan di WhatsApp.
 *
 * Memotong di batas kalimat, bukan di tengah kata. Kalau teks
 * masih pendek, dikembalikan utuh (tidak dipecah).
 */
function splitText(text, maxLen = 320, rng = Math.random) {
  const clean = String(text || '').trim();
  if (clean.length <= maxLen) return [clean];

  // Pecah di tanda baca yang kuat dulu.
  const parts = clean
    .split(/(?<=[.!?…])\s+|\n+/)
    .map((s) => s.trim())
    .filter(Boolean);

  const out = [];
  let cur = '';
  for (const p of parts) {
    const candidate = cur ? cur + ' ' + p : p;
    if (candidate.length > maxLen && cur) {
      out.push(cur);
      cur = p;
    } else {
      cur = candidate;
    }
  }
  if (cur) out.push(cur);

  // Kalau satu kalimat pun lebih panjang dari max, potong keras.
  const hard = [];
  for (const chunk of out) {
    while (chunk.length > maxLen) {
      hard.push(chunk.slice(0, maxLen - 1).trim());
      chunk = chunk.slice(maxLen - 1).trim();
    }
    if (chunk) hard.push(chunk);
  }
  return hard.length ? hard : [clean];
}

/**
 * Terapkan kebiasaan ngetik pada satu balasan.
 *
 * @returns {{text:string, bubbles:string[], style:object}}
 */
function applyTyping(text, style, seed) {
  const rng = makeRng(seed);
  const clean = String(text || '').trim();
  const bubbles = [];

  // 1. Pecah jadi bubble kalau gaya persona liking split.
  const wantSplit = rng() < style.split;
  const chunks = wantSplit ? splitText(clean, style.maxBubble, rng) : [clean];

  // 2. Terapkan quirk per-bubble.
  for (const chunk of chunks) {
    let b = chunk;
    // Emoji dibuka/tutup sesekali. Pakai rng yang sama supaya hasilnya
    // deterministik saat diuji (bukan Math.random).
    if (style.emoji > 0 && rng() < style.emoji) {
      b = b + ' ' + pickEmoji(rng);
    }
    bubbles.push(b);
  }

  return { text: bubbles.join('\n\n'), bubbles, style };
}

const EMOJIS = ['😆', '😅', '🔥', '💀', '👀', '✨', '🤔', '😤', '😂'];
function pickEmoji(rng = Math.random) {
  return EMOJIS[Math.floor(rng() * EMOJIS.length)];
}

/**
 * Hitung jeda (ms) sebelum mengirim bubble ke-`i`.
 *
 * Delay-nya proporsional terhadap panjang bubble, supaya
 * karakter yang ngetik panjang terasa memang sedang ngetik.
 * Dibatasi supaya tidak menahan bot terlalu lama.
 */
function typingDelay(bubble, i, rng = Math.random) {
  const len = String(bubble || '').length;
  const base = 400 + len * 18;            // ~18ms per karakter
  const jitter = 250 + rng() * 700;       // sedikit acak
  const cap = Math.min(2600, base + jitter);
  // Bubble pertama datang agak cepat, sisanya ada jeda "kirim".
  return i === 0 ? Math.round(cap * 0.7) : Math.round(cap);
}

module.exports = {
  timeContext,
  typingStyle,
  applyTyping,
  splitText,
  typingDelay,
  makeRng,
  TYPING_OVERRIDE,
  DAYPARTS,
  TZ,
};
