'use strict';

/**
 * ============================================================
 *  BRIDGE DIAGNOSIS  —  bedakan penyebab kegagalan dengan jujur
 * ============================================================
 *
 *  SEBELUMNYA: semua status >= 400 yang bukan 429 dianggap
 *  "Server Discord sedang bermasalah". Padahal:
 *    404 -> tunnel mati          (perbaiki: nyalakan tunnel)
 *    502 -> server mati          (perbaiki: restart GMARBINI)
 *    401 -> token salah          (perbaiki: cek .env)
 *    403 -> perintah ditolak     (bukan error sistem)
 *
 *  Semua jadi jadi "server_error" = user dipaksa menebak.
 *  Modul ini membaca respons mentah dan mengembalikan diagnosis
 *  yang bisa ditindaklanjuti.
 */

/** Petunjuk per status HTTP. */
const HTTP_DIAGNOSIS = {
  400: {
    code: 'bad_request',
    judul: 'Permintaan ditolak',
    isi: 'Server membaca permintaan tapi tidak diizinkan.\n'
      + 'Kemungkinan versi bridge tidak cocok.',
  },
  401: {
    code: 'unauthorized',
    judul: 'Token bridge tidak cocok',
    isi: 'BRIDGE_SECRET_KEY di dua sisi berbeda.\n\n'
      + 'Cek .env GMAROKEZ dan .env GMARBINI,\n'
      + 'pastikan nilainya sama persis.',
  },
  403: {
    code: 'forbidden',
    judul: 'Perintah tidak diizinkan',
    isi: 'Server hidup, tapi perintah ini tidak\n'
      + 'termasuk daftar yang boleh lewat bridge.',
  },
  404: {
    code: 'tunnel_down',
    judul: 'Tunnel mati',
    isi: 'URL di .env menunjuk ke tunnel yang\n'
      + 'sudah tidak ada.\n\n'
      + 'Ini yang paling sering terjadi: tiap restart\n'
      + 'tunnel dapat URL BARU, jadi .env jadi kadaluwarsa.\n\n'
      + 'Fix: nyalakan ulang `python bridge_server.py`,\n'
      + 'lalu pastikan .env GMAROKEZ ikut ter-update.',
  },
  429: {
    code: 'rate_limited',
    judul: 'Terlalu cepat',
    isi: 'Tunggu sebentar sebelum kirim perintah lagi.',
  },
  500: {
    code: 'server_error',
    judul: 'Server Discord bermasalah',
    isi: 'Server hidup tapi error di sisi Discord.\n'
      + 'Cek log GMARBINI untuk detail.',
  },
  502: {
    code: 'gateway_bad',
    judul: 'Server Discord mati',
    isi: 'Tunnel hidup, tapi tidak ada yang menjawab\n'
      + 'di ujung tunnel.\n\n'
      + 'Fix: restart `python bridge_server.py`.',
  },
  503: {
    code: 'unavailable',
    judul: 'Server belum siap',
    isi: 'Lagi start. Tunggu 15 detik lalu coba lagi.',
  },
  504: {
    code: 'gateway_timeout',
    judul: 'Server terlalu lambat',
    isi: 'Timeout. Coba lagi dalam 10 detik.',
  },
};

/**
 * Deteksi penyebab dari respons mentah.
 * @param {object} raw  { status, data, headers }
 * @returns {{code:string, judul:string, isi:string, hint:string}}
 */
function diagnose(raw) {
  const status = raw && raw.status ? raw.status : 0;
  const data = raw && raw.data;

  // 1) Server memang menjawab dengan JSON dan status success/gagal.
  if (data && typeof data === 'object' && data.status !== undefined) {
    const code = data.code || (data.status === 'success' ? 'ok' : 'server_error');
    if (data.status === 'success') {
      return { code: 'ok', judul: 'Berhasil', isi: '', hint: '' };
    }
    // Server hidup dan beri alasan -> sampaikan apa adanya.
    return {
      code,
      judul: 'Server menolak',
      isi: String(data.response || data.message || '(tanpa keterangan)').slice(0, 400),
      hint: 'Server Discord hidup dan menjawab normal.',
    };
  }

  // 2) HTMLInstead JSON = biasanya halaman error tunnel/edge.
  const bodyText = raw && raw.bodyText ? String(raw.bodyText) : '';
  const isHtml = /^\s*<(!doctype|html)/i.test(bodyText);

  if (isHtml) {
    if (/ngrok/i.test(bodyText)) {
      return {
        code: 'tunnel_down',
        judul: 'Tunnel ngrok mati',
        isi: 'Domain ngrok di .env sudah tidak ada\n'
          + 'agent yang terjangkau.',
        hint: 'Fix: pakai Cloudflare Tunnel (URL tetap),\n'
          + 'atau nyalakan ulang tunnel lalu update .env.',
      };
    }
    if (/cloudflare|cloudflared/i.test(bodyText)) {
      return {
        code: 'tunnel_down',
        judul: 'Tunnel Cloudflare mati',
        isi: 'URL trycloudflare.com sudah tidak aktif.',
        hint: 'Fix: nyalakan ulang `python bridge_server.py`.',
      };
    }
    return {
      code: 'html_response',
      judul: 'Balasan bukan JSON',
      isi: 'Server membalas halaman HTML, bukan data.',
      hint: 'Biasanya berarti ada proxy/edge di depan server.',
    };
  }

  // 3) Pakai peta status.
  const d = HTTP_DIAGNOSIS[status];
  if (d) {
    const hint = {
      tunnel_down: 'Fix: nyalakan ulang tunnel + update .env',
      gateway_bad: 'Fix: restart GMARBINI',
      unauthorized: 'Fix: samakan BRIDGE_SECRET_KEY di kedua .env',
      server_error: 'Fix: cek log GMARBINI',
    }[d.code] || '';
    return { code: d.code, judul: d.judul, isi: d.isi, hint };
  }

  return {
    code: 'unknown',
    judul: 'Gagal (HTTP ' + status + ')',
    isi: 'Status tidak dikenal.',
    hint: '',
  };
}

/** Pesan user-facing dari diagnosis. */
function toMessage(dg) {
  const baris = ['\u{1F6AB} *' + dg.judul + '*', ''];
  baris.push(dg.isi);
  if (dg.hint) baris.push('', '\u{1F4A1} *' + dg.hint);
  return baris.join('\n');
}

module.exports = {
  HTTP_DIAGNOSIS,
  diagnose,
  toMessage,
};