'use strict';

/**
 * ============================================================
 *  .king  —  RAJA GRUP (game sosial, bukan minigame dadu)
 * ============================================================
 *
 *  Konsep:
 *  Setiap grup punya satu singgasana. Member mengumpulkan "poin
 *  kerajaan" dari aktivitas (chat & check-in harian). Orang dengan
 *  poin TERTINGGI yang duduk di singgasana.
 *
 *  kenapa desain begini? Karena harus SEIMBANG:
 *   - Poin bisa naik, tapi juga TURUN (decay). Raja yang lama
 *     menghilang akan otomatis kehilangan takhta.
 *   - Poin chat DIBATASI per hari, jadi tidak bisa di-farm spam.
 *   - Harus kirim minimal 10 pesan sebelum eligible, jadi tidak
 *     ada "raja instan" dari akun baru.
 *   - Check-in harian = cara paling konsisten naik poin.
 *
 *  Sub-perintah:
 *   .king            -> papan kerajaan + status kamu
 *   .king join       -> gabung kerajaan
 *   .king daily      -> klaim upeti harian (sekali/hari)
 *   .king top        -> 10 warga teratas
 *   .king siapa      -> siapa raja sekarang + sejak kapan
 *   .king riwayat    -> 10 raja terakhir
 *   .king gabung     -> gabungan dari semua (__king)
 *   .king reset      -> reset kerajaan (admin)
 */

const store = require('./kingStore');
const { num } = require('../lib/format');

const NL = '\n';

/* Emoji mahkota */
const CROWN = '\u{1F451}';
const CROWN_SM = '\u{1F451}';
const LINE = '\u2500'.repeat(28);

/** Nama tampilan: pakai nama yang tersimpan, fallback aman. */
function nama(m) {
  if (!m) return '?';
  return m.name || 'Warga';
}

/**
 * Format durasi enak dibaca orang: "2h 9m 30d".
 *
 * Helper `duration()` bawaan hanya memotong jadi SATU unit terbesar,
 * sehingga "7 hari" tampil sebagai "10080m" - membingungkan. Versi
 * ini dipakai untuk teks-CTK saja. Satuan: h=hari, j=jam, m=menit,
 * d=detik.
 */
function durasi(ms) {
  const total = Math.max(0, Math.floor(Number(ms) || 0) / 1000);
  const hari = Math.floor(total / 86400);
  const jam = Math.floor((total % 86400) / 3600);
  const menit = Math.floor((total % 3600) / 60);
  const detik = Math.floor(total % 60);
  const bagian = [];
  if (hari > 0) bagian.push(hari + 'h');
  if (jam > 0) bagian.push(jam + 'j');
  if (menit > 0 && hari === 0) bagian.push(menit + 'm');
  if (menit === 0 && jam === 0 && hari === 0) bagian.push(detik + 'd');
  return bagian.join(' ') || '0d';
}

/** Balas dengan mention beneran kalau ada JID-nya. */
function kirim(ctx, text, mentions) {
  const ments = mentions && mentions.length ? mentions : undefined;
  if (ments) return ctx.sock.sendMessage(ctx.jid, { text, mentions: ments });
  return ctx.reply(text);
}

/* ============================================================
 *  SUB-PERINTAH
 * ============================================================ */

/** .king join */
function cmdJoin(ctx) {
  const r = store.join(ctx.jid, ctx.sender, ctx.name);
  if (!r.joined) {
    const gap = store.eligibilityGap(ctx.jid, ctx.sender);
    return kirim(
      ctx,
      '\u{1F449} Kamu sudah tercatat sebagai warga kerajaan.\n'
      + 'Poin: *' + num(r.member.points) + '*\n'
      + 'Pesan: *' + gap.haveMessages + '/' + store.BALANCE.MIN_MESSAGES_FOR_KING + '*\n'
      + '\n_Kirim pesan di grup sampai minimal '
      + store.BALANCE.MIN_MESSAGES_FOR_KING + ' untuk bisa naik takhta._',
      [ctx.sender]
    );
  }
  return kirim(
    ctx,
    '\u{1F3D5} *Bergabung dengan kerajaan!*\n\n'
    + 'Bonus bergabung: *+' + num(r.bonus) + ' poin*\n'
    + 'Sisa *' + store.BALANCE.MIN_MESSAGES_FOR_KING
    + ' pesan* lagi untuk eligible jadi raja.\n\n'
    + 'Raih poin dengan: chat harian + `.king daily`\n'
    + LINE,
    [ctx.sender]
  );
}

/** .king daily */
function cmdDaily(ctx) {
  const r = store.claim(ctx.jid, ctx.sender, ctx.name);
  if (!r.claimed) {
    return kirim(ctx, '\u{1F613} *Sudah klaim hari ini.*\n_Besok lagi ya._', [ctx.sender]);
  }
  const k = store.stats(ctx.jid).king;
  const isKing = k && k.jid === String(ctx.sender).replace(/@.*$/, '');
  return kirim(
    ctx,
    '\u{1F4B0} *Upeti harian*\n\n'
    + 'Dasar: *+' + num(store.BALANCE.DAILY_CLAIM_BASE) + '*\n'
    + 'Bonus streak *' + num(r.streak) + ' hari*: *+' + num(r.bonus) + '*\n'
    + 'Total: *+' + num(r.gained) + ' poin*\n\n'
    + 'Poin kamu: *' + num(r.member.points) + '*\n'
    + (isKing ? CROWN_SM + ' *Kamu masih jadi raja!*' : '')
    + LINE,
    [ctx.sender]
  );
}

/** .king top */
function cmdTop(ctx) {
  const list = store.leaderboard(ctx.jid, 10, false);
  if (!list.length) {
    return ctx.reply('\u{1F3E0} *Singgasana masih kosong.*' + NL
      + 'Ketik `.king join` untuk jadi warga pertama.');
  }
  const k = store.stats(ctx.jid).king;
  const medal = ['\u{1F947}', '\u{1F948}', '\u{1F949}'];

  let out = '\u{1F3E0} *10 WARGA TERATAS*' + NL + LINE + NL;
  list.forEach((m, i) => {
    const isKing = k && k.jid === m.jid;
    const crown = isKing ? ' ' + CROWN_SM : '';
    out += (medal[i] || '\u25AA') + ' *' + nama(m) + '*' + crown + NL
      + '    ' + num(m.points) + ' poin \u00B7 ' + m.messages + ' pesan' + NL;
  });
  out += LINE + NL;
  out += '_Poin chat +' + store.BALANCE.POINTS_PER_MESSAGE
    + '/pesan (max ' + store.BALANCE.DAILY_CHAT_CAP + '/hari)_' + NL;
  out += '_Minimal ' + store.BALANCE.MIN_MESSAGES_FOR_KING + ' pesan untuk eligible._';
  return ctx.reply(out);
}

/** .king siapa */
function cmdSiapa(ctx) {
  const s = store.stats(ctx.jid);
  if (!s.king) {
    return ctx.reply(
      '\u{1F3E1} *Belum ada raja.*' + NL + NL
      + 'Syarat jadi raja:' + NL
      + '\u2022 Sudah `.king join`' + NL
      + '\u2022 Minimal *' + store.BALANCE.MIN_MESSAGES_FOR_KING + '* pesan di grup' + NL
      + '\u2022 Punya poin *tertinggi* di kerajaan' + NL + NL
      + 'Eligible saat ini: *' + s.eligible + '* warga'
    );
  }
  const raja = store.getMember(ctx.jid, s.king.jid) || s.king;
  const lamaBertakhta = durasi(Date.now() - s.king.since);
  return kirim(
    ctx,
    CROWN + ' *RAJA GRUP*\n\n'
    + '👑 *' + nama(raja) + '*\n'
    + '👑 Poin: *' + num(s.king.points) + '*\n'
    + '\u23F3 Bertakhta: *' + lamaBertakhta + '*\n\n'
    + '\u{1F465} Warga: *' + s.members + '*\n'
    + '\u{1F465} Eligible: *' + s.eligible + '*\n'
    + '\u26A0 Decay berikut: *' + durasi(s.nextDecayIn) + '*\n\n'
    + '_Poin AFK ikut turun, jadi raja bisa berganti._',
    [s.king.jid + '@s.whatsapp.net']
  );
}

/** .king riwayat */
function cmdRiwayat(ctx) {
  const hist = store.throneHistory(ctx.jid, 10);
  if (!hist.length) {
    return ctx.reply('\u{1F5DC} *Belum ada riwayat.*' + NL + '_Raja pertama akan tercatat di sini._');
  }
  let out = '\u{1F5DC} *10 RAJA TERDAHULU*' + NL + LINE + NL;
  hist.forEach((h, i) => {
    out += '\u25AA *' + (h.name || 'Warga') + '* \u2014 '
      + durasi(h.until - h.since) + NL;
  });
  out += LINE + NL + '_Semakin lama bertakhta, semakin terhormat._';
  return ctx.reply(out);
}
/* ============================================================
 *  STATUS KAMU (walpaper .king)
 * ============================================================ */

function cmdStatus(ctx) {
  const s = store.stats(ctx.jid);
  const m = store.getMember(ctx.jid, ctx.sender);
  const rank = store.rank(ctx.jid, ctx.sender);
  const k = s.king;
  const jidKey = String(ctx.sender).replace(/@.*$/, '');

  let out = CROWN + ' *RAJA GRUP*' + NL + LINE + NL;

  if (k) {
    out += '👑 Raja sekarang: *' + k.name + '*' + NL;
    out += '\u23F3 Sudah: *' + durasi(Date.now() - k.since) + '*' + NL + NL;
  } else {
    out += '👑 *Singgasana masih kosong*' + NL + NL;
  }

  if (!m) {
    out += 'Kamu belum gabung. Ketik `.king join`' + NL;
  } else {
    out += '📊 *Status kamu*' + NL;
    out += '   Poin: *' + num(m.points) + '*' + NL;
    out += '   Pesan: *' + m.messages + '*' + NL;
    out += '   Streak: *' + m.streak + ' hari*' + NL;
    out += '   Peringkat: ' + (rank ? '#' + rank : '_belum eligible_') + NL;
    if (k && k.jid === jidKey) {
      out += NL + CROWN_SM + ' *INDAH KAU RAJA!*' + NL;
    }
  }

  out += NL + '\u{1F465} Warga: *' + s.members + '* \u00B7 Eligible: *' + s.eligible + '*' + NL;
  out += '\u26A0 Decay: *' + durasi(s.nextDecayIn) + ' lagi' + NL;
  out += LINE + NL;
  out += '\u{1F451} `.king daily` \u00B7 \u{1F451} `.king top` \u00B7 \u{1F451} `.king siapa`';

  const ments = [ctx.sender];
  if (k && k.jid !== jidKey) ments.push(k.jid + '@s.whatsapp.net');
  return kirim(ctx, out, ments);
}

/** Petunjuk singkat. */
function cmdBantuan(ctx) {
  return ctx.reply(
    CROWN + ' *CARA MAIN RAJA GRUP*' + NL + NL
    + '\u{1F451} *Tujuan*: jadi raja dengan poin tertinggi.' + NL + NL
    + '📥 *Dapat poin dari:*' + NL
    + '\u2022 Chat di grup: *+' + store.BALANCE.POINTS_PER_MESSAGE
    + '/pesan* (max ' + store.BALANCE.DAILY_CHAT_CAP + '/hari)' + NL
    + '\u2022 Gabung: *+' + store.BALANCE.JOIN_BONUS + '*' + NL
    + '\u2022 `.king daily`: *+' + store.BALANCE.DAILY_CLAIM_BASE
    + '* + bonus streak' + NL + NL
    + '✅ *Syarat jadi raja:*' + NL
    + '\u2022 Sudah `.king join`' + NL
    + '\u2022 Minimal *' + store.BALANCE.MIN_MESSAGES_FOR_KING + '* pesan' + NL
    + '\u2022 Poin tertinggi di grup' + NL + NL
    + '⚠️ *Catatan:*' + NL
    + 'Poin AFK tiap 7 hari dipotong *' + store.BALANCE.DECAY_PERCENT + '%*' + NL
    + 'Yang menghilang >3 hari juga ikut terkikis.' + NL
    + '_Jadi raja itu sementara, harus tetap aktif._' + NL + NL
    + '\u{1F3AE} Perintah: `.king` `.king join` `.king daily` ' + NL
    + '`.king top` `.king siapa` `.king riwayat`'
  );
}

/* ============================================================
 *  DISPATCHER
 * ============================================================ */

const SUB = {
  join: cmdJoin,
  gabung: cmdJoin,
  masuk: cmdJoin,
  daily: cmdDaily,
  klaim: cmdDaily,
  upeti: cmdDaily,
  top: cmdTop,
  papan: cmdTop,
  rank: cmdTop,
  siapa: cmdSiapa,
  raja: cmdSiapa,
  current: cmdSiapa,
  riwayat: cmdRiwayat,
  history: cmdRiwayat,
  sebelum: cmdRiwayat,
  status: cmdStatus,
  help: cmdBantuan,
  bantuan: cmdBantuan,
  cara: cmdBantuan,
  rules: cmdBantuan,
};

async function kingCmd(ctx) {
  try {
    if (!ctx.isGroup) {
      return ctx.reply(
        CROWN + ' *Raja Grup* cuma ada di dalam grup.' + NL + NL
        + 'Di grup ini ada satu singgasana. Raih poin tertinggi' + NL
        + 'lewat chat + `.king daily`, jadi raja!'
      );
    }

    const arg = String((ctx.rawArgs || [])[0] || '').toLowerCase();
    const fn = SUB[arg] || cmdStatus;
    return await fn(ctx);
  } catch (err) {
    console.error('[king] error:', err.message);
    return ctx.reply('❌ Game gagal: ' + err.message);
  }
}

module.exports = {
  name: 'king',
  aliases: ['king', 'raja', 'kerajaan'],
  emoji: CROWN,
  desc: 'Game sosial: raih poin tertinggi di grup dan duduki singgasana raja.',
  usage:
    '• *king* — papan kerajaan + status kamu\n'
    + '• *king join* — gabung kerajaan\n'
    + '• *king daily* — klaim upeti harian (sekali/hari)\n'
    + '• *king top* — 10 warga teratas\n'
    + '• *king siapa* — siapa raja sekarang\n'
    + '• *king riwayat* — 10 raja terdahulu',
  example: 'king',
  exampleExtra: '\n💡 Poin decay 10% tiap 7 hari, jadi raja harus tetap aktif.',
  groupOnly: true,
  execute: kingCmd,
  _cmdJoin: cmdJoin,
  _cmdDaily: cmdDaily,
  _cmdTop: cmdTop,
  _cmdSiapa: cmdSiapa,
  _cmdRiwayat: cmdRiwayat,
  _cmdStatus: cmdStatus,
  _SUB: SUB,
};
