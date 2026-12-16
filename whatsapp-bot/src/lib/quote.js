'use strict';
/**
 * ============================================================
 *  QUOTE MAKER — ubah chat yang di-reply jadi gambar estetik
 * ============================================================
 *
 *  Memakai `sharp` (bukan canvas / jimp / API eksternal):
 *  - sharp sudah jadi dependensi Baileys -> RAM & ukuran tetap kecil,
 *  - tidak butuh native build (canvas sering gagal di Discloud),
 *  - tidak mengirim chat user ke server pihak ketiga.
 *
 *  Layout:
 *    ┌──────────────────────────────┐
 *    │  [foto profil 48px]          │
 *    │  Nama Pengirim        • HH:MM│
 *    │  ────────────────────────────│
 *    │  isi pesan yang di-reply      │
 *    │                              │
 *    │  (teks panjang dipotong)     │
 *    └──────────────────────────────┘
 */
const SIZE = 900;
const MAX_CHARS = 320;
const PAD = 48;
let sharp = null;
try {
  // eslint-disable-next-line global-require
  sharp = require('sharp');
} catch (_) {
  sharp = null;
}
const isAvailable = () => sharp !== null;
function escXml(value) {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}
/** Potong teks jadi maksimal `max` karakter di batas kata. */
function truncate(text, max = MAX_CHARS) {
  const t = String(text || '').trim();
  if (t.length <= max) return t;
  const cut = t.slice(0, max - 3);
  const lastSpace = cut.lastIndexOf(' ');
  return (lastSpace > max * 0.5 ? cut.slice(0, lastSpace) : cut) + '...';
}
/** Bungkus teks menjadi baris-baris (perkiraan lebar konstan). */
function wrapText(text, maxChars) {
  const paragraphs = String(text).split('\n');
  const lines = [];
  for (const para of paragraphs) {
    const words = para.split(/\s+/).filter(Boolean);
    if (!words.length) {
      lines.push('');
      continue;
    }
    let current = '';
    for (const w of words) {
      if (!current) current = w;
      else if ((current + ' ' + w).length <= maxChars) current += ' ' + w;
      else {
        lines.push(current);
        current = w;
      }
    }
    if (current) lines.push(current);
  }
  // Batasi jumlah baris supaya layout tidak meledak.
  if (lines.length > 9) {
    return [...lines.slice(0, 8), '...'];
  }
  return lines;
}
/** Format jam Indonesia. */
function formatTime(ts) {
  try {
    return new Date(ts).toLocaleTimeString('id-ID', {
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch (_) {
    return '';
  }
}
/**
 * Bangun layer SVG quote.
 * @param {object} o { name, time, text, avatarDataUri|null }
 */
function buildSvg(o) {
  const bodyLines = wrapText(o.text, 46);
  const bodyTop = 210;
  const lineH = 38;
  // Avatar: lingkaran dengan inisial, atau foto bila tersedia.
  let avatarMarkup;
  if (o.avatarDataUri) {
    avatarMarkup =
      '<clipPath id="circ"><circle cx="' + (PAD + 40) + '" cy="150" r="40"/></clipPath>' +
      '<image x="' + (PAD + 4) + '" y="114" width="88" height="88" ' +
      'preserveAspectRatio="xMidYMid slice" clip-path="url(#circ)" ' +
      'href="' + escXml(o.avatarDataUri) + '"/>';
  } else {
    const initial = escXml((o.name || '?').trim().charAt(0).toUpperCase() || '?');
    avatarMarkup =
      '<circle cx="' + (PAD + 40) + '" cy="150" r="40" fill="#2F3B52"/>' +
      '<text x="' + (PAD + 40) + '" y="150" font-size="40" font-weight="700" ' +
      'fill="#8FA3C8" text-anchor="middle" dominant-baseline="central">' +
      initial + '</text>';
  }
  const body = bodyLines
    .map(
      (line, i) =>
        '<text x="' + PAD + '" y="' + (bodyTop + i * lineH) + '" ' +
        'font-family="-apple-system, Segoe UI, Roboto, sans-serif" ' +
        'font-size="27" fill="#E8ECF4">' +
        escXml(line) + '</text>'
    )
    .join('');
  return Buffer.from(
    '<svg xmlns="http://www.w3.org/2000/svg" ' +
      'xmlns:xlink="http://www.w3.org/1999/xlink" width="' + SIZE + '" height="' + SIZE + '">' +
      '<defs><linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">' +
      '<stop offset="0%" stop-color="#1B2432"/>' +
      '<stop offset="100%" stop-color="#111826"/>' +
      '</linearGradient></defs>' +
      '<rect width="' + SIZE + '" height="' + SIZE + '" fill="url(#bg)"/>' +
      '<rect x="24" y="24" width="' + (SIZE - 48) + '" height="' + (SIZE - 48) + '" ' +
      'rx="26" fill="none" stroke="#2A3549" stroke-width="2"/>' +
      avatarMarkup +
      '<text x="' + (PAD + 104) + '" y="140" ' +
      'font-family="-apple-system, Segoe UI, Roboto, sans-serif" ' +
      'font-size="30" font-weight="700" fill="#FFFFFF">' +
      escXml(truncate(o.name || 'Tanpa Nama', 22)) + '</text>' +
      '<text x="' + (PAD + 104) + '" y="174" ' +
      'font-family="-apple-system, Segoe UI, Roboto, sans-serif" ' +
      'font-size="22" fill="#7C8CA8">' + escXml(o.time || '') + '</text>' +
      '<line x1="' + PAD + '" y1="196" x2="' + (SIZE - PAD) + '" y2="196" ' +
      'stroke="#2C3A52" stroke-width="2"/>' +
      body +
      '<text x="' + (SIZE - PAD) + '" y="' + (SIZE - 40) + '" ' +
      'font-family="-apple-system, Segoe UI, Roboto, sans-serif" ' +
      'font-size="20" fill="#4E5C77" text-anchor="end">GMAROKEZ</text>' +
      '</svg>'
  );
}
/**
 * Buat gambar quote.
 * @param {object} o { name, time, text, avatarDataUri }
 * @returns {Promise<Buffer>} PNG
 */
async function makeQuote(o) {
  if (!isAvailable()) {
    throw new Error('modul sharp tidak tersedia di server ini');
  }
  const svg = buildSvg(o);
  return sharp(svg).png({ quality: 92 }).toBuffer();
}
/**
 * Ambil foto profil sebagai data URI (opsional).
 * Baileys v6 menyediakan `sock.profilePictureUrl(jid, 'image')`.
 * Kalau gagal, quote tetap dibuat dengan avatar inisial.
 */
async function fetchAvatar(sock, jid) {
  if (!sock || typeof sock.profilePictureUrl !== 'function' || !jid) return null;
  try {
    const url = await sock.profilePictureUrl(jid, 'image');
    if (!url) return null;
    const res = await fetch(url);
    if (!res.ok) return null;
    const buf = Buffer.from(await res.arrayBuffer());
    if (!buf.length || buf.length > 2 * 1024 * 1024) return null;
    // Deteksi tipe dasar.
    const mime =
      buf[0] === 0xff && buf[1] === 0xd8 ? 'image/jpeg'
        : buf[0] === 0x89 ? 'image/png'
          : 'image/jpeg';
    return `data:${mime};base64,${buf.toString('base64')}`;
  } catch (_) {
    return null;
  }
}
module.exports = {
  makeQuote,
  buildSvg,
  fetchAvatar,
  isAvailable,
  truncate,
  wrapText,
  escXml,
  formatTime,
  SIZE,
  MAX_CHARS,
};