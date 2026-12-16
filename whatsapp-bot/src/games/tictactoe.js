'use strict';

const { betFrom, takeBet, header, footer, tag } = require('./_helper');
const { money } = require('../lib/format');
const state = require('../lib/state');

const NUM = ['1️⃣', '2️⃣', '3️⃣', '4️⃣', '5️⃣', '6️⃣', '7️⃣', '8️⃣', '9️⃣'];
const emptyBoard = () => Array(9).fill(null);

function render(board) {
  let out = '```\n';
  for (let r = 0; r < 3; r++) {
    const row = [];
    for (let c = 0; c < 3; c++) {
      const v = board[r * 3 + c];
      row.push(v === 'X' ? ' X ' : v === 'O' ? ' O ' : ` ${NUM[r * 3 + c]} `);
    }
    out += row.join(' | ') + '\n';
    if (r < 2) out += '-----+-----+-----\n';
  }
  return out + '```';
}

const LINES = [
  [0, 1, 2], [3, 4, 5], [6, 7, 8],
  [0, 3, 6], [1, 4, 7], [2, 5, 8],
  [0, 4, 8], [2, 4, 6],
];

function winner(board) {
  for (const [a, b, c] of LINES) {
    if (board[a] && board[a] === board[b] && board[a] === board[c]) return board[a];
  }
  return null;
}

function botPick(board, botMark, playerMark) {
  const find = (m) => {
    const t = board.slice();
    for (let i = 0; i < 9; i++) {
      if (t[i]) continue;
      t[i] = m;
      const w = winner(t);
      t[i] = null;
      if (w) return i;
    }
    return null;
  };
  const spot = find(botMark) ?? find(playerMark) ?? board.indexOf(null);
  return spot === -1 ? null : spot;
}

module.exports = {
  name: 'tic',
  aliases: ['tic', 'tictactoe', 'ttt', 'tic-tac-toe'],
  emoji: '⭕',
  desc: 'Tic-tac-toe: lawan bot atau 1v1 dengan teman. Rematch otomatis.',
  usage:
    '• *tic* — lawan bot (X = kamu)\n' +
    '• *tic 2p <taruhan>* — 1v1 di grup\n' +
    '• Balas angka *1-9* untuk placing\n' +
    '• *tic undo* — ambil balik langkah (mode bot)',
  example: 'tic',
  exampleExtra: '\n💡 Rematch otomatis tiap selesai.',
  groupOnly: false,

  async execute(ctx) {
    if (ctx.lower.includes('undo')) {
      const s = ctx.getSession('tic');
      if (!s) return ctx.reply('❌ Tidak ada game tic-tac-toe aktif.');
      if (s.mode !== 'bot') return ctx.reply('❌ Undo hanya untuk mode lawan bot.');
      if (s.history.length < 2) return ctx.reply('❌ Tidak ada langkah yang bisa dibatalkan.');
      s.history.pop();
      s.history.pop();
      s.board = s.history.pop() || emptyBoard();
      ctx.patchSession('tic', s);
      return ctx.reply(`${header('⭕', 'UNDO', s.bet)}\n${render(s.board)}\nGiliran kamu (X).`);
    }

    if (ctx.getSession('tic') && !ctx.lower.includes('2p')) {
      return ctx.reply('⚠️ Game masih berjalan. Selesaikan dulu atau ketik *tic 2p* untuk duel baru.');
    }

    const { bet, err } = betFrom(ctx, 0, 0);
    if (err) return ctx.reply(`❌ ${err}`);

    const twoPlayer = ctx.lower.includes('2p');
    if (twoPlayer && !ctx.isGroup) {
      return ctx.reply('⛔ Mode 1v1 hanya di grup. Pakai *tic* untuk lawan bot.');
    }
    if (twoPlayer && bet > 0) takeBet(ctx, bet);

    const s = {
      mode: twoPlayer ? 'pvp' : 'bot',
      board: emptyBoard(),
      turn: 1,
      bet,
      history: [],
      players: { 1: { jid: ctx.sender, name: ctx.name, mark: 'X' } },
    };

    if (twoPlayer) {
      s.phase = 'lobby';
      ctx.setSession('tic', s, 120000, (d) => {
        if (d && d.bet > 0) state.addCoins(d.players[1].jid, d.bet, 'tic batal');
      });
      return ctx.reply(
        `${header('⭕', 'TIC-TAC-TOE 1v1', bet)}\n❌ ${tag(ctx.sender)} (X) membuka arena!\n` +
          `Ketik *join* untuk jadi O ⭕\n${footer()}`
      );
    }

    s.phase = 'play';
    ctx.setSession('tic', s, 30 * 60 * 1000);
    return ctx.reply(
      `${header('⭕', 'LADUAN BOT', bet)}\n${render(s.board)}\n\n❌ Kamu (X) vs 🤖 Bot (O)\nGiliran kamu!\n${footer()}`
    );
  },

  async onMessage(ctx, s) {
    if (s.phase === 'lobby') {
      if (!['join', 'gabung', 'o', 'ikut'].includes(ctx.lower)) return false;
      if (s.bet > 0) takeBet(ctx, s.bet);
      s.players[2] = { jid: ctx.sender, name: ctx.name, mark: 'O' };
      s.phase = 'play';
      s.turn = 1;
      ctx.patchSession('tic', s);
      return ctx.reply(
        `${header('⭕', 'TIC-TAC-TOE 1v1', s.bet)}\n❌ ${tag(s.players[1].jid)} vs ⭕ ${tag(s.players[2].jid)}\n\n` +
          `${render(s.board)}\n\nGiliran: ${tag(s.players[1].jid)}\n${footer()}`
      );
    }

    if (s.phase !== 'play') return false;
    const pnum = s.players[1].jid === ctx.sender ? 1 : s.players[2]?.jid === ctx.sender ? 2 : null;
    if (!pnum) return false;
    if (pnum !== s.turn) {
      return ctx.replyTo(ctx.sender, `⏳ Bukan giliranmu! Giliran ${tag(s.players[s.turn].jid)}.`);
    }

    const pos = parseInt(ctx.text, 10);
    if (Number.isNaN(pos) || pos < 1 || pos > 9) return false;
    const i = pos - 1;
    if (s.board[i]) return ctx.reply(`⚠️ Kotak *${pos}* sudah terisi.`);

    s.history.push(s.board.slice());
    s.board[i] = s.players[pnum].mark;

    if (s.mode === 'bot') {
      const spot = botPick(s.board, 'O', 'X');
      if (spot !== null) {
        s.history.push(s.board.slice());
        s.board[spot] = 'O';
      }
    } else {
      s.turn = pnum === 1 ? 2 : 1;
    }

    ctx.patchSession('tic', s);
    return checkEnd(ctx, s);
  },
};

async function checkEnd(ctx, s) {
  const w = winner(s.board);
  const full = s.board.every(Boolean);
  const p1 = s.players[1];
  const p2 = s.players[2] || { jid: null, name: 'Bot', mark: 'O' };
  const isBot = s.mode === 'bot';

  let title = 'LANJUT';
  let note = '';

  if (w) {
    const p = w === 'X' ? p1 : p2;
    const l = w === 'X' ? p2 : p1;
    title = 'GAME OVER';
    const botWon = isBot && w === 'O';
    note = botWon
      ? `💀 Bot(${w === 'O' ? 'O' : 'X'}) menang!`
      : `🏆 PEMENANG: *${tag(p.jid)}*`;

    if (p.jid) state.addStat(p.jid, botWon ? 'losses' : 'wins');
    if (l.jid) state.addStat(l.jid, botWon ? 'wins' : 'losses');

    if (s.bet > 0) {
      const winJid = botWon ? null : p.jid;
      const loseJid = botWon ? l.jid : l.jid;
      if (winJid && loseJid) {
        const pot = s.bet * 2;
        const cut = Math.floor(pot * 0.05);
        state.addCoins(loseJid, -pot, 'tic kalah');
        state.addCoins(winJid, pot - cut, 'tic menang');
        note += `\n💰 ${tag(winJid)} +${money(pot - cut)}`;
      } else if (loseJid) {
        state.addCoins(loseJid, -s.bet, 'tic kalah vs bot');
        note += `\n💸 ${tag(loseJid)} -${money(s.bet)}`;
      }
    }
  } else if (full) {
    title = 'DRAW';
    note = '🤝 Seri! Papan penuh.';
    if (s.bet > 0) {
      state.addCoins(p1.jid, s.bet, 'tic draw');
      if (p2.jid) state.addCoins(p2.jid, s.bet, 'tic draw');
      note += `\n💰 Koin dikembalikan.`;
    }
  }

  if (title === 'LANJUT') {
    return ctx.reply(
      `${header('⭕', 'LANJUT', s.bet)}\n${render(s.board)}\n\n⏳ Giliran: ${tag(s.players[s.turn].jid)}\n${footer()}`
    );
  }

  s.board = emptyBoard();
  s.history = [];
  s.turn = 1;
  ctx.patchSession('tic', s);

  return ctx.reply(
    `${header('⭕', title, s.bet)}\n${render(s.board)}\n${note}\n\n🔄 *REMATCH!* Giliran ${tag(s.players[s.turn].jid)}\n${footer()}`
  );
}
