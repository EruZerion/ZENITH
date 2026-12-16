'use strict';

/**
 * ============================================================
 *  SAWERIA INTEGRATION — GMARBOT / ZENITH
 *  Pemilah kategori transaksi Saweria + broadcast WhatsApp.
 *
 *  Endpoint : POST /saweria-webhook  (lihat saweriaServer.js)
 *  Host     : https://gun4wx.bot-keep.xyz
 *
 *  Kategori yang didukung (field `type` / `category` di payload):
 *    - donasi   (default; donasi murni / tip)
 *    - topup    (top up game)
 *    - toko     (pembelian merchandise / item digital)
 *    - wishlist (bantu penuhi target pengembangan bot)
 *
 *  Target notifikasi disimpan di state.db.saweriaTargets (array JID,
 *  boleh JID grup @g.us atau chat pribadi @s.whatsapp.net).
 *  Kelola lewat command .set-donasi / .remove-donasi.
 * ============================================================
 */

const state = require('./state');
const { sendText } = require('./safeSend');

/** Link resmi Saweria. */
const SAWERIA_LINK = 'https://saweria.co/arfanCHECKOut777';

/** Base host server (dipakai untuk log & health check). */
const BASE_HOST = 'https://gun4wx.bot-keep.xyz';

/** Label rapi per kategori, dipakai di pesan broadcast & Discord. */
const CATEGORY_LABELS = {
  donasi: '☕ Dukungan / Tip',
  topup: '💎 Top Up Game',
  toko: '📦 Toko / Merchandise',
  wishlist: '🎁 Wishlist',
};

/** Alias payload Saweria -> kategori baku. */
const CATEGORY_ALIASES = {
  donasi: 'donasi', donate: 'donasi', donation: 'donasi',
  tip: 'donasi', dukungan: 'donasi', support: 'donasi',
  topup: 'topup', 'top-up': 'topup', 'top up': 'topup',
  top_up: 'topup', topupgame: 'topup', 'topup game': 'topup',
  game: 'topup',
  toko: 'toko', store: 'toko', shop: 'toko',
  merchandise: 'toko', merch: 'toko', product: 'toko',
  wishlist: 'wishlist', wish: 'wishlist', 'wish-list': 'wishlist',
};

/**
 * Normalkan jenis transaksi dari payload jadi salah satu kategori baku.
 * Apa pun yang tidak dikenal dianggap donasi umum.
 */
function normalizeCategory(raw) {
  const key = String(raw || '').trim().toLowerCase();
  return CATEGORY_ALIASES[key] || 'donasi';
}

/** Angka aman: terima number, string "Rp 10.000", atau nilai kosong. */
function toAmount(value) {
  if (typeof value === 'number') return Number.isFinite(value) ? value : 0;
  const digits = String(value || '').replace(/[^\d]/g, '');
  return digits ? parseInt(digits, 10) : 0;
}

/** Format rupiah gaya Indonesia: 150000 -> "150.000". */
function formatAmount(value) {
  return new Intl.NumberFormat('id-ID').format(toAmount(value));
}

/**
 * Parsing payload Saweria -> objek transaksi siap format.
 *
 * Field yang dibaca (fallback berurutan):
 *   - donor_name / nama  -> "Anonim" bila kosong
 *   - amount_raw / amount -> number, aman terhadap string "Rp 10.000"
 *   - message / msg       -> pesan kustom dari donor
 *   - type / category     -> kategori transaksi (default "donasi")
 */
function parsePayload(body) {
  const src = body && typeof body === 'object' ? body : {};
  const donorRaw = src.donor_name != null ? src.donor_name : src.nama;
  const donorName = String(donorRaw || '').trim() || 'Anonim';
  const amountRaw = toAmount(src.amount_raw != null ? src.amount_raw : src.amount);
  const message = String(src.message != null ? src.message : (src.msg || '')).trim();
  const category = normalizeCategory(src.type != null ? src.type : src.category);
  return {
    donor_name: donorName,
    amount_raw: amountRaw,
    amount_formatted: formatAmount(amountRaw),
    message,
    category,
  };
}

/**
 * Format pesan broadcast WhatsApp BERDASARKAN KATEGORI.
 *
 * - donasi   -> template "DONASI BARU MASUK"
 * - topup / toko / wishlist -> template "TRANSAKSI / DUKUNGAN BARU"
 */
function formatBroadcast(tx) {
  const donor = sanitize(tx.donor_name);
  const amount = tx.amount_formatted;
  const message = sanitize(tx.message);
  const isDonation = tx.category === 'donasi';

  const head = isDonation
    ? '🎉 *DONASI BARU MASUK!* 🎉\n\n'
      + 'Terima kasih kepada *' + donor + '* yang telah mendukung GMARBOT Zenith! ✨\n\n'
      + '💰 *Jumlah:* Rp ' + amount + '\n'
      + '💬 *Pesan:* "' + message + '"'
    : '🛍️ *TRANSAKSI / DUKUNGAN BARU!* 🛍️\n\n'
      + 'Terima kasih kepada *' + donor + '* atas dukungannya! ✨\n\n'
      + '📌 *Kategori:* ' + CATEGORY_LABELS[tx.category] + '\n'
      + '💰 *Nominal:* Rp ' + amount + '\n'
      + '📝 *Keterangan/Pesan:* "' + message + '"';

  const footer = isDonation
    ? '_Saweria Integration • Powered by Zenith_'
    : '_GMARBOT & Zenith Store • Saweria_';

  return head + '\n\n──────────────────────\n' + footer;
}

/** Payload Discord (cross-platform notification). */
function formatDiscord(tx) {
  const amount = tx.amount_formatted;
  const isDonation = tx.category === 'donasi';
  const title = isDonation
    ? '🎉 **DONASI SAWERIA BARU!**'
    : '🛍️ **TRANSAKSI SAWERIA BARU — ' + CATEGORY_LABELS[tx.category] + '**';
  return [
    title,
    '**Dari:** ' + sanitize(tx.donor_name),
    '**Nominal:** Rp ' + amount,
    '**Pesan:** "' + sanitize(tx.message) + '"',
  ].join('\n');
}

/** Rapikan nama/pesan donor supaya aman di pesan WhatsApp. */
function sanitize(text) {
  const s = String(text == null ? '' : text).replace(/[\r\n\t]+/g, ' ').trim();
  return s.length > 300 ? s.slice(0, 297) + '…' : (s || '-');
}

/* ============================================================
 *  TARGET NOTIFIKASI (JID penerima broadcast)
 *  Disimpan di state.db.saweriaTargets — array of JID string.
 * ============================================================ */

/** Ambil daftar target + bersihkan JID invalid di database (on startup). */
function getTargets() {
  if (!Array.isArray(state.db.saweriaTargets)) state.db.saweriaTargets = [];
  const clean = state.db.saweriaTargets.filter((jid) => {
    const key = normalizeJid(String(jid || ''));
    return Boolean(key);
  });
  if (clean.length !== state.db.saweriaTargets.length) {
    state.db.saweriaTargets = clean;
    state.save();
  }
  return state.db.saweriaTargets;
}

/** Tambah JID target. false bila sudah terdaftar / JID invalid. */
function addTarget(jid) {
  const key = normalizeJid(jid);
  if (!key) return false;
  const targets = getTargets();
  if (targets.includes(key)) return false;
  targets.push(key);
  state.save();
  return true;
}

/** Hapus JID target. false bila tidak ada di daftar. */
function removeTarget(jid) {
  const key = normalizeJid(jid);
  if (!key) return false;
  const targets = state.db.saweriaTargets;
  const i = targets.indexOf(key);
  if (i === -1) return false;
  targets.splice(i, 1);
  state.save();
  return true;
}

/** Normalisasi JID: hapus suffix device, tolak @lid, hanya izinkan @g.us / @s.whatsapp.net. */
function normalizeJid(jid) {
  const s = String(jid || '').trim();
  if (!s) return '';
  if (s.endsWith('@lid')) return '';
  const clean = s.replace(/:\d+(?=@|$)/g, '');
  return (clean.endsWith('@g.us') || clean.endsWith('@s.whatsapp.net')) ? clean : '';
}

/* ============================================================
 *  BROADCAST WHATSAPP
 *  Kirim ke semua target dengan jeda 350ms (sama dengan .broadcast
 *  owner) supaya tidak kena rate limit WhatsApp.
 *  Memakai sendText dari safeSend: tidak pernah melempar error,
 *  JID yang ditolak otomatis di-skip.
 * ============================================================ */

const BROADCAST_DELAY_MS = 350;

async function broadcastToWaTargets(sock, text) {
  const targets = getTargets();
  const summary = { total: targets.length, ok: 0, fail: 0 };
  if (!targets.length || !text) return summary;

  for (const jid of targets) {
    try {
      const res = await sendText(sock, jid, text);
      if (res) summary.ok += 1;
      else summary.fail += 1;
    } catch (err) {
      console.error(`[saweria] broadcast ke ${jid} gagal:`, err.message);
      summary.fail += 1;
    }
    // Jeda antar kirim supaya tidak dispar rate limit WhatsApp.
    await new Promise((r) => setTimeout(r, BROADCAST_DELAY_MS));
  }
  return summary;
}

/* ============================================================
 *  CROSS-POST DISCORD
 *  Notifikasi simultan ke channel Discord via webhook URL.
 *  Memakai native fetch (Node 18+) — TIDAK menambah dependency.
 *  Gagal disconnect Discord TIDAK menggagalkan broadcast WhatsApp.
 * ============================================================ */

const DISCORD_TIMEOUT_MS = 8000;

async function postToDiscord(tx) {
  const url = String(process.env.DISCORD_WEBHOOK_URL || '').trim();
  if (!url) return { skipped: true, ok: false };

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), DISCORD_TIMEOUT_MS);
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ content: formatDiscord(tx) }),
      signal: controller.signal,
    });
    return { skipped: false, ok: res.ok, status: res.status };
  } catch (err) {
    console.warn('[saweria] cross-post Discord gagal:', err.message);
    return { skipped: false, ok: false, error: err.message };
  } finally {
    clearTimeout(timer);
  }
}

module.exports = {
  SAWERIA_LINK,
  BASE_HOST,
  CATEGORY_LABELS,
  normalizeCategory,
  toAmount,
  formatAmount,
  parsePayload,
  formatBroadcast,
  formatDiscord,
  sanitize,
  getTargets,
  addTarget,
  removeTarget,
  normalizeJid,
  broadcastToWaTargets,
  postToDiscord,
  BROADCAST_DELAY_MS,
};
