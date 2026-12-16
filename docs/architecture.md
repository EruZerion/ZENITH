# Arsitektur ZENITH

ZENITH adalah satu workspace berisi dua bot yang bisa berdiri sendiri atau saling terhubung.

```text
┌──────────────────────────┐         ┌───────────────────────────┐
│  whatsapp-bot/           │         │  discord-bot/             │
│  Node.js + Baileys       │         │  Python + discord.py      │
│                          │  HTTP   │                           │
│  index.js                │ ──────▶ │  bridge_api.py            │
│   ├─ src/commands        │  POST   │   POST /api/v1/bridge/...  │
│   ├─ src/games           │  token  │   header x-bridge-token   │
│   ├─ src/godeater        │ ◀────── │   FakeContext → command   │
│   ├─ src/listeners       │  JSON   │                           │
│   └─ src/lib             │         │  keep_alive.py (port 8080)│
│                          │         │   └─ tunnel otomatis      │
│  database/*.json         │         │  zenith_*.py (fitur)      │
│  auth/ (sesi WA)         │         │  gmarbini_data.db (SQLite)│
└──────────────────────────┘         └───────────────────────────┘
             │                                    │
             └────────── BRIDGE_SECRET_KEY ───────┘
                    (harus sama di kedua .env)
```

## Bot WhatsApp (`whatsapp-bot/`)

- **Transport:** Baileys (WhatsApp Web multi-device). Sesi disimpan di `auth/`.
- **Entry point:** `index.js` menginisialisasi socket, memuat command, memasang listener, dan menjalankan server webhook Saweria.
- **Command & game:** `src/commands` (perintah teks), `src/games` (20 minigame + store per game), `src/godeater`, `src/listeners` (event pesan/grup), `src/lib` (util, AI provider, state, RBAC, safe send).
- **Penyimpanan:** JSON store (`database/`) dengan penulisan *debounced* agar file tidak sering dikunci. Struktur per fitur: `db.json`, `king.json`, `godeater.json`, dll.
- **AI:** rantai fallback Groq → Gemini → OpenRouter → NVIDIA NIM. Tanpa API key, fitur AI membalas sopan dan tidak crash.
- **Bridge keluar:** perintah `.dc-*` mengirim request ke REST bridge bot Discord.

## Bot Discord (`discord-bot/`)

- **Entry point:** `main.py` memuat `.env` (`bridge_env.py`), menyiapkan intents, lalu memuat modul fitur.
- **Modul fitur:** `zenith_features.py` (sistem game/hunt), `zenith_achievements.py`, `zenith_automotive.py`, `zenith_encyclopedia.py`, `zenith_lifestyle.py`, `zenith_monsters.py`, `zenith_storage.py`, `zenith_sysadmin.py`, `zenith_warung.py`.
- **Penyimpanan:** SQLite `gmarbini_data.db` lewat `zenith_storage.py`.
- **REST bridge:** `bridge_api.py` menerima `POST /api/v1/bridge/execute` dengan body `{command, sender, args}` dan header `x-bridge-token`. Karena command Discord membutuhkan objek `ctx` seperti `discord.Message`, bridge membuat **FakeContext** yang meniru `ctx.author`, `ctx.guild`, `ctx.send(...)`, dll.
- **Keep-alive & tunnel:** `keep_alive.py` menjalankan web server (port 8080) di thread terpisah; tunnel otomatis (cloudflared → ngrok → localtunnel → serveo) bisa menulis URL publik ke `.env` bot WhatsApp bila `BRIDGE_SYNC_WA_ENV=true` dan kedua bot berada di mesin yang sama.

## Batas keamanan

| Data | Lokasi | Di repo? |
| --- | --- | --- |
| Token Discord, API key AI, secret bridge | `.env` masing-masing bot | ❌ |
| Sesi WhatsApp (setara login akun) | `whatsapp-bot/auth/` | ❌ |
| State pemain & database runtime | `whatsapp-bot/database/`, `discord-bot/*.db` | ❌ |
| Dependency | `node_modules/`, `.venv/` | ❌ |
| Contoh konfigurasi | `.env.example` | ✅ |
