'use strict';

const state = require('../lib/state');
const games = require('../games');
const { money, num, timeAgo, duration } = require('../lib/format');
const gmarokez = require('./gmarokez');
const terms = require('./terms');
const ownerMenu = require('./ownerMenu');
const godeater = require('../godeater');
const geStore = require('../godeater/store');
const discordBridge = require('./discordBridge');
const extras = require('./extras');
const aiCmds = require('./ai');
const utility = require('./utility');
const song = require('./song');
const groupAdmin = require('./groupAdmin');
const smartHooks = require('./smartHooks');
const systemTools = require('./systemTools');
const adminTools = require('./adminTools');
const bridgeDebug = require('./bridgeDebug');
const funVibe = require('./funVibe');
const gameHub = require('./gameHub');
const searchTools = require('./searchTools');
const media = require('./media');
const lookup = require('./lookup');
const groupTools = require('./groupTools');
const donasiCmds = require('./donasi');
const steam = require('./steam');
const creatorPuja = require('./creatorPuja');
const hermesCmds = require('./hermes');
const { BRAND } = require('../lib/gmarokezData');

const tag = (jid) => `@${jid.replace(/@.*$/, '')}`;

/* Command GMAROKEZ (branding, vibe, AI, visual) + S&K + Owner Menu */
module.exports = {
  ...gmarokez,
  ...terms,
  ...ownerMenu,
  ...godeater,
  ...discordBridge,
  ...extras,
  ...aiCmds,
  ...utility,
  ...song,
  ...media,
  ...groupAdmin,
  ...smartHooks,
  ...adminTools,
  ...bridgeDebug,
  ...funVibe,
  ...systemTools,
  ...gameHub,
  ...searchTools,
  ...groupTools,
  ...lookup,
  ...donasiCmds,
  ...steam,
  ...creatorPuja,
    hermes: hermesCmds.hermes,
    BRIDGE_ALIAS: discordBridge.BRIDGE_ALIAS,
  // alias tambahan supaya perintah RPG lebih mudah diingat
  aragami: godeater.aragamiCmd,
  fenrir: godeater.counter,
  sortie: godeater.hunt,
  norn: godeater.norn,

  async profile(ctx) {
    const u = ctx.user;
    const ratio = u.wins + u.losses ? Math.round((u.wins / (u.wins + u.losses)) * 100) : 0;
    const ge = geStore.getPlayer(ctx.sender, ctx.name);
    return ctx.reply(
      `╭─────〔 *👤 PROFIL* 〕─────╮\n` +
        `Nama: *${u.name}*\n` +
        `ID: \`${u.jid}\`\n` +
        `💰 Koin: *${num(u.coins)}*\n` +
        `🏅 Poin: *${num(u.points || 0)}*\n\n` +
        `🏆 Menang: *${u.wins}*\n` +
        `💀 Kalah: *${u.losses}*\n` +
        `📊 Win rate: *${ratio}%*\n` +
        `🎖️ Lencana: ${u.badges.length ? u.badges.join(', ') : 'belum ada'}\n\n` +
        `📅 Bergabung: ${timeAgo(u.joinedAt)}\n` +
        `╰──────────────────────╯\n` +
        `── GOD EATER ──\n` +
        `🎖️ Rank ${ge.rank} ${geStore.rankInfo(ge.rank).title} | ⭐ ${num(ge.exp)} EXP\n` +
        `⚡ Field Energy: ${ge.endurance}/100 | 💠 FC: ${num(ge.fc)}\n` +
        `🗡️ ${geStore.rankInfo(ge.rank).title} — ketik *.norn* untuk dossier lengkap\n` +
        `╰──────────────────────╯\n` +
        BRAND.credit
    );
  },

  /* daftar 20 game */
  async games(ctx) {
    const list = games
      .map((g) => `${g.emoji} *${g.name}* — ${g.desc.split('.')[0]}.`)
      .join('\n');
    return ctx.reply(
      `╭─────〔 *🎮 20 MINIGAME* 〕─────╮\n` + list + '\n╰──────────────────────╯\n' + BRAND.credit
    );
  },

  async saldo(ctx) {
    return ctx.reply(`💰 Saldo kamu: *${money(ctx.user.coins)}*`);
  },

  async top(ctx) {
    const top = state.leaderboard('coins', 10);
    if (!top.length) return ctx.reply('📊 Belum ada pemain.');
    let out = `╭─────〔 *🏆 TOP 10 KOIN* 〕─────╮\n`;
    top.forEach((u, i) => {
      out += `${['🥇', '🥈', '🥉'][i] || `${i + 1}.`} *${u.name}* — ${num(u.coins)}\n`;
    });
    out += `╰──────────────────────╯`;
    return ctx.reply(out);
  },

  async daily(ctx) {
    const now = Date.now();
    const last = ctx.user.lastDaily || 0;
    if (now - last < 24 * 60 * 60 * 1000) {
      const wait = 24 * 60 * 60 * 1000 - (now - last);
      return ctx.reply(`⏰ Sudah klaim hari ini. Kembali dalam *${duration(wait)}*.`);
    }
    const streakBonus = Math.min(500, Math.floor((now - last) / (24 * 3600 * 1000)) * 50);
    const reward = 200 + streakBonus;
    state.addCoins(ctx.sender, reward, 'daily claim');
    ctx.user.lastDaily = now;
    state.save();
    return ctx.reply(
      `🎁 *HADIAH HARIAN*\n\n💰 +${money(reward)}\n` +
        `${streakBonus > 0 ? `🔥 Bonus streak: +${money(streakBonus)}\n` : ''}` +
        `💵 Saldo: ${money(ctx.user.coins)}\n\nKembali lagi besok!`
    );
  },

  async riwayat(ctx) {
    const t = ctx.user.lastTransaction;
    if (!t) return ctx.reply('📜 Belum ada transaksi.');
    return ctx.reply(
      `📜 *Transaksi terakhir*\n\n` +
        `${t.amount >= 0 ? '➕' : '➖'} *${money(Math.abs(t.amount))}*\n` +
        `🏷️ ${t.reason}\n⏱️ ${timeAgo(t.at)}`
    );
  },

  async addkoin(ctx) {
    if (!OWNERS.includes(ctx.sender.replace(/@.*$/, ''))) {
      return ctx.reply('⛔ Perintah ini hanya untuk admin.');
    }
    const amount = parseInt(ctx.rawArgs[0], 10);
    if (Number.isNaN(amount)) return ctx.reply('❌ Format: *addkoin <jumlah>*');
    const target = ctx.rawArgs[1] ? state.getUser(ctx.rawArgs[1], ctx.rawArgs[1]) : ctx.user;
    state.addCoins(target.jid, amount, 'admin topup');
    return ctx.reply(`✅ ${amount >= 0 ? 'Ditambah' : 'Dikurangi'} ${money(amount)} ke ${tag(target.jid)}. Saldo: ${money(target.coins)}`);
  },
};

/* Ganti dengan nomor WhatsApp kamu (tanpa @ dan tanpa +) */
const OWNERS = (process.env.OWNER_NUMBER || '').split(',').map((s) => s.trim()).filter(Boolean);
