'use strict';

/**
 * ============================================================
 *  USER MEMORY — profil & fakta jangka panjang per user
 * ============================================================
 *
 *  Kenapa modul ini ada?
 *  -----------------------
 *  Dulu tiap balasan `.ai` berdiri sendiri: persona + satu pesan.
 *  Efeknya bot lupa siapa yang ngobrol dengannya di pesan ketiga.
 *  Bot jadi terasa generik, kayak kiss pertama setiap obrolan.
 *
 *  Solusinya: simpan sedikit konteks per user, lalu suntikkan ke
 *  system prompt setiap request (lihat `buildSystemPrompt`).
 *
 *  Yang disimpan HANYA:
 *   - nama tampilan (sudah ada di state.users, tinggal dibaca)
 *   - fakta-fakta ringan yang disebut user sendiri, misal
 *     "aku suka genshin", "namaku Raka", "aku anak SMA"
 *
 *  Yang TIDAK disimpan: isi chat mentah. Fakta diringkas jadi
 *  satu kalimat pendek, jadi tidak ada data pribadi yang menumpuk
 *  tanpa batas di database.
 *
 *  Penyimpanan: `state.db.ai` di database/db.json, sama seperti
 *  data user lainnya. Ada batas supaya tidak membengkak.
 */

const MAX_FACTS = 12;
const MAX_FACT_LEN = 90;
const MAX_CHATS = 8;
/* Batas untuk bindungan persona relasi (lihat setBond). */
const MAX_BOND_NOTES = 6;
const MAX_BOND_NOTE_LEN = 90;
const MAX_CALL_LEN = 24;

/* ---------- Normalisasi ---------- */

/** Buang numbering/bullet di depan fakta ("- aku suka kopi" -> "aku suka kopi"). */
function cleanFact(raw) {
  return String(raw || '')
    .trim()
    .replace(/^[-*\u2022\d.)\s]+/, '')
    .replace(/\s+/g, ' ')
    .slice(0, MAX_FACT_LEN);
}

/**
 * Ambil fakta-fakta ringan dari satu pesan user.
 *
 * Sengaja pakai pola sederhana (bukan AI) supaya:
 *   - tidak menambah request ke provider,
 *   - tidak menambah latency,
 *   - tidak bisa gagal dan merusak alur chat.
 *
 * @param {string} text pesan user
 * @returns {string[]} fakta siap disimpan
 */
function extractFacts(text) {
  const t = String(text || '').trim();
  if (!t || t.length > 400) return [];

  const facts = [];
  const add = (s) => {
    const f = cleanFact(s);
    if (f.length >= 4) facts.push(f);
  };

  // Nama: "nama saya Raka", "panggil aku Raka", "namaku Budi"
  let m = t.match(/\b(?:nama|panggil)\s*(?:saya|aku|gue|gwa|gue)?\s*(?:adalah|is|namaku|aku)?\s*[:\-]?\s*([A-Za-z][A-Za-z0-9'.\- ]{1,24})/i);
  if (m) add('nama: ' + m[1].trim());

  // Umur: "umur 17", "17 tahun", "aku 17"
  m = t.match(/\b(?:umur\s*(\d{1,2})|(\d{1,2})\s*tahun|aku\s+(\d{1,2})\s*(?:yo|thn|tahun))/i);
  if (m) add('umur: ' + (m[1] || m[2] || m[3]) + ' tahun');

  // Domisili: "tinggal di Bandung", "dari Jakarta"
  m = t.match(/\b(?:tinggal|domisili|live)\s+(?:di|dari|in)\s+([A-Za-z][A-Za-z\s]{1,28})/i)
    || t.match(/\baku\s+(?:tinggal|dari|berasal)\s+(?:di|dari|in)\s+([A-Za-z][A-Za-z\s]{1,28})/i);
  if (m) add('tinggal di: ' + m[1].trim());

  // Profesi / sekolah: "kuli cybersecurity", "saya kerja sebagai guru"
  m = t.match(/\b(?:saya|aku)\s+(?:kerja|kuliah|sekolah|study)\s+(?:sebagai|di|di\s+)?([A-Za-z][A-Za-z\s]{2,30})/i);
  if (m) add('aktifitas: ' + m[1].trim());

  // Preferensi: "aku suka <x>", "aku cinta <x>", "favoritku <x>"
  m = t.match(/\b(?:aku\s+(?:suka|cinta|senang|biasa)|favorit(?:ku|saya)\s+adalah)\s+([^.!?,]{2,40})/i);
  if (m) add('suka: ' + m[1].trim());

  // Maksimal 3 fakta per pesan supaya RAM/db tidak meledak.
  return facts.slice(0, 3);
}

/* ---------- Penyimpanan ---------- */

function bucket(state, jid) {
  const db = state.db;
  if (!db.ai) db.ai = {};
  const key = String(jid || '').split('@')[0];
  if (!db.ai[key]) {
    db.ai[key] = { name: '', facts: [], chats: [], persona: '', updated: 0 };
  }
  const b = db.ai[key];
  if (!Array.isArray(b.facts)) b.facts = [];
  if (!b.bonds || typeof b.bonds !== 'object') b.bonds = {};
  if (!Array.isArray(b.chats)) b.chats = [];
  return b;
}

/**
 * Baca konteks user untuk disuntik ke system prompt.
 * @returns {{name:string, facts:string[], persona:string}}
 */
function read(state, jid) {
  const b = bucket(state, jid);
  const user = state.peekUser ? state.peekUser(jid) : null;
  const name = (b.name || (user && user.name) || '').trim();
  return {
    name,
    facts: b.facts.slice(-MAX_FACTS),
    persona: b.persona || '',
  };
}

/** Simpan nama tampilan yang sudah rapi (bukan JID). */
function setName(state, jid, name) {
  const b = bucket(state, jid);
  const v = String(name || '').trim();
  if (!v || v.includes('@')) return false;
  if (b.name === v) return false;
  b.name = v;
  b.updated = Date.now();
  return true;
}

/**
 * Tambahkan fakta baru. Duplikat (case-insensitive) diabaikan.
 * @returns {number} jumlah fakta yang benar-benar tersimpan
 */
function addFacts(state, jid, facts) {
  if (!Array.isArray(facts) || !facts.length) return 0;
  const b = bucket(state, jid);
  const seen = new Set(b.facts.map((f) => String(f).toLowerCase()));
  let added = 0;
  for (const raw of facts) {
    const f = cleanFact(raw);
    const k = f.toLowerCase();
    if (!f || seen.has(k)) continue;
    seen.add(k);
    b.facts.push(f);
    added += 1;
  }
  if (b.facts.length > MAX_FACTS) {
    b.facts.splice(0, b.facts.length - MAX_FACTS);
  }
  if (added) {
    b.updated = Date.now();
    state.save();
  }
  return added;
}

/**
 * Simpan satu putaran pesan (user + bot) untuk konteks obrolan.
 * Dipakai sebagai sliding window supaya persona ingatapa yang
 * baru saja dibahas.
 */
function pushTurn(state, jid, userText, botText, personaKey) {
  const b = bucket(state, jid);
  b.chats.push({
    u: String(userText || '').slice(0, 300),
    a: String(botText || '').slice(0, 300),
    t: Date.now(),
    /* Persona yang dipakai saat giliran ini. Dipakai recentTurns()
     * untuk TIDAK menyodorkan riwayat persona lain — tanpa ini,
     * Emilia ikut ngomong "rek/koboi/Amba" karena riwayat Kang
     * Goreng masih nempel di prompt-nya. */
    p: String(personaKey || ''),
  });
  if (b.chats.length > MAX_CHATS) {
    b.chats.splice(0, b.chats.length - MAX_CHATS);
  }
  b.updated = Date.now();
  state.save();
}

/**
 * N terakhir (default semua).
 *
 * Kalau `personaKey` diisi, giliran yang tercatat untuk persona LAIN
 * dibuang. Ini yang mencegah kebocoran gaya bicara: riwayat "Waduh
 * rek! koboi fesnuk..." dari Kang Goreng tidak boleh ikut masuk
 * prompt Emilia, karena model meniru gaya dari riwayat, bukan dari
 * system prompt.
 *
 * Turn lama (sebelum kolom `p` ada) tetap ikut dipakai supaya
 * riwayat user tidak hilang total.
 *
 * PENTING: kalau hasilnya kosong, itu dikembalikan apa adanya.
 * Jangan fallback ke `all` -- justru itu yang membocorkan riwayat
 * persona lain ke persona yang baru dipakai.
 */
function recentTurns(state, jid, n = MAX_CHATS, personaKey) {
  const all = bucket(state, jid).chats.slice(-Math.max(0, n));
  if (!personaKey) return all;

  return all.filter((c) => !c.p || c.p === personaKey);
}

/** Ingat persona terakhir yang dipakai user ini (untuk sapaan). */
function setPersona(state, jid, personaKey) {
  const b = bucket(state, jid);
  if (b.persona === personaKey) return false;
  b.persona = String(personaKey || '');
  b.updated = Date.now();
  return true;
}

/* ---------- Rotasi lore (untuk persona komunitas) ---------- */

/**
 * Lore persona Suki punya banyak elemen (Mas Rusdi, King Amba,
 * Si Imut, barbershop, ...). Kalau semuanya boleh dipakai setiap
 * balasan, yang paling sering keluar hanya dua — bot jadi-tagline
 * berjalan, dan user cepat hafal.
 *
 * Solusinya: simpan elemen yang TERAKHIR dipakai, lalu gilir ke
 * elemen berikutnya yang berbeda. Ini rotasi stateful, bukan
 * sekadar aturan di prompt, jadi hasilnya benar-benar bervariasi
 * walau model ACKAL mengulang.
 *
 * @param {string[]} rotation daftar elemen yang boleh dipakai
 * @returns {string} elemen yang boleh dipakai untuk balasan ini
 */
function nextLore(state, jid, rotation) {
  const list = Array.isArray(rotation) && rotation.length ? rotation : [];
  if (!list.length) return '';

  const b = bucket(state, jid);
  const last = typeof b.loreLast === 'string' ? b.loreLast : '';

  // Cari yang berbeda dari yang terakhir. Kalau semua dipakai,
  // baru kembali ke yang terakhir.
  const next = last && list.includes(last)
    ? list[(list.indexOf(last) + 1) % list.length]
    : list[0];

  b.loreLast = next;
  b.updated = Date.now();
  state.save();
  return next;
}

/** Elemen lore yang baru dipakai (untuk tes). */
function lastLore(state, jid) {
  return bucket(state, jid).loreLast || '';
}

/** Hapus semua konteks satu user (dipakai `.aimode reset`). */
function forget(state, jid) {
  const key = String(jid || '').split('@')[0];
  if (state.db.ai && state.db.ai[key]) {
    delete state.db.ai[key];
    state.save();
    return true;
  }
  return false;
}

/* ---------- Bond per persona (untuk persona relasi) ---------- */

/**
 * Baca bindungan user untuk satu persona.
 *
 * B dépenser Contains dipanggil user sendiri lewat `.panggil` dan
 * `.ingat` — bot TIDAK pernah mengarang kenangan sendiri. Kalau
 * kosong, persona tetap jalan dengan panggilan default.
 *
 * @returns {{panggil:string, catatan:string[], status:string}}
 */
function readBond(state, jid, personaKey) {
  const b = bucket(state, jid);
  const entry = b.bonds[personaKey] || {};
  return {
    panggil: String(entry.panggil || ""),
    catatan: Array.isArray(entry.catatan) ? entry.catatan.slice(-MAX_BOND_NOTES) : [],
    status: String(entry.status || ''),
  };
}

/**
 * Isi bindungan. Field kosong berarti tidak diubah.
 * @returns {{panggil:string, catatan:string[], status:string}} bindungan terbaru
 */
function setBond(state, jid, personaKey, patch = {}) {
  const b = bucket(state, jid);
  const cur = b.bonds[personaKey] || {};

  const call = String(patch.panggil || '').trim();
  if (call) cur.panggil = call.slice(0, MAX_CALL_LEN);

  const status = String(patch.status || '').trim();
  if (status) cur.status = status.slice(0, MAX_BOND_NOTE_LEN);

  if (typeof patch.catatan === "string" && patch.catatan.trim()) {
    const note = cleanFact(patch.catatan);
    if (note) {
      if (!Array.isArray(cur.catatan)) cur.catatan = [];
      const dup = cur.catatan.some((x) =>
        String(x).toLowerCase() === note.toLowerCase());
      if (!dup) cur.catatan.push(note);
      if (cur.catatan.length > MAX_BOND_NOTES) {
        cur.catatan.splice(0, cur.catatan.length - MAX_BOND_NOTES);
      }
    }
  }

  b.bonds[personaKey] = cur;
  b.updated = Date.now();
  state.save();
  return readBond(state, jid, personaKey);
}

/** Hapus bindungan satu persona (dipakai `.lupa`). */
function clearBond(state, jid, personaKey) {
  const b = bucket(state, jid);
  if (b.bonds[personaKey]) {
    delete b.bonds[personaKey];
    b.updated = Date.now();
    state.save();
    return true;
  }
  return false;
}
module.exports = {
  read,
  setName,
  setPersona,
  nextLore,
  lastLore,
  readBond,
  setBond,
  clearBond,
  MAX_BOND_NOTES,
  MAX_CALL_LEN,
  addFacts,
  pushTurn,
  recentTurns,
  forget,
  extractFacts,
  MAX_FACTS,
  MAX_CHATS,
  MAX_FACT_LEN,
};
