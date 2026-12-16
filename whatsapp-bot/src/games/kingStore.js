'use strict';

/**
 * ============================================================
 *  KING STORE - penyimpanan "Raja Grup"
 * ============================================================
 *
 *  Sengaja dipisah dari db.json GMAROKEZ supaya fitur ini tidak
 *  mengunci file database utama (game ini cukup sering nulis).
 *  Tulis tertunda (debounce 600ms) seperti store godeater.
 *
 *  Schema per grup:
 *    king     : { jid, name, since, points }  -> raja yang berkuasa
 *    throne   : [ { jid, name, since, until } ] -> riwayat raja
 *    members  : { <jid>: Member }
 *    log      : [ { jid, name, type, delta, at } ]
 *    meta     : { createdAt, lastDecay }
 *
 *  Member:
 *    jid, name, points, joinedAt, messages, streak,
 *    lastActive, lastPointsAt, lastClaimDay,
 *    _chatDay, _chatPoints   (pelacak cap harian chat)
 *
 *  DESAIN ANTI-CHEAT
 *  Poin = "koin pretase". Bisa naik DAN turun. Raja hanya Orang
 *  dengan poin TERTINGGI yang memenuhi syarat. Orang AFK otomatis
 *  terkikis (decay) sehingga tidak bisa menduduki singgasana
 *  selamanya - inilah alasan angka decay di BALANCE penting.
 */

const fs = require('fs');
const path = require('path');

const DB_DIR = path.join(__dirname, '..', '..', 'database');
const DB_FILE = path.join(DB_DIR, 'king.json');

/* ============================================================
 *  BALANCE - semua angka tunable di satu tempat
 * ============================================================ */

const BALANCE = {
  /* --- Poin masuk --- */

  // Poin per pesan. Dibatasi per hari (DAILY_CHAT_CAP) supaya
  // tidak bisa di-farm dengan spam.
  POINTS_PER_MESSAGE: 2,
  DAILY_CHAT_CAP: 60,

  // Check-in harian: sekali per hari kalender, streak naik.
  DAILY_CLAIM_BASE: 15,
  DAILY_STREAK_BONUS: 5,     // +5 per hari streak
  STREAK_CAP: 10,            // maksimal bonus streak
  DAILY_STREAK_RESET_MS: 36 * 60 * 60 * 1000, // putus setelah 36 jam

  // Poin pas join kerajaan (bienvenue).
  JOIN_BONUS: 20,

  /* --- Sistem kerajaan --- */

  // Minimal pesan sebelum boleh jadi raja (anti "raja instan"
  // dari orang yang baru join).
  MIN_MESSAGES_FOR_KING: 10,

  /* --- Decay: kunci agar raja berganti --- */

  // Tiap DECAY_INTERVAL_MS, poin semua member dipotong DECAY_PERCENT.
  DECAY_PERCENT: 10,                     // 10% per interval
  DECAY_INTERVAL_MS: 7 * 24 * 60 * 60 * 1000, // tiap 7 hari

  // Member yang tidak aktif > INACTIVE_DECAY_MS ikut terkikis
  // tiap hari, supaya tidak membekukan singgasana.
  INACTIVE_DECAY_MS: 3 * 24 * 60 * 60 * 1000,

  /* --- Riwayat --- */
  MAX_LOG: 50,
  MAX_THRONE_HISTORY: 20,
};

const DEFAULTS = () => ({
  groups: {},
  meta: { createdAt: Date.now() },
});

let db = load();
let flushTimer = null;

function load() {
  try {
    fs.mkdirSync(DB_DIR, { recursive: true });
    if (fs.existsSync(DB_FILE)) {
      return Object.assign(DEFAULTS(), JSON.parse(fs.readFileSync(DB_FILE, 'utf8')));
    }
  } catch (err) {
    console.error('[king-db] gagal dibaca, memakai database baru:', err.message);
    try {
      fs.renameSync(DB_FILE, `${DB_FILE}.corrupt-${Date.now()}`);
    } catch (_) {}
  }
  return DEFAULTS();
}

function save() {
  clearTimeout(flushTimer);
  flushTimer = setTimeout(flush, 600);
}

function flush() {
  clearTimeout(flushTimer);
  try {
    fs.mkdirSync(DB_DIR, { recursive: true });
    fs.writeFileSync(DB_FILE, JSON.stringify(db, null, 2));
  } catch (err) {
    console.error('[king-db] gagal disimpan:', err.message);
  }
}

process.on('exit', flush);

/* ============================================================
 *  HELPER
 * ============================================================ */

const key = (jid) => String(jid || '').replace(/@.*$/, '');

function isSameDay(ts) {
  if (!ts) return false;
  const d = new Date(ts);
  const now = new Date();
  return d.getFullYear() === now.getFullYear()
    && d.getMonth() === now.getMonth()
    && d.getDate() === now.getDate();
}

function blankGroup() {
  return {
    king: null,
    throne: [],
    members: {},
    log: [],
    meta: { createdAt: Date.now(), lastDecay: Date.now() },
  };
}

/** Ambil group, buat kalau belum ada, lalu jalankan decay otomatis. */
function group(gid) {
  if (!db.groups[gid]) db.groups[gid] = blankGroup();
  const g = db.groups[gid];
  if (!g.members) g.members = {};
  if (!g.throne) g.throne = [];
  if (!g.log) g.log = [];
  if (!g.meta) g.meta = { createdAt: Date.now(), lastDecay: Date.now() };
  runDecay(g);
  return g;
}

/** Berapa poin chat yang sudah terpakai hari ini. */
function chatPointsToday(m) {
  if (!isSameDay(m._chatDay)) {
    m._chatDay = Date.now();
    m._chatPoints = 0;
  }
  return m._chatPoints || 0;
}
/* ============================================================
 *  MEMBER
 * ============================================================ */

/**
 * Ambil / buat member. Nama hanya di-upgrade kalau sebelumnya
 * masih placeholder 'Warga' - supaya nama tetap sinkron dengan
 * pushName terbaru tanpa menimpa nama yang sudah benar.
 */
function member(gid, jid, name) {
  const g = group(gid);
  const k = key(jid);
  if (!g.members[k]) {
    g.members[k] = {
      jid: k,
      name: name || 'Warga',
      points: 0,
      joinedAt: Date.now(),
      messages: 0,
      streak: 0,
      lastActive: Date.now(),
      lastPointsAt: 0,
      lastClaimDay: 0,
      _chatDay: 0,
      _chatPoints: 0,
    };
    save();
  } else if (name && g.members[k].name !== name && g.members[k].name === 'Warga') {
    g.members[k].name = name;
  }
  return g.members[k];
}

function getMember(gid, jid) {
  return group(gid).members[key(jid)] || null;
}

/* ============================================================
 *  JOIN
 * ============================================================ */

/**
 * Gabung kerajaan. Idempoten: join dua kali tidak dapat bonus lagi.
 * @returns {{member:object, joined:boolean, bonus:number}}
 */
function join(gid, jid, name) {
  const existed = !!getMember(gid, jid);
  const m = member(gid, jid, name);
  if (existed) return { member: m, joined: false, bonus: 0 };

  m.points += BALANCE.JOIN_BONUS;
  m.lastPointsAt = Date.now();
  addLog(gid, { jid: m.jid, name: m.name, type: 'join', delta: BALANCE.JOIN_BONUS });
  evaluateKing(gid);
  return { member: m, joined: true, bonus: BALANCE.JOIN_BONUS };
}

/* ============================================================
 *  AKTIVITAS (dipanggil tiap pesan grup)
 * ============================================================ */

/**
 * Catat satu pesan.
 *
 * Poin chat DIBATASI per hari (DAILY_CHAT_CAP): kalau cap sudah
 * habis, pesan tetap dihitung (messages, streak) tapi tidak
 * menambah poin. Ini yang mencegah spam buat naikin poin.
 *
 * @returns {{member:object, gained:number, capped:boolean}}
 */
function onMessage(gid, jid, name) {
  const m = member(gid, jid, name);
  m.messages += 1;
  m.lastActive = Date.now();
  m.lastPointsAt = Date.now();

  let gained = 0;
  const used = chatPointsToday(m);
  if (used < BALANCE.DAILY_CHAT_CAP) {
    gained = BALANCE.POINTS_PER_MESSAGE;
    m.points += gained;
    m._chatPoints = used + gained;
  }
  save();
  evaluateKing(gid);
  return { member: m, gained, capped: gained === 0 };
}

/* ============================================================
 *  DAILY CLAIM
 * ============================================================ */

/**
 * Klaim hadiah harian. Sekali per hari kalender.
 * Streak naik tiap hari berurutan, putus kalau telat > 36 jam.
 *
 * @returns {{member, claimed:boolean, gained?:number, bonus?:number,
 *            streak?:number, reason?:string}}
 */
function claim(gid, jid, name) {
  const m = member(gid, jid, name);
  const now = Date.now();

  if (isSameDay(m.lastClaimDay)) {
    return { member: m, claimed: false, reason: 'already' };
  }

  if (m.lastClaimDay && now - m.lastClaimDay > BALANCE.DAILY_STREAK_RESET_MS) {
    m.streak = 0; // putus streak karena telat
  }

  m.streak += 1;
  const bonus = Math.min(m.streak - 1, BALANCE.STREAK_CAP) * BALANCE.DAILY_STREAK_BONUS;
  const total = BALANCE.DAILY_CLAIM_BASE + bonus;
  m.points += total;
  m.lastClaimDay = now;
  m.lastPointsAt = now;
  m.lastActive = now;

  addLog(gid, { jid: m.jid, name: m.name, type: 'daily', delta: total });
  save();
  evaluateKing(gid);
  return { member: m, claimed: true, gained: total, bonus, streak: m.streak };
}
/* ============================================================
 *  DECAY - kunci agar raja berganti
 * ============================================================ */

/**
 * Dua lapis decay:
 *
 *  1) Tick GLOBAL: setiap DECAY_INTERVAL_MS (7 hari), SEMUA poin
 *     dipotong DECAY_PERCENT. Ini "inflasi" yang membuat alfabet
 *     lama tidak relevan.
 *
 *  2) Tick INACTIVE: member yang lastActive-nya lewat
 *     INACTIVE_DECAY_MS (3 hari) dipotong 5% per hari. Lapisan
 *     ini yang mencegah satu orang terkunci jadi raja selamanya
 *     lalu menghilang dari grup.
 */
function runDecay(g) {
  const now = Date.now();
  let last = g.meta.lastDecay || now;
  let changed = false;

  // (1) global weekly decay
  let ticks = 0;
  while (now - last >= BALANCE.DECAY_INTERVAL_MS && ticks < 20) {
    last += BALANCE.DECAY_INTERVAL_MS;
    ticks += 1;
    for (const m of Object.values(g.members)) {
      m.points = Math.max(0, Math.floor(m.points * (1 - BALANCE.DECAY_PERCENT / 100)));
    }
  }
  if (ticks) {
    addLog(g, { jid: null, type: 'decay', delta: -BALANCE.DECAY_PERCENT });
    changed = true;
  }

  // (2) inactive decay - proporsional ke berapa lama AFK
  const HARI = 24 * 60 * 60 * 1000;
  for (const m of Object.values(g.members)) {
    const idle = now - (m.lastActive || m.joinedAt || now);
    if (idle > BALANCE.INACTIVE_DECAY_MS) {
      const hariAFK = Math.floor(idle / HARI);
      // 5% dari poin sekarang, dikali jumlah hari AFK (cap 30).
      const potong = Math.max(1, Math.floor(m.points * 0.05)) * Math.min(hariAFK, 30);
      if (potong > 0 && m.points > 0) {
        m.points = Math.max(0, m.points - potong);
        changed = true;
      }
    }
  }

  g.meta.lastDecay = last;
  if (changed) save();
}

/* ============================================================
 *  EVALUASI RAJA - ATURAN DETEKSI
 * ============================================================ */

/**
 * Siapa yang berhak jadi raja?
 *
 * SYARAT (SEMUA harus lolos):
 *  1) Sudah join kerajaan.
 *  2) Poin-nya paling tinggi.
 *  3) Sudah kirim minimal MIN_MESSAGES_FOR_KING pesan
 *     (anti "raja instan" bagi pendatang baru).
 *  4. Tie-break: poin sama -> yang join lebih dulu.
 */
function eligible(g) {
  const list = Object.values(g.members).filter(
    (m) => m.messages >= BALANCE.MIN_MESSAGES_FOR_KING
  );
  list.sort((a, b) => {
    if (b.points !== a.points) return b.points - a.points;
    return (a.joinedAt || 0) - (b.joinedAt || 0); // lebih lama = lebih tinggi
  });
  return list;
}

/**
 * Hitung siapa raja sekarang, dan dudukkan kalau berubah.
 * Dijalankan setiap kali ada perubahan poin.
 *
 * @returns {{changed:boolean, king:?object, prev:?object, reason:string}}
 */
function evaluateKing(gid) {
  const g = group(gid);
  const top = eligible(g)[0] || null;

  const cur = g.king ? g.members[g.king.jid] : null;
  const curIsTop = !!(cur && top && cur.jid === top.jid);

  if (curIsTop) {
    // Raja yang sama -> cuma segarkan poin di mahkotanya.
    g.king.points = top.points;
    return { changed: false, king: g.king, prev: g.king, reason: 'stable' };
  }

  const prev = g.king || null;

  if (top) {
    g.king = { jid: top.jid, name: top.name, since: Date.now(), points: top.points };
    if (prev && prev.jid !== top.jid) {
      pushThrone(g, prev);
      addLog(g, { jid: top.jid, name: top.name, type: 'crown', delta: 0, prev: prev.name });
    } else if (!prev) {
      addLog(g, { jid: top.jid, name: top.name, type: 'first-crown', delta: 0 });
    }
    save();
    return { changed: true, king: g.king, prev, reason: prev ? 'dethroned' : 'first' };
  }

  // Tidak ada yang memenuhi syarat -> singgasana kosong.
  if (g.king) {
    const old = g.king;
    pushThrone(g, old);
    g.king = null;
    save();
    return { changed: true, king: null, prev: old, reason: 'vacant' };
  }
  return { changed: false, king: null, prev: null, reason: 'vacant' };
}

function pushThrone(g, old) {
  g.throne.unshift({ jid: old.jid, name: old.name, since: old.since, until: Date.now() });
  g.throne = g.throne.slice(0, BALANCE.MAX_THRONE_HISTORY);
}
/* ============================================================
 *  LEADERBOARD / RANK / LOG / STATS
 * ============================================================ */

/**
 * Papan peringkat.
 * @param {boolean} [eligibleOnly] hanya yang boleh jadi raja
 */
function leaderboard(gid, limit = 10, eligibleOnly = false) {
  const g = group(gid);
  let list = Object.values(g.members);
  if (eligibleOnly) {
    list = list.filter((m) => m.messages >= BALANCE.MIN_MESSAGES_FOR_KING);
  }
  list.sort((a, b) => {
    if (b.points !== a.points) return b.points - a.points;
    return (a.joinedAt || 0) - (b.joinedAt || 0);
  });
  return list.slice(0, limit);
}

/** Posisi user di papan raja (1-based), null kalau belum eligible. */
function rank(gid, jid) {
  const list = leaderboard(gid, 9999, true);
  const idx = list.findIndex((m) => m.jid === key(jid));
  return idx === -1 ? null : idx + 1;
}

/** Berapa member lagi yang dibutuhkan user supaya eligible. */
function eligibilityGap(gid, jid) {
  const m = getMember(gid, jid);
  if (!m) return { joined: false, needMessages: BALANCE.MIN_MESSAGES_FOR_KING, haveMessages: 0, ready: false };
  const haveMessages = m.messages;
  const needMessages = Math.max(0, BALANCE.MIN_MESSAGES_FOR_KING - haveMessages);
  return {
    joined: true,
    haveMessages,
    needMessages,
    ready: needMessages === 0,
    streak: m.streak,
    points: m.points,
  };
}

/**
 * Tambah entri riwayat. Terima JID grup ATAU objek group, supaya
 * bisa dipanggil dari mana saja tanpa harus tahu bentuknya.
 */
function addLog(gidOrGroup, entry) {
  const g = (typeof gidOrGroup === 'string') ? group(gidOrGroup) : gidOrGroup;
  if (!g.log) g.log = [];
  g.log.unshift(Object.assign({ at: Date.now() }, entry));
  g.log = g.log.slice(0, BALANCE.MAX_LOG);
}

function log(gid, limit = 10) {
  return group(gid).log.slice(0, limit);
}

function throneHistory(gid, limit = 10) {
  return group(gid).throne.slice(0, limit);
}

/** Ringkasan kerajaan untuk command `.king`. */
function stats(gid) {
  const g = group(gid);
  const members = Object.values(g.members);
  const now = Date.now();
  return {
    members: members.length,
    king: g.king,
    eligible: members.filter((m) => m.messages >= BALANCE.MIN_MESSAGES_FOR_KING).length,
    activeRecently: members.filter((m) => now - m.lastActive < BALANCE.INACTIVE_DECAY_MS).length,
    totalPoints: members.reduce((s, m) => s + m.points, 0),
    nextDecayIn: Math.max(0, g.meta.lastDecay + BALANCE.DECAY_INTERVAL_MS - now),
  };
}

/** Reset total satu grup (dipakai command admin `.king reset`). */
function reset(gid) {
  db.groups[gid] = blankGroup();
  save();
  return db.groups[gid];
}

module.exports = {
  BALANCE,
  join,
  onMessage,
  claim,
  evaluateKing,
  eligible,
  leaderboard,
  rank,
  eligibilityGap,
  member,
  getMember,
  log,
  throneHistory,
  stats,
  reset,
  group,
  _db: () => db,
  _flush: flush,
};
