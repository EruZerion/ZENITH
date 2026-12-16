'use strict';

/**
 * ============================================================
 *  BRIDGE DEBUG  —  owner only
 * ============================================================
 *
 *  Kalau bridge error, command biasa cuma memberi pesan umum.
 *  Ini memberi lapis detail: status HTTP, isi header, cuplikan body,
 *  dan hypothesize penyebabnya.
 *
 *  Tujuannya sederhana: kalau masalah muncul lagi, penyebabnya
 *  langsung terbaca tanpa perlu orang knowledgeable.
 */

const bridge = require('../lib/discordBridge');
const diag = require('../lib/bridgeDiag');
const { requestJson } = require('../lib/api');
const { requireOwner } = require('../lib/isOwner');
const { BRAND } = require('../lib/gmarokezData');

const NL = String.fromCharCode(10);
const CREDIT = BRAND.credit;

function box(title, lines) {
  const out = ['╭━━━ ' + title + ' ━━━╮'];
  for (const l of (lines || [])) {
    if (l !== undefined && l !== null && l !== '') out.push(l);
  }
  out.push('╰────────────────────');
  return out.join(NL);
}

/** Tebakan jenis tunnel dari URL. */
function tunnelKind(url) {
  const u = String(url || '');
  if (/ngrok\.(io|app|dev)|ngrok-free\.(dev|app)/.test(u)) return '\u{1F534} ngrok (URL BERUBAH tiap restart)';
  if (/trycloudflare\.com/.test(u)) return '\u{1F7E2} Cloudflare Tunnel (URL tetap)';
  if (/loca\.lt/.test(u)) return '\u{1F7E1} localtunnel';
  if (/serveo\.net/.test(u)) return '\u{1F7E1} serveo';
  if (/localhost|127\.0\.0\.1/.test(u)) return '\u{1F7E1} lokal (tidak bisa dari luar)';
  if (/railway|render\.com|fly\.io|vercel|onrender/.test(u)) return '\u{1F7E2} hosting (URL tetap)';
  return 'tidak dikenali';
}

async function bridgeDebug(ctx) {
  try {
    if (!requireOwner(ctx)) return;

    const url = bridge.bridgeUrl();
    const lines = [];

    lines.push('*Konfigurasi*');
    lines.push('URL    : ' + (url || '\u{1F6AB} KOSONG'));
    lines.push('Jenis  : ' + tunnelKind(url));
    lines.push('Secret : ' + (process.env.BRIDGE_SECRET_KEY
      ? 'terisi (' + process.env.BRIDGE_SECRET_KEY.length + ' karakter)' : '\u{1F6AB} KOSONG'));
    lines.push('Aktif  : ' + (String(process.env.BRIDGE_ENABLED || 'true').toLowerCase()));
    lines.push('');

    if (!url) {
      return ctx.reply(box('\u{1F9EA} *BRIDGE DEBUG*', lines,
        'Isi DISCORD_BRIDGE_URL di .env lalu restart bot.'));
    }

    lines.push('*Tes koneksi*');

    const results = [];

    // --- a) root ---
    results.push(await probe('root', url + '/', 'GET'));
    // --- b) health ---
    results.push(await probe('health', url + '/health', 'GET'));
    // --- c) execute tanpa token (harus 401 = server hidup) ---
    results.push(await probe('execute\ntanpa token', url + '/api/v1/bridge/execute', 'POST'));
    // --- d) execute dengan token (ini yang bot pakai) ---
    results.push(await probe('execute\ndengan token', url + '/api/v1/bridge/execute', 'POST', true));

    for (const r of results) {
      lines.push('');
      lines.push('\u{1F3E1} *' + r.name + '*');
      lines.push('  Status : ' + (r.status ? 'HTTP ' + r.status : r.statusText));
      lines.push('  Waktu  : ' + r.ms + 'ms');
      lines.push('  Tipe   : ' + (r.contentType || '-'));
      lines.push('  Diagnosa: ' + r.judul);
      if (r.snippet) {
        lines.push('  Cuplikan body:');
        lines.push('  ```' + r.snippet.slice(0, 180) + '```');
      }
    }

    // Ringkasan.
    const execute = results[3];
    let kesimpulan = '';
    let tindakan = '';

    if (!execute.reachable) {
      kesimpulan = '\u{1F6AB} Tunnel tidak terjangkau.';
      tindakan = 'Tunnel mati. Nyalakan ulang:\n'
        + '  cd "GMARBINI Discord-bot"\n'
        + '  python bridge_server.py\n\n'
        + 'Lalu .env GMAROKEZ harus ikut ter-update\n'
        + '(kalau BRIDGE_SYNC_WA_ENV=true, otomatis).';
    } else if (execute.status === 401 || execute.status === 403) {
      kesimpulan = '\u{1F6AB} Tunnel hidup, tapi token ditolak.';
      tindakan = 'BRIDGE_SECRET_KEY di kedua .env berbeda.\n'
        + 'Salin persis dari satu ke yang lain, lalu restart.';
    } else if (execute.status === 502 || execute.status === 503) {
      kesimpulan = '\u{1F6AB} Tunnel hidup, server mati.';
      tindakan = 'Restart `python bridge_server.py`.';
    } else if (execute.ok) {
      kesimpulan = '\u{1F7E2} Bridge sehat.';
      tindakan = 'Semua normalisation. Tidak ada yang perlu dibenahi.';
    } else {
      kesimpulan = '\u{1F7E1} Tunnel hidup, tapi ada error lain.';
      tindakan = 'Lihat status di atas.';
    }

    lines.push('');
    lines.push('*KESIMPULAN*');
    lines.push(kesimpulan);
    lines.push('');
    lines.push('*TINDAKAN*');
    lines.push(tindakan);

    return ctx.reply(box('\u{1F9EA} *BRIDGE DEBUG*', lines, CREDIT));
  } catch (err) {
    console.error('[bridge debug] error:', err.message);
    return ctx.reply('❌ Gagal: ' + err.message);
  }
}

/** Satu probe HTTP ringkas. */
async function probe(name, url, method, withToken) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 12000);
  const t0 = Date.now();

  try {
    const headers = {
      'Content-Type': 'application/json',
      'ngrok-skip-browser-warning': 'true',
    };
    if (withToken && process.env.BRIDGE_SECRET_KEY) {
      headers['x-bridge-token'] = process.env.BRIDGE_SECRET_KEY;
    }

    const res = await fetch(url, {
      method,
      signal: controller.signal,
      headers,
      body: method === 'POST'
        ? JSON.stringify({ command: 'ping', sender: '628000000000', args: [] })
        : undefined,
      redirect: 'manual',
    });
    clearTimeout(timer);

    const text = await res.text();
    let json = null;
    try { json = JSON.parse(text); } catch (_) { /* bukan JSON */ }

    const d = diag.diagnose({ status: res.status, data: json, bodyText: text });

    return {
      name,
      status: res.status,
      ms: Date.now() - t0,
      contentType: res.headers.get('content-type'),
      judul: d.judul,
      snippet: text.slice(0, 180).replace(new RegExp(NL, 'g'), ' '),
      ok: json && json.status === 'success',
      reachable: true,
      statusText: '',
    };
  } catch (err) {
    clearTimeout(timer);
    return {
      name,
      status: 0,
      ms: Date.now() - t0,
      contentType: '-',
      judul: err.name === 'AbortError' ? 'timeout' : err.message.slice(0, 40),
      snippet: '',
      ok: false,
      reachable: false,
      statusText: err.name === 'AbortError' ? 'timeout' : 'tidak terjangkau',
    };
  }
}

module.exports = {
  bridgeDebug,
  bridgedebug: bridgeDebug,
  bridgediag: bridgeDebug,
  tunnelKind,
  _probe: probe,
  _box: box,
};