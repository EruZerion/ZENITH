'use strict';

const state = require('../lib/state');
const { money, parseAmount, num } = require('../lib/format');

/* Validasi &: allev afforded */
function betFrom(ctx, index = 0, def = 0) {
  const raw = ctx.rawArgs[index];
  if (raw === undefined) return { bet: def, err: null };
  const bet = parseAmount(raw);
  if (Number.isNaN(bet) || bet < 0) return { bet: 0, err: 'Taruhan harus berupa angka (contoh: 50 / 1k)' };
  if (bet > ctx.user.coins) return { bet: 0, err: `Koin kamu tidak cukup. Saldo: ${money(ctx.user.coins)}` };
  return { bet, err: null };
}

/* Deduct koin dan kembalikan objek transaksi */
function takeBet(ctx, bet) {
  if (bet <= 0) return null;
  state.addCoins(ctx.sender, -bet, 'taruhan');
  return { amount: bet };
}

function giveBack(ctx, amount, reason = 'kembali') {
  if (!amount) return 0;
  state.addCoins(ctx.sender, amount, reason);
  return amount;
}

/* Transfer antar pemain (menang kalah) */
function settle(winnerJid, loserJid, amount, reason) {
  if (amount <= 0) return;
  const cut = Math.floor(amount * 0.05); // pajak bot 5%
  const pot = amount - cut;
  state.addCoins(loserJid, -pot, reason);
  state.addCoins(winnerJid, pot, reason);
  return { pot, cut };
}

function header(emoji, title, bet) {
  const wager = bet > 0 ? `\n💰 Taruhan: *${money(bet)}*` : '\n💰 Taruhan: *free*';
  return `╭─────〔 *${emoji} ${title}* 〕─────╮${wager}`;
}

function footer() {
  return '╰──────────────────────╯';
}

const PLAYER = (name) => `• @${name.replace(/@.*$/, '')}`;

function tag(jid) {
  return `@${jid.replace(/@.*$/, '')}`;
}

function mentionsOf(names) {
  return names.map((n) => n.replace(/@.*$/, '') + '@s.whatsapp.net');
}

/* Pesan bantuan game */
function usage(game) {
  return `${header(game.emoji, game.name.toUpperCase(), 0)}
📖 ${game.desc}

✏️ *Cara main:*
${game.usage}

⌨️ Contoh: *${game.example || game.name}*${game.exampleExtra || ''}
${footer()}`;
}

module.exports = { betFrom, takeBet, giveBack, settle, header, footer, tag, usage, num, money, state };
