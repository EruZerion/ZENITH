'use strict';

/**
 * ============================================================
 *  RATE LIMITER / ANTI-SPAM  —  GMAROKEZ Anti-Spam
 * ============================================================
 *  In-memory Map. Tidak ada database, tidak ada file.
 *  Entry expired otomatis dibersihkan agar RAM tidak menumpuk.
 *
 *  Saturan:
 *   - Jeda normal antar command : COOLDOWN_MS (default 3.5 detik)
 *   - Pelanggaran berulang      : auto-mute bertahap
 *   - Peringatan dikirim max 1x per jendela agar tidak spam balik
 * ============================================================
 */

const COOLDOWN_MS = Number(process.env.RATELIMIT_COOLDOWN || 3500);
const MUTE_STEPS = [15000, 30000, 60000, 300000]; // 15s -> 30s -> 1m -> 5m
const STRIKES_BEFORE_MUTE = 3;
const PURGE_AFTER_MS = 15 * 60 * 1000; // buang entry yang tidak aktif 15 menit
const CLEANUP_EVERY_MS = 60 * 1000;
const MAX_ENTRIES = 5000; // batas keras biar RAM aman

/** jid (tanpa suffix) -> { last, muteUntil, strikes, warnedAt } */
const buckets = new Map();

/* Owner dibebaskan dari rate limit */
const OWNERS = (process.env.OWNER_NUMBER || '')
  .split(',')
  .map((s) => s.trim())
  .filter(Boolean);

const normalize = (jid) => String(jid || '').replace(/@.*$/, '');

function purge(now = Date.now()) {
  for (const [k, v] of buckets) {
    if (now - v.last > PURGE_AFTER_MS && now >= v.muteUntil) buckets.delete(k);
  }
  // batas keras
  if (buckets.size > MAX_ENTRIES) {
    const excess = buckets.size - MAX_ENTRIES;
    let i = 0;
    for (const k of buckets.keys()) {
      buckets.delete(k);
      if (++i >= excess) break;
    }
  }
}

/* Interval internal, unref supaya tidak menahan process exit */
const ticker = setInterval(purge, CLEANUP_EVERY_MS);
if (ticker.unref) ticker.unref();

/**
 * Cek apakah user boleh menjalankan command.
 * @param {string} jid
 * @returns {{allowed: boolean, waitMs?: number, muted?: boolean, strikes?: number}}
 */
function check(jid) {
  const key = normalize(jid);
  if (OWNERS.includes(key)) return { allowed: true };

  const now = Date.now();
  purge(now);

  let b = buckets.get(key);
  if (!b) {
    b = { last: 0, muteUntil: 0, strikes: 0, warnedAt: 0 };
    buckets.set(key, b);
  }

  /* Sedang di-mute */
  if (now < b.muteUntil) {
    const waitMs = b.muteUntil - now;
    // saat mute, hanya boleh diperingatkan 1x per cooldown juga
    const shouldWarn = now - b.warnedAt >= COOLDOWN_MS;
    if (shouldWarn) b.warnedAt = now;
    return { allowed: false, muted: true, waitMs, strikes: b.strikes, shouldWarn };
  }

  /* Mute sudah habis -> mulai hitung strike dari 0 lagi */
  if (b.muteUntil > 0 && now >= b.muteUntil) {
    b.muteUntil = 0;
    b.strikes = 0;
  }

  const diff = now - b.last;

  /* Command pertama / jeda sudah cukup */
  if (diff >= COOLDOWN_MS) {
    b.last = now;
    b.strikes = 0;
    return { allowed: true };
  }

  /* Terlalu cepat */
  b.last = now;
  b.strikes += 1;

  let muted = false;
  let waitMs = 0;
  if (b.strikes >= STRIKES_BEFORE_MUTE) {
    const level = Math.min(b.strikes - STRIKES_BEFORE_MUTE, MUTE_STEPS.length - 1);
    b.muteUntil = now + MUTE_STEPS[level];
    muted = true;
    waitMs = b.muteUntil - now;
  } else {
    waitMs = Math.max(0, COOLDOWN_MS - diff);
  }

  /* Kirim peringatan maksimal sekali per cooldown */
  const shouldWarn = now - b.warnedAt >= COOLDOWN_MS;
  if (shouldWarn) b.warnedAt = now;

  return { allowed: false, muted, waitMs, strikes: b.strikes, shouldWarn };
}

/** Bersihkan record user (dipanggil setelah command sukses) */
function reset(jid) {
  const key = normalize(jid);
  const b = buckets.get(key);
  if (b) b.strikes = 0;
}

function stats() {
  return {
    tracked: buckets.size,
    cooldownMs: COOLDOWN_MS,
    muted: [...buckets.values()].filter((v) => Date.now() < v.muteUntil).length,
  };
}

function clear() {
  buckets.clear();
}

module.exports = { check, reset, stats, clear, COOLDOWN_MS, purge };
