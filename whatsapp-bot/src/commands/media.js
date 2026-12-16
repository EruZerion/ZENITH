'use strict';

/**
 * ============================================================
 *  MEDIA, INFORMASI & UTILITY
 * ============================================================
 *
 *    .wiki <topik>   - artikel Wikipedia + gambar
 *    .cuaca <kota>   - cuaca realtime (Open-Meteo)
 *    .ssweb <url>    - screenshot website (Microlink)
 *    .qr <teks>      - QR Code PNG
 *    .ocr            - baca teks dari reply gambar (tesseract.js)
 *
 *  Semua fitur PURE UTILITY: tidak memakai koin/poin/RPG dan tidak
 *  menyentuh `state` sama sekali.
 *
 *  Semua gambar diproses di RAM (Buffer) dan TIDAK PERNAH ditulis ke disk.
 */

const wiki = require('../lib/wiki');
const weather = require('../lib/weather');
const screenshot = require('../lib/screenshot');
const ocr = require('../lib/ocr');
const media = require('../lib/media');
const { requestBuffer } = require('../lib/api');
const { BRAND } = require('../lib/gmarokezData');

const CREDIT = BRAND.credit;

/** Bersihkan teks dari karakter kontrol & rapatkan spasi. */
function tidy(text) {
  return String(text || '')
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/** Potong aman untuk WhatsApp. */
function clip(text, max = 2600) {
  const s = String(text || '');
  return s.length > max ? `${s.slice(0, max - 40)}\n...(dipotong)` : s;
}

/** Kirim gambar ke chat (butuh socket). */
async function sendImage(ctx, buffer, caption) {
  if (!ctx.sock || !ctx.sock.sendMessage) return false;
  await ctx.sock.sendMessage(ctx.jid, { image: buffer, caption });
  return true;
}

/* ============================================================
 *  .wiki
 * ============================================================ */

async function wikiCmd(ctx) {
  try {
    const topic = (ctx.rawArgs || []).join(' ').trim();
    if (!topic) {
      return ctx.reply(
        '\u{1F4DA} *Cari di Wikipedia*\n\n' +
          'Format: `.wiki <topik>`\n' +
          'Contoh: `.wiki Indonesia` | `.wiki Merckapur`\n' +
          '\U0001F50E Prioritas Bahasa Indonesia, fallback ke Inggris.'
      );
    }

    const res = await wiki.lookup(topic);
    if (!res.ok) {
      if (res.reason === 'empty') return ctx.reply('❌ Topiknya kosong.');
      if (res.reason === 'toolong') return ctx.reply('❌ Topik terlalu panjang (maks 120 karakter).');

      const extra = res.alternatives && res.alternatives.length
        ? '\n\n_Maybe maksudmu:_\n' + res.alternatives.map((t) => `• ${t}`).join('\n')
        : '';
      return ctx.reply(
        `❌ *Wikipedia tidak menemukan "${topic}"*\n` +
          'Coba ejaan yang lebih umum atau pakai nama lengkap.' + extra
      );
    }

    const a = res.article;
    const langNote = a.lang === 'id'
      ? '\U0001F1EE\U0001F1E9 Bahasa Indonesia'
      : '\U0001F310 English (tidak ada versi Indonesia)';

    const body = clip(tidy(a.extract), 2200);

    // Kalau ada gambar, kirim gambarnya dulu lalu ringkasannya.
    if (a.image) {
      const img = await requestBuffer(a.image, {
        timeout: 15000,
        maxBytes: 4 * 1024 * 1024,
        useCache: true,
      });
      if (img) {
        try {
          await sendImage(ctx, img, `\U0001F4DA *${a.title}*`);
          return ctx.reply(`${body}\n\n\U0001F517 Baca: ${a.url}\n\n${CREDIT}`);
        } catch (_) { /* jatuh ke teks saja */ }
      }
    }

    return ctx.reply(`\U0001F4DA *${a.title}*\n${langNote}\n\n${body}\n\n\U0001F517 Baca: ${a.url}\n\n${CREDIT}`);
  } catch (err) {
    console.error('[wiki] error:', err.message);
    return ctx.reply(`❌ Gagal mencari Wikipedia: ${err.message}`);
  }
}

/* ============================================================
 *  .cuaca
 * ============================================================ */

async function cuacaCmd(ctx) {
  try {
    const city = (ctx.rawArgs || []).join(' ').trim();
    if (!city) {
      return ctx.reply(
        '⛅ *Cek Cuaca*\n\n' +
          'Format: `.cuaca <kota>`\n' +
          'Contoh: `.cuaca Jakarta` | `.cuaca Surabaya` | `.cuaca Kyoto`\n' +
          '_Data realtime dari Open-Meteo (gratis, tanpa API key)._'
      );
    }

    const res = await weather.getWeather(city);
    if (!res.ok) {
      const msg = {
        empty: '❌ Nama kotanya kosong.',
        toolong: '❌ Nama kota terlalu panjang.',
        notfound: `❌ Kota *${city}* tidak ditemukan.\nCoba nama yang lebih umum, mis. \`.cuaca Jakarta\`.`,
        weatherfail: '❌ Server cuaca tidak merespons. Coba lagi nanti.',
      };
      return ctx.reply(msg[res.reason] || '❌ Gagal mengambil data cuaca.');
    }

    const { place: p, weather: w } = res;

    const feels = w.feelsLike != null && Math.abs(w.feelsLike - w.temperature) >= 1
      ? `\n\U0001F321️ Terasa  : ${w.feelsLike}°C`
      : '';

    const time = w.localTime
      ? `\n\U0001F550 Waktu lokal: ${String(w.localTime).replace('T', ' ')}`
      : '';

    return ctx.reply(
      `╭━━━〔 ${w.emoji} *CUACA* 〕━━━╮\n\n` +
        `\U0001F4CD *${p.label}*\n\n` +
        `${w.emoji} Kondisi : *${w.condition}*\n` +
        `\U0001F321️ Suhu     : *${w.temperature}°C*${feels}\n` +
        `\U0001F4A7 Lembap   : ${w.humidity}%\n` +
        `\U0001F4A8 Angin    : ${w.windSpeed} km/h dari ${w.windDir}` +
        `${time}\n\n` +
        `_${w.isDay ? 'Siang' : 'Malam'} · Sumber: Open-Meteo_\n` +
        CREDIT +
        `\n╰━━━━━━━━━━━━━━━━━━━━`
    );
  } catch (err) {
    console.error('[cuaca] error:', err.message);
    return ctx.reply(`❌ Gagal mengambil cuaca: ${err.message}`);
  }
}

/* ============================================================
 *  .ssweb
 * ============================================================ */

const SS_ERROR = {
  empty: '❌ URL-nya kosong.',
  invalid: '❌ URL tidak valid. Contoh: `.ssweb google.com`',
  toolong: '❌ URL terlalu panjang.',
  protocol: '❌ Hanya http:// dan https:// yang didukung.',
  hostinvalid: '❌ Host tidak valid. Contoh: `.ssweb google.com`',
  blocked: '\U0001F6AB URL diblokir (alamat jaringan internal / metadata cloud).',
  invalidip: '❌ Alamat IP tidak valid.',
  unreachable: '❌ Server screenshot tidak merespons. Coba lagi nanti.',
  timeout: '⏱️ Timeout merender halaman (>45 detik). Coba URL yang lebih ringan.',
  noshot: '❌ Server tidak mengembalikan screenshot.',
  download: '❌ Gagal mengunduh hasil screenshot.',
};

async function sswebCmd(ctx) {
  try {
    const url = (ctx.rawArgs || []).join(' ').trim();
    if (!url) {
      return ctx.reply(
        '\U0001F4F8 *Screenshot Website*\n\n' +
          'Format: `.ssweb <url>`\n' +
          'Contoh: `.ssweb google.com`\n' +
          '_URL dikirim ke Mikrolink (pihak ketiga),_ ' +
          'jadi jangan pakai untuk alamat internal.'
      );
    }

    await ctx.reply('⏳ Merender halaman... (maks 45 detik)');

    const res = await screenshot.capture(url);
    if (!res.ok) {
      return ctx.reply(SS_ERROR[res.reason]
        || `❌ Gagal membuat screenshot: ${res.detail || res.reason}`);
    }

    await sendImage(ctx, res.buffer, `\U0001F4F8 ${res.meta.host}`);
    return ctx.reply(
      `✅ Screenshot *${res.meta.host}*\n` +
        `_Ukuran: ${Math.round(res.meta.bytes / 1024)} KB_\n` +
        '_Dilayani Mikrolink (pihak ketiga)._'
    );
  } catch (err) {
    console.error('[ssweb] error:', err.message);
    return ctx.reply(`❌ Gagal membuat screenshot: ${err.message}`);
  }
}

/* ============================================================
 *  .qr
 * ============================================================ */

/** Batas aman QR (versi tertinggi v40 memuat ~4296 byte). */
const QR_MAX = 900;

async function qrCmd(ctx) {
  try {
    const text = (ctx.rawArgs || []).join(' ').trim();
    if (!text) {
      return ctx.reply(
        '\U0001F533 *Buat QR Code*\n\n' +
          'Format: `.qr <teks/link>`\n' +
          'Contoh:\n' +
          '• `.qr https://gmarokez.my.id`\n' +
          '• `.qr 6281234567890`\n' +
          '• `.qr Halo dunia`\n' +
          '_PNG dikirim langsung, tidak disimpan ke disk._'
      );
    }
    if (text.length > QR_MAX) {
      return ctx.reply(`❌ Terlalu panjang (maks ${QR_MAX} karakter).`);
    }

    // eslint-disable-next-line global-require
    const QRCode = require('qrcode');
    const buffer = await QRCode.toBuffer(text, {
      type: 'png',
      width: 600,
      margin: 2,
      errorCorrectionLevel: 'M',
      color: { dark: '#000000', light: '#FFFFFFFF' },
    });

    const preview = text.length > 60 ? `${text.slice(0, 60)}...` : text;
    await sendImage(ctx, buffer, `\U0001F533 ${preview}`);
    return undefined;
  } catch (err) {
    console.error('[qr] error:', err.message);
    return ctx.reply(`❌ Gagal membuat QR Code: ${err.message}`);
  }
}

/* ============================================================
 *  .ocr
 * ============================================================ */

/** Pesan yang di-reply oleh user. */
function quotedMessage(ctx) {
  const m = (ctx.msg && ctx.msg.message) || {};
  const info =
    m.extendedTextMessage?.contextInfo ||
    m.imageMessage?.contextInfo ||
    m.videoMessage?.contextInfo;
  return info && info.quotedMessage ? info.quotedMessage : null;
}

const OCR_TIPS =
  '• Pastikan tulisan jelas dan tidak miring\n' +
  '• Pakai screenshot resolusi tinggi\n' +
  '• Hindari foto gelap atau buram';

async function ocrCmd(ctx) {
  try {
    if (!ocr.isAvailable()) {
      return ctx.reply(
        '⚠️ *OCR belum tersedia*\n' +
          'Pasang dulu: `npm install tesseract.js`\n' +
          '_(butuh ~43MB core WASM + RAM tambahan ~70MB)_'
      );
    }

    const quoted = quotedMessage(ctx);
    if (!quoted) {
      return ctx.reply(
        '\U0001F50D *Baca Teks dari Gambar*\n\n' +
          'Cara pakai: **reply** sebuah gambar, lalu kirim `.ocr`\n' +
          '_Berjalan lokal di server, gambar tidak dikirim ke pihak ketiga._'
      );
    }

    if (!(quoted.imageMessage || quoted.stickerMessage)) {
      return ctx.reply('❌ Yang direply bukan gambar. Reply sebuah foto atau screenshot.');
    }

    await ctx.reply('\U0001F50D Membaca teks... (lokal, ~1 detik)');

    // quoted adalah objek pesan Baileys langsung, jadi bisa langsung
    // dipakai media.downloadImage().
    const buffer = await media.downloadImage(quoted);

    const res = await ocr.recognize(buffer);
    if (!res.ok) {
      const msg = {
        empty: '❌ Gambar kosong / gagal diunduh.',
        toolarge: `❌ Gambar terlalu besar (maks ${Math.round(ocr.MAX_BYTES / 1048576)}MB).`,
      };
      return ctx.reply(msg[res.reason] || `❌ OCR gagal: ${res.detail || res.reason}`);
    }

    if (!res.text) {
      return ctx.reply(
        '🤷 *Tidak ada teks yang terbaca.*\n\n' +
          'Coba tips ini:\n' + OCR_TIPS
      );
    }

    const conf = Math.round(res.confidence);
    const confNote = conf >= 80 ? '🟢 tinggi' : conf >= 55 ? '🟡 cukup' : '🔴 rendah';

    return ctx.reply(
      '\U0001F50D *Hasil OCR*\n' +
        `_Keyakinan: ${conf}% ${confNote}_\n\n` +
        '```\n' + clip(res.text, 2600) + '\n```\n\n' +
        CREDIT
    );
  } catch (err) {
    console.error('[ocr] error:', err.message);
    const m = String(err.message);
    if (/tidak ada gambar|pesan kosong/i.test(m)) {
      return ctx.reply('❌ Tidak ada gambar di pesan yang direply.');
    }
    return ctx.reply(`❌ OCR gagal: ${m}`);
  }
}

module.exports = {
  wiki: wikiCmd,
  wikipedia: wikiCmd,
  cuaca: cuacaCmd,
  weather: cuacaCmd,
  ssweb: sswebCmd,
  screenshot: sswebCmd,
  qr: qrCmd,
  qrcode: qrCmd,
  ocr: ocrCmd,
  bacatxt: ocrCmd,
  // internals untuk test
  _tidy: tidy,
  _clip: clip,
  _QR_MAX: QR_MAX,
};