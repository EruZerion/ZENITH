'use strict';

/**
 * ============================================================
 *  SCHEDULER  —  pengingat harian .piket 07:00 WIB
 * ============================================================
 *
 *  node-cron v4 (320KB, tanpa dependency) dipasang hanya untuk ini.
 *  Kalau modulnya tidak ada, bot tetap jalan; pengingat tetap
 *  tidak aktif dan `.piket` menjawab apa adanya.
 *
 *  Zona waktu: Asia/Jakarta. node-cron mengikuti TZ sistem, jadi kalau
 *  server berjalan di UTC, jadwal 07:00 akan meleset. Karena itu
 *  JADWAL dihitung relatif terhadap waktu WIB, bukan angka tetap.
 *
 *  Kenapa tidak pakai cron eksternal?
 *  - Railway/Render free-tier sering tidur, jadi cron luar tidak jalan.
 *  - node-cron di dalam proses ikut tidur juga, TAPI begitu bot start
 *    lagi dia langsung-pronek jadwal berikutnya (tidak terlewat diam).
 *  Yang penting: bot harus nyala minimal 1x sehari.
 */

const state = require('./state');

/** Nama hari sesuai index Date.getDay() (0=Minggu). */
const HARI = ['minggu', 'senin', 'selasa', 'rabu', 'kamis', 'jumat', 'sabtu'];

let _task = null;
let _sock = null;
let _cron = null;
let _lastFired = null;

/** Apakah node-cron terpasang? */
function isAvailable() {
  try {
    require.resolve('node-cron');
    return true;
  } catch (_) {
    return false;
  }
}

/**
 * Susun ekspresi cron dari jam-menit WIB.
 * Dipakai supaya tidak bergantung TZ server.
 */
function cronExpr(hourWIB, minuteWIB) {
  const now = new Date();
  const nowWIB = new Date(now.getTime() + (7 * 60 * 60 * 1000));
  // Hitung jam-menit target dalam WIB, lalu dikonversi ke waktu server.
  const targetWIB = new Date(nowWIB);
  targetWIB.setUTCHours(hourWIB, minuteWIB, 0, 0);
  if (targetWIB <= nowWIB) targetWIB.setUTCDate(targetWIB.getUTCDate() + 1);
  const deltaMin = Math.round((targetWIB.getTime() - nowWIB.getTime()) / 60000);
  return {
    minute: targetWIB.getUTCMinutes(),
    hour: targetWIB.getUTCHours(),
    deltaMinutes: deltaMin,
    human: String(hourWIB).padStart(2, '0') + ':' + String(minuteWIB).padStart(2, '0') + ' WIB',
  };
}

/** Daftar grup yang punya jadwal piket & sudah mengaktifkan pengingat. */
function activeGroups() {
  const groups = state.db && state.db.groups ? state.db.groups : {};
  return Object.values(groups)
    .filter((g) => g && g.piket && g.piketRemind && g.piket && g.piketToday)
    .map((g) => g.jid);
}

/**
 * Kirim pengingat ke semua grup yang mengaktifkan.
 * @param {object} sock socket Baileys
 */
async function fireReminder(sock) {
  const s = sock || _sock;
  if (!s || !s.sendMessage) return 0;

  const groups = state.db && state.db.groups ? state.db.groups : {};
  const nowWIB = new Date(Date.now() + (7 * 60 * 60 * 1000));
  const today = HARI[nowWIB.getUTCDay()];

  let sent = 0;
  for (const jid of Object.keys(groups)) {
    const g = groups[jid];
    if (!g || !g.piket || !g.piketRemind) continue;

    const list = g.piket[today];
    if (!list || !list.length) continue;

    // Cegah kirim dua kali di hari yang sama (mis. bot restart).
    const hariIni = nowWIB.toISOString().slice(0, 10);
    if (g.piketLastSent === hariIni) continue;

    try {
      const body = [
        '\u{1F4C5} *PENGINGAT PIKET* \u2014 ' + today.toUpperCase(),
        '',
        '\u{1F465} *' + list.length + '* orang bertugas hari ini:',
        list.map((jidP, i) => (i + 1) + '. @' + String(jidP).split('@')[0]).join('\n'),
        '',
        'Tetep sarapan dulu ya, jangan telat! \u{1F35E}',
        '_Otomatis setiap pagi 07:00 WIB \u00B7 matikan dengan `.piket remind off`_',
      ].join('\n');

      await s.sendMessage(jid, { text: body, mentions: list });
      g.piketLastSent = hariIni;
      sent += 1;
    } catch (err) {
      console.warn('[scheduler] gagal kirim pengingat ke', jid, err.message);
    }
  }

  if (sent) state.save();
  return sent;
}

/**
 * Nyalakan scheduler.
 * @param {object} sock socket Baileys
 * @param {object} [opts] { hourWIB, minuteWIB }
 * @returns {{ok:boolean, reason?:string, human?:string}}
 */
function start(sock, opts) {
  const o = opts || {};
  const hour = Number(o.hourWIB ?? process.env.PIKET_REMIND_HOUR ?? 7);
  const minute = Number(o.minuteWIB ?? process.env.PIKET_REMIND_MINUTE ?? 0);

  if (!isAvailable()) {
    return { ok: false, reason: 'nocron' };
  }
  if (_task) {
    return { ok: true, already: true, human: cronExpr(hour, minute).human };
  }

  _sock = sock;

  try {
    // eslint-disable-next-line global-require
    _cron = require('node-cron');
  } catch (err) {
    return { ok: false, reason: 'nocron' };
  }

  const plan = cronExpr(hour, minute);
  const expr = plan.minute + ' ' + plan.hour + ' * * *';

  try {
    _task = _cron.schedule(expr, async () => {
      console.log('[scheduler] pengingat piket ' + plan.human);
      await fireReminder(_sock);
    }, {
      scheduled: true,
      timezone: process.env.PIKET_TZ || 'Asia/Jakarta',
    });
    _lastFired = expr;
    console.log('[scheduler] aktif: "' + expr + '" (' + plan.human + ')');
    return { ok: true, expr, human: plan.human, deltaMinutes: plan.deltaMinutes };
  } catch (err) {
    console.error('[scheduler] gagal start:', err.message);
    _task = null;
    return { ok: false, reason: 'error', detail: err.message };
  }
}

/** Matikan scheduler. */
function stop() {
  if (_task && typeof _task.stop === 'function') {
    try { _task.stop(); } catch (_) { /* sudah mati */ }
  }
  _task = null;
  _lastFired = null;
}

/** Status scheduler untuk command `.piket` dan test. */
function status() {
  return {
    available: isAvailable(),
    active: Boolean(_task),
    expr: _lastFired,
    hasSocket: Boolean(_sock),
  };
}

/** Paksa kirim sekarang (dipakai test & perintah `.piket test`). */
async function runNow(sock) {
  return fireReminder(sock || _sock);
}

module.exports = {
  start,
  stop,
  status,
  runNow,
  fireReminder,
  cronExpr,
  isAvailable,
  HARI,
};
