'use strict';

/**
 * ============================================================
 *  RBAC  —  Role-Based Access Control
 * ============================================================
 *
 * Empat level, dari yang paling rendah:
 *
 *   MEMBER  -> semua orang
 *   ADMIN   -> admin grup ATAU owner bot
 *   OWNER   -> owner bot saja (dari OWNER_JIDS)
 *   BOTADMIN-> bot punya hak admin di grup itu
 *
 *  Kenapa modul terpisah?
 *  Draft minta "pengecekan terpusat". Kalau tiap command menulis
 *  `if (!isAdmin) return` sendiri-sendiri, pasti ada satu yang lupa -
 *  dan command yang lupa itu jadi celah. Dengan satu fungsi `guard()`,
 *  setiap command cukup menyatakan levelnya, logikanya satu tempat.
 *
 *  CATATAN PENTING soal .botadmin:
 * Banyak bot salah di sini:: ownership di grup TIDAK sama dengan admin.
 *  `metadata.participant[...] === 'admin'` berarti orang itu admin.
 *  Cek `bot` adalah hal terpisah - kalau bot bukan admin, dia tidak
 *  bisa kick, tidak bisa ubah setelan, tidak bisa hapus pesan orang
 *  lain. Jadi `ADMIN` (boleh pakai perintah) dan `BOTADMIN` (boleh
 *  eksekusi) sengaja dipisah.
 */

const { isOwnerMsg, ownerName } = require('./isOwner');

/**
 * Level akses, dari rendah ke tinggi.
 */
const LEVEL = {
  member: 0,
  admin: 1,
  botadmin: 2,
  owner: 3,
};

/**
 * Ambil metadata grup + daftar admin.
 * Hasilnya di-cache sebentar supaya beberapa command berurutan tidak
 * menembak server WhatsApp berulang.
 */
const metaCache = new Map();
const META_TTL = 15 * 1000;

async function groupMeta(sock, jid) {
  const hit = metaCache.get(jid);
  if (hit && Date.now() - hit.at < META_TTL) return hit.meta;

  const meta = await sock.groupMetadata(jid);
  metaCache.set(jid, { at: Date.now(), meta });

  // Batasi cache supaya tidak tumbuh tanpa batas.
  if (metaCache.size > 100) {
    metaCache.delete(metaCache.keys().next().value);
  }
  return meta;
}

function clearMetaCache(jid) {
  if (jid) metaCache.delete(jid);
  else metaCache.clear();
}

/**
 * Ambil JID bot dari socket, dalam semua bentuk yang mungkin.
 *
 * BUG LAMA: rbac (dan adminTools) membaca `sock.userJid`, yang TIDAK
 * ada di Baileys. Yang tersedia cuma `sock.user.id`. Akibatnya botJid
 * selalu null -> `botIsAdmin()` tidak pernah nemu dirinya di
 * participants[] -> `.linkgroup` dsb. menolak dengan "BOT BELUM ADMIN"
 * padahal bot memang admin (dan tampil sebagai group admin di UI).
 */
function botJidOf(sock, fallback) {
  const s = sock || {};
  const id = s.userJid || (s.user && s.user.id) || (s.user && s.user.lid) || null;
  return id || fallback || null;
}

/**
 * Dua JID dianggap "orang yang sama" bila:
 *   1. string identik, atau
 *   2. sama persis setelah dibuang sufiksnya, atau
 *   3. digit yang sama PERSIS (LID vs nomor telepon) - tapi hanya
 *      kalau yang satu benar-benar nomor telepon yang realistis.
 *
 * Syarat (3) penting: satu LID bisa jadi kebetulan berakhiran sama
 * dengan digit nomor orang lain. Karena itu perbandingan digit hanya
 * dipakai kalau salah satunya jelas nomor telepon.
 */
const looksPhone = (v) => {
  const d = String(v || '').split('@')[0].replace(/\D/g, '');
  return d.length >= 10 && d.length <= 15;
};

function sameIdentity(a, b) {
  if (!a || !b) return false;
  const A = String(a);
  const B = String(b);
  if (A === B) return true;

  const Abare = A.split('@')[0];
  const Bbare = B.split('@')[0];
  if (Abare && Abare === Bbare) return true;

  // LID vs nomor telepon: hanya kalau salah satunya format nomor
  // telepon yang realistis, lalu digitnya harus sama persis.
  const ad = Abare.replace(/\D/g, '');
  const bd = Bbare.replace(/\D/g, '');
  if (!ad || !bd) return false;
  if (looksPhone(Abare) || looksPhone(Bbare)) return ad === bd;
  return false;
}

/**
 * Apakah bot ini punya hak admin di grup tersebut?
 *
 * PENTING: jangan bandingkan JID mentah. WhatsApp sekarang memakai
 * LID (device-level) untuk sebagian akun, jadi id di participants[]
 * bisa bentuk "...@lid" sementara JID bot "...@s.whatsapp.net"
 * untuk orang yang sama. String-nya beda, orangnya sama.
 */
function botIsAdmin(meta, sockJid) {
  if (!meta || !Array.isArray(meta.participants)) return false;

  const candidates = [sockJid, (sockJid && String(sockJid).split(':')[0])]
    .filter(Boolean);

  for (const cand of candidates) {
    const me = meta.participants.find(
      (x) => sameIdentity(x && x.id, cand)
    );
    if (me && (me.admin === 'admin' || me.admin === 'superadmin')) return true;
  }
  return false;
}

/**
 * Apakah pengirim adalah admin (atau superadmin) di grup?
 *
 * Pakai sameIdentity() supaya tetap jalan kalau participants[] berisi
 * LID sementara pengirim datang sebagai nomor telepon (atau sebalik).
 */
function senderIsAdmin(meta, sender) {
  if (!meta || !Array.isArray(meta.participants) || !sender) return false;
  const p = meta.participants.find(
    (x) => sameIdentity(x && x.id, sender)
  );
  return Boolean(p && (p.admin === 'admin' || p.admin === 'superadmin'));
}

/**
 * Resolusi lengkap hak akses satu pengirim di satu grup.
 *
 * @param {object} ctx  context command (perlu ctx.sock, ctx.jid, ctx.isGroup)
 * @param {object} opts { need: 'member'|'admin'|'botadmin'|'owner' }
 * @returns {Promise<{ok:boolean, level:string, reason?:string,
 *                    isOwner:boolean, isAdmin:boolean, isBotAdmin:boolean,
 *                    meta?:object}>}
 */
async function resolve(ctx, opts) {
  const need = (opts && opts.need) || 'member';
  const want = LEVEL[need] === undefined ? LEVEL.member : LEVEL[need];

  const isOwner = isOwnerMsg(ctx);
  const res = {
    ok: false,
    level: 'member',
    isOwner,
    isAdmin: isOwner,
    isBotAdmin: false,
    meta: null,
  };

  // --- OWNER ONLY ---
  if (want >= LEVEL.owner) {
    if (!isOwner) {
      return { ...res, reason: 'owner' };
    }
    // Owner boleh apa pun, termasuk di PM.
    return { ...res, ok: true, level: 'owner' };
  }

  // --- owner dulu, baru cek grup ---: harus di dalam grup ---
  if (!ctx.isGroup) {
    return { ...res, reason: 'group' };
  }

  // --- baca profil grup ---
  try {
    res.meta = await groupMeta(ctx.sock, ctx.jid);
  } catch (_) {
    // Kalau metadata gagal, jangan dianggap sebagai "bukan admin".
    //return gagal dengan alasan jelas supaya user bisa retry.
    return { ...res, reason: 'meta' };
  }

  // Pakai botJidOf() (bukan ctx.sock.userJid langsung) supaya aman
// di semua versi Baileys.
  const botJid = botJidOf(ctx.sock);
  res.isBotAdmin = botIsAdmin(res.meta, botJid);
  res.isAdmin = isOwner || senderIsAdmin(res.meta, ctx.sender);

  // Level terendah yang terpenuhi.
  if (isOwner) res.level = 'owner';
  else if (res.isAdmin) res.level = 'admin';
  else res.level = 'member';

  // Level ADMIN selalu berarti "pengirim boleh" (admin grup / owner).
  // Level BOTADMIN menambah syarat: bot juga harus punya hak admin.
  //
  // Owner DILEWATI untuk level botadmin? Tidak. Owner boleh memakai
  // perintah, tapi kalau bot bukan admin di grup itu, perintahnya
  // tetap tidak akan berhasil (WhatsApp menolak). Jadi lebih baik
  // bilang terus terang sekarang daripada diam-diam gagal nanti.
  // CATATAN PENTING (regresi yang sudah diperbaiki):
  // Dulu owner diberi LEVEL.owner apa adanya, dan karena owner > botadmin
  // maka syarat "bot harus admin" sama sekali tidak pernah dicek. Efeknya
  // owner melihat command berhasil padahal WhatsApp akan menolak -
  // persis bug "BOT BELUM ADMIN / perintah diam" yang dikeluhkan.
  //
  // Jadi: syarat "bot harus admin" berlaku untuk SEMUA orang, owner
  // termasuk. Owner tetap boleh melewati syarat "pengirim admin",
  // tapi TIDAK boleh melewati syarat eksekusi milik bot.
  const senderOk = isOwner || res.isAdmin;
  let effective = senderOk ? LEVEL.admin : LEVEL.member;
  if (senderOk && res.isBotAdmin) effective = LEVEL.botadmin;

  if (effective < want) {
    // Alasan harus JUJUR. Kalau pengirim bukan admin sama sekali,
    // jangan bilang "bot belum admin" - itu bikin dia thinking
    // ada yang salah dengan bot, padahal masalahnya di haknya.
    let reason = need;
    if (want === LEVEL.botadmin && !senderOk) reason = 'admin';
    return { ...res, reason };
  }
  return { ...res, ok: true };
}

/**
 * Penjaga (middleware) untuk command.
 *
 * Pakai:
 *   if (!(await guard(ctx, 'admin'))) return;
 *
 * Kalau gagal, pesan errornya sudah terkirim ke user, jadi command
 * tinggal `return` saja.
 *
 * @param {object} ctx
 * @param {string} need
 * @param {object} [extra] { botJid, silent }
 * @returns {Promise<boolean>} true = boleh jalan
 */
async function guard(ctx, need, extra) {
  const o = extra || {};
  const r = await resolve(ctx, { need });
  if (r.ok) return true;

  // 6 digit terakhir bot, supaya admin tahu harus elevate siapa.
  const botJid = botJidOf(ctx.sock, o.botJid) || '';
  const who = String(botJid).split('@')[0].slice(-6);

  const pesan = {
    owner: [
      '\u{1F512} *OWNER ONLY*',
      '',
      'Perintah ini cuma bisa dipakai owner bot.',
      'Kalau kamu memang owner, cek lagi nomor kamu.',
    ],
    group: [
      '\u{1F4E5} *GRUP ONLY*',
      '',
      'Perintah ini harus dipakai di dalam grup.',
    ],
    admin: [
      '\u{1F6AB} *ADMIN ONLY*',
      '',
      'Perintah ini cuma buat admin grup.',
      'Kalau kamu admin tapi tetap kena pesan ini,',
      'coba ulangi - kadang daftar admin belum ke-cache.',
    ],
    botadmin: [
      '\u{1F6AB} *BOT BELUM ADMIN*',
      '',
      'Perintah ini butuh bot punya hak admin di grup ini.',
      '',
      'Cara memberikannya:',
      '  1. Buka-info grup',
      '  2. Pilih *Peran admin*',
      '  3. Kasih *Admin* ke ' + (who ? who + '...' : 'bot ini'),
      '',
      'Sampai itu, bot hanya bisa baca -',
      'tidak bisa kick, ubah nama, atau hapus pesan.',
    ],
    meta: [
      '\u{1F4F5} *GAGAL BACA DATA GRUP*',
      '',
      'Server WhatsApp tidak merespons.',
      'Coba ulangi sebentar lagi.',
    ],
  }[r.reason] || '\u{1F6AB} *DITOLAK*';

  if (!o.silent) await ctx.reply(pesan.join('\n'));
  return false;
}

/** Pesan error tanpa akses, untuk kasus yang butuh custom. */
async function deny(ctx, judul, isi) {
  return ctx.reply(['\u{1F6AB} *' + judul + '*', '', isi].join('\n'));
}

module.exports = {
  LEVEL,
  resolve,
  guard,
  deny,
  groupMeta,
  botIsAdmin,
  senderIsAdmin,
  clearMetaCache,
  // Diekspor supaya tempat lain (adminTools) tidak salah baca
  // sock.userJid yang tidak ada.
  botJidOf,
  sameIdentity,
  looksPhone,
};