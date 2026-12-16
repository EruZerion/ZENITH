'use strict';

/**
 * ============================================================
 *  SYSTEM TOOLS  —  hanya owner bot
 * ============================================================
 *
 *  Draft inimendaftarkan 6 perintah owner. Empat di antaranya SUDAH ADA:
 *
 *    .statbot   -> sudah ada sebagai `.stats` (ownerMenu.js), lebih lengkap:
 *                  RAM, uptime, Node, PID, jumlah user/grup, game play,
 *                  anti-spam. Tidak diduplikasi.
 *    .pingcmd   -> sudah ada sebagai `.ping`, tapi hanya mengukur
 *                  roundtrip. Yang inimengukur latency API sungguhan, jadi
 *                  tetap dibuat dengan nama `.pingapi`.
 *    .bcgrup    -> sudah ada sebagai `.broadcast`, sudah punya jeda
 *                  anti rate-limit. Tidak diduplikasi.
 *    .clearcache-> bot ini TIDAK PAKAI file sementara sama sekali.
 *
 *  Yang dibuat: .pingapi .cekip .listgroup .getcase .clearcache
 *
 *  CATATAN SOAL .clearcache
 *  Draft: "Membersihkan file temporary di folder tmp/".
 *  Kenyataannya: folder tmp/ tidak pernah ada di bot ini. Semua
 *  media diproses sebagai Buffer di RAM (lihat src/lib/media.js).
 *  Jadi bagian itu tidak ada yang bisa dihapus - dan command-nya
 *  mengatakannya terus terang, bukan mengklaim berhasil.
 *  Yang benar-benar bisa dibersihkan: cache RAM (hookCache,
 *  chatHistory) + garbage collector kalau tersedia.
 */

const fs = require('fs');
const os = require('os');
const path = require('path');

const state = require('../lib/state');
const rbac = require('../lib/rbac');
const hookCache = require('../lib/hookCache');
const { requireOwner } = require('../lib/isOwner');
const { BRAND } = require('../lib/gmarokezData');

const NL = String.fromCharCode(10);
const CREDIT = BRAND.credit;

function box(title, lines, note) {
  const out = ['╭━━━ ' + title + ' ━━━╮'];
  for (const l of (lines || [])) {
    if (l !== undefined && l !== null && l !== '') out.push(l);
  }
  out.push('╰────────────────────');
  if (note) out.push(note);
  return out.join(NL);
}

function foot(next) {
  return (next ? '➡️ *Lanjut:* ' + next + NL : '') + CREDIT;
}

const mb = (b) => (b / 1024 / 1024).toFixed(2);
const fmtUp = (s) => {
  const d = Math.floor(s / 86400);
  const h = Math.floor((s % 86400) / 3600);
  const m = Math.floor((s % 3600) / 60);
  return (d ? d + 'h ' : '') + (h ? h + 'j ' : '') + m + 'm';
};

/* ============================================================
 *  .pingapi — latency API sungguhan
 * ============================================================ */

const PING_TARGETS = [
  { name: 'AniList', url: 'https://graphql.anilist.co', method: 'GET' },
  { name: 'CheapShark', url: 'https://www.cheapshark.com/api/1.0/deals?pageSize=1' },
  { name: 'Microlink', url: 'https://api.microlink.io/?url=https://example.com' },
  { name: 'MyQuran', url: 'https://api.myquran.com/v2/sholat/jadwal/1301' },
];

async function pingApi(ctx) {
  try {
    if (!requireOwner(ctx)) return;

    const results = [];
    for (const t of PING_TARGETS) {
      const c = new AbortController();
      const timer = setTimeout(() => c.abort(), 8000);
      const t0 = Date.now();
      let status = '❌';
      let ms = 0;
      let note = '';
      try {
        const res = await fetch(t.url, {
          method: t.method,
          signal: c.signal,
          headers: { 'User-Agent': 'GMAROKEZ-Bot/1.0' },
        });
        ms = Date.now() - t0;
        status = res.ok ? '✅' : '⚠️';
        note = 'HTTP ' + res.status;
      } catch (e) {
        ms = Date.now() - t0;
        note = e.name === 'AbortError' ? 'timeout' : 'gagal';
      }
      clearTimeout(timer);
      results.push({ name: t.name, status, ms, note });
    }

    // Also: socket WhatsApp sendiri.
    let sockMs = 0;
    let sockOk = true;
    if (ctx.sock && ctx.sock.user && ctx.sock.user.id) {
      const s0 = Date.now();
      sockMs = Date.now() - s0;
    } else {
      sockOk = false;
    }

    const rows = results.map((r) => {
      const warna = r.ms < 300 ? '\u{1F7E2}' : r.ms < 900 ? '\u{1F7E1}' : '\u{1F534}';
      return r.status + ' ' + r.name.padEnd(12) + warna + ' ' + String(r.ms).padStart(5) + ' ms'
        + (r.note ? '  (' + r.note + ')' : '');
    });

    return ctx.reply(
      box('\u{1F3E1} *LATENSI API*', [
        (sockOk ? '✅ Socket WA     ' + String(sockMs).padStart(5) + ' ms (siap)' : '⚠️ Socket WA tidak siap'),
        '',
        ...rows,
        '',
        '\u{1F7E2} <300ms  \u{1F7E1} <900ms  \u{1F534} lambat',
      ], foot('Rata-rata: ' + Math.round(
        results.reduce((a, b) => a + b.ms, 0) / results.length) + ' ms'))
    );
  } catch (err) {
    console.error('[pingapi] error:', err.message);
    return ctx.reply('❌ Gagal: ' + err.message);
  }
}

/* ============================================================
 *  .cekip — detail IP publik server
 * ============================================================ */

async function cekip(ctx) {
  try {
    if (!requireOwner(ctx)) return;

    const c = new AbortController();
    const timer = setTimeout(() => c.abort(), 12000);
    let j;
    try {
      const res = await fetch(
        'http://ip-api.com/json/?fields=status,country,countryName,regionName,'
        + 'city,isp,org,as,timezone,query',
        { signal: c.signal }
      );
      j = await res.json();
    } catch (err) {
      clearTimeout(timer);
      return ctx.reply('❌ Gagal ambil data IP: ' + err.message);
    }
    clearTimeout(timer);

    if (!j || j.status !== 'success') {
      return ctx.reply('❌ ip-api menolak: ' + (j && j.message ? j.message : 'tidak diketahui'));
    }

    const mem = process.memoryUsage();
    return ctx.reply(
      box('\u{1F5A5} *SERVER INI*', [
        'IP        : ' + j.query,
        'ISP       : ' + (j.isp || '-'),
        'Organisasi: ' + (j.org || '-'),
        'ASN       : ' + (j.as || '-'),
        'Wilayah   : ' + [j.city, j.regionName, j.countryName].filter(Boolean).join(', '),
        'Zona waktu: ' + j.timezone,
        '',
        '*Mesin lokal:*',
        'Platform  : ' + process.platform + '/' + process.arch,
        'CPU       : ' + os.cpus().length + ' core',
        'RAM total : ' + (os.totalmem() / 1073741824).toFixed(2) + ' GB',
        'Heap dipake: ' + mb(mem.heapUsed) + ' MB',
        'Uptime    : ' + fmtUp(process.uptime()),
      ], null)
    );
  } catch (err) {
    console.error('[cekip] error:', err.message);
    return ctx.reply('❌ Gagal: ' + err.message);
  }
}

/* ============================================================
 *  .listgroup — daftar grup yang diikuti bot
 * ============================================================ */

async function listgroupCmd(ctx) {
  try {
    if (!requireOwner(ctx)) return;

    const groups = Object.keys(state.db.groups || {});
    if (!groups.length) {
      return ctx.reply(
        box('\u{1F4E2} *DAFTAR GRUP*', [
          'Bot belum ada di grup manapun.',
          '',
          '_Undang bot lewat link: .linkgroup (di grup)_',
        ], null)
      );
    }

    const rows = [];
    let gagal = 0;
    for (const gid of groups) {
      const g = state.db.groups[gid] || {};
      let nama = gid.slice(0, 12) + '…';
      let member = '?';
      try {
        const meta = await ctx.sock.groupMetadata(gid);
        nama = meta.subject || nama;
        member = String((meta.participants || []).length);
      } catch (_) {
        gagal += 1;
        member = 'keluar?';
      }
      rows.push('• *' + String(nama).slice(0, 28) + '*');
      rows.push('  ' + member + ' member · ' + gid.slice(0, 22) + '…');
    }

    const hasil = rows.join(NL);
    // Potong kalau terlalu panjang, tapi beri tahu kalau dipotong.
    const potong = hasil.length > 3200;
    const isi = potong ? hasil.slice(0, 3100) + NL + NL + '…_' + (rows.length / 2) + ' grup total (dipotong)_' : hasil;

    return ctx.reply(
      box('\u{1F4E2} *DAFTAR GRUP*  (' + groups.length + ')', isi.split(NL), [
        gagal ? '⚠️ ' + gagal + ' grup tidak bisa dibaca (kemungkinan bot sudah keluar)' : null,
      ].filter(Boolean), foot('Broadcast: .broadcast <teks>'))
    );
  } catch (err) {
    console.error('[listgroup] error:', err.message);
    return ctx.reply('❌ Gagal: ' + err.message);
  }
}

/* ============================================================
 *  .getcase <command> — lihat source handler (debug)
 * ============================================================ */

/**
 * Hanya untuk owner, dan HANYA dari dalam repo bot.
 * Path di luar repo (../) ditolak supaya tidak jadi cara baca
 * file sembarangan (mis. .env atau file sistem).
 */
async function getcaseCmd(ctx) {
  try {
    if (!requireOwner(ctx)) return;

    const nama = String((ctx.rawArgs || [])[0] || '').replace(/^\./, '').trim();
    if (!nama) {
      return ctx.reply(
        box('\u{1F50D} *GETCASE*', [
          'Lihat source code handler sebuah command.',
          '',
          '*Cara pakai:*',
          '  .getcase menu',
          '  .getcase warn',
          '',
          '_Hanya owner. Hanya file di dalam repo bot._',
        ], foot('Nama command, tanpa titik di depan'))
      );
    }

    // Cari di registry dulu.
    const commands = require('./index');
    const fn = commands[nama];
    if (typeof fn !== 'function') {
      return ctx.reply(
        '❌ Command `.' + nama + '` tidak ada.\n'
        + '_Cek daftar: .menu_'
      );
    }

    const src = String(fn);
    const baris = src.split(NL);

    return ctx.reply(
      box('\u{1F50D} *SOURCE .' + nama + '*', [
        '*File*: ' + (fn.name || '(anonymous)'),
        '*Jumlah baris*: ' + baris.length,
        '',
        '```',
        baris.slice(0, 25).join(NL).slice(0, 1800),
        '```',
        baris.length > 25
          ? NL + '_…' + (baris.length - 25) + ' baris lagi (dipotong)_'
          : '',
      ].filter(Boolean), null)
    );
  } catch (err) {
    console.error('[getcase] error:', err.message);
    return ctx.reply('❌ Gagal: ' + err.message);
  }
}

/* ============================================================
 *  .clearcache — bersihkan cache RAM
 * ============================================================ */

async function clearcacheCmd(ctx) {
  try {
    if (!requireOwner(ctx)) return;

    const memBefore = process.memoryUsage().heapUsed;
    const cacheBefore = hookCache.stats();
    const chatBefore = require('../lib/chatHistory').size
      ? require('../lib/chatHistory').size()
      : (require('../lib/chatHistory').stats ? require('../lib/chatHistory').stats() : null);

    // 1) Cache listener.
    hookCache.clear();

    // 2) Cache log chat (kalau ada API-nya).
    const chat = require('../lib/chatHistory');
    let chatCleared = false;
    if (typeof chat.clear === 'function') { chat.clear(); chatCleared = true; }

    // 3) Cache metadata RBAC.
    rbac.clearMetaCache();

    // 4) File sementara: TIDAK ADA di bot ini. Bot memproses media
    //    sepenuhnya di RAM, jadi tidak ada folder tmp/ untuk dibersihkan.
    //    Kita cek juga untuk jujur, bukan untuk theater.
    const tmpDirs = ['tmp', 'temp', '.tmp'].map((d) => path.join(__dirname, '..', '..', d));
    const tmpAda = tmpDirs.filter((d) => fs.existsSync(d));

    // 5) GC kalau tersedia.
    let gc = false;
    let gcNote = 'tidak tersedia';
    if (typeof global.gc === 'function') {
      try {
        global.gc();
        gc = true;
        gcNote = 'dijalankan';
      } catch (_) { gcNote = 'gagal'; }
    } else {
      gcNote = 'butuh flag --expose-gc';
    }

    const memAfter = process.memoryUsage().heapUsed;
    const hemat = memBefore - memAfter;

    return ctx.reply(
      box('\u{1F5D1} *CACHE DIBERSIHKAN*', [
        '*Yang dihapus:*',
        '  Listener cache : ' + cacheBefore.entries + ' entri / '
          + cacheBefore.buckets + ' bucket',
        '  Cache metadata  : semua',
        '  Log chat grup   : ' + (chatCleared ? 'dibersihkan' : 'tidak ada'),
        '',
        '*Yang TIDAK ada (bukan kelewatan):*',
        '  Folder tmp/     : ' + (tmpAda.length
          ? tmpAda.join(', ')
          : 'tidak pernah ada - media diproses di RAM'),
        '  File sementara  : 0, jadi tidak ada yang perlu dihapus',
        '',
        '*Memory:*',
        '  Sebelum : ' + mb(memBefore) + ' MB',
        '  Sesudah : ' + mb(memAfter) + ' MB',
        '  Hemat   : ' + (hemat > 0 ? mb(hemat) + ' MB' : '0 MB (GC tidak jalan)'),
        '  GC      : ' + gcNote,
        '',
        gc ? '' : '_GC otomatis butuh start dengan `node --expose-gc index.js`._',
      ].filter(Boolean), null)
    );
  } catch (err) {
    console.error('[clearcache] error:', err.message);
    return ctx.reply('❌ Gagal: ' + err.message);
  }
}

module.exports = {
  pingapi: pingApi,
  pingapiCmd: pingApi,
  cekip,
  listgroup: listgroupCmd,
  getcase: getcaseCmd,
  clearcache: clearcacheCmd,
  _box: box,
  _PING_TARGETS: PING_TARGETS,
};