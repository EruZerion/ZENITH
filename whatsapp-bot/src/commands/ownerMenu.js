'use strict';

/**
 * ============================================================
 *  OWNER MENU / VIP PROTOCOL  —  GMAROKEZ
 *  Akses: Sir-Nalole
 *  Command: .stats .restart .broadcast/.bc .ban .unban .whois
 * ============================================================
 */

const state = require('../lib/state');
const ratelimit = require('../lib/ratelimit');
const { requireOwner, ownerName } = require('../lib/isOwner');
const { num } = require('../lib/format');
const { BRAND } = require('../lib/gmarokezData');

const CREDIT = BRAND.credit;
const OWNER = ownerName();

const fmtDuration = (sec) => {
  const d = Math.floor(sec / 86400);
  const h = Math.floor((sec % 86400) / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = Math.floor(sec % 60);
  if (d > 0) return d + 'h ' + h + 'j ' + m + 'm';
  if (h > 0) return h + 'j ' + m + 'm';
  if (m > 0) return m + 'm ' + s + 'd';
  return s + 'd';
};

const frame = (title, body) =>
  ['\uD83D\uDC51 *' + BRAND.name + ' — ' + title + '*', body, CREDIT].join('\n\n');

/* ============================================================
 *  .stats
 * ============================================================ */

const stats = async (ctx) => {
  if (!requireOwner(ctx)) return;

  const mem = process.memoryUsage();
  const mb = (b) => (b / 1024 / 1024).toFixed(2);
  const up = process.uptime();
  const st = state.stats();
  const rl = ratelimit.stats();
  const users = state.allUsers();
  const totalCoins = users.reduce((a, u) => a + (u.coins || 0), 0);
  const totalWins = users.reduce((a, u) => a + (u.wins || 0), 0);
  const totalLosses = users.reduce((a, u) => a + (u.losses || 0), 0);
  const totalGames = totalWins + totalLosses;
  const winrate = totalGames ? ((totalWins / totalGames) * 100).toFixed(1) : '0.0';

  const body = [
    '*SYSTEM*',
    'Uptime      : ' + fmtDuration(up),
    'Node        : ' + process.version,
    'Platform    : ' + process.platform + '/' + process.arch,
    'PID         : ' + process.pid,
    '',
    '*MEMORY (RAM)*',
    'heapUsed    : ' + mb(mem.heapUsed) + ' MB',
    'heapTotal   : ' + mb(mem.heapTotal) + ' MB',
    'rss         : ' + mb(mem.rss) + ' MB',
    'external    : ' + mb(mem.external) + ' MB',
    'limit PM2   : 300 MB',
    '',
    '*DATA*',
    'Total user  : ' + st.users,
    'Total grup  : ' + st.groups,
    'Sesi aktif  : ' + st.sessions,
    'Total koin  : ' + num(totalCoins),
    '',
    '*GAME PLAY*',
    'Total menang: ' + num(totalWins),
    'Total kalah : ' + num(totalLosses),
    'Win rate    : ' + winrate + '%',
    '',
    '*ANTI-SPAM*',
    'Tracked user: ' + rl.tracked,
    'Sedang mute : ' + rl.muted,
    'Cooldown    : ' + rl.cooldownMs + ' ms',
  ].join('\n');

  return ctx.reply(frame('STATS', body));
};

/* ============================================================
 *  .restart
 * ============================================================ */

const restart = async (ctx) => {
  if (!requireOwner(ctx)) return;

  await ctx.reply(
    frame(
      'RESTART',
      [
        '⏻ Meminta restart graceful...',
        '',
        'Session dan database akan disimpan dulu.',
        'PM2 menyalakan ulang proses dalam < 5 detik.',
        '',
        '_Kalau bot nggak nyala lagi, cek `pm2 logs GMAROKEZ`._',
      ].join('\n')
    )
  );

  setTimeout(async () => {
    try {
      state.flush();
      console.log('[owner] restart diminta oleh ' + ctx.sender);
    } catch (err) {
      console.error('[owner] gagal flush:', err.message);
    }
    process.exit(0); // PM2 autorestart menangkapnya
  }, 1200);
};

/* ============================================================
 *  .broadcast <teks>  /  .bc <teks>
 * ============================================================ */

async function broadcast(ctx) {
  if (!requireOwner(ctx)) return;

  const text = (ctx.rawArgs || []).join(' ').trim();
  if (!text) return ctx.reply('Usage: *.broadcast <teks>*');

  const groups = Object.keys(state.db.groups || {});
  if (!groups.length) {
    return ctx.reply('⚠️ Belum ada grup terdaftar. Broadcast dibatalkan.');
  }

  const payload =
    '\uD83D\uDCE3 *PENGUMUMAN DARI ' + OWNER + '*\n\n' + text + '\n\n_' + CREDIT + '_';

  let ok = 0;
  let fail = 0;
  const errors = [];

  await ctx.reply('📡 Broadcast ke ' + groups.length + ' grup...\n⏳ Sabar ya, bang.');

  for (const gid of groups) {
    try {
      await ctx.sock.sendMessage(gid, { text: payload });
      ok += 1;
    } catch (err) {
      fail += 1;
      errors.push(gid.replace('@g.us', '').slice(0, 6) + ': ' + err.message.slice(0, 40));
    }
    // jeda ringan biar tidak kena rate limit WhatsApp
    await new Promise((r) => setTimeout(r, 350));
  }

  let body =
    '📡 *BROADCAST SELESAI*\n\n' +
    'Berhasil  : ' + ok + '\n' +
    'Gagal     : ' + fail + '\n' +
    'Total grup: ' + groups.length;

  if (errors.length) {
    body += '\n\n*Detail error:*\n' + errors.slice(0, 8).join('\n');
    if (errors.length > 8) body += '\n...dan ' + (errors.length - 8) + ' lagi';
  }

  return ctx.reply(frame('BROADCAST', body));
}

/* ============================================================
 *  .ban / .unban
 * ============================================================ */

const ban = async (ctx) => {
  if (!requireOwner(ctx)) return;
  const target = (ctx.rawArgs || [])[0];
  if (!target) return ctx.reply('Usage: *.ban <nomor>*');

  const key = target.replace(/@.*$/, '');
  if (!state.db.banned) state.db.banned = [];
  if (state.db.banned.includes(key)) return ctx.reply('ℹ️ Sudah diblokir sebelumnya.');

  state.db.banned.push(key);
  state.save();
  return ctx.reply('🚫 *' + key + '* diblokir.\nTotal blacklist: ' + state.db.banned.length);
};

const unban = async (ctx) => {
  if (!requireOwner(ctx)) return;
  const target = (ctx.rawArgs || [])[0];
  if (!target) return ctx.reply('Usage: *.unban <nomor>*');

  const key = target.replace(/@.*$/, '');
  const banned = state.db.banned || [];
  const i = banned.indexOf(key);
  if (i === -1) return ctx.reply('ℹ️ Nggak ada di blacklist.');

  banned.splice(i, 1);
  state.save();
  return ctx.reply('✅ *' + key + '* sudah dibebaskan.');
};

/* ============================================================
 *  .whois <nomor>
 * ============================================================ */

const whois = async (ctx) => {
  if (!requireOwner(ctx)) return;
  const target = (ctx.rawArgs || [])[0];
  if (!target) return ctx.reply('Usage: *.whois <nomor>*');

  const u = state.getUser(target, target);
  return ctx.reply(
    frame(
      'WHOIS',
      [
        '*Nama*      : ' + u.name,
        '*ID*        : ' + u.jid,
        '*Koin*      : ' + num(u.coins),
        '*Menang*    : ' + u.wins,
        '*Kalah*     : ' + u.losses,
        '*Bergabung* : ' + new Date(u.joinedAt).toLocaleString('id-ID'),
        '*Lencana*   : ' + (u.badges.length ? u.badges.join(', ') : 'belum ada'),
      ].join('\n')
    )
  );
};

module.exports = {
  stats,
  restart,
  broadcast,
  bc: broadcast,
  ban,
  unban,
  whois,
  ownerMenu: stats,
};
