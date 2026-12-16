'use strict';

/**
 * HTTP client ringan untuk GMAROKEZ.
 * - Memakai native fetch (Node 18+), TIDAK memakai axios/canvas/puppeteer.
 * - Semua request punya timeout + AbortController supaya bot tidak hang.
 * - Error ditangkap dan dikembalikan sebagai null, tidak pernah throw
 *   ke luar modul (mencegah crash bot).
 */

const DEFAULT_TIMEOUT = 15000;

/* Cache in-memory sederhana (LRU-ish) supaya request berulang tidak boros RAM/JBWAT */
const cache = new Map();
const CACHE_MAX = 120;

function cacheGet(key) {
  if (!cache.has(key)) return undefined;
  const value = cache.get(key);
  cache.delete(key);
  cache.set(key, value);
  return value;
}

function cacheSet(key, value) {
  if (cache.has(key)) cache.delete(key);
  cache.set(key, value);
  while (cache.size > CACHE_MAX) cache.delete(cache.keys().next().value);
}

function cacheClear() {
  cache.clear();
}

/**
 * Request JSON dengan timeout aman.
 *
 * `rawResponse: true` -> tidak melempar error untuk status HTTP != 2xx,
 * melainkan mengembalikan `{ status, data }`. Dipakai oleh caller yang
 * perlu membedakan 401 / 403 / 429 / 503 (mis. Discord bridge) supaya
 * pesan error ke user tetap akurat.
 *
 * @returns {Promise<any|null>} null bila gagal/timeout (mode biasa),
 *   atau `{ status, data }` bila `rawResponse` aktif.
 */
async function requestJson(url, options = {}) {
  const {
    method = 'GET',
    headers = {},
    body,
    timeout = DEFAULT_TIMEOUT,
    useCache = false,
    retries = 1,
    rawResponse = false,
  } = options;

  const cacheKey = useCache ? `${method}:${url}:${JSON.stringify(body || '')}` : null;
  if (cacheKey) {
    const hit = cacheGet(cacheKey);
    if (hit !== undefined) return hit;
  }

  for (let attempt = 0; attempt <= retries; attempt++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeout);
    try {
      const res = await fetch(url, {
        method,
        headers: { 'Content-Type': 'application/json', ...headers },
        body: body ? JSON.stringify(body) : undefined,
        signal: controller.signal,
      });
      // Baca body sebagai teks DULU, baru coba JSON.
      // Why: kalau server membalas halaman error HTML (mis. tunnel mati),
      // res.json() melempar dan kita kehilangan bukti penyebabnya.
      //
      // Fallback ke .json() kalau .text() tidak ada: beberapa test
      // memakai response tiruan yang hanya mengimplementasikan .json().
      let text = '';
      let json = null;
      if (typeof res.text === 'function') {
        text = await res.text();
        try { json = JSON.parse(text); } catch (_) { json = null; }
      } else if (typeof res.json === 'function') {
        json = await res.json();
        text = json === null || json === undefined ? '' : JSON.stringify(json);
      }

      if (!res.ok) {
        const err = new Error(`HTTP ${res.status}`);
        err.status = res.status;
        err.body = json;
        err.rawText = text;
        throw err;
      }
      if (json === null && rawResponse) {
        // 2xx tapi bukan JSON: serahkan ke caller untuk didiagnosis.
        return { status: res.status, data: null, rawText: text };
      }
      if (cacheKey) cacheSet(cacheKey, json);
      // Mode rawResponse: bentuk seragam dengan jalur error, supaya
      // caller cukup selalu membaca `.status` dan `.data`.
      return rawResponse ? { status: res.status, data: json, rawText: text } : json;
    } catch (err) {
      // Mode rawResponse: status HTTP != 2xx bukan kegagalan, tapi
      // balasan yang justru dibutuhkan caller (mis. bridge 401/403/429).
      if (rawResponse && err.status) {
        return { status: err.status, data: err.body || null, rawText: err.rawText || '' };
      }

      const msg = err.name === 'AbortError' ? `timeout ${timeout}ms` : err.message;
      console.warn(`[api] ${method} ${url.slice(0, 60)}... gagal: ${msg}`);
      if (attempt === retries) return null;
      await new Promise((r) => setTimeout(r, 500 * (attempt + 1)));
    } finally {
      clearTimeout(timer);
    }
  }
  return null;
}

/**
 * Download file sebagai Buffer (untuk endpoint gambar/stiker).
 * Dibatasi maksimal 5 MB supaya RAM tidak meledak.
 */
async function requestBuffer(url, options = {}) {
  const { timeout = DEFAULT_TIMEOUT, maxBytes = 5 * 1024 * 1024, useCache = true } = options;

  const cacheKey = `buf:${url}`;
  if (useCache) {
    const hit = cacheGet(cacheKey);
    if (hit !== undefined) return hit;
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeout);
  try {
    const res = await fetch(url, { signal: controller.signal });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);

    const len = Number(res.headers.get('content-length') || 0);
    if (len && len > maxBytes) throw new Error(`file ${len} byte melebihi batas`);

    const arrayBuf = await res.arrayBuffer();
    if (arrayBuf.byteLength > maxBytes) throw new Error('file melebihi batas ukuran');
    const buf = Buffer.from(arrayBuf);
    if (useCache) cacheSet(cacheKey, buf);
    return buf;
  } catch (err) {
    const msg = err.name === 'AbortError' ? `timeout ${timeout}ms` : err.message;
    console.warn(`[api] GET buffer ${url.slice(0, 60)}... gagal: ${msg}`);
    return null;
  } finally {
    clearTimeout(timer);
  }
}

module.exports = { requestJson, requestBuffer, cacheClear, DEFAULT_TIMEOUT };
