'use strict';

/**
 * ============================================================
 *  SEARCH TOOLS  —  .deal .game .resep .manga .manhwa .sauce
 * ============================================================
 *
 *  Semua panggilan API ada di src/lib/searchScraper.js.memformat + pesan error yang jelas ke user.
 *
 *  SETIAP COMMAND HARUS MENJAWAB 3 PERTANYAAN:
 *    1) Apa yang dikembalikan
 *    2) Kenapa hasilnya begini (kalau ada batasan)
 *    3) Apa yang bisa user lakukan selanjutnya  ("Lanjut: ...")
 *    Ini penting: command yang cuma dump JSON bikin user bingung.
 */

const ss = require('../lib/searchScraper');
const hooks = require('../listeners/hooks');
const { BRAND } = require('../lib/gmarokezData');

const NL = String.fromCharCode(10);
const CREDIT = BRAND.credit;
const TICK = String.fromCharCode(96);

/** Kotak hasil pencarian. */
function box(title, lines, note) {
  const out = ['╭━━━ ' + title + ' ━━━╮'];
  out.push(...lines.filter((l) => l !== undefined && l !== null));
  out.push('╰────────────────────');
  if (note) out.push(note);
  return out.join(NL);
}

function foot(next) {
  return (next ? NL + '➡️ *Lanjut:* ' + next + NL : NL) + CREDIT;
}

/** Reaksi status: dipanggil sebelum & sesudah proses. */
async function mark(ctx, emoji) {
  try {
    await hooks.react(ctx.sock, ctx.jid, ctx.msg.key, emoji);
  } catch (_) { /* reaksi itu bonus */ }
}

/** Pesan error yang menjelaskan penyebab + jalan keluarnya. */
function errBox(res, next) {
  const peta = {
    empty: ['❓ Kosong', 'Kamu belum nulis apa yang mau dicari.'],
    notfound: ['🔍 Tidak ketemu', 'Databases-nya tidak punya data itu.'],
    network: ['📡 Server mati', 'API sumber sedang tidak merespons.'],
    timeout: ['⏱️ Kelamaan', 'Server sumber lambat.'],
    shape: ['📦 Data aneh', 'Format jawaban server berubah.'],
    notavailable: ['🚫 Tidak tersedia', 'Fitur ini sengaja dimatikan.'],
  };
  const [judul, pesan] = peta[res.reason] || ['❌ Gagal', 'Tidak diketahui.'];

  return box(judul, [
    pesan,
    res.detail ? '_' + res.detail + '_' : '',
    '',
    'Coba lagi nanti, atau pakai perintah lain.',
  ].filter(Boolean), foot(next));
}

/* ============================================================
 *  .deal <judul>
 * ============================================================ */

async function dealCmd(ctx) {
  const q = (ctx.rawArgs || []).join(' ').trim();

  if (!q) {
    return ctx.reply(
      box('💸 *DEAL GAME*', [
        'Cari harga diskon game di beberapa toko.',
        '',
        '*Cara pakai:*',
        '  ' + TICK + '.deal elden ring' + TICK,
        '  ' + TICK + '.deal cyberpunk 2077' + TICK,
        '  ' + TICK + '.deal persona 5' + TICK,
        '',
        'Pakai nama judul *dalam bahasa Inggris* ya.',
      ], foot(TICK + '.game hollow knight' + TICK + ' untuk info game'))
    );
  }

  await mark(ctx, '⏳');
  const res = await ss.gameDeals(q);

  if (!res.ok) {
    await mark(ctx, '❌');
    return ctx.reply(errBox(res, 'Coba judul versi lebih pendek, misal ' + TICK + '.deal elden ring' + TICK));
  }

  await mark(ctx, '✅');

  const lines = [];
  for (const d of res.deals) {
    lines.push('');
    lines.push('*' + d.title + '*');
    lines.push('💰 Rp ' + d.rpSale.toLocaleString('id-ID') + '  ← normal Rp ' + d.rpNormal.toLocaleString('id-ID')
      + (d.discount > 0 ? '  (*-' + d.discount + '%*)' : ''));
    lines.push('🏪 ' + d.store + (d.steam ? '  ·  Steam ID ' + d.steam : ''));
  }

  return ctx.reply(
    box('💸 *DEAL* — ' + res.query, [
      'Ditemukan ' + res.deals.length + ' promo:',
      ...lines,
      '',
      '_Harga dari CheapShark. Cek lagi di toko sebelum beli._',
    ], foot('Ketik ' + TICK + '.game ' + q + TICK + ' untuk info game-nya'))
  );
}

/* ============================================================
 *  .game <judul>
 * ============================================================ */

async function gameCmd(ctx) {
  const q = (ctx.rawArgs || []).join(' ').trim();

  if (!q) {
    return ctx.reply(
      box('🎮 *INFO GAME*', [
        'Lihat info singkat sebuah game.',
        '',
        '*Cara pakai:*',
        '  ' + TICK + '.game hollow knight' + TICK,
        '  ' + TICK + '.game celeste' + TICK,
        '',
        'Lihat juga: ' + TICK + '.deal <judul>' + TICK + ' untuk harga diskon.',
      ], foot(TICK + '.deal hollow knight' + TICK))
    );
  }

  await mark(ctx, '⏳');
  const res = await ss.gameInfo(q);

  if (!res.ok) {
    await mark(ctx, '❌');
    return ctx.reply(errBox(res, 'Coba judul Inggris yang lebih umum, misal ' + TICK + '.game celeste' + TICK));
  }

  await mark(ctx, '✅');

  const lines = [
    '*' + res.title + '*',
    '',
    '🏷️ Genre: ' + (res.genres.length ? res.genres.join(' · ') : '_tidak tersedia di sumber_'),
  ];
  if (res.developer.length) lines.push('🛠️ Developer: ' + res.developer.join(', '));
  if (res.publisher.length) lines.push('🏢 Publisher: ' + res.publisher.join(', '));
  if (res.release) lines.push('📅 Rilis: ' + res.release);
  if (res.steam) lines.push('🎮 Steam AppID: ' + res.steam);
  if (res.alternatives.length) lines.push('', '🔁 Mirip: ' + res.alternatives.join(', '));

  const catatan = res.lengkap
    ? ''
    : NL + '_Genre/developer tidak tersedia dari sumber ini '
      + '(CheapShark kadang 500 untuk endpoint detail). Judul & Steam ID tetap akurat._';

  return ctx.reply(
    box('🎮 *GAME* — ' + res.query, lines, foot(TICK + '.deal ' + q + TICK + ' cek harga diskon') + catatan)
  );
}

/* ============================================================
 *  .resep <makanan>
 * ============================================================ */

async function resepCmd(ctx) {
  const q = (ctx.rawArgs || []).join(' ').trim();

  if (!q) {
    return ctx.reply(
      box('🍳 *RESEP*', [
        'Cari resep + langkah masaknya.',
        '',
        '*Cara pakai:*',
        '  ' + TICK + '.resep carbonara' + TICK,
        '  ' + TICK + '.resep chicken parmesan' + TICK,
        '',
        '*Penting:* database TheMealDB isinya',
        'masakan **Barat/Eropa** saja. Resep khas',
        'Indonesia (nasi goreng, rendang, sate) belum ada di sana.',
        '',
        'Kalau tidak ketemu, coba kata kunci',
        'bahan: ' + TICK + '.resep chicken' + TICK,
      ], foot('Coba: ' + TICK + '.resep pasta' + TICK + ' atau ' + TICK + '.resep seafood' + TICK))
    );
  }

  await mark(ctx, '⏳');
  const res = await ss.recipe(q);

  if (!res.ok) {
    await mark(ctx, '❌');
    return ctx.reply(
      box('🍳 *TIDAK KETEMU*', [
        'Belum ada resep *"' + q + '"* di database.',
        '',
        'TheMealDB memang hanya punya makanan Barat.',
        '',
        '*Coba nama makanan Barat:*',
        '  ' + TICK + '.resep pasta' + TICK + ' · ' + TICK + '.resep sushi' + TICK,
        '  ' + TICK + '.resep chicken' + TICK + ' · ' + TICK + '.resep beef' + TICK,
        '  ' + TICK + '.resep seafood' + TICK,
      ], foot('Atau tanya AI: ' + TICK + '.ai resep ' + q + TICK))
    );
  }

  await mark(ctx, '✅');

  const lines = [
    '*' + res.title + '*' + (res.area ? '  ·  ' + res.area : ''),
    '',
    '*🥕 BAHAN:*',
  ];
  for (let i = 0; i < res.ingredients.length; i++) {
    lines.push('  ' + (i + 1) + '. ' + res.ingredients[i]);
  }

  lines.push('');
  lines.push('*👨‍🍳 LANGKAH:*');
  for (let i = 0; i < res.steps.length && i < 8; i++) {
    lines.push('  ' + (i + 1) + '. ' + res.steps[i].slice(0, 160));
  }
  if (res.steps.length > 8) {
    lines.push('  _…dan ' + (res.steps.length - 8) + ' langkah lagi._');
  }
  if (res.youtube) {
    lines.push('');
    lines.push('🎥 Video: ' + res.youtube);
  }

  return ctx.reply(box('🍳 *RESEP*', lines, foot('Simpan biar gampang dicari lagi')));
}

/* ============================================================
 *  .manga / .manhwa / .comic
 * ============================================================ */

async function mangaCmd(ctx, isManhwa) {
  const q = (ctx.rawArgs || []).join(' ').trim();
  const label = isManhwa ? 'MANHWA' : 'MANGA';

  if (!q) {
    return ctx.reply(
      box('📖 *' + label + '*', [
        'Cari info manga / manhwa dari MangaDex.',
        '',
        '*Cara pakai:*',
        '  ' + TICK + '.manga one piece' + TICK,
        '  ' + TICK + '.manga chainsaw man' + TICK,
        '  ' + TICK + '.manhwa solo leveling' + TICK,
        '',
        'Bedanya: ' + TICK + '.manga' + TICK + ' semua manga,',
        TICK + '.manhwa' + TICK + ' khusus manhwa (Korea).',
        'Untuk anime, pakai ' + TICK + '.anime' + TICK + '.',
      ], foot('Coba: ' + TICK + '.manga berserk' + TICK))
    );
  }

  await mark(ctx, '⏳');
  const res = await ss.manga(q, isManhwa);

  if (!res.ok) {
    await mark(ctx, '❌');
    return ctx.reply(
      box('📖 *TIDAK KETEMU*', [
        'Tidak ada manga/manhwa *"' + q + '"*.',
        '',
        'MangaDex cari pakai judul **bahasa Inggris/Asia**.',
        'Coba ejaan berbeda atau pakai judul aslinya.',
      ], foot('Coba: ' + TICK + '.manga naruto' + TICK))
    );
  }

  await mark(ctx, '✅');
  const top = res.results[0];
  const lines = [
    '*' + top.title + '*',
    '',
    '📗 Status : ' + (top.status || '-') + (top.year ? '  ·  ' + top.year : ''),
  ];
  if (top.altTitles.length) lines.push('🔁 Alias  : ' + top.altTitles.join(', '));
  if (top.genres.length) lines.push('🏷️ Genre  : ' + top.genres.join(', '));
  if (top.desc) {
    lines.push('');
    lines.push('📝 *Sinopsis:*');
    lines.push(top.desc.slice(0, 350));
  }
  if (res.results.length > 1) {
    lines.push('');
    lines.push('📚 *Lainnya:*');
    for (let i = 1; i < Math.min(4, res.results.length); i++) {
      lines.push('  ' + i + '. ' + res.results[i].title + ' (' + res.results[i].status + ')');
    }
  }
  lines.push('');
  lines.push('🔗 Baca: mangadex.org');

  const next = TICK + '.manga ' + top.title.split(/[\s(]/)[0] + TICK
    + '  (kalau mau detail)';

  if (top.cover) {
    const buf = await ss.imageBuffer(top.cover);
    if (buf) return ctx.sock.sendMessage(ctx.jid, {
      image: buf,
      caption: box('📖 *' + label + '*', lines, foot(next)),
    });
  }

  return ctx.reply(box('📖 *' + label + '*', lines, foot(next)));
}

/* ============================================================
 *  .sauce — reverse image (anime)
 * ============================================================ */

async function sauceCmd(ctx) {
  const q = (ctx.msg && ctx.msg.message) || {};
  const info = q.extendedTextMessage && q.extendedTextMessage.contextInfo;

  if (!info || !info.quotedMessage) {
    return ctx.reply(
      box('🔎 *SAUCE (reverse image)*', [
        'Cari anime dari screenshot.',
        '',
        '*Cara pakai:*',
        '  1. Reply screenshot anime',
        '  2. Ketik ' + TICK + '.sauce' + TICK,
        '',
        '_Hanya untuk anime, belum komik._',
        'Trace.moe butuh gambar yang bisa diakses',
        'publik, jadi screenshot dari grup tertutup',
        'kadang gagal.',
      ], foot('Reply fotonya, lalu ' + TICK + '.sauce' + TICK))
    );
  }

  const img = info.quotedMessage.imageMessage;
  if (!img) {
    return ctx.reply(
      box('🔎 *SAUCE*', [
        'Yang kamu reply bukan gambar.',
        'Reply foto/screenshot anime, lalu ' + TICK + '.sauce' + TICK + '.',
      ])
    );
  }

  await mark(ctx, '⏳');
  ctx.reply('⏳ Mengambil gambar…');

  const { downloadImage } = require('../lib/media');
  const buf = await downloadImage(info.quotedMessage).catch(() => null);
  if (!buf) {
    await mark(ctx, '❌');
    return ctx.reply('❌ Gagal mengambil gambar. Coba screenshot ulang.');
  }

  // Trace.moe butuh URL publik, bukan buffer lokal.
  // Cara paling sederhana & murah: pakai thumbnail CDN WhatsApp
  // bila ada, kalau tidak -> beri tahu, jangan karang.
  const url = img.url || null;
  if (!url) {
    await mark(ctx, '❌');
    return ctx.reply(
      '❌ Gambar ini tidak punya URL publik yang bisa diproses.\n'
      + '_Trace.moe hanya bisa menerima URL, bukan file lokal._'
    );
  }

  const res = await ss.sauceByUrl(url);

  if (!res.ok) {
    await mark(ctx, '❌');
    return ctx.reply(
      box('🔎 *TIDAK KETEMU*', [
        'Tidak ada anime yang cocok dengan gambar itu.',
        '',
        'Bisa jadi bukan screenshot anime, atau',
        'gambarnya terlalu blur.',
      ], foot('Coba screenshot lain, atau ' + TICK + '.anime <judul>' + TICK))
    );
  }

  await mark(ctx, '✅');

  const lines = [
    '*' + res.title + '*',
    '',
    '🎯 Kecocokan : ' + (res.similarity || 0).toFixed(2) + '%'
      + ((res.similarity || 0) < 60 ? '  __(rendah, ini tebakan)_' : ''),
  ];
  if (res.episode) lines.push('📺 Episode  : ' + res.episode);
  if (res.season || res.year) {
    lines.push('📆 Rilis    : ' + [res.season, res.year].filter(Boolean).join(' '));
  }
  if (res.from !== null && res.to !== null) {
    lines.push('⏱️ Detik    : ' + res.from + 's – ' + res.to + 's di video');
  }
  if (res.mal) lines.push('🔗 MyAnimeList: ' + res.mal);

  return ctx.reply(
    box('🔎 *SAUCE*', lines, foot(TICK + '.anime ' + res.title.split(/[:(]/)[0].trim() + TICK))
  );
}

/* ============================================================
 *  .spec — DINONAKTIFKAN dengan jujur
 * ============================================================ */

async function specCmd(ctx) {
  return ctx.reply(
    box('📱 *SPESIFIKASI HP*', [
      'Fitur ini **sengaja dimatikan**.',
      '',
      'Saya sudah coba scrape GSMArena dan hasilnya',
      '*salah*: halaman "poco_f6_pro" balikannya',
      '"Tecno Camon 30 Premier" — HP yang beda total.',
      '',
      'Menampilkan spec yang salah lebih berbahaya',
      'daripada tidak menampilkan, jadi bot memilih',
      'diam daripada berbohong.',
      '',
      'Kalau mau hidup lagi nanti: butuh GSMArena',
      'API resmi (berbayar) atau sumber data open',
      'yang endpoint-nya stabil.',
    ], foot('Alternatif sementara: ' + TICK + '.ai spesifikasi ' + TICK + '<tipe hp> —cipienta IA, bukan data resmi, cek ulang sebelum beli'))
  );
}

module.exports = {
  deal: dealCmd,
  game: gameCmd,
  resep: resepCmd,
  recipe: resepCmd,
  manga: (ctx) => mangaCmd(ctx, false),
  manhwa: (ctx) => mangaCmd(ctx, true),
  comic: (ctx) => mangaCmd(ctx, false),
  sauce: sauceCmd,
  spec: specCmd,
  gsm: specCmd,
  // internals untuk test
  _box: box,
  _foot: foot,
  _errBox: errBox,
};