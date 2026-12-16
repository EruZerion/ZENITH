'use strict';

/**
 * ============================================================
 *  OCR — baca teks dari gambar (tesseract.js, LOKAL)
 * ============================================================
 *
 *  Keputusan: pakai tesseract.js, BUKAN API OCR pihak ketiga.
 *  Alasannya: gambar yang di-OCR sering berupa struk/ktp/rekening —
 *  mengirimnya ke server pihak ketiga berarti membocorkan data pribadi
 *  user ke perusahaan yang tidak dikenal. Lokal = aman.
 *
 *  Yang sudah diukur (bukan asumsi):
 *    - worker siap        : 0.7 detik
 *    - recognize          : ~0.09 detik per gambar
 *    - RAM tambahan       : ~+70 MB (44MB -> 113MB RSS)
 *    - core WASM di disk  : ~43 MB
 *    - data bahasa `ind`  : ~1.7 MB
 *
 *  Karena itu:
 *  - Worker dibuat LAZY (baru saat `.ocr` pertama dipakai), supaya
 *    bot yang tidak memakai OCR tetap ringan.
 *  - Worker dipakai BERULAI, bukan satu worker per request — buat
 *    worker baru tiap panggilan butuh 0.7s + 70MB tiap kali.
 *  - Worker ditutup otomatis setelah idle, supaya RAM balik.
 */

const IDLE_TIMEOUT_MS = 5 * 60 * 1000; // tutup setelah 5 menit idle

/** Batas ukuran gambar untuk OCR (WASM bisa meledak di gambar gede). */
const MAX_BYTES = 5 * 1024 * 1024;

/** Batas dimensi gambar. */
const MAX_SIDE = 2000;

/** Bahasa: Indonesia + Inggris (angka & nama sering English). */
const LANGS = 'ind+eng';

let _worker = null;
let _idleTimer = null;
let _initError = null;
/** Antrean: tesseract worker hanya bisa satu request pada satu waktu. */
let _queue = Promise.resolve();

function _clearIdle() {
  if (_idleTimer) {
    clearTimeout(_idleTimer);
    _idleTimer = null;
  }
}

function _armIdle() {
  _clearIdle();
  _idleTimer = setTimeout(() => {
    // Tidak ada yang menunggu -> tutup worker, bebaskan RAM.
    shutdown().catch(() => {});
  }, IDLE_TIMEOUT_MS);
  // Jangan tahan proses tetap hidup cuma karena timer ini.
  if (_idleTimer.unref) _idleTimer.unref();
}

/** Apakah OCR bisa dipakai di environment ini? */
function isAvailable() {
  try {
    require.resolve('tesseract.js');
    return true;
  } catch (_) {
    return false;
  }
}

/**
 * Ambil worker, buat kalau belum ada.
 * @returns {Promise<object>}
 */
async function _getWorker() {
  _clearIdle();

  if (_worker) return _worker;
  if (_initError) throw new Error(_initError);

  if (!isAvailable()) {
    _initError = 'modul tesseract.js belum terpasang (jalankan: npm install tesseract.js)';
    throw new Error(_initError);
  }

  try {
    // eslint-disable-next-line global-require
    const { createWorker } = require('tesseract.js');
    _worker = await createWorker(LANGS);
    return _worker;
  } catch (err) {
    _initError = 'gagal memuat mesin OCR: ' + (err && err.message);
    throw new Error(_initError);
  }
}

/**
 * Baca teks dari Buffer gambar.
 * @param {Buffer} buffer
 * @returns {Promise<{ok:true, text:string, confidence:number}|{ok:false, reason:string, detail?:string}>}
 */
async function recognize(buffer) {
  if (!Buffer.isBuffer(buffer) || !buffer.length) {
    return { ok: false, reason: 'empty' };
  }
  if (buffer.length > MAX_BYTES) {
    return { ok: false, reason: 'toolarge' };
  }

  // Small image preprocessing: perkecil gambar yg melebihi batas dimensi.
  let input = buffer;
  try {
    // eslint-disable-next-line global-require
    const sharp = require('sharp');
    const meta = await sharp(buffer).metadata();
    const side = Math.max(meta.width || 0, meta.height || 0);
    if (side > MAX_SIDE) {
      input = await sharp(buffer)
        .resize(MAX_SIDE, MAX_SIDE, { fit: 'inside', withoutEnlargement: true })
        .png()
        .toBuffer();
    }
    // Grayscale + normalisasi kontras membantu akurasi OCR teks cetak.
    else if (meta.channels > 1) {
      input = await sharp(buffer).greyscale().normalise().png().toBuffer();
    }
  } catch (_) {
    // Kalau sharp gagal, pakai buffer asli — OCR mungkin tetap jalan.
    input = buffer;
  }

  // Serialisasi: tesseract worker hanya muat satu recognize pada satu waktu.
  const run = _queue.then(async () => {
    const worker = await _getWorker();
    _clearIdle();
    const { data } = await worker.recognize(input);
    _armIdle();
    return {
      ok: true,
      text: String(data.text || '').trim(),
      confidence: Number(data.confidence) || 0,
    };
  });

  // Jaga antrean tetap hidup walau satu request gagal.
  _queue = run.catch(() => {});
  return run;
}

/** Tutup worker & bebaskan RAM. */
async function shutdown() {
  _clearIdle();
  const w = _worker;
  _worker = null;
  if (!w) return;
  try {
    await w.terminate();
  } catch (_) {
    /* worker sudah mati */
  }
}

/** Status internal — untuk test & diagnostics. */
function status() {
  return {
    available: isAvailable(),
    workerActive: Boolean(_worker),
    idleTimeoutMs: IDLE_TIMEOUT_MS,
    idleTimeout: IDLE_TIMEOUT_MS,
    maxBytes: MAX_BYTES,
    langs: LANGS,
    initError: _initError,
  };
}

module.exports = {
  recognize,
  shutdown,
  isAvailable,
  status,
  MAX_BYTES,
  IDLE_TIMEOUT_MS,
  LANGS,
};