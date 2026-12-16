'use strict';

/**
 * ============================================================
 *  STICKER MAKER — Ubah gambar/video jadi WebP stiker WhatsApp
 * ============================================================
 *
 *  Dua mode:
 *    .sticker  -> resize 512x512 (fit: cover),rasa stiker biasa
 *    .stikerw  -> watermark gaya meme klasik 2017-2019 (Impact style)
 *
 *  Kenapa pakai `sharp` dan bukan `canvas`?
 *  ---------------------------------------
 *  `canvas` butuh native build (node-gyp) yang berat dan sering gagal di
 *  Discloud. `sharp` sudah terpasang sebagai dependensi Baileys, binary
 *  prebuilt, dan mendukung composite SVG untuk teks Impact.
 *
 *  Kenapa TIDAK pakai ffmpeg?
 *  -------------------------
 *  Konversi video butuh ffmpeg binary (~70 MB, tidak ada di semua host).
 *  Karena itu .stiker hanya menerima GAMBAR. Video ditangani terpisah
 *  (lihat handlerVideo) dan dijawab pesan jelas, bukan crash.
 */

let sharp = null;
let SHARP_ERROR = null;
try {
  // eslint-disable-next-line global-require
  sharp = require('sharp');
} catch (err) {
  SHARP_ERROR = err.message;
}

/** Ukuran standar stiker WhatsApp. */
const SIZE = 512;
/** Batas ukuran file agar tidak sending RAM (Discloud 100-250 MB). */
const MAX_BYTES = 8 * 1024 * 1024; // 8 MB

const isAvailable = () => sharp !== null;

/** Batas bawah/atas rasio agar gambar sangat panjang tidak meledak. */
const MIN_RATIO = 0.25;
const MAX_RATIO = 4;

/* ---------- Escape XML untuk teks watermark ---------- */
function escXml(s) {
  return String(s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

/**
 * Bungkus teks menjadi beberapa baris agar muat di lebar kanvas.
 * Estimasi lebar: font-size * 0.58 per karakter (konservatif).
 */
function wrapText(text, maxChars) {
  const words = String(text).split(/\s+/).filter(Boolean);
  if (!words.length) return [''];
  const lines = [];
  let current = '';
  for (const word of words) {
    if (!current.length) {
      current = word;
    } else if ((current + ' ' + word).length <= maxChars) {
      current += ' ' + word;
    } else {
      lines.push(current);
      current = word;
    }
  }
  if (current) lines.push(current);
  return lines.slice(0, 5); // batas 5 baris supaya tidak menimpa gambar
}

/**
 * Bangun layer SVG untuk teks Impact style (hitam + outline putih).
 */
function textLayer(lines, fontSize, top) {
  const stroke = Math.max(3, Math.round(fontSize * 0.12));
  const spans = lines
    .map(
      (line, i) =>
        `<text x="256" y="${top + i * fontSize * 1.15}" font-size="${fontSize}" ` +
        `font-family="Impact, Haettenschweiler, 'Arial Black', sans-serif" ` +
        `font-weight="900" text-anchor="middle" ` +
        `fill="#000000" stroke="#000000" stroke-width="${stroke * 2}" ` +
        `stroke-linejoin="round">${escXml(line)}</text>`
    )
    .join('');

  const white = lines
    .map(
      (line, i) =>
        `<text x="256" y="${top + i * fontSize * 1.15}" font-size="${fontSize}" ` +
        `font-family="Impact, Haettenschweiler, 'Arial Black', sans-serif" ` +
        `font-weight="900" text-anchor="middle" ` +
        `fill="#ffffff" stroke="#000000" stroke-width="${stroke}" ` +
        `stroke-linejoin="round">${escXml(line)}</text>`
    )
    .join('');

  return Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512">` +
      `${spans}${white}</svg>`
  );
}

/**
 * Ubah buffer gambar menjadi stiker WebP.
 * @param {Buffer} buffer  data gambar (jpeg/png/webp)
 * @param {object} [opts]
 * @param {string} [opts.topText]   teks atas (mode watermark)
 * @param {string} [opts.bottomText] teks bawah (mode watermark)
 * @returns {Promise<Buffer>}
 */
async function toSticker(buffer, opts = {}) {
  if (!isAvailable()) {
    throw new Error('modul sharp tidak tersedia di server ini');
  }
  if (!Buffer.isBuffer(buffer) || buffer.length === 0) {
    throw new Error('file gambar kosong');
  }
  if (buffer.length > MAX_BYTES) {
    throw new Error(
      `file terlalu besar (${(buffer.length / 1024 / 1024).toFixed(1)} MB, ` +
        `maks ${MAX_BYTES / 1024 / 1024} MB)`
    );
  }

  const meta = await sharp(buffer).metadata();
  const w = meta.width || SIZE;
  const h = meta.height || SIZE;
  const ratio = w / h;
  if (ratio < MIN_RATIO || ratio > MAX_RATIO) {
    throw new Error('rasio gambar terlalu ekstrem (lebih dari 4:1)');
  }

  // steps: to colourspace sRGB + resize 512 + toFormat webp (WA stiker).
  let pipeline = sharp(buffer)
    .rotate() // hormati EXIF orientation
    .resize(SIZE, SIZE, { fit: 'cover', position: 'centre', withoutEnlargement: false })
    .toFormat('webp', { quality: 90 });

  const { topText, bottomText } = opts;
  if (topText || bottomText) {
    const composites = [];

    if (topText) {
      const fontSize = topText.length > 18 ? 34 : 48;
      const lines = wrapText(topText, Math.floor(480 / (fontSize * 0.58)));
      // Sisakan ruang agar tidak menutupi terlalu banyak gambar.
      const top = Math.max(fontSize, Math.round(SIZE * 0.09));
      composites.push({ input: textLayer(lines, fontSize, top), top: 0, left: 0 });
    }

    if (bottomText) {
      const fontSize = bottomText.length > 18 ? 30 : 42;
      const lines = wrapText(bottomText, Math.floor(480 / (fontSize * 0.58)));
      const lineH = fontSize * 1.15;
      // Baris terakhir menempel di bawah.
      const bottom = SIZE - Math.round(lines.length * lineH) + fontSize - 8;
      composites.push({
        input: textLayer(lines, fontSize, bottom),
        top: 0,
        left: 0,
      });
    }

    pipeline = pipeline.composite(composites);
  }

  const out = await pipeline.toBuffer();

  const outMeta = await sharp(out).metadata();
  if (outMeta.format !== 'webp' || outMeta.width !== SIZE || outMeta.height !== SIZE) {
    throw new Error('hasil konversi tidak sesuai format stiker');
  }
  return out;
}

/** Ambil buffer gambar dari pesan Baileys (gambar, stiker, atau reply). */
function extractImageBuffer(msg) {
  const m = msg.message || {};

  if (m.imageMessage) return m.imageMessage;
  if (m.stickerMessage) return m.stickerMessage;
  if (m.viewOnceMessage?.message?.imageMessage) {
    return m.viewOnceMessage.message.imageMessage;
  }
  if (m.viewOnceMessageV2?.message?.imageMessage) {
    return m.viewOnceMessageV2.message.imageMessage;
  }
  // Balas (reply) ke pesan gambar.
  const quoted =
    m.extendedTextMessage?.contextInfo?.quotedMessage ||
    m.imageMessage?.contextInfo?.quotedMessage;
  if (quoted?.imageMessage) return quoted.imageMessage;
  if (quoted?.stickerMessage) return quoted.stickerMessage;
  return null;
}

/** Deteksi pesan video (untuk pesan error yang informatif). */
function hasVideo(msg) {
  const m = msg.message || {};
  if (m.videoMessage) return m.videoMessage;
  if (m.viewOnceMessage?.message?.videoMessage) return true;
  const quoted =
    m.extendedTextMessage?.contextInfo?.quotedMessage ||
    m.videoMessage?.contextInfo?.quotedMessage;
  return Boolean(quoted?.videoMessage);
}

module.exports = {
  toSticker,
  extractImageBuffer,
  hasVideo,
  isAvailable,
  wrapText,
  escXml,
  SIZE,
  MAX_BYTES,
  SHARP_ERROR,
};
