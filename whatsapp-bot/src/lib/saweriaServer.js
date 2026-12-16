'use strict';

/**
 * ============================================================
 *  SAWERIA WEBHOOK SERVER — GMARBOT / ZENITH
 *  Express listener untuk menerima callback Saweria.
 *
 *  Host   : 0.0.0.0
 *  Port   : process.env.SERVER_PORT || process.env.PORT || 34627
 *  Public : https://gun4wx.bot-keep.xyz/saweria-webhook
 *
 *  Endpoint:
 *    GET  /                -> health check (JSON)
 *    POST /saweria-webhook -> terima payload Saweria, broadcast WA
 *
 *  Catatan arsitektur:
 *  - index.js memanggil setSock(sock) SETIAP start() (reconnect
 *    Baileys membuat socket BARU). Server hanya di listen SEKALI;
 *    referensi socket yang dipakai broadcast selalu yang terbaru.
 *  - Autentikasi opsional: set env SAWERIA_WEBHOOK_SECRET lalu
 *    kirim header "x-saweria-secret: <secret>". Tanpa env = terbuka
 *    (cocok kalau endpoint hanya di belakang proxy).
 * ============================================================
 */

const express = require('express');
const saweria = require('./saweria');

const HOST = '0.0.0.0';
const DEFAULT_PORT = 34627;

/** Socket Baileys aktif (diperbarui oleh index.js tiap reconnect). */
let sock = null;
/** Server HTTP sudah listen atau belum. */
let server = null;

/** Daftarkan socket terbaru (dipanggil dari index.js saat start/reconnect). */
function setSock(newSock) {
  sock = newSock;
}

/** Apakah secret autentikasi disetel. */
function secretConfigured() {
  return Boolean(String(process.env.SAWERIA_WEBHOOK_SECRET || '').trim());
}

/** Cocokkan header x-saweria-secret dengan env. Selamat kalau env kosong. */
function authOk(req) {
  const secret = String(process.env.SAWERIA_WEBHOOK_SECRET || '').trim();
  if (!secret) return true;
  const got = String(req.get('x-saweria-secret') || '').trim();
  return Boolean(got) && got === secret;
}

/**
 * Handler utama POST /saweria-webhook.
 *
 * Alur: parse payload -> pilih template berdasar kategori ->
 * broadcast ke target WhatsApp -> cross-post ke Discord (opsional).
 *
 * Selalu balas 200 selama payload terbaca (Saweria tidak retry
 * kalau 2xx), 401 kalau secret tidak cocok, 500 kalau crash.
 */
async function handleWebhook(req, res) {
  try {
    if (!authOk(req)) {
      return res.status(401).json({ status: 'error', message: 'Secret tidak valid' });
    }

    const tx = saweria.parsePayload(req.body);
    const waMessage = saweria.formatBroadcast(tx);

    // 1) Broadcast ke WhatsApp target JID.
    const wa = await saweria.broadcastToWaTargets(sock, waMessage);

    // 2) Cross-post ke Discord bila URL dikonfigurasi.
    const discord = await saweria.postToDiscord(tx);

    console.log(
      '[saweria] ' + tx.category + ' Rp ' + tx.amount_formatted
      + ' dari ' + tx.donor_name
      + ' | WA ' + wa.ok + '/' + wa.total + ' ok'
      + (discord.skipped ? '' : ' | Discord ' + (discord.ok ? 'ok' : 'gagal'))
    );

    res.status(200).json({
      status: 'success',
      message: 'Broadcast executed',
      category: tx.category,
      wa_targets: wa,
      discord: discord.skipped ? 'skipped' : (discord.ok ? 'ok' : 'failed'),
    });
  } catch (error) {
    console.error('[saweria] Webhook Error:', error);
    res.status(500).json({ status: 'error', message: error.message });
  }
}

/**
 * Bangun Express app (tanpa listen) — dipakai server & tes.
 */
function buildApp() {
  const app = express();
  app.use(express.json({ limit: '256kb' }));

  app.get('/', (req, res) => {
    res.json({
      status: 'ok',
      service: 'GMARBOT Zenith Saweria Webhook',
      endpoint: 'POST /saweria-webhook',
      host: saweria.BASE_HOST,
      categories: Object.keys(saweria.CATEGORY_LABELS),
      wa_targets: saweria.getTargets().length,
      discord_crosspost: Boolean(String(process.env.DISCORD_WEBHOOK_URL || '').trim()),
      auth: secretConfigured() ? 'secret' : 'open',
    });
  });

  app.post('/saweria-webhook', handleWebhook);

  // JSON rusak / body bukan objek -> 400 rapi, bukan stack trace.
  app.use((err, req, res, next) => {
    if (err && (err.type === 'entity.parse.failed' || err instanceof SyntaxError)) {
      return res.status(400).json({ status: 'error', message: 'Payload JSON tidak valid' });
    }
    console.error('[saweria] express error:', err);
    res.status(500).json({ status: 'error', message: 'Internal server error' });
  });

  return app;
}

/**
 * Start HTTP listener (idempoten).
 *
 * Dipanggil dari index.js SETIAP kali koneksi Baileys dibuat ulang.
 * Listen hanya terjadi sekali; panggilan berikutnya hanya memperbarui
 * referensi socket (lihat setSock) sehingga broadcast selalu memakai
 * socket yang hidup.
 *
 * @returns {{running:boolean, port:number, reused:boolean}}
 */
function start(newSock) {
  if (newSock) setSock(newSock);

  if (server) {
    return { running: true, port: server.address()?.port || DEFAULT_PORT, reused: true };
  }

  const port = parseInt(process.env.SERVER_PORT || process.env.PORT || String(DEFAULT_PORT), 10) || DEFAULT_PORT;
  const app = buildApp();

  server = app.listen(port, HOST, () => {
    console.log('🌐 Webhook GMARBOT Zenith aktif di port ' + port);
    console.log('   -> POST ' + saweria.BASE_HOST + '/saweria-webhook');
    console.log('   -> Auth: ' + (secretConfigured() ? 'secret aktif' : 'terbuka (set SAWERIA_WEBHOOK_SECRET untuk mengunci)'));
  });

  // Error listen (port dipakai proses lain) jangan crash bot.
  server.on('error', (err) => {
    console.warn('[saweria] HTTP server error:', err.message);
    server = null;
  });

  return { running: true, port, reused: false };
}

/** Matikan listener (dipakai tes). */
function stop() {
  return new Promise((resolve) => {
    if (!server) return resolve(false);
    const s = server;
    server = null;
    s.close(() => resolve(true));
  });
}

/** Apakah listener sudah jalan. */
function isRunning() {
  return Boolean(server);
}

module.exports = {
  setSock,
  start,
  stop,
  isRunning,
  buildApp,
  handleWebhook,
  secretConfigured,
  DEFAULT_PORT,
  HOST,
};
