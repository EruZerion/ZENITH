'use strict';

/**
 * ============================================================
 *  MODULE 1 - DATA SCHEMA & USER MANAGEMENT
 * ============================================================
 *  Penyimpanan terpisah dari db.json GMAROKEZ supaya ekonomi
 *  20 minigame tidak terganggu. Format JSON, tulis tertunda
 *  (debounce) supaya hemat I/O & RAM.
 *
 *  Schema:
 *    players        : { <jid> : PlayerProfile }
 *    party_lobbies  : { <groupJid> : Lobby }
 *    meta           : { createdAt }
 *
 *  PlayerProfile:
 *    jid, name, rank (1-7), exp, fc, endurance (max 100),
 *    loadout { blade, gun, shield }, inventory { matId: qty },
 *    npcs [id], stats { hunts, kills, partBreaks }, lastHunt
 * ============================================================
 */

const fs = require('fs');
const path = require('path');

const { RANKS, WEAPONS, STARTER_LOADOUT, NPC_PARTNERS } = require('./data');

const DB_DIR = path.join(__dirname, '..', '..', 'database');
const DB_FILE = path.join(DB_DIR, 'godeater.json');

const ENDURANCE_MAX = 100;
const HUNT_COST = 15;
const LOBBY_TTL = 30 * 60 * 1000; // 30 menit
const MAX_PARTY = 4;

const DEFAULTS = () => ({
  players: {},
  party_lobbies: {},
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
    console.error('[ge-db] gagal dibaca, memakai database baru:', err.message);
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
    console.error('[ge-db] gagal disimpan:', err.message);
  }
}

/* ======================= PLAYER ======================= */

function baseProfile(jid, name) {
  return {
    jid: jid.replace(/@.*$/, ''),
    name: name || 'God Eater',
    rank: 1,
    exp: 0,
    fc: 200,
    endurance: ENDURANCE_MAX,
    loadout: Object.assign({}, STARTER_LOADOUT),
    inventory: {},
    npcs: ['alisa'],
    stats: { hunts: 0, wins: 0, losses: 0, kills: {}, partBreaks: 0 },
    lastHunt: 0,
    lastSupply: 0,
    lastTrain: 0,
    joinedAt: Date.now(),
  };
}

function getPlayer(jid, name = 'God Eater') {
  const key = jid.replace(/@.*$/, '');
  if (!db.players[key]) {
    db.players[key] = baseProfile(key, name);
    save();
  } else {
    const p = db.players[key];
    if (name && p.name !== name) p.name = name;
    // migrasi ringan: pastikan field baru selalu ada
    if (typeof p.lastSupply !== 'number') p.lastSupply = 0;
    if (typeof p.lastTrain !== 'number') p.lastTrain = 0;
    if (!Array.isArray(p.npcs)) p.npcs = ['alisa'];
    if (!p.stats) p.stats = { hunts: 0, wins: 0, losses: 0, kills: {}, partBreaks: 0 };
    if (!p.loadout) p.loadout = Object.assign({}, STARTER_LOADOUT);
  }
  return db.players[key];
}

function allPlayers() {
  return Object.values(db.players);
}

/* Rank + EXP: naik rank saat EXP melewati ambang rank saat ini */
const rankInfo = (rank) => RANKS[Math.max(0, Math.min(RANKS.length - 1, rank - 1))];

function addExp(player, amount) {
  if (amount <= 0) return { levels: 0, exp: player.exp };
  player.exp += amount;
  let levels = 0;
  // bisa naik beberapa rank sekaligus (party co-op kasih bonus besar)
  while (player.rank < RANKS.length) {
    const need = rankInfo(player.rank).exp;
    if (need > 0 && player.exp >= need) {
      player.exp -= need;
      player.rank += 1;
      levels += 1;
    } else {
      break;
    }
  }
  save();
  return { levels, exp: player.exp };
}

function addFc(player, amount) {
  player.fc = Math.max(0, Math.round(player.fc + amount));
  save();
  return player.fc;
}

function addMaterial(player, matId, qty) {
  if (!qty) return;
  player.inventory[matId] = (player.inventory[matId] || 0) + qty;
  save();
}

function spendMaterials(player, cost) {
  for (const [mat, need] of Object.entries(cost)) {
    if ((player.inventory[mat] || 0) < need) return { ok: false, missing: mat, need };
  }
  for (const [mat, need] of Object.entries(cost)) {
    player.inventory[mat] -= need;
    if (player.inventory[mat] <= 0) delete player.inventory[mat];
  }
  save();
  return { ok: true };
}

function hasMaterials(player, cost) {
  return Object.entries(cost).every(([mat, need]) => (player.inventory[mat] || 0) >= need);
}

/* Endurance: -15 per hunt, tidak boleh < 0 */
function useEndurance(player, cost = HUNT_COST) {
  if (player.endurance < cost) return false;
  player.endurance -= cost;
  player.lastHunt = Date.now();
  save();
  return true;
}

function restoreEndurance(player, amount) {
  player.endurance = Math.min(ENDURANCE_MAX, player.endurance + amount);
  save();
  return player.endurance;
}

/* God Arc hanya bisa di-equip kalau sudah dicraft (milik sendiri) */
const isStarterWeapon = (weaponId) => Object.values(STARTER_LOADOUT).includes(weaponId);

function hasWeapon(player, weaponId) {
  if (!WEAPONS[weaponId]) return false;
  return isStarterWeapon(weaponId) || !!player.inventory[`__wpn:${weaponId}`];
}

function markWeaponOwned(player, weaponId) {
  if (!WEAPONS[weaponId] || isStarterWeapon(weaponId)) return false;
  if (player.inventory[`__wpn:${weaponId}`]) return false;
  player.inventory[`__wpn:${weaponId}`] = 1;
  save();
  return true;
}

function equip(player, slot, weaponId) {
  const w = WEAPONS[weaponId];
  if (!w || w.slot !== slot) return { ok: false, reason: 'notfound' };
  if (!hasWeapon(player, weaponId)) return { ok: false, reason: 'unowned' };
  player.loadout[slot] = weaponId;
  save();
  return { ok: true, weapon: w };
}

/* ======================= NPC PARTY ======================= */

function setNpcs(player, npcIds) {
  const clean = (npcIds || []).filter((id) => NPC_PARTNERS[id]).slice(0, MAX_PARTY - 1);
  player.npcs = clean;
  save();
  return player.npcs;
}

function toggleNpc(player, npcId) {
  if (!NPC_PARTNERS[npcId]) return { ok: false, reason: 'notfound' };
  const list = player.npcs.slice();
  const i = list.indexOf(npcId);
  if (i >= 0) {
    list.splice(i, 1);
    setNpcs(player, list);
    return { ok: true, added: false, npcs: list };
  }
  if (list.length >= MAX_PARTY - 1) return { ok: false, reason: 'full' };
  list.push(npcId);
  setNpcs(player, list);
  return { ok: true, added: true, npcs: list };
}

/* ======================= PARTY LOBBY (CO-OP) ======================= */

function getLobby(groupJid) {
  const l = db.party_lobbies[groupJid];
  if (!l) return null;
  if (l.expiresAt && l.expiresAt < Date.now()) {
    delete db.party_lobbies[groupJid];
    save();
    return null;
  }
  return l;
}

function createLobby(groupJid, hostJid, hostName) {
  if (getLobby(groupJid)) return { ok: false, reason: 'exists' };
  db.party_lobbies[groupJid] = {
    groupJid,
    host: hostJid.replace(/@.*$/, ''),
    members: [{ jid: hostJid.replace(/@.*$/, ''), name: hostName || 'God Eater' }],
    createdAt: Date.now(),
    expiresAt: Date.now() + LOBBY_TTL,
  };
  save();
  return { ok: true, lobby: db.party_lobbies[groupJid] };
}

function joinLobby(groupJid, jid, name) {
  const l = getLobby(groupJid);
  if (!l) return { ok: false, reason: 'nolobby' };
  const key = jid.replace(/@.*$/, '');
  if (l.members.some((m) => m.jid === key)) return { ok: false, reason: 'already' };
  if (l.members.length >= MAX_PARTY) return { ok: false, reason: 'full' };
  l.members.push({ jid: key, name: name || 'God Eater' });
  save();
  return { ok: true, lobby: l };
}

function leaveLobby(groupJid, jid) {
  const l = getLobby(groupJid);
  if (!l) return { ok: false, reason: 'nolobby' };
  const key = jid.replace(/@.*$/, '');
  const i = l.members.findIndex((m) => m.jid === key);
  if (i < 0) return { ok: false, reason: 'notmember' };
  l.members.splice(i, 1);
  if (l.members.length === 0 || l.host === key) {
    delete db.party_lobbies[groupJid];
    save();
    return { ok: true, closed: true };
  }
  if (l.host === key) l.host = l.members[0].jid;
  save();
  return { ok: true, closed: false, lobby: l };
}

function closeLobby(groupJid) {
  if (!getLobby(groupJid)) return false;
  delete db.party_lobbies[groupJid];
  save();
  return true;
}

function leaderboard(key = 'rank', limit = 10) {
  return allPlayers()
    .sort((a, b) => (b[key] || 0) - (a[key] || 0) || (b.exp || 0) - (a.exp || 0))
    .slice(0, limit);
}

process.on('exit', flush);

module.exports = {
  ENDURANCE_MAX,
  HUNT_COST,
  MAX_PARTY,
  LOBBY_TTL,
  getPlayer,
  allPlayers,
  rankInfo,
  addExp,
  addFc,
  addMaterial,
  spendMaterials,
  hasMaterials,
  useEndurance,
  restoreEndurance,
  hasWeapon,
  markWeaponOwned,
  equip,
  setNpcs,
  toggleNpc,
  getLobby,
  createLobby,
  joinLobby,
  leaveLobby,
  closeLobby,
  leaderboard,
  save,
  flush,
  db,
};
