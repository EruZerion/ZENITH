# 🎮 GMAROKEZ Bot

> WhatsApp Bot **20 minigame** + fitur vibe khas Gen Z.
> **Developed with ❤️ by Sir-Nalole | GMAROKEZ Bot**

Bot WhatsApp berbasis Node.js + [Baileys](https://github.com/WhiskeySockets/Baileys),
dirancang **hemat RAM**: tanpa Canvas, tanpa Puppeteer, tanpa image processing lokal.

---

## ✨ Fitur

### 🕹️ 20 Minigame

| # | Command | Deskripsi |
|---|---------|-----------|
| 1 | `suit` | Suit duel 1v1, 3 ronde |
| 2 | `dadu` | Lempar 2 dadu + betting (kecil/besar/genap/blackjack/triple) |
| 3 | `koin` | Coin flip, mode win-streak 5x |
| 4 | `slot` | Mesin slot 3 reels, 5 payline, jackpot |
| 5 | `tebak` | Tebak angka 1-100, sistem Borda |
| 6 | `matematika` | Duel hitung cepat 5 soal, grup |
| 7 | `tic` | Tic-tac-toe vs bot atau 1v1 |
| 8 | `hangman` | Tebak kata, 6 nyawa |
| 9 | `anagram` | Susun kata + leaderboard |
| 10 | `memory` | Memory card 4x4 |
| 11 | `kuis` | Kuis pengetahuan, streak |
| 12 | `truthdare` | Truth or Dare |
| 13 | `familyfeud` | Family Feud grup, voting |
| 14 | `siapa` | Tebak tokoh dari petunjuk |
| 15 | `balapan` | Balapan kecepatan (reaction) |
| 16 | `undian` | Undiian / give away |
| 17 | `rate` | Rate orang 0-10 |
| 18 | `ciuman` | Ciuman virtual |
| 19 | `cake` | Kue + ucapan ultah |
| 20 | `bowling` | Bowling 10 frame |

### 🔥 Command GMAROKEZ

| Command | Fungsi |
|---------|--------|
| `.menu` / `.help` | Menu lengkap + kredit developer |
| `.owner` / `.creator` / `.developer` | Profil Sir-Nalole |
| `.info` / `.status` | Status bot, RAM, uptime |
| `.ping` | Roundtrip |
| `.cekkhodam <nama>` | Cek khodam (deterministik) |
| `.roastwa <target>` | Roasting AI (Groq / Gemini) |
| `.redflag <nama>` | Skor red flag + progress bar |
| `.brat <teks>` | Stiker brat (REST API) |
| `.games` | Daftar 20 game |
| `.profile` / `.saldo` / `.top` / `.daily` | Utilitas koin |

---

## ⚔️ GOD EATER — Fenrir Division

RPG tembak-tembakan ala *God Eater* yang setting-nya planted di-*embed* ke
Fenrir Branch & NORN Terminal. Semua interaksi dibungkus sebagai
player berdiri di depan **meja Fenrir** atau mengakses **NORN Terminal**.

| Command | Fungsi |
|---------|--------|
| `.counter` / `.fenrir` | Meja resepsionis Fenrir (Operator Hibari) |
| `.hunt <aragami>` | Sortie battle (solo / co-op), Hunting report lengkap |
| `.lobby create\|join\|leave\|status\|close` | Party co-op maks 4 human (grup saja) |
| `.party add\|remove\|list <npc>` | Partner: Lindow, Alisa, Soma, Kota, Sakuya |
| `.norn` | Terminal NORN: rank, EXP, loadout, endurance, stats |
| `.aragami [nama]` | Database kelemahan & drop rate Aragami |
| `.craft <nama>` | Rakit God Arc di Maintenance Bay (Licca) |
| `.loadout <blade\|gun\|shield> [nama]` | Pasang / lihat God Arc |
| `.inv` | Supply Depot (material + God Arc milik sendiri) |
| `.rest` / `.canteen` | Mess Hall: pulihkan Field Energy (tukar FC) |
| `.supply` | Jatah harian Fenrir (FC + material + makanan) |
| `.train` | Simulasi VR Anagura (EXP kecil, tanpa stamina) |

**Mekanik inti** (`src/godeater/engine.js`)

- Damage: `((Weapon_ATK × Physical_Mul) + (Element_ATK × Element_Mul)) × Burst_Mul`
- Elemen: Weakness `1.5x` · Neutral `1.0x` · Resist `0.5x` · Immune `0.25x`
- Tipe fisik: Cut `1.0x` · Pierce `1.1x` · Crush `1.2x`
- Burst: Lv1 +20% ATK / +10% OP · Lv2 +35% / +20% / +10% DEF · Lv3 +50% / +35% / +20% DEF / regen 5%
- Devour → Aragami Bullets + Burst Mode 3 turn
- OP: melee +25/turn (max 100), otomatis tembak Gun saat OP ≥ 80
- Part Break: roll 35% per hunt → DEF Aragami −15% + 1x material RARE
- Party scaling: `Aragami_HP = Base_HP × (1 + (Human_Players − 1) × 0.5)`
- Endurance: max 100, −15 per hunt (tanpa SQLite, JSON di `database/godeater.json`)

Menjalankan test engine:

```bash
npm run test:ge
```

---

### ⚔️ Database Aragami (God Eater Burst)

**35 Aragami**, rank 1 → 10, dengan stat & drop spesifik tiap boss:

| Rank | Aragami |
|------|---------|
| 1‑2 | Ogretail, Fallen Ogretail, Fierce Ogretail, Zygote, Fallen Zygote, Cocoon Maiden, Vajra |
| 3 | Fallen Cocoon Maiden, Dreadmyte, Quadriga |
| 4‑6 | Fallen Vajra, Borg Camlann, Fallen Quadriga, Sariel, Dyaus Pita, Prithvi Mata, Gabora, Fallen Gabora, Tezcatlipoca, Fallen Camlann (Blaze/Freeze/Spark) |
| 7‑8 | Aether, Ouroboros, Fallen Ouroboros, Amaterasu, Hannibal |
| 9‑10 | Phantom Hannibal, Corrosive Hannibal, Arda Nova, Fallen Arda Nova, Poseidon, Zeus, Hera |

Kurva stat (sesuai spec balancing):

```
Rank 1-3  : HP   800 - 2.000   | ATK  40 - 90
Rank 4-6  : HP 2.500 - 5.500   | ATK 100 - 180
Rank 7-10 : HP 6.000 - 13.000+ | ATK 200 - 365
```

Batas turn mengikuti ukuran target (`10 + rank × 3`, maks 40),
sehingga boss besar tetap bisa ditumbangkan dalam satu kali hunt.
Part Break hanya bisa terjadi mulai turn `2 + ⌊rank/2⌋` — boss besar
butuh lebih banyak waktu sebelum organnya bisa dihancurkan.

Ada **32 material** dan **33 God Arc** (blade/gun/shield) dengan
**29 resep craft**; tiap boss punya material RARE sendiri yang
dijamin drop lewat Part Break.

Validasi otomatis:

```bash
npm run audit:ge   # integritas referensi + kurva stat + win rate
npm run check:len  # semua tampilan muat 1 pesan WhatsApp
npm run test:ge    # 55 assertion engine & command
```

---

## 🧠 Arsitektur Hemat RAM

```
┌─────────────────────────────────────────────┐
│  index.js          koneksi Baileys + QR     │
├─────────────────────────────────────────────┤
│  src/handler.js    router perintah           │
├─────────────────────────────────────────────┤
│  src/commands/                              │
│    gmarokez.js     branding, vibe, AI        │
│    index.js        utilitas (koin, rank)     │
├─────────────────────────────────────────────┤
│  src/games/         20 minigame              │
├─────────────────────────────────────────────┤
│  src/godeater/      RPG God Eater            │
│    data.js          elemen, senjata, aragami  │
│    store.js         players + lobby (JSON)   │
│    engine.js        simulasi combat          │
│    report.js        battle log / NORN view   │
│    lore.js          teks Fenrir & Operator   │
│    index.js         router perintah          │
├─────────────────────────────────────────────┤
│  src/lib/                                   │
│    api.js           HTTP client (native fetch)│
│    gmarokezData.js  data lokal (khodam/flag) │
│    state.js         database JSON            │
│    format.js        util (hash, shuffle, dll) │
└─────────────────────────────────────────────┘
```

**Prinsip efisiensi:**

| Feature | Pendekatan | Alasan |
|---------|-----------|--------|
| `.roastwa` | REST API Groq / Gemini | Tidak ada model AI lokal di RAM |
| `.brat` | REST API publik → Buffer | Tidak ada Canvas/Puppeteer |
| `.cekkhodam` | Hash string lokal | O(1), tanpa request |
| `.redflag` | Hash string lokal | O(1), tanpa request |

**Optimasi teknis:**
- Native `fetch` (Node 18+) — bukan axios, tidak menambah dependency
- `AbortController` + timeout di setiap request HTTP
- Cache LRU ringan (max 120 entri) di `api.js`
- Batas ukuran file 3–5 MB agar RAM tidak meledak
- `unref()` pada semua timer supaya tidak menahan process
- Data lokal < 5 KB, di-hardcode (tanpa file JSON eksternal)
- Tanpa library manipulasi gambar sama sekali

---

## 👑 OWNER CUSTOM TREATMENT / VIP PROTOCOL

Fitur eksklusif untuk **Sir-Nalole** (`6281282378763`).

### 1. Deteksi Owner

`src/lib/isOwner.js` mengenali owner dari:
1. `process.env.OWNER_NUMBER` (bisa beberapa, pisah koma)
2. Fallback default: `6281282378763`

Format yang didukung: `6281282378763`, `...@s.whatsapp.net`, `...@lid`.

```js
const { isOwner, requireOwner } = require('./lib/isOwner');

if (isOwner(jid)) { /* akses penuh */ }
if (!requireOwner(ctx)) return; // auto-balas "Akses ditolak"
```

### 2. Menu VIP

Kalau **Sir-Nalole** memanggil `.menu` / `.help`:

```
👑 SALAM HORMAT, CREATOR SIR-NALOLE! 👑
Sistem GMAROKEZ beroperasi 100% optimal.
Bypass Rate Limiter: ACTIVE | Status: FULL ACCESS
```

Plus **Owner Secret Menu** (`.stats`, `.restart`, `.broadcast`, `.whois`,
`.ban`) yang **tidak terlihat** oleh user biasa.

### 3. Command Owner (`src/commands/ownerMenu.js`)

| Command | Fungsi |
|---------|--------|
| `.stats` | RAM (heap/rss/external), uptime, PID, total grup, total user, win rate, status anti-spam |
| `.restart` | Restart graceful: `state.flush()` lalu `process.exit(0)`, PM2 yang menyalakan ulang |
| `.broadcast <teks>` / `.bc` | Kirim pengumuman ke **semua grup** (ada delay 350ms/grup) |
| `.whois <nomor>` | Lihat data user |
| `.ban` / `.unban` | Blacklist user (owner sendiri tidak bisa di-ban) |

Semua command ini menutup dengan:
> ⚠️ Akses ditolak! Perintah ini hanya dapat dijalankan oleh Creator Sir-Nalole.

### 4. Proteksi Roasting AI

`.roastwa` **tidak akan pernah** me-roast creator. Dicek di server sebelum
request AI dikirim, jadi tidak bisa di-bypass dengan prompt injection.

Di-trigger oleh: `Sir-Nalole`, `sirnalole`, `sir nalole`, `nalol`, `nalole`,
`6281282378763`, dan nomor dengan spasi (`0812 8123 78763`).

> 🚫 *Akses Ditolak!* Gua gak bakal nge-roast Sir-Nalole. Dia yang nyiptain gua, bro! Coba target lain.

### 5. Owner Bypass

- Bebas dari rate limiter / auto-mute
- Tidak bisa di-ban
- Tetap ikut rate limit kalau `OWNER_NUMBER` tidak diisi

---

## 🛡️ PROTEKSI & SYARAT & KETENTUAN

### Command S&K

| Command | Fungsi |
|---------|--------|
| `.terms` / `.sk` | Tampilkan Syarat & Ketentuan penggunaan |
| `.snk` / `.syarat` | Alias tambahan |

Isi S&K: anti-spam (jeda 3-5 detik), larangan SARA/bullying di fitur AI,
 aturan tata kelola grup, dan kanal laporan bug via `.owner`.

### Anti-Spam (Rate Limiter)

`src/lib/ratelimit.js` — in-memory Map, **tanpa database**.

| Parameter | Default | Keterangan |
|-----------|---------|------------|
| `RATELIMIT_COOLDOWN` | `3500` ms | Jeda minimal antar command |
| Pelanggaran ke-3 | — | Memicu Auto-Mute 15 detik |
| Pelanggaran ke-4+ | — | Mute 30s → 1m → 5m (maks) |
| `OWNER_NUMBER` | — | Owner bebas dari rate limit |

**Yang TIDAK dibatasi:** jawaban game (`hangman`, `tic`, `anagram`, dll)
dan ngobrol biasa di grup. Hanya *command* yang di-rate-limit, jadi gameplay
tetap lancar.

**Anti-bocor RAM:** entry yang tidak aktif 15 menit otomatis dibuang,
dengan batas keras 5000 user. Interval purge di-`unref()`.

### Crash Protection

`index.js` memasang:
- `uncaughtException` → log, **tidak** `process.exit()`
- `unhandledRejection` → log, **tidak** `process.exit()`
- `SIGINT` / `SIGTERM` → `state.flush()` lalu exit rapi
- Log error dibatasi 20 baris agar tidak memakan disk

Artinya: error dari API luar (Groq/Gemini/brat) **tidak akan mematikan bot**.

---

## 🚀 DEPLOYMENT 24/7 (Pterodactyl / Botcheck / Discloud)

### 1. Sync dependencies

```powershell
cd d:\FILE FILE FOLDER\PROJECT ZENITH BOTS\GMAROKEZ Whatsapp-bot
rm package-lock.json
npm install --include=prod
git add package.json package-lock.json
git commit -m "fix(deps): resync lock file"
git push
```

### 2. Deploy ke cloud (Pterodactyl / Botcheck / Discloud)

**Buat file `Procfile` atau `start.sh` di root repo:**

```bash
#!/usr/bin/env bash
# Production start: npm ci (sinkron, tanpa dev-dep)
npm ci --include=prod
```

**Startup Command di panel pachy:**

```
bash start.sh
```

Atau (jika ingin toleran):

```
npm install --include=prod
```

### 3. Konfigurasi environment (Dashboard Pachy)

| Variable | Wajib | Keterangan |
|---|---|---|
| `OWNER_NUMBER` | ✅ | `6281282378763` (hapus koma kalau 1 owner) |
| `GROQ_API_KEY` | ✅ | `https://console.groq.com/keys` → openai/gpt-oss-120b |
| `GEMINI_API_KEY` | ❌ | fallback terakhir |
| `DISCORD_WEBHOOK_URL` | ❌ | cross-post donasi ke Discord |
| `SAWERIA_WEBHOOK_SECRET` | ❌ | sesuai isi di Saweria webhook config |

### 4. Perintah penting

| Command | Fungsi |
|---|---|
| `npm ci` | Install clean, hanya package.json yang menentukan (FARSA ADALAH `start.sh`) |
| `npm start` | Jalankan langsung |
| `pm2` | Tidak lagi dianjurkan untuk Pterodactyl |

### 🔐 Session Security

`.gitignore` sudah meng-exclude semua data sensitif:

```
auth/  auth_info/  session/  sessions/
baileys_store.json  creds.json
app_state_sync_key.json  app_state_sync_*.json
.env  node_modules/  database/  logs/
```

Folder `auth/` berisi kredensial WhatsApp bot. **Jangan pernah** commit
ke repo publik — kalau bocor, siapa pun bisa mengambil alih nomor bot.

---

## ⚙️ Instalasi

```bash
git clone <repo>
cd Whatsapp-bot
npm install
cp .env.example .env    # Windows: copy .env.example .env
```

Isi `.env` sesuai kebutuhan (lihat `.env.example`).

### 🔑 API Key (opsional)

**Roast AI** — tanpa key, `.roastwa` tetap jalan pakai fallback lokal.

```
Groq   : https://console.groq.com/keys
Gemini : https://aistudio.google.com/apikey
```

**Brat Image** — set `BRAT_API_URLS` ke endpoint brat yang mengembalikan PNG:

```env
BRAT_API_URLS=https://domainmu.com/api/brat?text=
```

> Endpoint brat gratis di internet berubah-ubah sering. Semua endpoint publik
> yang kami coba sudah mati (404), jadi command ini dibuat **configurable**
> lewat env. Kalau env kosong, `.brat` mengembalikan versi teks brat.

---

## 🚀 Menjalankan

```bash
npm start
```

Scan QR code yang muncul di terminal dari WhatsApp → **Linked Devices**.

---

## 🧪 Test

```bash
node scripts/test.js           # test 20 minigame
node scripts/test-gmarokez.js  # test command GMAROKEZ
```

Test otomatis memverifikasi:
- Semua command jalan tanpa error
- `.cekkhodam` & `.redflag` **deterministik** (nama sama = hasil sama)
- Kredit `Sir-Nalole` muncul di `menu`, `help`, `owner`, `info`, `status`, `ping`

---

## 📝 Prefix

Default prefix grup adalah `.` (titik).

```js
// src/lib/state.js → getGroup()
{ prefix: '.' }
```

Di chat pribadi, prefix tidak wajib — bisa langsung `menu` tanpa titik.

---

## 👤 Credits

**Code & persona:** Sir-Nalole
**Engine:** Node.js + Baileys (WhatsApp Web)

```
Developed with ❤️ by Sir-Nalole | GMAROKEZ Bot
```

---

## ⚠️ Disclaimer

Bot ini unofficial, tidak berafiliasi dengan WhatsApp Inc.
Jaga etika saat memakai command `.roastwa` dan `.redflag` — jangan untuk bullying.
