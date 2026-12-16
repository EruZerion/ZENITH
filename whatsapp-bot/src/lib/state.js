'use strict';

const fs = require('fs');
const path = require('path');

// userProfile butuh state, state butuh userProfile. solved dengan
// import di dalam fungsi (setUserName), bukan di atas.
const { looksLikeJid } = require('./userProfile');

const DB_DIR = path.join(__dirname, '..', '..', 'database');
const DB_FILE = path.join(DB_DIR, 'db.json');

const DEFAULTS = () => ({
  users: {},
  sessions: {},
  groups: {},
  meta: { createdAt: Date.now(), botStartedAt: Date.now() },
});

let db = load();
let flushTimer = null;
const timers = new Map(); // sessionKey -> { timeout, onExpire }

function load() {
  try {
    fs.mkdirSync(DB_DIR, { recursive: true });
    if (fs.existsSync(DB_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(DB_FILE, 'utf8'));
      return Object.assign(DEFAULTS(), parsed);
    }
  } catch (err) {
    console.error('[db] gagal dibaca, memakai database baru:', err.message);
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
    console.error('[db] gagal disimpan:', err.message);
  }
}

/* ======================= USER & KOIN ======================= */

const START_COINS = 500;

function getUser(jid, name = 'Pemain') {
  const key = jid.replace(/@.*$/, '');
  // Nama berbentuk JID (@lid, @s.whatsapp.net, atau nomor panjang)
  // BUKAN nama orang - jangan sampai masuk ke database. Ini yang
  // bikin bot menyapa "Halo, 58734130778358@lid!".
  const nama = looksLikeJid(name) ? null : name;
  if (!db.users[key]) {
    db.users[key] = {
      jid: key,
      name: nama || 'Pemain',
      coins: START_COINS,
      wins: 0,
      losses: 0,
      draws: 0,
      games: 0,
      points: 0,
      badges: [],
      lastDaily: 0,
      joinedAt: Date.now(),
    };
    save();
  } else if (nama && db.users[key].name !== nama) {
    db.users[key].name = nama;
  }
  return db.users[key];
}

/**
 * Ambil entri user TANPA membuat baru dan tanpa menimpa nama.
 * Dipakai userProfile agar bisa melihat nama tersimpan tanpa efek samping.
 */
function peekUser(jid) {
  return db.users[String(jid || '').replace(/@.*$/, '')] || null;
}

/**
 * Simpan nama tampilan user, dengan proteksi tambahan.
 *
 * Second guard: module ini butuh userProfile, sementara userProfile
 * butuh state. Import di sini (bukan di atas) supaya tidak ada siklus.
 */
function setUserName(jid, name) {
  const key = String(jid || '').replace(/@.*$/, '');
  const bersih = String(name || '').trim();

  if (!bersih || looksLikeJid(bersih)) return null;

  if (!db.users[key]) {
    db.users[key] = {
      jid: key, name: bersih, coins: START_COINS,
      wins: 0, losses: 0, draws: 0, games: 0, points: 0,
      badges: [], lastDaily: 0, joinedAt: Date.now(),
    };
    save();
  } else if (db.users[key].name !== bersih) {
    db.users[key].name = bersih;
    save();
  }
  return db.users[key].name;
}

function allUsers() {
  return Object.values(db.users);
}

function addCoins(jid, amount, reason = '') {
  const u = getUser(jid);
  u.coins = Math.max(0, Math.round(u.coins + amount));
  if (reason) u.lastTransaction = { amount: Math.round(amount), reason, at: Date.now() };
  save();
  return u.coins;
}

function addStat(jid, key, delta = 1) {
  const u = getUser(jid);
  u[key] = (u[key] || 0) + delta;
  save();
}

function addBadge(jid, badge) {
  const u = getUser(jid);
  if (!u.badges.includes(badge)) {
    u.badges.push(badge);
    save();
    return true;
  }
  return false;
}

/* ======================= SESI GAME ======================= */

/**
 * Sesi disimpan di database agar bot tetap bisa melanjutkan game
 * walaupun direstart. Setiap sesi punya masa berlaku (expire).
 */
function setSession(key, data, ttlMs = 5 * 60 * 1000, onExpire = null) {
  db.sessions[key] = { data, exp: Date.now() + ttlMs };
  save();
  scheduleExpire(key, ttlMs, onExpire);
  return db.sessions[key];
}

function getSession(key) {
  const s = db.sessions[key];
  if (!s) return null;
  if (s.exp && s.exp < Date.now()) {
    clearSession(key);
    return null;
  }
  return s.data;
}

function patchSession(key, partial) {
  const current = getSession(key);
  if (!current) return null;
  Object.assign(current, partial);
  save();
  return current;
}

function clearSession(key) {
  const t = timers.get(key);
  if (t) {
    clearTimeout(t.timeout);
    timers.delete(key);
  }
  delete db.sessions[key];
  save();
}

function sessionKeys(prefix) {
  return Object.keys(db.sessions).filter((k) => k.startsWith(prefix));
}

function scheduleExpire(key, ttlMs, onExpire) {
  const prev = timers.get(key);
  if (prev) clearTimeout(prev.timeout);
  const timeout = setTimeout(() => {
    const s = db.sessions[key];
    delete db.sessions[key];
    timers.delete(key);
    save();
    if (s && typeof onExpire === 'function') {
      try {
        onExpire(s.data);
      } catch (err) {
        console.error('[session] onExpire error:', err.message);
      }
    }
  }, Math.max(1000, ttlMs));
  if (timeout.unref) timeout.unref();
  timers.set(key, { timeout, onExpire });
}

/* Timer milik game (dipakai untuk animasi / balapan) */
const gameTimers = new Map();

function setGameTimer(key, fn, ms) {
  clearGameTimer(key);
  const t = setTimeout(() => {
    gameTimers.delete(key);
    try {
      fn();
    } catch (err) {
      console.error('[timer] error:', err.message);
    }
  }, ms);
  if (t.unref) t.unref();
  gameTimers.set(key, t);
}

function clearGameTimer(key) {
  const t = gameTimers.get(key);
  if (t) {
    clearTimeout(t);
    gameTimers.delete(key);
  }
}

function clearAllGameTimers() {
  for (const t of gameTimers.values()) clearTimeout(t);
  gameTimers.clear();
}

/* ======================= GRUP ======================= */

function getGroup(jid) {
  if (!db.groups[jid]) {
    db.groups[jid] = { jid, prefix: '.', lang: 'id', muted: false, createdAt: Date.now() };
    save();
  }
  return db.groups[jid];
}

/* ======================= UTIL ======================= */

function leaderboard(key = 'coins', limit = 10) {
  return allUsers()
    .sort((a, b) => (b[key] || 0) - (a[key] || 0))
    .slice(0, limit);
}

function stats() {
  return {
    users: Object.keys(db.users).length,
    sessions: Object.keys(db.sessions).length,
    groups: Object.keys(db.groups).length,
    banned: (db.banned || []).length,
  };
}

process.on('exit', flush);
process.on('SIGINT', () => {
  flush();
  process.exit(0);
});

module.exports = {
  peekUser,
  setUserName,
  getUser,
  allUsers,
  addCoins,
  addStat,
  addBadge,
  setSession,
  getSession,
  patchSession,
  clearSession,
  sessionKeys,
  setGameTimer,
  clearGameTimer,
  clearAllGameTimers,
  getGroup,
  leaderboard,
  stats,
  save,
  flush,
  db,
  START_COINS,
};
