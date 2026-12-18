'use strict';

/* Muat .env tanpa dependency tambahan (Node 20.6+ / 18.20+) */
try {
  if (typeof process.loadEnvFile === 'function') {
    process.loadEnvFile('.env');
  } else {
    const fs = require('fs');
    if (fs.existsSync('.env')) {
      for (const line of fs.readFileSync('.env', 'utf8').split('\n')) {
        const m = line.match(/^\s*([\w.]+)\s*=\s*(.*)?\s*$/);
        if (m && !process.env[m[1]]) process.env[m[1]] = (m[2] || '').replace(/^["']|["']$/g, '');
      }
    }
  }
} catch (err) {
  console.warn('[env] .env tidak terbaca:', err.message);
}

const makeWASocket = require('@whiskeysockets/baileys').default;
const { DisconnectMode, useMultiFileAuthState, fetchLatestBaileysVersion } = require('@whiskeysockets/baileys');
const pino = require('pino');
const qrcode = require('qrcode-terminal');

const { handleMessage } = require('./src/handler');
const state = require('./src/lib/state');
const { safeSend, sendText } = require('./src/lib/safeSend');
const { TtlMapCache, MessageStore, SessionRepair } = require('./src/lib/waSession');
// (3) buffer chat grup 3 jam, hanya di RAM — untuk fitur .rekap / .sidang / .cekhalu
const chatHistory = require('./src/lib/chatHistory');
const scheduler = require('./src/lib/scheduler');
const groupAdmin = require('./src/commands/groupAdmin');
const groupTools = require('./src/commands/groupTools');
const smartHooks = require('./src/listeners/hooks');
const adminTools = require('./src/commands/adminTools');
const saweriaServer = require('./src/lib/saweriaServer');

/* ============================================================
 *  DECRYPT SELF-HEAL
 *  Pesan yang gagal dekripsi TIDAK PERNAH sampai ke event
 *  messages.upsert - Baileys menelan error-nya di dalam
 *  decode-wa-message.js. Jadi deteksi dipasang di lapis logger.
 * ============================================================ */
const AUTH_DIR = './auth';
const repair = new SessionRepair({ authDir: AUTH_DIR, logger: console });
const retryCache = new TtlMapCache(); // (1) msgRetryCounterCache
const msgStore = new MessageStore();   // (2) sumber untuk getMessage

/* Logger minimal: meneruskan ke interceptor self-heal + pino. */
const baseLogger = pino({ level: 'silent' });
const logger = {
  level: 'silent',
  child() { return this; },
  error(obj, msg) { observeLog([obj, msg]); baseLogger.error(obj, msg); },
  warn(obj, msg) { observeLog([obj, msg]); baseLogger.warn(obj, msg); },
  info() {}, debug() {}, trace() {},
};

/* Ekstrak teks pesan dari argumen logger Baileys (objek atau string). */
function observeLog(args) {
  const parts = [];
  for (const a of args) {
    if (!a) continue;
    if (typeof a === 'string') parts.push(a);
    else if (a.err) parts.push(a.err.message || String(a.err));
    else if (a.reason) parts.push(a.reason);
    else if (a.message) parts.push(a.message);
  }
  repair.observe(parts.join(' '));
}


/* ============================================================
 *  CRASH PROTECTION
 *  Bot harus tetap hidup walaupun ada error dari API luar,
 *  timer, atau promise yang tidak tertangani.
 * ============================================================ */

let errorCount = 0;
const MAX_LOGGED = 20; // batasi spam log

function logCrash(kind, err) {
  // Error "chat ditutup" (403/404/410) itu normal, bukan bug: bot
  // dikeluarkan / bukan admin di grup terbatas / chat ditutup owner.
  // Ini TIDAK boleh memenuhi log — safeSend sudah menanganinya di
  // lapisan pemanggil, tapi pemanggil yang lupa try/catch akan
  // tetap muncul sebagai unhandledRejection.
  const msg = String((err && err.message) || err || '');
  if (/\b(403|404|410)\b|forbidden|not[-_ ]?authoriz|item[-_ ]?not[-_ ]?found|\bgone\b|method not allowed/i.test(msg)) {
    errorCount += 1;
    if (errorCount <= MAX_LOGGED) {
      console.warn(`[${kind}] diabaikan (chat ditutup/tidak boleh kirim):`, msg);
    }
    return;
  }

  errorCount += 1;
  if (errorCount <= MAX_LOGGED) {
    console.error(`[${kind}]`, err && err.stack ? err.stack : err);
  } else if (errorCount === MAX_LOGGED + 1) {
    console.error(`[${kind}] spam error, log selanjutnya di-sinkronkan.`);
  }
}

process.on('uncaughtException', (err) => {
  logCrash('uncaughtException', err);
  // bot TIDAK di-exit, process dibiarkan tetap jalan
});

process.on('unhandledRejection', (reason) => {
  logCrash('unhandledRejection', reason);
});

process.on('SIGINT', async () => {
  console.log('\n👋 Bot dimatikan. Sampai jumpa!');
  try {
    state.flush();
  } catch (_) {}
  process.exit(0);
});

process.on('SIGTERM', async () => {
  console.log('\n👋 Bot dimatikan (SIGTERM).');
  try {
    state.flush();
  } catch (_) {}
  process.exit(0);
});

/* Ekstrak pesan teks dari argumen logger Baileys (objek atau string). */
function observeLog(args) {
  const parts = [];
  for (const a of args) {
    if (!a) continue;
    if (typeof a === "string") parts.push(a);
    else if (a.err) parts.push(a.err.message || String(a.err));
    else if (a.reason) parts.push(a.reason);
    else if (a.message) parts.push(a.message);
  }
  repair.observe(parts.join(" "));
}

async function start() {
  const { state: authState, saveCreds } = await useMultiFileAuthState(AUTH_DIR);
  const { version } = await fetchLatestBaileysVersion();

  const sock = makeWASocket({
    version,
    auth: authState,
    // logger asli Baileys -> diteruskan ke interceptor self-heal
    logger: {
      level: 'silent',
      child() { return this; },
      error: (...a) => { observeLog(a); },
      warn: (...a) => { observeLog(a); },
      info: () => {},
      debug: () => {},
      trace: () => {},
    },
    printQRInTerminal: false,
    browser: ['ZenithBot', '1.0.0'],
    syncFullHistory: false,
    // (1) cache penghitung retry-receipt
    msgRetryCounterCache: retryCache,
    // (2) sumber ciphertext untuk minta re-encrypt dari server
    getMessage: async (key) => {
      try { return msgStore.get(key); } catch (_) { return undefined; }
    },
  });

  sock.ev.on('creds.update', saveCreds);

  sock.ev.on('connection.update', (update) => {
    const { connection, lastDisconnect, qr } = update;
    if (qr) {
      console.log('\n╔══════════════════════════════════╗');
      console.log('║   SCAN QR DI WHATSAPP (dari HP)    ║');
      console.log('╚══════════════════════════════════╝\n');
      qrcode.generate(qr, { small: true });
    }
    if (connection === 'open') {
      console.log('✅ Bot terhubung!');
      console.log(`📱 ${sock.user?.id?.split(':')[0] || ''}`);
      state.db.meta.botStartedAt = Date.now();
      state.save();
      try {
        require('./src/lib/creatorPuja').start(sock);
      } catch (err) {
        console.error('creatorPuja gagal dimulai:', err.message);
      }
    }
    if (connection === 'close') {
      const code = lastDisconnect?.error?.output?.statusCode;
      console.log(`⚠️ Koneksi terputus (${code}). Reconnecting...`);
      if (code !== 401) setTimeout(() => start(), 3000);
    }
  });

  sock.ev.on('messages.upsert', async ({ messages, type }) => {
    if (type !== 'notify') return;
    // (2) simpan pesan agar bisa dikirim ulang saat Baileys retry
    for (const m of messages) {
      try { if (m.message) msgStore.save(m.key, m.message); } catch (_) {}
    }
    for (const msg of messages) {
      if (msg.key.fromMe) continue;
      try {
        // (3) catat teks chat grup ke buffer history (untuk .rekap)
        try {
          const jid = msg.key.remoteJid;
          const isGroup = String(jid || '').endsWith('@g.us');
          if (isGroup) {
            const body = msg.message?.conversation || msg.message?.extendedTextMessage?.text || '';
            chatHistory.record(
              jid,
              msg.key.participant,
              msg.pushName || 'Anonim',
              body
            );
          }
        } catch (_) { /* history tidak boleh ganggu handler */ }

        // (4) .antilink: hapus pesan link grup (harus SEBELUM handleMessage
        //     supaya command tetap jalan meski bot bukan admin).
        try { await groupAdmin.handleMessage(sock, msg); } catch (_) {}

        // (5) Auto-un-AFK: kalau pengirim sedang AFK, lepas statusnya.
        try {
          const sender = msg.key.participant;
          const chat = msg.key.remoteJid;
          if (sender && groupTools._getAfkKey(sender, chat)) {
            groupTools._clearAfkKey(sender, chat);
            await sendText(
              sock,
              chat,
              '\u{1F44B} Selamat datang kembali! Status AFK kamu sudah dilepas.',
              { mentions: [sender] }
            );
          }
        } catch (_) {}

        // (6) Someone yang AFK tapi di-tag member lain -> bot jawab otomatis.
        try {
          const sender = msg.key.participant;
          const chat = msg.key.remoteJid;
          const mm = msg.message || {};
          const info = mm.extendedTextMessage && mm.extendedTextMessage.contextInfo;
          const mentioned = (info && info.mentionedJid) || [];
          if (sender && chat && mentioned.length) {
            for (const target of mentioned) {
              const afk = groupTools._getAfkKey(target, chat);
              if (afk) {
                const txt = '\u{1F4A4} *' + (target.split('@')[0])
                  + '* sedang AFK'
                  + (afk.reason ? '\nAlasan: _' + afk.reason + '_' : '')
                  + '\nSejak: ' + groupTools._sinceText(afk.since);
                await sendText(sock, chat, txt, { mentions: [target] });
                break;
              }
            }
          }
        } catch (_) {}

        // Listener background: cache pesan, mention owner, link embed,
        // badword, auto-sticker, voice note.
        try {
          await smartHooks.onUpsert(sock, msg);
        } catch (_) { /* listener tidak boleh ganggu handler */ }

        await handleMessage(sock, msg);
      } catch (err) {
        console.error('[error] gagal memproses pesan:', err.message);
      }
    }
  });

  // .welcomer memakai box dekoratif + teks yang bisa dikustom.
  // Pemulihan pesan yang dihapus (Delete for Everyone).
  sock.ev.on('messages.update', async (updates) => {
    if (!Array.isArray(updates)) return;
    for (const u of updates) {
      try { await smartHooks.handleRevoke(sock, u); } catch (_) {}
    }
  });

  sock.ev.on('group-participants.update', async (ev) => {
    try {
      await groupAdmin.handleParticipantUpdate(sock, ev);
    } catch (err) {
      console.warn('[welcomer] error:', err.message);
    }
    // Sapaan bawaan hanya bila .welcomer belum punya template sendiri.
    // Kalau template di-set, handleParticipantUpdate di atas yang bicara —
    // kalau tidak dicek di sini, member baru dapat dua sapaan.
    if (ev.action === 'add' && ev.participants.length) {
      const g = state.getGroup(ev.id);
      if (!g.welcomerOn) {
        await sendText(
          sock,
          ev.id,
          `👋 Selamat datang, *${ev.participants[0].split('@')[0]}*!\n\n`
          + 'Ketik *.menu* untuk semua fitur:\n'
          + '🎮 Minigame · 🤖 AI & Persona · 🛠️ Tools Grup\n'
          + '💖 Dukung bot lewat *.donasi*\n\n'
          + '_Baru? Ketik *.help* buat panduan singkat._'
        );
      }
    }
  });

  // Pengingat piket tiap pagi 07:00 WIB.
  const sched = scheduler.start(sock);
    // Timer .silent yang masih aktif akan dilanjutkan setelah restart.
    try {
      await adminTools.resumeMutes(sock);
    } catch (e) {
      console.warn('[index] gagal resume timer silent:', e.message);
    }
  if (!sched.ok) console.warn('[scheduler] tidak aktif:', sched.reason);

  // Webhook Saweria: HTTP server di 0.0.0.0:SERVER_PORT (default 34627).
  // start() idempoten — listen hanya sekali, tapi socket referensi
  // diperbarui tiap reconnect supaya broadcast selalu pakai sock hidup.
  try {
    saweriaServer.start(sock);
  } catch (err) {
    console.warn('[saweria] webhook server gagal start:', err.message);
  }

  return sock;
}

start().catch((err) => {
  console.error('❌ Gagal menjalankan bot:', err);
  process.exit(1);
});
