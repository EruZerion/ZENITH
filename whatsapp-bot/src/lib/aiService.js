'use strict';

/**
 * ============================================================
 *  AI SERVICE — multi-provider dengan fallback berantai
 * ============================================================
 *
 *  Urutan percobaan:
 *    1. NVIDIA NIM  (nemotron-3-super-120b)  -> NIM_API_KEY
 *    2. Groq        (llama-3.3-70b)          -> GROQ_API_KEY
 *    3. Gemini      (gemini-2.0-flash)       -> GEMINI_API_KEY
 *
 *  Semua pakai native fetch lewat `requestJson` (lihat src/lib/api.js).
 *  Tidak ada axios, tidak ada openai SDK.
 *
 *  Keamanan & privasi:
 *  - Tidak ada provider yang aktif kalau semua API key kosong; command
 *    akan menjawab pesan jelas, bukan diam.
 *  - API key tidak pernah dicetak ke log.
 *  - `systemPrompt` dan `userPrompt` dibatasi panjangnya supaya tidak
 *    mengirim data berlebihan ke server pihak ketiga.
 */

const { requestJson } = require('./api');

/* OpenRouter - provider utama (pengganti NVIDIA NIM yang balas 403).
 * Endpoint-nya OpenAI-compatible, jadi bentuk request sama dengan Groq. */
const OR_URL = 'https://openrouter.ai/api/v1/chat/completions';
const OR_MODEL = process.env.OPENROUTER_MODEL || 'apodex/apodex-1.1-mini:free';
const OR_KEY = process.env.OPENROUTER_API_KEY || '';
/* Header opsional yang disarankan OpenRouter untuk routing/identifikasi. */
const OR_HEADERS = {
  'HTTP-Referer': process.env.OPENROUTER_REFERER || 'https://github.com/sir-nalole/gmarokez',
  'X-Title': 'GMAROKEZ Bot',
};

const NIM_URL = 'https://integrate.api.nvidia.com/v1/chat/completions';
const NIM_MODEL = process.env.NIM_MODEL || 'nvidia/nemotron-3-super-120b-a12b';
const NIM_KEY = process.env.NIM_API_KEY || '';

const GROQ_URL = 'https://api.groq.com/openai/v1/chat/completions';
const GROQ_MODEL = process.env.GROQ_MODEL || 'openai/gpt-oss-120b';
/* GPT-OSS adalah reasoning model: tanpa effort rendah, max_tokens
 * habis buat berpikir dan `content` keluar null. */
const GROQ_REASONING = process.env.GROQ_REASONING_EFFORT || 'low';
const GROQ_KEY = process.env.GROQ_API_KEY || '';

/* Gemini — Google AI Studio.
 *
 * CATATAN PENTING (hasil uji nyata, bukan asumsi):
 * - Endpoint yang benar adalah `generativelanguage.googleapis.com`.
 *   Domain `generativemodel.googleapis.com` membalas 404 HTML dan TIDAK
 *   pernah dipakai sebagai endpoint API.
 * - Key dikirim lewat header `x-goog-api-key`, bukan `?key=` di query string,
 *   supaya tidak ikut tercatat di access log server.
 * - Model default bukan 1.5 / 2.0 karena semuanya sudah di-retire.
 */
const GEMINI_BASE = 'https://generativelanguage.googleapis.com/v1beta';
const GEMINI_MODEL = process.env.GEMINI_MODEL || 'gemini-3.8-flash';

/** Model cadangan, dari paling mirip -> paling ringan.
 *  Semua sudah diuji hidup; `gemini-1.5-*` & `gemini-2.0-*` tidak boleh dipakai. */
const GEMINI_FALLBACKS = ['gemini-3.5-flash', 'gemini-3.1-flash-lite'];

/** Minimum maxOutputTokens. Model 3.x reasoning-first: budget kecil
 *  membuat seluruh token habis untuk berpikir dan balasan kosong. */
const GEMINI_MIN_TOKENS = 200;

const GEMINI_KEY = process.env.GEMINI_API_KEY || '';

/* Batas waktu & panjang. NIM 120B butuh waktu lebih lama dari flash. */
const TIMEOUT = {
  openrouter: 45000,
  nim: 45000,
  groq: 45000,
  gemini: 25000,
};

const MAX_SYSTEM = 10000;
const MAX_USER = 12000;
const MAX_TOKENS_DEFAULT = 600;

/** Reasoning model butuh ruang berpikir; di bawah ini `content` null. */
const GROQ_MIN_TOKENS = 1400;

const clean = (s, max) => String(s || '').slice(0, max);

/* ---------- Persona ----------
 *
 * Data karakter + logika prompt sudah dipindah ke modul terpisah:
 *   - src/lib/personas.js      -> roster, kategori, gender, alias
 *   - src/lib/personaPrompt.js -> buildSystemPrompt + CHAT_STYLE
 *
 * Semua diekspor ulang di bawah supaya pemanggil lama
 * (src/commands/ai.js, gmarokez.js, scripts/test-ai.js) tidak perlu
 * diubah.
 */
const {
  PERSONAS,
  PERSONA_CATS,
  PERSONA_GENDERS,
  PERSONA_ALIASES,
  DEFAULT_PERSONA,
  LORE_BRIDGE,
} = require('./personas');

const {
  buildSystemPrompt,
  resolvePersona,
  normalizePersonaKey,
  CHAT_STYLE,
} = require('./personaPrompt');

const { applyTyping, typingStyle, timeContext, typingDelay } = require('./chatVibe');
const moodState = require('./mood');
const { SUKI_PACKS } = require('./sukiLore');
const { MEME_PACKS } = require('./memeLore');
const { REL_PACKS } = require('./relationshipLore');

/* ---------- API persona (lihat personas.js) ---------- */

const isValidPersona = (name) => resolvePersona(name) !== null;

/**
 * Semua persona, opsional filter kategori / gender / judul.
 * @param {string|object} [filter] 'anime' | {cat, gender, title, q}
 */
function listPersonas(filter) {
  let f = filter;
  if (typeof f === 'string') f = { cat: f };
  f = f || {};

  let items = Object.entries(PERSONAS).map(([key, p]) => ({ key, ...p }));
  if (f.cat) items = items.filter((p) => p.cat === String(f.cat).toLowerCase());
  if (f.gender) items = items.filter((p) => p.gender === String(f.gender).toLowerCase());
  if (f.title) items = items.filter((p) => p.title === f.title);
  if (f.q) {
    const q = String(f.q).toLowerCase();
    items = items.filter((p) =>
      p.key.includes(q) || p.label.toLowerCase().includes(q) ||
      p.title.toLowerCase().includes(q) || p.desc.toLowerCase().includes(q)
    );
  }
  return items;
}

/**
 * Daftar persona dikelompokkan per kategori (urutan PERSONA_CATS).
 */
function personasByCat() {
  return Object.keys(PERSONA_CATS).map((cat) => ({
    cat,
    ...PERSONA_CATS[cat],
    items: listPersonas({ cat }),
  }));
}

/**
 * Kelompokkan persona berdasarkan judul asal.
 *
 * INI yang bikin `.aimode anime` rapi: karakter dari judul yang sama
 * dijajarkan dalam satu blok ("Naruto: Naruto, Sasuke") alih-alih
 * bertebaran acak. Judul dengan cuma satu karakter tetap ditampilkan,
 * jadi tidak ada karakter yang hilang.
 *
 * @param {object} [filter] sama seperti listPersonas
 * @returns {Array<{title:string, items:Array}>}
 */
function personasByTitle(filter) {
  const items = listPersonas(filter);
  const groups = new Map();
  for (const p of items) {
    const t = p.title || 'Lainnya';
    if (!groups.has(t)) groups.set(t, []);
    groups.get(t).push(p);
  }
  // Judul dengan >1 karakter didahulukan (paling informatif),
  // lalu judul tunggal berdasarkan abjad.
  return [...groups.entries()]
    .sort((a, b) => (b[1].length - a[1].length) || a[0].localeCompare(b[0]))
    .map(([title, list]) => ({
      title,
      items: list,
      count: list.length,
      cowo: list.filter((p) => p.gender === 'cowo').length,
      cewe: list.filter((p) => p.gender === 'cewe').length,
    }));
}

/**
 * Cari persona dari teks bebas: nama, alias, atau judul.
 * dipakai `.aimode cari genshin`.
 */
function searchPersonas(query) {
  return listPersonas({ q: query });
}

function availableProviders() {
  const out = [];
  if (GROQ_KEY) out.push('Groq');
  if (GEMINI_KEY) out.push('Gemini');
  if (OR_KEY) out.push('OpenRouter');
  if (NIM_KEY) out.push('NVIDIA NIM');
  return out;
}

const isConfigured = () => availableProviders().length > 0;

/**
 * Samarkan API key di pesan error sebelum masuk log / pesan user.
 *
 * Gemini key (AW...) sering ikut ter-<em>bed</em> di URL kalau ada error,
 * jadi harus dibersihkan sebelum dicetak.
 */
function redact(text) {
  return String(text || '')
    .replace(/nvapi-[A-Za-z0-9_-]+/g, '***')
    .replace(/sk-or-v1-[A-Za-z0-9]+/g, '***')
    .replace(/gsk_[A-Za-z0-9]+/g, '***')
    .replace(/AQ\.[A-Za-z0-9_-]{10,}/g, '***')   // Google AI Studio key
    .replace(/AIza[A-Za-z0-9_-]{20,}/g, '***');
}

/* ---------- Panggil tiap provider ---------- */

/**
 * Bersihkan "Thinking Process" dari balasan model reasoning.
 *
 * Model reasoning-first kadang menaruh seluruh_LOCAN of thought di `content`.
 * Untuk user WhatsApp itu sulit dibaca dan boring. Kita potong bagian awal
 * dan ambil blok jawaban terakhir (yang biasanya ditandai Draft / Final /
 * kesimpulan).
 */
function stripReasoning(raw) {
  if (typeof raw !== 'string') return '';
  const text = raw.trim();
  if (!text) return '';
  // Deteksi balasan yang tercemar proses berpikir.
  const looksDirty = /thinking process|analyze the request|define persona|final review|sentence count|draft the content|analyze the arguments/i.test(text);
  if (!looksDirty) return text;

  // Penanda jawaban final, dari yang paling kuat.
  const MARKERS = [
    /\n\s*(?:\*\*)?draft(?:\s*\d+)?[\s:*-]*/i,
    /\n\s*(?:\*\*)?(?:jawaban akhir|final answer)[\s:*-]*/i,
    /\n\s*(?:\*\*)?(?:vonis|putusan)[\s:*-]*/i,
    /\n\s*(?:\*\*)?(?:ringkasan|kesimpulan)[\s:*-]*/i,
    /\n\s*(?:\*\*)?hasil[\s:*-]*/i,
    /\n\s*(?:\*\*)?(?:lebih|menang)[\s:*-]*/i,
    /\n\s*(?:\*\*)?final selection[\s:*-]*/i,
  ];

  let best = '';
  for (const re of MARKERS) {
    const rx = new RegExp(re.source, 'gi');
    let m;
    while ((m = rx.exec(text)) !== null) {
      const tail = text.slice(m.index + m[0].length).trim();
      if (tail.length > best.length) best = tail;
    }
  }

  // Tanpa penanda: ambil 2 paragraf terakhir.
  if (!best) {
    const paras = text.split(/\n\s*\n/).filter((x) => x.trim());
    best = paras.slice(-2).join('\n\n');
  }

  // Potong blok self-review di ekor (Final Review, Sentence count, dll).
  const TAIL_JUNK = [
    /\n\s*(?:\*\*)?(?:revised draft|final draft|draft v?\d|version \d)/i,
    /\n\s*\*+\s*check constraints/i,
    /\n\s*(?:\*\*)?(?:one small tweak|small tweak|i'll keep|input uses|to match)/i,
    /\n\s*(?:\*\*)?language vibe/i,
    /\n\s*(?:\*\*)?\d+\.?\s*(?:\*\*)?final review/i,
    /\n\s*(?:\*\*)?sentence count/i,
    /\n\s*(?:\*\*)?check(?:\s+the)?\s+(?:format|constraint|length)/i,
  ];
  for (const re of TAIL_JUNK) {
    const cut = best.search(re);
    if (cut > 0) best = best.slice(0, cut);
  }

  // Buang 1-2 baris pembuka meta yang bukan isi jawaban.
  best = best
    .split('\n')
    .filter((line, i) => {
      if (i > 1) return true;
      const s = line.trim();
      if (!s || s.length > 60) return true;
      return !/^(let'?s|ok(ay)?|okay|well|so|now|hmm|alright|here'?s|one small|combine\.|note\:|wait,)/i.test(s);
    })
    .join('\n')
    .trim();

  return best
    .replace(/^\*+\s*|\s*\*+$/g, '')
    .replace(/^[-*\d.)\s]+/, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}


/**
 * Panggil OpenRouter dengan retry khusus rate limit (HTTP 429).
 *
 * Model free tier OpenRouter (_:free) punya kuota sangat kecil (sering
 * 20 request/menit per IP). Tanpa retry, satu burst command di grup akan
 * langsung gagal semua. Kita tunggu dengan exponential backoff.
 *
 * Retry HANYA untuk 429 (dan network error). 401/403 tidak di-retry
 * karena itu masalah key, bukan sementara.
 */
async function callOpenrouterWithRetry(system, user, opts = {}, attempt = 0) {
  const maxAttempts = opts.maxRetries ?? 2;
  if (attempt >= maxAttempts) {
    return callOpenrouter(system, user, opts);
  }

  const res = await callOpenrouter(system, user, opts);
  if (res !== null) return res;

  // callOpenrouter sudah menandai error lewat opts; kalau tidak throw,
  // kita asumsikan rate limit dan coba lagi.
  const waitMs = Math.min(8000, 1500 * Math.pow(2, attempt));
  console.warn(
    `[ai] openrouter kosong (kemungkinan 429), retry ${attempt + 1}/` +
    `${maxAttempts} dalam ${waitMs}ms`
  );
  await new Promise((r) => setTimeout(r, waitMs));
  return callOpenrouterWithRetry(system, user, opts, attempt + 1);
}

async function callOpenrouter(system, user, opts = {}) {
  // PENTING: model apodex adalah reasoning-first. Ia menghabiskan banyak token
  // untuk "Thinking Process" sebelum menjawab. Kalau max_tokens kecil,
  // `content` jadi null (finish_reason = "length") padahal request-nya 200.
  // Solusi: max_tokens dilebihkan + reasoning effort dikecilkan.
  const effort = process.env.OPENROUTER_REASONING || 'none';
  const maxTokens = (opts.maxTokens || MAX_TOKENS_DEFAULT) + 1000;

  const body = {
    model: OR_MODEL,
    temperature: opts.temperature ?? 0.9,
    max_tokens: maxTokens,
    messages: [
      { role: 'system', content: system },
      { role: 'user', content: user },
    ],
  };

  // `reasoning` hanya didukung sebagian model; kirim hanya bila disetel.
  if (effort && effort !== 'none') {
    body.reasoning = { effort };
  }

  const data = await requestJson(OR_URL, {
    method: 'POST',
    headers: { Authorization: `Bearer ${OR_KEY}`, ...OR_HEADERS },
    timeout: opts.timeout || TIMEOUT.openrouter,
    retries: 0,
    body,
  });

  const msg = data?.choices?.[0]?.message;
  const text = stripReasoning(msg?.content) ||
    stripReasoning(msg?.reasoning) ||
    (typeof msg?.content === 'string' ? msg.content.trim() : '');
  if (text) return text;
  // finish_reason "length" = token habis, bukan key salah.
  const reason = data?.choices?.[0]?.finish_reason;
  if (reason === 'length') {
    throw new Error('token habis saat berpikir; turunkan OPENROUTER_REASONING=none');
  }
  return null;
}

async function callNim(system, user, opts = {}) {
  const data = await requestJson(NIM_URL, {
    method: 'POST',
    headers: { Authorization: `Bearer ${NIM_KEY}` },
    timeout: opts.timeout || TIMEOUT.nim,
    retries: 0,
    body: {
      model: NIM_MODEL,
      temperature: opts.temperature ?? 0.9,
      max_tokens: opts.maxTokens || MAX_TOKENS_DEFAULT,
      top_p: 0.95,
      messages: [
        { role: 'system', content: system },
        { role: 'user', content: user },
      ],
    },
  });
  const text = data?.choices?.[0]?.message?.content;
  return typeof text === 'string' ? text.trim() : null;
}

async function callGroq(system, user, opts = {}) {
  const body = {
    model: GROQ_MODEL,
    temperature: opts.temperature ?? 0.9,
    top_p: opts.topP ?? 0.95,
    // GPT-OSS spends tokens on reasoning first; give it headroom so
    // `content` is not null (finish_reason = length).
    max_tokens: Math.max(opts.maxTokens || MAX_TOKENS_DEFAULT, GROQ_MIN_TOKENS),
    messages: [
      { role: 'system', content: system },
      { role: 'user', content: user },
    ],
  };
  // Only gpt-oss understands this; other Groq models reject the field.
  if (/gpt-oss/i.test(GROQ_MODEL) && GROQ_REASONING !== 'off') {
    body.reasoning_effort = GROQ_REASONING;
  }

  const data = await requestJson(GROQ_URL, {
    method: 'POST',
    headers: { Authorization: `Bearer ${GROQ_KEY}` },
    timeout: opts.timeout || TIMEOUT.groq,
    retries: 0,
    body,
  });

  const msg = data?.choices?.[0]?.message;
  const text = stripReasoning(msg?.content)
    || (typeof msg?.reasoning === 'string' ? stripReasoning(msg.reasoning) : '')
    || (typeof msg?.content === 'string' ? msg.content.trim() : '');
  if (text) return text;
  if (data?.choices?.[0]?.finish_reason === 'length') {
    throw new Error('token habis saat berpikir; naikkan maxTokens atau turunkan reasoning');
  }
  return null;
}

/**
 * Panggil Gemini (Google AI Studio).
 *
 * Semua di bawah ini berdasarkan hasil UJI NYATA dengan key ini:
 *
 * 1) ENDPOINT. Yang benar `generativelanguage.googleapis.com`.
 *    Domain `generativemodel.googleapis.com` membalas 404 HTML dan tidak
 *    pernah dipakai sebagai endpoint API. Key dikirim lewat header
 *    `x-goog-api-key` (bukan query string) supaya tidak bocor ke access log.
 *
 * 2) MODEL. `gemini-1.5-flash`, `gemini-1.5-pro`, dan `gemini-2.0-flash`
 *    sudah DI-RETIRE (Google balas "no longer available"). Yang hidup:
 *      gemini-3.8-flash        ~1.2s  (utama, paling lengkap)
 *      gemini-3.5-flash        ~1.5s  (cadangan)
 *      gemini-3.1-flash-lite   ~1.0s  (cadangan terakhir)
 *    Tier Pro TIDAK bisa dipakai di free tier (403 quota exceeded).
 *
 * 3) maxOutputTokens. Model 3.x reasoning-first: kalau budget kecil
 *    (~40 token), semua token habis untuk berpikir dan `content.parts`
 *    tidak pernah dikirim -> balasan kosong padahal HTTP 200.
 *    Karena itu ada minimum.
 *
 * 4) 503 UNAVAILABLE = "high demand" yang sering terjadi di free tier.
 *    Karena itu ada rantai model cadangan (GEMINI_FALLBACKS) + retry
 *    per model. Satu model saja akan sering gagal_statement kosong.
 */
async function callGemini(system, user, opts = {}) {
  // Rantai model: utama -> cadangan. Semua sudah diuji hidup.
  const models = opts.model ? [opts.model] : [GEMINI_MODEL, ...GEMINI_FALLBACKS];

  // Reasoning-first: sisakan ruang untuk berpikir.
  const maxTokens = Math.max(
    opts.maxTokens || MAX_TOKENS_DEFAULT,
    GEMINI_MIN_TOKENS
  );

  const body = {
    systemInstruction: { parts: [{ text: system }] },
    contents: [{ role: 'user', parts: [{ text: user }] }],
    generationConfig: {
      temperature: opts.temperature ?? 0.9,
      maxOutputTokens: maxTokens,
    },
  };

  const timeout = opts.timeout || TIMEOUT.gemini;
  const errors = [];

  for (const model of models) {
    const url = `${GEMINI_BASE}/models/${model}:generateContent`;
    // 503 high-demand -&gt; 2 percobaan per model dengan jeda memendek.
    for (let attempt = 0; attempt < 2; attempt++) {
      let data = null;
      let failed = null;

      try {
        data = await requestJson(url, {
          method: 'POST',
          headers: { 'x-goog-api-key': GEMINI_KEY },
          timeout,
          retries: 0,
          body,
        });
      } catch (err) {
        failed = String(err.message || err);
      }

      // --- Ambil teks kalau ada ---
      if (data) {
        const parts = data.candidates && data.candidates[0]
          && data.candidates[0].content && data.candidates[0].content.parts;
        if (Array.isArray(parts)) {
          const text = parts
            .filter((p) => p && !p.thought && typeof p.text === 'string')
            .map((p) => p.text)
            .join('')
            .trim();
          if (text) return text;
        }

        // Budget habis saat berpikir -&gt; coba lagi dengan lebih banyak token.
        const cand = data.candidates && data.candidates[0];
        if (cand && cand.finishReason === 'MAX_TOKENS') {
          errors.push(model + ': token habis saat berpikir');
          break; // pindah model, token model ini memang tidak cukup
        }

        if (data.error) {
          failed = data.error.message || 'gemini error';
        }
      }

      const transient = !data || /\b503\b|UNAVAILABLE|high demand|\b429\b|rate/i
        .test(String(failed || ''));

      if (transient && attempt === 0) {
        await new Promise((r) => setTimeout(r, 800 + attempt * 700));
        continue;
      }

      errors.push(model + ': ' + redact(String(failed || 'balasan kosong')).slice(0, 60));
      break; // model ini gagal permanen -&gt; coba model berikutnya
    }
  }

  if (errors.length) {
    const err = new Error(errors.join(' | ').slice(0, 200));
    err.geminiErrors = errors;
    throw err;
  }
  return null;
}

/* ---------- API publik ---------- */

/**
 * Panggil AI dengan fallback berantai.
 * @param {string} systemPrompt
 * @param {string} userPrompt
 * @param {object} [opts] { temperature, maxTokens, prefer }
 * @returns {Promise<{ok:boolean, text?:string, engine?:string, errors?:string[]}>}
 */
async function ask(systemPrompt, userPrompt, opts = {}) {
  if (!isConfigured()) {
    return {
      ok: false,
      code: 'no_api_key',
      message:
        '🤖 *Fitur AI belum aktif.*\nOwner belum mengisi API key di `.env`.\n' +
        'Isi salah satu: `GROQ_API_KEY` (utama), `GEMINI_API_KEY`, ' +
        '`OPENROUTER_API_KEY`, atau `NVIDIA_API_KEY`.',
    };
  }

  const system = clean(systemPrompt, MAX_SYSTEM);
  const user = clean(userPrompt, MAX_USER);
  const chain = [];

  // Kalau prefer diisi, pakai provider itu lebih dulu.
  // Tanpa prefer: Groq (GPT-OSS) = provider utama.
  if (opts.prefer === 'gemini') chain.push(callGemini, callGroq, callOpenrouterWithRetry, callNim);
  else if (opts.prefer === 'openrouter') chain.push(callOpenrouterWithRetry, callGroq, callGemini, callNim);
  else if (opts.prefer === 'groq') chain.push(callGroq, callOpenrouterWithRetry, callNim, callGemini);
  else if (opts.prefer === 'nim') chain.push(callNim, callOpenrouterWithRetry, callGroq, callGemini);
  // Default: Groq (GPT-OSS) -> Gemini -> OpenRouter -> NIM.
  else chain.push(callGroq, callGemini, callOpenrouterWithRetry, callNim);

  const errors = [];

  for (const fn of chain) {
    // Skip provider yang tidak punya key.
    if ((fn === callOpenrouter || fn === callOpenrouterWithRetry) && !OR_KEY) continue;
    if (fn === callNim && !NIM_KEY) continue;
    if (fn === callGroq && !GROQ_KEY) continue;
    if (fn === callGemini && !GEMINI_KEY) continue;

    try {
      const text = await fn(system, user, opts);
      if (text && text.trim()) {
        const name =
          (fn === callOpenrouter || fn === callOpenrouterWithRetry)
            ? `OpenRouter/${OR_MODEL}`
          : fn === callNim ? `Nemotron (NVIDIA NIM)`
          : fn === callGroq ? `Groq/${GROQ_MODEL}`
            : `Gemini/${GEMINI_MODEL}`;
        // Sertakan errors supaya caller bisa tahu provider sebelumnya gagal.
        return { ok: true, text: text.trim(), engine: name, errors: errors.slice() };
      }
      errors.push('balasan kosong');
    } catch (err) {
      // Jangan log API key.
      const msg = String(err.message || '')
        .replace(/nvapi-[A-Za-z0-9_-]+/g, '***')
        .replace(/sk-or-v1-[A-Za-z0-9]+/g, '***');
      errors.push(msg.slice(0, 80));
      console.warn('[ai] provider gagal:', msg.slice(0, 80));
    }
  }

  return {
    ok: false,
    code: 'all_failed',
    message:
      '😵 *Semua provider AI gagal.*\n' +
      'Coba lagi nanti. Kalau terus gagal, minta owner cek API key & kuota.',
    errors,
  };
}

/**
 * Buang sisa markdown dari balasan chat.
 *
 * Persona + model reasoning sering membungkus kata dengan **bold** atau
 * *miring*. Di WhatsApp itu tidak ada artinya, cuma bikin chat keliatan
 * kaku seperti nulis dokumen, jadi dibuang sebelum dikirim.
 *
 * Sengaja TIDAK membuang list dan nomor: .sidang serta .rekap memang
 * meminta format bernomor.
 */
function stripMarkdown(text) {
  return String(text || '')
    // blok kode fenced
    .replace(/```[a-zA-Z]*\r?\n?/g, '')
    // **bold** dan __bold__
    .replace(/\*\*([^*\n]+)\*\*/g, '$1')
    .replace(/__([^_\n]+)__/g, '$1')
    // *miring* dan _miring_ (hanya yang sepasang, bukan bullet)
    .replace(/(^|[^*\n])\*([^*\n]{1,80})\*(?![*\n])/g, '$1$2')
    .replace(/(^|[^_\n])_([^_\n]{1,80})_(?![_\n])/g, '$1$2')
    // heading yang nyangkut
    .replace(/^#{1,6}\s*/gm, '')
    // spasi ganda sisa penanda
    .replace(/[ \t]{2,}/g, ' ')
    .trim();
}
/**
 * SYSTEM prompt dari persona, tanpa memori.
 *
 * Alias / prefix yang tidak dikenal diam-diam jatuh ke persona
 * default, jadi request AI tidak pernah gagal gara-gara typo.
 *
 * Pakai `buildSystemPrompt` supaya persona bisa personal (nama user,
 * fakta, obrolan sebelumnya) bisa disuntikkan; kalau tidak ada
 * konteks, hasilnya sama seperti versi lama.
 */
function systemFor(personaKey, ctx = {}) {
  return buildSystemPrompt({ personaKey, ...ctx });
}

/** System prompt minimal (persona + lore + gaya chat), tanpa memori. */
function systemForStrict(personaKey) {
  return PERSONAS[resolvePersona(personaKey) || DEFAULT_PERSONA].system;
}

/**
 * Jawab satu pesan dengan persona aktif + memori user.
 *
 * Ini jalur utama `.ai`/`.ask`. Urutannya penting:
 *   1. Baca konteks user (nama, fakta, obrolan terakhir).
 *   2. Rakit system prompt dinamis (personaPrompt.buildSystemPrompt).
 *   3. Panggil provider berantai.
 *   4. Bersihkan markdown, lalu simpan balasan + fakta baru.
 *
 * @param {object} ctxObj
 * @param {string} ctxObj.jid        identitas chat/user
 * @param {string} ctxObj.userName   nama tampilan
 * @param {string} ctxObj.message    pesan user
 * @param {string} ctxObj.personaKey persona aktif
 * @param {boolean} [ctxObj.isGroup]
 * @param {object} [opts] forwarded ke ask()
 */
async function generatePersonaResponse(ctxObj = {}, opts = {}) {
  const state = require('./state');
  const memory = require('./aiMemory');

  const jid = String(ctxObj.jid || '');
  const message = String(ctxObj.message || '').trim();
  const resolved = resolvePersona(ctxObj.personaKey) || DEFAULT_PERSONA;
  const persona = PERSONAS[resolved] || PERSONAS[DEFAULT_PERSONA];

  // 1. Konteks user.
  const ctx = memory.read(state, jid);
  const userName = ctxObj.userName || ctx.name;
  if (ctxObj.userName) memory.setName(state, jid, ctxObj.userName);
  memory.setPersona(state, jid, resolved);

  // 2. Reaksi mood ke pesan ini. Mood ikut meredup kalau lama
  //    tidak ngobrol, jadi karakter tidak terbawa kesal-keesokan
  //    paginya.
  const mood = moodState.react(state, jid, message, persona.cat);

  // 2b. Rotasi lore (khusus persona komunitas).
  //
  // Tanpa ini, model akan memakai satu istilah yang sama (mis.
  // "oli samping") di setiap balasan karena itu yang paling gampang
  // keluar. memory.nextLore() mengembalikan elemen yang BERBEDA
  // dari balasan sebelumnya, jadi tiap giliran dapat lore baru.
  // Persona relasi butuh dua hal tambahan: rotasi "perhatian" dan
  // bindungan yang diisi user sendiri (lihat .panggil / .ingat).
  const rel = persona.relPack ? REL_PACKS[persona.relPack] : null;
  const bond = rel ? memory.readBond(state, jid, resolved) : {};

  const pack = persona.memePack ? SUKI_PACKS[persona.memePack] : null;
  const comedy = persona.comedyPack ? MEME_PACKS[persona.comedyPack] : null;
  const active = pack || comedy || rel;
  const lore = active && active.rotation
    ? memory.nextLore(state, jid, active.rotation)
    : '';

  // 3. System prompt dinamis.
  const system = buildSystemPrompt({
    personaKey: resolved,
    userName,
    userFacts: ctx.facts,
    /* Riwayat DIBATAS per persona (lihat recentTurns). Tanpa
     * filter ini, gaya persona komunitas bocor ke persona anime:
     * Emilia sempat ikut bilang "rek", "koboi fesnuk", "King Amba"
     * karena riwayat Kang Goreng masih nempel di prompt-nya. */
    recentTurns: memory.recentTurns(state, jid, 4, resolved),
    isGroup: Boolean(ctxObj.isGroup),
    mood,
    lore,
    bond: { ...bond, nama: userName },
  });

  // 4. Panggil provider.
  const res = await ask(system, message, {
    maxTokens: opts.maxTokens || 700,
    temperature: opts.temperature ?? 1,
    prefer: opts.prefer,
  });

  if (!res.ok) return res;

  // 5. Bersihkan + pecah jadi bubble.
  const text = stripMarkdown(res.text);
  const style = typingStyle({ key: resolved, gender: persona.gender, cat: persona.cat });
  const typed = applyTyping(text, style, opts.seed);

  /* `resolved` ikut disimpan supaya riwayat tiap persona tidak saling
   * bercampur saat user ganti-ganti mode. */
  memory.pushTurn(state, jid, message, typed.text, resolved);
  memory.addFacts(state, jid, memory.extractFacts(message));

  // Field time dipakai command kalau mau menampilkan jam di footer.
  return {
    ...res,
    text: typed.text,
    bubbles: typed.bubbles,
    delays: typed.bubbles.map((b, i) => typingDelay(b, i)),
    persona: resolved,
    mood: mood.mood,
    moodLabel: mood.label,
    lore,
    time: timeContext(),
  };
}

module.exports = {
  ask,
  systemFor,
  systemForStrict,
  buildSystemPrompt,
  generatePersonaResponse,
  CHAT_STYLE,
  LORE_BRIDGE,
  stripMarkdown,
  isValidPersona,
  resolvePersona,
  normalizePersonaKey,
  listPersonas,
  personasByCat,
  personasByTitle,
  searchPersonas,
  isConfigured,
  availableProviders,
  PERSONAS,
  PERSONA_CATS,
  PERSONA_GENDERS,
  PERSONA_ALIASES,
  DEFAULT_PERSONA,
  NIM_MODEL,
  GROQ_MODEL,
  OR_MODEL,
  GEMINI_MODEL,
  GEMINI_FALLBACKS,
  GEMINI_MIN_TOKENS,
  GROQ_MIN_TOKENS,
  GROQ_REASONING,
  GROQ_URL,
  GEMINI_BASE_URL: GEMINI_BASE,
  redact,
  OPENROUTER_URL: OR_URL,
};
