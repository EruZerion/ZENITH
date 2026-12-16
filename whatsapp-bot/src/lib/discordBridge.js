'use strict';

/**
 * ============================================================
 *  DISCORD CLOUD BRIDGE — HTTP CLIENT
 *  Menghubungkan bot WhatsApp GMAROKEZ dengan bot Discord GMARBINI.
 *
 *  Posting ke : POST ${DISCORD_BRIDGE_URL}/api/v1/bridge/execute
 *  Header     : x-bridge-token: BRIDGE_SECRET_KEY
 *
 *  Aturan:
 *  - Memakai `requestJson` dari ./api (native fetch + AbortController).
 *    JANGAN axios, JANGAN pasang dependency baru.
 *  - Timeout 10 detik supaya bot tidak menggantung saat Discord restart.
 *  - Tidak pernah throw keluar modul: semua error dikembalikan sebagai
 *    objek { ok:false, code, message }.
 * ============================================================
 */

const { requestJson } = require('./api');
const diag = require('./bridgeDiag');

const BRIDGE_URL = (process.env.DISCORD_BRIDGE_URL || '').replace(/\/+$/, '');
const BRIDGE_KEY = process.env.BRIDGE_SECRET_KEY || '';
const BRIDGE_ENABLED = String(process.env.BRIDGE_ENABLED || 'true').toLowerCase();
const TIMEOUT_MS = 10000;
const EXECUTE_PATH = '/api/v1/bridge/execute';

/** Pesan yang aman ditampilkan ke user WhatsApp (tanpa bocor internal). */
const FRIENDLY_ERRORS = {
  no_config: '⚙️ *Bridge belum dikonfigurasi.*\nHubungi owner untuk isi DISCORD_BRIDGE_URL + BRIDGE_SECRET_KEY di .env.',
  disabled: '⛔ *Bridge dimatikan* oleh owner (BRIDGE_ENABLED=false).',
  unauthorized: '🔐 *Akses bridge ditolak.*\nSecret key tidak cocok. Hubungi owner.',
  forbidden: '🚫 *Perintah itu tidak tersedia* lewat bridge WhatsApp.',
  bot_not_ready: '⏳ *GMARBINI belum siap.*\nDiscord bot sedang start/restart. Coba lagi 15 detik lagi.',
  rate_limited: '🐢 *Terlalu cepat.*\nTunggu sebentar sebelum kirim perintah bridge lagi.',
  timeout: '⏱️ *Gateway Discord timeout.*\nCoba lagi dalam 10 detik.',
  server_error: '❌ *Server Discord sedang bermasalah.*\nCoba lagi nanti ya.',
  network_error: '📡 *Tidak bisa menghubungi Discord.*\nTunnel mungkin mati. Coba lagi nanti.',
};

/** Ambil nomor WA tanpa domain @s.whatsapp.net / @g.us. */
function normalizeSender(sender) {
  return String(sender || '').split('@')[0].replace(/\D/g, '');
}

/**
 * Kirim satu perintah ke Discord.
 * @returns {Promise<{ok:boolean, chunks:string[], code?:string, message?:string}>}
 */
async function bridgeExecute(command, sender, args = []) {
  if (BRIDGE_ENABLED === 'false') {
    return { ok: false, code: 'disabled', message: FRIENDLY_ERRORS.disabled };
  }
  if (!BRIDGE_URL || !BRIDGE_KEY) {
    return { ok: false, code: 'no_config', message: FRIENDLY_ERRORS.no_config };
  }

  const number = normalizeSender(sender);
  if (!number) {
    return {
      ok: false,
      code: 'bad_request',
      message: '⚠️ Nomor WhatsApp tidak terbaca. Coba lagi.',
    };
  }

  const payload = {
    command: String(command || '').trim(),
    sender: number,
    args: Array.isArray(args) ? args.slice(0, 20).map(String) : [],
  };

  const res = await requestJson(BRIDGE_URL + EXECUTE_PATH, {
    method: 'POST',
    headers: {
      'x-bridge-token': BRIDGE_KEY,
      // WAJIB untuk ngrok free tier: tanpa header ini ngrok mengembalikan
      // halaman peringatan ERR_NGROK_6024 (bukan JSON) sehingga bridge
      // selalu gagal. Header ini diabaikan oleh Cloudflare/localtunnel.
      'ngrok-skip-browser-warning': 'true',
    },
    body: payload,
    timeout: TIMEOUT_MS,
    retries: 0,
    useCache: false,
    rawResponse: true,
    // Simpan body mentah supaya bisa didiagnosis kalau bukan JSON.
    returnRawText: true,
  });

  // `res === null` -> timeout / DNS gagal / tunnel mati total.
  if (res === null) {
    return {
      ok: false,
      code: 'network_error',
      message: FRIENDLY_ERRORS.network_error
        + '\n\n\u{1F4A1} Tunnel mungkin sudah tutup, atau URL di .env sudah kadaluwarsa.',
    };
  }

  const json = res.data;
  const bodyText = res.rawText || '';

  // Server membalas tapi bukan JSON (halaman error tunnel/edge), atau
  // status HTTP-nya menunjukkan penyebab yang jelas dan berbeda-beda.
  // Sebelumnya semua status >= 400 jadi "server_error" yang sama, jadi
  // user dipaksa menebak. Sekarang tiap kondisi punya petunjuk sendiri.
  if (!json || typeof json !== 'object') {
    const d = diag.diagnose({ status: res.status, data: json, bodyText });
    return { ok: false, code: d.code, message: diag.toMessage(d), diagnosis: d };
  }

  if (json.status !== 'success') {
    const code = json.code || 'server_error';
    return {
      ok: false,
      code,
      message: json.response || FRIENDLY_ERRORS[code] || FRIENDLY_ERRORS.server_error,
    };
  }

  // Server sudah memotong jadi chunk <= 3500 karakter.
  const chunks = Array.isArray(json.response)
    ? json.response.filter((c) => typeof c === 'string' && c.trim())
    : [String(json.response || '')].filter(Boolean);

  return { ok: true, chunks: chunks.length ? chunks : ['(kosong)'], command: json.command };
}

/** Apakah bridge sudah siap dipakai. */
function isConfigured() {
  return Boolean(BRIDGE_URL && BRIDGE_KEY);
}

/** URL tujuan (untuk ditampilkan di .dc-help). */
function bridgeUrl() {
  return BRIDGE_URL;
}

module.exports = {
  bridgeExecute,
  normalizeSender,
  isConfigured,
  bridgeUrl,
  TIMEOUT_MS,
  FRIENDLY_ERRORS,
};