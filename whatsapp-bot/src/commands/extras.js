'use strict';

/**
 * ============================================================
 *  FITUR TAMBAHAN — GMAROKEZ v1.3
 *  Stiker · Watermark · Reminder · Ronda · Simi-Simi · Pasangan · Bridge
 * ============================================================
 *
 *  Mengikuti pola command yang sudah dipakai di folder ini:
 *    handler.js memanggil `commands[nama](ctx)`, jadi setiap export
 *    adalah fungsi async yang menerima `ctx` (bukan object { execute }).
 *
 *  Semua handler dibungkus try/catch agar error tidak mematikan bot.
 */

const sticker = require('../lib/sticker');
const { downloadImage } = require('../lib/media');
const couple = require('../lib/couple');
const state = require('../lib/state');
const simiDB = require('../data/simiResponses');
const { BRAND } = require('../lib/gmarokezData');

const CREDIT = BRAND.credit;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/* ============================================================
 *  1 & 7. STICKER MAKER  (.sticker / .s / .stiker / .swa)
 * ============================================================ */

/**
 * Ambil teks argumen command. Kalau kosong, ambil caption pesan.
 * Captionupa "GMAROKEZ | atas | bawah".
 */
function splitCaption(ctx) {
  const fromArgs = (ctx.rawArgs || []).join(' ').trim();
  const source = fromArgs || (ctx.msg?.message?.imageMessage?.caption || '').trim();
  const parts = source.split('|').map((s) => s.trim());
  if (parts.length >= 2) {
    return { top: parts[0], bottom: parts.slice(1).join(' ') };
  }
  return { top: parts[0] || '', bottom: '' };
}

/**
 * Kirim buffer sebagai stiker.
 * Baileys butuh `{ sticker: buffer }` — format WebP 512x512.
 */
async function sendSticker(ctx, buffer) {
  if (ctx.sock.sendMessage) {
    await ctx.sock.sendMessage(ctx.jid, { sticker: buffer });
    return true;
  }
  await ctx.reply({ sticker: buffer });
  return true;
}

/** .\sticker — stiker biasa (512x512, rasio cover). */
async function stickerCmd(ctx) {
  try {
    if (!sticker.isAvailable()) {
      return ctx.reply(
        '⚠️ *Stiker tidak tersedia* di server ini.\n' +
          'Modul `sharp` belum terpasang. Hubungi owner.'
      );
    }
    if (sticker.hasVideo(ctx.msg)) {
      return ctx.reply(
        '🎞️ *Video belum didukung* untuk stiker.\n' +
          'Kirim *gambar* saja (atau reply ke gambar).\n' +
          'Butuh ffmpeg yang tidak tersedia di server.'
      );
    }

    const media = sticker.extractImageBuffer(ctx.msg);
    if (!media) {
      return ctx.reply(
        '📷 *Cara pakai*: kirim gambar lalu balas dengan `.sticker`\n' +
          'atau kirim gambar dengan caption `.sticker`.'
      );
    }

    await ctx.reply('⏳ Bikin stiker...');
    const buffer = await sticker.toSticker(await downloadImage(ctx.msg));
    await sendSticker(ctx, buffer);
  } catch (err) {
    console.error('[sticker] error:', err.message);
    await ctx.reply(`❌ Gagal bikin stiker: ${err.message}`);
  }
}

/** .\stiker — watermark gaya meme klasik (Impact atas/bawah). */
async function stikerCmd(ctx) {
  try {
    if (!sticker.isAvailable()) {
      return ctx.reply('⚠️ *Stiker tidak tersedia* di server ini (butuh `sharp`).');
    }
    if (sticker.hasVideo(ctx.msg)) {
      return ctx.reply('🎞️ *Video belum didukung* untuk stiker watermark.');
    }

    const media = sticker.extractImageBuffer(ctx.msg);
    if (!media) {
      return ctx.reply(
        '📷 *Cara pakai*: kirim/reply gambar, lalu `.stiker <teks> | <teks>`\n' +
          'Contoh: `.stiker GANTENG | Banget`'
      );
    }

    const { top, bottom } = splitCaption(ctx);
    if (!top && !bottom) {
      return ctx.reply(
        '✍️ *Mau nulis apa?*\n' +
          'Contoh: `.stiker KEREN BANGET | GILA SIH`\n' +
          'Format: `teks atas | teks bawah`'
      );
    }

    await ctx.reply('⏳ Bikin stiker watermark...');
    const buffer = await sticker.toSticker(await downloadImage(ctx.msg), {
      topText: top,
      bottomText: bottom,
    });
    await sendSticker(ctx, buffer);
  } catch (err) {
    console.error('[stiker] error:', err.message);
    await ctx.reply(`❌ Gagal bikin stiker: ${err.message}`);
  }
}

/* ============================================================
 *  2. REMINDER  (.reminder / .remind / .ingatkan)
 * ============================================================ */



/** Parse durasi: "10m", "1h30m", "2h", "45s". Maks 6 jam. */
/**
 * Parse durasi: "10m", "1h30m", "2h", "45s".
 * Return milliseconds, atau null kalau format salah / di luar batas.
 * Batas: minimal 10 detik, maksimal 6 jam.
 */
function parseDuration(input) {
  const raw = String(input || '').trim().toLowerCase();
  const match = raw.match(/^(?:(\d+)\s*(?:jam|j|h))?\s*(?:(\d+)\s*(?:menit|m|min))?\s*(?:(\d+)\s*(?:detik|d|s))?$/);
  if (!match) return null;
  const [, h, m, s] = match.map((x) => (x === undefined ? 0 : Number(x)));
  if (!h && !m && !s) return null;

  const total = h * 3600000 + m * 60000 + s * 1000;
  if (total < 10000) return null;          // minimal 10 detik
  if (total > 6 * 3600000) return null;   // maksimal 6 jam
  return total;
}

/** .\reminder <durasi> <pesan> — hanya di grup (buat mention orang). */
async function reminderCmd(ctx) {
  try {
    const raw = (ctx.rawArgs || []).join(' ').trim();
    if (!raw) {
      return ctx.reply(
        '⏰ *Cara pakai*: `.reminder <waktu> <pesan>`\n' +
          'Contoh:\n' +
          '• `.reminder 10m Mabar ML`\n' +
          '• `.reminder 1h30m Kirim tugas kelompok`\n' +
          '• `.reminder 45s Jalan-Jalan!`\n' +
          'Durasi: `30s` / `10m` / `2h` / `1h30m` (maks 6 jam)'
      );
    }

    const parts = raw.split(/\s+/);
    const duration = parseDuration(parts[0]);
    const message = parts.slice(1).join(' ').trim();

    if (!duration) {
      return ctx.reply(
        `❌ Format waktu tidak valid: \`${parts[0]}\`\n` +
          'Contoh yang benar: `30s`, `10m`, `2h`, `1h30m`'
      );
    }
    if (!message) {
      return ctx.reply('❌ Pesan pengingatnya belum diisi.\nContoh: `.reminder 10m Mabar ML`');
    }

    await ctx.reply(
      `⏰ *Pengingat tercatat!*\n` +
        `Durasi   : ${formatMs(duration)}\n` +
        `Pesan    : ${message}\n` +
        '_Saya akan tag kamu di grup ini kalau sudah waktunya._'
    );

    // Pakai setGameTimer (sudah ada di state.js) supaya timer di-unref dan
    // tidak menahan proses tetap hidup. Timer hilang kalau bot restart —
    // reminder bersifat sementara, bukan data permanen.
    const key = `reminder:${ctx.jid}:${ctx.sender}`;
    state.setGameTimer(key, async () => {
      try {
        const mention = `@${String(ctx.sender).split('@')[0]} `;
        const text = `⏰ *PENGINGAT!*\n\n${mention}${message}`;
        if (typeof ctx.replyQuote === 'function') {
          await ctx.replyQuote(text);
        } else if (ctx.sock && ctx.sock.sendMessage) {
          await ctx.sock.sendMessage(ctx.jid, {
            text,
            mentions: [ctx.sender],
          });
        } else {
          await ctx.reply(text);
        }
      } catch (err) {
        console.error('[reminder] gagal kirim:', err.message);
      }
    }, duration);
  } catch (err) {
    console.error('[reminder] error:', err.message);
    await ctx.reply(`❌ Reminder gagal: ${err.message}`);
  }
}

function formatMs(ms) {
  const s = Math.round(ms / 1000);
  if (s < 60) return `${s} detik`;
  const m = Math.floor(s / 60);
  const rs = s % 60;
  if (m < 60) return rs ? `${m} menit ${rs} detik` : `${m} menit`;
  const h = Math.floor(m / 60);
  return `${h} jam ${m % 60} menit`;
}

/* ============================================================
 *  3. BRIDGE HEALTH CHECK  (.bridge / .pingbridge / .statusbridge)
 * ============================================================ */

async function bridgeStatusCmd(ctx) {
  try {
    const { isConfigured, bridgeUrl } = require('../lib/discordBridge');
    const { requestJson } = require('../lib/api');

    if (!isConfigured()) {
      return ctx.reply(
        '🌐 *BRIDGE STATUS: OFFLINE*\n' +
          '❌ `DISCORD_BRIDGE_URL` atau `BRIDGE_SECRET_KEY` belum diisi.\n' +
          'Hubungi owner untuk konfigurasi.'
      );
    }

    const url = bridgeUrl();
    const t0 = Date.now();
    const health = await requestJson(`${url}/health`, {
      timeout: 10000,
      retries: 0,
      useCache: false,
      headers: { 'ngrok-skip-browser-warning': 'true' },
    });
    const latency = Date.now() - t0;

    if (!health) {
      return ctx.reply(
        '🌐 *BRIDGE STATUS: OFFLINE*\n' +
          `Endpoint : ${url}\n` +
          `Latency  : timeout (>10 detik)\n` +
          '❌ Tunnel tidak merespons. Bot Discord mungkin restart.\n' +
          '_Coba lagi 15 detik lagi._'
      );
    }

    const t = health.tunnel || {};
    const secret = health.bridge_secret || {};
    const online = '🟢 *ONLINE*';

    const lines = [
      online,
      '',
      `*ENDPOINT*`,
      `URL      : ${url}`,
      `Latency  : ${latency} ms`,
      '',
      `*SERVER DISCORD*`,
      `Bot siap : ${health.bot_ready ? '✅ ya' : '⏳ belum'}`,
      `Commands : ${health.allowed_commands ? health.allowed_commands.length : '-'} read-only`,
      '',
      `*TUNNEL*`,
      `Provider : ${t.provider || 'unknown'}`,
      `Gagal    : ${t.consecutive_failures || 0}x berturut`,
      '',
      `*SECRET*`,
      `Level    : ${secret.level || 'unknown'} (${secret.length || 0} karakter)`,
    ];

    if (secret.warning) lines.push(`⚠️ ${secret.warning}`);
    lines.push('', '_Ketik `.dc-help` untuk daftar command._');

    await ctx.reply(['╭━━━〔 *🌐 ZENITH GATEWAY* 〕━━━╮', ...lines, '╰━━━━━━━━━━━━━━━━━━━━', CREDIT].join('\n'));
  } catch (err) {
    console.error('[bridge-status] error:', err.message);
    await ctx.reply(`❌ Gagal cek bridge: ${err.message}`);
  }
}

/* ============================================================
 *  4. RONDA / ALARM  (.ronda / .alarm) — grup only
 * ============================================================ */

async function rondaCmd(ctx) {
  try {
    if (!ctx.isGroup) {
      return ctx.reply('⛔ *Ronda cuma buat di grup.*');
    }

    const message = (ctx.rawArgs || []).join(' ').trim();
    if (!message) {
      return ctx.reply(
        '📢 *Cara pakai*: `.ronda <pesan>`\n' +
          'Contoh: `.ronda Ada yang ronda malam ini?`\n' +
          '_Bot akan mention semua anggota grup._'
      );
    }

    // Ambil metadata grup untuk daftar peserta.
    let participants = [];
    try {
      const meta = ctx.sock.groupMetadata
        ? await ctx.sock.groupMetadata(ctx.jid)
        : null;
      participants = (meta && meta.participants) || [];
    } catch (err) {
      console.error('[ronda] groupMetadata error:', err.message);
    }

    if (!participants.length) {
      return ctx.reply(
        '⚠️ Gagal ambil daftar anggota grup.\n' +
          'Pastikan bot sudah admin dan connected ke grup ini.'
      );
    }

    // Baileys butuh mentions = array JID untuk tag nyata.
    const mentions = participants
      .map((p) => p.id)
      .filter((id) => id && id !== ctx.sender);
    const mentionText = mentions.map((id) => `@${id.split('@')[0]}`).join(' ');

    // Batas 3500 karakter agar tidak kena limit WA.
    const MAX = 3500;
    const body = mentionText.length > MAX
      ? mentionText.slice(0, MAX - 20) + ' ... (selebihnya tag manual)'
      : mentionText;

    const text = [
      '╔══════════════════════════════╗',
      '║    📢 SIARAN RONDA          ║',
      '╠══════════════════════════════╣',
      `║ ${message.slice(0, 200)}`,
      '║',
      '║ Tagging semua anggota...',
      '╚══════════════════════════════╝',
      '',
      body,
      '',
      CREDIT,
    ].join('\n');

    await ctx.reply(text);
  } catch (err) {
    console.error('[ronda] error:', err.message);
    await ctx.reply(`❌ Ronda gagal: ${err.message}`);
  }
}

/* ============================================================
 *  5. SIMI-SIMI  (.simi <pesan>)
 * ============================================================ */

const simiCompiled = simiDB
  .filter((e) => !e.FALLBACK)
  .map((entry) => ({
    regexes: entry.keys
      .map((k) => {
        try {
          return new RegExp(k, 'i');
        } catch (err) {
          console.error('[simi] regex invalid:', k, err.message);
          return null;
        }
      })
      .filter(Boolean),
    replies: entry.replies,
  }))
  .filter((e) => e.regexes.length);

async function simiCmd(ctx) {
  try {
    const input = (ctx.rawArgs || []).join(' ').trim();
    if (!input) {
      return ctx.reply(
        '🤖 *Cara pakai*: `.simi <pesan>`\n' +
          'Contoh: `.simi halo bot`\n' +
          '_Simi-simi itu nggak paling pintar, tapi jujur._'
      );
    }

    const lower = input.toLowerCase();
    let matched = null;
    for (const entry of simiCompiled) {
      if (entry.regexes.some((r) => r.test(lower))) {
        matched = entry;
        break;
      }
    }

    const pool = matched ? matched.replies : simiDB.FALLBACK;
    const reply = pool[Math.floor(Math.random() * pool.length)];

    await ctx.reply(reply);
    await sleep(300);
    if (Math.random() < 0.25) {
      await ctx.reply(simiDB.FALLBACK[Math.floor(Math.random() * simiDB.FALLBACK.length)]);
    }
  } catch (err) {
    console.error('[simi] error:', err.message);
    await ctx.reply(`❌ Simi error: ${err.message}`);
  }
}

/* ============================================================
 *  6. PASANGAN / WETON  (.pasangan / .cekin / .jodoh)
 * ============================================================ */

async function pasanganCmd(ctx) {
  try {
    const raw = (ctx.rawArgs || []).join(' ').trim();

    // Format: "A & B", "A love B", "A dengan B"
    const parts = raw
      .split(/\s*(?:&|dan|love|with|x|dan)\s*/i)
      .map((s) => s.trim())
      .filter(Boolean);

    let nameA;
    let nameB;

    if (parts.length >= 2) {
      [nameA, nameB] = parts;
    } else {
          'Tanpa nama juga boleh — nanti aku pasangkan kamu sama "takdir".'
      nameA = ctx.name || 'Kamu';
      nameB = parts[0] || 'Takdir';
    }

    if (!nameA || !nameB) {
      return ctx.reply(
        '💘 *Cara pakai*: `.pasangan <nama1> & <nama2>`\n' +
          'Contoh: `.pasangan Okez & Citra`\n' +
          'Tanpa nama juga boleh — nanti aku pasangkan kamu sama "takdir".'
      );
    }

    const r = couple.calculate(nameA, nameB);

    const zodiacLine =
      `${r.zodiac.a.emoji} ${r.zodiac.a.name} + ${r.zodiac.b.emoji} ${r.zodiac.b.name}` +
      (r.zodiac.same ? ' — zodiak SAMA!' : '') +
      (r.zodiac.elementMatch ? ` (elemen sama: ${r.zodiac.element})` : '');

    const wetonLine =
      `Weton ${r.weton.a} + ${r.weton.b}` +
      (r.weton.same ? ' — WETON SAMA, cocok banget!' : '');

    const barLine = (label, score) => `  ${label.padEnd(16)} ${couple.bar(score)}`;

    await ctx.reply(
      [
        '╭━━━〔 *💘 PASANGAN JODOH* 〕━━━╮',
        '',
        `*${nameA}*  ❤  *${nameB}*`,
        '',
        `*KECOCOKAN: ${r.percent}%*`,
        couple.bar(Math.min(3, Math.round((r.percent / 100) * 3))),
        '',
        '*RAMALAN*',
        r.ramalan,
        '',
        '*DETAIL*',
        zodiacLine,
        wetonLine,
        '',
        '*SKOR*',
        barLine('komunikasi', r.bars.komunikasi),
        barLine('kepercayaan', r.bars.kepercayaan),
        barLine('ketawa', r.bars.ketawa),
        barLine('kesepakatan', r.bars.kesepakatan),
        '',
        '_Hash SHA256, jadi pasangan sama = skor sama._',
        CREDIT,
        '╰━━━━━━━━━━━━━━━━━━━━',
      ].join('\n')
    );
  } catch (err) {
    console.error('[pasangan] error:', err.message);
    await ctx.reply(`❌ Gagal hitung: ${err.message}`);
  }
}

module.exports = {
  // stiker
  sticker: stickerCmd,
  s: stickerCmd,
  stiker: stikerCmd,
  stikerwm: stikerCmd,
  // reminder
  reminder: reminderCmd,
  remind: reminderCmd,
  ingatkan: reminderCmd,
  // bridge
  bridge: bridgeStatusCmd,
  pingbridge: bridgeStatusCmd,
  statusbridge: bridgeStatusCmd,
  // ronda
  ronda: rondaCmd,
  alarm: rondaCmd,
  // simi
  simi: simiCmd,
  // pasangan
  pasangan: pasanganCmd,
  jodoh: pasanganCmd,
  pasanganRandom: pasanganCmd,
  // helper internals (untuk test)
  _parseDuration: parseDuration,
  _splitCaption: splitCaption,
  _simiCompiled: simiCompiled,
};
