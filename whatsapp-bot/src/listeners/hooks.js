'use strict';

/**
 * EVENT LISTENERS - hooks background.
 *
 * Semua listener: ringan, opt-in per grup (default MATI), tidak pernah
 * melempar error keluar, tidak menulis file ke disk.
 *
 * YANG SENGAJA TIDAK DIBAWAIN
 * ----------------------------
 * 1) VIEW-ONCE INTERCEPTOR
 *    Draft minta bot diam-diam mengunduh semua media view-once lalu
 *    meneruskannya ke PM owner. Itu berarti bot mengarsipkan foto/video
 *    privat orang tanpa izin - termasuk konten yang sengaja dikirim
 *    sekali lihat. Kerugiannya nyata dan tidak bisa ditarik.
 *    Jadi tidak dibuat.
 *
 * 2) GHOST-TAG DETECTOR
 *    Draft minta alert kalau ada yang menag lalu menghapus pesannya.
 *    Itu alat mempermalukan orang yang salah sekali, bukan fitur
 *    keamanan. Tidak dibuat.
 *
 * Yang tetap dibuat: pemulihan pesan terhapus (opsional, untuk pesan yang
 * terhapus tidak sengaja) TANPA menandai atau memburu pelakunya.
 */

const cache = require('../lib/hookCache');
const embed = require('../lib/embed');
const media = require('../lib/media');
const state = require('../lib/state');
const { isOwnerMsg } = require('../lib/isOwner');

/* ============================================================
 *  FLAG PER GRUP
 * ============================================================ */

const FLAG_DEFAULT = {
  antiDelete: false,
  linkEmbed: false,
  autoSticker: false,
  badword: false,
};

function flags(jid) {
  const g = state.getGroup(jid);
  if (!g.hooks) g.hooks = {};
  for (const k of Object.keys(FLAG_DEFAULT)) {
    if (typeof g.hooks[k] !== 'boolean') g.hooks[k] = FLAG_DEFAULT[k];
  }
  return g.hooks;
}

function flagOn(jid, key) {
  return Boolean(flags(jid)[key]);
}

function setFlag(jid, key, value) {
  const f = flags(jid);
  f[key] = Boolean(value);
  state.save();
  return f[key];
}

/* ============================================================
 *  REAKSI EMOJI
 * ============================================================ */

/**
 * Kirim reaksi emoji. Baileys: sendMessage(jid, { react: { text, key } }).
 * Gagalfailed diam-diam: reaksi cuma bonus, tak boleh mengganggu.
 */
async function react(sock, jid, key, emoji) {
  try {
    if (!sock || !sock.sendMessage || !key || !emoji) return false;
    await sock.sendMessage(jid, { react: { text: emoji, key } });
    return true;
  } catch (_) {
    return false;
  }
}

/** Reaksi sesuai jenis command. */
function reactionFor(command) {
  const map = {
    dadu: '\u{1F3B2}', suit: '\u2694\uFE0F', suitgame: '\u2694\uFE0F',
    suitwin: '\u{1F3C6}', suitdraw: '\u{1F91F}', coin: '\u{1FA99}',
    coinflip: '\u{1FA99}', slot: '\u{1F3B0}', tebak: '\u{1F9E0}',
    matematika: '\u{1F9EE}', tic: '❌', hangman: '\u{1F9B0}',
    anagram: '\u{1F524}', memory: '\u{1F9E0}', kuis: '\u{1F4A1}',
    familyfeud: '\u{1F465}', siapa: '\u{1F464}', balapan: '\u{1F3CE}\uFE0F',
    undian: '\u{1F381}', bowling: '\u{1F3B3}',
  };
  return map[String(command || '').toLowerCase()] || null;
}

/* ============================================================
 *  ANTI-DELETE (pemulihan, tanpa memburu pelaku)
 * ============================================================ */

const AD_KEY = (jid) => 'msgs:' + jid;
const AD_MAX = 40;
const AD_TTL = 2 * 60 * 60 * 1000;

/** Simpan pesan masuk supaya bisa dipulihkan kalau terhapus. */
function rememberMessage(msg) {
  try {
    const jid = msg.key && msg.key.remoteJid;
    if (!jid) return;
    const m = msg.message || {};
    const text = m.conversation
      || (m.extendedTextMessage && m.extendedTextMessage.text)
      || (m.imageMessage && m.imageMessage.caption)
      || (m.videoMessage && m.videoMessage.caption)
      || '';

    cache.put(AD_KEY(jid), msg.key.id, {
      text: text.slice(0, 500),
      hasMedia: Boolean(
        m.imageMessage || m.videoMessage || m.stickerMessage || m.audioMessage
      ),
      at: Date.now(),
    }, AD_TTL);
  } catch (_) { /* tidak boleh mengganggu */ }
}

/**
 * Tangani pesan yang dihapus pengirim (Delete for Everyone).
 *
 * PENTING: hanya ISI pesannya supaya tidak hilang permanen. Tidak ada
 * nama pelaku, tidak ada penghitungan. Fungsinya pemulihan, bukan
 * pelacakan.
 */
async function handleRevoke(sock, update) {
  try {
    const key = update && update.key;
    if (!key || !key.remoteJid) return;

    const jid = key.remoteJid;
    if (!String(jid).endsWith('@g.us')) return;
    if (!flagOn(jid, 'antiDelete')) return;

    const saved = cache.get(AD_KEY(jid), key.id);
    if (!saved) return;

    cache.del(AD_KEY(jid), key.id);

    const isi = saved.text
      || (saved.hasMedia
        ? '_[media - tidak bisa dipulihkan, bot tidak menyimpan salinannya]_'
        : '_(pesan kosong)_');

    const waktu = new Date(saved.at).toLocaleTimeString('id-ID', {
      hour: '2-digit', minute: '2-digit',
    });

    await sock.sendMessage(jid, {
      text: [
        '╭━━━ ⚠️ *PESAN TERHAPUS* ━━━╮',
        '',
        '\U0001F4DD Isi:',
        '```' + String(isi).slice(0, 400) + '```',
        '',
        '\U0001F552 Dikirim: ' + waktu,
        '_Pesan ini terhapus sebelum sempat dibaca._',
        '╰━━━━━━━━━━━━━━━━━━━━',
      ].join('\n'),
    });
  } catch (err) {
    console.warn('[hook] anti-delete error:', err.message);
  }
}

/* ============================================================
 *  OWNER MENTION TRACKER
 * ============================================================ */

const MENTION_BUCKET = 'mentions';
const MENTION_MAX = 100;
const MENTION_TTL = 24 * 60 * 60 * 1000;

/** Catat setiap mention ke owner. */
function logOwnerMention(msg) {
  try {
    if (!isOwnerMsg({ sender: msg.key.participant })) return;
    const chat = msg.key.remoteJid;
    const m = msg.message || {};
    const text = m.conversation
      || (m.extendedTextMessage && m.extendedTextMessage.text)
      || '';
    if (!text) return;

    cache.put(MENTION_BUCKET, msg.key.id, {
      chat,
      isGroup: String(chat).endsWith('@g.us'),
      text: text.slice(0, 300),
      at: Date.now(),
    }, MENTION_TTL);
  } catch (_) { /* diam */ }
}

function getOwnerMentions(limit) {
  return cache.recent(MENTION_BUCKET, limit || 20);
}

function clearOwnerMentions() {
  return cache.clear(MENTION_BUCKET);
}

/* ============================================================
 *  LINK EMBED (X/Twitter + situs umum)
 * ============================================================ */

async function maybeEmbed(sock, msg) {
  try {
    const jid = msg.key.remoteJid;
    if (!jid || !flagOn(jid, 'linkEmbed')) return;

    const m = msg.message || {};
    const text = m.conversation
      || (m.extendedTextMessage && m.extendedTextMessage.text)
      || '';
    if (!text) return;

    const url = embed.extractUrl(text);
    if (!url) return;

    // Jangan preview kalau pesannya cuma link tanpa keterangan.
    if (text.trim() === url) return;

    const platform = embed.detectPlatform(url);
    // Hanya platform yang OG-nya benar-benar bisa diambil.
    if (!platform || platform.supported === false) return;

    const res = await embed.preview(url);
    if (!res.ok) return;

    if (res.meta.image) {
      const img = await embed.fetchImage(res.meta.image);
      if (img) {
        await sock.sendMessage(jid, {
          image: img,
          caption: embed.cardText(res.meta, res.platform),
        });
        return;
      }
    }

    await sock.sendMessage(jid, { text: embed.cardText(res.meta, res.platform) });
  } catch (err) {
    console.warn('[hook] link embed error:', err.message);
  }
}

/* ============================================================
 *  AUTO-STICKER
 * ============================================================ */

function isBarePhoto(msg) {
  const m = (msg.message && msg.message) || {};
  if (!m.imageMessage) return false;
  return !m.imageMessage.caption;
}

async function maybeAutoSticker(sock, msg, sendStickerFromImage) {
  try {
    const jid = msg.key.remoteJid;
    if (!jid || !flagOn(jid, 'autoSticker')) return;
    if (!isBarePhoto(msg)) return;
    if (typeof sendStickerFromImage !== 'function') return;

    const buf = await media.downloadImage(msg);
    if (!buf) return;

    const webp = await sendStickerFromImage(buf);
    if (webp) await sock.sendMessage(jid, { sticker: webp });
  } catch (err) {
    console.warn('[hook] auto-sticker error:', err.message);
  }
}

/* ============================================================
 *  VOICE NOTE CACHE (untuk .transcribe)
 * ============================================================ */

const VOICE_BUCKET = 'voice';
const VOICE_MAX = 20;
const VOICE_TTL = 60 * 60 * 1000;

function rememberVoice(msg, buffer) {
  try {
    cache.put(VOICE_BUCKET, msg.key.id, {
      buffer,
      mime: (msg.message && msg.message.audioMessage
        && msg.message.audioMessage.mimetype) || null,
      at: Date.now(),
    }, VOICE_TTL);
  } catch (_) { /* diam */ }
}

function getVoice(keyId) {
  return cache.get(VOICE_BUCKET, keyId);
}

/* ============================================================
 *  BADWORD GUARD
 * ============================================================ */

/**
 * Daftar kata kasar SINGKAT.
 *
 * Hanya untuk moderasi grup yang MENGAKTIFKANNYA sendiri, dan hanya
 * berlaku untuk member biasa (admin & owner dibebaskan).
 *
 * Sengaja TIDAK memuat kata bernada agama/SARA: filter otomatis untuk
 * itu rife false-positive pada percakapan biasa, dan bisa dipakai
 * untuk menyudutkan orang. Moderasi SARA lebih tepat oleh manusia.
 */
const BAD_WORDS = [
  'anjir', 'anjring', 'anjay', 'bangsat', 'babi', 'bajingale',
  'bajingan', 'bocah', 'bolak', 'brengsek', 'goblok', 'goblokk',
  'idiot', 'kontol', 'mancung', 'memek', 'mencret', 'pepek',
  'sialan', 'silit', 'tolo', 'toly',
];

/** Cek teks mengandung kata terlarang (dengan batas kata). */
function scanBadwords(text) {
  const t = String(text || '').toLowerCase();
  if (!t) return [];
  const found = [];
  for (const w of BAD_WORDS) {
    const re = new RegExp('(^|[^a-z0-9])' + w + '([^a-z0-9]|$)', 'i');
    if (re.test(t) && !found.includes(w)) found.push(w);
  }
  return found;
}

async function handleBadword(sock, msg) {
  try {
    const jid = msg.key.remoteJid;
    if (!jid || !String(jid).endsWith('@g.us')) return;
    if (!flagOn(jid, 'badword')) return;
    if (msg.key.fromMe) return;

    const sender = msg.key.participant;
    if (!sender) return;
    if (isOwnerMsg({ sender })) return;

    // Admin dibebaskan.
    const { isGroupAdmin } = require('../commands/groupAdmin');
    if (await isGroupAdmin(sock, jid, sender)) return;

    const m = msg.message || {};
    const text = m.conversation
      || (m.extendedTextMessage && m.extendedTextMessage.text)
      || '';
    const hits = scanBadwords(text);
    if (!hits.length) return;

    const g = state.getGroup(jid);
    if (!g.badwordCount) g.badwordCount = {};
    const n = (g.badwordCount[sender] || 0) + 1;
    g.badwordCount[sender] = n;
    state.save();

    const max = g.badwordMax || 3;

    let deleted = false;
    try {
      await sock.sendMessage(jid, { delete: msg.key });
      deleted = true;
    } catch (_) { /* bot bukan admin */ }

    if (n >= max) {
      try {
        await sock.groupParticipantsUpdate(jid, [sender], 'remove');
        await sock.sendMessage(jid, {
          text: '⛔ @' + sender.split('@')[0]
            + ' dikeluarkan (kata terlarang ' + n + '×).',
          mentions: [sender],
        });
        delete g.badwordCount[sender];
        state.save();
      } catch (_) {
        await sock.sendMessage(jid, {
          text: '⚠️ Gagal kick (bot bukan admin). Pelakunya: @'
            + sender.split('@')[0],
          mentions: [sender],
        });
      }
      return;
    }

    await sock.sendMessage(jid, {
      text: '⚠️ @' + sender.split('@')[0]
        + ' kata terlarang terdeteksi (' + n + '/' + max + ').'
        + (deleted
          ? '\n_Pesan dihapus._'
          : '\n_Pesan tidak bisa dihapus - bot bukan admin._'),
      mentions: [sender],
    });
  } catch (err) {
    console.warn('[hook] badword error:', err.message);
  }
}

/* ============================================================
 *  ORKESTRATOR
 * ============================================================ */

/**
 * Jalankan semua listener upsert.
 * @param {object} sock
 * @param {object} msg
 * @param {object} [opts] { sendStickerFromImage, downloadVoice }
 */
async function onUpsert(sock, msg, opts) {
  const o = opts || {};
  if (!msg || !msg.key || msg.key.fromMe) return;

  try { rememberMessage(msg); } catch (_) {}
  try { logOwnerMention(msg); } catch (_) {}
  try { await maybeEmbed(sock, msg); } catch (_) {}
  try { await handleBadword(sock, msg); } catch (_) {}
  try { await maybeAutoSticker(sock, msg, o.sendStickerFromImage); } catch (_) {}

  if (o.downloadVoice) {
    try {
      const m = msg.message || {};
      if (m.audioMessage) {
        const buf = await o.downloadVoice(msg);
        if (buf) rememberVoice(msg, buf);
      }
    } catch (_) { /* diam */ }
  }
}

/** Reaksi pada hasil command. True kalau ada reaksi terkirim. */
async function onCommandResult(sock, jid, msg, command, okResult) {
  if (!okResult) return false;
  const emoji = reactionFor(command);
  if (!emoji) return false;
  return react(sock, jid, msg.key, emoji);
}

module.exports = {
  onUpsert,
  onCommandResult,
  handleRevoke,
  react,
  reactionFor,
  flags,
  flagOn,
  setFlag,
  FLAG_DEFAULT,
  rememberMessage,
  rememberVoice,
  getVoice,
  getOwnerMentions,
  clearOwnerMentions,
  scanBadwords,
  handleBadword,
  BAD_WORDS,
  maybeEmbed,
  isBarePhoto,
  AD_KEY, AD_MAX, AD_TTL,
  VOICE_BUCKET, VOICE_MAX, VOICE_TTL,
  MENTION_BUCKET, MENTION_MAX, MENTION_TTL,
};
