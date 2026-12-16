# Zenith — Discord Bot (`GMARBINI`)

Bot Discord berbasis **Python + discord.py** untuk komunitas: sistem hunt bergaya Monster Hunter,
achievement, garage otomotif & PC builder, ensiklopedia, lifestyle, warung, sysadmin, plus **REST bridge**
agar perintah Discord bisa dipanggil dari bot WhatsApp.

Bagian dari monorepo [ZENITH](../README.md).

## Fitur

| Modul | Isi |
| --- | --- |
| `zenith_features.py` | Sistem hunt: monster, ukuran hunt, party, equipment, deviant |
| `zenith_achievements.py` | Definisi & progres achievement lintas game |
| `zenith_automotive.py` | Garage kendaraan dan perakitan PC |
| `zenith_encyclopedia.py` | Ensiklopedia Monster Hunter offline + model ukuran hunt |
| `zenith_lifestyle.py` / `zenith_warung.py` | Fitur lifestyle dan warung |
| `zenith_sysadmin.py` | Perintah administrasi |
| `zenith_storage.py` | Lapisan penyimpanan SQLite (`gmarbini_data.db`) |
| `bridge_api.py` | REST bridge WhatsApp → Discord |
| `keep_alive.py` | Web server keep-alive + tunnel otomatis |

## Menjalankan

```bash
cd discord-bot
python -m venv .venv
# Windows: .venv\Scripts\activate  ·  Linux/macOS: source .venv/bin/activate
pip install -r requirements.txt

cp .env.example .env    # isi DISCORD_TOKEN, dll.
python main.py
```

## Variabel Lingkungan

| Variabel | Wajib | Fungsi |
| --- | --- | --- |
| `DISCORD_TOKEN` | ✅ | Token bot (Developer Portal → Bot) |
| `BRIDGE_SECRET_KEY` | untuk bridge | Shared secret; sama dengan bot WhatsApp |
| `BRIDGE_TUNNEL` | – | `auto` \| `cloudflared` \| `ngrok` \| `localtunnel` \| `serveo` \| `none` |
| `NGROK_AUTHTOKEN` | bila pakai ngrok | Authtoken ngrok |
| `BRIDGE_SYNC_WA_ENV` | – | Tulis otomatis `DISCORD_BRIDGE_URL` ke `.env` bot WhatsApp |
| `WA_BOT_ENV_PATH` | – | Lokasi `.env` bot WhatsApp (opsional) |
| `GROQ_API_KEY` | – | Fitur AI chat |
| `SAWERIA_URL` | – | Link donasi |

## Bridge WhatsApp → Discord

Endpoint: `POST /api/v1/bridge/execute`
Header: `x-bridge-token: <BRIDGE_SECRET_KEY>`
Body: `{"command": "...", "sender": "...", "args": ["..."]}`

Bot WhatsApp memanggil endpoint ini untuk perintah `.dc-*`. Karena command Discord membutuhkan
objek `ctx`, bridge membungkusnya dengan **FakeContext** (author, guild, send, dsb).

## Deployment

- **Docker:** `Dockerfile` + `entrypoint.sh`
- **Railway:** `railway.json` · **Render:** `render.yaml` · **Discloud:** `discloud.config`
- **Procfile:** `Procfile`

> Jika host sudah menyediakan URL HTTPS publik, set `BRIDGE_TUNNEL=none`.

## Catatan

- `.env`, `*.db`, dan `__pycache__/` tidak boleh masuk repositori.
- Database SQLite berisi state pemain; jangan di-commit.
