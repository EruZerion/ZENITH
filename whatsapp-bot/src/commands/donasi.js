'use strict';

/**
 * ============================================================
 *  DONASI / SAWERIA COMMAND — GMARBOT / ZENITH
 *  Command: .donasi / .donate, .set-donasi, .remove-donasi
 *
 *  .donasi      -> kartu informasi dukungan + link Saweria resmi
 *  .set-donasi  -> daftarkan chat ini (PM/grup) sebagai penerima
 *                  notifikasi transaksi Saweria otomatis
 *  .remove-donasi -> cabut chat ini dari daftar notifikasi
 * ============================================================
 */

const saweria = require('../lib/saweria');
const { BRAND } = require('../lib/gmarokezData');
const CREDIT = BRAND.credit;

/* Kartu informasi donasi (format WhatsApp rapi). */
const DONASI_CARD = [
  '💖 *DUKUNG EKOSISTEM GMARBOT & ZENITH!* 💖',
  '',
  'Halo! Dukungan kamu sangat membantu operasional server & pengembangan fitur baru di WhatsApp & Discord! ✨',
  '',
  'Pilih jenis dukungan yang ingin kamu lakukan melalui tautan resmi Saweria:',
  '👉 *Link Saweria:* ' + saweria.SAWERIA_LINK,
  '',
  '📌 *Kategori Layanan:*',
  '1. ☕ *Dukungan / Tip:* Kirim apresiasi bebas & pesan kustom.',
  '2. 💎 *Top Up Game:* Top up Mobile Legends, Free Fire, dll.',
  '3. 📦 *Toko / Merchandise:* Pembelian item & fitur digital.',
  '4. 🎁 *Wishlist:* Bantu penuhi target kebutuhan pengembangan bot.',
  '',
  '💳 *Metode Pembayaran:*',
  'QRIS, DANA, GoPay, OVO, ShopeePay, LinkAja.',
  '',
  '_Pesan transaksi akan otomatis dipublikasikan di grup/chat notifikasi ini!_',
].join('\n');

/** .donasi / .donate — kartu informasi + status target notifikasi chat ini. */
async function donasi(ctx) {
  const registered = saweria.getTargets().includes(saweria.normalizeJid(ctx.jid));
  const status = registered
    ? '✅ Chat ini sudah terdaftar sebagai target notifikasi.'
    : 'ℹ️ Chat ini belum jadi target notifikasi. Ketik *.set-donasi* untuk daftar.';
  return ctx.reply(DONASI_CARD + '\n\n' + status + '\n\n' + CREDIT);
}

/** .set-donasi — simpan JID chat sebagai penerima notifikasi otomatis. */
async function setDonasi(ctx) {
  // TOKEN: tolak PM/chat pribadi (@lid) — sandarkan notif di grup saja.
  const isDm = String(ctx.jid || '').endsWith('@lid');
  if (isDm) {
    return ctx.reply(
      'ℹ️ *Tidak bisa di-PM!*'
      + '\n\n'
      + 'Notifikasi transaksi Saweria hanya bisa ditampilkan di dalam GRUP.'
      + '\n\n'
      + 'Silakan ajak admin grup untuk mengetik *.set-donasi* di chat grup tersebut.'
      + '\n\n'
      + CREDIT
    );
  }

  const added = saweria.addTarget(ctx.jid);
  const total = saweria.getTargets().length;

  if (!added) {
    return ctx.reply(
      'ℹ️ *Sudah terdaftar.*'
      + '\n'
      + 'Chat ini sudah menerima notifikasi transaksi Saweria.'
      + '\n'
      + 'Total target: *' + total + '*\n\n'
      + CREDIT
    );
  }

  const kind = ctx.isGroup ? 'grup ini' : 'chat ini';
  return ctx.reply(
    '✅ *Notifikasi Saweria aktif!*'
    + '\n\n'
    + 'Setiap ada donasi / top up / pembelian toko / wishlist masuk, '
    + 'pesan otomatis akan dikirim ke ' + kind + '.'
    + '\n\n'
    + '📌 Kategori: donasi, top up, toko, wishlist'
    + '\n'
    + '🎯 Total target aktif: *' + total + '*\n\n'
    + '_Cabut kapan saja dengan .remove-donasi_'
    + '\n\n' + CREDIT
  );
}

/** .remove-donasi — hapus JID chat dari daftar penerima notifikasi. */
async function removeDonasi(ctx) {
  const removed = saweria.removeTarget(ctx.jid);

  if (!removed) {
    return ctx.reply(
      'ℹ️ Chat ini tidak terdaftar sebagai target notifikasi.'
      + '\n'
      + 'Ketik *.set-donasi* untuk mendaftar.'
    );
  }

  const kind = ctx.isGroup ? 'grup ini' : 'chat ini';
  return ctx.reply(
    '🗑️ *Notifikasi dibatalkan.*'
    + '\n\n'
    + kind + ' tidak lagi menerima pesan transaksi Saweria.'
    + '\n'
    + '🎯 Sisa target aktif: *' + saweria.getTargets().length + '*\n\n'
    + CREDIT
  );
}

module.exports = {
  donasi,
  donate: donasi,
  'set-donasi': setDonasi,
  'remove-donasi': removeDonasi,
};
