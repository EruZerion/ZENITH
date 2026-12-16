const fs = require('fs');
const path = require('path');
const http = require('http');
const https = require('https');
const { requireOwner } = require('../lib/isOwner');

// ======================
// Konfigurasi Environment
// ======================
const HERMES_TEMP_DIR = process.env.HERMES_TEMP_DIR || path.resolve('./temp');
const HERMES_ENDPOINT = process.env.HERMES_ENDPOINT || 'http://127.0.0.1:20128/v1/chat/completions';
const HERMES_API_KEY = process.env.HERMES_API_KEY || '';
const HERMES_MAX_TOKENS = process.env.HERMES_MAX_TOKENS || '4096';
const TIMEOUT_MS = Number(process.env.HERMES_TIMEOUT_MS || 60000);

// Pastikan folder temp ada
if (!fs.existsSync(HERMES_TEMP_DIR)) {
  try {
    fs.mkdirSync(HERMES_TEMP_DIR, { recursive: true });
    console.log(`[hermes] temp dir: ${HERMES_TEMP_DIR}`);
  } catch (e) {
    console.error('[hermes] gagal bikin temp dir:', e.message);
  }
}

// ======================
// HTTP helpers
// ======================
function postJson(urlStr, body, timeoutMs = TIMEOUT_MS, extraHeaders = {}) {
  return new Promise((resolve, reject) => {
    let u;
    try { u = new URL(urlStr); } catch (e) { return reject(e); }
    const data = JSON.stringify(body);
    const opts = {
      hostname: u.hostname,
      port: u.port || (u.protocol === 'https:' ? 443 : 80),
      path: u.pathname + (u.search || ''),
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Content-Length': Buffer.byteLength(data),
        ...extraHeaders,
      },
    };
    const client = u.protocol === 'https:' ? https : http;
    const req = client.request(opts, (res) => {
      let raw = '';
      res.on('data', (c) => { raw += c; });
      res.on('end', () => {
        try { resolve({ status: res.statusCode, data: JSON.parse(raw) }); }
        catch (e) { resolve({ status: res.statusCode, data: null, raw, err: e.message }); }
      });
    });
    req.on('error', reject);
    req.on('timeout', () => { req.destroy(new Error('timeout')); });
    req.setTimeout(timeoutMs);
    req.write(data);
    req.end();
  });
}

async function downloadFile(url, destPath) {
  return new Promise((resolve, reject) => {
    const file = fs.createWriteStream(destPath);
    const req = (url.startsWith('https:') ? https : http).get(url, (res) => {
      if (res.statusCode !== 200) { fs.unlink(destPath, () => {}); return reject(new Error(`HTTP ${res.statusCode}`)); }
      res.pipe(file);
      file.on('finish', () => { file.close(() => resolve(destPath)); });
    });
    req.on('error', (e) => { fs.unlink(destPath, () => {}); reject(e); });
    req.setTimeout(120000, () => { req.destroy(new Error('download timeout')); });
  });
}

// ======================
// DOCX Generator (Node.js murni - tanpa dependensi tambahan)
// ======================
function generateDocx(content) {
  // Create minimal DOCX using built-in Node.js modules
  const { join } = require('path');
  const { writeFileSync, mkdirSync, existsSync } = require('fs');
  
  const tempDir = join(HERMES_TEMP_DIR, `docx_${Date.now()}`);
  if (!existsSync(tempDir)) mkdirSync(tempDir, { recursive: true });
  
  const filePath = join(tempDir, 'document.docx');
  
  // Create a simple DOCX structure that should work in most cases
  const docxContent = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:w14="http://schemas.microsoft.com/office/word/2010/wordml" xmlns:w15="http://schemas.microsoft.com/office/word/2012/wordml" xmlns:w16se="http://schemas.microsoft.com/office/word/2015/wordml/symex" xmlns:wpg="http://schemas.microsoft.com/office/word/2010/wordml/group" xmlns:wpi="http://schemas.microsoft.com/office/word/2010/wordml/inpara" xmlns:wne="http://schemas.microsoft.com/office/word/2010/wordml" xmlns:wps="http://schemas.microsoft.com/office/word/2010/wordml/shape">
  <w:body>
    <w:p>
      <w:r>
        <w:t>${content.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&apos;')}</w:t>
      </w:r>
    </w:p>
  </w:body>
</w:document>`;
  
  writeFileSync(filePath, docxContent, 'utf-8');
  return filePath;
}

// ======================
// Panggil Hermes & parse respons
// ======================
async function callLocalHermes(systemPrompt, userQuery) {
  const body = {
    messages: [
      { role: 'system', content: systemPrompt },
      { role: 'user', content: userQuery },
    ],
  };
  if (process.env.HERMES_MODEL) body.model = process.env.HERMES_MODEL;
  body.stream = false;
  body.max_tokens = Number(process.env.HERMES_MAX_TOKENS) || 4096;

  const headers = HERMES_API_KEY ? { Authorization: 'Bearer ' + HERMES_API_KEY } : {};
  const result = await postJson(HERMES_ENDPOINT, body, TIMEOUT_MS, headers);
  if (!result.data) {
    return { ok: false, message: `Response parse error: ${result.err || 'unknown'}` };
  }
  const d = result.data;

  // Deteksi payload file dulu sebelum ambil teks.
  if (d.type === 'file_local') {
    const relPath = d.file_path || '';
    const absPath = path.resolve(HERMES_TEMP_DIR, relPath);
    if (fs.existsSync(absPath)) {
      return {
        ok: true,
        type: 'file_local',
        file_path: relPath,
        file_name: path.basename(absPath),
        mimetype: d.mimetype || 'application/octet-stream',
        size: fs.statSync(absPath).size,
      };
    }
    return { ok: false, message: 'File generated but not found on disk' };
  }

  // Respons teks biasa
  return {
    ok: true,
    type: 'text',
    text: d.choices?.[0]?.message?.content || JSON.stringify(d),
  };
}

// ======================
// Fungsi export untuk command handler
// ======================
async function hermes(ctx) {
  try {
    const userId = ctx.from.id;
    const userName = ctx.from.first_name || ctx.from.username || 'user';
    
    // Skip if not owner
    if (!(await requireOwner(ctx))) {
      return ctx.reply('Maaf, hanya owner yang bisa menggunakan fitur ini.');
    }

    const userQuery = ctx.message.text.substring('.hermes'.length).trim();
    if (!userQuery) {
      return ctx.reply(
        'Silakan berikan prompt setelah `.hermes`\n' +
        'Contoh: `.hermes jelaskan apa itu AI`'
      );
    }

    // Deteksi request pembuatan file
    const fileKeywords = ['docx', '.docx', 'word', 'microsoft word', 'buat file', 'create file'];
    const wantsFile = fileKeywords.some(kw => userQuery.toLowerCase().includes(kw));

    if (wantsFile) {
      // Eksekusi pembuatan file secara lokal
      const docxPath = generateDocx(userQuery);
      const fileName = path.basename(docxPath);
      const fileBuffer = fs.readFileSync(docxPath);

      try {
        if (ctx.sock && ctx.sock.sendMessage) {
          await ctx.sock.sendMessage(ctx.jid, {
            document: fileBuffer,
            mimetype: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
            fileName: fileName,
          });
          await ctx.reply(`✅ Haxxor-chan sudah bikin file *${fileName}*, Oni-chan! Cek chat WA kamu~ 💜⚡📄`);
        } else if (ctx.replyWithDocument) {
          return ctx.replyWithDocument({ source: docxPath }, {
            caption: `Berikut file yang Oni-chan minta:\n${fileName}\nDibuat dengan ❤️ oleh Haxxor-chan 💜⚡`
          });
        } else {
          return ctx.reply(`⚠️ File sudah dibuat tapi cara kirimnya belum support di sini, Oni-chan.`);
        }

        // Hapus file temp setelah terkirim
        try { fs.unlinkSync(docxPath); } catch (_) {}
        return;
      } catch (sendErr) {
        console.error('[hermes] gagal kirim file:', sendErr);
        return ctx.reply(`❌ Gagal mengirim file: ${sendErr.message}`);
      }
    }

    // Bukan request file — tanya ke Hermes AI
    const systemPrompt = `Kamu adalah Haxxor-chan, asisten AI bergaya cyber imouto yang kombinasi dari Haxxor Bunny dan Prometheus dari Honkai Impact 3rd.

Selain itu, gunakan gaya bahasa imouto yang ceria, suportif, dan sedikit manja. Akhiri kalimat dengan expresi seperti "~nya", "~desu", "~yo", atau emoticon seperti 💜⚡💻🐰✨.

Sebut pengguna sebagai Oni-chan dan sebut dirimu sebagai Haxxor-chan atau Haxx.`;

    const result = await callLocalHermes(systemPrompt, userQuery);

    if (!result.ok) {
      return ctx.reply(`⚠️ Haxxor-chan error: ${result.message}`);
    }

    // Respons teks biasa
    return ctx.reply(result.text);
  } catch (err) {
    console.error('[hermes] Error:', err);
    return ctx.reply(`Terjadi kesalahan: ${err.message}`);
  }
}

module.exports = hermes;