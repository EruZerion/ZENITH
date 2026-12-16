'use strict';

/**
 * ============================================================
 *  GROUP TOOLS  —  .afk / .hidetag / .totag / .welcomer / .antilink
 * ============================================================
 *
 *  PURE UTILITY. State disimpan di `state.getGroup()` (sudah ada di
 *  codebase), jadi tidak ada database baru.
 *
 *  Yang butuh listener (dipasang di index.js):
 *    - .afk      : auto-un-AFK saat user bicara lagi
 *    - .antilink : hapus pesan link grup
 *    - .welcomer : pesan sambutan saat ada yang join/leave
 */

const state = require('../lib/state');
const { isOwnerMsg } = require('../lib/isOwner');
const { BRAND } = require('../lib/gmarokezData');

const CREDIT = BRAND.credit;

/* ============================================================
 *  AFK
 * ============================================================ */

const AFK_TTL_MS = 6 * 60 * 60 * 1000; // AFK expired setelah 6 jam

/**
 * Kunci AFK: gabungan sender + chat.
 *
 * Kenapa per-chat, bukan per-user?
 * Kalau AFK-nya global, user yang AFK di grup lalu buka chat pribadi
 * akan tetap terbaca AFK padahal sedang aktif. Dan Conversely:
 * mention di grup tidak boleh membalas kalau dia sedang AFK di PM.
 */
function afkKey(sender, chat) {
  return String(sender) + '|' + groupOf(chat);
}

/** Ambil status AFK (dan bersihkan kalau sudah kadaluwarsa). */
function getAfk(sender, chat) {
  const g = state.getGroup(groupOf(chat || sender));
  if (!g.afk) return null;
  const key = afkKey(sender, chat);
  const entry = g.afk[key];
  if (!entry) return null;
  if (entry.since && Date.now() - entry.since > AFK_TTL_MS) {
    delete g.afk[key];
    state.save();
    return null;
  }
  return entry;
}

/** Tetapkan status AFK. */
function setAfk(sender, chat, reason) {
  const g = state.getGroup(groupOf(chat || sender));
  if (!g.afk) g.afk = {};
  const key = afkKey(sender, chat || sender);
  g.afk[key] = {
    reason: String(reason || '').slice(0, 120),
    since: Date.now(),
  };
  state.save();
  return g.afk[key];
}

/** Hapus status AFK. */
function clearAfk(sender, chat) {
  const g = state.getGroup(groupOf(chat || sender));
  const key = afkKey(sender, chat || sender);
  if (g.afk && g.afk[key]) {
    delete g.afk[key];
    state.save();
    return true;
  }
  return false;
}

/**
 * JID grup tempat user AFK.
 * AFK bersifat per-chat: user bisa AFK di grup tapi aktif di PM.
 * Disimpan sebagai key `pm:<jid>` untuk chat pribadi.
 */
function groupOf(jid) {
  return String(jid || '').includes('@g.us') ? jid : 'pm:' + jid;
}

/** Format waktu relatif yang enak dibaca. */
function sinceText(ts) {
  const s = Math.floor((Date.now() - ts) / 1000);
  if (s < 60) return 'baru saja';
  if (s < 3600) return Math.floor(s / 60) + ' menit lalu';
  if (s < 86400) return Math.floor(s / 3600) + ' jam lalu';
  return Math.floor(s / 86400) + ' hari lalu';
}

async function afkCmd(ctx) {
  try {
    const reason = (ctx.rawArgs || []).join(' ').trim();
    if (!reason) {
      const now = getAfk(ctx.sender, ctx.jid);
      if (now) {
        return ctx.reply(
          '\u{1F4A4} Kamu masih AFK.\n'
          + 'Alasan: _' + now.reason + '_\n'
          + 'Sejak : ' + sinceText(now.since)
        );
      }
      return ctx.reply(
        '\u{1F4A4} *Away From Keyboard*\n\n'
        + 'Format: `.afk <alasan>`\n'
        + 'Contoh: `.afk lagi ke worship`\n\n'
        + '_Kalau ada yang nge-tag, bot akan jawab otomatis._'
      );
    }

    setAfk(ctx.sender, ctx.jid, reason);
    return ctx.reply(
      '\u{1F4A4} *AFK aktif.*\n'
      + 'Alasan: _' + reason + '_\n'
      + 'Kirim pesan apa pun untuk otomatishapus AFK.'
    );
  } catch (err) {
    console.error('[afk] error:', err.message);
    return ctx.reply('❌ Gagal set AFK: ' + err.message);
  }
}

/* ============================================================
 *  HIDETAG / TOTAG
 * ============================================================ */

/** Ambil semua JID anggota grup. */
async function allMemberJids(sock, jid) {
  const meta = await sock.groupMetadata(jid);
  return (meta.participants || []).map((p) => p.id).filter(Boolean);
}

async function hidetagCmd(ctx) {
  try {
    if (!ctx.isGroup) return ctx.reply('⚠️ Hanya bisa di grup.');

    let text = (ctx.rawArgs || []).join(' ').trim();

    // Kalau reply, pakai teks pesan yang di-reply.
    if (!text) {
      const m = (ctx.msg && ctx.msg.message) || {};
      const info = m.extendedTextMessage && m.extendedTextMessage.contextInfo;
      const q = info && info.quotedMessage;
      if (q) {
        text = q.conversation
          || (q.extendedTextMessage && q.extendedTextMessage.text)
          || (q.imageMessage && q.imageMessage.caption)
          || '';
      }
    }

    text = text || 'Pesan dari admin untuk semua anggota.';

    if (!ctx.sock || !ctx.sock.sendMessage) {
      return ctx.reply('❌ Socket tidak tersedia.');
    }

    const members = await allMemberJids(ctx.sock, ctx.jid);
    if (!members.length) return ctx.reply('❌ Gagal membaca anggota grup.');

    await ctx.sock.sendMessage(ctx.jid, { text, mentions: members });
    return undefined;
  } catch (err) {
    console.error('[hidetag] error:', err.message);
    return ctx.reply('❌ Gagal tag semua: ' + err.message);
  }
}

/** Alias: tag tapi hanya untuk sebagian (nama yang mengandung kata). */
async function totagCmd(ctx) {
  try {
    if (!ctx.isGroup) return ctx.reply('⚠️ Hanya bisa di grup.');

    const m = (ctx.msg && ctx.msg.message) || {};
    const info = m.extendedTextMessage && m.extendedTextMessage.contextInfo;
    const jids = (info && info.mentionedJid) || [];

    if (!jids.length) {
      return ctx.reply(
        '\u{1F3E0} *Tag Sebagian*\n\n'
        + 'Reply pesan + mention orangnya, lalu kirim `.totag`\n'
        + '_Alias dari `.hidetag` tapi hanya untuk yang di-mention._'
      );
    }

    const text = (ctx.rawArgs || []).join(' ').trim()
      || (info && info.quotedMessage && info.quotedMessage.conversation)
      || 'Tag untuk kamu!';

    if (!ctx.sock || !ctx.sock.sendMessage) {
      return ctx.reply('❌ Socket tidak tersedia.');
    }

    await ctx.sock.sendMessage(ctx.jid, { text, mentions: jids });
    return undefined;
  } catch (err) {
    console.error('[totag] error:', err.message);
    return ctx.reply('❌ Gagal tag: ' + err.message);
  }
}

module.exports = {
  afk: afkCmd,
  hidetag: hidetagCmd,
  tag: hidetagCmd,
  totag: totagCmd,
  allMemberJids,
  // internals untuk test + dipakai index.js
  _getAfk: getAfk,
  _getAfkKey: getAfk,
  _setAfkKey: setAfk,
  _clearAfkKey: clearAfk,
  _afkKey: afkKey,
  _setAfk: setAfk,
  _clearAfk: clearAfk,
  _groupOf: groupOf,
  _sinceText: sinceText,
  _AFK_TTL_MS: AFK_TTL_MS,
};