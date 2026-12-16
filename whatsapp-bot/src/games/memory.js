'use strict';

const { header, footer } = require('./_helper');
const { shuffle, money, duration } = require('../lib/format');
const state = require('../lib/state');

const EMOJIS = ['🍎', '🍌', '🍇', '🍓', '🥑', '🌽', '🍕', '🍔'];
const SIZE = 4; // 4x4 = 8 pasangan

const TIME_LIMIT = 90 * 1000;

function buildBoard() {
  const cards = shuffle([...EMOJIS, ...EMOJIS]);
  return { cards, flipped: [], matched: [], moves: 0 };
}

function render(b, hide) {
  let out = '```\n';
  for (let r = 0; r < SIZE; r++) {
    const row = [];
    for (let c = 0; c < SIZE; c++) {
      const i = r * SIZE + c;
      const show = b.matched.includes(i) || (!hide && b.flipped.includes(i));
      row.push(` ${show ? b.cards[i] : '❓'} `);
    }
    out += row.join(' ') + '\n';
  }
  return out + '```';
}

module.exports = {
  name: 'memory',
  aliases: ['memory', 'memori', 'samesame'],
  emoji: '🧠',
  desc: 'Memory card 4x4. 8 pasangan, ocularASSIGNMENT langkah seminimal mungkin. 1v1 di grup!',
  usage:
    '• *memory* — main sendiri (beat rekor)\n' +
    '• *memory 2p* — 1v1 di grup, giliran bergantian\n' +
    '• Balas *nomor* 1-16 untuk membuka kartu\n' +
    '• *memory stop* — berhenti',
  example: 'memory 2p',
  exampleExtra: '\n💡-matched pair = dapat giliran lagi (1v1).',
  groupOnly: false,

  async execute(ctx) {
    if (['stop', 'batal'].includes(ctx.lower)) {
      if (!ctx.getSession('memory')) return ctx.reply('⚠️ Tidak ada game memory aktif.');
      ctx.clearSession('memory');
      ctx.clearTimer('memory');
      return ctx.reply('🏳️ Game memory diakhiri.');
    }

    if (ctx.getSession('memory')) return ctx.reply('⚠️ Game memory sedang berjalan.');

    const pvp = ctx.lower.includes('2p');
    if (pvp && !ctx.isGroup) return ctx.reply('⛔ Mode 1v1 hanya di grup.');

    const s = {
      ...buildBoard(),
      mode: pvp ? 'pvp' : 'solo',
      players: { 1: { jid: ctx.sender, name: ctx.name } },
      turn: 1,
      startedAt: Date.now(),
      waiting: false,
    };
    ctx.setSession('memory', s, 3 * 60 * 1000, () => {});
    return show(ctx, s, true);
  },

  async onMessage(ctx, s) {
    if (s.waiting) return false;
    const pnum = s.players[1].jid === ctx.sender ? 1 : s.players[2]?.jid === ctx.sender ? 2 : null;
    if (!pnum) return false;
    if (s.mode === 'pvp' && pnum !== s.turn) {
      return ctx.replyTo(ctx.sender, `⏳ Bukan giliranmu! Giliran ${s.players[s.turn].jid.replace(/@.*$/, '@' + '')}`.replace('@', '@'));
    }

    const n = parseInt(ctx.text, 10);
    if (Number.isNaN(n) || n < 1 || n > SIZE * SIZE) return false;
    const i = n - 1;
    if (s.matched.includes(i) || s.flipped.includes(i)) {
      return ctx.reply(`⚠️ Kartu *${n}* sudah terbuka.`);
    }

    s.flipped.push(i);
    const first = s.flipped.length === 1;
    const cur = s.players[pnum];

    if (first) {
      return ctx.reply(
        `${header('🧠', `LANGKAH ${s.moves + 1}`, 0)}\n${render(s, false)}\n\n🃏 Kartu pertama terbuka!`
      );
    }

    s.moves += 1;
    const [a, b] = s.flipped;
    const isMatch = s.cards[a] === s.cards[b];
    let bonus = '';

    if (isMatch) {
      s.matched.push(a, b);
      s.flipped = [];
      cur.pairs = (cur.pairs || 0) + 1;
      if (s.mode === 'pvp') {
        cur.score = (cur.score || 0) + 1;
        bonus = `\n🎯 COCOK! ${cur.name} dapat giliran lagi!`;
      } else {
        bonus = '\n🎯 COCOK!';
      }
    } else {
      bonus = '\n❌ Tidak cocok. BALIK!';
      s.waiting = true;
    }

    if (s.matched.length === SIZE * SIZE) return finish(ctx, s);

    if (!isMatch) {
      ctx.patchSession('memory', s);
      await ctx.reply(
        `${header('🧠', `LANGKAH ${s.moves}`, 0)}\n${render(s, false)}\n${bonus}`
      );
      await new Promise((r) => setTimeout(r, 2500));
      s.flipped = [];
      s.waiting = false;
      if (s.mode === 'pvp') s.turn = s.turn === 1 ? 2 : 1;
      ctx.patchSession('memory', s);
      return ctx.reply(
        `${header('🧠', `LANGKAH ${s.moves}`, 0)}\n${render(s, true)}\n\n` +
          `⏳ Giliran: *${s.players[s.turn].name}*`
      );
    }

    ctx.patchSession('memory', s);
    return ctx.reply(
      `${header('🧠', `LANGKAH ${s.moves}`, 0)}\n${render(s, true)}\n${bonus}\n\n` +
        `📊 Pasangan ditemukan: ${s.matched.length / 2}/8\n` +
        `⏳ Giliran: *${s.players[s.turn].name}*`
    );
  },
};

function show(ctx, s, hide) {
  return ctx.reply(
    `${header('🧠', s.mode === 'pvp' ? 'MEMORY 1v1' : 'MEMORY SOLO', 0)}\n` +
      `${render(s, hide)}\n\n` +
      `📋 Balas *1-${SIZE * SIZE}* untuk membuka kartu\n` +
      `👤 ${s.players[s.turn].name} mendapat giliran\n${footer()}`
  );
}

function finish(ctx, s) {
  ctx.clearSession('memory');
  const secs = Math.round((Date.now() - s.startedAt) / 1000);
  let out = `${header('🏆', 'MEMORY SELESAI', 0)}\n\n`;

  if (s.mode === 'solo') {
    const score = Math.max(10, 200 - s.moves * 10);
    state.addCoins(ctx.sender, score, 'memory menang');
    state.addStat(ctx.sender, 'wins');
    state.addBadge(ctx.sender, '🧠 Memory Master');
    out += `🎉 Semua pasangan ditemukan!\n⏱️ Waktu: ${duration(secs * 1000)}\n🔢 Langkah: ${s.moves}\n\n`;
    out += `💰 Hadiah: *${money(score)}*\n💵 Saldo: ${money(ctx.user.coins)}\n${footer()}`;
  } else {
    const p1 = s.players[1];
    const p2 = s.players[2];
    const w = (p1.score || 0) === (p2.score || 0) ? null : (p1.score || 0) > (p2.score || 0) ? p1 : p2;
    out += `🏁 *${p1.name}*: ${p1.score || 0} poin\n🏁 *${p2.name}*: ${p2.score || 0} poin\n\n`;
    if (w) {
      const reward = 100;
      state.addCoins(w.jid, reward, 'memory menang');
      state.addStat(w.jid, 'wins');
      const l = w === p1 ? p2 : p1;
      state.addStat(l.jid, 'losses');
      out += `🏆 PEMENANG: *${w.name}* +${money(reward)}\n`;
    } else {
      out += `🤝 Seri!\n`;
    }
    out += `${footer()}`;
  }
  return ctx.reply(out);
}
