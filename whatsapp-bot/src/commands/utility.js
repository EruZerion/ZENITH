'use strict';

/**
 * ============================================================
 *  GROUP INTERACTION & UTILITY  —  GMAROKEZ
 * ============================================================
 *
 *  Fitur:
 *    .sound / .listsound  — kirim voice note dari generator WAV bawaan
 *    .gossip <@t> <pesan>  — pesan anonim ke grup (dipakai dari PM)
 *    .mabar / .join       — lobby mabar dengan slot
 *    .splitbill           — hitung patungan nongkrong
 *    .qc                  — ubah reply chat jadi gambar quote
 *    .piket               — jadwal piket per hari
 *
 *  Semua fitur ini PURE UTILITY: tidak memakai koin/poin/RPG.
 *  Penyimpanan hanya di `state.getGroup()` (struktur grup yang sudah ada
 *  di codebase), tidak ada database currency baru.
 */

const fs = require('fs');
const path = require('path');

const state = require('../lib/state');
const quote = require('../lib/quote');
const scheduler = require('../lib/scheduler');
const { num } = require('../lib/format');
const { BRAND } = require('../lib/gmarokezData');

const CREDIT = BRAND.credit;
const SOUND_DIR = path.join(__dirname, '..', '..', 'assets', 'sound');
const SOUND_MANIFEST = path.join(SOUND_DIR, 'list.json');

const HARI = ['minggu', 'senin', 'selasa', 'rabu', 'kamis', 'jumat', 'sabtu'];
const EMOJI_SLOT = ['1️⃣', '2️⃣', '3️⃣', '4️⃣', '5️⃣', '6️⃣', '7️⃣', '8️⃣', '9️⃣', '🔟'];

/* ============================================================
 *  SOUNDBOARD
 * ============================================================ */

let _soundCache = null;

function readSounds() {
  if (_soundCache) return _soundCache;
  try {
    if (!fs.existsSync(SOUND_MANIFEST)) return (_soundCache = []);
    const parsed = JSON.parse(fs.readFileSync(SOUND_MANIFEST, 'utf8'));
    _soundCache = Array.isArray(parsed.sounds) ? parsed.sounds : [];
  } catch (err) {
    console.error('[sound] list.json rusak:', err.message);
    _soundCache = [];
  }
  return _soundCache;
}

function clearSoundCache() {
  _soundCache = null;
}

/** "Suara Dangdut" -> "dangdut" */
function slugify(name) {
  return String(name || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/suara\s+/g, '')
    .replace(/[^a-z0-9]+/g, '')
    .trim();
}

async function soundCmd(ctx) {
  try {
    const raw = (ctx.rawArgs || []).join(' ').trim();
    const sounds = readSounds();

    if (!sounds.length) {
      return ctx.reply(
        '🔇 *Belum ada sound.*\n' +
          'Jalankan sekali: `node scripts/gen-sounds.js`\n' +
          'Lalu `.listsound` untuk melihat daftarnya.'
      );
    }

    if (!raw) {
      const list = sounds
        .slice(0, 10)
        .map((s) => `• ${s.emoji || '🔊'} *${s.key}* — ${s.label}`)
        .join('\n');
      const more = sounds.length > 10
        ? `... dan ${sounds.length - 10} lainnya\n\n`
        : '';
      return ctx.reply(
        '🎵 *SOUNDBOARD*\n\n' + list + '\n\n' + more +
          'Pakai: `.sound <nama>`\nContoh: `.sound dangdut`'
      );
    }

    const key = slugify(raw);
    const found = sounds.find((s) => s.key === key);
    if (!found) {
      return ctx.reply(
        `❌ Sound \`${raw}\` tidak ada.\n` +
          'Tersedia: ' + sounds.map((s) => `\`${s.key}\``).join(', ')
      );
    }

    const file = path.join(SOUND_DIR, found.file);
    if (!fs.existsSync(file)) {
      return ctx.reply(
        `❌ File \`${found.file}\` hilang. Jalankan \`node scripts/gen-sounds.js\`.`
      );
    }

    const buf = fs.readFileSync(file);
    if (!ctx.sock || !ctx.sock.sendMessage) {
      return ctx.reply('❌ Socket tidak tersedia, tidak bisa kirim audio.');
    }

    // Kirim sebagai Voice Note (ptt: true) supaya bisa diputar inline.
    await ctx.sock.sendMessage(ctx.jid, {
      audio: buf,
      mimetype: 'audio/mp4',
      ptt: true,
    });
    return undefined;
  } catch (err) {
    console.error('[sound] error:', err.message);
    return ctx.reply(`❌ Gagal kirim sound: ${err.message}`);
  }
}

const listsoundCmd = (ctx) => soundCmd(ctx);

/* ============================================================
 *  GOSSIP (anonim)
 * ============================================================ */

async function gossipCmd(ctx) {
  try {
    if (ctx.isGroup) {
      return ctx.reply(
        '🕵️ *Gossip harus dari PM!*\n' +
          'Supaya pengirimnya anonymous.\n' +
          'Chat bot ini dulu, lalu kirim ulang di PM.'
      );
    }

    // Grup tujuan disimpan di user (lastGroup), BUKAN di grup PM —
    // karena key grup PM berbeda dari key grup tujuan.
    const u = state.getUser(ctx.sender);
    let targetGroup = (u.lastGroup || '').trim();
    if (targetGroup) {
      // Validasi: grup tujuan masih punya flag gossipset.
      const tg = state.getGroup(targetGroup);
      if (!tg.gossipGroup) targetGroup = '';
    }

    if (!targetGroup) {
      return ctx.reply(
        '🤔 *Belum tahu mau kirim ke grup mana.*\n' +
          'Cara set: chat bot di grup tujuan, kirim `.gossipset`.\n' +
          'Setelah itu `.gossip @orang pesan` dari sini.'
      );
    }

    const raw = (ctx.rawArgs || []).join(' ').trim();
    if (!raw) {
      return ctx.reply(
        '📨 *Cara pakai*: `.gossip @target <pesan>`\n' +
          'Contoh: `.gossip @6281234567890 jam berapa mabar?`\n' +
          '_Grup tujuan: ' + targetGroup.split('@')[0] + '_'
      );
    }

    const match = raw.match(/^@(\S+)\s+([\s\S]+)$/);
    if (!match) {
      return ctx.reply(
        '❌ Format salah.\nContoh: `.gossip @6281234567890 ini pesanRahasia`'
      );
    }

    const target = match[1].trim();
    const message = match[2].trim();

    if (!message) return ctx.reply('❌ Pesannya kosong.');
    if (message.length > 800) {
      return ctx.reply('❌ Pesan terlalu panjang (maks 800 karakter).');
    }
    if (!ctx.sock || !ctx.sock.sendMessage) {
      return ctx.reply('❌ Socket tidak tersedia.');
    }

    const bare = target.split('@')[0];
    const mentionJid = target.includes('@') ? target : `${bare}@s.whatsapp.net`;

    // Kalau pushName-nya ada di database user, pakai itu (lebih ramah).
    let mentionText = `@${bare}`;
    const db = state.db || {};
    const known = db.users && db.users[bare];
    if (known && known.name && known.name !== 'Pemain') {
      mentionText = '@' + known.name;
    }

    const text =
      '🕵️ *SESEORANG MENGIRIM PESAN RAHASIA*\n\n' +
      `${mentionText}: ${message}\n\n` +
      '_Pengirim tetap anonim._';

    // mentions: WA hanya menyorot orang yang disebut di teks.
    await ctx.sock.sendMessage(targetGroup, { text, mentions: [mentionJid] });

    return ctx.reply(
      '✅ *Terkirim secara anonim!*\n' +
        `_Grup: ${targetGroup.split('@')[0]}_\n_Nama kamu tidak ikut._`
    );
  } catch (err) {
    console.error('[gossip] error:', err.message);
    return ctx.reply(`❌ Gagal kirim: ${err.message}`);
  }
}

async function gossipsetCmd(ctx) {
  try {
    if (!ctx.isGroup) return ctx.reply('❌ Jalankan dari dalam grup tujuan.');

    const g = state.getGroup(ctx.jid);
    g.gossipGroup = ctx.jid;
    state.save();

    const u = state.getUser(ctx.sender);
    u.lastGroup = ctx.jid;
    state.save();

    return ctx.reply(
      '🕵️ *Tujuan gossip diset!*\n' +
        'Sekarang `.gossip @orang pesan` bisa dipakai dari PM.\n' +
        '_Pengirim tetap anonymous._'
    );
  } catch (err) {
    console.error('[gossipset] error:', err.message);
    return ctx.reply(`❌ Error: ${err.message}`);
  }
}

/* ============================================================
 *  MABAR LOBBY
 * ============================================================ */

const LOBBY_TTL_MS = 4 * 60 * 60 * 1000; // 4 jam
const MAX_SLOTS = 10;

const lobbyKey = (jid) => 'mabar:' + jid;

/**
 * Ambil lobby aktif dari grup.
 * CATATAN: `state.getSession()` sudah mengembalikan `.data` langsung
 * (bukan objek {data, exp}), jadi jangan dibungkus lagi.
 */
function getLobby(jid) {
  return state.getSession(lobbyKey(jid)) || null;
}

function slotEmoji(i) {
  return EMOJI_SLOT[i] || `${i + 1}.`;
}

function lobbyBoard(lobby) {
  return lobby.slots
    .map((n, i) => (n ? `${slotEmoji(i)} ${n}` : `${slotEmoji(i)} _kosong_`))
    .join('\n');
}

async function mabarCmd(ctx) {
  try {
    if (!ctx.isGroup) return ctx.reply('🎮 *Mabar cuma buat di grup.*');

    const args = ctx.rawArgs || [];
    if (!args.length) {
      return ctx.reply(
        '🎮 *Cara pakai*: `.mabar <game> <slot>`\n' +
          'Contoh: `.mabar MH Wilds 4`\n' +
          'Lalu member lain ketik `.join`.\n' +
          '_Bot akan mention semua saat slot penuh._'
      );
    }

    // Argumen terakhir boleh angka = jumlah slot.
    // Sisanya digabung sebagai nama game (supaya "MH Wilds" utuh).
    let slots = 4;
    let gameParts = args.slice();
    const last = gameParts[gameParts.length - 1];
    if (/^\d+$/.test(last)) {
      slots = Math.max(2, Math.min(MAX_SLOTS, parseInt(last, 10)));
      gameParts = gameParts.slice(0, -1);
    }

    const game = gameParts.join(' ').trim();
    if (!game) {
      return ctx.reply('❌ Nama game belum diisi.\nContoh: `.mabar ML 4`');
    }

    const existing = getLobby(ctx.jid);
    if (existing) {
      const filled = existing.slots.filter(Boolean).length;
      return ctx.reply(
        '⚠️ *Sudah ada lobby aktif!*\n' +
          `Game : ${existing.game}\n` +
          `Slot : ${filled}/${existing.slots.length}\n\n` +
          lobbyBoard(existing) +
          '\n\nKetik `.join` untuk ikut, `.mabarstop` untuk bubarkan.'
      );
    }

    const creator = ctx.name || 'Anonim';
    const arr = new Array(slots).fill('');
    arr[0] = creator;

    const lobby = {
      game: String(game).slice(0, 40),
      owner: creator,
      ownerJid: ctx.sender,
      slots: arr,
      createdAt: Date.now(),
    };

    state.setSession(lobbyKey(ctx.jid), lobby, LOBBY_TTL_MS);

    const slotBar = Array.from({ length: slots }, (_, i) => slotEmoji(i)).join(' ');

    return ctx.reply(
      '🎮 *LOBBY MABAR DIBUKA!*\n\n' +
        `Game : *${lobby.game}*\n` +
        `Slot : ${slotBar}\n\n` +
        `${slotEmoji(0)} ${creator}\n\n` +
        '_Ketik `.join` untuk ambil slot. 1 orang = 1 slot._'
    );
  } catch (err) {
    console.error('[mabar] error:', err.message);
    return ctx.reply(`❌ Gagal buat lobby: ${err.message}`);
  }
}

async function joinCmd(ctx) {
  try {
    if (!ctx.isGroup) return ctx.reply('🎮 *Join cuma buat di grup.*');

    const lobby = getLobby(ctx.jid);
    if (!lobby) {
      return ctx.reply(
        '❌ *Belum ada lobby aktif.*\nBuka dengan `.mabar <game> <slot>`'
      );
    }

    const me = ctx.name || 'Anonim';
    if (lobby.slots.includes(me)) {
      return ctx.reply('ℹ️ *Kamu sudah ada di lobby.* Maksimal 1 slot per orang.');
    }

    const emptyIdx = lobby.slots.indexOf('');
    if (emptyIdx === -1) {
      return announceFull(ctx, lobby);
    }

    lobby.slots[emptyIdx] = me;
    state.patchSession(lobbyKey(ctx.jid), lobby);

    const filled = lobby.slots.filter(Boolean).length;
    const total = lobby.slots.length;

    if (filled >= total) {
      return announceFull(ctx, lobby);
    }

    return ctx.reply(
      `✅ *Masuk slot ${emptyIdx + 1}!*\n\n` +
        `*${lobby.game}* (${filled}/${total})\n\n${lobbyBoard(lobby)}`
    );
  } catch (err) {
    console.error('[join] error:', err.message);
    return ctx.reply(`❌ Gagal join: ${err.message}`);
  }
}

/** Lobby penuh: tampilkan board + mention owner & pengirim. */
async function announceFull(ctx, lobby) {
  const filled = lobby.slots.filter(Boolean).length;
  const total = lobby.slots.length;

  const mentions = [];
  if (lobby.ownerJid) mentions.push(lobby.ownerJid);
  if (ctx.sender && !mentions.includes(ctx.sender)) mentions.push(ctx.sender);

  const text =
    '🔔 *LOBBY PENUH — SIAP MABAR!*\n\n' +
    `🎮 Game : *${lobby.game}*\n` +
    `👥 Slot : ${filled}/${total}\n\n${lobbyBoard(lobby)}\n\n` +
    '_Ketik `.join` lagi kalau mau slot tambahan._';

  if (ctx.sock && ctx.sock.sendMessage) {
    await ctx.sock.sendMessage(ctx.jid, { text, mentions });
    return undefined;
  }
  return ctx.reply(text);
}

async function mabarstopCmd(ctx) {
  try {
    if (!ctx.isGroup) return ctx.reply('🎮 *Mabarstop cuma buat di grup.*');

    const lobby = getLobby(ctx.jid);
    if (!lobby) return ctx.reply('❌ Tidak ada lobby aktif.');

    const isOwner =
      lobby.ownerJid === ctx.sender ||
      (lobby.owner || '').toLowerCase() === (ctx.name || '').toLowerCase();

    if (!isOwner) {
      return ctx.reply(
        `🔐 *Hanya pembuat lobby yang bisa bubarkan.*\nPemilik: ${lobby.owner}`
      );
    }

    state.clearSession(lobbyKey(ctx.jid));
    return ctx.reply(`🗑️ Lobby *${lobby.game}* dibubarkan.`);
  } catch (err) {
    console.error('[mabarstop] error:', err.message);
    return ctx.reply(`❌ Error: ${err.message}`);
  }
}

/* ============================================================
 *  SPLITBILL
 * ============================================================ */

/** JID yang di-mention pada pesan ini. */
function mentionedJids(ctx) {
  const m = (ctx.msg && ctx.msg.message) || {};
  const info =
    m.extendedTextMessage?.contextInfo ||
    m.imageMessage?.contextInfo ||
    m.videoMessage?.contextInfo;
  return (info && info.mentionedJid ? info.mentionedJid : []).filter(Boolean);
}

async function splitbillCmd(ctx) {
  try {
    if (!ctx.isGroup) return ctx.reply('💸 *Splitbill cuma buat di grup.*');

    const raw = (ctx.rawArgs || []).join(' ').trim();
    if (!raw) {
      return ctx.reply(
        '💸 *Cara pakai*: `.splitbill <total> <@tag1> <@tag2> ...`\n' +
          'Contoh: `.splitbill 150000 @A @B @C`\n' +
          '_Mention semua orang yang patungan._'
      );
    }

    // Total = token PERTAMA, dan harus angka.
    // Jadi ".splitbill abc @111 @222" ditolak (bukan jadi 111222).
    const firstToken = String(raw).split(/\s+/)[0] || '';
    const total = parseInt(firstToken.replace(/[^\d]/g, ''), 10);
    if (!Number.isFinite(total) || total <= 0) {
      return ctx.reply('❌ Total tidak valid.\nContoh: `.splitbill 150000 @A @B`');
    }
    if (total > 100000000000) {
      return ctx.reply('❌ Total kelewat besar (maks 100 miliar).');
    }

    // Target: mention dulu, fallback ke argumen.
    let targets = mentionedJids(ctx);
    if (!targets.length) {
      targets = (ctx.rawArgs || [])
        .slice(1)
        .map((t) => String(t).replace(/^@/, '').trim())
        .filter(Boolean)
        .map((t) => (t.includes('@') ? t : `${t}@s.whatsapp.net`));
    }

    if (targets.length < 2) {
      return ctx.reply(
        '❌ *Mention minimal 2 orang* untuk splitbill.\n' +
          'Contoh: `.splitbill 150000 @A @B @C`'
      );
    }
    if (targets.length > 30) {
      return ctx.reply('❌ Terlalu banyak (maks 30 orang).');
    }

    const n = targets.length;
    const base = Math.floor(total / n);
    const remainder = total - base * n;

    const rows = targets.map((jid, i) => ({
      jid,
      tag: '@' + jid.split('@')[0],
      bayar: base + (i < remainder ? 1 : 0),
    }));

    const board = rows
      .map((r, i) => `${i + 1}. ${r.tag} → *${num(r.bayar)}*`)
      .join('\n');

    const check = rows.reduce((a, r) => a + r.bayar, 0);

    const text =
      '╭━━━〔 *💸 SPLITBILL* 〕━━━╮\n' +
      `\n*Total*   : Rp ${num(total)}\n` +
      `*Jumlah*  : ${n} orang\n` +
      `*Per orang*: ~Rp ${num(base)} (+1 buat ${remainder} orang pertama)\n\n` +
      board +
      `\n\n*Check*: ${num(check)} = ${num(total)} ${check === total ? '✅' : '❌'}\n\n` +
      '_Bot cuma kalkulator, charge manual ya._\n' +
      CREDIT +
      '\n╰━━━━━━━━━━━━━━━━━━━━';

    if (ctx.sock && ctx.sock.sendMessage) {
      await ctx.sock.sendMessage(ctx.jid, {
        text,
        mentions: rows.map((r) => r.jid),
      });
    } else {
      await ctx.reply(text);
    }
    return undefined;
  } catch (err) {
    console.error('[splitbill] error:', err.message);
    return ctx.reply(`❌ Gagal hitung: ${err.message}`);
  }
}

/* ============================================================
 *  .qc — quote dari pesan yang di-reply
 * ============================================================ */

async function qcCmd(ctx) {
  try {
    if (!quote.isAvailable()) {
      return ctx.reply('⚠️ *Fitur .qc belum tersedia* (butuh modul `sharp`).');
    }

    const m = (ctx.msg && ctx.msg.message) || {};
    const info =
      m.extendedTextMessage?.contextInfo ||
      m.imageMessage?.contextInfo ||
      m.videoMessage?.contextInfo;

    const quoted = info && info.quotedMessage;
    if (!quoted) {
      return ctx.reply(
        '💬 *Cara pakai*: reply pesan siapa pun, lalu kirim `.qc`\n' +
          'Bot akan bikin gambar quote dari pesan itu.'
      );
    }

    const text =
      quoted.conversation ||
      quoted.extendedTextMessage?.text ||
      quoted.imageMessage?.caption ||
      quoted.videoMessage?.caption ||
      '';

    if (!text) {
      return ctx.reply(
        '❌ Pesan yang di-reply tidak punya teks.\nCuma bisa quote pesan teks.'
      );
    }

    const senderJid = info.participant || ctx.sender;
    const senderName = ctx.name || 'Anonim';

    const ts = info.timestamp
      ? Number(info.timestamp)
      : Date.now();
    const time = quote.formatTime(ts);

    await ctx.reply('⏳ Bikin quote...');

    const avatar = await quote.fetchAvatar(ctx.sock, senderJid);
    const png = await quote.makeQuote({
      name: senderName,
      time,
      text: quote.truncate(text),
      avatarDataUri: avatar,
    });

    if (ctx.sock && ctx.sock.sendMessage) {
      await ctx.sock.sendMessage(ctx.jid, { image: png, caption: '💬 Quote' });
    } else {
      await ctx.reply('❌ Socket tidak tersedia.');
    }
    return undefined;
  } catch (err) {
    console.error('[qc] error:', err.message);
    return ctx.reply(`❌ Gagal bikin quote: ${err.message}`);
  }
}

/* ============================================================
 *  .piket
 * ============================================================ */

function normalizeDay(input) {
  const s = String(input || '').toLowerCase().trim();
  if (!s) return null;

  const idx = HARI.findIndex((h) => s.startsWith(h.slice(0, 3)));
  if (idx >= 0) return HARI[idx];

  const alias = {
    '/': 'minggu', '7': 'minggu', '0': 'minggu',
    '1': 'senin', '2': 'selasa', '3': 'rabu',
    '4': 'kamis', '5': 'jumat', '6': 'sabtu',
  };
  return alias[s] || null;
}

const todayIndex = () => new Date().getDay();

async function piketCmd(ctx) {
  try {
    if (!ctx.isGroup) return ctx.reply('📅 *Piket cuma buat di grup.*');

    const g = state.getGroup(ctx.jid);
    if (!g.piket) g.piket = {};

    const args = ctx.rawArgs || [];
    const sub = String(args[0] || '').toLowerCase();
    const today = HARI[todayIndex()];

    // Tanpa argumen -> jadwal full week's week.
    if (!sub) {
      const rows = HARI.map((h) => {
        const list = g.piket[h] || [];
        const marker = h === today ? '  ← HARI INI' : '';
        return `• *${h}*${marker}\n  ${list.length ? list.join('\n  ') : '_kosong_'}`;
      });
      return ctx.reply(
        '📅 *JADWAL PIKET*\n\n' + rows.join('\n') +
          '\n\n_Set: `.piket set <hari> @orang`_\n_Hapus: `.piket del <hari> @orang`'
      );
    }

    if (sub === 'set' || sub === 'del' || sub === 'remove') {
      const day = normalizeDay(args[1]);
      if (!day) {
        return ctx.reply('❌ Hari tidak valid.\nPilihan: ' + HARI.join(', '));
      }

      const jids = mentionedJids(ctx);
      if (!jids.length) {
        return ctx.reply(
          '❌ Mention orangnya.\nContoh: `.piket ' + sub + ' senin @nama`'
        );
      }

      if (!g.piket[day]) g.piket[day] = [];

      for (const jid of jids) {
        const entry = jid.includes('@') ? jid : `${jid}@s.whatsapp.net`;
        const has = g.piket[day].includes(entry);
        if (sub === 'set' && !has) g.piket[day].push(entry);
        if (sub !== 'set' && has) {
          g.piket[day] = g.piket[day].filter((x) => x !== entry);
        }
      }
      state.save();

      const verb = sub === 'set' ? 'ditambahkan ke' : 'dihapus dari';
      const tags = jids.map((x) => '@' + x.split('@')[0]).join(', ');
      const list = (g.piket[day] || []).map((x) => '@' + x.split('@')[0]);

      return ctx.reply(
        `✅ *${tags}* ${verb} piket *${day}*.\n\n` +
          (list.length ? 'Piket ' + day + ':\n' + list.join('\n') : `Piket ${day}: kosong`)
      );
    }

    // .piket remind on/off/test - pengingat otomatis tiap pagi 07:00 WIB.
    if (sub === 'remind') {
      const mode = String(args[1] || '').toLowerCase();
      const on = mode === 'on' || mode === 'aktif';
      const off = mode === 'off' || mode === 'mati';
      const test = mode === 'test';

      if (on || off) {
        g.piketRemind = on;
        g.piketLastSent = null;
        state.save();

        if (on) {
          const st = scheduler.status();
          const b = ['⏰ *Pengingat piket DINYALAKAN.*'];
          b.push('Bot akan mengirim pengingat tiap pagi *07:00 WIB*.');
          b.push('');
          b.push('Status scheduler: '
            + (st.active ? '🟢 aktif' : '⚠️ belum jalan (node-cron bermasalah)'));
          b.push('Ekspresi cron: ' + (st.expr || '-'));
          b.push('');
          b.push('_Matikan lagi dengan `.piket remind off`_');
          return ctx.reply(b.join('\n'));
        }

        return ctx.reply(
          '🔕 *Pengingat piket dimatikan.*\n'
          + '_Kirim `.piket remind on` untuk menyalakan lagi._'
        );
      }

      if (test) {
        const n = await scheduler.runNow(ctx.sock);
        return ctx.reply(n > 0
          ? '✅ *Uji coba terkirim* ke ' + n + ' grup.\n'
            + '_Pesan asli tetap terkirim besok 07:00 WIB._'
          : '⚠️ *Tidak ada yang terkirim.*\nCek:\n'
            + '1) Sudah ada orang di piket hari ini?\n'
            + '2) Pengingat sudah dinyalakan (`.piket remind on`)?');
      }

      const st = scheduler.status();
      return ctx.reply(
        '⏰ *Status pengingat piket*\n\n'
        + 'Status    : ' + (st.active ? '🟢 AKTIF' : '🔴 MATI') + '\n'
        + 'Jadwal    : 07:00 WIB setiap hari\n'
        + 'node-cron : ' + (st.available ? 'terpasang' : 'BELUM terpasang') + '\n'
        + 'Ekspresi  : ' + (st.expr || '-') + '\n\n'
        + 'Nyalakan : `.piket remind on`\n'
        + 'Uji coba : `.piket remind test`'
      );
    }

    // .piket <hari>
    const day = normalizeDay(sub);
    if (day) {
      const list = g.piket[day] || [];
      return ctx.reply(
        `📅 *Piket ${day}*${day === today ? ' (hari ini!)' : ''}\n\n` +
          (list.length
            ? list.map((x) => `• @${x.split('@')[0]}`).join('\n')
            : '_Belum ada yang piket._')
      );
    }

    return ctx.reply(
      '❌ Perintah tidak dikenal.\n' +
        'Format: `.piket` | `.piket <hari>` | `.piket set <hari> @orang` | ' +
        '`.piket del <hari> @orang`'
    );
  } catch (err) {
    console.error('[piket] error:', err.message);
    return ctx.reply(`❌ Error: ${err.message}`);
  }
}

module.exports = {
  sound: soundCmd,
  s: soundCmd,
  listsound: listsoundCmd,
  voices: listsoundCmd,
  gossip: gossipCmd,
  gossipset: gossipsetCmd,
  mabar: mabarCmd,
  join: joinCmd,
  gabung: joinCmd,
  mabarstop: mabarstopCmd,
  splitbill: splitbillCmd,
  patungan: splitbillCmd,
  qc: qcCmd,
  quote: qcCmd,
  piket: piketCmd,
  // internals untuk test
  _slugify: slugify,
  _normalizeDay: normalizeDay,
  _readSounds: readSounds,
  _clearSoundCache: clearSoundCache,
  _mentionedJids: mentionedJids,
  _getLobby: getLobby,
  _SOUND_DIR: SOUND_DIR,
  _HARI: HARI,
};
