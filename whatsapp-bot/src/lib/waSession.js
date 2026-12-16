'use strict';

/**
 * ============================================================
 *  SESSION REPAIR & DECRYPT SELF-HEAL  (God Eater / GMAROKEZ)
 * ============================================================
 *  Menangani error dekripsi libsignal secara otomatis:
 *    - "Over 2000 messages into the future!"  (session desync)
 *    - "Bad MAC" / "Key used already or never filled"
 *    - "Missing pre-key ..." / session file corrupt
 *
 *  ANALISIS AKAR MASALAH (dibaca dari source libsignal 6.0.0):
 *    src/session_cipher.js:256 fillMessageKeys(chain, counter)
 *      if (counter - chain.chainKey.counter > 2000) throw SessionError
 *    Artinya ratchet counter pesan yang MASUK jauh lebih besar
 *    daripada counter chain yang tersimpan di auth/session-*.json.
 *    Penyebab nyata: session file terlalu lama (bot offline lama /
 *    device lain aktif), bukan file pre-key yang korup.
 *
 *  CATATAN PENTING (kenapa plan "listener messages.upsert" tidak
 *  akan pernah bekerja untuk kasus ini):
 *    src/Utils/decode-wa-message.js:184-188
 *      catch (err) { logger.error(...); fullMessage.messageStubType =
 *                     CIPHERTEXT }
 *    Jadi pesan yang GAGAL dekripsi TIDAK pernah sampai ke event
 *    'messages.upsert'. Baileys menelan error-nya di dalam
 *    decryptMessageNode. Yang bisa kita dengar hanya logger.
 *    => Interceptor kita dipasang di LAPIS LOGGER, bukan di upsert.
 *
 *  Yang kita lakukan:
 *    1. msgRetryCounterCache (retry request Baileys)
 *    2. getMessage callback (untuk retry-receipt)
 *    3. Auto-repair: deteksi pola error desync dari log, lalu
 *       hapus session file yang relevan (TANPA menghapus
 *       creds.json) sehingga Baileys membangun session baru.
 *    4. Semuabackground, tidak pernah melempar ke caller.
 * ============================================================
 */

const fs = require('fs');
const path = require('path');

/* ---------- 1. RETRY CACHE (pengganti node-cache, tanpa dependency baru) ----
 * msgRetryCounterCache butuh interface CacheStore:
 *   { get, mget, set, del, reset }
 * Baileys memanggilnya untuk retry request saat pesan gagal parse.
 * Dipakai TTL 5 menit supaya counter tidak tumbuh tanpa batas.
 */
const RETRY_TTL_MS = 5 * 60 * 1000;

class TtlMapCache {
  constructor(ttl = RETRY_TTL_MS, max = 5000) {
    this.ttl = ttl;
    this.max = max;
    this.m = new Map();
  }

  get(key) {
    const hit = this.m.get(key);
    if (hit === undefined) return undefined;
    if (Date.now() > hit.exp) {
      this.m.delete(key);
      return undefined;
    }
    return hit.val;
  }

  mget(keys) {
    const out = {};
    for (const k of keys) {
      const v = this.get(k);
      if (v !== undefined) out[k] = v;
    }
    return out;
  }

  set(key, val, ttl) {
    if (this.m.size >= this.max) this._evictOldest();
    this.m.set(key, { val, exp: Date.now() + (ttl || this.ttl) });
    return true;
  }

  del(key) {
    return this.m.delete(key);
  }

  reset() {
    this.m.clear();
  }

  _evictOldest() {
    const oldest = this.m.keys().next().value;
    if (oldest !== undefined) this.m.delete(oldest);
  }
}

/* ---------- 2. MESSAGE STORE untuk getMessage ---------- */
/**
 * Baileys memanggil getMessage(key) saat ingin meminta server
 * mengirim ulang ciphertext (retry-receipt). Kita simpan pesan
 * yang sudah kita terima supaya bisa dikirim ulang bila perlu.
 * Batas: hanya 300 pesan terakhir, TTL 10 menit.
 */
class MessageStore {
  constructor(max = 300, ttl = 10 * 60 * 1000) {
    this.max = max;
    this.ttl = ttl;
    this.m = new Map();
  }

  keyOf(key) {
    if (!key || !key.id) return null;
    return `${key.remoteJid || ''}|${key.id}`;
  }

  save(key, message) {
    if (!key || !key.id || !message) return;
    const k = this.keyOf(key);
    if (!k) return;
    if (this.m.has(k)) this.m.delete(k);
    this.m.set(k, { message, at: Date.now() });
    while (this.m.size > this.max) {
      const first = this.m.keys().next().value;
      if (first === undefined) break;
      this.m.delete(first);
    }
  }

  get(key) {
    const k = this.keyOf(key);
    if (!k) return undefined;
    const hit = this.m.get(k);
    if (!hit) return undefined;
    if (Date.now() - hit.at > this.ttl) {
      this.m.delete(k);
      return undefined;
    }
    return hit.message;
  }
}

/* ---------- 3. AUTO-REPAIR: deteksi session desync ---------- */

/**
 * Pola error yang menandakan session rusak / desync.
 * Semua string diambil dari source libsignal & baileys.
 */
const DESYNC_PATTERNS = [
  /over\s+2000\s+messages\s+into\s+the\s+future/i,
  /key used already or never filled/i,
  /bad mac/i,
  /missing pre-?key/i,
  /chain closed/i,
  /no matching session/i,
  /invalid (session|message) key/i,
];

/** Error ini TIDAK bisa di-retry, butuh session di-reset. */
const FATAL_PATTERNS = [
  /over\s+2000\s+messages\s+into\s+the\s+future/i,
  /bad mac/i,
  /missing pre-?key/i,
  /invalid (session|message) key/i,
  /chain closed/i,
];

const isDesync = (text) => DESYNC_PATTERNS.some((re) => re.test(text));
const isFatal = (text) => FATAL_PATTERNS.some((re) => re.test(text));

/**
 * Mengubah jid WhatsApp -> nama file session seperti yang dibuat
 * useMultiFileAuthState: id.replace(/\//g,'__').replace(/:/g,'-')
 * Contoh: 628123@s.whatsapp.net -> 628123@s.whatsapp.net-0
 */
function sessionFileNameFor(jid, device = 0) {
  return `session-${jid}.${device}.json`.replace(/\//g, '__').replace(/:/g, '-');
}

/**
 * SessionRepair: memantau log Baileys, lalu memperbaiki diam-diam.
 *
 * Aturan penting:
 *  - creds.json TIDAK PERNAH dihapus (bot tetap login).
 *  - Ada cooldown + batas perbaikan agar tidak loop tak-terbatas.
 *  - Semua error internal ditelan; tidak pernah melempar.
 */
class SessionRepair {
  constructor({ authDir = './auth', logger = console, maxFixes = 5, cooldownMs = 10 * 60 * 1000 } = {}) {
    this.authDir = authDir;
    this.log = logger;
    this.maxFixes = maxFixes;
    this.cooldown = cooldownMs;
    this.counts = new Map();      // pola error -> jumlah kemunculan
    this.lastFixAt = 0;
    this.fixesDone = 0;
    this.warned = new Set();
  }

  /** Dipanggil oleh logger wrapper setiap kali Baileys log. */
  observe(text) {
    if (!text) return;
    const s = String(text);
    if (!isDesync(s)) return;

    const key = s.match(/over 2000/i) ? 'future' : s.match(/bad mac/i) ? 'mac' : 'other';
    const n = (this.counts.get(key) || 0) + 1;
    this.counts.set(key, n);

    // Log sekali per jenis supaya tidak membanjiri panel Discloud
    if (n === 1 || n % 25 === 0) {
      this._emit(`[wa] session decrypt bermasalah (${key}) x${n} — monitored`);
    }

    // Fatal & sering muncul -> attempting repair
    if (isFatal(s) && n >= 5) {
      this.repair();
    }
  }

  /**
   * Hapus file session yang rusak lalu biarkan Baileys rebuild.
   * creds.json, pre-key, dan app-state TIDAK disentuh.
   */
  repair() {
    if (this.fixesDone >= this.maxFixes) {
      this._emit('[wa] batas perbaikan otomatis tercapai. Gunakan .wa reset bila perlu.');
      return false;
    }
    const now = Date.now();
    if (now - this.lastFixAt < this.cooldown) return false; // cooldown
    this.lastFixAt = now;
    this.fixesDone += 1;

    try {
      if (!fs.existsSync(this.authDir)) {
        this._emit('[wa] auth folder belum ada, lewati repair.');
        return false;
      }
      // Hapus HANYA file session-*.json (ratchet state yang desync).
      // pre-key-*.json justru dipertahankan: pre-key=&nbsp;masih valid
      // dan dibutuhkan untuk membangun session baru.
      const files = fs.readdirSync(this.authDir);
      const victims = files.filter((f) => f.startsWith('session-') && f.endsWith('.json'));
      if (!victims.length) {
        this._emit('[wa] tidak ada file session untuk di-reset.');
        return false;
      }
      // Prioritaskan file session yang paling sering error.
      for (const f of victims) {
        try {
          fs.unlinkSync(path.join(this.authDir, f));
        } catch (_) {}
      }
      this._emit(`[wa] session di-reset (${victims.length} file). Baileys akan membuat session baru. creds.json aman.`);
      return true;
    } catch (err) {
      this._emit('[wa] repair gagal: ' + err.message);
      return false;
    }
  }

  _emit(msg) {
    try {
      this.log.warn ? this.log.warn(msg) : this.log.log(msg);
    } catch (_) {}
  }

  status() {
    return {
      counts: Object.fromEntries(this.counts),
      fixesDone: this.fixesDone,
      maxFixes: this.maxFixes,
      lastFixAt: this.lastFixAt,
    };
  }
}

module.exports = {
  TtlMapCache,
  MessageStore,
  SessionRepair,
  sessionFileNameFor,
  isDesync,
  isFatal,
  RETRY_TTL_MS,
};
