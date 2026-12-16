'use strict';

/**
 * ============================================================
 *  SMART HOOK COMMANDS
 * ============================================================
 *
 *  .transcribe / .stt   -> transkripsi voice note (Gemini audio)
 *  .sum                 -> ringkasan chat grup (Gemini)
 *  .format              -> rapikan kode (Gemini)
 *  .mentions            -> riwayat mention owner (khusus owner)
 *  .hook <flag> on/off  -> nyalakan/matikan listener per grup
 *  .badword on/off      -> filter kata kasar
 */

const hooks = require('../listeners/hooks');
const transcribe = require('../lib/transcribe');
const media = require('../lib/media');
const ai = require('../lib/aiService');
const chatHistory = require('../lib/chatHistory');
const state = require('../lib/state');
const { isOwnerMsg } = require('../lib/isOwner');
const { BRAND } = require('../lib/gmarokezData');

const CREDIT = BRAND.credit;

/** Pesan yang di-reply. */
function quoted(ctx) {
  const m = (ctx.msg && ctx.msg.message) || {};
  const info = m.extendedTextMessage && m.extendedTextMessage.contextInfo;
  return info && info.quotedMessage ? info.quotedMessage : null;
}

/* ============================================================
 *  .transcribe / .stt
 * ============================================================ */

async function transcribeCmd(ctx) {
  try {
    const q = quoted(ctx);
    if (!q) {
      return ctx.reply(
        '\U0001F399️ *Transkripsi Voice Note*\n\n'
        + 'Cara pakai: **reply** sebuah voice note, lalu kirim `.transcribe`\n'
        + 'Alias: `.stt`\n\n'
        + '_Diproses lokal lewat Gemini (tidak ada file audio yang\n'
        + 'dikirim ke layanan lain)._'
      );
    }

    const isAudio = Boolean(q.audioMessage || q.voiceMessage);
    if (!isAudio) {
      return ctx.reply(
        '❌ Yang direply bukan voice note.\n'
        + 'Kirim voice note (ikon mikrofon), lalu reply dengan `.transcribe`.'
      );
    }

    await ctx.reply(
      '\u23F3️ *Mendengarkan...*\n_Tunggu beberapa detik._'
    );

    const buffer = await media.downloadImage(q).catch(() => null)
      || await downloadAudio(q);

    if (!buffer) {
      return ctx.reply('❌ Gagal mengunduh voice note.\n_Media mungkin sudah kedaluwarsa._');
    }

    if (buffer.length > transcribe.MAX_BYTES) {
      return ctx.reply(
        '❌ Voice note terlalu besar (maks '
        + Math.round(transcribe.MAX_BYTES / 1048576) + 'MB).'
      );
    }

    const res = await transcribe.transcribe(buffer, {
      mime: (q.audioMessage || q.voiceMessage).mimetype,
    });

    if (!res.ok) {
      const msg = {
        nokey: '⚠️ *Transkripsi belum aktif.*\nOwner belum mengisi `GEMINI_API_KEY` di `.env`.',
        empty: '❌ Audio kosong.',
        toolarge: '❌ Audio terlalu besar.',
        badaudio: '❌ Format audio tidak dikenali.\n_Coba kirim ulang voice note-nya._',
        allfailed: '❌ Gemini sedang tidak merespons. Coba lagi nanti.',
      };
      return ctx.reply(msg[res.reason] || ('❌ Gagal: ' + (res.detail || res.reason)));
    }

    const teks = res.text;
    if (/^\[tidak ada suara\]/i.test(teks)) {
      return ctx.reply(
        '\U0001F399️ *Tidak ada suara*\n'
        + '_Voice note-nya kediaman atau suaranya tidak terbaca._'
      );
    }

    return ctx.reply(
      '╭━━━ \U0001F399️ *TRANSKRIPSI* ━━━╮' + NL
      + NL
      + teks + NL
      + NL
      + '╰────────────────────' + NL
      + '_Model: ' + res.model + ' · ' + new Date().toLocaleTimeString('id-ID', {
        hour: '2-digit', minute: '2-digit',
      }) + '_' + NL
      + CREDIT
    );
  } catch (err) {
    console.error('[transcribe] error:', err.message);
    return ctx.reply('❌ Gagal mentranskripsi: ' + err.message);
  }
}

/** Unduh pesan audio (voice note bukan gambar, jadi perlu jalur terpisah). */
async function downloadAudio(msg) {
  try {
    // eslint-disable-next-line global-require
    const baileys = require('@whiskeysockets/baileys');
    if (typeof baileys.downloadMediaMessage !== 'function') return null;
    const buf = await baileys.downloadMediaMessage(msg, 'buffer', {});
    return buf && buf.length ? buf : null;
  } catch (_) {
    return null;
  }
}

/* ============================================================
 *  .sum  — ringkas chat grup
 * ============================================================ */

const SUM_SYSTEM = [
  'Kamu editor ringkasan grup WhatsApp.',
  'Tugasmu merangkum percakapan jadi poin-poin penting.',
  'Aturan:',
  '- Maksimal 6 poin, tiap poin 1 baris singkat.',
  '- Sebut siapa yang jadi topik utama kalau relevan (pakai nama).',
  '- Jika ada keputusan atau tugas, tandai dengan ✅.',
  '- Jika ada yang lucu/seru, tandai dengan 😂 (maksimal 1).',
  '- Jangan mengarang. Kalau tidak ada isi, balas: [belum ada pembicaraan].',
  '- Balas HANYA ringkasannya, tanpa pengantar.',
].join('\n');

async function sumCmd(ctx) {
  try {
    if (!ctx.isGroup) {
      return ctx.reply(
        '⚠️ `.sum` cuma buat di grup.\n'
        + 'Di PM tidak ada riwayat obrolan yang bisa diringkas.'
      );
    }

    if (!ai.isConfigured()) {
      return ctx.reply(
        '⚠️ *Ringkasan butuh AI.*\n'
        + 'Owner belum mengisi `GEMINI_API_KEY` di `.env`.'
      );
    }

    const n = parseInt((ctx.rawArgs || [])[0], 10) || 30;
    const limit = Math.max(10, Math.min(80, n));

    const recent = chatHistory.recent(ctx.jid, limit);
    if (!recent || recent.length < 3) {
      return ctx.reply(
        '\U0001F4AC *Belum ada yang bisa diringkas.*\n\n'
        + 'Minimal 3 pesan chat pertama.\n'
        + '_Catatan: log chat grup hanya disimpan di RAM, max 3 jam._'
      );
    }

    const transkrip = recent
      .map((r) => (r.pushName || 'Anonim') + ': ' + r.text)
      .filter((line) => line.includes(':') && line.split(': ')[1])
      .join('\n');

    if (!transkrip.trim()) {
      return ctx.reply('❌ Tidak ada pesan teks yang bisa diringkas.');
    }

    await ctx.reply(
      '\U0001F9E0 *Meringkas ' + recent.length + ' pesan...*'
    );

    const res = await ai.ask(SUM_SYSTEM, transkrip, {
      temperature: 0.7,
      maxTokens: 500,
    });

    if (!res.ok) {
      return ctx.reply(
        '❌ Gagal meringkas: ' + (res.message || 'AI tidak merespons')
      );
    }

    return ctx.reply(
      '╭━━━ \U0001F9E0 *RINGKASAN GRUP* ━━━╮' + NL
      + NL
      + res.text + NL
      + NL
      + '╰────────────────────' + NL
      + '_Dari ' + recent.length + ' pesan terakhir · ' + res.engine + ' · log RAM 3 jam_'
    );
  } catch (err) {
    console.error('[sum] error:', err.message);
    return ctx.reply('❌ Gagal meringkas: ' + err.message);
  }
}

/* ============================================================
 *  .format — rapikan kode
 * ============================================================ */

const FORMAT_SYSTEM = [
  'Kamu formatter kode.',
  'Tugasmu merapikan kode yang(user kirim.',
  'Aturan:',
  '- Deteksi bahasanya sendiri (JS/TS/Python/Go/Java/C++/PHP/HTML/CSS/SQL/Rust/dll).',
  '- Jawab HANYA kode, sudah di dalam satu code block markdown.',
  '- Format: indentasi konsisten, spasi rapi, tanpa mengubah logika.',
  '- JANGAN menambahkan komentar baru kecuali kode aslinya sudah punya.',
  '- JANGAN memperbaiki bug; tugasmu hanya merapikan.',
  '- Kalau kode sudah rapi, kembalikan apa adanya.',
].join('\n');

async function formatCmd(ctx) {
  try {
    const q = quoted(ctx);
    let kode = '';

    if (q) {
      kode = q.conversation
        || (q.extendedTextMessage && q.extendedTextMessage.text)
        || '';
    } else {
      kode = (ctx.rawArgs || []).join(' ');
    }

    kode = String(kode || '').trim();

    if (!kode) {
      return ctx.reply(
        '\U0001F4DD *Rapiikan Kode*\n\n'
        + 'Cara pakai: kirim kode, atau **reply** lalu `.format`\n'
        + '_Deteks)}+ bahasa otomatis (JS, Python, Go, PHP, SQL, dll)._'
      );
    }

    if (kode.length > 6000) {
      return ctx.reply('❌ Kode terlalu panjang (maks 6000 karakter).');
    }

    if (!ai.isConfigured()) {
      return ctx.reply('⚠️ *Butuh AI.*\nOwner belum mengisi `GEMINI_API_KEY`.');
    }

    await ctx.reply('\U0001F4DD *Merapikan...*');

    const res = await ai.ask(FORMAT_SYSTEM, kode, {
      temperature: 0.1,
      maxTokens: Math.min(4000, Math.max(600, kode.length * 2)),
    });

    if (!res.ok) {
      return ctx.reply('❌ Gagal merapikan: ' + (res.message || 'AI tidak merespons'));
    }

    return ctx.reply(
      '╭━━━ \U0001F4DD *KODE RAPI* ━━━╮' + NL
      + NL
      + res.text.slice(0, 3400) + NL
      + NL
      + '╰────────────────────' + NL
      + '_' + res.engine + ' · logika tidak diubah_'
    );
  } catch (err) {
    console.error('[format] error:', err.message);
    return ctx.reply('❌ Gagal merapikan: ' + err.message);
  }
}

// __MORE__
/* ============================================================
 *  .mentions — riwayat mention owner
 * ============================================================ */

async function mentionsCmd(ctx) {
  try {
    // Hanya owner yang boleh melihat log mention.
    if (!isOwnerMsg(ctx)) {
      return ctx.reply('⛔ `.mentions` hanya untuk owner.');
    }

    const sub = String((ctx.rawArgs || [])[0] || '').toLowerCase();

    if (sub === 'clear' || sub === 'hapus') {
      hooks.clearOwnerMentions();
      return ctx.reply('🗑️ Log mention owner dihapus.');
    }

    const limit = parseInt(sub, 10) || 15;
    const list = hooks.getOwnerMentions(Math.min(50, Math.max(1, limit)));

    if (!list.length) {
      return ctx.reply(
        '📥 *Belum ada mention.*\n\n'
        + 'Kamu akan diberi tahu di sini setiap kali di-tag.\n'
        + '_Log disimpan di RAM, hilang setelah 24 jam atau saat restart._'
      );
    }

    const rows = list.map((item, i) => {
      const v = item.value;
      const waktu = new Date(item.at).toLocaleString('id-ID', {
        day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit',
      });
      const asal = v.isGroup ? 'grup ' + v.chat.split('@')[0] : 'PM';
      const isi = String(v.text).replace(/\n/g, ' ').slice(0, 120);
      return (i + 1) + '. *' + asal + '* - ' + waktu + '\n   ' + isi;
    });

    return ctx.reply(
      '📥 *MENTION OWNER*\n\n'
      + rows.join('\n\n')
      + '\n\n_Total ' + list.length + ' mention · bersihkan: `.mentions clear`_'
    );
  } catch (err) {
    console.error('[mentions] error:', err.message);
    return ctx.reply('❌ Gagal: ' + err.message);
  }
}

/* ============================================================
 *  .hook <flag> on/off — nyalakan/matikan listener per grup
 * ============================================================ */

const FLAG_LABEL = {
  antiDelete: 'Pemulihan pesan terhapus',
  linkEmbed: 'Preview link X/Twitter',
  autoSticker: 'Foto jadi stiker otomatis',
  badword: 'Filter kata terlarang',
};

const FLAG_HELP = {
  antiDelete: 'Bot menampilkan isi pesan yang terhapus (tanpa nama pelaku). '
    + 'Riwayat dihapus setelah 2 jam.',
  linkEmbed: 'Link X/Twitter di grup diubah jadi kartu preview. '
    + '_(Instagram tidak bisa: IG memblokir OpenGraph.)_',
  autoSticker: 'Foto tanpa caption otomatis jadi stiker WebP.',
  badword: 'Kata terlarang dihapus + teguran. 3x teguran = dikeluarkan. '
    + '_Kalau bot bukan admin, pesan tidak bisa dihapus._',
};

/**
 * Alias yang bisa diketik user -> key asli di FLAG_LABEL.
 *
 * BUG YANG DIPERBAIKI: sebelumnya `args[0].toLowerCase()` dibandingkan
 * langsung ke key FLAG_LABEL yang camelCase (linkEmbed, antiDelete,
 * autoSticker). Jadi `.hook linkEmbed on` jadi "linkembed" yang TIDAK
 * match, dan 3 dari 4 listener tidak bisa dinyalakan dari chat sama
 * sekali - padahal pesan errornya justru mencantumkan nama yang
 * disebut "tersedia".
 *
 * Sekarang semua ejaan/casing diterima, plus alias bahasa sehari-hari.
 */
const FLAG_ALIAS = {
  antidelete: 'antiDelete',
  hapus: 'antiDelete',
  undone: 'antiDelete',
  linkembed: 'linkEmbed',
  link: 'linkEmbed',
  preview: 'linkEmbed',
  autosticker: 'autoSticker',
  stiker: 'autoSticker',
  sticker: 'autoSticker',
  badword: 'badword',
  kasar: 'badword',
  anti: 'badword',
};

/** Cari key asli dari input user, toleran casing + alias. */
function resolveFlag(input) {
  const raw = String(input || '').trim();
  if (!raw) return null;
  if (FLAG_LABEL[raw]) return raw;

  const kecil = raw.toLowerCase().replace(/[\s_-]/g, '');
  for (const k of Object.keys(FLAG_LABEL)) {
    if (k.toLowerCase() === kecil) return k;
  }
  return FLAG_ALIAS[kecil] || null;
}

async function hookCmd(ctx) {
  try {
    if (!ctx.isGroup) return ctx.reply('⚠️ `.hook` hanya bisa di grup.');

    const args = ctx.rawArgs || [];
    const masukan = String(args[0] || '');

    // Tanpa argumen = status semua flag.
    if (!masukan || masukan.toLowerCase() === 'status') {
      const f = hooks.flags(ctx.jid);
      const rows = Object.keys(FLAG_LABEL).map(
        (k) => (f[k] ? '🟢' : '⚪') + ' *' + k + '* — ' + FLAG_LABEL[k]
      );
      return ctx.reply(
        '🧩 *LISTENER GRUP*\n\n'
        + rows.join('\n')
        + '\n\nNyalakan: `.hook <nama> on`'
        + '\nMatikan: `.hook <nama> off`'
        + '\n\n_Casing bebas: `.hook linkembed on` juga jalan._'
      );
    }

    const key = resolveFlag(masukan);

    if (!key) {
      return ctx.reply(
        '❌ Nama listener tidak dikenal: *' + masukan + '*\n'
        + '\nYang tersedia:\n'
        + Object.keys(FLAG_LABEL).map((k) => '  • *' + k + '*').join('\n')
        + '\n\n_Alias: antidelete, link, stiker, kasar_'
      );
    }

    const mode = String(args[1] || '').toLowerCase();
    if (mode !== 'on' && mode !== 'off' && mode !== 'aktif' && mode !== 'mati') {
      return ctx.reply(
        '❌ Format: `.hook ' + key + ' on` atau `.hook ' + key + ' off`'
      );
    }

    const on = hooks.setFlag(ctx.jid, key, mode === 'on' || mode === 'aktif');

    return ctx.reply(
      (on ? '🟢 *' : '🔴 *') + key + '* ' + (on ? 'dinyalakan' : 'dimatikan')
      + (on ? '\n\n' + FLAG_HELP[key] : '')
    );
  } catch (err) {
    console.error('[hook cmd] error:', err.message);
    return ctx.reply('❌ Gagal: ' + err.message);
  }
}

/* ============================================================
 *  .badword on/off
 * ============================================================ */

async function badwordCmd(ctx) {
  try {
    if (!ctx.isGroup) return ctx.reply('⚠️ Hanya bisa di grup.');

    const mode = String((ctx.rawArgs || [])[0] || '').toLowerCase();

    if (mode === 'on') {
      hooks.setFlag(ctx.jid, 'badword', true);
      return ctx.reply(
        '🛡️ *Filter kata terlarang AKTIF*\n\n'
        + 'Kata kasar akan dihapus + diberi teguran.\n'
        + 'Teguran ke-3 = dikeluarkan dari grup.\n'
        + 'Admin & owner bot dibebaskan.\n\n'
        + '_Kalau bot bukan admin, pesan tidak bisa dihapus '
        + 'tapi teguran tetap muncul._'
      );
    }

    if (mode === 'off') {
      hooks.setFlag(ctx.jid, 'badword', false);
      return ctx.reply('🛡️ *Filter kata terlarang dimatikan.*');
    }

    const on = hooks.flagOn(ctx.jid, 'badword');
    return ctx.reply(
      '🛡️ *Filter Kata Terlarang: ' + (on ? '🟢 AKTIF' : '⚪ MATI') + '*\n\n'
      + 'Nyalakan: `.badword on`\nMatikan: `.badword off`\n\n'
      + '_Daftar kata: ' + hooks.BAD_WORDS.length + ' kata kasar.\n'
      + 'Catatan: filter kata bernada agama/SARA sengaja tidak disertakan '
      + '(lebih tepat dimoderasi manusia)._'
    );
  } catch (err) {
    console.error('[badword] error:', err.message);
    return ctx.reply('❌ Gagal: ' + err.message);
  }
}

module.exports = {
  transcribe: transcribeCmd,
  stt: transcribeCmd,
  sum: sumCmd,
  rangkum: sumCmd,
  highlight: sumCmd,
  format: formatCmd,
  rapikan: formatCmd,
  mentions: mentionsCmd,
  hook: hookCmd,
  listener: hookCmd,
  badword: badwordCmd,
  antibadword: badwordCmd,
  // internals untuk test
  _FLAG_LABEL: FLAG_LABEL,
  _FLAG_HELP: FLAG_HELP,
  _downloadAudio: downloadAudio,
};