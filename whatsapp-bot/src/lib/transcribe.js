'use strict';

/**
 * ============================================================
 *  TRANSKRIPSI VOICE NOTE  —  Gemini multimodal (LOKAL, tanpa Whisper API)
 * ============================================================
 *
 *  SUDAH DIVERIFIKASI: Gemini menerima audio inline dan mengembalikan
 *  transkripsi (uji dengan WAV hasil generator suara -> HTTP 200).
 *  Dipakai `gemini-3.5-flash-lite` karena paling cepat & paling murah
 *  untuk audio pendek (voice note WhatsApp umumnya < 60 detik).
 *
 *  Kenapa Gemini, bukan Whisper API?
 *  - Whisper (OpenAI) butuh API key berbayar.
 *  - Whisper lokal butuh model ~150MB + native deps, tidak muat di
 *    Railway/Discloud free tier.
 *  - Gemini multimodal sudah jadi dependency (aiService), nol tambahan.
 *
 *  Semua audio diproses sebagai Buffer di RAM. TIDAK PERNAH ditulis
 *  ke disk, jadi tidak ada file sementara yang bisa bocor/nyangkut.
 */

const GEM_BASE = 'https://generativelanguage.googleapis.com/v1beta';

/** Model: paling ringan dulu, naik kalau gagal. */
const MODELS = [
  process.env.GEMINI_AUDIO_MODEL || 'gemini-3.5-flash-lite',
  'gemini-3.1-flash-lite',
];

/** Batas ukuran audio voice note. */
const MAX_BYTES = 12 * 1024 * 1024;

/** Durasi voice note WhatsApp maksimum yang wajar (detik). */
const MAX_SECONDS = 15 * 60;

const PROMPT = [
  'Kamu pemilik transkripsi pesan suara WhatsApp.',
  'Tugasmu: tulis PERSIS apa yang diucapkan.',
  'Aturan:',
  '- Balas HANYA teks hasil transkripsi, tanpa penjelasan, tanpa prefiks.',
  '- Jangan menambahkan kata yang tidak terdengar.',
  '- Jika tidak ada suara yang terdengar, balas persis: [tidak ada suara]',
  '- Jika suara tidak jelas, tulis [tidak jelas] di bagian itu.',
  '- Gunakan tanda baca yang wajar dan pisahkan kalimat.',
].join('\n');

/** Tebak MIME dari ekstensi/header. */
function guessMime(buf, hint) {
  const h = hint ? String(hint) : '';
  if (/opus|ogg/i.test(h)) return 'audio/ogg; codecs=opus';
  if (/mpeg|mp3/i.test(h)) return 'audio/mpeg';
  if (/mp4|m4a/i.test(h)) return 'audio/mp4';
  if (/wav/i.test(h)) return 'audio/wav';

  const b = buf || Buffer.alloc(0);
  // OggS = OGG/Opus
  if (b.slice(0, 4).toString() === 'OggS') return 'audio/ogg; codecs=opus';
  // RIFF = WAV
  if (b.slice(0, 4).toString() === 'RIFF') return 'audio/wav';
  // ID3 atau 0xFFFB = MP3
  if (b.slice(0, 3).toString() === 'ID3') return 'audio/mpeg';
  if (b[0] === 0xff && (b[1] & 0xe0) === 0xe0) return 'audio/mpeg';
  // ftyp = MP4/M4A
  if (b.slice(4, 8).toString() === 'ftyp') return 'audio/mp4';

  return 'audio/ogg; codecs=opus';
}

/** Bersihkan transkripsi dari wrapper yang tidak desirable. */
function cleanTranscript(raw) {
  let t = String(raw || '').trim();
  // Buang blok ``` yang kadang muncul.
  t = t.replace(/^```[a-z]*\s*/i, '').replace(/```\s*$/i, '');
  // Buang label prefiks yang sering muncul.
  t = t.replace(/^(transkripsi|hasil|transcription)\s*[:\-]\s*/i, '');
  return t.trim();
}

/**
 * Transkripsikan Buffer audio.
 * @param {Buffer} buffer
 * @param {object} [opts] { mime, key, timeout }
 * @returns {Promise<{ok:true, text:string, model:string}
 *                 |{ok:false, reason:string, detail?:string}>}
 */
async function transcribe(buffer, opts = {}) {
  if (!Buffer.isBuffer(buffer) || !buffer.length) {
    return { ok: false, reason: 'empty' };
  }
  if (buffer.length > MAX_BYTES) {
    return { ok: false, reason: 'toolarge' };
  }

  const key = opts.key || process.env.GEMINI_API_KEY || '';
  if (!key) return { ok: false, reason: 'nokey' };

  const mime = guessMime(buffer, opts.mime);
  const data = buffer.toString('base64');
  const errors = [];

  for (const model of (opts.models || MODELS)) {
    const controller = new AbortController();
    const timeout = opts.timeout || 60000;
    const timer = setTimeout(() => controller.abort(), timeout);

    try {
      const res = await fetch(`${GEM_BASE}/models/${model}:generateContent`, {
        method: 'POST',
        signal: controller.signal,
        headers: {
          'Content-Type': 'application/json',
          'x-goog-api-key': key,
        },
        body: JSON.stringify({
          contents: [{
            role: 'user',
            parts: [
              { inline_data: { mime_type: mime, data } },
              { text: PROMPT },
            ],
          }],
          generationConfig: {
            temperature: 0.2,
            // Reasoning model butuh ruang; minimal 300 seperti pengalaman di aiService.
            maxOutputTokens: Math.max(300, opts.maxTokens || 1200),
          },
        }),
      });

      clearTimeout(timer);

      const json = await res.json();

      if (!res.ok) {
        const msg = (json.error && json.error.message) || ('HTTP ' + res.status);
        errors.push(model + ': ' + String(msg).slice(0, 60));
        // 400 = format audio salah -> tidak akan membaik dengan model lain.
        if (res.status === 400) return { ok: false, reason: 'badaudio', detail: errors.join(' | ') };
        continue;
      }

      const parts = json.candidates && json.candidates[0]
        && json.candidates[0].content && json.candidates[0].content.parts;
      const text = Array.isArray(parts)
        ? parts.filter((p) => p && !p.thought && p.text).map((p) => p.text).join('')
        : '';

      const cleaned = cleanTranscript(text);
      if (cleaned) return { ok: true, text: cleaned, model };
      errors.push(model + ': balasan kosong');
    } catch (err) {
      clearTimeout(timer);
      errors.push(model + ': ' + String(err.message).slice(0, 50));
    }
  }

  return { ok: false, reason: 'allfailed', detail: errors.join(' | ').slice(0, 160) };
}

module.exports = {
  transcribe,
  guessMime,
  cleanTranscript,
  MODELS,
  MAX_BYTES,
  MAX_SECONDS,
};
