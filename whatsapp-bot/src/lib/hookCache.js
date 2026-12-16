'use strict';

/**
 * ============================================================
 *  HOOK CACHE  —  LRU + TTL in-memory, TANPA dependency
 * ============================================================
 *
 *  Dipakai bersama oleh: anti-delete, owner-mention tracker,
 *  view-once buffer, dan ringkasan chat.
 *
 *  Kenapa tidak @cacheable?
 *  - Itu menambah dependency + koneksi Redis kalau dikonfigurasi,
 *    padahal semua data di sini SEMENTARA (cukup 1-2 jam).
 *  - Kalau proses bot restart, isinya hilang — dan itu memang
 *    yang diinginkan: data chat tidak perlu bertahan selamanya.
 *  - Implementasi sendiri = ~100 baris, RAM bisa dibatasi eksplisit.
 *
 *  Batas keras (penting untuk Railway/Discloud free tier):
 *    - jumlah entri per bucket dibatasi
 *    - TTL supaya entri basi dibersihkan otomatis
 *    - total bucket dibatasi supaya tidak meledak kalau banyak grup
 */

/** Batas default. */
const DEFAULTS = {
  max: 80,              // entri per bucket
  ttlMs: 2 * 60 * 60 * 1000, // 2 jam
  maxBuckets: 200,      // total bucket yang disimpan
  sweepMs: 5 * 60 * 1000,  // interval pembersihan
};

/** Bucket key -> Map(entriKey -> { value, at }) */
const buckets = new Map();
/** bucketKey -> waktu akses terakhir (untuk LRU global) */
const touched = new Map();

let sweepTimer = null;

/* ---------- Sweeper ---------- */

/** Buang entri yang sudah lewat TTL dan bucket yang terlalu lama tak dipakai. */
function sweep(now = Date.now()) {
  for (const [bkey, map] of buckets) {
    for (const [ekey, entry] of map) {
      if (now - entry.at > DEFAULTS.ttlMs) map.delete(ekey);
    }
    if (map.size === 0) {
      buckets.delete(bkey);
      touched.delete(bkey);
    }
  }

  // LRU global: buang bucket yang paling lama tidak disentuh.
  if (buckets.size > DEFAULTS.maxBuckets) {
    const sorted = [...touched.entries()].sort((a, b) => a[1] - b[1]);
    const excess = buckets.size - DEFAULTS.maxBuckets;
    for (let i = 0; i < excess; i += 1) {
      const victim = sorted[i];
      if (!victim) break;
      buckets.delete(victim[0]);
      touched.delete(victim[0]);
    }
  }
}

function ensureSweeper() {
  if (sweepTimer) return;
  sweepTimer = setInterval(() => sweep(), DEFAULTS.sweepMs);
  // Jangan tahan proses tetap hidup hanya karena timer ini.
  if (sweepTimer.unref) sweepTimer.unref();
}

/* ---------- API ---------- */

/**
 * Simpan satu entri.
 * @param {string} bucket  nama bucket (mis. 'msgs:<jid>')
 * @param {string} key     kunci unik di dalam bucket
 * @param {*} value        nilai yang disimpan
 * @param {number} [ttlMs] TTL khusus entri ini
 */
function put(bucket, key, value, ttlMs) {
  ensureSweeper();
  let map = buckets.get(bucket);
  if (!map) {
    map = new Map();
    buckets.set(bucket, map);
  }
  map.set(key, { value, at: Date.now(), ttl: ttlMs || DEFAULTS.ttlMs });

  // LRU per bucket: hapus yang paling lama kalau lewat batas.
  while (map.size > DEFAULTS.max) {
    const oldest = map.keys().next().value;
    map.delete(oldest);
  }

  touched.set(bucket, Date.now());
  sweep();
}

/**
 * Ambil satu entri (dan segarkan waktu aksesnya).
 * @returns {*|undefined}
 */
function get(bucket, key) {
  const map = buckets.get(bucket);
  if (!map) return undefined;
  const entry = map.get(key);
  if (!entry) return undefined;
  if (Date.now() - entry.at > entry.ttl) {
    map.delete(key);
    return undefined;
  }
  touched.set(bucket, Date.now());
  return entry.value;
}

/**
 * Ambil N entri TERAKHIR dari sebuah bucket.
 * @returns {Array<{key:string, value:*, at:number}>}
 */
function recent(bucket, limit) {
  const map = buckets.get(bucket);
  if (!map) return [];
  const now = Date.now();
  const out = [];
  // Map sudah urut berdasarkan urutan sisip -> iterasi dari belakang.
  const entries = [...map.entries()];
  for (let i = entries.length - 1; i >= 0; i -= 1) {
    const [k, entry] = entries[i];
    if (now - entry.at > entry.ttl) {
      map.delete(k);
      continue;
    }
    out.push({ key: k, value: entry.value, at: entry.at });
    if (limit && out.length >= limit) break;
  }
  return out;
}

/** Hapus satu entri. */
function del(bucket, key) {
  const map = buckets.get(bucket);
  if (!map) return false;
  const okd = map.delete(key);
  if (map.size === 0) {
    buckets.delete(bucket);
    touched.delete(bucket);
  }
  return okd;
}

/** Kosongkan satu bucket (atau semua kalau bucket tidak diisi). */
function clear(bucket) {
  if (bucket === undefined) {
    buckets.clear();
    touched.clear();
    return true;
  }
  touched.delete(bucket);
  return buckets.delete(bucket);
}

/** Statistik — untuk test dan `.info`. */
function stats() {
  let entri = 0;
  for (const map of buckets.values()) entri += map.size;
  return {
    buckets: buckets.size,
    entries: entri,
    maxBuckets: DEFAULTS.maxBuckets,
    maxPerBucket: DEFAULTS.max,
    ttlMs: DEFAULTS.ttlMs,
  };
}

/** Ubah batas global (dipakai test). */
function configure(opts) {
  Object.assign(DEFAULTS, opts || {});
  sweep();
}

/** Hentikan sweeper (dipakai test & shutdown). */
function stopSweeper() {
  if (sweepTimer) {
    clearInterval(sweepTimer);
    sweepTimer = null;
  }
}

module.exports = {
  put,
  get,
  recent,
  del,
  clear,
  stats,
  configure,
  sweep,
  stopSweeper,
  DEFAULTS,
};
