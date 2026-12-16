# Kontribusi

Terima kasih sudah tertarik mengembangkan ZENITH! Repo ini berisi dua bot:

- `discord-bot/` → Python 3.11+ (discord.py)
- `whatsapp-bot/` → Node.js 18+ (Baileys)

## Sebelum Mulai

- Cek [issue](https://github.com/EruZerion/ZENITH/issues) yang sudah ada agar tidak duplikat.
- Untuk perubahan besar, buka issue diskusi dulu.

## Alur Pull Request

```bash
git checkout -b feat/nama-fitur     # atau fix/nama-bug
# ... ubah kode ...
git commit -m "feat(whatsapp): tambah minigame baru"
git push origin feat/nama-fitur
```

Lalu buka Pull Request ke `main` dan isi template-nya.

## Standar Kode

### Python (`discord-bot/`)
- Ikuti PEP 8; 4 spasi; nama `snake_case` untuk fungsi/variabel, `PascalCase` untuk kelas.
- Jangan pernah hard-code token/ID rahasia — selalu lewat `.env`.
- Pastikan `python -m compileall -q . -x "(\.venv|__pycache__)"` bersih.

### JavaScript (`whatsapp-bot/`)
- Gaya yang ada: CommonJS `require`, indentasi 2 spasi, `'use strict';` di awal file modul.
- Jalankan skrip uji yang relevan sebelum PR, misal `npm run test:king` atau `npm test`.
- Pastikan `node --check` untuk setiap file yang diubah.

## Aturan Keamanan (WAJIB)

❌ **Jangan pernah commit**: `.env`, `auth/` (sesi WhatsApp), `node_modules/`, `database/` runtime, file log, atau API key apa pun.

✅ Gunakan `.env.example` untuk mendokumentasikan variabel baru (tanpa nilai rahasia).

## Konvensi Commit

[Conventional Commits](https://www.conventionalcommits.org/id/), dengan scope bot bila relevan:

```
feat(whatsapp): tambah minigame hangman
fix(discord): perbaiki parsing hunt size
docs: perbarui README deployment
chore(deps): bump baileys
```

## Gaya Tes

Tambahkan tes regresi untuk setiap perbaikan bug. Untuk bot WhatsApp, tempatkan skrip uji di `whatsapp-bot/scripts/` mengikuti pola `test-*.js` yang sudah ada.
