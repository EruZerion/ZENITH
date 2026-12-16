'use strict';

/**
 * ============================================================
 *  GROUP GUARD  —  .welcomer / .antilink
 * ============================================================
 *
 *  Dua fitur ini butuh listener di index.js (bukan command murni),
 *  karena keduanya bereaksi pada EVENT, bukan perintah:
 *    - .welcomer : group-participants.update
 *    - .antilink : messages.upsert
 *
 *  State disimpan di `state.getGroup()`, jadi tidak ada database baru.
 */

const state = require('../lib/state');
const { isOwnerMsg } = require('../lib/isOwner');

/* ============================================================
 *  .welcomer
 * ============================================================ */

async function welcomerCmd(ctx) {
  try {
    if (!ctx.isGroup) return ctx.reply('⚠️ Hanya bisa di grup.');

    const g = state.getGroup(ctx.jid);
    const args = (ctx.rawArgs || []).map((a) => String(a).toLowerCase());

    // Status
    if (!args.length) {
      return ctx.reply(
        '\u{1F44B} *Welcomer & Goodbye*\n\n'
        + 'Status     : ' + (g.welcomer ? '🟢 aktif' : '🔴 mati') + '\n'
        + 'Sapaan     : ' + (g.welcomerOn ? '🟢 aktif' : '🔴 mati') + '\n'
        + 'Perpisahan : ' + (g.welcomerBye ? '🟢 aktif' : '🔴 mati') + '\n\n'
        + 'Format:\n'
        + '• `.welcomer on` / `.welcomer off`\n'
        + '• `.welcomer sapa <teks>` (pakai @nama)\n'
        + '• `.welcoder bye <teks>` (pakai @nama)\n'
        + '• `.welcoder reset`'
      );
    }

    const sub = args[0];

    if (sub === 'on' || sub === 'aktif') {
      g.welcomer = true;
      state.save();
      return ctx.reply('🟢 *Welcomer aktif.*\n_JOIN & LEAVE akan dibalas._');
    }
    if (sub === 'off' || sub === 'mati') {
      g.welcomer = false;
      state.save();
      return ctx.reply('🔕 *Welcomer dimatikan.*');
    }
    if (sub === 'sapa' || sub === 'welcome') {
      const text = (ctx.rawArgs || []).slice(1).join(' ').trim();
      if (!text) return ctx.reply('❌ Tulis teksnya. Contoh: `.welcoder sapa Halo @nama!`');
      g.welcomerOn = text.slice(0, 300);
      g.welcomer = true;
      state.save();
      return ctx.reply('✅ *Sapaan disetel.*\n' + '_Pakai @nama untuk menyebut nama._');
    }
    if (sub === 'bye' || sub === 'goodbye') {
      const text = (ctx.rawArgs || []).slice(1).join(' ').trim();
      if (!text) return ctx.reply('❌ Tulis teksnya. Contoh: `.welcoder bye Sampai jumpa @nama`');
      g.welcomerBye = text.slice(0, 300);
      g.welcomer = true;
      state.save();
      return ctx.reply('✅ *Perpisahan disetel.*\n' + '_Pakai @nama untuk menyebut nama._');
    }
    if (sub === 'reset') {
      delete g.welcomerOn;
      delete g.welcomerBye;
      state.save();
      return ctx.reply('🗑️ *Teks sapaan & perpisahan direset.*');
    }

    return ctx.reply('❌ Format salah. Lihat `.welcomer` tanpa argumen.');
  } catch (err) {
    console.error('[welcomer] error:', err.message);
    return ctx.reply('❌ Gagal: ' + err.message);
  }
}

/**
 * Dipanggil dari listener group-participants.update.
 * @param {object} sock
 * @param {object} ev  { id, action, participants }
 */
async function handleParticipantUpdate(sock, ev) {
  try {
    if (!ev || !ev.id || !ev.action || !ev.participants || !ev.participants.length) return;

    const g = state.getGroup(ev.id);
    if (!g.welcomer) return;

    const join = ev.action === 'add';
    const leave = ev.action === 'remove';
    if (!join && !leave) return;

    const template = join ? g.welcomerOn : g.welcomerBye;
    if (!template) return;

    for (const p of ev.participants) {
      const number = String(p).split('@')[0];
      const text = template.replace(/@nama|@user|@member/gi, '@' + number);
      await sock.sendMessage(ev.id, { text, mentions: [p] });
    }
  } catch (err) {
    console.warn('[welcomer] gagal kirim:', err.message);
  }
}

/* ============================================================
 *  .antilink
 * ============================================================ */

/**
 * Pola link grup WhatsApp.
 */
const LINK_PATTERNS = [
  /chat\.whatsapp\.com\/[A-Za-z0-9+/=_-]{10,}/i,
  /wa\.me\/(?!\d{7,15}\b)[A-Za-z0-9]{15,}/i,   // invite, bukan nomor telepon biasa
  /\bgroup\.whatsapp\.com\/[^\s]+/i,
];

/** Deteksi apakah teks mengandung link grup. */
function hasGroupLink(text) {
  const t = String(text || '');
  return LINK_PATTERNS.some((re) => re.test(t));
}

async function antilinkCmd(ctx) {
  try {
    if (!ctx.isGroup) return ctx.reply('⚠️ Hanya bisa di grup.');

    const g = state.getGroup(ctx.jid);
    const args = (ctx.rawArgs || []).map((a) => String(a).toLowerCase());
    const sub = args[0];

    if (!sub || sub === 'status') {
      return ctx.reply(
        '\u{1F6E1} *Anti Link Grup*\n\n'
        + 'Status  : ' + (g.antilink ? '🟢 aktif' : '🔴 mati') + '\n'
        + 'Batas   : ' + (g.antilinkMax || 3) + ' teguran lalu kick\n'
        + 'Di-exempt: admin & owner bot\n\n'
        + 'Format:\n'
        + '• `.antilink on` / `.antilink off`\n'
        + '• `.antilink set <jumlah>`'
      );
    }

    if (sub === 'on' || sub === 'aktif') {
      g.antilink = true;
      if (!g.antilinkCount) g.antilinkCount = {};
      state.save();
      return ctx.reply(
        '🟢 *Anti link aktif.*\n'
        + 'Link grup dari member akan dihapus + diberi teguran.\n'
        + 'Admin & owner bot?_dikecualikan.'
      );
    }
    if (sub === 'off' || sub === 'mati') {
      g.antilink = false;
      state.save();
      return ctx.reply('🔕 *Anti link dimatikan.*');
    }
    if (sub === 'set') {
      const n = parseInt(args[1], 10);
      if (!Number.isFinite(n) || n < 1 || n > 10) {
        return ctx.reply('❌ Jumlah harus antara 1 sampai 10.');
      }
      g.antilinkMax = n;
      state.save();
      return ctx.reply('✅ Batas teguran disetel: *' + n + '×* lalu kick.');
    }

    return ctx.reply('❌ Format salah. Lihat `.antilink` tanpa argumen.');
  } catch (err) {
    console.error('[antilink] error:', err.message);
    return ctx.reply('❌ Gagal: ' + err.message);
  }
}

/** Cek admin grup. Return true kalau user adalah admin. */
async function isGroupAdmin(sock, jid, userJid) {
  try {
    const meta = await sock.groupMetadata(jid);
    const target = String(userJid).split('@')[0];
    const p = (meta.participants || []).find(
      (x) => String(x.id).split('@')[0] === target
    );
    return Boolean(p && (p.admin === 'admin' || p.admin === 'superadmin'));
  } catch (_) {
    return false;
  }
}

/**
 * Dipanggil dari listener messages.upsert.
 *
 * Catatan jujur soal delete: WhatsApp hanya mengizinkan bot menghapus
 * pesan orang lain kalau bot punya hak admin di grup itu. Kalau tidak,
 * `delete` gagal. Kita tetap kirim teguran, dan memberi tahu kalau
 * pesan tidak bisa dihapus — bukan diam-diamberhasil.
 */
async function handleMessage(sock, msg) {
  try {
    const jid = msg.key && msg.key.remoteJid;
    if (!jid || !String(jid).endsWith('@g.us')) return;
    if (msg.key.fromMe) return;

    const g = state.getGroup(jid);
    if (!g.antilink) return;

    const sender = msg.key.participant;
    if (!sender) return;

    // Owner bot & admin dibebaskan.
    if (isOwnerMsg({ sender })) return;
    if (await isGroupAdmin(sock, jid, sender)) return;

    const m = msg.message || {};
    const text = m.conversation
      || (m.extendedTextMessage && m.extendedTextMessage.text)
      || (m.imageMessage && m.imageMessage.caption)
      || '';
    if (!hasGroupLink(text)) return;

    // Hitung teguran.
    if (!g.antilinkCount) g.antilinkCount = {};
    const n = (g.antilinkCount[sender] || 0) + 1;
    g.antilinkCount[sender] = n;
    state.save();

    const max = g.antilinkMax || 3;

    // Coba hapus pesan.
    let deleted = false;
    try {
      await sock.sendMessage(jid, { delete: msg.key });
      deleted = true;
    } catch (_) {
      // Bot tidak punya hak admin -> pesan tetap terlihat.
    }

    if (n >= max) {
      // Kick.
      try {
        await sock.groupParticipantsUpdate(jid, [sender], 'remove');
        await sock.sendMessage(jid, {
          text: '⛔ *' + String(sender).split('@')[0] + '* dikeluarkan karena'
            + ' mengirim link grup ' + n + '×.',
        });
        delete g.antilinkCount[sender];
        state.save();
      } catch (err) {
        await sock.sendMessage(jid, {
          text: '⚠️ Gagal kick *' + String(sender).split('@')[0] + '* — bot bukan admin.',
        });
      }
      return;
    }

    await sock.sendMessage(jid, {
      text: '⚠️ *Link grup dilarang di sini.*\n'
        + '@' + String(sender).split('@')[0] + ' (' + n + '/' + max + ')'
        + (deleted ? '\n_Pesan kamu sudah dihapus._' : '\n_Pesan tidak bisa dihapus (bot bukan admin)._'),
      mentions: [sender],
    });
  } catch (err) {
    console.warn('[antilink] error:', err.message);
  }
}

module.exports = {
  welcomer: welcomerCmd,
  welcome: welcomerCmd,
  antilink: antilinkCmd,
  handleParticipantUpdate,
  handleMessage: handleMessage,
  hasGroupLink,
  isGroupAdmin,
  LINK_PATTERNS,
};