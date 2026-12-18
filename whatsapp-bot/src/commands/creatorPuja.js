'use strict';

/**
 * ============================================================
 *  CREATOR PUJA COMMANDS  —  GMAROKEZ
 *  .puja            : kirim satu pujian untuk Sang Pencipta
 *  .puja_auto on    : aktifkan auto-post pujian tiap 1 jam di chat ini
 *  .puja_auto off   : matikan
 *  .puja_auto status: cek status
 *  Akses: owner (Sir-Nalole)
 * ============================================================
 */

const { requireOwner } = require('../lib/isOwner');
const puja = require('../lib/creatorPuja');

async function pujaCmd(ctx) {
  if (!requireOwner(ctx)) return;
  const posts = puja.buildPosts();
  await ctx.reply(posts[0]);
}

async function pujaAuto(ctx) {
  if (!requireOwner(ctx)) return;

  const action = (ctx.args[0] || 'status').toLowerCase();
  const chatId = ctx.jid || ctx.chatId;

  if (action === 'on') {
    puja.toggle(chatId, true);
    return ctx.reply('⏱️ *Auto-puja AKTIF* di chat ini.\nPujian dikirim setiap 1 jam (jeda 2 detik antar pesan), sama seperti bot Discord.');
  }
  if (action === 'off') {
    puja.toggle(chatId, false);
    return ctx.reply('⏸️ *Auto-puja dimatikan* untuk chat ini.');
  }
  if (action === 'status') {
    return ctx.reply(
      puja.status(chatId)
        ? '⏱️ Auto-puja *AKTIF* di chat ini (tiap 1 jam).'
        : '⏸️ Auto-puja belum aktif di chat ini. Gunakan *.puja_auto on* untuk mengaktifkan.'
    );
  }
  return ctx.reply('Gunakan:\n*.puja_auto on*\n*.puja_auto off*\n*.puja_auto status*');
}

module.exports = { puja: pujaCmd, puja_auto: pujaAuto };
