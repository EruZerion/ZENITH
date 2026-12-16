'use strict';

/**
 * ============================================================
 *  MEDIA DOWNLOADER — ambil buffer media dari pesan Baileys
 * ============================================================
 *
 *  Kenapa modul ini perlu?
 *  ------------------------
 *  `ctx.msg` adalah objek pesan mentah dari Baileys. Objek itu TIDAK punya
 *  method `.download()`. Cara resmi di Baileys v6:
 *
 *      const { downloadMediaMessage } = require('@whiskeysockets/baileys');
 *      const buffer = await downloadMediaMessage(msg, 'buffer', {});
 *
 *  Yang salah (v1.3): `await ctx.msg.download()` -> TypeError
 *  "ctx.msg.download is not a function".
 *
 *  Modul ini membungkusnya jadi `downloadImage(msg)` yang selalu mengembalikan
 *  Buffer, atau melempar error dengan pesan yang jelas untuk user.
 *
 *  Catatan: Baileys adalah paket ESM. Di Node 20/22 `require()` ke ESM bekerja
 *  tapi memunculkan ExperimentalWarning, jadi Baileys dimuat LAZILY (baru saat
 *  benar-benar dipakai) supaya bot start tanpa warning.
 */

/* Cache hasil pemuatan modul. */
let _downloader = null;
let _loadError = null;

function _loadDownloader() {
  if (_downloader || _loadError) return _downloader;
  try {
    // eslint-disable-next-line global-require
    const baileys = require('@whiskeysockets/baileys');
    if (typeof baileys.downloadMediaMessage !== 'function') {
      _loadError = new Error('downloadMediaMessage tidak tersedia di Baileys');
    } else {
      _downloader = baileys.downloadMediaMessage;
    }
  } catch (err) {
    _loadError = err;
  }
  return _downloader;
}

/**
 * Cek apakah pesan ini punya media gambar/stiker.
 * @param {object} msg  pesan Baileys mentah (ctx.msg)
 */
function hasImage(msg) {
  const m = (msg && msg.message) || {};
  return Boolean(
    m.imageMessage ||
    m.stickerMessage ||
    (m.viewOnceMessage && m.viewOnceMessage.message &&
      m.viewOnceMessage.message.imageMessage) ||
    (m.viewOnceMessageV2 && m.viewOnceMessageV2.message &&
      m.viewOnceMessageV2.message.imageMessage) ||
    (m.imageMessage && m.imageMessage.contextInfo &&
      m.imageMessage.contextInfo.quotedMessage &&
      m.imageMessage.contextInfo.quotedMessage.imageMessage) ||
    (m.extendedTextMessage && m.extendedTextMessage.contextInfo &&
      m.extendedTextMessage.contextInfo.quotedMessage &&
      m.extendedTextMessage.contextInfo.quotedMessage.imageMessage) ||
    (m.extendedTextMessage && m.extendedTextMessage.contextInfo &&
      m.extendedTextMessage.contextInfo.quotedMessage &&
      m.extendedTextMessage.contextInfo.quotedMessage.stickerMessage)
  );
}

/**
 * Ambil buffer gambar dari pesan.
 * @param {object|Buffer} msg  pesan Baileys mentah, atau Buffer langsung
 * @returns {Promise<Buffer>}
 */
async function downloadImage(msg) {
  if (!msg) {
    throw new Error('pesan kosong, tidak ada media untuk diunduh');
  }

  // Dipanggil dari test atau cache: sudah berupa Buffer.
  if (Buffer.isBuffer(msg)) return msg;

  // Cek dulu supaya error yang muncul jelas, bukan "is not a function".
  if (!hasImage(msg)) {
    throw new Error('tidak ada gambar di pesan ini');
  }

  const downloader = _loadDownloader();
  if (!downloader) {
    throw new Error(
      'modul Baileys tidak termuat, tidak bisa mengunduh media'
    );
  }

  let buffer;
  try {
    buffer = await downloader(msg, 'buffer', {});
  } catch (err) {
    const msgErr = String((err && err.message) || err);
    // Terjemahkan error Baileys yang umum ke bahasa user.
    if (/media not found|message not found|not found/i.test(msgErr)) {
      throw new Error('media sudah tidak tersedia di server WhatsApp');
    }
    if (/failed to decrypt|bad mac|401/i.test(msgErr)) {
      throw new Error('gagal dekripsi media (sesi WhatsApp mungkin desync)');
    }
    throw new Error(`gagal unduh media: ${msgErr}`);
  }

  if (!buffer || !buffer.length) {
    throw new Error('media kosong setelah diunduh');
  }
  return buffer;
}

module.exports = { downloadImage, hasImage };
