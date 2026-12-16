<div align="center">

# ZENITH

**Dua bot, satu ekosistem: Discord × WhatsApp.**

Bot komunitas serba-bisa untuk hiburan, minigame, AI chat, dan moderasi ringan.

[![Python](https://img.shields.io/badge/Python-3.11%2B-3776AB?logo=python&logoColor=white)](discord-bot/requirements.txt)
[![discord.py](https://img.shields.io/badge/discord.py-2.x-5865F2?logo=discord&logoColor=white)](discord-bot)
[![Node.js](https://img.shields.io/badge/Node.js-18%2B-339933?logo=nodedotjs&logoColor=white)](whatsapp-bot/package.json)
[![Baileys](https://img.shields.io/badge/Baileys-WhatsApp-25D366?logo=whatsapp&logoColor=white)](whatsapp-bot)
[![License](https://img.shields.io/badge/license-MIT-blue)](LICENSE)
[![CI](https://img.shields.io/badge/CI-GitHub_Actions-2088FF?logo=githubactions&logoColor=white)](.github/workflows)

[Dua Bot](#dua-bot) · [Fitur](#fitur) · [Arsitektur](#arsitektur) · [Mulai Cepat](#mulai-cepat) · [Struktur](#struktur-repositori) · [Dokumentasi](#dokumentasi)

</div>

---

## Dua Bot

| Bot | Platform | Stack | Kode |
| --- | --- | --- | --- |
| **Zenith** (`GMARBINI`) | Discord | Python · discord.py · SQLite | [`discord-bot/`](discord-bot) |
| **GMAROKEZ** | WhatsApp | Node.js · Baileys · JSON store | [`whatsapp-bot/`](whatsapp-bot) |

Keduanya bisa berjalan terpisah, atau dihubungkan: perintah Discord dapat dipanggil dari WhatsApp (dan sebaliknya) melalui **REST bridge** dengan shared secret.

---

## Fitur

### 🎮 GMAROKEZ — WhatsApp Bot
- **20 minigame**: suit, dadu, koin, slot, tebak angka, matematika, tic-tac-toe, hangman, anagram, memory, kuis, truth-or-dare, family feud, dan lainnya.
- **AI chat** multi-provider dengan fallback: Groq → Gemini → OpenRouter → NVIDIA NIM (fitur tetap jalan walau tanpa API key).
- **King of the Group**: papan raja grup dengan poin, decay anti-AFK, dan anti-cheat.
- **Godeater**, profil pemain, leaderboard, utility (media, musik, pencarian), RBAC admin/owner.
- **Saweria webhook** untuk donasi/top-up toko, plus notifikasi silang ke Discord.
- **Bridge `.dc-*`**: menjalankan perintah bot Discord dari WhatsApp.

### 🐉 Zenith — Discord Bot
- **Sistem hunt bergaya Monster Hunter**: monster, ukuran hunt, party, equipment, deviant.
- **Achievements** persisten lintas sistem game.
- **Garage otomotif & PC builder** berdiri sendiri.
- **Ensiklopedia Monster Hunter** offline.
- **Lifestyle, warung, sysadmin**, dan penyimpanan SQLite.
- **REST bridge** (`bridge_api.py`) + web server keep-alive dengan tunnel otomatis (cloudflared/ngrok/localtunnel/serveo).

---

## Arsitektur

```text
┌────────────────────┐      .dc-<perintah>       ┌──────────────────────────┐
│  WhatsApp (Baileys)│ ────────────────────────▶ │  REST bridge /bridge     │
│  GMAROKEZ          │   x-bridge-token header   │  Discord bot (Zenith)    │
│                    │ ◀──────────────────────── │  FakeContext → command   │
└─────────┬──────────┘        hasil/embed        └────────────┬─────────────┘
          │                                                  │
          ▼                                                  ▼
   JSON store (database/)                            SQLite (gmarbini_data.db)
   sesi auth/ (jangan di-commit)                      discord.py event loop

        Keduanya berbagi BRIDGE_SECRET_KEY yang sama di .env masing-masing.
```

Detail lengkap ada di [`docs/architecture.md`](docs/architecture.md).

---

## Mulai Cepat

### Prasyarat
- **Python 3.11+** untuk bot Discord
- **Node.js 18+** dan npm untuk bot WhatsApp
- Token Discord bot dan (untuk WhatsApp) akun WhatsApp yang akan dipasangkan

### 1. Discord bot

```bash
cd discord-bot
python -m venv .venv
# Windows: .venv\Scripts\activate  ·  Linux/macOS: source .venv/bin/activate
pip install -r requirements.txt

cp .env.example .env      # lalu isi DISCORD_TOKEN, dst.
python main.py
```

### 2. WhatsApp bot

```bash
cd whatsapp-bot
npm install

cp .env.example .env     # isi OWNER_NUMBER, API key AI (opsional), dst.
npm start                # scan QR / pairing code saat pertama kali
```

Sesi WhatsApp tersimpan di `whatsapp-bot/auth/` dan **tidak boleh** di-commit.

### Variabel lingkungan penting

| Variabel | Bot | Wajib | Keterangan |
| --- | --- | --- | --- |
| `DISCORD_TOKEN` | Discord | ✅ | Token bot dari Developer Portal |
| `BRIDGE_SECRET_KEY` | keduanya | untuk bridge | Harus sama persis di kedua `.env` |
| `OWNER_NUMBER` | WhatsApp | ✅ | Nomor owner (tanpa `+`) |
| `GROQ_API_KEY` / `GEMINI_API_KEY` / `NIM_API_KEY` | WhatsApp/Discord | opsional | Menyalakan fitur AI |
| `DISCORD_BRIDGE_URL` | WhatsApp | untuk bridge | URL tunnel bot Discord |

Daftar lengkap ada di masing-masing `.env.example`.

---

## Deployment

| Bot | Cara deploy |
| --- | --- |
| Discord | Docker (`discord-bot/Dockerfile`), Railway (`railway.json`), Render (`render.yaml`), Discloud (`discloud.config`), Procfile |
| WhatsApp | `start.sh` / `Procfile`, atau proses Node biasa |

Tips: di hosting yang sudah punya URL HTTPS publik, set `BRIDGE_TUNNEL=none`.

---

## Pengujian

```bash
# Bot WhatsApp: puluhan skrip uji modul
cd whatsapp-bot
npm test            # atau: npm run test:king, test:menu, test:rbac, ...

# Bot Discord: kompilasi seluruh modul Python
cd discord-bot
python -m compileall -q . -x "(\.venv|__pycache__)"
```

CI GitHub Actions menjalankan keduanya di setiap push/PR.

---

## Struktur Repositori

```
ZENITH/
├── discord-bot/            # Bot Discord (Python, discord.py)
│   ├── main.py             # Entry point
│   ├── bridge_api.py       # REST bridge WA → Discord
│   ├── keep_alive.py       # Web server + tunnel
│   ├── zenith_*.py         # Modul fitur (hunt, achievement, automotive, ...)
│   ├── requirements.txt
│   ├── Dockerfile
│   └── .env.example
├── whatsapp-bot/           # Bot WhatsApp (Node.js, Baileys)
│   ├── index.js            # Entry point
│   ├── src/                # commands, games, listeners, lib
│   ├── scripts/            # Skrip uji & generator
│   ├── package.json
│   └── .env.example
├── docs/                   # Arsitektur & catatan teknis
├── .github/                # CI, template issue/PR, Dependabot
├── CHANGELOG.md
├── CONTRIBUTING.md
├── SECURITY.md
└── LICENSE
```

---

## Dokumentasi

| Dokumen | Isi |
| --- | --- |
| [`discord-bot/README.md`](discord-bot/README.md) | Setup, modul, dan deployment bot Discord |
| [`whatsapp-bot/README.md`](whatsapp-bot/README.md) | Daftar perintah, minigame, dan konfigurasi bot WhatsApp |
| [`docs/architecture.md`](docs/architecture.md) | Alur bridge, penyimpanan data, dan pembagian modul |
| [`CONTRIBUTING.md`](CONTRIBUTING.md) | Alur kontribusi dan standar kode |
| [`SECURITY.md`](SECURITY.md) | Melaporkan celah keamanan |
| [`CHANGELOG.md`](CHANGELOG.md) | Riwayat versi |

---

## Keamanan

- `.env`, sesi WhatsApp (`auth/`), dan database runtime **tidak** masuk repositori.
- Gunakan token dengan hak minimum dan rotasi berkala.
- Bot ini berinteraksi dengan akun pihak ketiga (Discord/WhatsApp); gunakan dengan risiko dan tanggung jawab sendiri.

## Lisensi

[MIT](LICENSE) © 2026 Sir-Nalole (ZENITH)

## Kredit

Dibuat oleh **Sir-Nalole** dengan bantuan Hermes/Haxxor Prometheus. Bot WhatsApp dibangun di atas [Baileys](https://github.com/WhiskeySockets/Baileys); bot Discord memakai [discord.py](https://github.com/Rapptz/discord.py).
