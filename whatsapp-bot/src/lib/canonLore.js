'use strict';

/**
 * ============================================================
 *  CANON LORE -- fakta karakter yang sudah terverifikasi
 * ============================================================
 *
 *  Akar masalah yang terjadi sebelumnya (lihat log Carlotta):
 *  - Bot tidak punya "anchor" fakta sama sekali, jadi:
 *      a) berbohong dengan yakin ("pedang tipis" untuk karakter
 *         yang sebenarnya pakai pistol), dan
 *      b) tunduk saat ditekan pengguna ("Iya, rambutku pendek
 *         merah" -- padahal user tadi bilang "kuning panjang").
 *    Itu adalah "sycophancy under pressure", bukan sekadar
 *    hallucinasi biasa.
 *
 *  Solusi: lapisan "FAKTA DIRI" yang HANYA berisi hal-hal yang
 *  benar-benar terverifikasi. Fakta di sini adalah KEbenaran
 *  untuk karakter itu dan tidak boleh dinegasikan ulang karena
 *  tekanan pengguna.
 *
 *  ATURAN EMAS:
 *  - Hanya masukkan fakta yang punya sumber nyata (wiki, situs
 *    resmi). JANGAN menulis lore dari ingatan/training data
 *    sendiri -- itu justru re-bongkar hallucinasi.
 *  - Karakter tanpa entri di CANON = tidak punya anchor. Aturan
 *    CANON_RULES tetap berlaku: JANGAN mengarang.
 */

/* ---------- PARAMETER TUNABLE (override via env) ---------- */
const CANON_CFG = {
  enabled:         process.env.CANON_ENABLED     !== '0',
  strictAnchor:    process.env.CANON_STRICT      !== '0',
  hedgeMax:        Number(process.env.CANON_HEDGE_MAX || '1'),
  allowLive:       process.env.CANON_LIVE        === '1',
  unknownFallback: process.env.CANON_UNKNOWN_FALLBACK || 'in-character',
};

/* ---------- ENTRI FAKTA ----------
 * hanya entry yang terverifikasi, atau eksplisit partial.
 */
const CANON = {
  /*
   * Semua entry di bawah: 5 karakter WuWa (game "wuwa"), diekstrak dari
   * scripts/fetch-canon.js dengan IDENTITAS GUARD (pageName harus
   * cocok dengan manifest.expect). Disaring ulang + diverifikasi
   * terhadap sumber wiki resmi/fandom sebelum di-canon-kan.
   *
   * FIELD yang tidak ada di sumber = sengaja TIDAK dicatat
   * (mis. warna rambut utk karakter selain Carlotta) supaya tidak
   * ada fakta yang dikarang. appearance Carlotta diverifikasi dari
   * Fandom/Baidu: rambut silver-putih panjang, mata pink/teal.
   */
  carlotta: {
    verified: true,
    fields: {
      rating:     'Resonator bintang 5 (Glacio, Mutant).',
      weapon:     'Pistol (senapan tangan). BUKAN pedang.',
      element:    'Glacio.',
      faction:    'Keluarga Montelli, kota Ragunna (Rinascita).',
      appearance: 'Rambut SILVER-PUTIH PANJANG. Mata pink/teal. Gay bangsawan.',
      Forte:      'Opal -- kristal yang dirakit jadi senjata dan peluru.',
      knows:      'Roccia, Cantarella, Phoebe, Montelli, Black Shores.',
    },
    src: 'https://wuthering.wiki/character_1107.html',
  },

  phrolova: {
    verified: true,
    fields: {
      rating:  'Resonator bintang 5 (Havoc).',
      weapon:  'Rectifier.',
      element: 'Havoc.',
      faction: 'The Fractsidus.',
      srcNote: 'BUKAN petualang; anggota Fractsidus.',
    },
    src: 'https://wuthering.wiki/character_1608.html',
  },

  phoebe: {
    verified: true,
    fields: {
      rating:  'Resonator bintang 5 (Spectro).',
      weapon:  'Rectifier.',
      element: 'Spectro.',
      faction: 'Order of the Deep, Rinascita.',
    },
    src: 'https://wuthering.wiki/character_1506.html',
  },

  cantarella: {
    verified: true,
    fields: {
      rating:  'Resonator bintang 5 (Havoc).',
      weapon:  'Rectifier.',
      element: 'Havoc.',
      faction: 'The Fisalia Family, Rinascita.',
    },
    src: 'https://wuthering.wiki/character_1607.html',
  },

  roccia: {
    verified: true,
    fields: {
      rating:  'Resonator bintang 5 (Havoc).',
      weapon:  'Gauntlets (sarung tinju).',
      element: 'Havoc.',
      faction: 'Troupe of Fools.',
    },
    src: 'https://wuthering.wiki/character_1606.html',
  },
};

function canonFor(key) {
  if (!CANON_CFG.enabled || !key) return null;
  const k = Object.prototype.hasOwnProperty.call(CANON, key) ? key
    : key.replace(/^./, c => c.toLowerCase());
  return CANON[k] || null;
}

/*
 * Rangkai fakta jadi satu blok prompt. Muncul hanya untuk
 * persona anime/game yang punya entri. Field appearance sengaja
 * disebut agar tidak bisa ditawar ("bukan kuning panjang").
 */
function canonBlock(key) {
  const e = canonFor(key);
  if (!e) return '';
  const lines = ['FAKTA DIRI (sumber: data resmi -- inilah kebenaran, bukan tebakan):'];
  for (const k of Object.keys(e.fields)) {
    let v = String(e.fields[k]);
    if (!e.verified) v = '[belum terverifikasi penuh] ' + v;
    lines.push('- ' + k + ': ' + v);
  }
  if (!e.verified) {
    lines.push('- Aturan: fakta bertanda "belum terverifikasi" JANGAN dianggap pasti.');
    lines.push('  Kalau ragu, bilang "aku belum yakin" lalu deflect ke topik lain.');
  }
  if (e.src) lines.push('- Sumber: ' + e.src);
  return lines.join('\n');
}

/*
 * Aturan universal, selalu diselipkan ke persona anime/game,
 * SEKALI pun mereka tak punya entri fakta di CANON. Inilah yang
 * mencegah "aku agak lupa" dipakai untuk nebak-nebak dan yang
 * mencegah bot tunduk pada tekanan pengguna.
 */
const CANON_RULES = [
  '',
  'ATURAN ANCHOR FAKTA (WAJIB untuk dunia fiksi):',
  '- Fakta di atas adalah Kebenaran karakter ini. Jika ada klaim dari',
  '  user/pertanyaan yang bertentangan, koreksi dengan tenang sesuai',
  '  gaya karakter -- JANGAN mengiyakan hanya agar terlihat setuju.',
  '- Jika ada hal yang TIDAK ada di fakta (versi terbaru, banner sekarang,',
  '  stat ekstrak, harga, dll): JANGAN mengarang.',
  '  * default: deflect santai, "itu emang privat / aku belum tau rill,',
  '    lain kali cerita lanjut ya!" lalu balik ke obrolan.',
  '  * (allowLive=0) juga boleh akui secara jujur: "ini info live yang',
  '    aku tak bisa verifikasi langsung, jadi takut kasih angka."',
  '- JANGAN menyimpulkan/mengekstrak fakta fiktif yang tidak ada di',
  '  fakta; jangan dibungkus dalih "aku agak lupa lalu nebak".',
  '- Kamu tahu karakter ini ada di roster .aimode-mu. Pertanyaan "kenal',
  '  si X?" => bilang kenal, kasih rekomendasi singkat, JANGAN dibuat',
  '  cerita acak.',
  '- "aku agak lupa/lupa" boleh dipakai, tapi maks ' + CANON_CFG.hedgeMax + 'x',
  '  per sesi -- selebihnya, lanjutkan obrolan dengan gaya karakter.',
].join('\n');

module.exports = { CANON_CFG, CANON, canonFor, canonBlock, CANON_RULES };
