'use strict';

/**
 * ============================================================
 *  AI COMMANDS — .ai .ask .aimode .rekap .sidang .translate
 * ============================================================
 *
 *  Semua memakai pola `commands[nama](ctx)` yang sudah dipakai
 *  di folder ini. Provider AI: NVIDIA NIM -> Groq -> Gemini
 *  (lihat src/lib/aiService.js).
 */

const ai = require('../lib/aiService');
const history = require('../lib/chatHistory');
const state = require('../lib/state');
const { BRAND } = require('../lib/gmarokezData');
const { OFFICIAL_NAME, isOwner } = require('../lib/isOwner');
const { clip } = require('../lib/format');

const CREDIT = BRAND.credit;

/* ---------- Persona per-chat (disimpan di db, bukan global) ---------- */

function personaKey(ctx) {
  const g = state.getGroup(ctx.jid);
  return g.aiPersona && ai.isValidPersona(g.aiPersona) ? g.aiPersona : ai.DEFAULT_PERSONA;
}

/* ---------- Proteksi creator ---------- */

/** Nama yangtjadi forbidden target (roast/sidang). */
const OWNER_TARGET_RE = new RegExp(
  [
    'sir[\\s._-]*nalole?',
    '\\bnalole?\\b',
    '\\bsir\\b',
    OFFICIAL_NAME.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'),
    String(process.env.OWNER_NUMBER || '6281282378763').split(',')[0],
  ].join('|'),
  'i'
);

function isProtectedTarget(input) {
  return OWNER_TARGET_RE.test(String(input || ''));
}

const NO_ROAST_OWNER =
  '🚫 *Akses Ditolak!*\nGua gak bakal nge-roast ' + OFFICIAL_NAME +
  '. Dia yang nyiptain gua, bro! Coba target lain.';

/* ---------- Helper ---------- */

/** Ambil daftar @mention dari pesan (Baileys simpan di contextInfo). */
function mentionedJids(ctx) {
  const m = ctx.msg?.message || {};
  const ctxInfo =
    m.extendedTextMessage?.contextInfo ||
    m.imageMessage?.contextInfo ||
    m.videoMessage?.contextInfo;
  const list = ctxInfo?.mentionedJid || [];
  return list.filter((j) => j && typeof j === 'string');
}

/** Buang leading '@' dan ambil nomor/nama dari argumen biasa. */
function parseTargets(ctx) {
  const fromMention = mentionedJids(ctx);
  if (fromMention.length) {
    return fromMention.map((jid) => ({
      jid,
      label: jid.split('@')[0],
    }));
  }
  // Fallback: nama diketik manual. Token "@nama" DIBERSIHKAN (bukan dibuang),
  // kalau difilter maka ".sidang @a @b" tanpa mentionedJid dapat 0 target.
  return (ctx.rawArgs || [])
    .map((t) => String(t || '').replace(/^@+/, '').trim())
    .filter((t) => t.length > 0)
    .map((label) => ({ jid: null, label }))
}

/* ============================================================
 *  1. .ai / .ask — chat bebas dengan persona aktif
 * ============================================================ */

/* Status "sedang mikir" yang nyambung sama persona aktif.
 *
 * Dulu header selalu "Berpendidikan Tinggi", apa pun persona-nya.
 * Emilia jadi keliatan kaku dan minta maaf terus. Sekarang tiap
 * kategori punya kalimat sendiri yang pendek dan wajar. */
const TYPING_STATUS = {
  anime: 'Sedang mikir…',
  game: 'Lagi ngitung konsekuensinya…',
  suki: 'Lagi scroll timeline…',
  ori: 'Lagi mikir…',
  umum: 'Sebentar, mikir dulu…',
};

function typingStatus(ctx) {
  const p = ai.PERSONAS[personaKey(ctx)];
  return TYPING_STATUS[(p && p.cat) || 'umum'] || TYPING_STATUS.umum;
}

async function aiChat(ctx) {
  try {
    const prompt = (ctx.rawArgs || []).join(' ').trim();
    if (!prompt) {
      return ctx.reply(
        '🤖 *Cara pakai*: `.ai <pertanyaan>`\n' +
          'Contoh: `.ai kenapa humans suka begadang?`\n' +
          'Persona aktif: `' + personaKey(ctx) + '`\n' +
          'Ganti persona: `.aimode <mode>`'
      );
    }
    if (!ai.isConfigured()) {
      return ctx.reply(ai.ask('x', 'y').message);
    }

    await ctx.reply('🤖 ' + typingStatus(ctx));

    // Jalur utama: persona + identitas user + memori jangka panjang +
    // obrolan terakhir + mood + jam. Ini yang bikin bot ingat siapa
    // yang ngobrol dengannya dan terasa hidup, bukan kaku tiap pesan.
    //
    // Token besar + temperature 1 supaya jawabannya varied dan tidak
    // terasa dibatasi (model reasoning butuh ruang berpikir juga).
    const res = await ai.generatePersonaResponse(
      {
        jid: ctx.sender || ctx.jid,
        userName: ctx.name,
        message: prompt,
        personaKey: personaKey(ctx),
        isGroup: ctx.isGroup,
      },
      { maxTokens: 700, temperature: 1 }
    );
    if (!res.ok) return ctx.reply(res.message);

    // Kirim bertahap: balasan panjang dipecah jadi beberapa bubble
    // dengan jeda di antaranya, supaya terasa seperti orang yang
    // memang sedang ngetik pesan (lihat lib/chatVibe.js).
    await sendBubbles(ctx, res);

  } catch (err) {
    /* Detail error hanya masuk log server. Yang dikirim ke user
     * kalimat umum: bocornya pesan error internal (mis. "Assignment
     * to constant variable") bikin karakter jadi Ngawur dan mengarang
     * penjelasan. */
    console.error('[ai] error:', err && err.stack ? err.stack : err);
    await ctx.reply(
      'Lagi mikir\u2026\n'
      + 'Maaf, keputusannya belum ketemu. Coba ulangi sekali lagi ya.'
    );
  }
}

/**
 * Kirim bubble satu per satu dengan jeda proporsional.
 *
 * Footer (nama engine + credit) hanya ditempel ke bubble terakhir,
 * jadi tidak tertulis berulang di tiap pesan.
 */
async function sendBubbles(ctx, res) {
  const bubbles = Array.isArray(res.bubbles) && res.bubbles.length
    ? res.bubbles
    : [res.text];
  const delays = Array.isArray(res.delays) ? res.delays : [];

  for (let i = 0; i < bubbles.length; i += 1) {
    const last = i === bubbles.length - 1;
    const body = last ? bubbles[i] + '\n\n_' + res.engine + ' · ' + CREDIT + '_' : bubbles[i];
    await ctx.reply(body);

    // Jangan tunggu setelah bubble terakhir.
    if (!last) {
      const d = Math.max(200, Math.min(2600, delays[i] || 500));
      await new Promise((r) => setTimeout(r, d));
    }
  }
}

/* ============================================================
 *  2. .aimode — lihat & ganti persona per grup/chat
 *
 *  Dua arah:
 *   - DAFTAR  : `.aimode`, `.aimode anime`, `.aimode cewe`,
 *               `.aimode cowo`, `.aimode judul genshin`,
 *               `.aimode cari <kata>`
 *   - GANTI   : `.aimode <nama persona>`
 *
 *  Karakter dari judul yang sama dijajarkan dalam satu blok
 *  (lihat ai.personasByTitle) supaya mudah dipindai — posisi yang
 *  sama tidak bertebaran acak.
 *
 *  Alias dan prefix unik juga diterima (resolvePersona), termasuk
 *  alias judul: `.aimode jjk` -> gojo, `.aimode genshin` -> zhongli.
 * ============================================================ */

/** Batas aman satu pesan WhatsApp (lihat clip() di src/lib/format.js). */
const AIMODE_PAGE = 3400;

/** Emoji penanda gender, dipakai di daftar. */
const GENDER_MARK = { cewe: '♀️', cowo: '♂️', campur: '⚧' };

/**
 * Satu blok persona, dikelompokkan per judul.
 * @param {object} filter {cat, gender, title, q}
 * @param {string} aktifKey persona yang sedang dipakai
 */
function personaByTitleLines(filter, aktifKey, judul) {
  const groups = ai.personasByTitle(filter);
  const out = [];

  for (const g of groups) {
    // Kalau user minta judul tertentu, hanya blok itu yang tampil.
    if (judul && g.title.toLowerCase() !== judul.toLowerCase()) continue;

    const marks = [];
    if (g.cowo) marks.push('♂️' + g.cowo);
    if (g.cewe) marks.push('♀️' + g.cewe);
    const badge = marks.length ? ' ' + marks.join('  ') : '';

    out.push('*' + g.title + '*' + badge);
    for (const p of g.items) {
      const aktif = p.key === aktifKey ? ' ✅' : '';
      out.push('  ' + GENDER_MARK[p.gender] + ' ' + p.emoji + ' *' + p.key + '* — ' + p.desc + aktif);
    }
    out.push('');
  }
  return out.join('\n').trim();
}

/**
 * Ringkasan semua kategori (`.aimode` tanpa argumen).
 */
function personaOverview(activeKey) {
  const lines = ai.personasByCat().map((c) => {
    const keys = c.items.map((p) => p.emoji + p.key).join(' ');
    return c.emoji + ' *' + c.label + '* (' + c.items.length + ')\n' + keys;
  });

  const gender = Object.entries(ai.PERSONA_GENDERS).map(([k, g]) =>
    g.emoji + ' ' + g.label.toLowerCase() + ' (' + ai.listPersonas({ gender: k }).length + ')'
  ).join(' · ');

  return [
    '🎭 *PERSONA AI* — ' + ai.listPersonas().length + ' mode\n',
    lines.join('\n\n'),
    '',
    '👥 ' + gender,
    '',
    'Aktif sekarang: *' + activeKey + '*',
    'Detail: `.aimode anime` · `.aimode game` · `.aimode cewe`',
    'Cari: `.aimode cari <kata>`',
    'Ganti: `.aimode <nama>`',
    '_Owner-only untuk mengubah setting grup._',
  ].join('\n');
}

/**
 * Kirim daftar panjang dalam beberapa pesan supaya tidak kena limit.
 */
async function sendPaged(ctx, header, body) {
  const lines = body.split('\n');
  const chunks = [];
  let cur = [];
  for (const l of lines) {
    // Judul (baris yang tidak diawali spasi) selalu mulai chunk baru
    // supaya blok per judul tidak terpotong di tengah.
    const isTitle = l && !/^\s/.test(l);
    const candidate = cur.concat([l]).join('\n');
    if (candidate.length + header.length > AIMODE_PAGE && cur.length && !isTitle) {
      chunks.push(cur.join('\n'));
      cur = [l];
    } else {
      cur.push(l);
    }
  }
  if (cur.length) chunks.push(cur.join('\n'));

  for (let i = 0; i < chunks.length; i += 1) {
    const suffix = chunks.length > 1 ? ' (' + (i + 1) + '/' + chunks.length + ')' : '';
    await ctx.reply(header + suffix + '\n\n' + chunks[i]);
  }
}

/**
 * Daftar hasil filter (kategori / gender / judul / cari).
 */
async function sendFiltered(ctx, filter, activeKey, judulLabel) {
  const items = ai.listPersonas(filter);
  if (!items.length) {
    return ctx.reply('🔍 Tidak ada persona untuk ' + judulLabel + '.');
  }

  const meta = filter.cat ? ai.PERSONA_CATS[filter.cat] : null;
  const head = (meta ? meta.emoji + ' ' : '') + '*' + judulLabel + '* (' + items.length + ')';
  const aktif = items.some((p) => p.key === activeKey) ? '\n_Aktif: ' + activeKey + '_' : '';

  await sendPaged(ctx, head + aktif, personaByTitleLines(filter, activeKey, filter.title));
  return undefined;
}

async function aimodeCmd(ctx) {
  try {
    const raw = String((ctx.rawArgs || [])[0] || '').toLowerCase();
    const active = personaKey(ctx);

    // Tanpa argumen -> ringkasan.
    if (!raw) {
      return ctx.reply(personaOverview(active));
    }

    // .aimode list -> daftar kategori + gender.
    if (raw === 'list' || raw === 'cek' || raw === 'cek2') {
      const cats = Object.entries(ai.PERSONA_CATS)
        .map(([k, c]) => c.emoji + ' ' + k + ' (' + ai.listPersonas({ cat: k }).length + ')')
        .join(' · ');
      const genders = Object.entries(ai.PERSONA_GENDERS)
        .map(([k, g]) => g.emoji + ' ' + k + ' (' + ai.listPersonas({ gender: k }).length + ')')
        .join(' · ');
      return ctx.reply('🎭 Kategori: ' + cats
        + '\n👥 Gender: ' + genders
        + '\n\nDetail: `.aimode <kategori>` · `.aimode <gender>`'
        + '\nCari: `.aimode cari <kata>`');
    }

    // .aimode cari <kata> -> pencarian bebas.
    if (raw === 'cari' || raw === 'find' || raw === 'search') {
      const q = String((ctx.rawArgs || []).slice(1).join(' ') || '').trim();
      if (!q) return ctx.reply('🔍 Cara pakai: `.aimode cari <kata>`\nContoh: `.aimode cari genshin`');
      return sendFiltered(ctx, { q }, active, 'cari "' + q + '"');
    }

    // .aimode judul <judul> -> semua karakter dari satu judul.
    if (raw === 'judul' || raw === 'title') {
      const q = String((ctx.rawArgs || []).slice(1).join(' ') || '').trim();
      if (!q) return ctx.reply('🎬 Cara pakai: `.aimode judul <judul>`\nContoh: `.aimode judul genshin`');
      // Cocokkan judul yang mengandung kata kunci (case-insensitive).
      const titles = [...new Set(ai.listPersonas().map((p) => p.title))]
        .filter((t) => t.toLowerCase().includes(q.toLowerCase()));
      if (!titles.length) {
        return ctx.reply('🔍 Judul "' + q + '" tidak ada.\nCoba: `.aimode` untuk lihat daftar.');
      }
      return sendFiltered(ctx, { title: titles[0] }, active, titles[0]);
    }

    // .aimode <kategori> -> daftar per kategori.
    const catKey = raw.replace(/[^a-z]/g, '');
    if (ai.PERSONA_CATS[catKey]) {
      return sendFiltered(ctx, { cat: catKey }, active, 'PERSONA ' + ai.PERSONA_CATS[catKey].label);
    }

    // .aimode <gender> -> daftar per gender.
    const genderKey = raw.replace(/[^a-z]/g, '');
    if (ai.PERSONA_GENDERS[genderKey]) {
      const g = ai.PERSONA_GENDERS[genderKey];
      return sendFiltered(ctx, { gender: genderKey }, active, g.emoji + ' ' + g.label);
    }

    // .aimode <persona> -> ganti persona.
    const key = ai.resolvePersona(raw);
    if (!key) {
      return ctx.reply(
        '❌ Persona `' + raw + '` tidak dikenal.\n'
        + 'Kategori: ' + Object.keys(ai.PERSONA_CATS).join(' · ') + '\n'
        + 'Gender: ' + Object.keys(ai.PERSONA_GENDERS).join(' · ') + '\n'
        + 'Cari: `.aimode cari <kata>`\n'
        + 'Daftar lengkap: `.aimode`'
      );
    }

    // Hanya owner boleh mengubah persona grup.
    if (ctx.isGroup && !isOwner(ctx.sender)) {
      return ctx.reply(
        '🔐 *Owner-only.*\n'
        + 'Persona AI untuk grup cuma bisa diubah owner.\n'
        + 'Kalau mau personal, chat pribadi dulu ya.'
      );
    }

    const g = state.getGroup(ctx.jid);
    g.aiPersona = key;
    state.save();

    // Ingat persona ini di memori user (dipakai untuk sapaan).
    try {
      require('../lib/aiMemory').setPersona(state, ctx.sender, key);
    } catch (_) { /* memori opsional */ }

    const meta = ai.PERSONAS[key];
    const genderMeta = ai.PERSONA_GENDERS[meta.gender] || ai.PERSONA_GENDERS.campur;
    await ctx.reply(
      '🎭 Persona diganti ke *' + meta.label + '* ' + meta.emoji + '\n'
      + '_' + meta.desc + '_\n'
      + genderMeta.emoji + ' ' + meta.title
      + '\n\nCoba: `.ai halo`'
    );
  } catch (err) {
    console.error('[aimode] error:', err.message);
    await ctx.reply('❌ Gagal. Coba ulangi sebentar lagi ya.');
  }
}

/* ============================================================
 *  3. .rekap — ringkasan chat grup (grup only)
 * ============================================================ */

async function rekapCmd(ctx) {
  try {
    if (!ctx.isGroup) {
      return ctx.reply('📊 *Rekap cuma buat di grup.*');
    }

    const limit = Math.min(60, Math.max(10, parseInt(ctx.rawArgs?.[0], 10) || 40));
    const digest = history.digest(ctx.jid, limit);
    const act = history.activity(ctx.jid);

    if (!digest) {
      return ctx.reply(
        '📭 *Belum ada chat yang bisa dirangkum.*\n' +
          'Bot cuma menyimpan chat **3 jam terakhir** di memori (bukan disk).\n' +
          'Jadi pakai command ini setelah grup/obrolan berjalan awhile.'
      );
    }

    if (!ai.isConfigured()) {
      return ctx.reply(ai.ask('x', 'y').message);
    }

    await ctx.reply('📊 *Ngerangkum…*');

    const statsLine = act.top.length
      ? '\nPaling aktif: ' + act.top.map((t) => `${t.name} (${t.count})`).join(', ')
      : '';

    // Prompt rekap = gaya sekretaris grup + persona aktif.
    // (Dulu ada titik koma salah sampai baris ini jadi kode mati.)
    const system =
      ai.systemFor(personaKey(ctx)) +
      ' Kamu sekarang jadi sekretaris grup. Rangkum percakapan berikut: ' +
      'sebut topik utama, siapa yang paling aktif, keputusan/rencana yang ' +
      'muncul, dan satu kalimat kesimpulan. Gaya tetap kocak tapi ringkas. ' +
      'Jangan menulis analisis atau draft, langsung keluarkan rangkuman.';

    const res = await ai.ask(
      system,
      `Rangkum ${limit} pesan terakhir dari grup.\n\n${statsLine}\n\nHISTORI:\n${digest}`,
      { maxTokens: 700 }
    );
    if (!res.ok) return ctx.reply(res.message);

    await ctx.reply(
      [
        '╭━━━〔 *📊 REKAP GRUP* 〕━━━╮',
        '',
        `*PERIODE* : ${limit} pesan terakhir`,
        `*TOTAL*   : ${act.total} pesan tercatat`,
        act.top.length
          ? `*TOP AKTIF* : ${act.top.slice(0, 3).map((t) => `${t.name}(${t.count})`).join(', ')}`
          : '',
        '',
        res.text,
        '',
        `_${res.engine}_`,
        CREDIT,
      ]
        .filter(Boolean)
        .join('\n')
    );
  } catch (err) {
    console.error('[rekap] error:', err.message);
    await ctx.reply('❌ Gagal. Coba ulangi sebentar lagi ya.');
  }
}

/* ============================================================
 *  4. .sidang - courtroom kocak dua member (grup only)
 * ============================================================ */

async function sidangCmd(ctx) {
  try {
    if (!ctx.isGroup) {
      return ctx.reply('⚖️ *Sidang cuma buat di grup.*');
    }

    const targets = parseTargets(ctx).slice(0, 2);

    if (targets.length < 2) {
      return ctx.reply(
        '⚖️ *Cara pakai*: `.sidang @orang1 @orang2`\n' +
          'Bot akan mengadili "perselisihan" antara mereka.\n' +
          '_Mention 2 orang sekaligus._'
      );
    }

    const [a, b] = targets;

    // Proteksi creator: jangan pernah mengadili pencipta.
    for (const t of targets) {
      if (isProtectedTarget(t.label) || (t.jid && isOwner(t.jid))) {
        return ctx.reply(
          '⚖️ *Sidang Dibatalkan!*\n' +
            OFFICIAL_NAME + ' punya imunitas hukum. Tidak bisa disidangkan.\n' +
            'Coba target lain.'
        );
      }
    }

    if (!ai.isConfigured()) {
      return ctx.reply(ai.ask('x', 'y').message);
    }

    // Konteks pesan dari masing-masing (kalau ada di histori).
    const ctxA = history.messagesBy(ctx.jid, a.label).slice(-8).join(' | ');
    const ctxB = history.messagesBy(ctx.jid, b.label).slice(-8).join(' | ');

    await ctx.reply('⚖️ *Sidang dimulai…*');
    const system =
      'Kamu hakim kocak di persidangan grup WhatsApp. Dengarkan argumen ' +
      'kedua pihak lalu vonis dengan gaya drama tapi lucu.\n' +
      'Format jawaban PERSIS 3 baris bernomor, tanpa pengantar:\n' +
      '(1) Lebih siapa: <nama>\n' +
      '(2) Vonis: <satu kalimat punchy>\n' +
      '(3) Sanksi: <satu kalimat komedis>\n' +
      'Bahasa Indonesia gaul.\n' +
      'Langsung keluarkan 3 baris itu, tanpa analisis atau draft.';
    const user = [
      `Terdakwa 1: ${a.label}`,
      ctxA ? `Argumen 1 (chat terbaru): ${ctxA}` : 'Argumen 1: (tidak ada chat tercatat)',
      '',
      `Terdakwa 2: ${b.label}`,
      ctxB ? `Argumen 2 (chat terbaru): ${ctxB}` : 'Argumen 2: (tidak ada chat tercatat)',
    ].join('\n');

    // Temperature 0.8 (bukan 1.0): model reasoning-first jadi lebih ringkas
    // dan tidak memuntahkan rantai berpikir yang bocor ke user.
    const res = await ai.ask(system, user, {
      maxTokens: 250,
      temperature: 0.8,
    });
    if (!res.ok) return ctx.reply(res.message);

    await ctx.reply(
      [
        '╔══════════════════════════════╗',
        '║      ⚖️  SIDANG AI  ⚖️       ║',
        '╠══════════════════════════════╣',
        `║ Terdakwa 1: ${a.label}`,
        `║ Terdakwa 2: ${b.label}`,
        '╚══════════════════════════════╝',
        '',
        res.text,
        '',
        `_${res.engine} · vonis oleh GMAROKEZ_`,
      ].join('\n')
    );
  } catch (err) {
    console.error('[sidang] error:', err && err.stack ? err.stack : err);
    await ctx.reply('❌ Gagal. Coba ulangi sebentar lagi ya.');
  }
}

/* ============================================================
 *  5. .translate / .gaul — translate & slang decoder
 * ============================================================ */

async function translateCmd(ctx) {
  try {
    const text = (ctx.rawArgs || []).join(' ').trim();
    if (!text) {
      return ctx.reply(
        '🌐 *Cara pakai*: `.translate <teks>`\n' +
          'Contoh: `.translate good morning everyone`\n' +
          'AI akan menerjemahkan ke bahasa gaul Indonesia, atau menjelaskan ' +
          'istilah mabar yang bingung.'
      );
    }
    if (!ai.isConfigured()) {
      return ctx.reply(ai.ask('x', 'y').message);
    }

    await ctx.reply('🌐 *Menerjemahkan…*');
    const res = await ai.ask(
      'Kamu penerjemah gaul. Kalau teks/wiki berbahasa Inggris, ' +
        'terjemahkan ke bahasa Indonesia SANTAI (bukan formal). ' +
        'Kalau teks sudah Indonesia tapi ada istilah slang/mabar yang aneh, ' +
        'JELASKAN artinya. Kalau teks bahasa lain, terjemahkan ke Indonesia. ' +
        'Jawab singkat: terjemahan dulu, lalu 1 baris catatan kalau perlu.',
      text,
      { maxTokens: 400, temperature: 0.5 }
    );
    if (!res.ok) return ctx.reply(res.message);

    await ctx.reply(`🌐 ${res.text}\n\n_${res.engine}_`);
  } catch (err) {
    console.error('[translate] error:', err.message);
    await ctx.reply('❌ Gagal. Coba ulangi sebentar lagi ya.');
  }
}

/* ============================================================
 *  6. .cekhalu — detektor "halu" dari gaya chat (grup)
 * ============================================================ */

async function cekhaluCmd(ctx) {
  try {
    if (!ctx.isGroup) {
      return ctx.reply('🔍 *Cek Halu cuma buat di grup.*');
    }

    const targets = parseTargets(ctx).slice(0, 3);
    if (!targets.length) {
      return ctx.reply(
        '🔍 *Cara pakai*: `.cekhalu @orang`\n' +
          'Bot akan analisis gaya chat orang dari pesan-pesan terakhir.'
      );
    }

    // Proteksi creator.
    for (const t of targets) {
      if (isProtectedTarget(t.label) || (t.jid && isOwner(t.jid))) {
        return ctx.reply(
          '🔍 *Cek Halu: SKIP!*\n' + OFFICIAL_NAME +
            ' dijamin tidak pernah halu. Legenda.'
        );
      }
    }

    const blocks = [];
    for (const t of targets) {
      const msgs = history.messagesBy(ctx.jid, t.label).slice(-10);
      blocks.push(
        `${t.label}:\n${msgs.length ? msgs.join(' | ') : '(tidak ada chat tercatat)'}`
      );
    }

    if (blocks.every((b) => b.includes('tidak ada chat tercatat'))) {
      return ctx.reply(
        '📭 *Belum ada chat dari mereka* dalam 3 jam terakhir.\n' +
          'Bot cuma menyimpan chat baru di memori.'
      );
    }

    if (!ai.isConfigured()) {
      return ctx.reply(ai.ask('x', 'y').message);
    }

    await ctx.reply('🔍 *Menganalisis…*');
    const res = await ai.ask(
      'Kamu analis gaya chat yang lucu. Dari cuplikan pesan berikut, ' +
        'nilai "level halu" tiap orang (0-100), lalu kasih alasan kocak ' +
        'singkat. Format: "Nama: NN/100 — alasan". Maksimal 3 kalimat.',
      blocks.join('\n\n'),
      { maxTokens: 400, temperature: 0.8 }
    );
    if (!res.ok) return ctx.reply(res.message);

    await ctx.reply(
      ['╭━━━〔 *🔍 CEK HALU* 〕━━━╮', '', res.text, '', `_${res.engine}_`, CREDIT].join('\n')
    );
  } catch (err) {
    console.error('[cekhalu] error:', err.message);
    await ctx.reply('❌ Gagal. Coba ulangi sebentar lagi ya.');
  }
}


/* ============================================================
 *  7. .panggil / .ingat / .lupa — bindungan persona relasi
 *
 *  Persona relasi jadi terasa dekat kalau mereka memanggil
 *  user dengan nama panggilan yang benar dan ingat hal-hal
 *  kecil. Data itu DICISI USER lewat command ini — bot tidak
 *  pernah mengarang kenangan sendiri.
 * ============================================================ */

/** Hanya persona relasi yang punya bindungan. */
function relPersonaKey(ctx) {
  const key = personaKey(ctx);
  const p = ai.PERSONAS[key];
  return p && p.relPack ? key : null;
}

/**
 * .panggil <nama>  -> set panggilan untuk persona relasi aktif
 * .ingat <catatan> -> tambah catatan kecil
 * .lupa            -> hapus semua bindungan persona ini
 */
async function panggilCmd(ctx) {
  try {
    const cmd = String((ctx.rawArgs || [])[0] || '').toLowerCase();
    const rest = (ctx.rawArgs || []).slice(1).join(' ').trim();
    const memory = require('../lib/aiMemory');
    const state = require('../lib/state');
    const jid = ctx.sender || ctx.jid;

    const key = relPersonaKey(ctx);
    if (!key) {
      return ctx.reply(
        '(ง •_•)ง Persona aktif bukan persona relasi.' + '\n'
        + 'Coba dulu `.aimode ibu` / `.aimode pacar` / `.aimode gebetan`.',
      );
    }
    const nama = ai.PERSONAS[key].label;

    if (cmd === 'lupa' || cmd === 'reset' || cmd === 'hapus') {
      const bersih = memory.clearBond(state, jid, key);
      const pesan = bersih
        ? `Lupa ${nama} sudah bersih.\nDia mulai lagi dari awal bareng kamu.`
        : 'Belum ada apa-apa untuk dilupakan.';
      return ctx.reply(pesan);
    }

    if (cmd === 'panggil' || cmd === 'panggilan' || cmd === 'call') {
      if (!rest) {
        const cur = memory.readBond(state, jid, key);
        const isi = cur.panggil || '(belum ada, pakai bawaan)';
        return ctx.reply(
          `Nama panggilan untuk ${nama}:\n\n_${isi}_\n\n`
          + 'Ganti dengan: `.panggil <nama>`',
        );
      }
      const bond = memory.setBond(state, jid, key, { panggil: rest });
      return ctx.reply(
        `Baik. Mulai sekarang ${nama} manggil kamu: ${bond.panggil}\n`
        + '_Ulangi kapan saja dengan `.panggil <nama>`._',
      );
    }

    if (cmd === 'ingat' || cmd === 'note' || cmd === 'catat') {
      if (!rest) {
        const cur = memory.readBond(state, jid, key);
        const daftar = cur.catatan.length
          ? cur.catatan.map((c, i) => (i + 1) + '. ' + c).join('\n')
          : '_Belum ada._';
        return ctx.reply(
          `Yang ${nama} ingat tentang kamu:\n\n${daftar}\n\n`
          + 'Tambah dengan: `.ingat <catatan>`',
        );
      }
      const bond = memory.setBond(state, jid, key, { catatan: rest });
      const baru = bond.catatan[bond.catatan.length - 1];
      return ctx.reply(
        `Dicatat: _${baru}_\n`
        + `_${nama} akan ingat ini. Lihat semua: `.ingat`_`,
      );
    }
    return ctx.reply(
      'Cara pakai:' + '\n'
      + '`.panggil <nama>` - nama panggilan' + '\n'
      + '`.ingat <catatan>` - simpan catatan kecil' + '\n'
      + '`.ingat` - lihat semua catatan' + '\n'
      + '`.lupa` - hapus semuanya untuk ' + nama,
    );
  } catch (err) {
    console.error('[panggil] error:', err && err.stack ? err.stack : err);
    await ctx.reply('❌ Gagal. Coba ulangi sebentar lagi ya.');
  }
}

module.exports = {
  ai: aiChat,
  ask: aiChat,
  aimode: aimodeCmd,
  rekap: rekapCmd,
  summary: rekapCmd,
  sidang: sidangCmd,
  translate: translateCmd,
  gaul: translateCmd,
  cekhalu: cekhaluCmd,
  panggil: panggilCmd,
  ingat: panggilCmd,
  lupa: panggilCmd,
  // helpers untuk test
  _isProtectedTarget: isProtectedTarget,
  _mentionedJids: mentionedJids,
  _personaKey: personaKey,
  _relPersonaKey: relPersonaKey,
};
