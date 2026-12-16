'use strict';

const state = require('./lib/state');
const profile = require('./lib/userProfile');
const { clip } = require('./lib/format');
const { safeSend } = require('./lib/safeSend');
const games = require('./games');
const commands = require('./commands');
const ratelimit = require('./lib/ratelimit');
const { isOwner, rememberOwnerJid } = require('./lib/isOwner');
const bridgeCommands = require('./commands/discordBridge');
const kingStore = require('./games/kingStore');

/* Ambil teks pesan apa pun (teks, reply, ReactionError diabaikan) */
function extractText(msg) {
  const m = msg.message;
  if (!m) return '';
  return (
    m.conversation ||
    m.extendedTextMessage?.text ||
    m.imageMessage?.caption ||
    m.videoMessage?.caption ||
    m.buttonsResponseMessage?.selectedButtonId ||
    m.listResponseMessage?.singleSelectReply?.selectedRowId ||
    m.templateButtonReplyMessage?.selectedId ||
    ''
  );
}

/**
 * Nama pengirim untuk ditampilkan.
 *
 * Versi lama memakai participant, yang untuk akun LID (format
 * identitas baru WhatsApp) sering kosong - hasilnya bot menyapa
 * "Halo, 58734130778358@lid!". Sekarang pakai userProfile:
 * pushName -> nama tersimpan -> nomor/sapaan ramah.
 * JID mentah tidak pernah boleh tampil ke user.
 */
function pushName(msg, saved) {
  const sender = (msg.key && msg.key.participant) || msg.participant;
  return profile.displayName(msg, saved, sender).name;
}

const sessionKey = (jid, game) => `g:${jid}:${game}`;

/* Buang prefix command di awal pesan.
   Berlaku untuk grup DAN chat pribadi: dulu prefix hanya dibuang di grup,
   sehingga di chat pribadi `.dc-profile` tetap membawa titik dan tidak
   cocok dengan key command `dc-profile`. */
function stripPrefix(text, prefix) {
  if (!prefix) return text;
  const escaped = String(prefix).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return String(text).replace(new RegExp('^' + escaped + '\\s*'), '');
}

async function handleMessage(sock, msg) {
  const jid = msg.key.remoteJid;
  if (!jid) return;
  if (msg.key.id?.startsWith('BAE5') || msg.key.id?.includes('NEGOTIATE')) return;

  const text = extractText(msg).trim();
  if (!text) return;

  /* Pelajari JID owner (LID / device) kalau akun owner mengirim
     pesan lewat jalur yang sudah terbukti owner. Tanpa ini, akun
     owner berformat LID akan selalu ditolak karena JID-nya tidak
     mengandung nomor telepon. Dipanggil SEBELUM cek apa pun. */
  try {
    rememberOwnerJid(msg);
  } catch (err) {
    console.error('[owner] gagal hafal JID:', err.message);
  }

  const isGroup = jid.endsWith('@g.us');
  const group = isGroup ? state.getGroup(jid) : null;
  const activePrefix = (group && group.prefix) || process.env.PREFIX || '.';
  const body = stripPrefix(text, activePrefix).trim();
  if (!body) return;

  const lower = body.toLowerCase();
  const sender = isGroup ? msg.key.participant : jid;

  /* === debug === */
  function debugOwnerLog(label, obj) {
    try {
      const line = `${new Date().toISOString()} [${label}] ${JSON.stringify(obj)}\n`;
      const fs = require('fs');
      const path = require('path');
      fs.appendFileSync(path.join(__dirname, '..', 'database', 'debug-owner.log'), line);
    } catch (e) { /* non-critical */ }
  }
  /* end debug === */
// Resolusi nama: pushName -> nama tersimpan -> nomor/sapaan ramah.
// Sekaligus menyimpan nama asli ke database kalau ketemu.
const profil = profile.resolve(msg, state, sender);
const name = profil.name;
const user = profil.user;

  const ctx = {
    sock,
    msg,
    jid,
    isGroup,
    sender,
    name,
    user,
    text: body,
    lower,
    args: body.split(/\s+/).slice(1),
    rawArgs: body.split(/\s+/).slice(1),
    command: lower.split(/\s+/)[0],
    argsRaw: body,
    sessionKey: (game) => sessionKey(jid, game),
    getSession: (game) => state.getSession(sessionKey(jid, game)),
    setSession: (game, data, ttl, onExpire) => state.setSession(sessionKey(jid, game), data, ttl, onExpire),
    patchSession: (game, data) => state.patchSession(sessionKey(jid, game), data),
    clearSession: (game) => state.clearSession(sessionKey(jid, game)),
    endSession: () => state.clearGameTimer(`t:${jid}`),
    setTimer: (key, fn, ms) => state.setGameTimer(`t:${jid}:${key}`, fn, ms),
    clearTimer: (key) => state.clearGameTimer(`t:${jid}:${key}`),
    /* Semua balasan lewat safeSend: kalau chat-nya menutup / bot
     * dikeluarkan / grup membatasi admin, error 403 tidak lagi
     * naik jadi unhandledRejection dan tidak menggagalkan command
     * yang sedang jalan. Lihat src/lib/safeSend.js. */
    reply: (content, options = {}) => safeSend(sock, jid, { text: clip(content), ...options }),
    replyQuote: (content) =>
      safeSend(sock, jid, { text: clip(content), contextInfo: { quotedMessage: msg } }),
    replyTo: (target, content) =>
      safeSend(sock, jid, {
        text: clip(typeof content === 'string' ? `@${target.replace(/@.*$/, '')} ${content}` : content),
        mentions: [target],
      }),
  };

  /* ---------------------------------------------------
   *  OWNER VIP + BLACKLIST
   *  Owner: bebas rate limit dan tidak bisa di-ban.
   *  User blacklist: semua command diblokir.
   * --------------------------------------------------- */
  const isBoss = isOwner(sender);
  if (!isBoss) {
    const banned = state.db.banned || [];
    if (banned.includes(sender.replace(/@.*$/, ''))) {
      await sock.sendMessage(jid, {
        text: clip('🚫 Kamu sedang di-blacklist owner.\nHubungi .owner kalau mau banding.'),
      });
      return;
    }
  }

  /* ---------------------------------------------------
   *  RATE LIMIT / ANTI-SPAM
   *  Hanya berlaku untuk COMMAND, bukan untuk jawaban game.
   *  Jadi ngobrol biasa & jawaban game tetap lancar.
   * --------------------------------------------------- */
  const firstWord = lower.split(/\s+/)[0];

  /* Debug: tangkap identitas pengirim khusus command .hermes,
     supaya JID/LID asli owner bisa dilihat tanpa WA. */
  if (firstWord === 'hermes') {
    debugOwnerLog('CMD', {
      sender,
      remoteJid: jid,
      participant: msg.key && msg.key.participant,
      participantPn: msg.key && msg.key.participantPn,
      senderPn: msg.key && msg.key.senderPn,
    });
  }

  /* Alias bridge (dcz, dcg) dipetakan ke command aslinya. */
  const aliasTarget = bridgeCommands.BRIDGE_ALIAS[firstWord];
  const resolvedWord = aliasTarget || firstWord;
  const isCommand = !!(
    commands[firstWord] || commands[lower] || commands[resolvedWord] ||
    bridgeCommands[resolvedWord]
  );
  const isGameStart = games.some((g) => g.name === firstWord || (g.aliases || []).includes(firstWord));

  if (isCommand || isGameStart) {
    const rl = ratelimit.check(sender);
    if (!rl.allowed) {
      const secs = Math.max(1, Math.ceil((rl.waitMs || 0) / 1000));
      if (rl.shouldWarn !== false) {
        const msg = rl.muted
          ? '🚫 *GMAROKEZ Auto-Mute aktif*\nSantai bro! Bot di-mute ' +
            secs + ' detik karena spam command.\n(Developed by ' + (process.env.BOT_OWNER_NAME || 'SirNalole') + ')'
          : '⚠️ Santai bro! Tunggu ' + secs + ' detik sebelum pake command lagi. (GMAROKEZ Anti-Spam)';
        await ctx.reply(msg);
      }
      return;
    }
  }

  /* ---------------------------------------------------
   *  RAJA GRUP - catat aktivitas chat
   * ---------------------------------------------------
   * Yang dihitung HANYA pesan teks biasa di grup:
   *   - bukan pesan dari bot sendiri (fromMe)
   *   - bukan command. PENTING: `body` di sini prefix-nya SUDAH
   *     dibuang oleh stripPrefix(), jadi tidak bisa dicek dengan
   *     body.startsWith(prefix) (selalu false). Pakai flag
   *     `isCommand` / `isGameStart` yang sudah dihitung di atas.
   * Poin chat juga sudah dibatasi per hari di dalam kingStore.
   */
  const isBotMessage = !!(msg.key && msg.key.fromMe)
    || (!!sock.user && sender === sock.user.id)
    || (msg.bot && msg.bot !== false);
  if (isGroup && sender && !isBotMessage && !isCommand && !isGameStart) {
    try {
      kingStore.onMessage(jid, sender, name);
    } catch (err) {
      console.error('[king] activity error:', err.message);
    }
  }

  /* 1) Perintah umum (help, profile, dll) */
  const cmdEntry =
    commands[firstWord] || commands[lower] ||
    commands[resolvedWord] || bridgeCommands[resolvedWord];
  if (cmdEntry) {
    try {
      await cmdEntry(ctx);
      if (isCommand) ratelimit.reset(sender);
    } catch (err) {
      console.error('[command] error:', err);
      await ctx.reply(`❌ Command gagal: ${err.message}`);
    }
    return;
  }

  /* 2) Mulai game baru / perintah kontrol game (mis. "anagram stop") */
  const game = games.find((g) => g.name === firstWord || (g.aliases || []).includes(firstWord));

  if (game) {
    if (game.groupOnly && !isGroup) {
      await ctx.reply(`⛔ *${game.name}* hanya bisa dimainkan di dalam grup.`);
      return;
    }
    if (game.privateOnly && isGroup) {
      await ctx.reply(`⛔ *${game.name}* hanya bisa dimainkan di chat pribadi.`);
      return;
    }
    try {
      await game.execute(ctx);
    } catch (err) {
      console.error(`[game:${game.name}] error:`, err);
      await ctx.reply(`❌ Game gagal dijalankan: ${err.message}`);
    }
    return;
  }

  /* 3) Game yang sedang berjalan -> teruskan pesan ke game */
  for (const g of games) {
    const active = ctx.getSession(g.name);
    if (active && typeof g.onMessage === 'function') {
      try {
        const handled = await g.onMessage(ctx, active);
        if (handled !== false) return;
      } catch (err) {
        console.error(`[game:${g.name}] onMessage error:`, err);
        await ctx.reply(`❌ Game error: ${err.message}\nKetik *${g.name} stop* untuk mengakhiri.`);
      }
      return;
    }
  }

  /* 4) Sesi aktif dari game lain (misal ada game yang jalan tapi tidak punya onMessage) */
  const anySession = state.sessionKeys(`g:${jid}:`);
  if (anySession.length && games.some((g) => game.name === anySession[0].split(':').pop())) {
    // fallback: biarkan
  }
}

module.exports = { handleMessage, extractText, sessionKey, stripPrefix };
