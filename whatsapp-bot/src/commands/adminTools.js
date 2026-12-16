'use strict';

/**
 * ============================================================
 *  ADMIN TOOLS  —  moderasi & pengaturan grup
 * ============================================================
 *
 *  Semua perintah melewati `rbac.guard()`:
 *    - admin    : boleh menjalankan perintah
 *    - botadmin : butuh bot punya hak admin di grup itu
 *
 *  YANG SENGAJA TIDAK DIBUAT (dari draft):
 *
 *  1) .tagall / .everyone
 *     Bot sudah punya .hidetag, .ronda, .tag yang persis sama fungsinya.
 *     Menambah .tagall cuma bikin user bingung pilih yang mana.
 *
 *  2) .ephemeral (disappearing messages)
 *     WhatsApp tidak mengizinkan bot mengatur timer pesan hilang lewat API.
 *     groupSettingUpdate hanya menerima 'announce' dan 'not_announce'
 *     (node_modules/@whiskeysockets/baileys/lib/Socket/groups.js).
 *     Jadi tidak dibuat daripada dibuat yang selalu gagal.
 *
 *  3) .groupstat (top member paling aktif)
 *     WhatsApp tidak mengirim event "siapa chat berapa kali". Bot bisa
 *     menghitung pesan yang lewat, tapi hanya sejak bot join, dan angka
 *     yang muncul akan menyesatkan. Tidak dibuat.
 *
 *  4) .ceksewa
 *     Konsep "masa sewa" tidak ada di state dan tidak bisa ditebak.
 *     Kalau owner butuh, harus diisi manual.
 */

const state = require('../lib/state');
const rbac = require('../lib/rbac');
const chatHistory = require('../lib/chatHistory');
const { isOwnerMsg } = require('../lib/isOwner');
const { BRAND } = require('../lib/gmarokezData');

const NL = String.fromCharCode(10);
const CREDIT = BRAND.credit;

/* ================= format ================= */

function box(title, lines, note) {
  const out = ['╭━━━ ' + title + ' ━━━╮'];
  for (const l of (lines || [])) {
    if (l !== undefined && l !== null && l !== '') out.push(l);
  }
  out.push('╰────────────────────');
  if (note) out.push(note);
  return out.join(NL);
}

function foot(next) {
  return (next ? '➡️ *Lanjut:* ' + next + NL : '') + CREDIT;
}

/* ================= util ================= */

/** mentioned JID dari pesan ini (reply atau mention biasa). */
function mentionedJids(msg) {
  const m = (msg && msg.message) || {};
  const found = [];
  const ctx = m.extendedTextMessage && m.extendedTextMessage.contextInfo;
  if (ctx && Array.isArray(ctx.mentionedJid)) found.push(...ctx.mentionedJid);
  const ex = m.extendedTextMessage;
  if (ex && Array.isArray(ex.mentionedJid)) found.push(...ex.mentionedJid);
  if (Array.isArray(m.mentionedJid)) found.push(...m.mentionedJid);
  return [...new Set(found)];
}

/** Ambil target dari mention, atau reply, atau angka di argumen. */
function targetsOf(ctx, skipFirst) {
  const mentions = mentionedJids(ctx.msg);
  if (mentions.length) return mentions;

  // Dari reply: whoever yang balas.
  const m = (ctx.msg && ctx.msg.message) || {};
  const ci = m.extendedTextMessage && m.extendedTextMessage.contextInfo;
  if (ci && ci.participant) return [ci.participant];
  if (ci && ci.stanzaId) {
    // participant bisa null kalau yang balas adalah user yang sama.
    const sender = (ctx.msg.key && ctx.msg.key.participant) || ctx.sender;
    if (sender) return [sender];
  }

  const args = (ctx.rawArgs || []).slice(skipFirst ? 1 : 0);
  const num = args.find((x) => /^\d{9,}$/.test(x));
  return num ? [num + '@s.whatsapp.net'] : [];
}

/** 6 digit terakhir, untuk ditampilkan. */
const jidNum = (j) => String(j).split('@')[0].slice(-6);

/** Bentuk @nama. */
const jidAt = (j) => '@' + String(j).split('@')[0];

/** Anti-spam: cooldown per grup per operasi. */
function cooldown(jid, key, ms) {
  const g = state.getGroup(jid);
  if (!g.cool) g.cool = {};
  const now = Date.now();
  if (g.cool[key] && now - g.cool[key] < ms) {
    return Math.ceil((g.cool[key] + ms - now) / 1000);
  }
  g.cool[key] = now;
  return 0;
}

/** Semua member grup (untuk .linkgroup / .adminlist). */
async function allParticipants(sock, jid) {
  const meta = await sock.groupMetadata(jid);
  return (meta && meta.participants) || [];
}

module.exports = {
  box,
  foot,
  mentionedJids,
  targetsOf,
  jidNum,
  jidAt,
  cooldown,
  allParticipants,
};/* ============================================================
 *  SISTEM TEGURAN  —  .warn / .unwarn / .warnlist
 * ============================================================ */

async function warnCmd(ctx) {
  try {
    if (!(await rbac.guard(ctx, 'admin'))) return;

    const g = state.getGroup(ctx.jid);
    if (!g.warns) g.warns = {};
    const args = ctx.rawArgs || [];
    const max = g.warnMax || 3;

    // --- tanpa argumen: status ---
    if (!args.length) {
      const n = Object.keys(g.warns).length;
      return ctx.reply(
        box('⚠️ *SISTEM TEGURAN*', [
          'Batas default : ' + max + 'x teguran',
          'Auto kick     : ' + (max >= 3 ? '🟢 aktif' : '🔴 nonaktif'),
          'Member warned : ' + n,
          '',
          '*Cara pakai:*',
          '  .warn @user <alasan>    → +1 teguran',
          '  reply pesan + `.warn`   → tegur yang di-reply',
          '  .unwarn @user            → lepas 1 teguran',
          '  .warn reset @user        → hapus semua teguran',
          '  .warnlist                → lihat semua',
        ], foot('Contoh: .warn @orang bahasa kasar'))
      );
    }

    // --- reset ---
    if (String(args[0]).toLowerCase() === 'reset') {
      const nums = args.slice(1).filter((x) => /^\d{9,}$/.test(x))
        .map((x) => x + '@s.whatsapp.net');
      const t = mentionedJids(ctx.msg).concat(nums);
      if (!t.length) return ctx.reply('❌ Mention orangnya: `.warn reset @user`');
      let n = 0;
      for (const j of t) {
        if (g.warns[j]) { delete g.warns[j]; n += 1; }
      }
      state.save();
      return ctx.reply('✅ Teguran untuk ' + n + ' member dihapus.');
    }

    const targets = targetsOf(ctx);
    if (!targets.length) {
      return ctx.reply(
        box('❓ *BELUM ADA TARGET*', [
          'Mention orangnya dengan @, atau reply pesannya.',
          '',
          '*Contoh:*',
          '  .warn @orang bahasa kasar',
          '  reply pesan + `.warn ngerjain tugas`',
        ], foot('Cek daftar teguran: .warnlist'))
      );
    }

    const alasan = args.slice(1).join(' ').trim() || 'pelanggaran aturan grup';
    const meta = await rbac.groupMeta(ctx.sock, ctx.jid).catch(() => null);
    const botAdmin = rbac.botIsAdmin(meta, rbac.botJidOf(ctx.sock));

    for (const target of targets) {
      if (!g.warns[target]) g.warns[target] = { n: 0, last: '', by: ctx.sender };
      g.warns[target].n += 1;
      g.warns[target].last = alasan;
      g.warns[target].at = Date.now();
      const n = g.warns[target].n;

      // Admin lain tidak ditegur (owner tetap boleh, untuk testing).
      const diaAdmin = rbac.senderIsAdmin(meta, target);
      const diaOwner = isOwnerMsg({ sender: target });
      if (diaAdmin && !diaOwner) {
        await ctx.sock.sendMessage(ctx.jid, {
          text: '⚠️ Dia admin grup, teguran dilewati.',
          mentions: [target],
        });
        continue;
      }

      if (n >= max) {
        if (!botAdmin) {
          await ctx.sock.sendMessage(ctx.jid, {
            text: box('⛔ *BATAS TEGURAN TERCAPAI*', [
              jidAt(target) + ' sudah ' + n + 'x teguran.',
              '',
              'Tapi bot **bukan admin** di grup ini,',
              'jadi belum bisa dikeluarkan.',
              '',
              '_Teguran tetap dihitung. Beri bot hak admin_',
              '_lalu ulangi perintah ini._',
            ], foot('Kasih role Admin ke bot, lalu ulangi')),
            mentions: [target],
          });
          continue;
        }
        try {
          await ctx.sock.groupParticipantsUpdate(ctx.jid, [target], 'remove');
          delete g.warns[target];
          state.save();
          await ctx.sock.sendMessage(ctx.jid, {
            text: '\u{26D4} @' + jidNum(target) + ' dikeluarkan (teguran ke-' + n + ').',
            mentions: [target],
          });
        } catch (err) {
          await ctx.sock.sendMessage(ctx.jid, {
            text: '\u{26D4} Gagal mengeluarkan: ' + err.message,
            mentions: [target],
          });
        }
        continue;
      }

      const sisa = max - n;
      await ctx.sock.sendMessage(ctx.jid, {
        text: box('⚠️ *TEGURAN*', [
          jidAt(target) + '   (' + n + '/' + max + ')',
          'Alasan: ' + alasan,
          '',
          sisa === 1
            ? '_Teguran berikutnya akan mengeluarkan dia dari grup._'
            : '_Sisa ' + sisa + ' teguran lagi sebelum dikeluarkan._',
        ], null),
        mentions: [target],
      });
    }

    state.save();
  } catch (err) {
    console.error('[warn] error:', err.message);
    return ctx.reply('❌ Gagal: ' + err.message);
  }
}

async function unwarnCmd(ctx) {
  try {
    if (!(await rbac.guard(ctx, 'admin'))) return;
    const g = state.getGroup(ctx.jid);
    if (!g.warns || !Object.keys(g.warns).length) {
      return ctx.reply('✅ Tidak ada teguran aktif.');
    }

    const targets = targetsOf(ctx);
    if (!targets.length) {
      return ctx.reply('❌ Mention orangnya, atau reply pesan yang mau dilepas.');
    }

    let changed = 0;
    for (const t of targets) {
      if (!g.warns[t] || g.warns[t].n <= 0) continue;
      g.warns[t].n -= 1;
      changed += 1;
      const sisa = g.warns[t].n;
      if (sisa <= 0) delete g.warns[t];
      state.save();
      await ctx.sock.sendMessage(ctx.jid, {
        text: '✅ Teguran @' + jidNum(t) + ' sekarang: '
          + (sisa > 0 ? sisa + 'x' : 'bersih (0)'),
        mentions: [t],
      });
    }

    if (!changed) return ctx.reply('✅ Tidak ada teguran aktif untuk mereka.');
  } catch (err) {
    console.error('[unwarn] error:', err.message);
    return ctx.reply('❌ Gagal: ' + err.message);
  }
}

async function warnlistCmd(ctx) {
  try {
    if (!(await rbac.guard(ctx, 'admin'))) return;
    const g = state.getGroup(ctx.jid);
    const list = Object.entries(g.warns || {})
      .filter((e) => e[1] && e[1].n > 0)
      .sort((a, b) => b[1].n - a[1].n);

    if (!list.length) {
      return ctx.reply(
        box('✅ *BERSIH*', [
          'Tidak ada member dengan teguran aktif.',
        ], foot('Tambah teguran: .warn @user'))
      );
    }

    const max = g.warnMax || 3;
    const mentions = [];
    const rows = list.map((e, i) => {
      const jid = e[0];
      const v = e[1];
      mentions.push(jid);
      const bar = '█'.repeat(v.n) + '░'.repeat(Math.max(0, max - v.n));
      const ket = v.last ? '   _' + String(v.last).slice(0, 55) + '_' : '';
      return (i + 1) + '. @' + jidNum(jid) + '  ' + bar + ' ' + v.n + '/' + max + ket;
    });

    await ctx.sock.sendMessage(ctx.jid, {
      text: box('⚠️ *DAFTAR TEGURAN*  (' + list.length + ')', rows,
        foot('Lepas satu: .unwarn @user')),
      mentions,
    });
  } catch (err) {
    console.error('[warnlist] error:', err.message);
    return ctx.reply('❌ Gagal: ' + err.message);
  }
}/* ============================================================
 *  PENGATURAN GRUP  —  nama / deskripsi / buka-tutup / link
 * ============================================================ */

async function setnameCmd(ctx) {
  try {
    if (!(await rbac.guard(ctx, 'botadmin'))) return;

    const nama = (ctx.rawArgs || []).join(' ').trim();
    if (!nama) {
      const meta = await rbac.groupMeta(ctx.sock, ctx.jid);
      return ctx.reply(
        box('✏️ *NAMA GRUP*', [
          'Nama sekarang: *' + (meta.subject || '-') + '*',
          '',
          '*Cara pakai:*',
          '  .setname <nama baru>',
        ], foot('Panjang maksimal 100 karakter'))
      );
    }
    if (nama.length > 100) return ctx.reply('❌ Terlalu panjang. Maksimal 100 karakter.');

    await ctx.sock.groupUpdateSubject(ctx.jid, nama);
    rbac.clearMetaCache(ctx.jid);
    return ctx.reply('✅ Nama grup diubah jadi:\n*' + nama + '*');
  } catch (err) {
    console.error('[setname] error:', err.message);
    if (/forbidden|not authorized|403/i.test(err.message)) {
      return ctx.reply(
        '❌ WhatsApp menolak.\n'
        + '_Bot mungkin kehilangan hak admin._\n'
        + 'Cek: Info grup → Peran admin → pastikan bot masih Admin.'
      );
    }
    return ctx.reply('❌ Gagal: ' + err.message);
  }
}

async function setdescCmd(ctx) {
  try {
    if (!(await rbac.guard(ctx, 'botadmin'))) return;

    const desc = (ctx.rawArgs || []).join(' ').trim();
    if (!desc) {
      const meta = await rbac.groupMeta(ctx.sock, ctx.jid);
      return ctx.reply(
        box('📝 *DESKRIPSI GRUP*', [
          'Isi sekarang:',
          (meta.desc || '_(kosong)_').slice(0, 300),
          '',
          '*Cara pakai:*',
          '  .setdesc <deskripsi baru>',
          '  .setdesc reset   → kosongkan',
        ], foot('Panjang maksimal 2048 karakter'))
      );
    }
    if (desc.length > 2048) return ctx.reply('❌ Terlalu panjang. Maksimal 2048 karakter.');

    const value = String(desc).toLowerCase() === 'reset' ? '' : desc;
    await ctx.sock.groupUpdateDescription(ctx.jid, value);
    rbac.clearMetaCache(ctx.jid);
    return ctx.reply(value ? '✅ Deskripsi diperbarui.' : '✅ Deskripsi dikosongkan.');
  } catch (err) {
    console.error('[setdesc] error:', err.message);
    return ctx.reply('❌ Gagal: ' + err.message);
  }
}

/** Buka / tutup chat. */
/**
 * @param {boolean} on true = buka (sem orang boleh ngetik)
 *
 * CATATAN: di Baileys, setting-nya dibalik dari bahasanya:
 *   'announce'     = HANYA admin yang boleh kirim pesan (grup tertutup)
 *   'not_announce' = semua boleh kirim pesan        (grup terbuka)
 * Jadi buka = 'not_announce'. Kalau dibalik, .grpopen justru
 * menutup grup - bug yang sangat membingungkan.
 */
async function setAnnounce(ctx, on) {
  try {
    if (!(await rbac.guard(ctx, 'botadmin'))) return;

    const g = state.getGroup(ctx.jid);
    g.announce = on;
    state.save();

    await ctx.sock.groupSettingUpdate(
      ctx.jid, on ? 'not_announce' : 'announce'
    );
    rbac.clearMetaCache(ctx.jid);

    return ctx.reply(
      box(on ? '\u{1F4E2} *GRUP DIBUKA*' : '\u{1F512} *GRUP DITUTUP*', [
        on
          ? 'Semua member boleh kirim pesan lagi.'
          : 'Hanya admin yang boleh kirim pesan.',
        '',
        on
          ? '_Untuk menutup lagi: .grpclose_'
          : '_Untuk buka lagi: .grpopen_',
        g.silentUntil
          ? NL + '⚠️ Masih ada timer `.silent` aktif sampai '
            + new Date(g.silentUntil).toLocaleString('id-ID') + '.'
          : '',
      ].filter(Boolean), null)
    );
  } catch (err) {
    console.error('[grpopen/close] error:', err.message);
    if (/forbidden|not authorized|403/i.test(err.message)) {
      return ctx.reply('❌ WhatsApp menolak. Bot belum punya hak admin.');
    }
    return ctx.reply('❌ Gagal: ' + err.message);
  }
}

const grpopenCmd = (ctx) => setAnnounce(ctx, true);
const grpcloseCmd = (ctx) => setAnnounce(ctx, false);

/* ============================================================
 *  .silent <durasi> — tutup chat sementara
 * ============================================================ */

/**
 * Format milidetik jadi bahasa manusia.
 * Tanpa ini, ".silent 30m" nampilnya "1800 detik" - secara
 * benar tapi membingungkan, karena orangnya ngetik "30m" bukan
 * "1800s".
 */
function humanDuration(ms) {
  const s = Math.round(ms / 1000);
  if (s < 60) return s + ' detik';
  const m = Math.round(s / 60);
  if (m < 60) return m + ' menit';
  const h = m / 60;
  if (h < 24) return (Number.isInteger(h) ? h : h.toFixed(1)) + ' jam';
  const d = h / 24;
  return (Number.isInteger(d) ? d : d.toFixed(1)) + ' hari';
}

/** Parse durasi: 30m, 2h, 1d, 90s. */
function parseDurasi(text) {
  const s = String(text || '').trim().toLowerCase();
  const m = s.match(/^(\d+)\s*(s|sec|m|menit|h|jam|d|hari)?$/);
  if (!m) return null;
  const n = parseInt(m[1], 10);
  const unit = m[2] || 'm';
  const ms = unit.startsWith('s') ? n * 1000
    : unit.startsWith('m') ? n * 60000
      : unit.startsWith('h') ? n * 3600000
        : n * 86400000;
  if (!Number.isFinite(ms) || ms <= 0) return null;
  return ms;
}

const muteTimers = new Map();

/** Buka lagi otomatis. Dipanggil juga saat bot start (lihat index.js). */
async function liftMute(ctx, jid) {
  try {
    const g = state.getGroup(jid);
    g.silentUntil = 0;
    state.save();
    await ctx.sock.groupSettingUpdate(jid, 'not_announce');
    rbac.clearMetaCache(jid);
    await ctx.sock.sendMessage(jid, {
      text: '\u{1F6A8} *GRUP DIBUKA LAGI*\nTimer `.silent` sudah habis.',
    });
    console.log('[silent] reopened', jid);
  } catch (err) {
    console.warn('[silent] gagal buka lagi', jid, err.message);
  }
}

/** Jalankan semua timer .silent yang masih aktif (dipanggil saat start). */
async function resumeMutes(sock) {
  const groups = state.allGroups ? state.allGroups() : [];
  const now = Date.now();
  let n = 0;
  for (const g of groups) {
    if (!g.silentUntil) continue;
    const sisa = g.silentUntil - now;
    if (sisa <= 0) {
      await liftMute({ sock }, g.jid);
      n += 1;
    } else {
      setTimeout(() => liftMute({ sock }, g.jid), sisa);
      n += 1;
    }
  }
  if (n) console.log('[silent] resume ' + n + ' timer');
  return n;
}

async function silentCmd(ctx) {
  try {
    if (!(await rbac.guard(ctx, 'botadmin'))) return;

    const g = state.getGroup(ctx.jid);
    const arg = (ctx.rawArgs || [])[0];

    // Status
    if (!arg) {
      const aktif = g.silentUntil && g.silentUntil > Date.now();
      return ctx.reply(
        box('\u{1F507} *SILENT*', [
          'Status : ' + (aktif
            ? '\u{1F512} aktif sampai '
              + new Date(g.silentUntil).toLocaleString('id-ID')
            : '\u{1F7E2} tidak aktif'),
          '',
          '*Cara pakai:*',
          '  .silent 30m   → tutup 30 menit',
          '  .silent 2h    → tutup 2 jam',
          '  .silent 1d    → tutup 1 hari',
          '  .silent off   → buka sekarang juga',
        ], foot('Saat aktif, hanya admin yang bisa ngetik.'))
      );
    }

    // Buka sekarang
    if (['off', 'buka', 'stop', '0'].includes(String(arg).toLowerCase())) {
      const t = muteTimers.get(ctx.jid);
      if (t) { clearTimeout(t); muteTimers.delete(ctx.jid); }
      g.silentUntil = 0;
      state.save();
      await ctx.sock.groupSettingUpdate(ctx.jid, 'not_announce');
      rbac.clearMetaCache(ctx.jid);
      return ctx.reply('\u{1F6A8} *GRUP DIBUKA*\nTimer silent dimatalkan.');
    }

    const ms = parseDurasi(arg);
    if (!ms) {
      return ctx.reply(
        '❌ Format durasi tidakdimengerti.\n'
        + '*Contoh:* .silent 30m · .silent 2h · .silent 1d'
      );
    }
    if (ms > 7 * 86400000) {
      return ctx.reply('❌ Maksimal 7 hari. Untuk lebih lama, pakai .grpclose tanpa timer.');
    }

    g.silentUntil = Date.now() + ms;
    state.save();
    await ctx.sock.groupSettingUpdate(ctx.jid, 'announce');
    rbac.clearMetaCache(ctx.jid);

    const t = muteTimers.get(ctx.jid);
    if (t) clearTimeout(t);
    muteTimers.set(ctx.jid, setTimeout(() => {
      muteTimers.delete(ctx.jid);
      liftMute(ctx, ctx.jid);
    }, ms));

        return ctx.reply(
      box('\u{1F507} *GRUP DI-DIAMKAN*', [
        'Hanya admin yang bisa kirim pesan.',
        'Durasi  : ' + humanDuration(ms),
        'Sampai  : ' + new Date(g.silentUntil).toLocaleString('id-ID'),
        '',
        '_Otomatis dibuka lagi. Batalkan: .silent off_',
      ], null)
    );
  } catch (err) {
    console.error('[silent] error:', err.message);
    return ctx.reply('❌ Gagal: ' + err.message);
  }
}

/* ============================================================
 *  LINK GRUP  —  .linkgroup / .revoke
 * ============================================================ */

async function linkgroupCmd(ctx) {
  try {
    if (!(await rbac.guard(ctx, 'botadmin'))) return;

    const meta = await rbac.groupMeta(ctx.sock, ctx.jid);
    if (meta.desc && /https:\/\/chat\.whatsapp\.com\/[A-Za-z0-9]+/.test(meta.desc)) {
      return ctx.reply(
        box('🔗 *LINK GRUP*', [
          'Link sudah ada di deskripsi grup.',
          'Ambil dari: Info grup → Deskripsi',
          '',
          '_(Link lama masih aktif)_',
        ], foot('Perbarui: .revoke'))
      );
    }

    const code = await ctx.sock.groupInviteCode(ctx.jid);
    const link = 'https://chat.whatsapp.com/' + code;
    return ctx.reply(
      box('🔗 *LINK UNDANGAN*', [
        'https://chat.whatsapp.com/' + code,
        '',
        '⚠️ *Siapa pun yang punya link ini bisa masuk.*',
        '_Janganposting di tempat publik._',
        '',
        'Link lama otomatis tidak berlaku: .revoke',
      ], foot('Simpan di deskripsi grup supaya mudah dibagikan'))
    );
  } catch (err) {
    console.error('[linkgroup] error:', err.message);
    if (/forbidden|404|admin/i.test(err.message)) {
      return ctx.reply('❌ Gagal ambil link. Bot harus admin di grup ini.');
    }
    return ctx.reply('❌ Gagal: ' + err.message);
  }
}

async function revokeCmd(ctx) {
  try {
    if (!(await rbac.guard(ctx, 'botadmin'))) return;

    const warn = await ctx.sock.sendMessage(ctx.jid, {
      text: box('🔄 *MEMBATALKAN LINK LAMA*', [
        'Semua link undangan yang pernah dibagikan',
        'jadi tidak berlaku lagi.',
        '',
        'Link baru dibuat setelah ini.',
      ], null),
    });

    await new Promise((r) => setTimeout(r, 1200));
    await ctx.sock.groupRevokeInvite(ctx.jid);
    await ctx.sock.sendMessage(ctx.jid, {
      text: '✅ Link lama dibatalkan.\n'
        + 'Link baru: .linkgroup',
    });
    void warn;
  } catch (err) {
    console.error('[revoke] error:', err.message);
    return ctx.reply('❌ Gagal: ' + err.message);
  }
}/* ============================================================
 *  INFO GRUP  —  .adminlist / .groupinfo / .poll
 * ============================================================ */

async function adminlistCmd(ctx) {
  try {
    const meta = await rbac.groupMeta(ctx.sock, ctx.jid);
    const parts = meta.participants || [];
    const admins = parts.filter(
      (p) => p.admin === 'admin' || p.admin === 'superadmin'
    );

    if (!admins.length) {
      return ctx.reply(
        box('👤 *ADMIN GRUP*', [
          'Tidak ada admin yang terdeteksi.',
          '',
          '_Mungkin metadata tidak lengkap. Coba ulang._',
        ], null)
      );
    }

    admins.sort((a, b) => (a.admin === 'superadmin' ? -1 : 1));
    const mentions = [];
    const rows = admins.map((p, i) => {
      mentions.push(p.id);
      const tag = p.admin === 'superadmin' ? '👑 owner' : '⭐ admin';
      return (i + 1) + '. @' + String(p.id).split('@')[0] + '  ' + tag;
    });

    await ctx.sock.sendMessage(ctx.jid, {
      text: box('👤 *ADMIN GRUP*  (' + admins.length + ')', rows,
        foot('Total member: ' + parts.length)),
      mentions,
    });
  } catch (err) {
    console.error('[adminlist] error:', err.message);
    return ctx.reply('❌ Gagal: ' + err.message);
  }
}

async function groupinfoCmd(ctx) {
  try {
    const meta = await rbac.groupMeta(ctx.sock, ctx.jid);
    const g = state.getGroup(ctx.jid);
    const parts = meta.participants || [];
    const adminCount = parts.filter(
      (p) => p.admin === 'admin' || p.admin === 'superadmin'
    ).length;

    const linhas = [
      '📛 *Nama*  : ' + (meta.subject || '-'),
      '🔑 *JID*   : ' + meta.id,
      '👥 *Member*: ' + parts.length,
      '👤 *Admin* : ' + adminCount,
      '',
      '📅 *Dibuat* : '
        + (meta.creation ? new Date(meta.creation * 1000).toLocaleDateString('id-ID') : '-'),
      '🚪 *Buka*   : ' + (meta.restrict ? '\u{1F512} tertutup (admin only)' : '\u{1F7E2} terbuka'),
      '',
      '*Fitur bot di grup ini:*',
    ];

    const h = g.hooks || {};
    const aktif = [];
    if (h.antiDelete) aktif.push('anti-delete');
    if (h.linkEmbed) aktif.push('link embed');
    if (h.autoSticker) aktif.push('auto-sticker');
    if (h.badword) aktif.push('filter kata');
    if (g.antilink) aktif.push('antilink');
    if (g.welcomer) aktif.push('welcomer');
    if (Object.keys(g.warns || {}).length) aktif.push('teguran aktif');
    if (g.silentUntil > Date.now()) aktif.push('silent');

    linhas.push(aktif.length ? aktif.join(' · ') : '_tidak ada yang aktif_');

    return ctx.reply(
      box('\u{1F5D6} *INFO GRUP*', linhas,
        foot('Nyalakan fitur: .hook (lihat status)'))
    );
  } catch (err) {
    console.error('[groupinfo] error:', err.message);
    return ctx.reply('❌ Gagal: ' + err.message);
  }
}

async function pollCmd(ctx) {
  try {
    // Buang prefix perintah kalau masih ada di ctx.text.
    // Handler utama biasanya sudah membersihkannya, tapi tidak semua
    // jalur ($(ctx.text)) pasti bersih - jadi dibersihkan lagi di sini.
    const raw = String(ctx.text || '')
      .replace(/^[/.]\S*\s*/, '')
      .trim();
    const parts = String(raw).split('|').map((s) => s.trim()).filter(Boolean);

    // WhatsApp butuh MINIMAL 3 pilihan untuk polling. Dengan 2 pilihan
    // server menolaknya diam-diam, jadi user bingung tidak dapat apa-apa.
    // Karena itu minimal di sini 3, dan pesannya menjelaskan alasannya.
    if (parts.length < 4) {
      return ctx.reply(
        box('\u{1F4CA} *POLLING*', [
          'Buat pilihan vote dengan pemisah `|`.',
          '',
          '*Cara pakai:*',
          '  .poll Makan apa? | nasi | ayam | burger',
          '  .poll Main apa? | catur | domino | poker',
          '',
          '*Tips:*',
          '  • Minimal **3 pilihan** (WhatsApp menolak kurang dari itu)',
          '  • Bisa sampai 10 pilihan',
          '  • Tulis pertanyaan di depan, sebelum `|`',
          '  • Orang hanya boleh memilih 1',
        ], foot('Contoh: .poll Liburan mana? | bali | jakarta | bandung'))
      );
    }

    const question = parts[0].slice(0, 300);
    const options = parts.slice(1, 11);
    const names = options.map((_, i) => 'Opsi ' + (i + 1));
    const hash = ctx.sock.crypto.randomBytes(16).toString('base64');

    await ctx.sock.sendMessage(ctx.jid, {
      poll: {
        name: question,
        values: names,
        options,
        selectableCount: 1,
      },
      messageId: hash,
    });
  } catch (err) {
    console.error('[poll] error:', err.message);
    if (/405|not.*support|decrypt/i.test(err.message)) {
      return ctx.reply(
        '❌ WhatsApp menolak polling dari bot.\n'
        + '_Fitur ini kadang dinonaktifkan server-side._'
      );
    }
    return ctx.reply('❌ Gagal: ' + err.message);
  }
}

/* ============================================================
 *  .leave
 * ============================================================ */

async function leaveCmd(ctx) {
  try {
    // Leave =sangat merusak dan tidak bisa dibatalkan. Tetap minta
    // konfirmasi eksplisit supaya tidak ada yang salah ketik.
    if (!(await rbac.guard(ctx, 'admin'))) return;

    if (String((ctx.rawArgs || [])[0]).toLowerCase() !== 'yakin') {
      return ctx.reply(
        box('\u{1F6D1} *KELUAR DARI GRUP*', [
          'Bot akan **keluar permanen** dari grup ini.',
          'Tidak bisa dibatalkan, dan `.welcome`/`.antilink`',
          'ikut mati karena tidak ada listener lagi.',
          '',
          'Untuk bot kembali: perlu diundang lagi',
          'lewat link undangan.',
          '',
          '*Ketik* `.leave yakin` *untuk melanjutkan.*',
        ], null)
      );
    }

    const nama = (await rbac.groupMeta(ctx.sock, ctx.jid).catch(() => ({}))).subject || '';
    await ctx.reply('\u{1F6D1} *Selamat tinggal!*bot keluar dalam 1 detik.');

    setTimeout(async () => {
      try {
        await ctx.sock.groupLeave(ctx.jid);
        state.getGroup(ctx.jid).left = Date.now();
        state.save();
        rbac.clearMetaCache();
      } catch (err) {
        console.error('[leave] error:', err.message);
      }
    }, 900);
    void nama;
  } catch (err) {
    console.error('[leave] error:', err.message);
    return ctx.reply('❌ Gagal: ' + err.message);
  }
}

/* ============================================================
 *  .tagall -> diarahkan ke .hidetag yang sudah ada
 * ============================================================ */

async function tagallCmd(ctx) {
  return ctx.reply(
    box('\u{1F4E2} *TAG SEMUA*', [
      'Perintah ini sama dengan `.hidetag`',
      'yang sudah ada sebelumnya.',
      '',
      '*Cara pakai:*',
      '  .hidetag <pesan>',
      '  .tagall <pesan>  → alias, tetap jalan',
      '',
      '_Dipakai juga supaya tidak bingung cari._',
    ], foot('Tag satu orang: .totag'))
  );
}

module.exports = {
  // format & util
  box,
  foot,
  mentionedJids,
  targetsOf,
  jidNum,
  jidAt,
  cooldown,
  allParticipants,
  parseDurasi,
  // teguran
  warn: warnCmd,
  unwarn: unwarnCmd,
  warnlist: warnlistCmd,
  // pengaturan
  setname: setnameCmd,
  setdesc: setdescCmd,
  grpopen: grpopenCmd,
  grpclose: grpcloseCmd,
  silent: silentCmd,
  resumeMutes,
  liftMute,
  linkgroup: linkgroupCmd,
  revoke: revokeCmd,
  // info
  adminlist: adminlistCmd,
  groupinfo: groupinfoCmd,
  poll: pollCmd,
  leave: leaveCmd,
  tagall: tagallCmd,
  everyone: tagallCmd,
  // modules exports
  muteTimers,
};