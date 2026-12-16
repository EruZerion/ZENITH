'use strict';

const { betFrom, takeBet, settle, header, footer, tag } = require('./_helper');
const { shuffle, money, num } = require('../lib/format');
const state = require('../lib/state');

const SUIT = {
  k: { emoji: '♠️', label: 'Kartu' },
  b: { emoji: '🪨', label: 'Batu' },
  g: { emoji: '✂️', label: 'Gunting' },
};

const buildDeck = () => {
  const deck = [];
  for (const s of Object.keys(SUIT)) for (let v = 1; v <= 13; v++) deck.push({ s, v });
  return shuffle(deck);
};

const cardLine = (c) => `${SUIT[c.s].emoji} ${c.v}`;

function parseMove(text) {
  if (['k', 'kartu', 's', 'spade'].includes(text)) return 'k';
  if (['b', 'batu', 'r', 'rock'].includes(text)) return 'b';
  if (['g', 'gunting', 'c', 'scissor', 'scissors'].includes(text)) return 'g';
  return null;
}

module.exports = {
  name: 'suit',
  aliases: ['suit', 'suitbattle', 'bj'],
  emoji: '♠️',
  desc: 'Battle suit 1v1. Kartu tertinggi menang tiap ronde, 3 ronde.',
  usage:
    '• *suit <taruhan>* — buka duel di grup\n' +
    '• Ketik *join* untuk menantang\n' +
    '• Balas *k* / *b* / *g* saat giliranmu\n' +
    '• Pemenang dapat 2x tourney minus pajak 5%',
  example: 'suit 50',
  exampleExtra: '\n💡 Minimal 2 pemain. Batas waktu duel 2 menit.',
  groupOnly: true,

  async execute(ctx) {
    const existing = ctx.getSession('suit');
    if (existing) {
      if (existing.p1 && existing.p2) {
        return ctx.reply('⚠️ Suit sedang berjalan. Tunggu duel selesai atau ketik *batal*.');
      }
      if (existing.host === ctx.sender) {
        return ctx.reply(`⚠️ Kamu yang sudah membuka duel ini. Ketik *join* dari pemain lain.\n${footer()}`);
      }
      return startBattle(ctx, existing);
    }
    const { bet, err } = betFrom(ctx, 0, 0);
    if (err) return ctx.reply(`❌ ${err}`);
    return openLobby(ctx, bet);
  },

  async onMessage(ctx, s) {
    if (s.phase === 'lobby') {
      if (['join', 'chall', 'gabung', 'ikut'].includes(ctx.lower)) {
        return startBattle(ctx, s);
      }
      if (['batal', 'cancel', 'stop'].includes(ctx.lower) && s.host === ctx.sender) {
        if (s.bet > 0) state.addCoins(s.host, s.bet, 'suit dibatalkan');
        ctx.clearSession('suit');
        return ctx.reply('🚫 Duel suit dibatalkan, koin dikembalikan.');
      }
      return false;
    }

    if (s.phase === 'battle') {
      const move = parseMove(ctx.lower);
      if (!move) return false;
      const p = s.p1.jid === ctx.sender ? 'p1' : s.p2.jid === ctx.sender ? 'p2' : null;
      if (!p) return false;
      if (s.picks[p]) return ctx.replyTo(ctx.sender, `⚠️ Kamu sudah memilih *${SUIT[s.picks[p]].label}* untuk ronde ini.`);

      s.picks[p] = move;
      ctx.patchSession('suit', s);

      // belum lengkap
      if (!s.picks.p1 || !s.picks.p2) {
        const waitingFor = s.picks.p1 ? s.p2 : s.p1;
        return ctx.reply(
          `${header('♠️', `RONDE ${s.round}/3`, s.bet)}\n` +
            `✅ ${tag(ctx.sender)} memilih: *${SUIT[move].label} ${SUIT[move].emoji}*\n\n` +
            `⏳ Menunggu ${tag(waitingFor.jid)} memilih...\n${footer()}`
        );
      }
      return resolveRound(ctx, s);
    }
    return false;
  },
};

function openLobby(ctx, bet) {
  if (bet > 0) takeBet(ctx, bet);
  const s = { phase: 'lobby', host: ctx.sender, hostName: ctx.name, bet, createdAt: Date.now() };
  ctx.setSession('suit', s, 120000, (data) => {
    if (data && data.bet > 0 && data.host) state.addCoins(data.host, data.bet, 'suit batal');
  });
  return ctx.reply(
    `${header('♠️', 'SUIT DUEL', bet)}\n${tag(ctx.sender)} membuka duel!\n\n` +
      `Ketik *join* untuk menantang ⏱️ 2 menit\n\n${footer()}`
  );
}
function startBattle(ctx, s) {
  if (!s.p1) s.p1 = { jid: s.host, name: s.hostName };
  if (s.p2) return ctx.reply('⚠️ Sudah ada 2 pemain di duel ini.');
  s.p2 = { jid: ctx.sender, name: ctx.name };
  s.phase = 'battle';
  s.cards = { p1: [], p2: [] };
  s.picks = { p1: null, p2: null };
  s.score = { p1: 0, p2: 0 };
  s.decks = { p1: buildDeck(), p2: buildDeck() };
  s.round = 1;
  ctx.patchSession('suit', s);

  return ctx.reply(
    `${header('⚔️', 'SUIT DUEL MULAI', s.bet)}\n` +
      `🔴 ${tag(s.p1.jid)}\nvs\n🔵 ${tag(s.p2.jid)}\n\n` +
      `🃏 3 ronde. Pilih: *k* Kartu ♠️ / *b* Batu 🪨 / *g* Gunting ✂️\n\n` +
      `🟢 Silakan kedua pemain memilih!\n${footer()}`
  );
}

function resolveRound(ctx, s) {
  const pick1 = s.picks.p1;
  const pick2 = s.picks.p2;
  s.picks = { p1: null, p2: null };
  const c1 = s.decks.p1.shift();
  const c2 = s.decks.p2.shift();

  let winner = null;
  let note = '';
  if (c1.v === c2.v) note = '🤝 Seri!';
  else if (c1.v > c2.v) {
    winner = 'p1';
    note = `🏆 ${tag(s.p1.jid)} menang ronde ini!`;
  } else {
    winner = 'p2';
    note = `🏆 ${tag(s.p2.jid)} menang ronde ini!`;
  }
  if (winner) s.score[winner] += 1;
  ctx.patchSession('suit', s);

  let out = `${header('♠️', `RONDE ${s.round}/3`, s.bet)}\n\n`;
  out += `🔴 ${tag(s.p1.jid)} — pilih *${SUIT[pick1].label}*\n   kartu: ${cardLine(c1)}\n\n`;
  out += `🔵 ${tag(s.p2.jid)} — pilih *${SUIT[pick2].label}*\n   kartu: ${cardLine(c2)}\n\n`;
  out += `${note}\n📊 Skor: 🔴 ${s.score.p1} — ${s.score.p2} 🔵\n`;

  const done = s.round >= 3;
  if (!done) {
    s.round += 1;
    ctx.patchSession('suit', s);
    out += `\n🟢 Ronde ${s.round} — silakan pilih lagi!\n${footer()}`;
    return ctx.reply(out);
  }

  ctx.clearSession('suit');
  ctx.clearTimer('suit');

  let champ = null;
  if (s.score.p1 > s.score.p2) champ = 'p1';
  else if (s.score.p2 > s.score.p1) champ = 'p2';

  if (champ) {
    const loser = champ === 'p1' ? s.p2 : s.p1;
    state.addStat(s[champ].jid, 'wins');
    state.addStat(loser.jid, 'losses');
    if (s.bet > 0) {
      const r = settle(s[champ].jid, loser.jid, s.bet * 2, 'suit duel');
      out += `\n💰 Hadiah: ${tag(s[champ].jid)} += ${money(r.pot)} (pajak ${num(r.cut)})`;
    }
    out += `\n🥇 PEMENANG: *${tag(s[champ].jid)}* 🎉`;
  } else {
    out += `\n🤝 DRAW! Skor imbang.`;
    if (s.bet > 0) {
      const back = s.bet;
      state.addCoins(s.p1.jid, back, 'suit draw');
      state.addCoins(s.p2.jid, back, 'suit draw');
      out += `\n💰 Koin dikembalikan ${money(back)} masing-masing.`;
    }
  }
  out += `\n${footer()}`;
  return ctx.reply(out);
}
