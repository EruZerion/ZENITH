'use strict';

/**
 * ============================================================
 *  MOOD STATE — kondisi hati karakter, per user
 * ============================================================
 *
 *  Konsep: karakter yang dipuji terus jadi lebih hangat; yang
 *  diledek terus jadi kesal dan balasannya memendek. Kalau tidak
 *  ada interaksi, mood pelan-pelan kembali ke netral.
 *
 *  Kenapa harus ada?
 *  ---------------------
 *  Tanpa mood, persona tetap terasa "datar": sama hangatnya saat
 *  dikasih pujian dan saat dihina. Orang yang ngobrol lama bareng
 *  bot lama bareng bot akan cepat merasa itu cuma bot.
 *
 *  Kenapa TIDAK pakai AI untuk menentukan mood?
 *  -----------------------------------------
 *  Karena itu butuh satu request tambahan untuk sesuatu yang bisa
 *  ditentukan dari regex. Latency + kuota untuk info yang murahan
 *  sekali ini tidak sepadan. Semua di sini murni dan lokal.
 *
 *  Mood disimpan per user di `state.db.ai[uid].mood`, jadi:
 *  - reset otomatis kalau ganti persona (mood per paslon),
 *  - tidak leak antar user.
 *
 *  States: neutral, senang, excited, kesal, bosan, sedih, capek.
 */

/* ---------- Daftar mood ---------- */

const MOODS = {
  neutral: { label: 'netral', valence: 0, energy: 0.5, emoji: '🙂' },
  senang: { label: 'senang', valence: 0.7, energy: 0.7, emoji: '😊' },
  excited: { label: 'semangat', valence: 0.9, energy: 0.95, emoji: '🤩' },
  kesal: { label: 'kesal', valence: -0.6, energy: 0.6, emoji: '😤' },
  bosan: { label: 'bosan', valence: -0.2, energy: 0.25, emoji: '🥱' },
  sedih: { label: 'sedih', valence: -0.7, energy: 0.3, emoji: '😔' },
  capek: { label: 'capek', valence: -0.2, energy: 0.15, emoji: '😪' },
};

const DEFAULT_MOOD = 'neutral';

/* ---------- Deteksi sentiment dari pesan user ---------- */

/**
 * Kata kunci per mood. Sengaja singkat dan jelas — bukan NLP,
 * hanya tangkapan yang paling sering muncul di chat.
 *
 * PENTING: satu kata tidak boleh muncul di dua mood. Kalau "parah"
 * ada di `senang` dan `excited`, pesan "mantap parah" jadi seri
 * dan mood-nya bergantung urutan object — hasil yang tidak stabil.
 */
const SIGNALS = {
  // Kata ringan: satu saja sudah cukup membuat mood naik.
  senang: [
    'makasih', 'terima kasih', 'thanks', 'thank you', 'mantap', 'keren',
    'asik', 'asyik', 'nice', 'cool', 'bagus', 'hebat', 'cantik', 'senang',
    'sweet', 'ganteng', 'suka',
  ],
  // Kata kuat, dipakai kalau memang sedang bersemangat.
  // Catatan: "parah" SENGAJA tidak ada di sini. Dia terlalu ambigu
  // ("gabut parah" = bosan, "mantap parah" = semangat), jadi hanya
  // dipakai dalam frasa lengkap yang tidak ambigu.
  excited: [
    'wih', 'gokil', 'anjir', 'astaga', 'menakjubkan', 'no way',
    'ampun', 'spektakuler', 'mantap parah', 'asik parah', 'anjir parah',
    'keren bgt', 'gokil sih', 'gila',
  ],
  kesal: [
    'goblok', 'tolol', 'bego', 'marah', 'kesal', 'sebel', 'jijik',
    'menyebalkan', 'nyeblak', 'brengsek', 'salah banget', 'nggak becus',
    'gak becus', 'malesin',
  ],
  sedih: [
    'sedih', 'kecewa', 'menyesal', 'galau', 'susah', 'hopeless',
    'bingung hidup', 'capek hati', 'nangis', 'mewek', 'kesepi',
  ],
  bosan: [
    'bosen', 'bosan', 'gabut', 'males', 'skip', 'nanti aja', 'meh',
  ],
  capek: [
    'capek', 'lelah', 'tirin', 'tidur', 'ngantuk', 'burnout', 'sakit',
    'sakit kepala', 'demam', 'flu',
  ],
};

/**
 * Deteksi mood dari satu pesan user.
 *
 * @param {string} text pesan user
 * @returns {{mood:string, weight:number}|null}
 *          null kalau tidak ada sinyal cukup kuat.
 */
function detectMood(text) {
  const t = String(text || '').toLowerCase();
  if (!t || t.length < 2) return null;

  // Hitung skor per mood.
  //
  // PENTING: kata pendek ("ah", "hm") harus dicocokkan dengan batas
  // kata, bukan substring. Tanpa itu, "ah" di dalam "parah" membuat
  // pesan "lo goblok parah" salah dibaca jadi `bosan` dan mengalahkan
  // sinyal negatif yang sebenarnya lebih penting.
  const scores = {};
  for (const [mood, words] of Object.entries(SIGNALS)) {
    let n = 0;
    for (const w of words) {
      const escaped = w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      // Kata pendek perlu batas kata; kata panjang aman pakai includes.
      const hit = w.length <= 4
        ? new RegExp('(?<![a-z0-9])' + escaped + '(?![a-z0-9])', 'i').test(t)
        : t.includes(w);
      if (hit) {
        // Frasa panjang ("mantap parah") lebih spesifik daripada kata
        // tunggal ("mantap"), jadi diberi bobot lebih tinggi. Tanpa
        // ini, "mantap parah" kalah oleh "mantap" dan mood-nya jadi
        // `senang` padahal maksudnya `excited`.
        n += w.includes(' ') ? 2 : 1;
      }
    }
    if (n > 0) scores[mood] = n;
  }

  const entries = Object.entries(scores);
  if (!entries.length) return null;

  // Kata netral yang muncul di beberapa mood ("parah", "gila") hanya
  // boleh dipakai kalau TIDAK ada kata negatif kuat di pesan yang sama.
  // Tanpa aturan ini, "lo goblok parah" salah dibaca jadi `excited`
  // karena "parah" masuk daftar semangat.
  const hasStrongNegative = /\b(goblok|tolol|bego|jijik|marah|kesal|sebel|najda|cekses|brengsek|nyseng|hina)\b/.test(t);
  if (hasStrongNegative) {
    delete scores.excited;
    delete scores.senang;
  }

  const left = Object.entries(scores);
  if (!left.length) return null;

  // Mood paling kuat menang; butuh minimal 1 sinyal.
  left.sort((a, b) => b[1] - a[1]);
  const [mood, count] = left[0];

  // Kalimat pendek dan negatif sering menggurau. Redam kalau
  // pesannya cuma satu kata tanpa konteks (misal "ah").
  if (t.length < 4 && count === 1) return null;

  return { mood, weight: Math.min(1, count / 2) };
}

/* ---------- Transisi mood ---------- */

/**
 * Mood tidak langsung ganti. Setiap turn, mood lama meredup
 * ke arah mood baru supaya tidak "lompat-lompat".
 *
 * @param {string} current  mood sekarang
 * @param {string} incoming mood dari pesan user
 * @param {number} weight   0..1 kekuatan sinyal
 * @returns {string} mood baru
 */
function nextMood(current, incoming, weight = 0.5) {
  if (!incoming || !MOODS[incoming]) return current || DEFAULT_MOOD;

  // Mood netral itu "netral": darinpm patientlymolor ke arah mana pun.
  if (current === DEFAULT_MOOD || !MOODS[current]) {
    // Sinyal lemah tetap harus terasa sedikit.
    return weight >= 0.34 ? incoming : current;
  }

  // Stuck: mood sudah sama dan sinyal kuat -> tetap sama (sticky).
  if (current === incoming) return current;

  // Mood yang terlalu "berat" tidak langsung hilang; butuh 2 turn.
  const curValence = MOODS[current].valence;
  const incValence = MOODS[incoming].valence;

  // Kalau mood lama negatif dan mood baru negatif tapi lebih ringan,
  // pindah lebih lambat.
  if (curValence < 0 && incValence < 0 && incValence > curValence) {
    return weight >= 0.66 ? incoming : current;
  }

  return weight >= 0.34 ? incoming : current;
}

/**
 * Mood melandai ke netral kalau sudah lama tidak ada interaksi.
 *
 * @param {string} current
 * @param {number} sinceMs  kapan mood terakhir berubah
 * @param {number} nowMs
 */
function decay(current, sinceMs, nowMs = Date.now()) {
  if (!current || current === DEFAULT_MOOD) return DEFAULT_MOOD;
  // Kalau >30 menit tanpa pesan, mood sudah SHOULD sudah netral lagi.
  const idle = nowMs - (sinceMs || nowMs);
  if (idle > 30 * 60 * 1000) return DEFAULT_MOOD;
  return current;
}

/**
 * Petakan mood ke arahan singkat untuk prompt.
 *
 * @returns {{line:string, tone:string, length:string}}
 *   tone  :ARAan nada yang diminta ke model
 *   length: petunjuk panjang jawaban
 */
function moodPrompt(current, personaCat = 'anime') {
  const mood = MOODS[current] ? current : DEFAULT_MOOD;

  // Efek mood = nada + panjang + (kalau kesal, sedikit durasi).
  let tone = 'netral dan hangat';
  let length = 'Panjang menyesuaikan obrolan.';

  if (mood === 'senang') {
    tone = 'sedikit lebih hangat dan senang dari biasanya';
  } else if (mood === 'excited') {
    tone = 'semangat dan bersemangat, boleh agak heboh';
  } else if (mood === 'kesal') {
    tone = 'sedikit kesal dan jutek, tapi TIDAK galak dan jangan balas dendam';
    // "Jangan panjang-panjang", bukan "maksimal N kalimat":
    // yang kedua bertabrakan dengan gaya persona yang cerewet.
    length = 'Lebih singkat dari biasanya. Jangan dipanjang-panjang.';
  } else if (mood === 'bosan') {
    tone = 'lelah dan sedikit bosan';
    length = 'Lebih singkat dan santai, jangan dipaksakan panjang.';
  } else if (mood === 'sedih') {
    tone = 'lebih lembut dan empatik';
  } else if (mood === 'capek') {
    tone = 'lelah, boleh ngomong pelan dan singkat';
    length = 'Lebih singkat dari biasanya, tapi tetap hangat.';
  }

  return { mood, label: MOODS[mood].label, emoji: MOODS[mood].emoji, tone, length };
}

/* ---------- Penyimpanan ---------- */

/**
 * Baca mood user + decay.
 * @returns {{mood:string, since:number}}
 */
function read(state, jid, nowMs = Date.now()) {
  const db = state.db;
  if (!db.ai) db.ai = {};
  const key = String(jid || '').split('@')[0];
  const b = db.ai[key];
  if (!b || !b.mood) return { mood: DEFAULT_MOOD, since: 0 };
  const mood = decay(b.mood, b.moodSince, nowMs);
  return { mood, since: b.moodSince || 0 };
}

/**
 * Simpan mood baru.
 */
function write(state, jid, mood, nowMs = Date.now()) {
  if (!MOODS[mood]) return false;
  const db = state.db;
  if (!db.ai) db.ai = {};
  const key = String(jid || '').split('@')[0];
  if (!db.ai[key]) db.ai[key] = { name: '', facts: [], chats: [], persona: '', updated: 0 };
  const b = db.ai[key];
  if (b.mood === mood && b.moodSince) return false;
  b.mood = mood;
  b.moodSince = nowMs;
  b.updated = nowMs;
  state.save();
  return true;
}

/**
 * Ringkasan satu putaran: baca mood lama, deteksi dari pesan baru,
 * tulis mood baru, kembalikan arahan prompt.
 */
function react(state, jid, userText, personaCat = 'anime', nowMs = Date.now()) {
  const prev = read(state, jid, nowMs);
  const det = detectMood(userText);
  const mood = det ? nextMood(prev.mood, det.mood, det.weight) : prev.mood;
  write(state, jid, mood, nowMs);
  return moodPrompt(mood, personaCat);
}

function forget(state, jid) {
  const key = String(jid || '').split('@')[0];
  if (state.db.ai && state.db.ai[key]) {
    delete state.db.ai[key].mood;
    delete state.db.ai[key].moodSince;
    state.save();
    return true;
  }
  return false;
}

module.exports = {
  MOODS,
  DEFAULT_MOOD,
  SIGNALS,
  detectMood,
  nextMood,
  decay,
  moodPrompt,
  read,
  write,
  react,
  forget,
};
