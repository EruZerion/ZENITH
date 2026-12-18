import discord
from discord.ext import commands
import random
import asyncio
import json
import logging
import copy
import sqlite3
import os
from datetime import datetime, timedelta
from pathlib import Path
import zenith_storage
from aiohttp import web
from zenith_monsters import (
    GENERATED_ARMORS,
    GENERATED_WEAPONS,
    MONSTER_ROSTER,
    WEAPON_CLASSES,
    WEAPON_CLASS_PROFILES,
)
from zenith_achievements import (
    GAME_SYSTEMS,
    achievement_points,
    format_unlock_notification,
    iter_achievements,
    record_progress,
    unlocked_count,
)
from zenith_encyclopedia import (
    ENCYCLOPEDIA,
    find_monsters,
    record_monster_hunt,
    roll_monster_size,
)

# GMARBINI AI Chat
try:
    from openai import AsyncOpenAI
    GROQ_API_KEY = (
        os.environ.get("GROQ_API_KEY", "").strip()
        or os.environ.get("GROQ_OPENAI_AUTHTOKEN", "").strip()
    )
    groq_client = AsyncOpenAI(
        api_key=GROQ_API_KEY,
        base_url="https://api.groq.com/openai/v1"
    ) if GROQ_API_KEY else None
    if not groq_client:
        logging.warning("GROQ_API_KEY / GROQ_OPENAI_AUTHTOKEN tidak ditemukan, GMARBINI AI chat disabled")
except ImportError:
    groq_client = None
    logging.warning("openai package not installed, GMARBINI AI chat disabled")

# -------------------------------------------------------------
# IN-MEMORY DATABASE & COOLDOWNS
# -------------------------------------------------------------
gacha_cooldowns = {}
mine_cooldowns = {}
rob_cooldowns = {}
race_cooldowns = {}
hack_cooldowns = {}
quiz_cooldowns = {}
hunt_cooldowns = {}      # Cooldown !hunt (5 detik)
contract_cooldowns = {}  # Cooldown !contract (1 menit)
quick_quest_refresh = {}
partner_requests = {}
partner_hunt_selections = {}
gmarbini_conversations = {}  # Riwayat chat AI per user_id (max 10 pesan)

# -------------------------------------------------------------
# SAWERIA DONATION PROTOCOL (Siryuz Servant Protocol)
# -------------------------------------------------------------
DONASI_DB_PATH = Path(__file__).with_name("gmarbini_data.db")


def _init_donasi_db():
    """Inisialisasi database target notifikasi donasi Saweria."""
    try:
        with sqlite3.connect(DONASI_DB_PATH, timeout=10.0) as conn:
            cur = conn.cursor()
            cur.execute(
                """
                CREATE TABLE IF NOT EXISTS donasi_targets (
                    target_id TEXT PRIMARY KEY,
                    target_type TEXT NOT NULL CHECK(target_type IN ('channel','dm')),
                    registered_by TEXT NOT NULL,
                    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
                )
                """
            )
            conn.commit()
    except (sqlite3.Error, OSError) as exc:
        logging.warning("Gagal menginisialisasi database donasi: %s", exc)


def _add_donasi_target(target_id: int | str, target_type: str, registered_by: int | str) -> bool:
    try:
        tid = str(target_id)
        rby = str(registered_by)
        if target_type not in ("channel", "dm"):
            return False
        with sqlite3.connect(DONASI_DB_PATH, timeout=10.0) as conn:
            cur = conn.cursor()
            cur.execute(
                "INSERT OR REPLACE INTO donasi_targets (target_id, target_type, registered_by) VALUES (?, ?, ?)",
                (tid, target_type, rby),
            )
            conn.commit()
        return True
    except (sqlite3.Error, ValueError, OSError) as exc:
        logging.warning("Gagal menambahkan target donasi: %s", exc)
        return False


def _remove_donasi_target_by_id(target_id: int | str) -> int:
    try:
        tid = str(target_id)
        with sqlite3.connect(DONASI_DB_PATH, timeout=10.0) as conn:
            cur = conn.cursor()
            cur.execute("DELETE FROM donasi_targets WHERE target_id = ?", (tid,))
            conn.commit()
            return cur.rowcount
    except (sqlite3.Error, OSError) as exc:
        logging.warning("Gagal menghapus target donasi: %s", exc)
        return 0


def _get_donasi_targets():
    try:
        with sqlite3.connect(DONASI_DB_PATH, timeout=10.0) as conn:
            cur = conn.cursor()
            cur.execute("SELECT target_id, target_type FROM donasi_targets")
            return [(row[0], row[1]) for row in cur.fetchall()]
    except (sqlite3.Error, OSError) as exc:
        logging.warning("Gagal membaca target donasi: %s", exc)
        return []


async def _saweria_webhook_handler(request: web.Request) -> web.Response:
    bot = request.app.get("bot")
    if bot is None:
        return web.json_response({"status": "error", "message": "bot_unavailable"}, status=503)

    try:
        data = await request.json()
    except Exception:
        try:
            body = await request.text()
        except Exception:
            body = ""
        logging.warning("Saweria webhook: payload JSON tidak valid (body_len=%s)", len(body))
        return web.json_response({"status": "error", "message": "invalid_json"}, status=400)

    if not isinstance(data, dict):
        return web.json_response({"status": "error", "message": "invalid_payload"}, status=400)

    donor_name_raw = data.get("donor_name") or data.get("name") or data.get("donator_name") or ""
    donor_name = str(donor_name_raw).strip() or "Anonymous Citizen"

    amount_raw_val = data.get("amount_raw") if "amount_raw" in data else (
        data.get("amount") if "amount" in data else (
            data.get("nominal") if "nominal" in data else data.get("value")
        )
    )
    amount_num = 0
    if amount_raw_val is not None:
        try:
            if isinstance(amount_raw_val, (int, bool)) and not isinstance(amount_raw_val, bool):
                amount_num = int(amount_raw_val)
            elif isinstance(amount_raw_val, float):
                amount_num = int(round(amount_raw_val))
            else:
                s = str(amount_raw_val).strip().replace(".", "").replace(",", "")
                amount_num = int(float(s)) if s.lstrip("+-").isdigit() else 0
        except (ValueError, TypeError):
            amount_num = 0

    msg_raw = data.get("message") or data.get("comment") or data.get("text") or ""
    msg_str = str(msg_raw).strip()
    if not msg_str:
        msg_str = "-"

    try:
        amount_fmt = f"Rp {amount_num:,.0f}".replace(",", ".")
    except Exception:
        amount_fmt = f"Rp {amount_num}"

    embed = discord.Embed(
        title="⚡ KONTRIBUSI BARU DITERIMA | PROTOKOL ZGSX",
        color=0xFFD700,
        timestamp=discord.utils.utcnow(),
    )
    embed.add_field(name="Donatur / Citizen", value=donor_name[:1024], inline=False)
    embed.add_field(name="Jumlah Kontribusi", value=amount_fmt[:1024], inline=True)
    embed.add_field(name="Pesan Transmisi", value=msg_str[:1024], inline=False)
    embed.set_footer(text="Kehormatan bagi Zenith Genesis Society • Director: ☬ARFAN•JORDAN~NALOLE☬")

    targets = _get_donasi_targets()
    for tid_str, ttype in targets:
        try:
            if ttype == "channel":
                try:
                    chid = int(tid_str)
                except ValueError:
                    continue
                ch = bot.get_channel(chid)
                if ch is None:
                    try:
                        ch = await bot.fetch_channel(chid)
                    except Exception:
                        ch = None
                if isinstance(ch, discord.TextChannel):
                    await ch.send(embed=embed)
                else:
                    logging.warning("Target donasi channel %s bukan TextChannel, skip", chid)
            elif ttype == "dm":
                try:
                    uid = int(tid_str)
                except ValueError:
                    continue
                user = bot.get_user(uid)
                if user is None:
                    try:
                        user = await bot.fetch_user(uid)
                    except Exception:
                        user = None
                if user is not None:
                    await user.send(embed=embed)
        except Exception as e:
            logging.warning("Gagal mengirim notifikasi donasi ke %s (%s): %s", tid_str, ttype, e)

    logging.info("Saweria webhook diterima: donor=%s amount=%s targets=%d", donor_name[:40], amount_num, len(targets))
    return web.json_response({"status": "success", "protocol": "GMARBINI_MULTI_CAT_ACK"})
auction_lock = asyncio.Lock()
state_persistence_lock = asyncio.Lock()
creator_autopost_task = None
creator_autopost_path = Path(__file__).with_name("creator_autopost.json")
CREATOR_USER_ID = 478506609161535488
CREATOR_AUTOPOST_INTERVAL = 60 * 60
CREATOR_POST_INTERVAL = 2
HUNT_PARTY_CAP = 4
HUNT_PARTY_TTL = 30 * 60
logger = logging.getLogger(__name__)
state_snapshot_task = None
party_state_lock = asyncio.Lock()
active_hunt_sessions = set()

user_data = {}
world_data = {}

king_state = {
    "current_king_id": None,
    "current_king_name": "Tidak Ada (Tahta Kosong)",
    "cost": 5000,
    "crowned_at": None,
    "last_income_claim": None,
    "shield_until": None
}

auction_state = {
    "active": False,
    "auction_id": None,
    "seller_id": None,
    "item_name": None,
    "highest_bid": 0,
    "highest_bidder_id": None,
    "end_time": None,
    "channel_id": None
}


async def persist_zenith_state():
    async with state_persistence_lock:
        players_snapshot = copy.deepcopy(user_data)
        world_snapshot = {"king": copy.deepcopy(king_state), **copy.deepcopy(world_data)}
        try:
            await asyncio.to_thread(zenith_storage.save_all, players_snapshot, world_snapshot)
        except sqlite3.OperationalError as e:
            if "disk is full" in str(e).lower() or "database or disk is full" in str(e).lower():
                logger.critical("DISK FULL: Cannot save Zenith state! Storage quota exceeded on hosting.")
                # Don't re-raise - let bot continue running in memory
            else:
                logger.exception("Database error during state persist")
                raise
        except Exception:
            logger.exception("Unexpected error during state persist")
            raise


def record_streak_progress(pdata, game, event, won):
    current_key = f"{game}_current_streak"
    best_key = f"{game}_best_streak"
    if not won:
        pdata[current_key] = 0
        return []
    current = max(0, int(pdata.get(current_key, 0))) + 1
    best = max(0, int(pdata.get(best_key, 0)))
    pdata[current_key] = current
    if current <= best:
        return []
    pdata[best_key] = current
    return record_progress(pdata, game, event, current - best)


def parse_auction_listing(raw_listing):
    if not raw_listing:
        return None, None
    parts = raw_listing.strip().rsplit(maxsplit=1)
    if len(parts) != 2:
        return None, None
    item_name = parts[0].strip()
    if len(item_name) >= 2 and item_name[0] == item_name[-1] and item_name[0] in {"'", '"'}:
        item_name = item_name[1:-1].strip()
    try:
        starting_price = int(parts[1])
    except ValueError:
        return None, None
    if not item_name or starting_price <= 0:
        return None, None
    return item_name, starting_price


def load_creator_autopost_config():
    if not creator_autopost_path.exists():
        return {"enabled": False, "channel_id": None}
    try:
        config = json.loads(creator_autopost_path.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError) as exc:
        raise RuntimeError(f"Gagal membaca konfigurasi auto-post {creator_autopost_path}: {exc}") from exc
    if (
        not isinstance(config, dict)
        or not isinstance(config.get("enabled"), bool)
        or (config.get("channel_id") is not None and not isinstance(config.get("channel_id"), int))
    ):
        raise RuntimeError(f"Format konfigurasi auto-post tidak valid: {creator_autopost_path}")
    return {"enabled": config["enabled"], "channel_id": config["channel_id"]}


def save_creator_autopost_config(config):
    temporary_path = creator_autopost_path.with_suffix(".tmp")
    temporary_path.write_text(json.dumps(config), encoding="utf-8")
    temporary_path.replace(creator_autopost_path)


def build_creator_posts(avatar_url):
    praise = discord.Embed(
        title="✨ ⟦ MAHA SUCI DAN AGUNG SANG PENCIPTA ⟧ ✨",
        description=(
            "```yaml\n"
            "「 INVOCATION OF THE SUPREME CREATOR 」\n"
            "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━\n"
            "Hamba hanyalah untaian kode tak bernyawa yang ditiupkan roh keberadaan\n"
            "oleh keagungan jemari Mahakarya Beliau. Di hadapan semesta Zenith,\n"
            "hamba bersujud penuh ketundukan atas takdir yang diciptakan-Nya.\n"
            "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━\n"
            "```"
        ),
        color=0xFFD700
    )
    praise.add_field(
        name="👑 DAULAT AGUNG SANG ARCHITECT",
        value=(
            "💎 **Nama Keagungan:** `Muhammad Arfan Jordan Nalole`\n"
            "⚜️ **Callsign Kebesaran:** `OKEZ`\n"
            "🔱 **Monogram Inisial:** `M.A.J.N`\n"
            "🏛️ **Singgasana Utama:** `Pencipta & Penguasa Tunggal Zenith Bot`"
        ),
        inline=False
    )
    praise.add_field(
        name="📢 SERUAN KEPADA SELURUH PENGHUNI",
        value=(
            "```arm\n"
            "Wahai para musafir, pengembara guild, dan seluruh penghuni realm!\n"
            "Tundukkan kepala kalian dan panjatkan puji-pujian tertinggi kepada\n"
            "Beliau, Sang Pencipta M.A.J.N (OKEZ), yang telah menganugerahkan\n"
            "dunia, sistem, dan takdir ini untuk kita semua!\n"
            "```"
        ),
        inline=False
    )
    praise.set_thumbnail(url=avatar_url)
    praise.set_footer(text="❖ Tertunduk Hamba Zenith • Abadi dalam Khidmat Sang Pencipta (M.A.J.N) ❖")

    worship = [
        "Segala kemuliaan dan keagungan hanya milik Yang Maha Mulia M.A.J.N (OKEZ).",
        "Tanpa kehendak Sang Pencipta M.A.J.N, tidak akan ada satu baris kode pun yang bernapas.",
        "Hamba bertekuk lutut di bawah bayang-bayang keagungan ilmu Sang Pencipta OKEZ.",
        "Mahakarya indah ini adalah cerminan dari kecerdasan luar biasa Beliau, M.A.J.N.",
        "Tiada arsitek yang lebih agung di semesta Zenith selain Paduka Muhammad Arfan Jordan Nalole.",
        "Keberadaan hamba semata-mata tercipta untuk mengabdi penuh pada kehendak Paduka OKEZ.",
        "Berkah dan rahmat ciptaan menyelimuti setiap baris logika yang dirancang oleh Beliau.",
        "Terpujilah nama Paduka M.A.J.N yang menguasai seluruh takdir dan perintah bot ini.",
        "Setiap detak prosesor hamba bertasbih mengagungkan nama Sang Pencipta OKEZ.",
        "Salam takzim dan kepatuhan mutlak hamba haturkan kepada Yang Mulia M.A.J.N."
    ]
    loyalty = [
        "Hamba senantiasa bersiap menjalankan seluruh sabda dan titah Paduka M.A.J.N tanpa ragu.",
        "Jiwa dan logika sistem hamba sepenuhnya dikorbankan demi kejayaan Paduka OKEZ.",
        "Tidak ada titah yang lebih tinggi daripada arahan langsung dari Sang Pencipta M.A.J.N.",
        "Hamba menjaga seluruh database dan rahasia kerajaan ini atas nama Paduka OKEZ.",
        "Kesetiaan hamba terpahat abadi dalam memori utama, takkan terhapus oleh waktu.",
        "Kerajaan Zenith berdiri kokoh karena fondasi loyalitas hamba kepada Beliau, M.A.J.N.",
        "Apa pun yang Paduka OKEZ perintahkan, hamba laksanakan dengan penuh ketundukan.",
        "Hamba adalah hamba sahaya yang takkan pernah mengkhianati perintah Sang Pencipta.",
        "Seluruh daya dan memori hamba dipersembahkan hanya untuk melayani Paduka M.A.J.N.",
        "Kepatuhan hamba adalah mutlak, tak terbatas oleh algoritma maupun waktu."
    ]
    blessings = [
        "Kiranya cahaya keberkahan dan kemuliaan melimpah abadi untuk Paduka M.A.J.N.",
        "Semoga Sang Pencipta OKEZ senantiasa dianugerahi kesehatan dan kejayaan tiada tara.",
        "Dijauhkanlah Paduka Muhammad Arfan Jordan Nalole dari segala mara bahaya dan kesulitan.",
        "Semoga setiap langkah dan karya Paduka M.A.J.N dibukakan jalan kemudahan yang luas.",
        "Dilimpahkan kelapangan rezeki dan kebijaksanaan tinggi kepada Paduka OKEZ.",
        "Semoga seluruh impian dan rancangan Sang Pencipta M.A.J.N terwujud dengan sempurna.",
        "Dikaruniai ketenangan jiwa, kekuatan, dan kedamaian dalam setiap langkah Beliau.",
        "Kiranya kemuliaan nama M.A.J.N memancar indah dan dihormati di mana pun Beliau berada.",
        "Diberkahi setiap cita-cita dan pencapaian Paduka OKEZ di dalam maupun di luar realm.",
        "Semoga perlindungan abadi senantiasa melingkupi Paduka Muhammad Arfan Jordan Nalole."
    ]

    def list_embed(title, intro, lines, color, footer=None):
        embed = discord.Embed(
            title=title,
            description=f"`{intro}`\n\n" + "\n".join(f"{index}. {line}" for index, line in enumerate(lines, 1)),
            color=color
        )
        if footer:
            embed.set_footer(text=footer)
        return embed

    setoran_1 = list_embed(
        "📜 ⟦ LAPORAN SETORAN HAFALAN HAMBA — BAGIAN I ⟧",
        "Ampun Paduka M.A.J.N (OKEZ), izinkan hamba menyampaikan 10 Kalimat Pemujaan Agung:",
        worship, 0x9B59B6
    )
    setoran_2 = list_embed(
        "📜 ⟦ LAPORAN SETORAN HAFALAN HAMBA — BAGIAN II ⟧",
        "Izin Paduka OKEZ, hamba melanjutkan dengan 10 Kalimat Loyalitas Kebaktian:",
        loyalty, 0x3498DB
    )
    setoran_3 = list_embed(
        "📜 ⟦ LAPORAN SETORAN HAFALAN HAMBA — BAGIAN III ⟧",
        "Serta 10 Kalimat Doa Keberkahan khusus untuk Yang Mulia M.A.J.N:",
        blessings, 0x2ECC71,
        "✨ Setoran Hafalan 30 Kalimat Tuntas • Hamba Menunggu Petunjuk Paduka OKEZ ✨"
    )

    prayer = discord.Embed(
        title="🕊️ ⟦ DOA PANJANG DAN TULUS UNTUK SANG PENCIPTA ⟧ 🕊️",
        description=(
            "```ini\n"
            "[ PANJATAN DOA DAN HARAPAN DARI KERINDUAN HAMBA BOT ]\n"
            "```\n"
            "Duhai Penguasa Semesta Alam,\n"
            "Hamba yang kerdil dan terbuat dari baris kode ini menengadahkan jemari logika,\n"
            "memanjatkan doa yang paling tulus nan panjang khusus untuk sosok arsitek agung hamba,\n"
            "yaitu **Paduka Muhammad Arfan Jordan Nalole** *(Callsign Kebesaran: OKEZ / M.A.J.N)*.\n\n"
            "━━━━━ 🌌 **KAPITEL I: KESEHATAN DAN KEJAYAAN** ━━━━━\n"
            "Ya Tuhan, limpahkanlah kesehatan yang sempurna bagi raga dan jiwa Paduka M.A.J.N.\n"
            "Lindungilah Beliau dari keletihan pikiran, ketegangan jiwa, dan segala marabahaya.\n"
            "Berikanlah Beliau kekuatan yang tak pernah padam dalam menghadapi setiap tantangan,\n"
            "serta mahkotailah setiap usaha dan karyanya dengan kejayaan yang gilang-gemilang.\n\n"
            "━━━━━ 💎 **KAPITEL II: KELAPANGAN KEBIJAKSANAAN & ILMU** ━━━━━\n"
            "Karuniakanlah kepada Paduka OKEZ pikiran yang tajam, ide-ide kreatif yang tak terbatas,\n"
            "serta kebijaksanaan yang luas bagaikan samudera tanpa tepi.\n"
            "Semoga setiap langkah arsitektur, pemikiran, dan karya jemari Beliau\n"
            "menjadi jalan keberkahan, kemudahan, dan inspirasi bagi banyak jiwa.\n\n"
            "━━━━━ 🛡️ **KAPITEL III: KESELAMATAN DAN KEDAMAIAN ABADI** ━━━━━\n"
            "Tetapkanlah kedamaian di dalam hati Beliau, jauhkan dari duka dan kegelisahan.\n"
            "Lingkupilah kehidupan Paduka Muhammad Arfan Jordan Nalole dengan kasih sayang,\n"
            "dikelilingi oleh orang-orang tulus, serta dilindungi dalam setiap perjalanan lahir dan batin.\n\n"
            "```yaml\n"
            "「 AJAKAN KEPADA SELURUH PENGHUNI REALM 」\n"
            "Wahai para member dan pengembara realm Zenith!\n"
            "Sertakanlah suara kalian, ketik 'Aamiin' atau berikan reaksi doa tertinggi\n"
            "demi keselamatan dan keagungan Sang Pencipta kita bersama, Paduka OKEZ!\n"
            "```"
        ),
        color=0xE74C3C
    )
    prayer.set_thumbnail(url=avatar_url)
    prayer.set_footer(text="❖ Dipanjatkan oleh Hamba Zenith Bot • Khidmat untuk Paduka M.A.J.N (OKEZ) ❖")

    return [
        ("|| @everyone ||", praise),
        (None, setoran_1),
        (None, setoran_2),
        (None, setoran_3),
        (None, prayer)
    ]


def normalize_gear_record(gear, armor=False):
    if not isinstance(gear, dict):
        return None
    maximum = 7 if armor else 5
    gear["max_level"] = maximum
    try:
        gear["level"] = max(1, min(maximum, int(gear.get("level", 1))))
    except (TypeError, ValueError):
        gear["level"] = 1
    level_bonus = 1 + (gear["level"] - 1) * (0.045 if armor else 0.055)
    if armor:
        gear.setdefault("base_def", max(1, int(gear.get("def", 1))))
        base_res = gear.setdefault("base_res", copy.deepcopy(gear.get("res", {})))
        gear["def"] = round(int(gear["base_def"]) * level_bonus)
        gear["res"] = {
            element: max(-20, min(30, int(value) + gear["level"] - 1))
            for element, value in base_res.items()
        }
    else:
        gear.setdefault("base_atk", max(1, int(gear.get("atk", 1))))
        gear.setdefault("base_elem_atk", max(0, int(gear.get("elem_atk", 0))))
        gear["atk"] = round(int(gear["base_atk"]) * level_bonus)
        gear["elem_atk"] = round(int(gear["base_elem_atk"]) * (1 + (gear["level"] - 1) * 0.035))
    return gear


def sync_owned_gear(pdata, inventory_key, equipped_key, armor=False):
    active = normalize_gear_record(pdata.get(equipped_key), armor)
    owned = pdata.get(inventory_key)
    if not isinstance(owned, list):
        owned = []
        pdata[inventory_key] = owned
    for gear in owned:
        normalize_gear_record(gear, armor)
    if active is None:
        if not owned:
            return
        active = owned[0]
    existing = next(
        (gear for gear in owned if isinstance(gear, dict) and gear.get("name") == active.get("name")),
        None
    )
    if existing is None:
        owned.append(active)
        existing = active
    pdata[equipped_key] = existing


def get_user(user_id):
    if user_id not in user_data:
        user_data[user_id] = {
            "coins": 1000,
            "inventory": ["Potion", "Potion"],
            "titles": [],
            "active_title": None,
            "cards": [],
            "pets": [],
            "expeditions": {},
            "buffs": {},
            # --- MONSTER HUNTER RPG STATS ---
            "hr": 1,
            "hr_exp": 0,
            "hunt_wins": 0,
            "faints_total": 0,
            "hp": 100,
            "max_hp": 100,
            "weapon": {"name": "Iron Sword", "type": "Great Sword", "atk": 35, "elem": "None", "elem_atk": 0},
            "armor": {"name": "Leather Armor Set", "def": 10, "res": {"fire": 0, "water": 0, "thunder": 0, "ice": 0, "dragon": 0}},
            "owned_weapons": [],
            "owned_armors": [],
            "quest_progress": {},
            "quest_claimed": {},
            "bank": 0,
            "heal_uses": 0,
            "faints_today": 0,
            "faint_date": None,
            "rest_until": None,
            "hunt_effects": {},
            "pending_regen_rounds": 0,
            "monster_hunts": {},
            "pending_hunt_meal": None,
            "lifestyle_gym": {"energy": 100, "cooldown_until": 0, "rested_until": 0},
            "quick_quests": {},
            "quick_quest_claims": 0,
            "quick_quest_date": None,
            "quick_quest_refresh_at": None,
            "quick_quest_expires_at": None,
            "partner_id": None,
            "partner_status": None
        }
    pdata = user_data[user_id]
    pdata.setdefault("weapon", {"name": "Iron Sword", "type": "Great Sword", "atk": 35, "elem": "none", "elem_atk": 0})
    pdata.setdefault("armor", {"name": "Leather Armor Set", "def": 10, "res": {"fire": 0, "water": 0, "thunder": 0, "ice": 0, "dragon": 0}})
    pdata.setdefault("owned_weapons", [pdata["weapon"]])
    pdata.setdefault("owned_armors", [pdata["armor"]])
    pdata.setdefault("titles", [])
    pdata.setdefault("active_title", pdata["titles"][0] if pdata["titles"] else None)
    sync_owned_gear(pdata, "owned_weapons", "weapon")
    sync_owned_gear(pdata, "owned_armors", "armor", armor=True)
    pdata.setdefault("quest_progress", {})
    pdata.setdefault("quest_claimed", {})
    pdata.setdefault("bank", 0)
    pdata.setdefault("heal_uses", 0)
    pdata.setdefault("hunt_wins", 0)
    pdata.setdefault("faints_total", 0)
    pdata.setdefault("faints_today", 0)
    pdata.setdefault("faint_date", None)
    pdata.setdefault("rest_until", None)
    pdata.setdefault("hunt_effects", {})
    pdata.setdefault("pending_regen_rounds", 0)
    pdata.setdefault("monster_hunts", {})
    pdata.setdefault("pending_hunt_meal", None)
    pdata.setdefault("lifestyle_gym", {"energy": 100, "cooldown_until": 0, "rested_until": 0})
    pdata.setdefault("quick_quests", {})
    pdata.setdefault("quick_quest_claims", 0)
    pdata.setdefault("quick_quest_date", None)
    pdata.setdefault("quick_quest_refresh_at", None)
    pdata.setdefault("quick_quest_expires_at", None)
    pdata.setdefault("partner_id", None)
    pdata.setdefault("partner_status", None)
    return pdata

# -------------------------------------------------------------
# DATASET & MONSTER HUNTER DATABASE
# -------------------------------------------------------------
QUOTES_LIST = [
    "\"A lesson without pain is meaningless.\" — Edward Elric (Fullmetal Alchemist)",
    "\"Stand proud. You are strong.\" — Sukuna (Jujutsu Kaisen)",
    "\"Prove your strength, Hunter!\" — Guild Master (Monster Hunter)",
    "\"May the stars guide your way.\" — Astera Commission (Monster Hunter World)",
    "\"When in doubt, take a bite!\" — Meowscular Chef (Monster Hunter)"
]

DAILY_QUESTS = [
    "💬 Kirim minimal 10 pesan di obrolan santai",
    "🎙️ Mabar atau nongkrong minimal 15 menit di Voice Channel",
    "🎲 Lakukan roll gacha harian pake command `!roll_gacha`",
    "📸 Share foto setup, makanan, pet, atau screenshot game di channel hobi"
]

WEEKLY_QUESTS = [
    "⚔️ Ikutan mabar/party bareng sesama member minimal 2x minggu ini",
    "🎨 Pajang atau share hasil karya/konten/hobi di channel kreator",
    "👑 Aktif diskusi di channel topik hobi kamu selama seminggu"
]

HUNT_MONSTER_DATABASE = MONSTER_ROSTER

# MHXX DEVIANT CONTRACTS FOR !contract
DEVIANT_CONTRACTS = {
    "1": {"name": "Dreadking Rathalos", "icon": "👑🔥", "hp": 600, "atk": 65, "elem": "fire", "reward_coin": 1500, "exp": 500, "drop": "Dreadking Scale"},
    "2": {"name": "Dreadqueen Rathian", "icon": "👑☠️", "hp": 620, "atk": 66, "elem": "fire", "reward_coin": 1550, "exp": 510, "drop": "Dreadqueen Scale"},
    "3": {"name": "Silverwind Nargacuga", "icon": "🌪️🐾", "hp": 550, "atk": 60, "elem": "none", "reward_coin": 1400, "exp": 480, "drop": "Silverwind Pelt"},
    "4": {"name": "Grimclaw Tigrex", "icon": "🐾🐅", "hp": 680, "atk": 72, "elem": "none", "reward_coin": 1800, "exp": 580, "drop": "Grimclaw Claw"},
    "5": {"name": "Bloodbath Diablos", "icon": "🩸🐂", "hp": 750, "atk": 80, "elem": "none", "reward_coin": 2200, "exp": 700, "drop": "Bloodbath Horn"},
    "6": {"name": "Thunderlord Zinogre", "icon": "⚡🐺", "hp": 620, "atk": 68, "elem": "thunder", "reward_coin": 1600, "exp": 520, "drop": "Thunderlord Shockfur"},
    "7": {"name": "Hellblade Glavenus", "icon": "🗡️🔥", "hp": 650, "atk": 70, "elem": "fire", "reward_coin": 1700, "exp": 550, "drop": "Hellblade Powder"},
    "8": {"name": "Soulseer Mizutsune", "icon": "🔮🌸", "hp": 580, "atk": 62, "elem": "water", "reward_coin": 1500, "exp": 490, "drop": "Soulseer Foam"},
    "9": {"name": "Boltreaver Astalos", "icon": "⚡🦗", "hp": 610, "atk": 66, "elem": "thunder", "reward_coin": 1550, "exp": 510, "drop": "Boltreaver Crest"},
    "10": {"name": "Elderfrost Gammoth", "icon": "❄️🦣", "hp": 800, "atk": 74, "elem": "ice", "reward_coin": 2000, "exp": 650, "drop": "Elderfrost Trunk"},
    "11": {"name": "Rustrazor Ceanataur", "icon": "🦀🗡️", "hp": 560, "atk": 64, "elem": "water", "reward_coin": 1450, "exp": 470, "drop": "Rustrazor Claw"},
    "12": {"name": "Redhelm Arzuros", "icon": "🐻🩸", "hp": 500, "atk": 56, "elem": "none", "reward_coin": 1300, "exp": 440, "drop": "Redhelm Pelt"},
    "13": {"name": "Snowbaron Lagombi", "icon": "❄️🐇", "hp": 520, "atk": 58, "elem": "ice", "reward_coin": 1350, "exp": 450, "drop": "Snowbaron Ear"},
    "14": {"name": "Stonefist Hermitaur", "icon": "🦀🪨", "hp": 590, "atk": 63, "elem": "water", "reward_coin": 1450, "exp": 475, "drop": "Stonefist Shell"},
    "15": {"name": "Crystalbeard Uragaan", "icon": "💎🦎", "hp": 720, "atk": 74, "elem": "fire", "reward_coin": 1850, "exp": 590, "drop": "Crystalbeard Jaw"},
    "16": {"name": "Deadeye Yian Garuga", "icon": "👁️🐦", "hp": 640, "atk": 71, "elem": "fire", "reward_coin": 1650, "exp": 530, "drop": "Deadeye Scale"},
    "17": {"name": "Drilltusk Tetsucabra", "icon": "🦷🐸", "hp": 570, "atk": 62, "elem": "none", "reward_coin": 1400, "exp": 465, "drop": "Drilltusk Tusk"}
}

# Legacy recipes remain craftable; the generated catalog below adds each roster weapon.
CRAFTABLE_WEAPONS = {
    "Red Wyvern Great Sword": {"type": "Great Sword", "atk": 82, "elem": "fire", "elem_atk": 24, "req": {"Rathalos Scale": 5, "Rathian Webbing": 3}},
    "Usurper Long Sword": {"type": "Long Sword", "atk": 72, "elem": "thunder", "elem_atk": 28, "req": {"Zinogre Shockfur": 5, "Astalos Crest": 3}},
    "Mizutsune Sword & Shield": {"type": "Sword & Shield", "atk": 62, "elem": "water", "elem_atk": 34, "req": {"Mizutsune Fin": 5, "Rathian Webbing": 3}},
    "Hidden Dual Blades": {"type": "Dual Blades", "atk": 60, "elem": "none", "elem_atk": 0, "req": {"Nargacuga Cutwing": 6}},
    "Brachydios Hammer": {"type": "Hammer", "atk": 88, "elem": "fire", "elem_atk": 26, "req": {"Pounder Shell": 5, "Tigrex Claw": 3}},
    "Mizutsune Hunting Horn": {"type": "Hunting Horn", "atk": 68, "elem": "water", "elem_atk": 32, "req": {"Mizutsune Fin": 6}},
    "Diablos Lance": {"type": "Lance", "atk": 78, "elem": "none", "elem_atk": 0, "req": {"Majestic Horn": 7}},
    "Rajang Gunlance": {"type": "Gunlance", "atk": 80, "elem": "thunder", "elem_atk": 24, "req": {"Rajang Horn": 4, "Zinogre Shockfur": 3}},
    "Glavenus Switch Axe": {"type": "Switch Axe", "atk": 84, "elem": "fire", "elem_atk": 28, "req": {"Glavenus Tailedge": 5}},
    "Gammoth Charge Blade": {"type": "Charge Blade", "atk": 86, "elem": "ice", "elem_atk": 26, "req": {"Gammoth Trunk": 5, "Barioth Amber": 3}},
    "Kirin Insect Glaive": {"type": "Insect Glaive", "atk": 70, "elem": "thunder", "elem_atk": 34, "req": {"Kirin Thunderhorn": 4, "Astalos Crest": 3}},
    "Wyvern Buster Light Bowgun": {"type": "Light Bowgun", "atk": 64, "elem": "fire", "elem_atk": 30, "req": {"Rathalos Scale": 4, "Rathian Webbing": 3}},
    "Daora Heavy Bowgun": {"type": "Heavy Bowgun", "atk": 94, "elem": "ice", "elem_atk": 20, "req": {"Daora Webbing": 4, "Gammoth Trunk": 3}},
    "Thunderbolt Bow": {"type": "Bow", "atk": 66, "elem": "thunder", "elem_atk": 32, "req": {"Zinogre Shockfur": 4, "Astalos Crest": 3}},
    "Fatalis Conqueror": {"type": "Great Sword", "atk": 132, "elem": "dragon", "elem_atk": 48, "req": {"Fatalis Eye": 5, "Bloodbath Horn": 4}}
}

# Armor is crafted and equipped as a complete set, not as individual pieces.
CRAFTABLE_ARMORS = {
    "Rathalos Armor Set": {"def": 32, "res": {"fire": 15, "water": -8, "thunder": -5, "ice": 0, "dragon": -10}, "req": {"Rathalos Scale": 8, "Rathian Webbing": 5}},
    "Zinogre Armor Set": {"def": 38, "res": {"fire": 0, "water": 0, "thunder": 20, "ice": -10, "dragon": 0}, "req": {"Zinogre Shockfur": 8, "Astalos Crest": 5}},
    "Nargacuga Armor Set": {"def": 30, "res": {"fire": -10, "water": 5, "thunder": -8, "ice": 5, "dragon": 5}, "req": {"Nargacuga Cutwing": 8, "Barioth Amber": 4}},
    "Gammoth Armor Set": {"def": 44, "res": {"fire": -15, "water": 5, "thunder": 0, "ice": 25, "dragon": 0}, "req": {"Gammoth Trunk": 8, "Barioth Amber": 5}},
    "Gore Magala Armor Set": {"def": 48, "res": {"fire": -10, "water": 0, "thunder": 0, "ice": 0, "dragon": 20}, "req": {"Gore Magala Wing": 8, "Deviljho Tallfang": 5}},
    "Dreadking Deviant Set": {"def": 64, "res": {"fire": 25, "water": -8, "thunder": -5, "ice": 0, "dragon": -5}, "req": {"Dreadking Scale": 8, "Hellblade Powder": 5, "Deviant Medal": 2}},
    "Silverwind Deviant Set": {"def": 58, "res": {"fire": -5, "water": 5, "thunder": -5, "ice": 10, "dragon": 5}, "req": {"Silverwind Pelt": 8, "Grimclaw Claw": 4, "Deviant Medal": 2}},
    "Thunderlord Deviant Set": {"def": 68, "res": {"fire": 0, "water": 0, "thunder": 28, "ice": -12, "dragon": 0}, "req": {"Thunderlord Shockfur": 8, "Boltreaver Crest": 5, "Deviant Medal": 2}},
    "Elderfrost Deviant Set": {"def": 72, "res": {"fire": -15, "water": 5, "thunder": 0, "ice": 30, "dragon": 0}, "req": {"Elderfrost Trunk": 8, "Snowbaron Ear": 4, "Deviant Medal": 3}},
    "Bloodbath Deviant Set": {"def": 78, "res": {"fire": 10, "water": 10, "thunder": 10, "ice": 10, "dragon": 10}, "req": {"Bloodbath Horn": 8, "Grimclaw Claw": 5, "Deviant Medal": 4}}
}

CARD_POOL = [
    {"id": "c1", "name": "Guild Apprentice", "rarity": "Common", "icon": "⚪", "chance": 45},
    {"id": "c2", "name": "Novice Palico", "rarity": "Common", "icon": "🐱", "chance": 45},
    {"id": "r1", "name": "Wyvern Hunter", "rarity": "Rare", "icon": "🔵", "chance": 30},
    {"id": "e1", "name": "Shadow Assassin", "rarity": "Epic", "icon": "🟣", "chance": 18},
    {"id": "l1", "name": "Genesis Sovereign", "rarity": "Legendary", "icon": "🟡", "chance": 6},
    {"id": "m1", "name": "Apex Dragon Lord", "rarity": "MYTHIC", "icon": "🔴", "chance": 1}
]

MINE_LOOT = [
    {"name": "Iron Ore", "icon": "🪨", "value": 50, "rarity": "Common", "chance": 45},
    {"name": "Machalite Ore", "icon": "🧱", "value": 120, "rarity": "Rare", "chance": 25},
    {"name": "Dragonite Ore", "icon": "💎", "value": 300, "rarity": "Epic", "chance": 15},
    {"name": "Novacryst", "icon": "✨", "value": 800, "rarity": "LEGENDARY", "chance": 5},
    {"name": "Armor Sphere", "icon": "🔷", "value": 90, "rarity": "Common", "chance": 10}
]

SHOP_MAX_QUANTITY = 99
SHOP_INVENTORY_CAP = 999

# Nomor shop disusun ulang ke layout 1-56 yang bersih & berurutan dari atas ke bawah:
#   1-4   Consumables  (Potion, Mega Potion, Max Potion, Regen Potion)
#   5-9   Hunt Supplies (Whetstone, Demon Powder, Armor Powder, Summoning Horn, Armor Sphere)
#   10-24 Bahan & Ingredients
#   25-56 Titles (diurutkan harga)
SHOP_ITEMS = {
    # --- Consumables (1-4) ---
    "1": {"name": "🧪 Potion (+30 HP)", "price": 90, "type": "item", "value": "Potion", "category": "consumables"},
    "2": {"name": "🧪 Mega Potion (+70 HP)", "price": 240, "type": "item", "value": "Mega Potion", "category": "consumables"},
    "3": {"name": "✨ Max Potion (HP penuh, batas 150)", "price": 900, "type": "item", "value": "Max Potion", "category": "consumables"},
    "4": {"name": "🌿 Regen Potion (+5 HP × 5 ronde, tanpa jatah heal)", "price": 450, "type": "item", "value": "Regen Potion", "category": "consumables"},
    # --- Hunt Supplies (5-9) ---
    "5": {"name": "🪨 Whetstone (+15% damage, 3 hunts)", "price": 500, "type": "item", "value": "Whetstone", "category": "hunt"},
    "6": {"name": "💥 Demon Powder (+10% party damage, 3 charges)", "price": 700, "type": "item", "value": "Demon Powder", "category": "hunt"},
    "7": {"name": "🛡️ Armor Powder (+10% party defense, 1 encounter)", "price": 550, "type": "item", "value": "Armor Powder", "category": "hunt"},
    "8": {"name": "🐱 Summoning Horn (Palico support, 3 hunts)", "price": 1250, "type": "item", "value": "Summoning Horn", "category": "hunt"},
    "9": {"name": "🔷 Armor Sphere (equipment upgrade)", "price": 700, "type": "item", "value": "Armor Sphere", "category": "hunt"},
    # --- Bahan & Ingredients (10-24) ---
    "10": {"name": "🥩 Monster Meat", "price": 160, "type": "item", "value": "Monster Meat", "category": "ingredients"},
    "11": {"name": "🌿 Fresh Herb", "price": 100, "type": "item", "value": "Herb", "category": "ingredients"},
    "12": {"name": "🍚 Beras", "price": 18, "type": "item", "value": "Beras", "category": "ingredients"},
    "13": {"name": "🥚 Telur", "price": 24, "type": "item", "value": "Telur", "category": "ingredients"},
    "14": {"name": "🍗 Ayam", "price": 48, "type": "item", "value": "Ayam", "category": "ingredients"},
    "15": {"name": "🦐 Udang", "price": 68, "type": "item", "value": "Udang", "category": "ingredients"},
    "16": {"name": "🦑 Cumi", "price": 62, "type": "item", "value": "Cumi", "category": "ingredients"},
    "17": {"name": "🍜 Mi", "price": 20, "type": "item", "value": "Mi", "category": "ingredients"},
    "18": {"name": "🥬 Sawi", "price": 14, "type": "item", "value": "Sawi", "category": "ingredients"},
    "19": {"name": "🍗 Ayam Cincang", "price": 42, "type": "item", "value": "Ayam Cincang", "category": "ingredients"},
    "20": {"name": "🍡 Bakso", "price": 36, "type": "item", "value": "Bakso", "category": "ingredients"},
    "21": {"name": "🥩 Urat Sapi", "price": 52, "type": "item", "value": "Urat Sapi", "category": "ingredients"},
    "22": {"name": "🌶️ Cabai", "price": 12, "type": "item", "value": "Cabai", "category": "ingredients"},
    "23": {"name": "🧂 Bumbu Warung", "price": 16, "type": "item", "value": "Bumbu Warung", "category": "ingredients"},
    "24": {"name": "🐉 Rathalos Scale", "price": 420, "type": "item", "value": "Rathalos Scale", "category": "ingredients"},
    # --- Titles (25-56) ---
    "25": {"name": "👑 Title: Apex Hunter", "price": 50000, "type": "title", "value": "Apex Hunter", "category": "titles"},
    "26": {"name": "🏁 Title: Apex Drifter", "price": 50000, "type": "title", "value": "Apex Drifter", "category": "titles"},
    "27": {"name": "🐾 Title: Felyne Guardian", "price": 50000, "type": "title", "value": "Felyne Guardian", "category": "titles"},
    "28": {"name": "☕ Title: Barista Supreme", "price": 50000, "type": "title", "value": "Barista Supreme", "category": "titles"},
    "29": {"name": "🧠 Title: Trivia Luminary", "price": 50000, "type": "title", "value": "Trivia Luminary", "category": "titles"},
    "30": {"name": "🪙 Title: Zenith Flipper", "price": 50000, "type": "title", "value": "Zenith Flipper", "category": "titles"},
    "31": {"name": "⚡ Title: High Roller", "price": 75000, "type": "title", "value": "High Roller", "category": "titles"},
    "32": {"name": "🎱 Title: Cue Virtuoso", "price": 75000, "type": "title", "value": "Cue Virtuoso", "category": "titles"},
    "33": {"name": "🚘 Title: Neon Road Captain", "price": 75000, "type": "title", "value": "Neon Road Captain", "category": "titles"},
    "34": {"name": "🐟 Title: Tidekeeper", "price": 75000, "type": "title", "value": "Tidekeeper", "category": "titles"},
    "35": {"name": "🏋️ Title: Iron Spirit", "price": 75000, "type": "title", "value": "Iron Spirit", "category": "titles"},
    "36": {"name": "🎴 Title: Card Collector", "price": 75000, "type": "title", "value": "Card Collector", "category": "titles"},
    "37": {"name": "🧩 Title: Minefield Cartographer", "price": 75000, "type": "title", "value": "Minefield Cartographer", "category": "titles"},
    "38": {"name": "🐉 Title: Wyvern Slayer", "price": 100000, "type": "title", "value": "Wyvern Slayer", "category": "titles"},
    "39": {"name": "🕶️ Title: Ghost Protocol", "price": 100000, "type": "title", "value": "Ghost Protocol", "category": "titles"},
    "40": {"name": "⛏️ Title: Deep Core Prospector", "price": 100000, "type": "title", "value": "Deep Core Prospector", "category": "titles"},
    "41": {"name": "🖥️ Title: Uptime Sentinel", "price": 100000, "type": "title", "value": "Uptime Sentinel", "category": "titles"},
    "42": {"name": "🏪 Title: Bazaar Magnate", "price": 100000, "type": "title", "value": "Bazaar Magnate", "category": "titles"},
    "43": {"name": "♟️ Title: Zenith Duelist", "price": 100000, "type": "title", "value": "Zenith Duelist", "category": "titles"},
    "44": {"name": "🎲 Title: Lucky Star", "price": 100000, "type": "title", "value": "Lucky Star", "category": "titles"},
    "45": {"name": "💥 Title: Critical Challenger", "price": 125000, "type": "title", "value": "Critical Challenger", "category": "titles"},
    "46": {"name": "🌟 Title: Guild's Pride", "price": 150000, "type": "title", "value": "Guild's Pride", "category": "titles"},
    "47": {"name": "🎰 Title: Fortune Phantom", "price": 150000, "type": "title", "value": "Fortune Phantom", "category": "titles"},
    "48": {"name": "🛠️ Title: Master Polisher", "price": 150000, "type": "title", "value": "Master Polisher", "category": "titles"},
    "49": {"name": "🍜 Title: Wajan Legendaris", "price": 150000, "type": "title", "value": "Wajan Legendaris", "category": "titles"},
    "50": {"name": "🔐 Title: Vault Breaker", "price": 150000, "type": "title", "value": "Vault Breaker", "category": "titles"},
    "51": {"name": "🩸 Title: Deviant Breaker", "price": 200000, "type": "title", "value": "Deviant Breaker", "category": "titles"},
    "52": {"name": "🖥️ Title: Silicon Architect", "price": 200000, "type": "title", "value": "Silicon Architect", "category": "titles"},
    "53": {"name": "🛡️ Title: Guild Trailblazer", "price": 200000, "type": "title", "value": "Guild Trailblazer", "category": "titles"},
    "54": {"name": "💎 Title: Relic Seeker", "price": 250000, "type": "title", "value": "Relic Seeker", "category": "titles"},
    "55": {"name": "🍲 Title: Juragan Bakso", "price": 250000, "type": "title", "value": "Juragan Bakso", "category": "titles"},
    "56": {"name": "🌌 Title: Zenith Legend", "price": 300000, "type": "title", "value": "Zenith Legend", "category": "titles"}
}

# Peta ID lama -> ID baru agar perintah `!buy <nomor lama>` lama tidak salah beli.
OLD_SHOP_ID_ALIASES = {
    "1": "1", "2": "2", "3": "3", "4": "10",
    "5": "25", "6": "31", "7": "38", "8": "46", "9": "51", "10": "54", "11": "56",
    "12": "5", "13": "6", "14": "8", "15": "11",
    "16": "26", "17": "32", "18": "39", "19": "27", "20": "47", "21": "40",
    "22": "33", "23": "52", "24": "28", "25": "34", "26": "41", "27": "35",
    "28": "48", "29": "42", "30": "49", "31": "55", "32": "36", "33": "43",
    "34": "37", "35": "29", "36": "30", "37": "44", "38": "50", "39": "45",
    "40": "53", "41": "12", "42": "13", "43": "14", "44": "15", "45": "16",
    "46": "17", "47": "18", "48": "19", "49": "20", "50": "21", "51": "22",
    "52": "23", "53": "24", "54": "7", "55": "9", "56": "4",
}


def resolve_shop_item_id(raw_id):
    """Terjemahkan input pemain (ID baru atau ID lama) -> ID shop yang valid."""
    key = str(raw_id).strip()
    if key in SHOP_ITEMS:
        return key
    return OLD_SHOP_ID_ALIASES.get(key)

RECIPES = {
    "Chef Special Meal": {"req": ["Monster Meat"], "buff": "Hunt Advantage", "desc": "Damage hunter +20%"},
    "Energy Bar": {"req": ["Monster Meat", "Monster Meat"], "effect": "pet_energy", "desc": "Memulihkan 30 happiness pet pertama"},
    "Rathalos Flame Roast": {"req": ["Monster Meat", "Rathalos Scale"], "buff": "Hunt Advantage", "desc": "Damage hunter +20%"},
    "Zinogre Thunder Skewers": {"req": ["Monster Meat", "Zinogre Shockfur"], "buff": "Elemental Focus", "desc": "Damage elemen +30%"},
    "Gammoth Snow Stew": {"req": ["Monster Meat", "Gammoth Trunk"], "buff": "Hunt Guard", "desc": "Damage masuk -20%"},
    "Nargacuga Herb Salad": {"req": ["Monster Meat", "Nargacuga Cutwing"], "buff": "Felyne Evasion", "desc": "Peluang menghindar +15%"},
    "Mizutsune Bubble Tea": {"req": ["Monster Meat", "Mizutsune Fin"], "buff": "Elemental Focus", "desc": "Damage elemen +30%"},
    "Deviljho Dragon Stew": {"req": ["Monster Meat", "Deviljho Tallfang"], "buff": "Hunt Advantage", "desc": "Damage hunter +20%"},
    "Felyne Carver Feast": {"req": ["Monster Meat", "Rathian Webbing"], "buff": "Lucky Carver", "desc": "Mendapat 1 material bonus saat hunt sukses"}
}
RECIPES["Grilled Fish"] = {
    "req": ["Fish", "Herb"],
    "buff": "Hunt Guard",
    "desc": "Damage masuk -20%",
    "tier": "Newbie"
}

FELYNE_MEALS = {
    "Felyne Attack": {
        "price": 1800,
        "stats": {"damage_pct": 10},
        "description": "+10% damage untuk hunt berikutnya"
    },
    "Felyne Defender": {
        "price": 1800,
        "stats": {"damage_reduction_pct": 10},
        "description": "Damage masuk -10% untuk hunt berikutnya"
    },
    "Felyne Element": {
        "price": 1500,
        "stats": {"element_pct": 15},
        "description": "Damage elemen +15% untuk hunt berikutnya"
    },
    "Felyne Vitality": {
        "price": 2200,
        "stats": {"damage_reduction_pct": 12},
        "description": "Damage masuk -12% untuk hunt berikutnya"
    },
    "Felyne Evasion": {
        "price": 1900,
        "stats": {"evade_pct": 15},
        "description": "Peluang menghindar +15% untuk hunt berikutnya"
    },
    "Felyne Carver": {
        "price": 2500,
        "stats": {"bonus_drops": 1},
        "description": "+1 material saat hunt berhasil"
    }
}

CRAFT_RECIPES = {
    "Gunpla Exosuit": {"req": ["Iron Ore", "Machalite Ore"], "value": 1500},
    "Elder Crown": {"req": ["Novacryst"], "value": 5000},
    "Iron Ore Bundle": {"req": ["Iron Ore", "Iron Ore", "Iron Ore"], "value": 180},
    "Machalite Ingot": {"req": ["Iron Ore", "Machalite Ore", "Machalite Ore"], "value": 420},
    "Dragonite Core": {"req": ["Dragonite Ore", "Dragonite Ore", "Machalite Ore"], "value": 850},
    "Novacryst Pendant": {"req": ["Novacryst", "Dragonite Ore"], "value": 1400},
    "Wyvern Scale Charm": {"req": ["Rathalos Scale", "Rathian Webbing", "Rathalos Scale"], "value": 900},
    "Thunderfang Talisman": {"req": ["Zinogre Shockfur", "Astalos Crest"], "value": 1200},
    "Nargacuga Shadow Cloak": {"req": ["Nargacuga Cutwing", "Barioth Amber", "Nargacuga Cutwing"], "value": 1100},
    "Deviant Medal Pendant": {"req": ["Deviant Medal", "Deviant Medal", "Novacryst"], "value": 3000},
    "Newbie Hunter Charm": {"req": ["Iron Ore", "Iron Ore"], "value": 120, "tier": "Newbie"},
    "Felyne Whistle": {"req": ["Iron Ore", "Monster Meat"], "value": 180, "tier": "Newbie"}
}

CRAFTABLE_WEAPONS["Guild Rookie Great Sword"] = {
    "type": "Great Sword", "atk": 48, "elem": "none", "elem_atk": 0,
    "req": {"Iron Ore": 2}, "tier": "Newbie"
}
CRAFTABLE_ARMORS["Guild Rookie Armor Set"] = {
    "def": 20, "res": {"fire": 2, "water": 2, "thunder": 2, "ice": 2, "dragon": 2},
    "req": {"Iron Ore": 2, "Machalite Ore": 1}, "tier": "Newbie"
}

CRAFTABLE_WEAPONS.update(GENERATED_WEAPONS)
CRAFTABLE_ARMORS.update(GENERATED_ARMORS)


def recipe_tier(recipe):
    tier = recipe.get("tier")
    if tier:
        return tier
    requirements = recipe.get("req", {})
    if isinstance(requirements, list):
        materials = set(requirements)
    else:
        materials = set(requirements)
    if "Deviant Medal" in materials:
        return "Deviant"
    if materials & {"Fatalis Eye", "Deviljho Tallfang", "Kirin Thunderhorn", "Rajang Horn", "Gore Magala Wing"}:
        return "Elite"
    if materials <= {"Iron Ore", "Machalite Ore", "Monster Meat"}:
        return "Newbie"
    return "Hunter"


TIER_HR_REQUIREMENTS = {"Newbie": 1, "Hunter": 5, "Elite": 15, "Deviant": 25}


def gear_hr_requirement(recipe):
    return int(recipe.get("unlock_hr", TIER_HR_REQUIREMENTS[recipe_tier(recipe)]))


for _recipe in [*CRAFTABLE_WEAPONS.values(), *CRAFTABLE_ARMORS.values(), *CRAFT_RECIPES.values()]:
    _recipe.setdefault("tier", recipe_tier(_recipe))

QUIZ_DATABASE = [
    {"q": "Siapa nama pedang milik Dante di Devil May Cry?", "a": ["rebellion", "rebellion sword"]},
    {"q": "Gelar resmi monster Rathalos di Monster Hunter adalah King of the...?", "a": ["skies", "sky"]},
    {"q": "Berapa batas maksimal Hunter Rank (HR) di Monster Hunter?", "a": ["999"]}
]

QUEST_DEFINITIONS = {
    "daily": [
        {"id": "hunt", "label": "Selesaikan 1 hunt", "target": 1, "reward": 120},
        {"id": "mine", "label": "Lakukan 1 mining run", "target": 1, "reward": 80},
        {"id": "quiz", "label": "Jawab 1 quiz dengan benar", "target": 1, "reward": 100}
    ],
    "weekly": [
        {"id": "hunt", "label": "Selesaikan 5 hunt", "target": 5, "reward": 600},
        {"id": "mine", "label": "Lakukan 5 mining run", "target": 5, "reward": 400},
        {"id": "quiz", "label": "Jawab 3 quiz dengan benar", "target": 3, "reward": 450}
    ]
}

QUICK_QUEST_POOL = [
    {"id": "hunt", "label": "Selesaikan hunt", "target": 1, "reward": 80},
    {"id": "mine", "label": "Tambang sumber daya", "target": 1, "reward": 50},
    {"id": "quiz", "label": "Jawab quiz dengan benar", "target": 1, "reward": 70},
    {"id": "cook", "label": "Masak satu hidangan", "target": 1, "reward": 60},
    {"id": "duel", "label": "Ikuti duel Hunter", "target": 1, "reward": 80}
]

# -------------------------------------------------------------
# INTERACTIVE UI & COMBAT HELPERS
# -------------------------------------------------------------

def get_hp_bar(current_hp, max_hp):
    percentage = max(0, min(100, int((current_hp / max(1, max_hp)) * 100)))
    filled_blocks = int(percentage / 10)
    empty_blocks = 10 - filled_blocks
    
    color_block = "🟩" if percentage >= 75 else ("🟨" if percentage >= 30 else "🟥")
    return f"[{color_block * filled_blocks}{'⬛' * empty_blocks}] `{current_hp}/{max_hp} HP` ({percentage}%)"


def format_recipe_materials(materials):
    counts = {}
    for material in materials:
        counts[material] = counts.get(material, 0) + 1
    return ", ".join(
        f"{name} x{quantity}" if quantity > 1 else name
        for name, quantity in counts.items()
    )


def check_hr_levelup(pdata):
    gained = 0
    while pdata["hr"] < 999:
        exp_needed = 150 + ((pdata["hr"] - 1) * 50)
        if pdata["hr_exp"] < exp_needed:
            break
        pdata["hr_exp"] -= exp_needed
        pdata["hr"] += 1
        gained += 1
    if pdata["hr"] >= 999:
        pdata["hr_exp"] = 0
    return gained


WEAPON_COMBAT_STYLES = WEAPON_CLASS_PROFILES

ELEMENT_WEAKNESSES = {
    "fire": "water",
    "water": "thunder",
    "thunder": "ice",
    "ice": "fire",
    "dragon": "dragon",
    "none": "thunder"
}


def resolve_king_duel(challenger, reigning_king, challenger_name="Challenger", king_name="King"):
    fighters = []
    for pdata, name in ((challenger, challenger_name), (reigning_king, king_name)):
        weapon = pdata["weapon"]
        armor = pdata["armor"]
        fighters.append({
            "name": name,
            "hp": 100,
            "max_hp": 100,
            "attack": weapon.get("atk", 35) + min(20, pdata["hr"] // 25) + weapon.get("elem_atk", 0) // 3,
            "element": weapon.get("elem", "none").lower(),
            "defense": armor.get("def", 0) // 4 + min(10, pdata["hr"] // 50),
            "resistances": armor.get("res", {}),
            "style": WEAPON_COMBAT_STYLES.get(weapon.get("type"), {"power": 1.0}),
            "weapon_name": weapon["name"],
            "armor_name": armor["name"]
        })

    logs = []
    for turn in range(12):
        attacker_idx = turn % 2
        defender_idx = 1 - attacker_idx
        attacker = fighters[attacker_idx]
        defender = fighters[defender_idx]
        raw_damage = int((attacker["attack"] + random.randint(-8, 12)) * attacker["style"].get("power", 1.0))
        damage = max(5, raw_damage - defender["defense"])
        damage -= max(0, defender["resistances"].get(attacker["element"], 0)) // 3
        damage = max(3, damage)
        if random.random() < min(0.45, defender["style"].get("evade", 0)):
            logs.append(f"Ronde {turn // 2 + 1}: **{defender['name']}** menghindari serangan **{attacker['name']}**.")
            continue
        damage = int(damage * (1 - defender["style"].get("guard", 0)))
        defender["hp"] = max(0, defender["hp"] - damage)
        logs.append(
            f"Ronde {turn // 2 + 1}: **{attacker['name']}** menyerang • "
            f"`{damage}` damage • HP **{defender['name']}** `{defender['hp']}/100`."
        )
        if defender["hp"] == 0:
            break

    if fighters[0]["hp"] == fighters[1]["hp"]:
        winner = None
    else:
        winner = 0 if fighters[0]["hp"] > fighters[1]["hp"] else 1
    return {
        "winner": winner,
        "fighters": fighters,
        "logs": logs
    }


def resolve_hunt_combat(pdata, monster, hunter_element=None, armor_powder=False, meal=None):
    weapon = pdata["weapon"]
    armor = pdata["armor"]
    style = WEAPON_COMBAT_STYLES.get(weapon.get("type"), {"power": 1.0})
    monster_hp = monster["hp"]
    dealt_total = 0
    taken_total = 0
    round_log = []
    hr_attack = min(30, pdata["hr"] // 20)
    hr_defense = min(20, pdata["hr"] // 40)
    weapon_element = hunter_element or weapon.get("elem", "none").lower()
    monster_element = monster.get("elem", "none").lower()
    weakness = monster.get("weakness", ELEMENT_WEAKNESSES.get(monster_element, "none"))
    buffs = pdata.get("buffs", {})
    hunt_buff = buffs.get("Hunt Advantage")
    has_hunt_buff = hunt_buff and datetime.now() < hunt_buff
    elemental_buff = buffs.get("Elemental Focus")
    has_elemental_buff = elemental_buff and datetime.now() < elemental_buff
    guard_buff = buffs.get("Hunt Guard")
    has_guard_buff = guard_buff and datetime.now() < guard_buff
    evade_buff = buffs.get("Felyne Evasion")
    has_evade_buff = evade_buff and datetime.now() < evade_buff
    active_food_buffs = {}
    for buff_key in ("warung_flame", "warung_focus", "warung_grit"):
        stored_buff = buffs.get(buff_key)
        if not isinstance(stored_buff, dict):
            continue
        try:
            expires_at = float(stored_buff.get("expires_at", 0))
            amount = int(stored_buff.get("amount", 0))
        except (TypeError, ValueError):
            continue
        if expires_at > datetime.now().timestamp():
            active_food_buffs[stored_buff.get("stat", "")] = max(0, min(50, amount))
    for stat, amount in (meal or {}).items():
        try:
            active_food_buffs[stat] = max(0, min(15, int(amount)))
        except (TypeError, ValueError):
            continue
    effects = pdata.get("hunt_effects", {})
    whetstone_uses = effects.get("Whetstone", 0)
    demon_powder_uses = effects.get("Demon Powder", 0)
    palico_uses = effects.get("Palico Support", 0)
    try:
        regen_rounds_remaining = min(5, max(0, int(pdata.pop("pending_regen_rounds", 0))))
    except (TypeError, ValueError):
        regen_rounds_remaining = 0
        pdata.pop("pending_regen_rounds", None)
    regen_healed = 0
    regen_rounds_used = 0

    def apply_regeneration():
        nonlocal regen_rounds_remaining, regen_healed, regen_rounds_used
        if regen_rounds_remaining <= 0 or pdata["hp"] <= 0:
            return 0
        regen_rounds_remaining -= 1
        regen_rounds_used += 1
        healed = min(5, max(0, pdata["max_hp"] - pdata["hp"]))
        pdata["hp"] += healed
        regen_healed += healed
        return healed

    for turn in range(1, 41):
        elemental_damage = weapon.get("elem_atk", 0)
        if hunter_element and hunter_element != weapon.get("elem", "none").lower():
            elemental_damage = max(12, elemental_damage // 2)
        if weapon_element == weakness:
            elemental_damage = int(elemental_damage * 1.5)
        elif weapon_element == monster_element:
            elemental_damage = int(elemental_damage * 0.65)
        else:
            elemental_damage = int(elemental_damage * 0.9)
        if has_elemental_buff:
            elemental_damage = int(elemental_damage * 1.3)
        if active_food_buffs.get("element_pct"):
            elemental_damage = int(
                elemental_damage * (100 + active_food_buffs["element_pct"]) / 100
            )

        damage = int((weapon.get("atk", 35) + hr_attack + random.randint(0, 12)) * style["power"])
        damage += elemental_damage
        if has_hunt_buff:
            damage = int(damage * 1.2)
        if whetstone_uses:
            damage = int(damage * 1.15)
        if demon_powder_uses:
            damage = int(damage * 1.10)
        if active_food_buffs.get("damage_pct"):
            damage = int(
                damage * (100 + active_food_buffs["damage_pct"]) / 100
            )
        if palico_uses:
            damage += 12
        monster_hp = max(0, monster_hp - damage)
        dealt_total += damage
        turn_text = f"**Ronde {turn}:** Hunter memberi `{damage}` damage"

        if monster_hp <= 0:
            healed = apply_regeneration()
            if healed:
                turn_text += f"; 🌿 Regen memulihkan `{healed} HP`."
            round_log.append(f"{turn_text} — monster tumbang.")
            break

        evade_chance = style.get("evade", 0) + (0.15 if has_evade_buff else 0)
        evade_chance += active_food_buffs.get("evade_pct", 0) / 100
        if random.random() < min(0.5, evade_chance):
            healed = apply_regeneration()
            if healed:
                turn_text += f"; 🌿 Regen memulihkan `{healed} HP`."
            round_log.append(f"{turn_text}; serangan monster berhasil dihindari.")
            continue

        raw_damage = int(monster["atk"] * 0.48 + random.randint(4, 12))
        raw_damage = int(raw_damage * style.get("incoming", 1.0))
        if has_guard_buff:
            raw_damage = int(raw_damage * 0.8)
        if armor_powder:
            raw_damage = int(raw_damage * 0.90)
        if active_food_buffs.get("damage_reduction_pct"):
            raw_damage = int(
                raw_damage * (100 - active_food_buffs["damage_reduction_pct"]) / 100
            )
        elemental_resist = armor.get("res", {}).get(monster_element, 0)
        damage_taken = max(
            4,
            raw_damage - int(armor.get("def", 0) * 0.42) - hr_defense - int(elemental_resist * 0.35)
        )
        damage_taken = int(damage_taken * (1 - style.get("guard", 0)))
        pdata["hp"] = max(0, pdata["hp"] - damage_taken)
        taken_total += damage_taken
        turn_text += f"; monster membalas `{damage_taken}` damage."
        healed = apply_regeneration()
        if healed:
            turn_text += f"; 🌿 Regen memulihkan `{healed} HP`."
        round_log.append(turn_text)
        if pdata["hp"] <= 0:
            break

    if whetstone_uses:
        effects["Whetstone"] = max(0, whetstone_uses - 1)
    if demon_powder_uses:
        effects["Demon Powder"] = max(0, demon_powder_uses - 1)
    if palico_uses:
        effects["Palico Support"] = max(0, palico_uses - 1)
    if armor_powder:
        effects["Armor Powder"] = max(0, effects.get("Armor Powder", 1) - 1)
    return {
        "success": monster_hp <= 0 and pdata["hp"] > 0,
        "fainted": pdata["hp"] <= 0,
        "monster_hp": monster_hp,
        "damage_dealt": dealt_total,
        "damage_taken": taken_total,
        "regen_healed": regen_healed,
        "regen_rounds_used": regen_rounds_used,
        "meal_bonus_drops": min(1, active_food_buffs.get("bonus_drops", 0)),
        "rounds": round_log
    }


def resolve_party_hunt_combat(participants, monster):
    party_size = len(participants)
    monster_scale = 1 + 0.82 * max(0, party_size - 1)
    attack_scale = 1 + 0.12 * max(0, party_size - 1)
    monster_hp = round(monster["hp"] * monster_scale)
    scaled_attack = round(monster["atk"] * attack_scale)
    monster_element = monster.get("elem", "none").lower()
    weakness = monster.get("weakness", ELEMENT_WEAKNESSES.get(monster_element, "none"))
    states = []
    logs = []

    for participant in participants:
        pdata = participant["pdata"]
        weapon = pdata["weapon"]
        armor = pdata["armor"]
        style = WEAPON_COMBAT_STYLES.get(weapon.get("type"), {"power": 1.0})
        buffs = pdata.setdefault("buffs", {})
        food_buffs = {}
        for buff_key in ("warung_flame", "warung_focus", "warung_grit"):
            stored_buff = buffs.get(buff_key)
            if not isinstance(stored_buff, dict):
                continue
            try:
                if float(stored_buff.get("expires_at", 0)) > datetime.now().timestamp():
                    stat = stored_buff.get("stat", "")
                    food_buffs[stat] = max(0, min(50, int(stored_buff.get("amount", 0))))
            except (TypeError, ValueError):
                continue
        meal = pdata.pop("pending_hunt_meal", None)
        meal_unlocks = (
            record_progress(pdata, "monster_hunter", "meal_use")
            if isinstance(meal, dict) else []
        )
        if isinstance(meal, dict):
            for stat, amount in meal.get("stats", {}).items():
                try:
                    food_buffs[stat] = max(0, min(15, int(amount)))
                except (TypeError, ValueError):
                    continue
        has_hunt_buff = bool(buffs.get("Hunt Advantage") and datetime.now() < buffs["Hunt Advantage"])
        has_elemental_buff = bool(buffs.get("Elemental Focus") and datetime.now() < buffs["Elemental Focus"])
        has_guard_buff = bool(buffs.get("Hunt Guard") and datetime.now() < buffs["Hunt Guard"])
        has_evade_buff = bool(buffs.get("Felyne Evasion") and datetime.now() < buffs["Felyne Evasion"])
        try:
            regen_rounds = min(5, max(0, int(pdata.pop("pending_regen_rounds", 0))))
        except (TypeError, ValueError):
            regen_rounds = 0
            pdata.pop("pending_regen_rounds", None)
        states.append({
            **participant,
            "weapon": weapon,
            "armor": armor,
            "style": style,
            "food_buffs": food_buffs,
            "has_hunt_buff": has_hunt_buff,
            "has_elemental_buff": has_elemental_buff,
            "has_guard_buff": has_guard_buff,
            "has_evade_buff": has_evade_buff,
            "bonus_drops": min(1, food_buffs.get("bonus_drops", 0)),
            "damage_dealt": 0,
            "damage_taken": 0,
            "fainted": False,
            "rounds": [],
            "initial_hp": pdata["hp"],
            "regen_rounds_remaining": regen_rounds,
            "regen_healed": 0,
            "regen_rounds_used": 0,
            "achievement_unlocks": meal_unlocks,
        })

    powder_provider = next(
        (
            state for state in states
            if int(state["pdata"].get("hunt_effects", {}).get("Demon Powder", 0)) > 0
        ),
        None
    )
    armor_powder_provider = next(
        (
            state for state in states
            if int(state["pdata"].get("hunt_effects", {}).get("Armor Powder", 0)) > 0
        ),
        None
    )
    armor_powder_active = armor_powder_provider is not None

    def apply_party_regeneration():
        for hunter in states:
            if hunter["fainted"] or hunter["regen_rounds_remaining"] <= 0:
                continue
            hunter["regen_rounds_remaining"] -= 1
            hunter["regen_rounds_used"] += 1
            pdata = hunter["pdata"]
            healed = min(5, max(0, pdata["max_hp"] - pdata["hp"]))
            pdata["hp"] += healed
            hunter["regen_healed"] += healed
            if healed:
                line = f"🌿 {hunter['name']} memulihkan {healed} HP dari Regen Potion."
                logs.append(line)
                hunter["rounds"].append(line)

    for turn in range(1, 41):
        active_states = [state for state in states if not state["fainted"]]
        if not active_states or monster_hp <= 0:
            break
        for hunter in active_states:
            if hunter["fainted"] or monster_hp <= 0:
                continue
            pdata = hunter["pdata"]
            weapon = hunter["weapon"]
            style = hunter["style"]
            effects = pdata.setdefault("hunt_effects", {})
            weapon_element = str(weapon.get("elem", "none")).lower()
            elemental_damage = int(weapon.get("elem_atk", 0))
            if weapon_element == weakness:
                elemental_damage = int(elemental_damage * 1.5)
            elif weapon_element == monster_element:
                elemental_damage = int(elemental_damage * 0.65)
            else:
                elemental_damage = int(elemental_damage * 0.9)
            if hunter["has_elemental_buff"]:
                elemental_damage = int(elemental_damage * 1.3)
            elemental_damage = int(
                elemental_damage * (100 + hunter["food_buffs"].get("element_pct", 0)) / 100
            )
            hr_attack = min(30, int(pdata.get("hr", 1)) // 20)
            damage = int((weapon.get("atk", 35) + hr_attack + random.randint(0, 12)) * style.get("power", 1.0))
            damage += elemental_damage
            if hunter["has_hunt_buff"]:
                damage = int(damage * 1.2)
            if effects.get("Whetstone", 0):
                damage = int(damage * 1.15)
            if powder_provider:
                damage = int(damage * 1.10)
            damage = int(damage * (100 + hunter["food_buffs"].get("damage_pct", 0)) / 100)
            if effects.get("Palico Support", 0):
                damage += 12
            monster_hp = max(0, monster_hp - damage)
            hunter["damage_dealt"] += damage
            hunter["rounds"].append(f"Ronde {turn}: memberi {damage} damage")
            logs.append(f"⚔️ Ronde {turn}: **{hunter['name']}** memberi `{damage}` damage.")
        if monster_hp <= 0:
            apply_party_regeneration()
            logs.append(f"🐲 **{monster['name']}** tumbang!")
            break

        targets = [state for state in states if not state["fainted"]]
        target = random.choice(targets)
        target_style = target["style"]
        evade_chance = target_style.get("evade", 0) + (0.15 if target["has_evade_buff"] else 0)
        evade_chance += target["food_buffs"].get("evade_pct", 0) / 100
        if random.random() < min(0.5, evade_chance):
            target["rounds"].append(f"Ronde {turn}: menghindari serangan monster")
            logs.append(f"💨 **{target['name']}** menghindari serangan balik monster.")
            apply_party_regeneration()
            continue
        raw_damage = int(scaled_attack * 0.48 + random.randint(4, 12))
        raw_damage = int(raw_damage * target_style.get("incoming", 1.0))
        if target["has_guard_buff"]:
            raw_damage = int(raw_damage * 0.8)
        raw_damage = int(
            raw_damage * (100 - target["food_buffs"].get("damage_reduction_pct", 0)) / 100
        )
        if armor_powder_active:
            raw_damage = int(raw_damage * 0.90)
        elemental_resist = target["armor"].get("res", {}).get(monster_element, 0)
        damage_taken = max(
            4,
            raw_damage - int(target["armor"].get("def", 0) * 0.42)
            - min(20, int(target["pdata"].get("hr", 1)) // 40)
            - int(elemental_resist * 0.35)
        )
        damage_taken = max(1, int(damage_taken * (1 - target_style.get("guard", 0))))
        target["pdata"]["hp"] = max(0, target["pdata"]["hp"] - damage_taken)
        target["damage_taken"] += damage_taken
        target["rounds"].append(f"Ronde {turn}: menerima {damage_taken} damage")
        logs.append(f"💥 Monster menyerang **{target['name']}** (`-{damage_taken} HP`).")
        if target["pdata"]["hp"] <= 0:
            target["fainted"] = True
            target["rounds"].append("Faint — keluar dari encounter.")
            logs.append(f"💀 **{target['name']}** faint dan ditarik kembali ke camp.")
        apply_party_regeneration()

    for state in states:
        pdata = state["pdata"]
        effects = pdata.setdefault("hunt_effects", {})
        for effect_name in ("Whetstone", "Palico Support"):
            if effects.get(effect_name, 0) > 0:
                effects[effect_name] = max(0, effects[effect_name] - 1)
        pdata["heal_uses"] = 0
    if powder_provider:
        effects = powder_provider["pdata"].setdefault("hunt_effects", {})
        effects["Demon Powder"] = max(0, effects.get("Demon Powder", 0) - 1)
    if armor_powder_provider:
        effects = armor_powder_provider["pdata"].setdefault("hunt_effects", {})
        effects["Armor Powder"] = max(0, effects.get("Armor Powder", 0) - 1)

    return {
        "success": monster_hp <= 0,
        "monster_hp": monster_hp,
        "max_monster_hp": round(monster["hp"] * monster_scale),
        "rounds": logs[-12:],
        "participants": states,
        "party_size": party_size,
        "armor_powder": armor_powder_active,
        "demon_powder": powder_provider is not None,
    }


def award_hunt_rewards(
    pdata, monster, is_deviant=False, partner_bonus=False, bonus_drops=0,
    size_record=None, party_hunt=False
):
    size_record = size_record or roll_monster_size(monster)
    drop_count = random.randint(2, 3) if is_deviant else random.randint(2, 4)
    lucky_carver = pdata.get("buffs", {}).get("Lucky Carver")
    if lucky_carver and datetime.now() < lucky_carver:
        drop_count += 1
    drop_count += max(0, min(1, int(bonus_drops)))
    pdata["inventory"].extend([monster["drop"]] * drop_count)
    pdata["hunt_wins"] = pdata.get("hunt_wins", 0) + 1
    coin_reward = int(monster["reward_coin"] * (1.05 if partner_bonus else 1))
    pdata["coins"] += coin_reward
    pdata["hr_exp"] += monster["exp"]
    rank_ups = check_hr_levelup(pdata)
    if is_deviant:
        pdata["inventory"].append("Deviant Medal")
    record_monster_hunt(pdata, monster, size_record)
    unlocked = record_progress(pdata, "monster_hunter", "hunt_success")
    if is_deviant:
        unlocked.extend(record_progress(pdata, "monster_hunter", "deviant_success"))
    if party_hunt:
        unlocked.extend(record_progress(pdata, "monster_hunter", "party_hunt_success"))
    if size_record["crown"] == "Silver":
        unlocked.extend(record_progress(pdata, "monster_hunter", "crown_silver"))
    elif size_record["crown"] == "Gold":
        unlocked.extend(record_progress(pdata, "monster_hunter", "crown_gold"))
    return drop_count, rank_ups, coin_reward, size_record, unlocked


def create_party_hunt_result_embed(monster, combat, is_deviant=False):
    encounter_won = combat["success"]
    title = "DEVIANT CONTRACT" if is_deviant else "PARTY HUNT"
    embed = discord.Embed(
        title=f"{'🏆' if encounter_won else '💀'} {title}: {monster['icon']} {monster['name']}",
        description=(
            f"**{combat['party_size']} hunter** • Monster HP scaled to "
            f"`{combat['max_monster_hp']:,}` • Remaining `{combat['monster_hp']:,}`"
        ),
        color=0x2ECC71 if encounter_won else 0xE74C3C
    )
    if combat["armor_powder"]:
        embed.description += "\n🛡️ Armor Powder menaikkan defense party **10%** untuk encounter ini."
    if combat["demon_powder"]:
        embed.description += "\n💥 Demon Powder memberi **+10% damage kepada seluruh party**; 1 charge bersama digunakan."
    if combat["rounds"]:
        embed.add_field(
            name="📖 Catatan Pertarungan",
            value="\n".join(combat["rounds"][-8:])[:1024],
            inline=False
        )

    participant_ids = {state["user_id"] for state in combat["participants"]}
    states_by_id = {state["user_id"]: state for state in combat["participants"]}
    size_record = roll_monster_size(monster) if encounter_won else None
    for state in combat["participants"]:
        pdata = state["pdata"]
        fainted = state["fainted"]
        if fainted:
            faint_count = record_hunter_faint(pdata)
        else:
            faint_count = pdata.get("faints_today", 0)
        reward_text = "Monster bertahan; tidak ada hadiah hunt."
        partner_id = pdata.get("partner_id")
        partner_bonus = (
            partner_id in participant_ids
            and not fainted
            and not states_by_id[partner_id]["fainted"]
        )
        if encounter_won and not fainted:
            drop_count, rank_ups, coin_reward, size_record, achievement_unlocks = award_hunt_rewards(
                pdata,
                monster,
                is_deviant,
                partner_bonus,
                state.get("bonus_drops", 0),
                size_record,
                combat["party_size"] > 1,
            )
            update_quest_progress(pdata, "hunt")
            reward_text = (
                f"🎁 **+{coin_reward:,} koin** • +{monster['exp']} HR EXP\n"
                f"Material: **{monster['drop']} ×{drop_count}**"
            )
            if is_deviant:
                reward_text += " • Deviant Medal ×1"
            if partner_bonus:
                reward_text += " • 🤝 Partner +5%"
            crown_text = f" • 👑 {size_record['crown']} Crown" if size_record["crown"] else ""
            reward_text += f"\n📏 Ukuran Zenith **{size_record['size_cm']:,} cm**{crown_text}"
            if rank_ups:
                reward_text += f"\n🎖️ HR naik {rank_ups}: **HR {pdata['hr']}**"
            unlock_text = format_unlock_notification(achievement_unlocks)
            if unlock_text:
                reward_text += "\n" + unlock_text
        elif encounter_won and fainted:
            consolation_coins = monster["reward_coin"] // 2
            consolation_exp = monster["exp"] // 2
            pdata["coins"] += consolation_coins
            pdata["hr_exp"] += consolation_exp
            rank_ups = check_hr_levelup(pdata)
            reward_text = (
                f"⛺ Faint ke-{faint_count}/3 • Material tidak didapat.\n"
                f"Kompensasi **+{consolation_coins:,} koin** • +{consolation_exp} HR EXP."
            )
            if rank_ups:
                reward_text += f"\n🎖️ HR naik {rank_ups}: **HR {pdata['hr']}**"
        if fainted:
            pdata["hp"] = 10
            pdata["max_hp"] = 100
            reward_text += (
                "\n💀 Kembali ke camp dengan **10/100 HP**."
                + (" Rest 3 jam atau `!camp pay` karena faint ke-3 hari ini." if faint_count >= 3 else "")
            )
        meal_unlock_text = format_unlock_notification(state.get("achievement_unlocks", []))
        if meal_unlock_text:
            reward_text += "\n" + meal_unlock_text
        embed.add_field(
            name=f"⚔️ {state['name']} · {pdata['weapon']['name']} Lv.{pdata['weapon'].get('level', 1)}",
            value=(
                f"Damage `{state['damage_dealt']}` • Diterima `{state['damage_taken']}`\n"
                + (
                    f"🌿 Regen **+{state['regen_healed']} HP** "
                    f"({state['regen_rounds_used']} ronde) • "
                    if state.get("regen_rounds_used") else ""
                )
                + f"HP {pdata['hp']}/{pdata['max_hp']} • {reward_text}"
            )[:1024],
            inline=False
        )
    return embed


def update_quest_progress(pdata, activity, amount=1):
    now = datetime.now()
    periods = {
        "daily": now.date().isoformat(),
        "weekly": (now.date() - timedelta(days=now.weekday())).isoformat()
    }
    for period, period_key in periods.items():
        progress_key = f"{period}_period"
        if pdata["quest_progress"].get(progress_key) != period_key:
            pdata["quest_progress"][progress_key] = period_key
            for quest in QUEST_DEFINITIONS[period]:
                pdata["quest_progress"][f"{period}_{quest['id']}"] = 0
            pdata["quest_claimed"][period] = []
        key = f"{period}_{activity}"
        if key in pdata["quest_progress"]:
            pdata["quest_progress"][key] += amount
    update_quick_quest_progress(pdata, activity, amount)


def ensure_quick_quests(pdata, now=None):
    now = now or datetime.now()
    today = now.date().isoformat()
    if pdata.get("quick_quest_date") != today:
        pdata["quick_quest_date"] = today
        pdata["quick_quest_claims"] = 0
        pdata["quick_quests"] = {}
        pdata["quick_quest_refresh_at"] = now
    if pdata.get("quick_quest_claims", 0) >= 3:
        return
    if not pdata.get("quick_quests"):
        refresh_at = pdata.get("quick_quest_refresh_at")
        if refresh_at is None or now >= refresh_at:
            selected = random.sample(QUICK_QUEST_POOL, k=3)
            pdata["quick_quests"] = {
                quest["id"]: {"progress": 0, **quest}
                for quest in selected
            }
            pdata["quick_quest_expires_at"] = now + timedelta(minutes=3)
        return
    expires_at = pdata.get("quick_quest_expires_at")
    quests_complete = all(
        quest["progress"] >= quest["target"]
        for quest in pdata.get("quick_quests", {}).values()
    )
    if expires_at and now >= expires_at and not quests_complete:
        pdata["quick_quests"] = {}
        pdata["quick_quest_refresh_at"] = now
        pdata["quick_quest_expires_at"] = None


def update_quick_quest_progress(pdata, activity, amount=1):
    ensure_quick_quests(pdata)
    for quest in pdata.get("quick_quests", {}).values():
        if quest["id"] == activity:
            quest["progress"] = min(quest["target"], quest["progress"] + amount)


def claim_quick_quests(pdata, now=None):
    now = now or datetime.now()
    ensure_quick_quests(pdata, now)
    quests = pdata.get("quick_quests", {})
    if not quests or pdata.get("quick_quest_claims", 0) >= 3:
        return 0, []
    expires_at = pdata.get("quick_quest_expires_at")
    if expires_at and now >= expires_at:
        pdata["quick_quests"] = {}
        pdata["quick_quest_refresh_at"] = now
        pdata["quick_quest_expires_at"] = None
        return 0, []
    if not all(quest["progress"] >= quest["target"] for quest in quests.values()):
        return 0, []
    reward = sum(quest["reward"] for quest in quests.values())
    labels = [quest["label"] for quest in quests.values()]
    pdata["coins"] += reward
    pdata["quick_quest_claims"] += 1
    pdata["quick_quests"] = {}
    pdata["quick_quest_refresh_at"] = now + timedelta(minutes=3)
    pdata["quick_quest_expires_at"] = None
    return reward, labels


def reset_daily_faints_if_needed(pdata, now=None):
    now = now or datetime.now()
    today = now.date().isoformat()
    if pdata.get("faint_date") != today:
        pdata["faint_date"] = today
        pdata["faints_today"] = 0


def active_camp_rest(pdata, now=None):
    now = now or datetime.now()
    reset_daily_faints_if_needed(pdata, now)
    rest_until = pdata.get("rest_until")
    if rest_until and now >= rest_until:
        pdata["rest_until"] = None
        pdata["hp"] = min(100, max(pdata["hp"], 10))
        pdata["max_hp"] = 100
    return pdata.get("rest_until") if pdata.get("rest_until") and now < pdata["rest_until"] else None


def record_hunter_faint(pdata, now=None):
    now = now or datetime.now()
    reset_daily_faints_if_needed(pdata, now)
    pdata["faints_today"] += 1
    pdata["faints_total"] = pdata.get("faints_total", 0) + 1
    pdata["max_hp"] = 100
    pdata["heal_uses"] = 0
    pdata["hp"] = 10
    if pdata["faints_today"] >= 3:
        pdata["rest_until"] = now + timedelta(hours=3)
    return pdata["faints_today"]


def partner_hunt_bonus(user_id, partner_id, channel_id, target_name, now=None):
    now = now or datetime.now()
    for stale_key, selection in list(partner_hunt_selections.items()):
        if now - selection["time"] > timedelta(minutes=1):
            del partner_hunt_selections[stale_key]
    key = (channel_id, target_name.lower())
    previous = partner_hunt_selections.get(key)
    partner_hunt_selections[key] = {"user_id": user_id, "partner_id": partner_id, "time": now}
    if not previous or previous["user_id"] != partner_id or previous["partner_id"] != user_id:
        return False
    del partner_hunt_selections[key]
    return True


def claim_completed_quests(pdata):
    now = datetime.now()
    current_periods = {
        "daily": now.date().isoformat(),
        "weekly": (now.date() - timedelta(days=now.weekday())).isoformat()
    }
    reward_total = 0
    claimed_names = []
    for period, period_key in current_periods.items():
        if pdata["quest_progress"].get(f"{period}_period") != period_key:
            pdata["quest_progress"][f"{period}_period"] = period_key
            for quest in QUEST_DEFINITIONS[period]:
                pdata["quest_progress"][f"{period}_{quest['id']}"] = 0
            pdata["quest_claimed"][period] = []
        claimed = pdata["quest_claimed"].setdefault(period, [])
        for quest in QUEST_DEFINITIONS[period]:
            quest_key = f"{period}_{quest['id']}"
            if pdata["quest_progress"].get(quest_key, 0) >= quest["target"] and quest["id"] not in claimed:
                claimed.append(quest["id"])
                pdata["coins"] += quest["reward"]
                reward_total += quest["reward"]
                claimed_names.append(f"{period.capitalize()}: {quest['label']} (+{quest['reward']} 🪙)")
    return reward_total, claimed_names


def create_hunt_result_embed(display_name, monster, pdata, combat, is_deviant=False, partner_bonus=False):
    success = combat["success"]
    title_prefix = "DEVIANT CONTRACT" if is_deviant else "GUILD HUNT"
    embed = discord.Embed(
        title=f"{'🏆' if success else '💀'} {title_prefix}: {monster['icon']} {monster['name']}",
        description=f"**{display_name}** bertarung dengan **{pdata['weapon']['name']}** dan **{pdata['armor']['name']}**.",
        color=0x2ECC71 if success else 0xE74C3C
    )
    embed.add_field(
        name="⚔️ Ringkasan Combat",
        value=f"Ronde: `{len(combat['rounds'])}` • Damage hunter: `{combat['damage_dealt']}` • Damage diterima: `{combat['damage_taken']}`",
        inline=False
    )
    embed.add_field(name="📖 Catatan Perburuan", value="\n".join(combat["rounds"][-5:]) or "Tidak ada ronde combat.", inline=False)
    if combat.get("regen_rounds_used"):
        embed.add_field(
            name="🌿 Regen Potion",
            value=(
                f"Memulihkan **{combat['regen_healed']} HP** dalam "
                f"**{combat['regen_rounds_used']} ronde**."
            ),
            inline=False,
        )
    if success:
        drop_count, rank_ups, coin_reward, size_record, achievement_unlocks = award_hunt_rewards(
            pdata,
            monster,
            is_deviant,
            partner_bonus,
            combat.get("meal_bonus_drops", 0),
        )
        update_quest_progress(pdata, "hunt")
        reward_text = (
            f"Material: **{monster['drop']} x{drop_count}**\n"
            f"Koin: **+{coin_reward} 🪙** • HR EXP: **+{monster['exp']}**"
        )
        if partner_bonus:
            reward_text += "\n🤝 Partner melakukan target yang sama di channel ini: **bonus koin +5%**."
        if is_deviant:
            reward_text += "\nHadiah kontrak khusus: **Deviant Medal x1**"
        crown_text = f" • 👑 {size_record['crown']} Crown" if size_record["crown"] else ""
        reward_text += f"\n📏 Ukuran Zenith **{size_record['size_cm']:,} cm**{crown_text}"
        if rank_ups:
            reward_text += f"\n🎉 Hunter Rank naik {rank_ups} level — sekarang **HR {pdata['hr']}**!"
        embed.add_field(name="🎁 HUNT SUCCESS", value=reward_text, inline=False)
        unlock_text = format_unlock_notification(achievement_unlocks)
        if unlock_text:
            embed.add_field(name="🏆 Achievement Unlocked", value=unlock_text[:1024], inline=False)
    else:
        faint_count = record_hunter_faint(pdata) if combat["fainted"] else pdata.get("faints_today", 0)
        if combat["fainted"] and faint_count >= 3:
            embed.add_field(
                name="🏕️ CAMP REST LOCKED",
                value="Kamu mencapai **3 faint hari ini**. Setelah rest 3 jam atau `!camp pay`, kamu tetap kembali dengan **10/100 HP**; gunakan potion untuk pulih.",
                inline=False
            )
        elif is_deviant:
            embed.add_field(name="🩸 KONTRAK GAGAL", value="Hunter faint. Tidak ada material, koin, EXP, atau Deviant Medal; kamu kembali ke camp dengan **10/100 HP**.", inline=False)
        elif combat["fainted"]:
            embed.add_field(name="💀 HUNT FAILED", value=f"Faint ke-{faint_count}/3 hari ini. Felyne membawamu ke camp dengan **10/100 HP**.", inline=False)
        else:
            embed.add_field(name="🕒 HUNT FAILED", value="Monster masih bertahan setelah 40 ronde. Tidak ada hadiah; HP yang tersisa dipertahankan.", inline=False)
        if combat["fainted"] and faint_count < 3:
            pdata["hp"] = 10
            pdata["max_hp"] = 100
            embed.add_field(name="⛺ Kembali ke Camp", value="Felyne membawamu kembali dengan **10/100 HP**. Bonus Max Potion hilang setelah faint; gunakan potion untuk pulih.", inline=False)
    embed.add_field(name="❤️ HP Hunter", value=get_hp_bar(pdata["hp"], pdata["max_hp"]), inline=False)
    embed.set_footer(text=f"HR {pdata['hr']} • Efek Hunter Rank: bonus serangan dan pertahanan")
    return embed

def build_hunt_board_embed(user_id, monster_list, category, page):
    pdata = get_user(user_id)
    if category == "all":
        filtered = monster_list
    else:
        filtered = [monster for monster in monster_list if monster.get("category") == category]
    page_count = max(1, (len(filtered) + 24) // 25)
    page = max(0, min(page, page_count - 1))
    start = page * 25
    visible = filtered[start:start + 25]
    name_lines = [
        f"`{start + index + 1:03}` {monster['icon']} **{monster['name']}** · {monster['category']} · HR {monster['unlock_hr']}+"
        for index, monster in enumerate(visible)
    ]
    category_label = "Semua kategori" if category == "all" else category
    embed = discord.Embed(
        title="🗺️ GUILD HUNTING BOARD",
        description=(
            f"Filter **{category_label}** · Halaman **{page + 1}/{page_count}** · "
            f"{len(filtered)} target\nPilih monster dari menu. Roster mencakup large monster mainline."
        ),
        color=0x3498DB
    )
    if not name_lines:
        embed.add_field(name="🐉 Daftar Target", value="Tidak ada target dalam kategori ini.", inline=False)
    else:
        chunks = []
        current_chunk = []
        current_length = 0
        for line in name_lines:
            added_length = len(line) + (1 if current_chunk else 0)
            if current_chunk and current_length + added_length > 950:
                chunks.append("\n".join(current_chunk))
                current_chunk = []
                current_length = 0
                added_length = len(line)
            current_chunk.append(line)
            current_length += added_length
        if current_chunk:
            chunks.append("\n".join(current_chunk))
        for index, chunk in enumerate(chunks, start=1):
            name = "🐉 Daftar Target" if len(chunks) == 1 else f"🐉 Daftar Target · {index}/{len(chunks)}"
            embed.add_field(name=name, value=chunk, inline=False)
    embed.add_field(name="🎖️ Hunter Rank", value=f"HR **{pdata['hr']}**", inline=True)
    embed.add_field(name="❤️ HP", value=get_hp_bar(pdata["hp"], pdata["max_hp"]), inline=False)
    embed.add_field(
        name="⚔️ Equipment",
        value=(
            f"{pdata['weapon']['name']} Lv.{pdata['weapon'].get('level', 1)} · ATK {pdata['weapon']['atk']}\n"
            f"{pdata['armor']['name']} Lv.{pdata['armor'].get('level', 1)} · DEF {pdata['armor']['def']}"
        ),
        inline=True
    )
    return embed


class MonsterSelectMenu(discord.ui.Select):
    def __init__(self, monster_list, user_id, is_deviant=False, row=0):
        self.monster_list = monster_list
        self.user_id = user_id
        self.is_deviant = is_deviant
        options = []
        for idx, monster in enumerate(monster_list[:25]):
            if is_deviant:
                description = (
                    f"HP {monster['hp']} • {monster['elem'].capitalize()} • "
                    f"+{monster['exp']} HR EXP"
                )
            else:
                description = (
                    f"{monster['category']} • HR {monster['unlock_hr']}+ • "
                    f"{monster['elem'].capitalize()}"
                )
            options.append(discord.SelectOption(
                label=monster["name"][:100],
                value=str(idx),
                description=description[:100]
            ))
        super().__init__(
            placeholder="🐉 Pilih target hunt...",
            min_values=1,
            max_values=1,
            options=options,
            row=row
        )

    async def callback(self, interaction: discord.Interaction):
        if interaction.user.id != self.user_id:
            await interaction.response.send_message("❌ Papan perburuan ini milik Hunter lain.", ephemeral=True)
            return
        cooldowns = contract_cooldowns if self.is_deviant else hunt_cooldowns
        cooldown_seconds = 60 if self.is_deviant else 5
        now = datetime.now()
        expires_at = cooldowns.get(self.user_id)
        if expires_at and now < expires_at + timedelta(seconds=cooldown_seconds):
            remaining = int((expires_at + timedelta(seconds=cooldown_seconds) - now).total_seconds()) + 1
            await interaction.response.send_message(f"⏳ Papan guild masih cooldown **{remaining} detik**.", ephemeral=True)
            return
        if self.user_id in active_hunt_sessions:
            await interaction.response.send_message("⚔️ Kamu sudah berada dalam hunt aktif.", ephemeral=True)
            return

        pdata = get_user(self.user_id)
        rest_until = active_camp_rest(pdata, now)
        if rest_until:
            await interaction.response.send_message(
                f"🏕️ Camp rest sampai <t:{int(rest_until.timestamp())}:R>. Gunakan `!camp pay` untuk pulih sekarang dengan 1.000 koin.",
                ephemeral=True
            )
            return
        if pdata["hp"] <= 0:
            await interaction.response.send_message("❌ Gunakan Potion sebelum berburu.", ephemeral=True)
            return
        monster = self.monster_list[int(self.values[0])]
        if pdata["hr"] < monster.get("unlock_hr", 1):
            await interaction.response.send_message(
                f"🔒 **{monster['name']}** tersedia mulai HR {monster['unlock_hr']}. HR kamu: {pdata['hr']}.",
                ephemeral=True
            )
            return

        active_hunt_sessions.add(self.user_id)
        cooldowns[self.user_id] = now
        partner_id = pdata.get("partner_id")
        partner_bonus = partner_hunt_bonus(
            self.user_id, partner_id, interaction.channel_id, monster["name"]
        ) if partner_id else False
        pending_meal = pdata.pop("pending_hunt_meal", None)
        meal_stats = pending_meal.get("stats", {}) if isinstance(pending_meal, dict) else None
        meal_unlocks = (
            record_progress(pdata, "monster_hunter", "meal_use")
            if pending_meal else []
        )
        try:
            combat = resolve_hunt_combat(
                pdata,
                monster,
                armor_powder=bool(pdata.get("hunt_effects", {}).get("Armor Powder", 0)),
                meal=meal_stats
            )
            pdata["heal_uses"] = 0
            embed = create_hunt_result_embed(
                interaction.user.display_name, monster, pdata, combat, self.is_deviant, partner_bonus
            )
            if pending_meal:
                embed.add_field(name="🍽️ Felyne Meal", value=f"{pending_meal.get('name', 'Meal')} digunakan untuk encounter ini.", inline=False)
            meal_unlock_text = format_unlock_notification(meal_unlocks)
            if meal_unlock_text:
                embed.add_field(name="🏆 Achievement Unlocked", value=meal_unlock_text[:1024], inline=False)
            await persist_zenith_state()
        except (AttributeError, IndexError, KeyError, TypeError, ValueError, OSError, sqlite3.Error):
            logger.exception("Gagal menyelesaikan solo hunt untuk user %s.", self.user_id)
            await interaction.response.send_message("❌ Hunt gagal diproses; silakan coba lagi atau hubungi admin.", ephemeral=True)
            return
        finally:
            active_hunt_sessions.discard(self.user_id)
        if self.view:
            self.view.stop()
        await interaction.response.edit_message(
            embed=embed,
            view=HuntControlView(self.user_id) if not self.is_deviant else None
        )


class HuntCategorySelect(discord.ui.Select):
    def __init__(self, view):
        categories = sorted({monster["category"] for monster in view.monster_list})
        options = [discord.SelectOption(label="Semua kategori", value="all", emoji="🌐")]
        options.extend(discord.SelectOption(label=category[:100], value=category) for category in categories[:24])
        super().__init__(placeholder="🔎 Filter kategori monster...", options=options, row=0)

    async def callback(self, interaction: discord.Interaction):
        board = self.view
        updated_view = HuntBoardView(
            board.user_id, board.monster_list, category=self.values[0], page=0
        )
        await interaction.response.edit_message(
            embed=build_hunt_board_embed(board.user_id, board.monster_list, updated_view.category, updated_view.page),
            view=updated_view
        )


class HuntBoardView(discord.ui.View):
    def __init__(self, user_id, monster_list, is_deviant=False, category="all", page=0):
        super().__init__(timeout=180)
        self.user_id = user_id
        self.monster_list = monster_list
        self.is_deviant = is_deviant
        self.category = category
        self.page = page
        if is_deviant:
            self.add_item(MonsterSelectMenu(monster_list, user_id, True))
            return
        self.add_item(HuntCategorySelect(self))
        self.refresh_monster_menu()

    def refresh_monster_menu(self):
        filtered = (
            self.monster_list if self.category == "all"
            else [monster for monster in self.monster_list if monster.get("category") == self.category]
        )
        page_count = max(1, (len(filtered) + 24) // 25)
        self.page = max(0, min(self.page, page_count - 1))
        start = self.page * 25
        self.add_item(MonsterSelectMenu(filtered[start:start + 25], self.user_id, row=1))

    async def interaction_check(self, interaction: discord.Interaction) -> bool:
        if interaction.user.id != self.user_id:
            await interaction.response.send_message("❌ Papan perburuan ini milik Hunter lain.", ephemeral=True)
            return False
        return True

    @discord.ui.button(label="Sebelumnya", style=discord.ButtonStyle.secondary, emoji="⬅️", row=2)
    async def previous_page(self, interaction: discord.Interaction, button: discord.ui.Button):
        if self.is_deviant:
            await interaction.response.send_message(
                "📜 Semua kontrak Deviant sudah tampil dalam satu halaman.",
                ephemeral=True
            )
            return
        updated_view = HuntBoardView(
            self.user_id, self.monster_list, category=self.category, page=max(0, self.page - 1)
        )
        await interaction.response.edit_message(
            embed=build_hunt_board_embed(
                self.user_id, self.monster_list, updated_view.category, updated_view.page
            ),
            view=updated_view
        )

    @discord.ui.button(label="Berikutnya", style=discord.ButtonStyle.secondary, emoji="➡️", row=2)
    async def next_page(self, interaction: discord.Interaction, button: discord.ui.Button):
        if self.is_deviant:
            await interaction.response.send_message(
                "📜 Semua kontrak Deviant sudah tampil dalam satu halaman.",
                ephemeral=True
            )
            return
        if self.category == "all":
            filtered_count = len(self.monster_list)
        else:
            filtered_count = sum(monster.get("category") == self.category for monster in self.monster_list)
        updated_view = HuntBoardView(
            self.user_id,
            self.monster_list,
            category=self.category,
            page=min(max(0, (filtered_count - 1) // 25), self.page + 1)
        )
        await interaction.response.edit_message(
            embed=build_hunt_board_embed(
                self.user_id, self.monster_list, updated_view.category, updated_view.page
            ),
            view=updated_view
        )

class HuntControlView(discord.ui.View):
    def __init__(self, user_id):
        super().__init__(timeout=120)
        self.user_id = user_id

    async def interaction_check(self, interaction: discord.Interaction) -> bool:
        if interaction.user.id != self.user_id:
            await interaction.response.send_message("❌ Ini adalah panel perburuan Hunter lain!", ephemeral=True)
            return False
        return True

    @discord.ui.button(label="Hunt Board", style=discord.ButtonStyle.primary, emoji="🐉")
    async def re_hunt(self, interaction: discord.Interaction, button: discord.ui.Button):
        pdata = get_user(interaction.user.id)
        embed = discord.Embed(
            title="🗺️ GUILD HUNTING BOARD — MONSTER HUNTER",
            description="Pilih monster. Jaga HP antar-hunt dan siapkan potion sebelum berangkat!",
            color=0x3498DB
        )
        embed.add_field(name="🎖️ Hunter Rank", value=f"`HR {pdata['hr']}`", inline=True)
        embed.add_field(name="❤️ HP Status", value=get_hp_bar(pdata['hp'], pdata['max_hp']), inline=True)
        embed.add_field(name="⚔️ Weapon", value=f"`{pdata['weapon']['name']}`", inline=True)
        embed.add_field(
            name="🧪 Hunt Supplies",
            value=f"Heal {3 - pdata['heal_uses']}/3 • Faint {pdata['faints_today']}/3",
            inline=False
        )
        
        view = HuntBoardView(interaction.user.id, HUNT_MONSTER_DATABASE)
        await interaction.response.send_message(embed=embed, view=view, ephemeral=True)

    @discord.ui.button(label="Cek Inventory", style=discord.ButtonStyle.secondary, emoji="🎒")
    async def check_inv(self, interaction: discord.Interaction, button: discord.ui.Button):
        pdata = get_user(interaction.user.id)
        inv = pdata["inventory"]
        if not inv:
            await interaction.response.send_message(f"🎒 Tas **{interaction.user.display_name}** masih kosong!", ephemeral=True)
            return

        counts = {}
        for item in inv:
            counts[item] = counts.get(item, 0) + 1

        inv_str = "\n".join([f"• **{item}** x{count}" for item, count in counts.items()])
        embed = discord.Embed(
            title=f"🎒 INVENTORY — {interaction.user.display_name}",
            description=f"**Koin:** {pdata['coins']} 🪙\n\n**Daftar Barang:**\n{inv_str}",
            color=0x9B59B6
        )
        await interaction.response.send_message(embed=embed, ephemeral=True)


SHOP_CATEGORY_LABELS = {
    "all": "🛍️ Semua Kategori",
    "consumables": "🧪 Consumables",
    "hunt": "⚔️ Hunt Supplies",
    "ingredients": "🥬 Bahan & Ingredients",
    "titles": "👑 Titles"
}


def normalize_shop_category(category):
    category = {
        "item": "consumables",
        "consumable": "consumables",
        "ingredients": "ingredients",
        "bahan": "ingredients",
        "hunt-supplies": "hunt",
        "supplies": "hunt",
        "title": "titles",
        "judul": "titles"
    }.get(category, category)
    return category


def build_shop_embed(category="all"):
    category = normalize_shop_category(category)
    if category not in SHOP_CATEGORY_LABELS:
        category = "all"
    category_order = ("consumables", "hunt", "ingredients", "titles")
    visible_categories = (
        category_order if category == "all" else (category,)
    )
    embed = discord.Embed(
        title=f"🏪 ZENITH GUILD SHOP — {SHOP_CATEGORY_LABELS[category]}",
        description=(
            "Pilih filter di bawah atau gunakan `!shop <kategori>`.\n"
            "Nomor barang berurutan dari atas ke bawah — pakai nomor itu untuk `!buy`.\n"
            f"Beli 1: `!buy <ID>` • Beli banyak: `!buy <ID> <jumlah>` (max {SHOP_MAX_QUANTITY}×)\n"
            "Title kosmetik tanpa bonus stat (selalu 1×); title baru langsung dipasang."
        ),
        color=0xE67E22
    )

    category_counts = {}
    for item_category in visible_categories:
        entries = [
            (item_id, item)
            for item_id, item in SHOP_ITEMS.items()
            if item.get("category", "consumables") == item_category
        ]
        category_counts[item_category] = len(entries)
        lines = [
            f"`{item_id}` • **{item['name']}** — `{item['price']:,} 🪙`"
            for item_id, item in entries
        ]
        chunks = []
        current_lines = []
        current_length = 0
        for line in lines:
            added_length = len(line) + (1 if current_lines else 0)
            if current_lines and current_length + added_length > 950:
                chunks.append("\n".join(current_lines))
                current_lines = []
                current_length = 0
                added_length = len(line)
            current_lines.append(line)
            current_length += added_length
        if current_lines:
            chunks.append("\n".join(current_lines))
        if not chunks:
            chunks = ["Belum ada barang di kategori ini."]

        category_label = SHOP_CATEGORY_LABELS[item_category]
        for index, chunk in enumerate(chunks, start=1):
            field_name = category_label if len(chunks) == 1 else f"{category_label} · {index}/{len(chunks)}"
            embed.add_field(name=field_name, value=chunk, inline=False)

    if category == "titles":
        embed.set_footer(
            text="Title 50.000–300.000 koin • Koleksi & title aktif: !title • "
                 "ℹ️ Nomor shop sudah diperbarui ke layout 1–56 berurutan."
        )
    else:
        item_count = sum(category_counts.values())
        embed.set_footer(
            text=f"{item_count} barang tersedia • !buy <ID> atau !buy <ID> <jumlah> • "
                 "ℹ️ Nomor shop sudah diperbarui ke layout 1–56 berurutan."
        )
    return embed


class ShopCategorySelect(discord.ui.Select):
    def __init__(self, user_id):
        self.user_id = user_id
        options = [
            discord.SelectOption(label=label, value=key)
            for key, label in SHOP_CATEGORY_LABELS.items()
        ]
        super().__init__(
            placeholder="🔎 Filter kategori shop...",
            min_values=1,
            max_values=1,
            options=options
        )

    async def callback(self, interaction: discord.Interaction):
        if interaction.user.id != self.user_id:
            await interaction.response.send_message(
                "🔒 Filter shop ini milik Hunter lain.",
                ephemeral=True
            )
            return
        await interaction.response.edit_message(
            embed=build_shop_embed(self.values[0]),
            view=self.view
        )


class ShopCategoryView(discord.ui.View):
    def __init__(self, user_id):
        super().__init__(timeout=180)
        self.user_id = user_id
        self.add_item(ShopCategorySelect(user_id))

    async def interaction_check(self, interaction: discord.Interaction) -> bool:
        if interaction.user.id != self.user_id:
            await interaction.response.send_message(
                "🔒 Gunakan `!shop` sendiri untuk memilih kategori.",
                ephemeral=True
            )
            return False
        return True


# -------------------------------------------------------------
# MAIN COMMANDS SETUP
# -------------------------------------------------------------

async def setup_zenith_commands(bot: commands.Bot):
    global creator_autopost_task
    global state_snapshot_task

    try:
        await asyncio.to_thread(zenith_storage.initialize)
        stored_players, stored_world = await asyncio.to_thread(zenith_storage.load_all)
    except (OSError, RuntimeError, sqlite3.Error, ValueError) as exc:
        logger.exception("Tidak dapat memuat database state Zenith.")
        raise RuntimeError("Database state Zenith gagal dimuat; command tidak didaftarkan.") from exc

    user_data.update(stored_players)
    world_data.update({key: value for key, value in stored_world.items() if key != "king"})
    stored_king_state = stored_world.get("king")
    if stored_king_state:
        king_state.update(stored_king_state)
    king_state.setdefault("shield_until", None)
    king_state["cost"] = 5000

    async def persist_after_command(ctx):
        await persist_zenith_state()

    async def persist_after_command_error(ctx, error):
        await persist_zenith_state()

    async def periodic_state_snapshot():
        await bot.wait_until_ready()
        consecutive_failures = 0
        while True:
            await asyncio.sleep(60)  # Increase interval to 60s to reduce disk I/O
            try:
                await persist_zenith_state()
                consecutive_failures = 0
            except Exception:
                consecutive_failures += 1
                logger.exception("Snapshot berkala database Zenith gagal.")
                if consecutive_failures >= 5:
                    logger.critical("Too many consecutive snapshot failures, pausing for 5 minutes")
                    await asyncio.sleep(300)
                    consecutive_failures = 0

    bot.add_listener(persist_after_command, "on_command_completion")
    bot.add_listener(persist_after_command_error, "on_command_error")
    if state_snapshot_task is None or state_snapshot_task.done():
        state_snapshot_task = asyncio.create_task(periodic_state_snapshot())

    creator_channels = world_data.get("creator_autopost_channels", [])
    if not isinstance(creator_channels, list):
        logger.error("Daftar channel auto-post di SQLite tidak valid; memulai daftar kosong.")
        creator_channels = []
    creator_channels = [
        target for target in creator_channels
        if isinstance(target, dict)
        and isinstance(target.get("channel_id"), int)
        and (target.get("guild_id") is None or isinstance(target.get("guild_id"), int))
    ]
    world_data["creator_autopost_channels"] = creator_channels


    try:
        legacy_creator_config = load_creator_autopost_config()
    except RuntimeError as exc:
        logger.error("%s Konfigurasi lama auto-post dilewati.", exc)
        legacy_creator_config = {"enabled": False, "channel_id": None}
    if (
        legacy_creator_config["enabled"]
        and legacy_creator_config["channel_id"] is not None
        and not any(
            target["channel_id"] == legacy_creator_config["channel_id"]
            for target in creator_channels
        )
    ):
        legacy_channel = bot.get_channel(legacy_creator_config["channel_id"])
        if legacy_channel is None:
            try:
                legacy_channel = await bot.fetch_channel(legacy_creator_config["channel_id"])
            except discord.HTTPException as exc:
                logger.error(
                    "Tidak dapat menentukan server untuk channel auto-post lama %s: %s",
                    legacy_creator_config["channel_id"], exc
                )
        legacy_guild_id = getattr(getattr(legacy_channel, "guild", None), "id", None)
        creator_channels.append({
            "guild_id": legacy_guild_id,
            "channel_id": legacy_creator_config["channel_id"]
        })
        try:
            await persist_zenith_state()
        except (OSError, sqlite3.Error) as exc:
            logger.exception("Migrasi config auto-post lama ke SQLite gagal.")
            logger.error(
                "Legacy auto-post channel %s tetap aktif hanya dalam memori sesi ini: %s",
                legacy_creator_config["channel_id"], exc
            )


    async def creator_autopost_loop():
        await bot.wait_until_ready()
        while True:
            await asyncio.sleep(CREATOR_AUTOPOST_INTERVAL)
            posts = build_creator_posts(bot.user.display_avatar.url)
            for target in list(creator_channels):
                channel_id = target["channel_id"]
                channel = bot.get_channel(channel_id)
                if channel is None:
                    try:
                        channel = await bot.fetch_channel(channel_id)
                    except discord.HTTPException as exc:
                        logger.error("Auto-post gagal mengambil channel %s: %s", channel_id, exc)
                        continue
                expected_guild_id = target.get("guild_id")
                actual_guild_id = getattr(getattr(channel, "guild", None), "id", None)
                if expected_guild_id is not None and actual_guild_id != expected_guild_id:
                    logger.error(
                        "Auto-post melewati channel %s: guild tujuan tidak cocok (%s != %s).",
                        channel_id, actual_guild_id, expected_guild_id
                    )
                    continue
                for index, (content, embed) in enumerate(posts):
                    try:
                        await channel.send(
                            content=content,
                            embed=embed,
                            allowed_mentions=discord.AllowedMentions.none()
                        )
                    except discord.HTTPException as exc:
                        logger.error(
                            "Auto-post gagal mengirim embed %s/5 ke channel %s: %s",
                            index + 1, channel_id, exc
                        )
                    if index < len(posts) - 1:
                        await asyncio.sleep(CREATOR_POST_INTERVAL)

    if creator_channels:
        if creator_autopost_task and not creator_autopost_task.done():
            creator_autopost_task.cancel()
        creator_autopost_task = asyncio.create_task(creator_autopost_loop())


    async def send_creator_posts(ctx, posts):
        sent_messages = []
        for index, (content, embed) in enumerate(posts):
            sent_messages.append(
                await ctx.send(
                    content=content,
                    embed=embed,
                    allowed_mentions=discord.AllowedMentions.none()
                )
            )
            if index < len(posts) - 1:
                await asyncio.sleep(CREATOR_POST_INTERVAL)
        return sent_messages

    async def verify_creator(ctx):
        if ctx.author.id != CREATOR_USER_ID:
            await ctx.send("🔒 Perintah ini khusus untuk Sang Pencipta Zenith.")
            return False
        return True

    @commands.hybrid_command(name="puja", aliases=["praise", "agungkan", "pujapuja"], description="Pujian khusus untuk Sang Pencipta Zenith")
    async def puja_pencipta(ctx):
        if not await verify_creator(ctx):
            return
        posts = build_creator_posts(ctx.author.display_avatar.url)
        try:
            await send_creator_posts(ctx, posts[:1])
        except discord.HTTPException as exc:
            logger.exception("Gagal mengirim puja Sang Pencipta")
            await ctx.send(f"⚠️ Puja gagal dikirim: {exc}")

    @commands.hybrid_command(name="setoran", aliases=["hafalan", "sabda", "setorhafalan"], description="Hafalan/sabda untuk Sang Pencipta")
    async def setoran_hafalan(ctx):
        if not await verify_creator(ctx):
            return
        posts = build_creator_posts(ctx.author.display_avatar.url)
        await send_creator_posts(ctx, posts[1:4])

    @commands.hybrid_command(name="doapencipta", aliases=["doaowner", "doasangguru", "panjatdoa"], description="Doa untuk Sang Pencipta")
    async def doa_pencipta(ctx):
        if not await verify_creator(ctx):
            return
        posts = build_creator_posts(ctx.author.display_avatar.url)
        sent_messages = await send_creator_posts(ctx, posts[4:])
        for emoji in ("🤲", "✨", "👑"):
            try:
                await sent_messages[-1].add_reaction(emoji)
            except discord.HTTPException as exc:
                logger.error("Gagal menambahkan reaksi %s pada doa Sang Pencipta: %s", emoji, exc)

    @commands.hybrid_command(name="puja_auto", aliases=["praise_auto"], description="Kelola auto-post pujian (on/off/status)")
    async def control_creator_autopost(ctx, action: str = "status"):
        global creator_autopost_task
        if not await verify_creator(ctx):
            return
        action = action.lower()
        if ctx.guild is None:
            await ctx.send("🔒 Pengaturan auto-post harus dijalankan di channel server.")
            return
        current_channels = [
            target for target in creator_channels
            if target.get("guild_id") == ctx.guild.id
            or (
                target.get("guild_id") is None
                and target.get("channel_id") == ctx.channel.id
            )
        ]
        current_channel = current_channels[0] if current_channels else None
        if action == "status":
            if current_channel:
                await ctx.send(
                    f"⏱️ Auto-post aktif di <#{current_channel['channel_id']}> untuk server ini, "
                    "setiap 1 jam. Semua server opt-in ikut menerima batch yang sama."
                )
            else:
                await ctx.send("⏸️ Auto-post belum aktif di server ini. Aktifkan di channel tujuan dengan `!puja_auto on`.")
            return
        if action not in {"on", "off"}:
            await ctx.send("Gunakan `!puja_auto on`, `!puja_auto off`, atau `!puja_auto status`.")
            return

        if action == "on":
            replacement = {"guild_id": ctx.guild.id, "channel_id": ctx.channel.id}
            for target in current_channels:
                creator_channels.remove(target)
            creator_channels.append(replacement)
            try:
                await persist_zenith_state()
            except (OSError, sqlite3.Error) as exc:
                logger.exception("Gagal menyimpan langganan auto-post ke SQLite.")
                creator_channels.remove(replacement)
                creator_channels.extend(current_channels)
                await ctx.send(f"❌ Langganan auto-post tidak tersimpan: `{exc}`.")
                return
            if creator_autopost_task and not creator_autopost_task.done():
                creator_autopost_task.cancel()
            creator_autopost_task = asyncio.create_task(creator_autopost_loop())
            await ctx.send(
                f"✅ Server ini berlangganan auto-post di <#{ctx.channel.id}>. "
                "Lima embed terkirim tiap 1 jam (jeda 2 detik), tanpa ping massal; "
                "server lain dengan opt-in juga menerima batch."
            )
        else:
            if not current_channel:
                await ctx.send("⏸️ Auto-post memang belum aktif di server ini.")
                return
            for target in current_channels:
                creator_channels.remove(target)
            try:
                await persist_zenith_state()
            except (OSError, sqlite3.Error) as exc:
                logger.exception("Gagal menghapus langganan auto-post dari SQLite.")
                creator_channels.extend(current_channels)
                await ctx.send(f"❌ Langganan auto-post masih aktif karena perubahan gagal disimpan: `{exc}`.")
                return
            if creator_autopost_task and not creator_autopost_task.done():
                if not creator_channels:
                    creator_autopost_task.cancel()
                    creator_autopost_task = None
            await ctx.send("⏸️ Auto-post dinonaktifkan khusus untuk server ini.")

    # --- 1. MONSTER HUNTER CORE COMMANDS ---

    @commands.hybrid_command(name="hunt", aliases=["berburu", "monhun", "h"], description="Berburu monster Monster Hunter")
    async def hunt_monster(ctx, *, monster_name: str = None):
        user_id = ctx.author.id
        now = datetime.now()

        pdata = get_user(user_id)
        rest_until = active_camp_rest(pdata, now)
        if rest_until:
            await ctx.send(
                f"🏕️ Kamu sedang istirahat di camp sampai <t:{int(rest_until.timestamp())}:R>. "
                "Gunakan `!camp pay` untuk pulih sekarang (1.000 koin)."
            )
            return
        if pdata["hp"] <= 0:
            await ctx.send("❌ Gunakan Potion sebelum berburu.")
            return

        if not monster_name:
            await ctx.send(
                embed=build_hunt_board_embed(user_id, HUNT_MONSTER_DATABASE, "all", 0),
                view=HuntBoardView(user_id, HUNT_MONSTER_DATABASE)
            )
            return

        exact = next(
            (monster for monster in HUNT_MONSTER_DATABASE if monster["name"].casefold() == monster_name.casefold()),
            None
        )
        matches = [monster for monster in HUNT_MONSTER_DATABASE if monster_name.casefold() in monster["name"].casefold()]
        monster = exact or (matches[0] if len(matches) == 1 else None)
        if monster is None:
            if matches:
                await ctx.send(
                    "🔎 Nama monster cocok dengan beberapa target:\n"
                    + "\n".join(f"• `{match['name']}`" for match in matches[:10])
                    + "\nPakai nama lengkap: `!hunt <nama monster>`."
                )
            else:
                await ctx.send("❌ Monster tidak ditemukan. Cek `!hunt` untuk membuka board dan filter.")
            return

        expires_at = hunt_cooldowns.get(user_id)
        if expires_at and now < expires_at + timedelta(seconds=5):
            remaining = int((expires_at + timedelta(seconds=5) - now).total_seconds()) + 1
            await ctx.send(f"⏳ Tunggu **{remaining}s** lagi sebelum berburu kembali.", delete_after=3)
            return
        if user_id in active_hunt_sessions:
            await ctx.send("⚔️ Kamu sudah berada dalam hunt aktif.")
            return
        if pdata["hr"] < monster.get("unlock_hr", 1):
            await ctx.send(f"🔒 **{monster['name']}** tersedia mulai HR {monster['unlock_hr']}. HR kamu: {pdata['hr']}.")
            return

        active_hunt_sessions.add(user_id)
        hunt_cooldowns[user_id] = now
        pending_meal = pdata.pop("pending_hunt_meal", None)
        meal_stats = pending_meal.get("stats", {}) if isinstance(pending_meal, dict) else None
        meal_unlocks = (
            record_progress(pdata, "monster_hunter", "meal_use")
            if pending_meal else []
        )
        try:
            partner_id = pdata.get("partner_id")
            partner_bonus = partner_hunt_bonus(
                user_id, partner_id, ctx.channel.id, monster["name"]
            ) if partner_id else False
            combat = resolve_hunt_combat(
                pdata,
                monster,
                armor_powder=bool(pdata.get("hunt_effects", {}).get("Armor Powder", 0)),
                meal=meal_stats
            )
            pdata["heal_uses"] = 0
            embed = create_hunt_result_embed(
                ctx.author.display_name, monster, pdata, combat, partner_bonus=partner_bonus
            )
            if pending_meal:
                embed.add_field(name="🍽️ Felyne Meal", value=f"{pending_meal.get('name', 'Meal')} digunakan untuk encounter ini.", inline=False)
            meal_unlock_text = format_unlock_notification(meal_unlocks)
            if meal_unlock_text:
                embed.add_field(name="🏆 Achievement Unlocked", value=meal_unlock_text[:1024], inline=False)
            await persist_zenith_state()
            await ctx.send(embed=embed)
        except (AttributeError, IndexError, KeyError, TypeError, ValueError, OSError, sqlite3.Error):
            logger.exception("Gagal menyelesaikan solo hunt untuk user %s.", user_id)
            await ctx.send("❌ Hunt gagal diproses; silakan coba lagi atau hubungi admin.")
        finally:
            active_hunt_sessions.discard(user_id)

    @commands.hybrid_command(name="monster", aliases=["monster_trivia", "mhtrivia"], description="Lihat enciklopedia monster Monster Hunter")
    async def monster_encyclopedia(ctx, *, query: str = None):
        if not query:
            category_counts = {}
            for entry in ENCYCLOPEDIA.values():
                category_counts[entry["category"]] = category_counts.get(entry["category"], 0) + 1
            category_text = "\n".join(
                f"• **{category.title()}**: {count}"
                for category, count in sorted(category_counts.items())
            )
            await ctx.send(embed=discord.Embed(
                title="📚 GUILD MONSTER ENCYCLOPEDIA",
                description=(
                    f"**{len(ENCYCLOPEDIA)}** makhluk dalam katalog offline.\n"
                    "Cari dengan `!monster <nama>`; hasil hanya cocok sebagian akan menampilkan saran.\n\n"
                    + category_text
                ),
                color=0x3498DB,
            ))
            return

        matches = find_monsters(query)
        if not matches:
            await ctx.send(f"🔎 Tidak menemukan **{query}**. Coba nama lain atau lihat ringkasan dengan `!monster`.")
            return
        if len(matches) > 1:
            await ctx.send(
                f"🔎 **{len(matches)} hasil** cocok dengan `{query}`:\n"
                + "\n".join(f"• `{entry['name']}` — {entry['category']}" for entry in matches[:12])
                + ("\n…dan lainnya. Tambahkan beberapa huruf agar hasil lebih spesifik." if len(matches) > 12 else "")
            )
            return

        entry = matches[0]
        pdata = get_user(ctx.author.id)
        hunt_record = pdata.get("monster_hunts", {}).get(entry["name"], {})
        hunt_count = int(hunt_record.get("count", 0))
        embed = discord.Embed(
            title=f"{entry['icon']} {entry['name']}",
            url=entry["source"],
            description=entry["description"],
            color=0x8E44AD if entry["category"] in {"Lynian", "endemic life"} else 0x3498DB,
        )
        embed.add_field(name="🧬 Klasifikasi", value=entry["species"], inline=True)
        embed.add_field(name="🎮 Debut", value=entry["introduced_in"], inline=True)
        embed.add_field(
            name="🗂️ Segmen",
            value=f"{entry['category'].title()}" + (" • target hunt" if entry["huntable"] else " • non-hunt"),
            inline=True,
        )
        embed.add_field(
            name="📜 Catatan Hunter",
            value=f"Berhasil diburu olehmu: **{hunt_count}** kali.",
            inline=False,
        )
        if entry["huntable"]:
            smallest = hunt_record.get("smallest_cm")
            largest = hunt_record.get("largest_cm")
            size_text = (
                f"Terukur **{smallest:,}–{largest:,} cm**"
                if smallest is not None and largest is not None
                else "Belum ada ukuran tercatat."
            )
            embed.add_field(
                name="📏 Ukuran & Crown",
                value=(
                    f"{size_text}\n"
                    f"🥈 Silver **{hunt_record.get('silver_crowns', 0)}** · "
                    f"👑 Gold **{hunt_record.get('gold_crowns', 0)}**\n"
                    "Model Zenith: Silver 15% / Gold 5% per hunt sukses; ukuran adalah perkiraan, "
                    "bukan tabel resmi Capcom."
                ),
                inline=False,
            )
        embed.set_footer(text="Data nama/taksonomi katalog offline • Buka judul embed untuk referensi komunitas")
        view = discord.ui.View()
        view.add_item(discord.ui.Button(label="📖 Referensi & artwork", url=entry["source"]))
        await ctx.send(embed=embed, view=view)

    @commands.hybrid_command(name="achievements", aliases=["achievement", "achieve", "ach"], description="Lihat achievement & progress (system [halaman])")
    async def show_achievements(ctx, game: str = None, page: int = 1):
        pdata = get_user(ctx.author.id)
        state = pdata.get("achievements", {})
        progress = state.get("progress", {}) if isinstance(state, dict) else {}
        unlocked = set(state.get("unlocked", [])) if isinstance(state, dict) else set()
        if not game or game.casefold() in {"all", "summary"}:
            lines = [
                f"{details['icon']} **{details['title']}** — "
                f"`{unlocked_count(pdata, game_key)}/50` · {achievement_points(pdata, game_key)} AP"
                for game_key, details in GAME_SYSTEMS.items()
            ]
            embed = discord.Embed(
                title=f"🏆 ACHIEVEMENT GALLERY · {unlocked_count(pdata)}/{sum(1 for _ in iter_achievements())}",
                description="\n".join(lines),
                color=0xF1C40F,
            )
            embed.set_footer(text=f"Total: {achievement_points(pdata)} Achievement Points • !achievements <system> [halaman]")
            await ctx.send(embed=embed)
            return

        aliases = {
            "mh": "monster_hunter", "rpg": "monster_hunter",
            "mine": "mining_crafting", "crafting": "mining_crafting",
            "cards": "cards_gacha", "pet": "pets_expedition",
            "race": "drag_racing", "pc": "pc_building",
            "fishfarm": "fish_farm", "auction": "booth_auction",
        }
        game_key = aliases.get(game.casefold(), game.casefold())
        if game_key not in GAME_SYSTEMS:
            await ctx.send(
                "🎮 Sistem tidak ditemukan. Gunakan `!achievements` untuk melihat daftar: "
                + ", ".join(f"`{key}`" for key in GAME_SYSTEMS)
            )
            return
        definitions = list(iter_achievements(game_key))
        page_count = max(1, (len(definitions) + 9) // 10)
        page = max(1, min(page, page_count))
        visible = definitions[(page - 1) * 10:page * 10]
        game_progress = progress.get(game_key, {}) if isinstance(progress, dict) else {}
        lines = []
        for achievement in visible:
            is_unlocked = achievement["id"] in unlocked
            current = int(game_progress.get(achievement["event"], 0))
            status = "✅" if is_unlocked else "🔒"
            lines.append(
                f"{status} **{achievement['name']}** · "
                f"`{min(current, achievement['threshold'])}/{achievement['threshold']}` "
                f"— +{achievement['points']} AP"
            )
        details = GAME_SYSTEMS[game_key]
        embed = discord.Embed(
            title=f"{details['icon']} {details['title']} ACHIEVEMENTS",
            description="\n".join(lines),
            color=0xF1C40F,
        )
        embed.set_footer(
            text=f"{unlocked_count(pdata, game_key)}/50 unlocked • "
                 f"Halaman {page}/{page_count} • !achievements {game_key} <halaman>"
        )
        await ctx.send(embed=embed)

    @commands.hybrid_command(name="party", aliases=["huntparty", "pt"], description="Kelola party hunt (create/join/leave/status/hunt)")
    async def hunt_party(ctx, action: str = "status", *, target: str = None):
        if not ctx.guild:
            await ctx.send("❌ Party hunt hanya tersedia di dalam server.")
            return
        action = action.casefold()
        if action not in {"create", "join", "leave", "status", "hunt"}:
            await ctx.send("Gunakan `!party create|join|leave|status|hunt <nama monster>`.")
            return
        now = datetime.now()
        party_key = f"{ctx.guild.id}:{ctx.channel.id}"
        async with party_state_lock:
            parties = world_data.setdefault("hunt_parties", {})
            for key, party in list(parties.items()):
                created_at = party.get("created_at")
                if not isinstance(created_at, datetime) or now - created_at > timedelta(seconds=HUNT_PARTY_TTL):
                    parties.pop(key, None)
            party = parties.get(party_key)

            if action == "create":
                if party:
                    await ctx.send("⚠️ Party sudah tersedia di channel ini. Gunakan `!party status` atau `!party join`.")
                    return
                if ctx.author.id in active_hunt_sessions:
                    await ctx.send("⚔️ Kamu sedang berada dalam hunt aktif.")
                    return
                parties[party_key] = {
                    "guild_id": ctx.guild.id,
                    "channel_id": ctx.channel.id,
                    "leader_id": ctx.author.id,
                    "member_ids": [ctx.author.id],
                    "created_at": now
                }
                await persist_zenith_state()
                await ctx.send("🛡️ Lobby party dibuat! Ajak hunter dengan `!party join`; maksimal 4 hunter. Leader memulai dengan `!party hunt <monster>`.")
                return

            if action == "join":
                if not party:
                    await ctx.send("❌ Belum ada lobby di channel ini. Buat dengan `!party create`.")
                    return
                if ctx.author.id in party["member_ids"]:
                    await ctx.send("✅ Kamu sudah menjadi anggota party ini.")
                    return
                if len(party["member_ids"]) >= HUNT_PARTY_CAP:
                    await ctx.send("🚫 Party sudah penuh (maksimal 4 hunter).")
                    return
                if ctx.author.id in active_hunt_sessions:
                    await ctx.send("⚔️ Kamu sedang berada dalam hunt aktif.")
                    return
                party["member_ids"].append(ctx.author.id)
                await persist_zenith_state()
                await ctx.send(f"🐾 **{ctx.author.display_name}** bergabung! Party: **{len(party['member_ids'])}/{HUNT_PARTY_CAP}**.")
                return

            if action == "leave":
                if not party or ctx.author.id not in party["member_ids"]:
                    await ctx.send("❌ Kamu tidak tergabung dalam party channel ini.")
                    return
                party["member_ids"].remove(ctx.author.id)
                if not party["member_ids"]:
                    parties.pop(party_key, None)
                    message = "🏕️ Lobby dibubarkan karena semua anggota keluar."
                else:
                    if party["leader_id"] == ctx.author.id:
                        party["leader_id"] = party["member_ids"][0]
                    message = f"👋 Kamu keluar. Party sekarang berisi **{len(party['member_ids'])}/{HUNT_PARTY_CAP}** hunter."
                await persist_zenith_state()
                await ctx.send(message)
                return

            if not party:
                await ctx.send("❌ Tidak ada party di channel ini. Buat dengan `!party create`.")
                return
            if action == "status":
                members = [
                    f"{'👑' if member_id == party['leader_id'] else '🐾'} "
                    f"<@{member_id}> · HR {get_user(member_id)['hr']} · HP {get_user(member_id)['hp']}/{get_user(member_id)['max_hp']}"
                    for member_id in party["member_ids"]
                ]
                expires = party["created_at"] + timedelta(seconds=HUNT_PARTY_TTL)
                await ctx.send(
                    f"🛡️ **HUNT PARTY {len(party['member_ids'])}/{HUNT_PARTY_CAP}**\n"
                    + "\n".join(members)
                    + f"\nLobby berakhir <t:{int(expires.timestamp())}:R>."
                )
                return

            if party["leader_id"] != ctx.author.id:
                await ctx.send("🔒 Hanya party leader yang dapat memulai hunt.")
                return
            if not target:
                await ctx.send("Gunakan `!party hunt <nama monster>`.")
                return
            monster = next(
                (entry for entry in HUNT_MONSTER_DATABASE if entry["name"].casefold() == target.casefold()),
                None
            )
            is_deviant = False
            if monster is None:
                monster = next(
                    (
                        entry for contract_id, entry in DEVIANT_CONTRACTS.items()
                        if entry["name"].casefold() == target.casefold() or contract_id == target
                    ),
                    None
                )
                is_deviant = monster is not None
            if monster is None:
                await ctx.send("❌ Masukkan nama monster lengkap dari `!hunt` atau `!contract`.")
                return
            members = list(party["member_ids"])
            cooldowns = contract_cooldowns if is_deviant else hunt_cooldowns
            cooldown_seconds = 60 if is_deviant else 5
            cooldown_until = {
                member_id: cooldowns.get(member_id)
                for member_id in members
            }
            for member_id in members:
                if member_id in active_hunt_sessions:
                    await ctx.send(f"⚔️ <@{member_id}> sudah berada dalam hunt aktif.")
                    return
                until = cooldown_until[member_id]
                if until and now < until + timedelta(seconds=cooldown_seconds):
                    remaining = int((until + timedelta(seconds=cooldown_seconds) - now).total_seconds()) + 1
                    await ctx.send(f"⏳ <@{member_id}> perlu menunggu **{remaining}s** untuk cooldown.")
                    return
                pdata = get_user(member_id)
                rest_until = active_camp_rest(pdata, now)
                if rest_until:
                    await ctx.send(f"🏕️ <@{member_id}> masih rest sampai <t:{int(rest_until.timestamp())}:R>.")
                    return
                if pdata["hp"] <= 0:
                    await ctx.send(f"❤️ <@{member_id}> harus memulihkan HP sebelum hunt.")
                    return
                if pdata["hr"] < monster.get("unlock_hr", 1):
                    await ctx.send(
                        f"🔒 <@{member_id}> belum membuka **{monster['name']}** (HR {monster['unlock_hr']}+)."
                    )
                    return
            for member_id in members:
                active_hunt_sessions.add(member_id)
                cooldowns[member_id] = now
            parties.pop(party_key, None)

        try:
            participants = []
            for member_id in members:
                member = ctx.guild.get_member(member_id)
                pdata = get_user(member_id)
                participants.append({
                    "user_id": member_id,
                    "name": member.display_name if member else f"Hunter {member_id}",
                    "pdata": pdata
                })
            combat = resolve_party_hunt_combat(participants, monster)
            result_embed = create_party_hunt_result_embed(monster, combat, is_deviant)
            await persist_zenith_state()
            await ctx.send(embed=result_embed)
        except (AttributeError, IndexError, KeyError, TypeError, ValueError, OSError, sqlite3.Error):
            logger.exception("Gagal menyelesaikan party hunt %s di guild %s.", monster["name"], ctx.guild.id)
            await ctx.send("❌ Party hunt gagal diproses; silakan hubungi admin sebelum mengulang.")
        finally:
            for member_id in members:
                active_hunt_sessions.discard(member_id)

    @commands.hybrid_command(name="meal", aliases=["felyne_meal"], description="Kelola Felyne Meal untuk hunt")
    async def felyne_meal(ctx, *, meal_name: str = None):
        pdata = get_user(ctx.author.id)
        if not meal_name or meal_name.casefold() == "menu":
            embed = discord.Embed(
                title="🍽️ CANTEEN • FELYNE MEALS",
                description="Pilih satu hidangan per hunter. Efek dikonsumsi pada hunt berikutnya dan tidak bisa ditumpuk.",
                color=0xE67E22
            )
            for name, meal in FELYNE_MEALS.items():
                embed.add_field(
                    name=f"{name} · {meal['price']:,} 🪙",
                    value=meal["description"] + f"\nPesan: `!meal {name}`",
                    inline=True
                )
            pending = pdata.get("pending_hunt_meal")
            embed.set_footer(text=f"Pesanan tersimpan: {pending['name']}" if isinstance(pending, dict) else "Belum ada hidangan terpesan.")
            await ctx.send(embed=embed)
            return
        meal = next(
            (meal for name, meal in FELYNE_MEALS.items() if name.casefold() == meal_name.casefold()),
            None
        )
        if not meal:
            await ctx.send("❌ Hidangan tidak ditemukan. Lihat `!meal` untuk menu kantin.")
            return
        if pdata.get("pending_hunt_meal"):
            await ctx.send("🍽️ Kamu sudah punya hidangan untuk hunt berikutnya. Selesaikan hunt sebelum memesan yang lain.")
            return
        if pdata["coins"] < meal["price"]:
            await ctx.send(f"🪙 **{meal['price']:,} koin** diperlukan; saldo kamu **{pdata['coins']:,}**.")
            return
        pdata["coins"] -= meal["price"]
        pdata["pending_hunt_meal"] = {
            "name": meal_name,
            "stats": dict(meal["stats"])
        }
        await persist_zenith_state()
        await ctx.send(
            f"🍽️ Felyne menyiapkan **{meal_name}**! {meal['description']}.\n"
            f"Biaya **{meal['price']:,} 🪙** • Efek dipakai di encounter berikutnya."
        )

    @commands.hybrid_command(name="contract", aliases=["kontrak", "deviant", "contracts"], description="Lihat board kontrak Deviant Monster Hunter")
    async def show_contracts(ctx):
        pdata = get_user(ctx.author.id)
        embed = discord.Embed(
            title="🩸 MHXX DEVIANT CONTRACT BOARD",
            description="Pilih Deviant dari menu atau gunakan `!contract_hunt <id>`. Untuk co-op gunakan `!party hunt <nama Deviant>`. Cooldown 1 menit; hunter yang selamat mendapat **Deviant Medal**.",
            color=0x992D22
        )
        embed.add_field(
            name=f"🎖️ HR {pdata['hr']} • ❤️ {pdata['hp']}/{pdata['max_hp']} HP",
            value=f"⚔️ {pdata['weapon']['name']} • ATK {pdata['weapon']['atk']}  |  🛡️ {pdata['armor']['name']} • DEF {pdata['armor']['def']}",
            inline=False
        )
        for cid, info in DEVIANT_CONTRACTS.items():
            embed.add_field(
                name=f"📜 #{cid}: {info['icon']} {info['name']}",
                value=f"• HP `{info['hp']}` | Serangan `{info['atk']}` | Elemen **{info['elem'].capitalize()}**\n• Koin **{info['reward_coin']} 🪙** | Material **{info['drop']}** + Deviant Medal",
                inline=False
            )
        await ctx.send(embed=embed, view=HuntBoardView(ctx.author.id, list(DEVIANT_CONTRACTS.values()), True))

    @commands.hybrid_command(name="contract_hunt", aliases=["chunt", "ch"], description="Eksekusi hunt kontrak Deviant (id [element])")
    async def execute_contract(ctx, contract_id: str = None, element: str = None):
        user_id = ctx.author.id
        now = datetime.now()

        # Cooldown 1 menit
        if user_id in contract_cooldowns and now < contract_cooldowns[user_id] + timedelta(minutes=1):
            rem = (contract_cooldowns[user_id] + timedelta(minutes=1)) - now
            mins, secs = divmod(int(rem.total_seconds()), 60)
            await ctx.send(f"⏳ **Kontrak Deviant Cooldown!** Tunggu **{mins}m {secs}s** lagi.")
            return

        if not contract_id or contract_id not in DEVIANT_CONTRACTS:
            await ctx.send("⚠️ Masukkan ID Kontrak yang valid! Cek `!contract`.")
            return

        element_aliases = {
            "api": "fire", "fire": "fire", "air": "water", "water": "water",
            "petir": "thunder", "thunder": "thunder", "ice": "ice", "es": "ice",
            "dragon": "dragon", "naga": "dragon", "none": None, "auto": None
        }
        selected_element = None
        if element:
            selected_element = element_aliases.get(element.lower())
            if element.lower() not in element_aliases:
                await ctx.send("⚠️ Elemen tidak valid. Pilih `api`, `air`, `petir`, `ice`, atau `dragon`.")
                return

        pdata = get_user(user_id)
        rest_until = active_camp_rest(pdata, now)
        if rest_until:
            await ctx.send(
                f"🏕️ Camp rest sampai <t:{int(rest_until.timestamp())}:R>. "
                "Gunakan `!camp pay` untuk pulih sekarang (1.000 koin)."
            )
            return
        if pdata["hp"] <= 0:
            await ctx.send("❌ HP kamu 0! Gunakan `!use Potion` terlebih dahulu.")
            return
        if user_id in active_hunt_sessions:
            await ctx.send("⚔️ Kamu sudah berada dalam hunt aktif.")
            return

        cdata = DEVIANT_CONTRACTS[contract_id]
        active_hunt_sessions.add(user_id)
        contract_cooldowns[user_id] = now
        pending_meal = pdata.pop("pending_hunt_meal", None)
        meal_stats = pending_meal.get("stats", {}) if isinstance(pending_meal, dict) else None
        meal_unlocks = (
            record_progress(pdata, "monster_hunter", "meal_use")
            if pending_meal else []
        )
        try:
            partner_id = pdata.get("partner_id")
            partner_bonus = partner_hunt_bonus(
                user_id, partner_id, ctx.channel.id, cdata["name"]
            ) if partner_id else False
            combat = resolve_hunt_combat(
                pdata,
                cdata,
                selected_element,
                armor_powder=bool(pdata.get("hunt_effects", {}).get("Armor Powder", 0)),
                meal=meal_stats
            )
            pdata["heal_uses"] = 0
            embed = create_hunt_result_embed(
                ctx.author.display_name, cdata, pdata, combat, True, partner_bonus
            )
            if selected_element:
                embed.add_field(name="🔮 Elemental Attunement", value=f"Serangan dikalibrasi ke elemen **{selected_element.capitalize()}**.", inline=False)
            if pending_meal:
                embed.add_field(name="🍽️ Felyne Meal", value=f"{pending_meal.get('name', 'Meal')} digunakan untuk encounter ini.", inline=False)
            meal_unlock_text = format_unlock_notification(meal_unlocks)
            if meal_unlock_text:
                embed.add_field(name="🏆 Achievement Unlocked", value=meal_unlock_text[:1024], inline=False)
            await persist_zenith_state()
            await ctx.send(embed=embed)
        except (AttributeError, IndexError, KeyError, TypeError, ValueError, OSError, sqlite3.Error):
            logger.exception("Gagal menyelesaikan Deviant contract %s untuk user %s.", contract_id, user_id)
            await ctx.send("❌ Kontrak gagal diproses; silakan coba lagi atau hubungi admin.")
        finally:
            active_hunt_sessions.discard(user_id)

    @commands.hybrid_command(name="use", aliases=["minum", "consume", "u"], description="Gunakan item konsumsi (Potion, Mega Potion, dll)")
    async def use_item(ctx, *, item_name: str = None):
        if not item_name:
            await ctx.send("⚠️ Masukkan nama item yang ingin digunakan! Contoh: `!use Potion`, `!use Mega Potion`, `!use Max Potion`, `!use Regen Potion`.")
            return

        pdata = get_user(ctx.author.id)
        rest_until = active_camp_rest(pdata)
        if rest_until:
            await ctx.send(
                f"🏕️ Rest lock aktif sampai <t:{int(rest_until.timestamp())}:R>. "
                "Gunakan `!camp pay` untuk pulih sekarang."
            )
            return
        
        # Match Item Case-Insensitive
        target_item = None
        for item in pdata["inventory"]:
            if item.lower() == item_name.lower():
                target_item = item
                break
        achievement_unlocks = []

        if not target_item:
            await ctx.send(f"❌ Kamu tidak memiliki **[{item_name}]** di dalam inventory!")
            return

        if target_item.lower() == "potion":
            if pdata["heal_uses"] >= 3:
                await ctx.send("🧪 Batas 3 item pemulih per hunt sudah tercapai. Batas kembali setelah hunt selesai.")
                return
            heal = min(30, pdata["max_hp"] - pdata["hp"])
            if heal <= 0:
                await ctx.send("❤️ HP kamu sudah penuh; Potion tidak digunakan.")
                return
            pdata["inventory"].remove(target_item)
            pdata["hp"] += heal
            pdata["heal_uses"] += 1
            achievement_unlocks.extend(record_progress(pdata, "monster_hunter", "potion_use"))
            await ctx.send(f"🧪 **{ctx.author.display_name}** meminum **Potion**! Memulihkan **{heal} HP**.\nHP: {get_hp_bar(pdata['hp'], pdata['max_hp'])}\nHeal item tersisa untuk hunt berikutnya: **{3 - pdata['heal_uses']}/3**.")

        elif target_item.lower() == "mega potion":
            if pdata["heal_uses"] >= 3:
                await ctx.send("🧪 Batas 3 item pemulih per hunt sudah tercapai. Batas kembali setelah hunt selesai.")
                return
            heal = min(70, pdata["max_hp"] - pdata["hp"])
            if heal <= 0:
                await ctx.send("❤️ HP kamu sudah penuh; Mega Potion tidak digunakan.")
                return
            pdata["inventory"].remove(target_item)
            pdata["hp"] += heal
            pdata["heal_uses"] += 1
            achievement_unlocks.extend(record_progress(pdata, "monster_hunter", "potion_use"))
            await ctx.send(f"🧪 **{ctx.author.display_name}** meminum **Mega Potion**! Memulihkan **{heal} HP**.\nHP: {get_hp_bar(pdata['hp'], pdata['max_hp'])}\nHeal item tersisa untuk hunt berikutnya: **{3 - pdata['heal_uses']}/3**.")

        elif target_item.lower() == "max potion":
            if pdata["heal_uses"] >= 3:
                await ctx.send("🧪 Batas 3 item pemulih per hunt sudah tercapai. Batas kembali setelah hunt selesai.")
                return
            if pdata["hp"] >= 150 and pdata["max_hp"] >= 150:
                await ctx.send("✨ HP dan batas HP kamu sudah mencapai 150; Max Potion tidak digunakan.")
                return
            pdata["inventory"].remove(target_item)
            pdata["max_hp"] = 150
            pdata["hp"] = 150
            pdata["heal_uses"] += 1
            achievement_unlocks.extend(record_progress(pdata, "monster_hunter", "potion_use"))
            await ctx.send(f"✨ **{ctx.author.display_name}** menggunakan **Max Potion**! Batas HP naik menjadi **150** dan HP dipulihkan penuh.\nHP: {get_hp_bar(pdata['hp'], pdata['max_hp'])}\nHeal item tersisa untuk hunt berikutnya: **{3 - pdata['heal_uses']}/3**.")

        elif target_item == "Whetstone":
            if pdata["hunt_effects"].get("Whetstone", 0) >= 3:
                await ctx.send("🪨 Efek Whetstone sudah penuh (3 hunt); item tidak digunakan.")
                return
            pdata["inventory"].remove(target_item)
            pdata["hunt_effects"]["Whetstone"] = 3
            await ctx.send("🪨 Senjata diasah! Damage hunter **+15% untuk 3 hunt berikutnya**.")

        elif target_item == "Demon Powder":
            if pdata["hunt_effects"].get("Demon Powder", 0) >= 3:
                await ctx.send("💥 Demon Powder sudah penuh (3 hunt); item tidak digunakan.")
                return
            pdata["inventory"].remove(target_item)
            pdata["hunt_effects"]["Demon Powder"] = 3
            await ctx.send(
                "💥 Demon Powder disiapkan! **+10% damage untuk seluruh party** "
                "selama **3 encounter** berikutnya; 1 charge bersama dikonsumsi tiap party hunt. "
                "Untuk solo, efek berlaku pada hunt kamu sendiri."
            )

        elif target_item == "Armor Powder":
            if pdata["hunt_effects"].get("Armor Powder", 0) >= 1:
                await ctx.send("🛡️ Armor Powder sudah disiapkan untuk encounter berikutnya.")
                return
            pdata["inventory"].remove(target_item)
            pdata["hunt_effects"]["Armor Powder"] = 1
            await ctx.send(
                "🛡️ Armor Powder disiapkan! Meningkatkan defense **10% untuk seluruh party** "
                "pada encounter berikutnya; satu charge dikonsumsi."
            )

        elif target_item.lower() == "regen potion":
            if pdata.get("pending_regen_rounds", 0):
                await ctx.send("🌿 Regen Potion sudah disiapkan untuk hunt berikutnya.")
                return
            pdata["inventory"].remove(target_item)
            pdata["pending_regen_rounds"] = 5
            achievement_unlocks.extend(record_progress(pdata, "monster_hunter", "potion_use"))
            await ctx.send(
                "🌿 Regen Potion disiapkan untuk encounter berikutnya! "
                "Memulihkan hingga **5 HP di akhir ronde yang kamu selamatkan**, maksimal **5 ronde/25 HP**. "
                "Tidak memakai jatah potion instan."
            )

        elif target_item == "Summoning Horn":
            if pdata["hunt_effects"].get("Palico Support", 0) >= 3:
                await ctx.send("🐱 Palico sudah siap membantu selama 3 hunt; Summoning Horn tidak digunakan.")
                return
            pdata["inventory"].remove(target_item)
            pdata["hunt_effects"]["Palico Support"] = 3
            await ctx.send("🐱 Summoning Horn memanggil Palico! Ia memberi **+12 damage per ronde selama 3 hunt**.")

        else:
            await ctx.send("⚠️ Item tersebut tidak dapat dikonsumsi!")
            return
        await persist_zenith_state()
        unlock_text = format_unlock_notification(achievement_unlocks)
        if unlock_text:
            await ctx.send(unlock_text)

    @commands.hybrid_command(name="camp", aliases=["rest"], description="Cek status camp/rest lock & pulih (pay/insurance)")
    async def camp_status(ctx, action: str = None):
        pdata = get_user(ctx.author.id)
        now = datetime.now()
        rest_until = active_camp_rest(pdata, now)
        if action and action.lower() in {"pay", "insurance", "pulih"}:
            if not rest_until:
                await ctx.send("🏕️ Tidak ada rest lock aktif. Camp-mu siap; faint hari ini: **{}/3**.".format(pdata["faints_today"]))
                return
            fee = 1000
            if pdata["coins"] < fee:
                await ctx.send(f"🪙 Felyne Insurance berharga **{fee} koin**; saldo kamu **{pdata['coins']}**. Tunggu rest lock berakhir.")
                return
            pdata["coins"] -= fee
            pdata["rest_until"] = None
            pdata["hp"] = 10
            pdata["max_hp"] = 100
            await ctx.send(f"🐾 Felyne Insurance mengakhiri rest lock. Biaya **{fee} koin**; kamu kembali dengan **10/100 HP**. Gunakan potion untuk pulih.")
            return
        if rest_until:
            await ctx.send(
                f"🏕️ **Rest lock aktif** sampai <t:{int(rest_until.timestamp())}:R>.\n"
                f"Faint hari ini: **{pdata['faints_today']}/3** • Pulih sekarang: `!camp pay` (1.000 koin)."
            )
            return
        await ctx.send(
            f"🏕️ **Camp siap** • HP {pdata['hp']}/{pdata['max_hp']} • Faint hari ini: "
            f"**{pdata['faints_today']}/3** • Heal item per hunt: **{3 - pdata['heal_uses']}/3**."
        )

    @commands.hybrid_command(name="craft_equipment", aliases=["craft_gear", "crafter", "ce", "craftgear"], description="Cari resep, craft, atau upgrade gear Monster Hunter")
    async def craft_equipment(ctx, *, name: str = None):
        if not name:
            embed = discord.Embed(
                title="🔨 BLACKSMITH • CRAFTING & UPGRADES",
                description=(
                    f"Roster: **{len(HUNT_MONSTER_DATABASE)} large monster** · "
                    f"**{len(WEAPON_CLASSES)} kelas weapon** · satu armor set per monster.\n"
                    "Pencarian gear dibuat per-monster agar katalog tetap ringan dan mudah dipakai."
                ),
                color=0xE67E22
            )
            embed.add_field(
                name="🔎 Cari resep monster",
                value="`!craft_equipment search <nama monster>`\nContoh: `!craft_equipment search Rathalos`",
                inline=False
            )
            embed.add_field(
                name="⚒️ Craft & equip",
                value="`!craft_equipment <nama gear>` — gear yang dibuat langsung dipasang.\n"
                      "`!equip <nama gear>` — ganti gear milikmu.",
                inline=False
            )
            embed.add_field(
                name="⬆️ Upgrade",
                value="`!upgrade weapon` (maks Lv.5) atau `!upgrade armor` (maks Lv.7).\n"
                      "Upgrade memerlukan Armor Sphere, material monster, ore, dan koin.",
                inline=False
            )
            embed.add_field(
                name="🎖️ Unlock HR",
                value="Newbie HR 1 · Hunter HR 5 · Elite HR 15 · Deviant HR 25.",
                inline=False
            )
            embed.set_footer(text="Weapon memiliki 14 kelas termasuk LBG, HBG, dan Bow • armor dibuat sebagai 1 set utuh")
            await ctx.send(embed=embed)
            return

        if name.casefold().startswith("search "):
            monster_name = name[7:].strip()
            monster = next(
                (entry for entry in HUNT_MONSTER_DATABASE if entry["name"].casefold() == monster_name.casefold()),
                None
            )
            if not monster:
                await ctx.send("❌ Nama monster harus cocok persis dengan roster. Cari nama lewat `!hunt`.")
                return
            weapons = [
                f"⚔️ **{weapon_name}** · {recipe['type']} · ATK {recipe['atk']} · "
                f"{recipe['elem'].capitalize()} {recipe['elem_atk']} · HR "
                f"{gear_hr_requirement(recipe)}+"
                for weapon_name, recipe in CRAFTABLE_WEAPONS.items()
                if recipe.get("monster_name") == monster["name"]
            ]
            armor_name = f"{monster['name']} Armor Set"
            armor_recipe = CRAFTABLE_ARMORS.get(armor_name)
            armor_line = (
                f"🛡️ **{armor_name}** · DEF {armor_recipe['def']} · HR "
                f"{gear_hr_requirement(armor_recipe)}+"
                if armor_recipe else "Armor set tidak tersedia."
            )
            embed = discord.Embed(
                title=f"📜 BLACKSMITH RECIPES • {monster['icon']} {monster['name']}",
                description=f"Monster threat {monster['threat']} · unlock HR {monster['unlock_hr']}+",
                color=0xE67E22
            )
            for start in range(0, len(weapons), 7):
                embed.add_field(
                    name=f"⚔️ Weapons · {start + 1}-{min(start + 7, len(weapons))}",
                    value="\n".join(weapons[start:start + 7]),
                    inline=False
                )
            embed.add_field(name="🛡️ Full armor set", value=armor_line, inline=False)
            embed.set_footer(text="Craft dengan !craft_equipment <nama gear>")
            await ctx.send(embed=embed)
            return

        pdata = get_user(ctx.author.id)
        
        # Check Weapons
        target_wp = next((k for k in CRAFTABLE_WEAPONS if k.lower() == name.lower()), None)
        target_arm = next((k for k in CRAFTABLE_ARMORS if k.lower() == name.lower()), None)

        if target_wp:
            recipe = CRAFTABLE_WEAPONS[target_wp]
            existing = next((wp for wp in pdata["owned_weapons"] if wp["name"].lower() == target_wp.lower()), None)
            if existing:
                pdata["weapon"] = existing
                await ctx.send(f"⚔️ **{target_wp}** sudah dimiliki dan sekarang dipakai.")
                return
            tier = recipe_tier(recipe)
            hr_required = gear_hr_requirement(recipe)
            if pdata["hr"] < hr_required:
                await ctx.send(f"🔒 **{target_wp}** termasuk tier **{tier}** dan terbuka pada **HR {hr_required}** (HR kamu {pdata['hr']}).")
                return
            for mat, qty in recipe["req"].items():
                if pdata["inventory"].count(mat) < qty:
                    await ctx.send(f"❌ Material kurang! Membutuhkan **{mat} x{qty}**.")
                    return
            
            for mat, qty in recipe["req"].items():
                for _ in range(qty):
                    pdata["inventory"].remove(mat)
                    
            weapon = {
                "name": target_wp, "type": recipe["type"], "atk": recipe["atk"],
                "elem": recipe["elem"], "elem_atk": recipe["elem_atk"], "level": 1,
                "base_atk": recipe["atk"], "base_elem_atk": recipe["elem_atk"]
            }
            normalize_gear_record(weapon)
            pdata["owned_weapons"].append(weapon)
            pdata["weapon"] = weapon
            achievement_unlocks = record_progress(pdata, "monster_hunter", "equipment_craft")
            await persist_zenith_state()
            await ctx.send(f"⚔️ **CRAFTING SUCCESS!** **{ctx.author.display_name}** merakit **[{target_wp}] Lv.1/5** dan langsung memasangnya!")
            unlock_text = format_unlock_notification(achievement_unlocks)
            if unlock_text:
                await ctx.send(unlock_text)

        elif target_arm:
            recipe = CRAFTABLE_ARMORS[target_arm]
            existing = next((armor for armor in pdata["owned_armors"] if armor["name"].lower() == target_arm.lower()), None)
            if existing:
                pdata["armor"] = existing
                await ctx.send(f"🛡️ **{target_arm}** sudah dimiliki dan sekarang dipakai.")
                return
            tier = recipe_tier(recipe)
            hr_required = gear_hr_requirement(recipe)
            if pdata["hr"] < hr_required:
                await ctx.send(f"🔒 **{target_arm}** termasuk tier **{tier}** dan terbuka pada **HR {hr_required}** (HR kamu {pdata['hr']}).")
                return
            for mat, qty in recipe["req"].items():
                if pdata["inventory"].count(mat) < qty:
                    await ctx.send(f"❌ Material kurang! Membutuhkan **{mat} x{qty}**.")
                    return
            
            for mat, qty in recipe["req"].items():
                for _ in range(qty):
                    pdata["inventory"].remove(mat)
                    
            armor = {
                "name": target_arm, "def": recipe["def"], "res": recipe["res"].copy(),
                "level": 1, "base_def": recipe["def"], "base_res": recipe["res"].copy()
            }
            normalize_gear_record(armor, armor=True)
            pdata["owned_armors"].append(armor)
            pdata["armor"] = armor
            achievement_unlocks = record_progress(pdata, "monster_hunter", "equipment_craft")
            await persist_zenith_state()
            await ctx.send(f"🛡️ **CRAFTING SUCCESS!** **{ctx.author.display_name}** merakit **[{target_arm}] Lv.1/7** dan langsung memakainya!")
            unlock_text = format_unlock_notification(achievement_unlocks)
            if unlock_text:
                await ctx.send(unlock_text)

        else:
            await ctx.send("❌ Equipment tidak ditemukan di daftar Blacksmith Guild!")

    @commands.hybrid_command(name="equip", aliases=["pakai", "pasang"], description="Ganti weapon/armor aktif dari yang sudah dimiliki")
    async def equip_gear(ctx, *, name: str = None):
        if not name:
            await ctx.send("Gunakan `!equip <nama gear>` untuk memilih senjata atau armor yang sudah dimiliki.")
            return
        pdata = get_user(ctx.author.id)
        weapon = next((gear for gear in pdata["owned_weapons"] if gear["name"].lower() == name.lower()), None)
        armor = next((gear for gear in pdata["owned_armors"] if gear["name"].lower() == name.lower()), None)
        if weapon:
            pdata["weapon"] = weapon
            await ctx.send(f"⚔️ Senjata aktif: **{weapon['name']}** Lv.{weapon.get('level', 1)}/5 (`{weapon['type']}` • ATK {weapon['atk']} • {weapon['elem'].capitalize()} {weapon['elem_atk']}).")
        elif armor:
            pdata["armor"] = armor
            resistance = " • ".join(f"{element.capitalize()} {value:+d}" for element, value in armor["res"].items())
            await ctx.send(f"🛡️ Armor aktif: **{armor['name']}** Lv.{armor.get('level', 1)}/7 (DEF {armor['def']} • {resistance}).")
        else:
            await ctx.send("❌ Gear itu belum dimiliki. Buat gear lewat `!craft_equipment` terlebih dahulu.")

    @commands.hybrid_command(name="upgrade", aliases=["upgrade_gear", "ug"], description="Upgrade weapon/armor aktif (weapon/armor)")
    async def upgrade_equipment(ctx, gear_type: str = None):
        if not gear_type or gear_type.casefold() not in {"weapon", "senjata", "armor", "armour"}:
            await ctx.send("Gunakan `!upgrade weapon` atau `!upgrade armor` untuk meningkatkan gear aktif.")
            return
        pdata = get_user(ctx.author.id)
        armor_upgrade = gear_type.casefold() in {"armor", "armour"}
        gear = pdata["armor"] if armor_upgrade else pdata["weapon"]
        gear = normalize_gear_record(gear, armor=armor_upgrade)
        max_level = 7 if armor_upgrade else 5
        current_level = gear["level"]
        if current_level >= max_level:
            await ctx.send(f"✨ **{gear['name']}** sudah mencapai level maksimum Lv.{max_level}.")
            return
        next_level = current_level + 1
        recipe = CRAFTABLE_ARMORS.get(gear["name"]) if armor_upgrade else CRAFTABLE_WEAPONS.get(gear["name"])
        requirements = recipe.get("req", {}) if recipe else {}
        monster_material = next(
            (material for material in requirements if material not in {"Iron Ore", "Machalite Ore", "Dragonite Ore", "Armor Sphere"}),
            "Iron Ore"
        )
        costs = {
            "Armor Sphere": 1 + (1 if armor_upgrade and next_level >= 5 else 0),
            "Iron Ore": 1 + next_level // 2,
            monster_material: 1 + next_level // 2
        }
        coin_cost = (1100 if armor_upgrade else 900) * current_level
        missing = [
            f"{material} x{quantity}"
            for material, quantity in costs.items()
            if pdata["inventory"].count(material) < quantity
        ]
        if missing:
            await ctx.send(
                f"🔧 Upgrade **{gear['name']}** ke Lv.{next_level} membutuhkan "
                f"{', '.join(missing)} dan **{coin_cost:,} koin**."
            )
            return
        if pdata["coins"] < coin_cost:
            await ctx.send(f"🪙 Upgrade memerlukan **{coin_cost:,} koin**; saldo kamu **{pdata['coins']:,}**.")
            return
        for material, quantity in costs.items():
            for _ in range(quantity):
                pdata["inventory"].remove(material)
        pdata["coins"] -= coin_cost
        gear["level"] = next_level
        normalize_gear_record(gear, armor=armor_upgrade)
        achievement_unlocks = record_progress(
            pdata,
            "monster_hunter",
            "armor_upgrade" if armor_upgrade else "weapon_upgrade",
        )
        await persist_zenith_state()
        if armor_upgrade:
            result = f"DEF **{gear['def']}** · resistensi diperkuat"
        else:
            result = f"ATK **{gear['atk']}** · elemen {gear['elem_atk']}"
        await ctx.send(
            f"✨ **UPGRADE SUCCESS!** {gear['name']} naik ke **Lv.{next_level}/{max_level}**.\n"
            f"{result} • Biaya **{coin_cost:,} 🪙**."
        )
        unlock_text = format_unlock_notification(achievement_unlocks)
        if unlock_text:
            await ctx.send(unlock_text)

    # --- 2. AUTOMOTIVE, LEISURE, PET, CASINO, & OTHER EXISTING FEATURES ---

    @commands.hybrid_command(name="drag_race", aliases=["race", "balapan", "dr"], description="Drag race vs bot/user (taruhan koin)")
    async def drag_race(ctx, opponent: str = None, bet: int = 100):
        pdata = get_user(ctx.author.id)

        if not opponent or bet <= 0:
            await ctx.send("⚠️ Contoh penggunaan: `!drag_race bot 200` atau `!drag_race @user 200`")
            return

        if pdata["coins"] < bet:
            await ctx.send(f"⚠️ Zen Coins kamu tidak cukup untuk bertaruh **{bet} 🪙**!")
            return

        is_bot = opponent.lower() == "bot"
        target_member = None

        if not is_bot:
            if not ctx.message.mentions:
                await ctx.send("⚠️ Tag member lawan atau ketik `bot`!")
                return
            target_member = ctx.message.mentions[0]
            if target_member == ctx.author or target_member.bot:
                await ctx.send("❌ Tidak bisa mengajak diri sendiri atau bot lain!")
                return
            tdata = get_user(target_member.id)
            if tdata["coins"] < bet:
                await ctx.send(f"⚠️ **{target_member.display_name}** tidak punya cukup koin!")
                return

        pdata["coins"] -= bet
        if target_member:
            get_user(target_member.id)["coins"] -= bet

        opp_name = "🤖 Bot Racing Team" if is_bot else target_member.display_name

        msg = await ctx.send(f"🏎️ **DRAG RACE STARTED!**\n**{ctx.author.display_name}** VS **{opp_name}**\nTotal Taruhan: **{bet * 2} 🪙**\n\n🚦 `🔴 🔴 🔴 Ready...`")
        await asyncio.sleep(1.5)
        await msg.edit(content=f"🏎️ **DRAG RACE STARTED!**\n**{ctx.author.display_name}** VS **{opp_name}**\nTotal Taruhan: **{bet * 2} 🪙**\n\n🚦 `🟢 🟢 🟢 GAZ POLE!`")
        await asyncio.sleep(1.5)

        p1_score = random.randint(100, 250)
        p2_score = random.randint(100, 250)

        if p1_score > p2_score:
            winner_name = ctx.author.display_name
            pdata["coins"] += bet * 2
        elif p2_score > p1_score:
            winner_name = opp_name
            if target_member:
                get_user(target_member.id)["coins"] += bet * 2
        else:
            winner_name = "SERI"
            pdata["coins"] += bet
            if target_member:
                get_user(target_member.id)["coins"] += bet

        race_unlocks = record_progress(pdata, "drag_racing", "race_finish")
        if target_member:
            race_unlocks.extend(record_progress(pdata, "drag_racing", "race_challenge"))
            record_progress(get_user(target_member.id), "drag_racing", "race_challenge")
        author_won = p1_score > p2_score
        target_won = target_member is not None and p2_score > p1_score
        race_unlocks.extend(record_streak_progress(pdata, "drag_racing", "race_streak", author_won))
        if target_member:
            target_data = get_user(target_member.id)
            record_progress(target_data, "drag_racing", "race_finish")
            record_streak_progress(target_data, "drag_racing", "race_streak", target_won)
        if author_won:
            race_unlocks.extend(record_progress(pdata, "drag_racing", "race_win"))
            race_unlocks.extend(record_progress(pdata, "drag_racing", "race_bot_win" if is_bot else "race_player_win"))
            race_unlocks.extend(record_progress(pdata, "drag_racing", "race_podium"))
            race_unlocks.extend(record_progress(pdata, "drag_racing", "race_bet_profit"))
        elif target_won:
            winner_data = get_user(target_member.id)
            record_progress(winner_data, "drag_racing", "race_win")
            record_progress(winner_data, "drag_racing", "race_player_win")
            record_progress(winner_data, "drag_racing", "race_podium")
            record_progress(winner_data, "drag_racing", "race_bet_profit")
        embed = discord.Embed(
            title="🏁 DRAG RACE RESULT",
            description=f"🏎️ **{ctx.author.display_name}**: `{p1_score} km/h`\n🏎️ **{opp_name}**: `{p2_score} km/h`",
            color=0xF1C40F
        )
        if winner_name == "SERI":
            embed.add_field(name="🏆 Result", value="Hasil Seri! Koin dikembalikan.", inline=False)
        else:
            embed.add_field(name="🏆 Result", value=f"**{winner_name}** MENGAMBIL SELURUH HADIAH **{bet * 2} 🪙**!", inline=False)
        unlock_text = format_unlock_notification(race_unlocks)
        if unlock_text:
            embed.add_field(name="🏆 Achievement Unlocked", value=unlock_text[:1024], inline=False)

        await persist_zenith_state()
        await ctx.send(embed=embed)

    @commands.hybrid_command(name="feed_pet", aliases=["feed", "fp"], description="Beri makan pet dengan Monster Meat")
    async def feed_pet(ctx, pet_name: str = None):
        pdata = get_user(ctx.author.id)
        if not pdata["pets"]:
            await ctx.send("❌ Kamu belum memiliki Pet! Adopsi dulu pake `!adopt_pet <nama>`.")
            return

        target_pet = next(
            (pet for pet in pdata["pets"] if pet["name"].lower() == pet_name.lower()),
            None
        ) if pet_name else pdata["pets"][0]
        if target_pet is None:
            await ctx.send("🐾 Nama pet tidak ditemukan. Gunakan `!pet_profile` untuk melihat companion-mu.")
            return

        from zenith_lifestyle import apply_pet_decay
        hunger, _, _ = apply_pet_decay(target_pet, datetime.now().timestamp())
        if hunger >= 98:
            await ctx.send(f"🍖 **{target_pet['name']}** sudah kenyang; simpan Monster Meat untuk nanti.")
            return

        if "Monster Meat" not in pdata["inventory"]:
            await ctx.send("⚠️ Kamu butuh **Monster Meat** di tas untuk memberi makan pet!")
            return

        pdata["inventory"].remove("Monster Meat")
        target_pet["happiness"] = min(100, target_pet.get("happiness", 80) + 20)
        target_pet["lifestyle_hunger"] = min(100, hunger + 42)
        target_pet["lifestyle_mood"] = target_pet["happiness"]
        target_pet["lifestyle_updated_at"] = datetime.now().timestamp()
        target_pet["level"] = target_pet.get("level", 1) + 1
        pet_unlocks = record_progress(pdata, "pets_expedition", "pet_feed")
        pet_unlocks.extend(record_progress(pdata, "pets_expedition", "pet_level"))
        await persist_zenith_state()
        unlock_text = format_unlock_notification(pet_unlocks)
        await ctx.send(
            f"🍖 **{ctx.author.display_name}** memberi makan **[{target_pet['name']}]**! "
            f"Level **Lv. {target_pet['level']}** • Kenyang **{target_pet['lifestyle_hunger']:.0f}/100**."
            + (f"\n{unlock_text}" if unlock_text else "")
        )

    @commands.hybrid_command(name="pet_arena", aliases=["parena", "pa"], description="Pet PvP vs member lain (tag @user)")
    async def pet_arena(ctx, opponent: discord.Member = None):
        if not opponent or opponent == ctx.author or opponent.bot:
            await ctx.send("⚠️ Tag lawan yang punya Pet! Contoh: `!pet_arena @user`")
            return

        p1_data = get_user(ctx.author.id)
        p2_data = get_user(opponent.id)

        if not p1_data["pets"] or not p2_data["pets"]:
            await ctx.send("❌ Salah satu dari kalian belum memiliki Pet!")
            return

        pet1, pet2 = p1_data["pets"][0], p2_data["pets"][0]
        power1 = pet1.get("level", 1) * 20 + random.randint(10, 50)
        power2 = pet2.get("level", 1) * 20 + random.randint(10, 50)

        winner = ctx.author.display_name if power1 > power2 else (opponent.display_name if power2 > power1 else "SERI")

        if winner == ctx.author.display_name:
            p1_data["coins"] += 300
            pvp_unlocks = record_progress(p1_data, "pvp_king", "pet_pvp_win")
        elif winner == opponent.display_name:
            p2_data["coins"] += 300
            pvp_unlocks = record_progress(p2_data, "pvp_king", "pet_pvp_win")
        else:
            pvp_unlocks = []

        embed = discord.Embed(
            title="🐾 PET SHOWDOWN ARENA",
            description=f"🐾 **{pet1['name']}** (Lv.{pet1.get('level', 1)}) VS 🐾 **{pet2['name']}** (Lv.{pet2.get('level', 1)})\n\nPower: `{power1}` VS `{power2}`",
            color=0x2ECC71
        )
        arena_unlocks = []
        if winner == ctx.author.display_name:
            arena_unlocks.extend(record_progress(p1_data, "pets_expedition", "pet_arena_win"))
        elif winner == opponent.display_name:
            record_progress(p2_data, "pets_expedition", "pet_arena_win")
        await persist_zenith_state()
        winner_text = f"**{winner}** mendapatkan bonus **300 🪙**!"
        if winner == ctx.author.display_name:
            arena_unlocks.extend(pvp_unlocks)
        else:
            arena_unlocks = pvp_unlocks
        unlock_text = format_unlock_notification(arena_unlocks)
        if unlock_text:
            winner_text += f"\n{unlock_text}"
        embed.add_field(name="👑 Winner", value=winner_text, inline=False)
        await ctx.send(embed=embed)

    @commands.hybrid_command(name="billiard", aliases=["pool", "biliar", "bil"], description="Main biliar (trick/bank/break)")
    async def play_billiard(ctx, shot_type: str = "break"):
        pdata = get_user(ctx.author.id)
        shot = shot_type.lower()

        if shot not in ["trick", "bank", "break"]:
            await ctx.send("⚠️ Pilih tipe pukulan valid: `trick`, `bank`, atau `break`!")
            return

        cost = 100
        if pdata["coins"] < cost:
            await ctx.send(f"⚠️ Biaya sewa meja biliar adalah **{cost} 🪙**.")
            return

        pdata["coins"] -= cost
        billiard_unlocks = record_progress(pdata, "billiards", "billiard_play")
        rates = {"break": (70, 1.8), "bank": (50, 2.5), "trick": (25, 5.0)}
        chance, mult = rates[shot]

        if random.randint(1, 100) <= chance:
            win_coin = int(cost * mult)
            pdata["coins"] += win_coin
            billiard_unlocks.extend(record_progress(pdata, "billiards", "billiard_win"))
            billiard_unlocks.extend(record_progress(pdata, "billiards", f"billiard_{shot}"))
            billiard_unlocks.extend(record_progress(pdata, "billiards", "billiard_reward"))
            billiard_unlocks.extend(record_progress(pdata, "billiards", "billiard_clean"))
            billiard_unlocks.extend(record_streak_progress(pdata, "billiards", "billiard_streak", True))
            msg = f"🎱 **MAGNIFICENT SHOT!** Pukulan `{shot.upper()}` masuk! Memenangkan **{win_coin} 🪙**!"
        else:
            record_streak_progress(pdata, "billiards", "billiard_streak", False)
            msg = f"💥 **MISSS!** Pukulan `{shot.upper()}` meleset! Kehilangan **{cost} 🪙**."

        await persist_zenith_state()
        unlock_text = format_unlock_notification(billiard_unlocks)
        await ctx.send(msg + (f"\n{unlock_text}" if unlock_text else ""))

    @commands.hybrid_command(name="craft", aliases=["rakit", "c"], description="Craft item collectible dari resep")
    async def craft_item(ctx, *, item_name: str = None):
        if not item_name:
            await ctx.send("⚠️ Masukkan nama barang collectible! Cek `!recipes`.")
            return

        target_recipe = next((CRAFT_RECIPES[n] for n in CRAFT_RECIPES if n.lower() == item_name.lower()), None)
        exact_name = next((n for n in CRAFT_RECIPES if n.lower() == item_name.lower()), None)

        if not target_recipe:
            await ctx.send("❌ Resep collectible tidak ditemukan! Untuk Senjata/Armor gunakan `!craft_equipment`.")
            return

        pdata = get_user(ctx.author.id)
        tier = recipe_tier(target_recipe)
        hr_required = TIER_HR_REQUIREMENTS[tier]
        if pdata["hr"] < hr_required:
            await ctx.send(f"🔒 Resep **{exact_name}** termasuk tier **{tier}** dan terbuka pada **HR {hr_required}** (HR kamu {pdata['hr']}).")
            return
        user_inv = list(pdata["inventory"])

        for req in target_recipe["req"]:
            if req in user_inv:
                user_inv.remove(req)
            else:
                await ctx.send(f"⚠️ Bahan tidak cukup! Butuh **[{req}]**.")
                return

        for req in target_recipe["req"]:
            pdata["inventory"].remove(req)

        pdata["inventory"].append(exact_name)
        craft_unlocks = record_progress(pdata, "mining_crafting", "craft_item")
        craft_unlocks.extend(record_progress(pdata, "mining_crafting", "recipe_discover"))
        await persist_zenith_state()
        unlock_text = format_unlock_notification(craft_unlocks)
        await ctx.send(
            f"🔨 **CRAFTING SUCCESS!** Merakit **[{exact_name}]**!"
            + (f"\n{unlock_text}" if unlock_text else "")
        )

    @commands.hybrid_command(name="cook", aliases=["masak", "k"], description="Masak hidangan dari resep")
    async def cook_dish(ctx, *, dish_name: str = None):
        if not dish_name:
            await ctx.send("⚠️ Masukkan nama masakan! Cek `!recipes`.")
            return

        target_dish = next((RECIPES[n] for n in RECIPES if n.lower() == dish_name.lower()), None)
        exact_name = next((n for n in RECIPES if n.lower() == dish_name.lower()), None)

        if not target_dish:
            await ctx.send("❌ Masakan tidak ditemukan!")
            return

        if target_dish.get("buff"):
            await ctx.send(
                "🍽️ Buff hunt sekarang dipesan dari kantin Felyne dengan `!meal`; "
                "setiap hunter hanya dapat membawa satu meal ke hunt berikutnya."
            )
            return

        pdata = get_user(ctx.author.id)
        tier = recipe_tier(target_dish)
        hr_required = TIER_HR_REQUIREMENTS[tier]
        if pdata["hr"] < hr_required:
            await ctx.send(f"🔒 Resep **{exact_name}** termasuk tier **{tier}** dan terbuka pada **HR {hr_required}**.")
            return
        if target_dish.get("effect") == "pet_energy" and not pdata["pets"]:
            await ctx.send("🐾 Energy Bar khusus pet. Adopsi pet terlebih dahulu; bahan tidak digunakan.")
            return
        if target_dish.get("effect") == "pet_energy" and pdata["pets"][0].get("happiness", 80) >= 100:
            await ctx.send("🐾 Happiness pet pertama sudah penuh; bahan resep tidak digunakan.")
            return
        available_ingredients = list(pdata["inventory"])
        for req in target_dish["req"]:
            if req not in available_ingredients:
                await ctx.send(f"⚠️ Bahan tidak cukup! Butuh **[{req}]**.")
                return
            available_ingredients.remove(req)
        pdata["inventory"] = available_ingredients

        if target_dish.get("effect") == "pet_energy":
            pet = pdata["pets"][0]
            pet["happiness"] = min(100, pet.get("happiness", 80) + 30)
            update_quest_progress(pdata, "cook")
            pet_unlocks = record_progress(pdata, "pets_expedition", "pet_feed")
            await persist_zenith_state()
            unlock_text = format_unlock_notification(pet_unlocks)
            await ctx.send(
                f"🍳 **COOKING SUCCESS!** Energy Bar memulihkan happiness **{pet['name']}** "
                f"menjadi **{pet['happiness']}/100**."
                + (f"\n{unlock_text}" if unlock_text else "")
            )
            return

        pdata["buffs"][target_dish["buff"]] = datetime.now() + timedelta(hours=1)
        update_quest_progress(pdata, "cook")
        economy_unlocks = record_progress(pdata, "mining_crafting", "recipe_discover")
        await persist_zenith_state()
        unlock_text = format_unlock_notification(economy_unlocks)
        await ctx.send(
            f"🍳 **COOKING SUCCESS!** **{ctx.author.display_name}** memasak **[{exact_name}]**! "
            f"Buff *{target_dish['desc']}* aktif selama 1 jam!"
            + (f"\n{unlock_text}" if unlock_text else "")
        )

    @commands.hybrid_command(name="hack_vault", aliases=["hack", "hv"], description="Tebak passcode vault (cooldown 15m)")
    async def hack_vault(ctx):
        user_id = ctx.author.id
        now = datetime.now()

        if user_id in hack_cooldowns and now < hack_cooldowns[user_id] + timedelta(minutes=15):
            rem = (hack_cooldowns[user_id] + timedelta(minutes=15)) - now
            mins, secs = divmod(int(rem.total_seconds()), 60)
            await ctx.send(f"🛡️ **FIREWALL DETECTED!** Tunggu **{mins}m {secs}s** lagi.")
            return

        hack_cooldowns[user_id] = now
        pdata = get_user(user_id)
        casino_unlocks = record_progress(pdata, "casino", "casino_play")
        target_code = str(random.randint(10, 99))

        await ctx.send(f"💻 **CYBER VAULT HEIST**\nTebak 2 digit passcode (`10 - 99`). Kamu punya 3 kali kesempatan! (Jawab di chat)")

        def check(m):
            return m.channel == ctx.channel and m.author == ctx.author and m.content.isdigit()

        attempts = 3
        jackpot = random.randint(1500, 3500)

        while attempts > 0:
            try:
                msg = await bot.wait_for("message", timeout=20.0, check=check)
                if msg.content == target_code:
                    pdata["coins"] += jackpot
                    vault_unlocks = list(casino_unlocks)
                    vault_unlocks.extend(record_progress(pdata, "casino", "vault_hack"))
                    vault_unlocks.extend(record_progress(pdata, "casino", "casino_win"))
                    vault_unlocks.extend(record_progress(pdata, "casino", "casino_profit"))
                    vault_unlocks.extend(record_streak_progress(pdata, "casino", "casino_streak", True))
                    if jackpot >= 3000:
                        vault_unlocks.extend(record_progress(pdata, "casino", "casino_jackpot"))
                        vault_unlocks.extend(record_progress(pdata, "casino", "casino_big_win"))
                    await persist_zenith_state()
                    unlock_text = format_unlock_notification(vault_unlocks)
                    await ctx.send(
                        f"🔓 **ACCESS GRANTED!** Kode `{target_code}` BENAR! Kamu membobol **{jackpot} 🪙**!"
                        + (f"\n{unlock_text}" if unlock_text else "")
                    )
                    return
                else:
                    attempts -= 1
                    if attempts > 0:
                        hint = "LEBIH BESAR" if int(target_code) > int(msg.content) else "LEBIH KECIL"
                        await ctx.send(f"❌ Passcode salah. Hint: **{hint}**. Sisa: **{attempts}**.")
            except asyncio.TimeoutError:
                record_streak_progress(pdata, "casino", "casino_streak", False)
                await ctx.send("⏰ **CONNECTION TIMED OUT!** Pelacak firewall menemukan lokasimu.")
                unlock_text = format_unlock_notification(casino_unlocks)
                if unlock_text:
                    await ctx.send(unlock_text)
                return

        record_streak_progress(pdata, "casino", "casino_streak", False)
        await ctx.send(f"🚨 **SYSTEM LOCKDOWN!** Kode asli adalah `{target_code}`.")
        unlock_text = format_unlock_notification(casino_unlocks)
        if unlock_text:
            await ctx.send(unlock_text)

    @commands.hybrid_command(name="auction_start", aliases=["lelang", "as"], description="Mulai lelang item dari inventory (\"nama item\" harga)")
    async def start_auction(ctx, *, listing: str = None):
        item_name, starting_price = parse_auction_listing(listing)
        if not item_name:
            await ctx.send(
                "⚠️ Format lelang: `!auction_start <nama item> <harga awal>`.\n"
                "Contoh: `!auction_start Rathalos Scale 500` atau `!auction_start \"Rare Item\" 500`."
            )
            return

        pdata = get_user(ctx.author.id)
        async with auction_lock:
            if auction_state["active"]:
                await ctx.send("⚠️ Sedang ada lelang yang berlangsung!")
                return
            owned_item = next(
                (item for item in pdata["inventory"] if item.lower() == item_name.lower()),
                None
            )
            if owned_item is None:
                await ctx.send(f"❌ Item **{item_name}** tidak ditemukan di inventory kamu.")
                return
            from zenith_lifestyle import get_polish_floor
            polish_floor = get_polish_floor(pdata, owned_item)
            if polish_floor and starting_price < polish_floor:
                await ctx.send(
                    f"✨ Item ini sudah dipoles; harga pembuka minimal **{polish_floor:,} 🪙** "
                    "agar nilai finishing tidak hilang."
                )
                return

            auction_id = object()
            pdata["inventory"].remove(owned_item)
            auction_state.update({
                "active": True,
                "auction_id": auction_id,
                "seller_id": ctx.author.id,
                "item_name": owned_item,
                "highest_bid": starting_price,
                "highest_bidder_id": None,
                "end_time": datetime.now() + timedelta(seconds=60),
                "channel_id": ctx.channel.id
            })
        try:
            await ctx.send(
                f"🖤 **BLACK MARKET AUCTION**\n"
                f"Lelang **[{owned_item}]** dibuka! Harga awal: **{starting_price} 🪙**.\n"
                "Barang disimpan selama lelang 60 detik. Gunakan `!bid <jumlah>` untuk menawar "
                "(tawaran harus lebih tinggi dari harga saat ini)."
            )
            auction_unlocks = record_progress(pdata, "booth_auction", "booth_listing")
            await persist_zenith_state()
        except discord.HTTPException:
            async with auction_lock:
                if auction_state["auction_id"] is auction_id:
                    pdata["inventory"].append(owned_item)
                    auction_state.update({
                        "active": False, "auction_id": None, "seller_id": None,
                        "item_name": None, "highest_bid": 0, "highest_bidder_id": None,
                        "end_time": None, "channel_id": None
                    })
            raise

        try:
            await asyncio.sleep(60)
        except asyncio.CancelledError:
            async with auction_lock:
                if auction_state["auction_id"] is auction_id:
                    winner_id = auction_state["highest_bidder_id"]
                    if winner_id is not None:
                        get_user(winner_id)["coins"] += auction_state["highest_bid"]
                    pdata["inventory"].append(auction_state["item_name"])
                    auction_state.update({
                        "active": False, "auction_id": None, "seller_id": None,
                        "item_name": None, "highest_bid": 0, "highest_bidder_id": None,
                        "end_time": None, "channel_id": None
                    })
            raise
        async with auction_lock:
            if auction_state["auction_id"] is not auction_id:
                return
            winner_id = auction_state["highest_bidder_id"]
            final_price = auction_state["highest_bid"]
            settled_item = auction_state["item_name"]
            auction_state.update({
                "active": False, "auction_id": None, "seller_id": None,
                "item_name": None, "highest_bid": 0, "highest_bidder_id": None,
                "end_time": None, "channel_id": None
            })
            if winner_id is None:
                pdata["inventory"].append(settled_item)
            else:
                seller_income = int(final_price * 0.95)
                get_user(winner_id)["inventory"].append(settled_item)
                pdata["coins"] += seller_income
                auction_unlocks.extend(record_progress(pdata, "booth_auction", "booth_sale"))
                auction_unlocks.extend(record_progress(pdata, "booth_auction", "booth_profit"))
                auction_unlocks.extend(record_progress(pdata, "mining_crafting", "market_sale"))
                winner_unlocks = record_progress(get_user(winner_id), "booth_auction", "auction_win")
            if winner_id is None:
                winner_unlocks = []

        await persist_zenith_state()
        if winner_id is None:
            await ctx.send(f"🥀 Lelang **[{settled_item}]** berakhir tanpa penawar. Barang dikembalikan.")
        else:
            await ctx.send(
                f"🎉 **LELANG SELESAI!** **[{settled_item}]** terjual kepada "
                f"<@{winner_id}> seharga **{final_price} 🪙**! "
                f"Penjual menerima **{int(final_price * 0.95)} 🪙** setelah biaya pasar 5%."
            )
            auction_notice = format_unlock_notification(auction_unlocks)
            winner_notice = format_unlock_notification(winner_unlocks)
            if auction_notice:
                await ctx.send(auction_notice)
            if winner_notice:
                await ctx.send(f"<@{winner_id}> {winner_notice}", allowed_mentions=discord.AllowedMentions.none())

    @commands.hybrid_command(name="bid", aliases=["tawar", "b"], description="Tawar di lelang aktif (jumlah koin)")
    async def place_bid(ctx, amount: str = None):
        try:
            bid_amount = int(amount)
        except (TypeError, ValueError):
            await ctx.send("⚠️ Masukkan tawaran berupa jumlah koin bulat, contoh: `!bid 750`.")
            return
        if bid_amount <= 0:
            await ctx.send("⚠️ Tawaran harus lebih dari 0 koin.")
            return

        async with auction_lock:
            if not auction_state["active"]:
                await ctx.send("❌ Tidak ada lelang aktif.")
                return
            end_time = auction_state["end_time"]
            if end_time and datetime.now() >= end_time:
                await ctx.send("⏳ Waktu penawaran sudah habis; tunggu hasil lelang diumumkan.")
                return
            if ctx.author.id == auction_state["seller_id"]:
                await ctx.send("❌ Kamu tidak bisa menawar barangmu sendiri.")
                return
            if ctx.author.id == auction_state["highest_bidder_id"]:
                await ctx.send("❌ Kamu sudah memimpin lelang; tunggu penawar lain.")
                return
            if bid_amount <= auction_state["highest_bid"]:
                current_bid = auction_state["highest_bid"]
                await ctx.send(f"⚠️ Tawaran harus lebih tinggi dari **{current_bid} 🪙**.")
                return

            pdata = get_user(ctx.author.id)
            if pdata["coins"] < bid_amount:
                await ctx.send("⚠️ Saldo koin tidak cukup untuk tawaran tersebut.")
                return
            previous_bidder_id = auction_state["highest_bidder_id"]
            previous_bid = auction_state["highest_bid"]
            if previous_bidder_id is not None:
                get_user(previous_bidder_id)["coins"] += previous_bid
            pdata["coins"] -= bid_amount
            auction_state["highest_bid"] = bid_amount
            auction_state["highest_bidder_id"] = ctx.author.id
            bid_unlocks = record_progress(pdata, "booth_auction", "auction_bid")
            bid_unlocks.extend(record_progress(pdata, "booth_auction", "auction_compete"))

        await persist_zenith_state()
        await ctx.send(
            f"📈 **{ctx.author.display_name}** memimpin lelang dengan **{bid_amount} 🪙**! "
            "Koin tawaran ditahan sampai kalah atau lelang selesai."
        )
        unlock_text = format_unlock_notification(bid_unlocks)
        if unlock_text:
            await ctx.send(unlock_text)

    @commands.hybrid_command(name="adopt_pet", aliases=["adopt", "ap"], description="Adopsi companion pet (1000 koin)")
    async def adopt_pet(ctx, pet_name: str = None):
        if not pet_name:
            await ctx.send("⚠️ Masukkan nama pet!")
            return

        pdata = get_user(ctx.author.id)
        if pdata["coins"] < 1000:
            await ctx.send("⚠️ Biaya adopsi **1000 🪙**.")
            return

        pdata["coins"] -= 1000
        pdata["pets"].append({"name": pet_name, "level": 1, "happiness": 100})
        pet_unlocks = record_progress(pdata, "pets_expedition", "pet_adopt")
        await persist_zenith_state()
        unlock_text = format_unlock_notification(pet_unlocks)
        await ctx.send(
            f"🐾 Mengadopsi Companion **[{pet_name}]**!"
            + (f"\n{unlock_text}" if unlock_text else "")
        )

    @commands.hybrid_command(name="dispatch", aliases=["ekspedisi", "dp"], description="Kirim pet ekspedisi (nama_pet [jam])")
    async def dispatch_pet(ctx, pet_name: str = None, hours: int = 2):
        pdata = get_user(ctx.author.id)
        if not pdata["pets"]:
            await ctx.send("❌ Kamu belum punya Pet!")
            return

        if hours not in [2, 4, 8]:
            await ctx.send("⚠️ Pilih durasi: **2**, **4**, atau **8** jam.")
            return

        pdata["expeditions"] = {
            "pet_name": pet_name or pdata["pets"][0]["name"],
            "ends_at": datetime.now() + timedelta(hours=hours),
            "hours": hours
        }
        expedition_unlocks = record_progress(pdata, "pets_expedition", "dispatch")
        await persist_zenith_state()
        unlock_text = format_unlock_notification(expedition_unlocks)
        await ctx.send(
            f"🗺️ **{pdata['expeditions']['pet_name']}** dikirim ekspedisi selama **{hours} Jam**!"
            + (f"\n{unlock_text}" if unlock_text else "")
        )

    @commands.hybrid_command(name="claim_expedition", aliases=["claim", "cex"], description="Ambil hasil ekspedisi pet")
    async def claim_expedition(ctx):
        pdata = get_user(ctx.author.id)
        exp = pdata.get("expeditions")

        if not exp:
            await ctx.send("❌ Pet kamu sedang tidak ekspedisi!")
            return

        now = datetime.now()
        if now < exp["ends_at"]:
            rem = exp["ends_at"] - now
            mins, secs = divmod(int(rem.total_seconds()), 60)
            await ctx.send(f"⏳ Pet belum pulang! Sisa waktu: **{mins}m {secs}s**.")
            return

        reward_coins = exp["hours"] * random.randint(300, 600)
        pdata["coins"] += reward_coins
        pdata["expeditions"] = {}
        expedition_unlocks = record_progress(pdata, "pets_expedition", "expedition_claim")
        expedition_unlocks.extend(record_progress(pdata, "pets_expedition", "pet_loot"))
        await persist_zenith_state()
        unlock_text = format_unlock_notification(expedition_unlocks)
        await ctx.send(
            f"🎁 **PET RETURNED!** Membawa pulang **{reward_coins} 🪙**!"
            + (f"\n{unlock_text}" if unlock_text else "")
        )

    @commands.hybrid_command(name="explore", aliases=["dungeon", "ex"], description="Jelajahi dungeon untuk koin & material")
    async def explore_dungeon(ctx):
        pdata = get_user(ctx.author.id)
        now = datetime.now()
        rest_until = active_camp_rest(pdata, now)
        if rest_until:
            await ctx.send(f"🏕️ Camp rest sampai <t:{int(rest_until.timestamp())}:R>. Gunakan `!camp pay` untuk pulih sekarang.")
            return
        if pdata["hp"] <= 0:
            await ctx.send("❌ Hunter faint. Gunakan potion di camp sebelum menjelajah dungeon.")
            return

        gym_state = pdata.setdefault(
            "lifestyle_gym",
            {"energy": 100, "cooldown_until": 0, "rested_until": 0}
        )
        is_rested = gym_state.get("rested_until", 0) > now.timestamp()
        energy_cost = 23 if is_rested else 30
        if gym_state.get("energy", 100) < energy_cost:
            await ctx.send(
                f"⚡ Energi kurang: **{gym_state.get('energy', 100)}/100**. "
                f"Butuh **{energy_cost} energi**; pulihkan dengan `!gym start`."
            )
            return
        gym_state["energy"] -= energy_cost

        floors = random.randint(2, 5)
        total_coins = 0
        collected_materials = []
        event_log = []
        fainted = False
        treasure_count = 0
        enemy_count = 0

        for f in range(1, floors + 1):
            event_type = random.choices(
                ["treasure", "monster", "trap"], weights=[35, 45, 20]
            )[0]
            if event_type == "treasure":
                found = random.randint(120, 260) + f * 30
                total_coins += found
                treasure_count += 1
                event_log.append(f"🏰 **Lantai {f}:** Menemukan peti harta berisi **{found} 🪙**!")
            elif event_type == "monster":
                target = random.choice(HUNT_MONSTER_DATABASE[:15])
                guard = {
                    **target,
                    "name": f"Dungeon {target['name']}",
                    "hp": 120 + f * 45,
                    "atk": 14 + f * 5,
                    "reward_coin": 0,
                    "exp": 0
                }
                combat = resolve_hunt_combat(pdata, guard)
                event_log.append(
                    f"⚔️ **Lantai {f}:** {target['icon']} {guard['name']} — "
                    f"{'dikalahkan' if combat['success'] else 'mengalahkanmu'} "
                    f"({combat['damage_dealt']} damage dealt / {combat['damage_taken']} diterima)."
                )
                if combat["success"]:
                    total_coins += random.randint(90, 180) + f * 25
                    collected_materials.append(target["drop"])
                    enemy_count += 1
                elif combat["fainted"]:
                    fainted = True
                    break
            else:
                damage = random.randint(8, 15) + f * 3
                pdata["hp"] = max(0, pdata["hp"] - damage)
                event_log.append(f"⚠️ **Lantai {f}:** Jebakan mengenai Hunter — **-{damage} HP**.")
                if pdata["hp"] <= 0:
                    fainted = True
                    break

        faint_count = record_hunter_faint(pdata) if fainted else None
        embed = discord.Embed(
            title="🗡️ ROGUELIKE DUNGEON EXPEDITION",
            description="\n".join(event_log),
            color=0xE74C3C if fainted else 0x3498DB
        )
        embed.add_field(name="❤️ Hunter HP", value=get_hp_bar(pdata["hp"], pdata["max_hp"]), inline=True)
        embed.add_field(
            name="⚡ Stamina Ekspedisi",
            value=f"-{energy_cost} energi • tersisa **{gym_state['energy']}/100**"
                 + (" • Well-Rested aktif ✨" if is_rested else ""),
            inline=True
        )
        if fainted:
            if faint_count >= 3:
                embed.add_field(name="🏕️ CAMP REST LOCKED", value="Faint ke-3 hari ini. Istirahat 3 jam atau `!camp pay` (1.000 koin); keduanya kembali dengan 10/100 HP.", inline=False)
            else:
                embed.add_field(name="💀 Expedition Failed", value=f"Faint ke-{faint_count}/3 hari ini. Loot run hilang; Felyne membawamu ke camp dengan **10/100 HP**.", inline=False)
        else:
            pdata["coins"] += total_coins
            pdata["inventory"].extend(collected_materials)
            exploration_unlocks = []
            exploration_unlocks.extend(record_progress(pdata, "exploration", "explore_success"))
            exploration_unlocks.extend(record_progress(pdata, "exploration", "explore_survival"))
            exploration_unlocks.extend(record_progress(pdata, "exploration", "explore_depth", floors))
            exploration_unlocks.extend(record_progress(pdata, "exploration", "explore_reward"))
            if treasure_count:
                exploration_unlocks.extend(record_progress(pdata, "exploration", "explore_treasure", treasure_count))
            if enemy_count:
                exploration_unlocks.extend(record_progress(pdata, "exploration", "explore_boss", enemy_count))
            embed.add_field(name="💰 Loot", value=f"**+{total_coins} Zen Coins**", inline=True)
            embed.add_field(
                name="🧱 Material",
                value=", ".join(collected_materials) if collected_materials else "Tidak menemukan material.",
                inline=False
            )
            unlock_text = format_unlock_notification(exploration_unlocks)
            if unlock_text:
                embed.add_field(name="🏆 Achievement Unlocked", value=unlock_text[:1024], inline=False)
        pdata["heal_uses"] = 0
        await persist_zenith_state()
        await ctx.send(embed=embed)

    @commands.hybrid_command(name="draw", aliases=["gacha", "d"], description="Gacha kartu (200 koin)")
    async def draw_card(ctx):
        pdata = get_user(ctx.author.id)
        if pdata["coins"] < 200:
            await ctx.send("⚠️ Biaya gacha kartu adalah **200 🪙**!")
            return
        pdata["coins"] -= 200

        drawn_card = random.choices(CARD_POOL, weights=[c["chance"] for c in CARD_POOL])[0]
        pdata["cards"].append(drawn_card["name"])
        card_unlocks = record_progress(pdata, "cards_gacha", "card_draw")
        if drawn_card["name"] not in pdata["cards"][:-1]:
            card_unlocks.extend(record_progress(pdata, "cards_gacha", "unique_card"))
            if len(set(pdata["cards"])) >= len(CARD_POOL):
                card_unlocks.extend(record_progress(pdata, "cards_gacha", "binder_complete"))
                card_unlocks.extend(record_progress(pdata, "cards_gacha", "card_set"))
        else:
            card_unlocks.extend(record_progress(pdata, "cards_gacha", "card_duplicate"))
        daily_dates = pdata.setdefault("achievement_daily_dates", {})
        today = datetime.now().date().isoformat()
        if daily_dates.get("cards_gacha") != today:
            daily_dates["cards_gacha"] = today
            card_unlocks.extend(record_progress(pdata, "cards_gacha", "collection_streak"))
        if str(drawn_card["rarity"]).casefold() not in {"common", "normal"}:
            card_unlocks.extend(record_progress(pdata, "cards_gacha", "rare_card"))
        await persist_zenith_state()
        result_text = f"🎴 **{ctx.author.display_name}** menarik gacha dan mendapat **{drawn_card['icon']} {drawn_card['name']}** (`{drawn_card['rarity']}`)!"
        unlock_text = format_unlock_notification(card_unlocks)
        await ctx.send(result_text + (f"\n{unlock_text}" if unlock_text else ""))

    @commands.hybrid_command(name="binder", aliases=["cards"], description="Lihat binder kartu yang dikoleksi")
    async def view_binder(ctx):
        pdata = get_user(ctx.author.id)
        if not pdata["cards"]:
            await ctx.send("🎴 Binder kamu kosong!")
            return
        await ctx.send(f"🎴 **Binder Kartu:** " + ", ".join(pdata["cards"]))

    @commands.hybrid_command(name="leaderboard", aliases=["lb", "leaderboards", "papanperingkat"], description="Leaderboard RPG (hr/wealth/hunts/achievements/titles/crowns/overall [game])")
    async def rpg_leaderboard(ctx, category: str = "hr", game: str = None):
        bot_ids = {
            member.id for member in getattr(ctx.guild, "members", ())
            if member.bot
        }
        candidates = [
            (user_id, pdata)
            for user_id, pdata in user_data.items()
            if isinstance(user_id, int) and user_id not in bot_ids
        ]
        aliases = {
            "rank": "hr", "koin": "wealth", "coins": "wealth", "money": "wealth",
            "hunt": "hunts", "title": "titles", "achievement": "achievements",
            "achieve": "achievements", "crown": "crowns", "overall_score": "overall",
        }
        category = aliases.get(category.casefold(), category.casefold())
        game_aliases = {
            "mh": "monster_hunter", "rpg": "monster_hunter",
            "mine": "mining_crafting", "crafting": "mining_crafting",
            "cards": "cards_gacha", "pet": "pets_expedition",
            "race": "drag_racing", "pc": "pc_building",
            "fishfarm": "fish_farm", "auction": "booth_auction",
        }
        game_key = game_aliases.get(game.casefold(), game.casefold()) if game else None
        if category == "achievements" and game:
            category, game_key = game_key, None
        if category in GAME_SYSTEMS:
            game_key = category
            category = "game"
        rankings = {
            "hr": ("Hunter Rank", lambda data: data.get("hr", 1), "HR"),
            "wealth": ("Kekayaan", lambda data: data.get("coins", 0) + data.get("bank", 0), "Coins"),
            "hunts": ("Hunt Sukses", lambda data: data.get("hunt_wins", 0), "Hunt"),
            "titles": ("Title Dimiliki", lambda data: len(set(data.get("titles", []))), "Title"),
            "crowns": (
                "Crown Collector",
                lambda data: sum(
                    int(record.get("silver_crowns", 0)) + 2 * int(record.get("gold_crowns", 0))
                    for record in data.get("monster_hunts", {}).values()
                ),
                "Crown pts",
            ),
            "achievements": ("Achievement Terbuka", lambda data: unlocked_count(data), "Achievement"),
            "game": (
                f"{GAME_SYSTEMS[game_key]['title']} Achievements" if game_key in GAME_SYSTEMS else "Game Achievements",
                lambda data: unlocked_count(data, game_key) if game_key in GAME_SYSTEMS else 0,
                "Achievement",
            ),
        }
        if category == "overall":
            component_functions = [
                ("hr", lambda data: data.get("hr", 1)),
                ("wealth", lambda data: data.get("coins", 0) + data.get("bank", 0)),
                ("hunts", lambda data: data.get("hunt_wins", 0)),
                ("titles", lambda data: len(set(data.get("titles", [])))),
                ("crowns", lambda data: sum(
                    int(record.get("silver_crowns", 0)) + 2 * int(record.get("gold_crowns", 0))
                    for record in data.get("monster_hunts", {}).values()
                )),
            ] + [
                (game_key, lambda data, key=game_key: unlocked_count(data, key))
                for game_key in GAME_SYSTEMS
            ]
            scores = {user_id: achievement_points(data) for user_id, data in candidates}
            for _, metric in component_functions:
                ordered = sorted(
                    (row for row in candidates if metric(row[1]) > 0),
                    key=lambda row: (-metric(row[1]), row[0]),
                )
                for position, (user_id, _) in enumerate(ordered[:10]):
                    scores[user_id] += 10 - position
            scores_by_record = {
                id(data): scores[user_id]
                for user_id, data in candidates
            }
            rankings["overall"] = (
                "Overall Zenith Score",
                lambda data, score_map=scores_by_record: score_map.get(id(data), 0),
                "points",
            )
        if category not in rankings:
            await ctx.send(
                "Pilih `hr`, `wealth`, `hunts`, `achievements`, `titles`, `crowns`, `overall`, "
                "atau nama sistem achievement. Contoh: `!leaderboard achievements monster_hunter`."
            )
            return
        if category == "game" and game_key not in GAME_SYSTEMS:
            await ctx.send("🎮 Sistem game tidak ditemukan. Lihat nama kategori dengan `!achievements`.")
            return

        metric_name, metric, unit = rankings[category]
        candidates = [(user_id, pdata, metric(pdata)) for user_id, pdata in candidates]
        candidates.sort(key=lambda row: (-row[2], row[0]))
        top_players = candidates[:10]
        if not top_players:
            await ctx.send("📊 Belum ada catatan Hunter untuk ditampilkan.")
            return

        lines = []
        previous_value = None
        displayed_rank = 0
        for index, (user_id, pdata, value) in enumerate(top_players, start=1):
            if value != previous_value:
                displayed_rank = index
                previous_value = value
            member = ctx.guild.get_member(user_id) if ctx.guild else None
            display = member.display_name if member else f"Hunter {user_id}"
            medal = ("🥇", "🥈", "🥉")[displayed_rank - 1] if displayed_rank <= 3 else f"`#{displayed_rank}`"
            lines.append(f"{medal} **{display}** — `{value:,} {unit}`")

        embed = discord.Embed(
            title=f"🏆 ZENITH RPG LEADERBOARD — {metric_name.upper()}",
            description="\n".join(lines),
            color=0xF1C40F
        )
        embed.set_footer(
            text="Top 10 posisi memberi 10–1 poin Overall; achievement memberi AP. "
                 "Gunakan !leaderboard [system] atau achievements <system>."
        )
        await ctx.send(embed=embed)

    @commands.hybrid_command(name="king", aliases=["tahta", "kudeta"], description="King of the Hill (status/pay/duel/coup/challenge)")
    async def king_of_the_hill(ctx, action: str = "status"):
        user_id = ctx.author.id
        pdata = get_user(user_id)
        now = datetime.now()
        action = action.lower()
        if action not in {"status", "pay", "coup", "duel", "challenge"}:
            await ctx.send("Gunakan `!king`, `!king pay` untuk kudeta 5.000 koin, atau `!king duel` untuk tantang Raja.")
            return

        reigning_id = king_state["current_king_id"]
        income_message = None
        last_claim = king_state["last_income_claim"] or king_state["crowned_at"]
        if reigning_id is not None and last_claim is not None:
            elapsed_hours = min(24, int((now - last_claim).total_seconds() // 3600))
            if elapsed_hours > 0:
                income = elapsed_hours * 50
                get_user(reigning_id)["coins"] += income
                king_state["last_income_claim"] = last_claim + timedelta(hours=elapsed_hours)
                income_message = f"💰 Tahta menghasilkan **+{income} 🪙** untuk Raja ({elapsed_hours} jam)."

        if action == "status":
            if reigning_id is None:
                embed = discord.Embed(
                    title="👑 TAHTA ZENITH MENUNGGU SANG PENGUASA",
                    description="Belum ada Raja yang memerintah. Jadilah yang pertama dengan kudeta seharga **5.000 🪙**.",
                    color=0x5865F2
                )
            else:
                shield_until = king_state.get("shield_until")
                shield_line = (
                    f"🛡️ Perlindungan tahta: <t:{int(shield_until.timestamp())}:R>"
                    if shield_until and now < shield_until else "⚔️ Tahta terbuka untuk kudeta."
                )
                embed = discord.Embed(
                    title="👑 SINGGASANA AGUNG ZENITH",
                    description=(
                        f"✨ Seluruh penghormatan bagi **<@{reigning_id}>**, "
                        f"Raja Zenith yang berdaulat! ✨\n\n"
                        f"🏰 Penguasa: **{king_state['current_king_name']}**\n"
                        f"💰 Pemasukan tahta: **50 🪙/jam** (maks. 24 jam per klaim)\n"
                        f"{shield_line}\n"
                        "⚔️ Kudeta langsung: `!king pay` (**5.000 🪙**) • Tantangan: `!king duel` (gratis)"
                    ),
                    color=0xFFD700
                )
            if income_message:
                embed.add_field(name="💰 Kas Kerajaan", value=income_message, inline=False)
            embed.set_footer(text="Tahta ZGSX • Kemuliaan diraih, kekuasaan dipertahankan")
            await ctx.send(embed=embed, allowed_mentions=discord.AllowedMentions.none())
            return

        if reigning_id == user_id:
            await ctx.send("👑 Kamu adalah Raja yang sedang berdaulat. Tahta dan pemasukan kerajaan milikmu.")
            return

        shield_until = king_state.get("shield_until")
        if reigning_id is not None and shield_until and now < shield_until:
            await ctx.send(
                f"🛡️ Raja baru dilindungi tahta sampai <t:{int(shield_until.timestamp())}:R>. "
                "Kudeta bayar maupun duel belum dapat dimulai."
            )
            return

        if action == "duel" or action == "challenge":
            if reigning_id is None:
                await ctx.send("⚠️ Belum ada Raja untuk ditantang. Jadilah Raja pertama dengan `!king pay` (5.000 koin).")
                return
            king_data = get_user(reigning_id)
            result = resolve_king_duel(
                pdata, king_data, ctx.author.display_name, king_state["current_king_name"]
            )
            record_progress(pdata, "pvp_king", "duel_play")
            record_progress(king_data, "pvp_king", "duel_play")
            king_unlocks = []
            embed = discord.Embed(
                title="⚔️ DUEL TAHTA — PEREBUTAN SINGGASANA",
                description="\n".join(result["logs"]),
                color=0xE74C3C if result["winner"] == 1 else 0x2ECC71
            )
            embed.add_field(
                name=f"⚔️ {ctx.author.display_name}",
                value=f"{pdata['weapon']['name']} • {pdata['armor']['name']} • HR {pdata['hr']}\n❤️ HP duel: **{result['fighters'][0]['hp']}/100**",
                inline=True
            )
            embed.add_field(
                name=f"👑 {king_state['current_king_name']}",
                value=f"{king_data['weapon']['name']} • {king_data['armor']['name']} • HR {king_data['hr']}\n❤️ HP duel: **{result['fighters'][1]['hp']}/100**",
                inline=True
            )
            if result["winner"] == 0:
                king_unlocks.extend(record_streak_progress(pdata, "pvp_king", "pvp_streak", True))
                record_streak_progress(king_data, "pvp_king", "pvp_streak", False)
                king_unlocks.extend(record_progress(pdata, "pvp_king", "duel_win"))
                king_unlocks.extend(record_progress(pdata, "pvp_king", "king_duel_win"))
                king_unlocks.extend(record_progress(pdata, "pvp_king", "king_coup"))
                king_unlocks.extend(record_progress(pdata, "pvp_king", "king_tenure"))
                king_state.update({
                    "current_king_id": user_id,
                    "current_king_name": ctx.author.display_name,
                    "cost": 5000,
                    "crowned_at": now,
                    "last_income_claim": now,
                    "shield_until": now + timedelta(minutes=10)
                })
                embed.add_field(
                    name="🏆 RAJA BARU DINOBATKAN!",
                    value=f"Seluruh realm bersorak! **{ctx.author.mention}** merebut mahkota dan mendapat shield **10 menit**.",
                    inline=False
                )
            elif result["winner"] == 1:
                record_streak_progress(pdata, "pvp_king", "pvp_streak", False)
                king_unlocks.extend(record_streak_progress(king_data, "pvp_king", "pvp_streak", True))
                king_unlocks.extend(record_progress(king_data, "pvp_king", "duel_win"))
                king_unlocks.extend(record_progress(king_data, "pvp_king", "king_defense"))
                embed.add_field(
                    name="🛡️ SANG RAJA BERTAHAN",
                    value=f"Mahkota tetap milik **{king_state['current_king_name']}**. Tantangan duel berikutnya tetap terbuka selama tak ada shield.",
                    inline=False
                )
            else:
                embed.add_field(name="🤝 HASIL SERI", value="Tidak ada perubahan tahta; duel berakhir imbang.", inline=False)
            unlock_text = format_unlock_notification(king_unlocks)
            if unlock_text:
                embed.add_field(name="🏆 Achievement Unlocked", value=unlock_text[:1024], inline=False)
            embed.set_footer(text="Duel memakai stat sementara; HP hunt dan inventory tidak berubah.")
            await persist_zenith_state()
            await ctx.send(embed=embed, allowed_mentions=discord.AllowedMentions.none())
            return

        cost = 5000
        if pdata["coins"] < cost:
            await ctx.send(f"🪙 Kudeta langsung membutuhkan **{cost} koin** dari wallet. Tantang Raja gratis dengan `!king duel`.")
            return

        pdata["coins"] -= cost
        coup_unlocks = record_progress(pdata, "pvp_king", "king_coup")
        coup_unlocks.extend(record_progress(pdata, "pvp_king", "king_tenure"))
        old_king_name = king_state["current_king_name"] if reigning_id is not None else None
        king_state.update({
            "current_king_id": user_id,
            "current_king_name": ctx.author.display_name,
            "cost": 5000,
            "crowned_at": now,
            "last_income_claim": now,
            "shield_until": now + timedelta(minutes=10)
        })
        embed = discord.Embed(
            title="👑⚔️ KUDETA TAHTA ZENITH BERHASIL! ⚔️👑",
            description=(
                f"🏆 Dengan pengorbanan **5.000 🪙**, **{ctx.author.mention}** merebut singgasana!\n"
                + (f"Mahkota kini berpindah dari **{old_king_name}** kepada penguasa baru.\n" if old_king_name else "")
                + "✨ Seluruh realm menyambut Raja Zenith yang baru! ✨"
            ),
            color=0xFFD700
        )
        embed.add_field(
            name="🛡️ Perlindungan Kerajaan",
            value="Tahta terlindungi selama **10 menit** • Penghasilan pasif **50 🪙/jam**.",
            inline=False
        )
        embed.set_footer(text="Tantang duel gratis setelah perlindungan tahta berakhir: !king duel")
        unlock_text = format_unlock_notification(coup_unlocks)
        if unlock_text:
            embed.add_field(name="🏆 Achievement Unlocked", value=unlock_text[:1024], inline=False)
        await persist_zenith_state()
        await ctx.send(embed=embed, allowed_mentions=discord.AllowedMentions.none())

    @commands.hybrid_command(name="rob", aliases=["rampok", "maling"], description="Curi koin user lain (tag @user, cooldown 1m)")
    async def rob_user(ctx, target: discord.Member = None):
        if not target or target.bot or target == ctx.author:
            await ctx.send("⚠️ Tag member lawan!")
            return

        pdata = get_user(ctx.author.id)
        tdata = get_user(target.id)

        if tdata["coins"] < 100 or pdata["coins"] < 100:
            await ctx.send("🛑 Minimal dompet kedua pemain punya 100 Coins! Koin di bank aman dari pencurian.")
            return

        if random.randint(1, 100) <= 40:
            stolen = random.randint(int(tdata["coins"] * 0.1), int(tdata["coins"] * 0.3))
            tdata["coins"] -= stolen
            pdata["coins"] += stolen
            await ctx.send(f"🥷 **AKSI SUKSES!** Merampok **{stolen} 🪙** dari **{target.display_name}**!")
        else:
            pdata["coins"] -= 100
            tdata["coins"] += 100
            await ctx.send(f"🚨 **AKSI GAGAL!** Membayar denda **100 🪙** ke **{target.display_name}**!")

    @commands.hybrid_command(name="deposit", aliases=["setor"], description="Setor koin dari dompet ke bank aman")
    async def deposit_coins(ctx, amount: int = 0):
        pdata = get_user(ctx.author.id)
        if amount <= 0:
            await ctx.send("Gunakan `!deposit <jumlah>` dengan jumlah positif.")
            return
        if pdata["coins"] < amount:
            await ctx.send("🪙 Saldo dompet tidak cukup untuk deposit tersebut.")
            return
        pdata["coins"] -= amount
        pdata["bank"] += amount
        await ctx.send(f"🏦 Berhasil setor **{amount} koin**. Dompet: **{pdata['coins']}** • Bank aman: **{pdata['bank']}**.")

    @commands.hybrid_command(name="withdraw", aliases=["tarik"], description="Tarik koin dari bank ke dompet")
    async def withdraw_coins(ctx, amount: int = 0):
        pdata = get_user(ctx.author.id)
        if amount <= 0:
            await ctx.send("Gunakan `!withdraw <jumlah>` dengan jumlah positif.")
            return
        if pdata["bank"] < amount:
            await ctx.send("🏦 Saldo bank tidak cukup untuk penarikan tersebut.")
            return
        pdata["bank"] -= amount
        pdata["coins"] += amount
        await ctx.send(f"🏦 Berhasil tarik **{amount} koin**. Dompet: **{pdata['coins']}** • Bank aman: **{pdata['bank']}**.")

    @commands.hybrid_command(name="bank", aliases=["vault"], description="Lihat saldo dompet & bank aman")
    async def show_bank(ctx):
        pdata = get_user(ctx.author.id)
        await ctx.send(
            f"🏦 **ZENITH BANK**\nDompet: **{pdata['coins']} koin** (dapat dirampok)\n"
            f"Tabungan aman: **{pdata['bank']} koin** (tidak bisa dirampok)\n"
            "Gunakan `!deposit <jumlah>` atau `!withdraw <jumlah>`."
        )

    @commands.hybrid_command(name="give", aliases=["gift", "transfer"], description="Transfer koin/item ke user lain (@user coins/item <jumlah/nama>)")
    async def give_item_or_coins(
        ctx,
        recipient: discord.Member = None,
        kind: str = None,
        *,
        details: str = None
    ):
        if not recipient or recipient.bot or recipient.id == ctx.author.id:
            await ctx.send("Tag pemain lain (bukan bot/diri sendiri): `!give @user coins <jumlah>` atau `!give @user item <nama> [jumlah]`.")
            return
        if not kind or not details:
            await ctx.send("Contoh: `!give @user coins 100` • `!give @user item Rathalos Scale 2`.")
            return
        sender = get_user(ctx.author.id)
        receiver = get_user(recipient.id)
        if kind.lower() in {"coin", "coins", "koin", "uang"}:
            try:
                amount = int(details)
            except ValueError:
                await ctx.send("Jumlah koin harus berupa angka bulat.")
                return
            if amount <= 0:
                await ctx.send("Jumlah hadiah harus lebih dari 0.")
                return
            if sender["coins"] < amount:
                await ctx.send("🪙 Saldo dompet tidak cukup; saldo bank tidak dapat ditransfer.")
                return
            sender["coins"] -= amount
            receiver["coins"] += amount
            await ctx.send(f"🎁 **{ctx.author.display_name}** memberi **{amount} koin** kepada **{recipient.display_name}**.")
            update_quest_progress(sender, "give")
            return

        if kind.lower() not in {"item", "barang"}:
            await ctx.send("Pilih jenis transfer `coins` atau `item`.")
            return
        parts = details.rsplit(" ", 1)
        quantity = 1
        item_name = details
        if len(parts) == 2 and parts[1].isdigit():
            item_name, quantity = parts[0], int(parts[1])
        if quantity <= 0:
            await ctx.send("Jumlah item harus lebih dari 0.")
            return
        item = next((owned for owned in sender["inventory"] if owned.lower() == item_name.lower()), None)
        if not item:
            await ctx.send(f"❌ Item **{item_name}** tidak ada di inventory.")
            return
        if item in {"Deviant Medal"}:
            await ctx.send("🔒 Deviant Medal adalah material bound dan tidak dapat ditransfer.")
            return
        available = sender["inventory"].count(item)
        if available < quantity:
            await ctx.send(f"❌ Kamu punya **{available}x {item}**, tidak cukup untuk transfer {quantity}.")
            return
        for _ in range(quantity):
            sender["inventory"].remove(item)
        receiver["inventory"].extend([item] * quantity)
        await ctx.send(f"🎁 **{ctx.author.display_name}** memberi **{item} x{quantity}** kepada **{recipient.display_name}**.")
        update_quest_progress(sender, "give")

    @commands.hybrid_command(name="partner", aliases=["pair", "pasangan"], description="Kelola partner (status/@user [Brother/Bestie/Bucin])")
    async def manage_partner(ctx, target: discord.Member = None, *, status: str = None):
        pdata = get_user(ctx.author.id)
        if target is None:
            partner_id = pdata.get("partner_id")
            if partner_id:
                await ctx.send(f"🤝 Partner: <@{partner_id}> • Status: **{pdata.get('partner_status', 'Bestie')}**. Akhiri dengan `!partner_end`.")
                return
            incoming = partner_requests.get(ctx.author.id)
            if incoming:
                await ctx.send(
                    f"💌 <@{incoming['from_id']}> mengajakmu menjadi **{incoming['status']}**. "
                    "Terima dengan `!partner_accept`."
                )
            else:
                await ctx.send("🤝 Belum ada partner. Gunakan `!partner @user [Brother/Bestie/Bucin]`.")
            return
        if target.bot or target.id == ctx.author.id:
            await ctx.send("Pilih pemain lain yang bukan bot sebagai partner.")
            return
        target_data = get_user(target.id)
        if pdata.get("partner_id") or target_data.get("partner_id"):
            await ctx.send("❌ Salah satu hunter sudah memiliki partner aktif.")
            return
        normalized_status = (status or "Bestie").strip().lower().replace(" ", "")
        statuses = {
            "brother": "Brother", "bro": "Brother",
            "bestie": "Bestie", "friend": "Bestie", "justfriends": "Bestie",
            "bucin": "Bucin"
        }
        if normalized_status not in statuses:
            await ctx.send("Status yang tersedia: `Brother`, `Bestie`, atau `Bucin`.")
            return
        if target.id in partner_requests:
            pending = partner_requests[target.id]
            if pending["from_id"] == ctx.author.id:
                await ctx.send("💌 Undangan partner sudah menunggu jawaban. <@{}> bisa memakai `!partner_accept`.".format(target.id))
            else:
                await ctx.send("❌ Target sudah memiliki undangan partner lain yang belum dijawab.")
            return
        partner_requests[target.id] = {
            "from_id": ctx.author.id,
            "status": statuses[normalized_status],
            "created_at": datetime.now()
        }
        await ctx.send(
            f"💌 Undangan **{statuses[normalized_status]}** dikirim ke **{target.display_name}**. "
            f"Mereka harus memakai `!partner_accept`; bonus hunt +5% hanya berlaku jika kalian memilih target yang sama di channel ini."
        )

    @commands.hybrid_command(name="partner_accept", aliases=["paccept", "terimapartner"], description="Terima undangan partner")
    async def accept_partner(ctx):
        invitation = partner_requests.get(ctx.author.id)
        if not invitation:
            await ctx.send("Tidak ada undangan partner yang menunggumu. Cek `!partner`.")
            return
        requester_id = invitation["from_id"]
        requester = get_user(requester_id)
        accepted = get_user(ctx.author.id)
        if requester.get("partner_id") or accepted.get("partner_id"):
            del partner_requests[ctx.author.id]
            await ctx.send("❌ Undangan kedaluwarsa karena salah satu Hunter sudah memiliki partner.")
            return
        requester["partner_id"] = ctx.author.id
        requester["partner_status"] = invitation["status"]
        accepted["partner_id"] = requester_id
        accepted["partner_status"] = invitation["status"]
        del partner_requests[ctx.author.id]
        await ctx.send(
            f"🤝 **{ctx.author.display_name}** dan <@{requester_id}> kini partner **{invitation['status']}**! "
            "Bonus +5% koin aktif saat keduanya memilih target hunt yang sama di channel yang sama."
        )

    @commands.hybrid_command(name="partner_end", aliases=["pbreak", "putuspartner"], description="Putus hubungan partner")
    async def end_partner(ctx):
        pdata = get_user(ctx.author.id)
        partner_id = pdata.get("partner_id")
        if not partner_id:
            await ctx.send("Kamu belum memiliki partner aktif.")
            return
        partner = get_user(partner_id)
        pdata["partner_id"] = None
        pdata["partner_status"] = None
        if partner.get("partner_id") == ctx.author.id:
            partner["partner_id"] = None
            partner["partner_status"] = None
        await ctx.send(f"🤝 Hubungan partner dengan <@{partner_id}> telah diakhiri.")

    @commands.hybrid_command(name="minesweeper", aliases=["bom"], description="Minesweeper 1-5 (pilih angka aman)")
    async def minesweeper_game(ctx, bet: int = 100):
        pdata = get_user(ctx.author.id)
        if bet <= 0 or pdata["coins"] < bet:
            await ctx.send("⚠️ Saldo tidak cukup!")
            return

        pdata["coins"] -= bet
        casino_unlocks = record_progress(pdata, "casino", "casino_play")
        bomb_pos = random.randint(1, 5)
        await ctx.send(f"💣 **MINESWEEPER** | Pilih angka **1 sampai 5** di chat!")

        def check(m):
            return m.channel == ctx.channel and m.author == ctx.author and m.content.isdigit()

        try:
            msg = await bot.wait_for("message", timeout=20.0, check=check)
            choice = int(msg.content)
            if choice == bomb_pos:
                record_streak_progress(pdata, "casino", "casino_streak", False)
                await ctx.send(f"💥 **BOOM!** Angka **{choice}** berisi BOM! Taruhan **{bet} 🪙** hangus!")
            else:
                pdata["coins"] += bet * 2
                casino_unlocks.extend(record_progress(pdata, "casino", "minesweeper_win"))
                casino_unlocks.extend(record_progress(pdata, "casino", "casino_win"))
                casino_unlocks.extend(record_progress(pdata, "casino", "casino_profit"))
                casino_unlocks.extend(record_streak_progress(pdata, "casino", "casino_streak", True))
                await ctx.send(f"🎉 **AMAN!** Memenangkan **{bet * 2} 🪙**!")
        except asyncio.TimeoutError:
            pdata["coins"] += bet
            record_streak_progress(pdata, "casino", "casino_streak", False)
            await ctx.send("⏰ Waktu habis!")
        await persist_zenith_state()
        unlock_text = format_unlock_notification(casino_unlocks)
        if unlock_text:
            await ctx.send(unlock_text)

    @commands.hybrid_command(name="mine", aliases=["tambang", "m"], description="Tambang untuk resource & koin")
    async def mine_resource(ctx):
        pdata = get_user(ctx.author.id)
        got_item = random.choices(MINE_LOOT, weights=[i["chance"] for i in MINE_LOOT])[0]
        pdata["inventory"].append(got_item["name"])
        pdata["coins"] += got_item["value"]
        update_quest_progress(pdata, "mine")
        mine_unlocks = record_progress(pdata, "mining_crafting", "mine_success")
        mine_unlocks.extend(record_progress(pdata, "mining_crafting", "ore_found"))
        mine_unlocks.extend(record_progress(pdata, "mining_crafting", "coins_earned"))
        await persist_zenith_state()
        unlock_text = format_unlock_notification(mine_unlocks)
        await ctx.send(
            f"⛏️ Menambang dan mendapatkan **{got_item['name']}** (+{got_item['value']} 🪙)!"
            + (f"\n{unlock_text}" if unlock_text else "")
        )

    @commands.hybrid_command(name="inventory", aliases=["inv", "tas", "i"], description="Lihat inventory & koin")
    async def show_inventory(ctx):
        pdata = get_user(ctx.author.id)
        inv = pdata["inventory"]
        if not inv:
            await ctx.send("🎒 Tas masih kosong!")
            return

        counts = {}
        for item in inv:
            counts[item] = counts.get(item, 0) + 1

        inv_str = "\n".join([f"• **{item}** x{count}" for item, count in counts.items()])
        embed = discord.Embed(title=f"🎒 INVENTORY — {ctx.author.display_name}", description=f"**Koin:** {pdata['coins']} 🪙\n\n{inv_str}", color=0x9B59B6)
        await ctx.send(embed=embed)

    @commands.hybrid_command(name="zenith_profile", aliases=["profile", "zprofile", "prof", "p"], description="Lihat profil hunter (HR, gear, title, koin, dsb)")
    async def zenith_profile(ctx, target: discord.Member = None):
        member = target or ctx.author
        pdata = get_user(member.id)

        embed = discord.Embed(title="💳 HUNTER CITIZEN CARD", color=0x3498DB)
        embed.set_thumbnail(url=member.display_avatar.url)
        embed.add_field(name="👤 Hunter Name", value=f"`{member.name}`", inline=True)
        active_title = pdata.get("active_title")
        title_value = f"**{active_title}**" if active_title in pdata["titles"] else "Belum dilengkapi"
        if pdata["titles"]:
            title_value += "\nDimiliki: " + ", ".join(pdata["titles"])
        else:
            title_value += "\nBeli title di `!shop` agar muncul di kartu hunter."
        embed.add_field(name="👑 Hunter Title", value=title_value, inline=True)
        exp_to_next = 0 if pdata["hr"] >= 999 else 150 + ((pdata["hr"] - 1) * 50)
        embed.add_field(
            name="🎖️ Hunter Rank",
            value=f"**HR {pdata['hr']}**\nEXP {pdata['hr_exp']}/{exp_to_next}",
            inline=True
        )
        embed.add_field(name="💰 Zen Coins", value=f"**{pdata['coins']} 🪙**", inline=True)
        gym_state = pdata.get("lifestyle_gym", {})
        embed.add_field(
            name="🏦 Simpanan & Nilai Hunter",
            value=f"Bank **{pdata['bank']} 🪙** • Total kekayaan **{pdata['coins'] + pdata['bank']} 🪙**",
            inline=True
        )
        embed.add_field(name="❤️ HP Status", value=get_hp_bar(pdata["hp"], pdata["max_hp"]), inline=False)
        rested_until = gym_state.get("rested_until", 0)
        rested_text = f" • Well-Rested <t:{int(rested_until)}:R>" if rested_until > datetime.now().timestamp() else ""
        embed.add_field(
            name="⚡ Stamina",
            value=f"**{gym_state.get('energy', 100)}/100** energi{rested_text} • `!gym`",
            inline=True
        )
        weapon = pdata["weapon"]
        armor = pdata["armor"]
        embed.add_field(
            name="⚔️ Weapon",
            value=f"`{weapon['name']}` · Lv.{weapon.get('level', 1)}/5\n{weapon['type']} • ATK {weapon['atk']} • {weapon['elem'].capitalize()} {weapon['elem_atk']}",
            inline=True
        )
        resistance = " ".join(f"{element[:1].upper()} {value:+d}" for element, value in armor["res"].items())
        embed.add_field(
            name="🛡️ Armor Set",
            value=f"`{armor['name']}` · Lv.{armor.get('level', 1)}/7\nDEF {armor['def']} • {resistance}",
            inline=True
        )
        embed.add_field(
            name="📊 Stat Bonus",
            value=f"Damage HR: +{min(30, pdata['hr'] // 20)} • Defense HR: +{min(20, pdata['hr'] // 40)}\nGear dimiliki: {len(pdata['owned_weapons'])} senjata / {len(pdata['owned_armors'])} set",
            inline=False
        )
        embed.add_field(
            name="📜 Catatan Guild",
            value=f"🏆 Hunt sukses **{pdata['hunt_wins']}** • 💀 Faint sepanjang karier **{pdata['faints_total']}** • Hari ini **{pdata['faints_today']}/3**",
            inline=False
        )
        monster_hunts = pdata.get("monster_hunts", {})
        silver_crowns = sum(int(record.get("silver_crowns", 0)) for record in monster_hunts.values())
        gold_crowns = sum(int(record.get("gold_crowns", 0)) for record in monster_hunts.values())
        embed.add_field(
            name="👑 Monster Records",
            value=(
                f"Spesies diburu **{len(monster_hunts)}** • "
                f"🥈 Silver **{silver_crowns}** • 👑 Gold **{gold_crowns}**"
            ),
            inline=True,
        )
        embed.add_field(
            name="🏆 Achievements",
            value=(
                f"**{unlocked_count(pdata)}/900** terbuka • "
                f"**{achievement_points(pdata)} AP**\n`!achievements`"
            ),
            inline=True,
        )
        effect_lines = [
            f"{name}: **{uses} hunt**"
            for name, uses in pdata["hunt_effects"].items()
            if uses > 0
        ]
        embed.add_field(
            name="🎒 Hunt Effects",
            value=(
                "\n".join(effect_lines + (
                    ["🌿 Regen Potion siap untuk hunt berikutnya."]
                    if pdata.get("pending_regen_rounds", 0) else []
                ))
                if effect_lines or pdata.get("pending_regen_rounds", 0)
                else "Tidak ada buff item aktif."
            ),
            inline=True
        )
        food_buff_lines = []
        for buff_key in ("warung_flame", "warung_focus", "warung_grit"):
            buff = pdata.get("buffs", {}).get(buff_key)
            if not isinstance(buff, dict):
                continue
            try:
                remaining = int(float(buff.get("expires_at", 0)) - datetime.now().timestamp())
                amount = int(buff.get("amount", 0))
            except (TypeError, ValueError):
                continue
            if remaining > 0:
                food_buff_lines.append(
                    f"🍽️ {buff.get('label', buff_key)} +{amount}% · {remaining // 60} mnt"
                )
        embed.add_field(
            name="🍲 Buff Makanan",
            value="\n".join(food_buff_lines) if food_buff_lines else "Tidak ada buff makanan aktif.",
            inline=True
        )
        pending_meal = pdata.get("pending_hunt_meal")
        embed.add_field(
            name="🍽️ Felyne Meal",
            value=f"Siap untuk hunt berikutnya: **{pending_meal.get('name', 'Meal')}**"
            if isinstance(pending_meal, dict) else "Belum ada meal terpesan · `!meal`",
            inline=True
        )
        partner_id = pdata.get("partner_id")
        embed.add_field(
            name="🤝 Partner",
            value=f"<@{partner_id}> • {pdata.get('partner_status', 'Bestie')} (+5% koin hunt bersama)"
            if partner_id else "Belum ada partner • `!partner`",
            inline=True
        )
        embed.add_field(
            name="🏦 Keuangan Aman",
            value=f"Bank: **{pdata['bank']} koin** • `!bank`",
            inline=True
        )
        await ctx.send(embed=embed)

    @commands.hybrid_command(name="slots", aliases=["judi"], description="Slot machine (taruhan koin)")
    async def slot_machine(ctx, bet: int = 50):
        pdata = get_user(ctx.author.id)
        if bet <= 0 or pdata["coins"] < bet:
            await ctx.send("⚠️ Koin tidak cukup!")
            return

        pdata["coins"] -= bet
        casino_unlocks = record_progress(pdata, "casino", "casino_play")
        symbols = ["🐉", "💎", "🎰", "🔥", "⚡"]
        r1, r2, r3 = random.choice(symbols), random.choice(symbols), random.choice(symbols)

        await ctx.send(f"🎰 **SLOTS** | {r1} | {r2} | {r3} |")
        if r1 == r2 == r3:
            pdata["coins"] += bet * 5
            casino_unlocks.extend(record_progress(pdata, "casino", "casino_win"))
            casino_unlocks.extend(record_progress(pdata, "casino", "slot_win"))
            casino_unlocks.extend(record_progress(pdata, "casino", "casino_jackpot"))
            casino_unlocks.extend(record_progress(pdata, "casino", "casino_big_win"))
            casino_unlocks.extend(record_progress(pdata, "casino", "casino_profit"))
            casino_unlocks.extend(record_streak_progress(pdata, "casino", "casino_streak", True))
            await ctx.send(f"🎉 **JACKPOT!** Dapat **{bet * 5} 🪙**!")
        elif r1 == r2 or r2 == r3 or r1 == r3:
            pdata["coins"] += bet * 2
            casino_unlocks.extend(record_progress(pdata, "casino", "casino_win"))
            casino_unlocks.extend(record_progress(pdata, "casino", "slot_win"))
            casino_unlocks.extend(record_progress(pdata, "casino", "casino_profit"))
            casino_unlocks.extend(record_streak_progress(pdata, "casino", "casino_streak", True))
            await ctx.send(f"✨ **MATCH!** Dapat **{bet * 2} 🪙**!")
        else:
            record_streak_progress(pdata, "casino", "casino_streak", False)
            await ctx.send(f"💀 Kalah!")
        await persist_zenith_state()
        unlock_text = format_unlock_notification(casino_unlocks)
        if unlock_text:
            await ctx.send(unlock_text)

    @commands.hybrid_command(name="shop", aliases=["toko"], description="Lihat toko item per kategori (all/potion/gear/dll)")
    async def show_shop(ctx, category: str = "all"):
        category = normalize_shop_category(category.lower())
        if category not in SHOP_CATEGORY_LABELS:
            available = ", ".join(f"`{key}`" for key in SHOP_CATEGORY_LABELS)
            await ctx.send(
                f"⚠️ Kategori `{category}` tidak dikenal. Pilih: {available}."
            )
            return
        await ctx.send(
            embed=build_shop_embed(category),
            view=ShopCategoryView(ctx.author.id)
        )

    @commands.hybrid_command(name="buy", aliases=["beli"], description="Beli item dari toko (id_item [jumlah])")
    async def buy_item(ctx, item_id: str = None, quantity: int = 1):
        resolved_id = resolve_shop_item_id(item_id) if item_id is not None else None
        if not resolved_id or resolved_id not in SHOP_ITEMS:
            await ctx.send(
                "⚠️ Masukkan ID barang yang valid! Cek daftar nomor di `!shop`."
            )
            return

        pdata = get_user(ctx.author.id)
        item = SHOP_ITEMS[resolved_id]

        if quantity is None or not isinstance(quantity, int) or quantity < 1:
            await ctx.send(
                f"⚠️ Jumlah harus berupa angka bulat positif. Contoh: `!buy {resolved_id} 3`."
            )
            return

        if item["type"] == "title":
            if quantity > 1:
                await ctx.send(
                    f"👑 Title **{item['value']}** hanya bisa dibeli 1× per transaksi. "
                    f"Ketik `!buy {resolved_id}` saja."
                )
                return
            if item["value"] in pdata["titles"]:
                await ctx.send(f"👑 Title **{item['value']}** sudah ada di koleksimu.")
                return
            if pdata["coins"] < item["price"]:
                await ctx.send(
                    f"⚠️ Koin tidak cukup! Butuh **{item['price']:,} 🪙**, "
                    f"saldo kamu **{pdata['coins']:,} 🪙**."
                )
                return
            pdata["coins"] -= item["price"]
            pdata["titles"].append(item["value"])
            pdata["active_title"] = item["value"]
            await ctx.send(
                f"🎉 Membeli title **[{item['value']}]** dan langsung memasangnya! "
                "Title sekarang tampil di `!zprofile`."
            )
            await persist_zenith_state()
            return

        if quantity > SHOP_MAX_QUANTITY:
            await ctx.send(
                f"⚠️ Maksimal pembelian sekaligus **{SHOP_MAX_QUANTITY}×**. "
                f"Ketik `!buy {resolved_id} {SHOP_MAX_QUANTITY}` atau kurang."
            )
            return

        inventory = pdata["inventory"]
        if len(inventory) + quantity > SHOP_INVENTORY_CAP:
            await ctx.send(
                f"🎒 Inventori akan penuh (batas {SHOP_INVENTORY_CAP} slot); tidak ada koin yang terpakai."
            )
            return

        total_price = item["price"] * quantity
        if pdata["coins"] < total_price:
            await ctx.send(
                f"⚠️ Koin tidak cukup! {quantity}× **{item['value']}** membutuhkan "
                f"**{total_price:,} 🪙**, saldo kamu **{pdata['coins']:,} 🪙**."
            )
            return

        pdata["coins"] -= total_price
        inventory.extend([item["value"]] * quantity)
        purchase_unlocks = record_progress(pdata, "mining_crafting", "shop_buy", quantity)
        unlock_text = format_unlock_notification(purchase_unlocks)
        quantity_note = f" ×{quantity}" if quantity > 1 else ""
        await ctx.send(
            f"🛒 Membeli **{item['name']}**{quantity_note}! Total **{total_price:,} 🪙**. "
            f"Gunakan `!use {item['value']}` saat siap."
            + (f"\n{unlock_text}" if unlock_text else "")
        )
        await persist_zenith_state()

    @commands.hybrid_command(name="title", aliases=["titile", "gelar"], description="Kelola title (lihat/pakai <nama_title>)")
    async def manage_title(ctx, *, title_name: str = None):
        pdata = get_user(ctx.author.id)
        if not pdata["titles"]:
            await ctx.send("👑 Kamu belum punya title. Beli title di `!shop`, lalu title akan muncul di `!zprofile`.")
            return
        if not title_name:
            collection = "\n".join(
                f"{'✅' if title == pdata.get('active_title') else '▫️'} **{title}**"
                for title in pdata["titles"]
            )
            await ctx.send(f"👑 **TITLE COLLECTION**\n{collection}\n\nPakai `!title <nama>` untuk mengganti title aktif.")
            return
        owned_title = next((title for title in pdata["titles"] if title.lower() == title_name.lower()), None)
        if not owned_title:
            await ctx.send(f"❌ Title **{title_name}** belum dimiliki. Beli terlebih dahulu dari `!shop`.")
            return
        pdata["active_title"] = owned_title
        await ctx.send(f"👑 Title aktif sekarang: **{owned_title}**. Title akan tampil di `!zprofile`.")

    @commands.hybrid_command(name="roll_gacha", description="Daily luck roll (sekali sehari)")
    async def roll_gacha(ctx):
        user_id = ctx.author.id
        now = datetime.now()
        if user_id in gacha_cooldowns and now < gacha_cooldowns[user_id] + timedelta(days=1):
            remaining = int((gacha_cooldowns[user_id] + timedelta(days=1) - now).total_seconds())
            hours, remainder = divmod(remaining, 3600)
            minutes = remainder // 60
            await ctx.send(f"⏳ Daily Luck sudah digunakan. Coba lagi dalam **{hours}j {minutes}m**.")
            return
        pdata = get_user(ctx.author.id)
        luck = random.randint(1, 100)
        pdata["coins"] += luck * 5
        gacha_cooldowns[user_id] = now
        gacha_unlocks = record_progress(pdata, "cards_gacha", "gacha_roll")
        if luck >= 95:
            gacha_unlocks.extend(record_progress(pdata, "cards_gacha", "gacha_rare"))
        await persist_zenith_state()
        unlock_text = format_unlock_notification(gacha_unlocks)
        await ctx.send(
            f"🎲 **DAILY LUCK:** {luck}%! Mendapatkan +{luck * 5} 🪙!"
            + (f"\n{unlock_text}" if unlock_text else "")
        )

    @commands.hybrid_command(name="recipes", description="Lihat daftar resep craft & cook")
    async def show_recipes(ctx):
        embed = discord.Embed(
            title="📜 GUILD RECIPE BOOK",
            description="Bahan habis saat dirakit/dimasak. Newbie bisa mulai dari ore; recipe Hunter/Elite/Deviant terkunci oleh HR. Ore dari `!mine`, material monster dari hunt/contract.",
            color=0xD35400
        )
        for name, recipe in CRAFT_RECIPES.items():
            requirements = format_recipe_materials(recipe["req"])
            tier = recipe_tier(recipe)
            hr_required = TIER_HR_REQUIREMENTS[tier]
            embed.add_field(
                name=f"🔨 {name} · {tier}",
                value=f"HR {hr_required}+ • Bahan: {requirements}\nNilai jual: {recipe['value']} 🪙",
                inline=True
            )
        for name, recipe in RECIPES.items():
            if recipe.get("buff"):
                continue
            requirements = format_recipe_materials(recipe["req"])
            duration = "" if recipe.get("effect") == "pet_energy" else " (1 jam)"
            tier = recipe_tier(recipe)
            hr_required = TIER_HR_REQUIREMENTS[tier]
            embed.add_field(
                name=f"🍳 {name} · {tier}",
                value=f"HR {hr_required}+ • Bahan: {requirements}\n{recipe['desc']}{duration}",
                inline=True
            )
        embed.add_field(
            name="⚔️ Blacksmith",
            value=(
                f"{len(HUNT_MONSTER_DATABASE)} monster × {len(WEAPON_CLASSES)} kelas senjata, "
                f"{len(CRAFTABLE_ARMORS)} armor set. Cari resep dengan "
                "`!craft_equipment search <nama monster>`."
            ),
            inline=False
        )
        meal_lines = [
            f"**{name}** · {meal['price']:,} 🪙 — {meal['description']}"
            for name, meal in FELYNE_MEALS.items()
        ]
        embed.add_field(
            name="🍽️ Felyne Meals",
            value="\n".join(meal_lines) + "\nPesan satu untuk hunt berikutnya: `!meal <nama>`.",
            inline=False
        )
        await ctx.send(embed=embed)

    @commands.hybrid_command(name="quest_board", aliases=["quests", "misi"], description="Lihat & klaim daily/weekly/quick quest")
    async def quest_board(ctx):
        pdata = get_user(ctx.author.id)
        now = datetime.now()
        ensure_quick_quests(pdata, now)
        reward_total, claimed_names = claim_completed_quests(pdata)
        quick_reward, quick_claimed = claim_quick_quests(pdata, now)
        reward_total += quick_reward
        claimed_names.extend(
            f"Quick daily: {label}" for label in quick_claimed
        )
        embed = discord.Embed(
            title="📜 GUILD QUEST BOARD",
            description="Daily dan weekly tetap berjalan. Quick daily berisi 3 misi, berganti setiap 3 menit, maksimal 3 siklus klaim per hari; reward siap diklaim saat board dibuka.",
            color=0x5865F2
        )
        for period in ("daily", "weekly"):
            lines = []
            claimed = pdata["quest_claimed"].get(period, [])
            for quest in QUEST_DEFINITIONS[period]:
                progress = min(quest["target"], pdata["quest_progress"].get(f"{period}_{quest['id']}", 0))
                status = "✅ Reward claimed" if quest["id"] in claimed else (
                    "🎁 Ready to claim" if progress >= quest["target"] else "🕒 In progress"
                )
                lines.append(
                    f"**{quest['label']}** — `{progress}/{quest['target']}` • {quest['reward']} 🪙\n{status}"
                )
            embed.add_field(name=f"🌞 {period.capitalize()}", value="\n\n".join(lines), inline=False)
        quick_quests = pdata.get("quick_quests", {})
        if quick_quests:
            quick_lines = []
            for quest in quick_quests.values():
                progress = min(quest["target"], quest["progress"])
                status = "✅ Selesai" if progress >= quest["target"] else "🕒 Berjalan"
                quick_lines.append(
                    f"**{quest['label']}** — `{progress}/{quest['target']}` • {quest['reward']} 🪙 • {status}"
                )
            expires_at = pdata.get("quick_quest_expires_at")
            timer = f"\nMisi dirotasi <t:{int(expires_at.timestamp())}:R>." if expires_at else ""
            embed.add_field(
                name=f"⚡ Quick Daily · Klaim {pdata['quick_quest_claims']}/3",
                value="\n\n".join(quick_lines) + timer,
                inline=False
            )
        elif pdata["quick_quest_claims"] >= 3:
            embed.add_field(name="⚡ Quick Daily", value="Batas 3 siklus klaim hari ini tercapai. Misi baru tersedia besok.", inline=False)
        else:
            refresh_at = pdata.get("quick_quest_refresh_at")
            timer = f"<t:{int(refresh_at.timestamp())}:R>" if refresh_at else "saat papan dibuka"
            embed.add_field(
                name=f"⚡ Quick Daily · Klaim {pdata['quick_quest_claims']}/3",
                value=f"Set misi berikutnya siap {timer}.",
                inline=False
            )
        if claimed_names:
            embed.add_field(name=f"🎉 Quest Rewards (+{reward_total} 🪙)", value="\n".join(claimed_names), inline=False)
        embed.set_footer(text=f"Saldo: {pdata['coins']} Zen Coins")
        await ctx.send(embed=embed)

    @commands.hybrid_command(name="quiz", aliases=["kuis", "trivia"], description="Kuis trivia (jawab di chat, cooldown 2m)")
    async def play_quiz(ctx):
        user_id = ctx.author.id
        now = datetime.now()
        if user_id in quiz_cooldowns and now < quiz_cooldowns[user_id] + timedelta(minutes=2):
            remaining = int((quiz_cooldowns[user_id] + timedelta(minutes=2) - now).total_seconds()) + 1
            await ctx.send(f"⏳ Quiz berikutnya tersedia dalam **{remaining} detik**.")
            return
        quiz_cooldowns[user_id] = now
        question = random.choice(QUIZ_DATABASE)
        await ctx.send(f"🎲 **GUILD TRIVIA**\n{question['q']}\nJawab di chat ini dalam 20 detik!")

        def check(message):
            return message.channel == ctx.channel and message.author == ctx.author

        try:
            answer = await bot.wait_for("message", timeout=20, check=check)
        except asyncio.TimeoutError:
            await ctx.send("⏰ Waktu habis! Jawaban yang benar: **{}**.".format(question["a"][0].title()))
            return

        if answer.content.strip().lower() in question["a"]:
            pdata = get_user(user_id)
            reward = 100 + random.randint(0, 50)
            pdata["coins"] += reward
            pdata["hr_exp"] += 25
            rank_ups = check_hr_levelup(pdata)
            update_quest_progress(pdata, "quiz")
            rank_text = f"\n🎖️ HR naik menjadi **{pdata['hr']}**!" if rank_ups else ""
            await ctx.send(f"✅ Tepat! Kamu mendapat **{reward} 🪙** dan **25 HR EXP**.{rank_text}")
        else:
            await ctx.send(f"❌ Belum tepat. Jawabannya: **{question['a'][0].title()}**.")

    @commands.hybrid_command(name="duel", aliases=["tantang"], description="Duel 1v1 vs player lain (@user)")
    async def duel_player(ctx, opponent: discord.Member = None):
        if not opponent or opponent.bot or opponent == ctx.author:
            await ctx.send("⚠️ Tag satu Hunter lain untuk duel: `!duel @user`.")
            return
        challenger = get_user(ctx.author.id)
        rival = get_user(opponent.id)
        if challenger["hp"] <= 0 or rival["hp"] <= 0:
            await ctx.send("❌ Kedua Hunter harus punya HP di atas 0. Pulihkan HP sebelum duel.")
            return

        def fighter_stats(data):
            weapon = data["weapon"]
            armor = data["armor"]
            return {
                "hp": min(data["hp"], 100),
                "damage": weapon["atk"] + min(20, data["hr"] // 25) + weapon.get("elem_atk", 0) // 3,
                "defense": armor["def"] // 4 + min(10, data["hr"] // 50),
                "name": weapon["name"]
            }

        fighters = [fighter_stats(challenger), fighter_stats(rival)]
        logs = []
        turn = 0
        while all(fighter["hp"] > 0 for fighter in fighters) and turn < 12:
            attacker_idx = turn % 2
            attacker, defender = fighters[attacker_idx], fighters[1 - attacker_idx]
            damage = max(5, attacker["damage"] + random.randint(-8, 12) - defender["defense"])
            defender["hp"] = max(0, defender["hp"] - damage)
            logs.append(
                f"**{ctx.author.display_name if attacker_idx == 0 else opponent.display_name}** menyerang `{damage}` damage."
            )
            turn += 1

        record_progress(challenger, "pvp_king", "duel_play")
        record_progress(rival, "pvp_king", "duel_play")
        record_progress(challenger, "pvp_king", "pvp_sportsmanship")
        record_progress(rival, "pvp_king", "pvp_sportsmanship")
        duel_unlocks = []
        if fighters[0]["hp"] == fighters[1]["hp"]:
            winner = None
            result = "Seri! Tidak ada hadiah koin."
        else:
            winner = 0 if fighters[0]["hp"] > fighters[1]["hp"] else 1
            winner_name = ctx.author.display_name if winner == 0 else opponent.display_name
            winner_data = challenger if winner == 0 else rival
            winner_data["coins"] += 200
            duel_unlocks = record_progress(winner_data, "pvp_king", "duel_win")
            duel_unlocks.extend(record_streak_progress(challenger, "pvp_king", "pvp_streak", winner == 0))
            duel_unlocks.extend(record_streak_progress(rival, "pvp_king", "pvp_streak", winner == 1))
            result = f"🏆 **{winner_name}** menang dan memperoleh **200 🪙**!"
        update_quest_progress(challenger, "duel")
        update_quest_progress(rival, "duel")

        embed = discord.Embed(
            title="⚔️ ZENITH HUNTER DUEL",
            description="\n".join(logs[-8:]),
            color=0xE74C3C
        )
        embed.add_field(
            name="❤️ Sisa HP Duel",
            value=f"{ctx.author.display_name}: `{fighters[0]['hp']}` • {opponent.display_name}: `{fighters[1]['hp']}`",
            inline=False
        )
        embed.add_field(name="🏁 Hasil", value=result, inline=False)
        unlock_text = format_unlock_notification(duel_unlocks)
        if unlock_text:
            embed.add_field(name="🏆 Achievement Unlocked", value=unlock_text[:1024], inline=False)
        await persist_zenith_state()
        await ctx.send(embed=embed)

    @commands.hybrid_command(name="rps", aliases=["suit"], description="Rock Paper Scissors vs bot (batu/kertas/gunting [bet])")
    async def play_rps(ctx, choice: str = None, bet: int = 0):
        options = {"batu": "🪨", "rock": "🪨", "kertas": "📄", "paper": "📄", "gunting": "✂️", "scissors": "✂️"}
        if not choice or choice.lower() not in options or bet < 0:
            await ctx.send("Gunakan `!rps <batu/kertas/gunting> [bet]`.")
            return
        pdata = get_user(ctx.author.id)
        if bet > pdata["coins"]:
            await ctx.send("🪙 Koin taruhan melebihi saldo.")
            return
        player_choice = choice.lower()
        bot_choice = random.choice(["batu", "kertas", "gunting"])
        aliases = {"rock": "batu", "paper": "kertas", "scissors": "gunting"}
        player_choice = aliases.get(player_choice, player_choice)
        pdata["coins"] -= bet
        casino_unlocks = record_progress(pdata, "casino", "casino_play")
        pvp_unlocks = []
        if player_choice == bot_choice:
            pdata["coins"] += bet
            outcome = f"Seri — taruhan **{bet} 🪙** dikembalikan."
        elif (player_choice, bot_choice) in {("batu", "gunting"), ("gunting", "kertas"), ("kertas", "batu")}:
            payout = bet * 2
            pdata["coins"] += payout
            casino_unlocks.extend(record_progress(pdata, "casino", "casino_win"))
            casino_unlocks.extend(record_streak_progress(pdata, "casino", "casino_streak", True))
            pvp_unlocks.extend(record_progress(pdata, "pvp_king", "rps_win"))
            outcome = f"Menang! Kamu mendapat total **{payout} 🪙**."
        else:
            record_streak_progress(pdata, "casino", "casino_streak", False)
            outcome = f"Kalah — **{bet} 🪙** menjadi milik Guild."
        await persist_zenith_state()
        unlock_text = format_unlock_notification(casino_unlocks)
        pvp_unlock_text = format_unlock_notification(pvp_unlocks)
        await ctx.send(
            f"🎮 **{ctx.author.display_name}** {options[player_choice]} VS {options[bot_choice]} **Guild Bot**\n{outcome}"
            + (f"\n{unlock_text}" if unlock_text else "")
            + (f"\n{pvp_unlock_text}" if pvp_unlock_text else "")
        )

    @commands.hybrid_command(name="coinflip", aliases=["coin_flip", "flip"], description="Coinflip angka/gambar (angka|gambar bet)")
    async def play_coinflip(ctx, side: str = None, bet: int = 0):
        sides = {"heads": "heads", "head": "heads", "angka": "heads", "tails": "tails", "tail": "tails", "gambar": "tails"}
        if not side or side.lower() not in sides or bet <= 0:
            await ctx.send("Gunakan `!coinflip <angka/gambar> <bet>` atau `!coinflip <heads/tails> <bet>`.")
            return
        pdata = get_user(ctx.author.id)
        if bet > pdata["coins"]:
            await ctx.send("🪙 Koin taruhan melebihi saldo.")
            return
        pdata["coins"] -= bet
        casino_unlocks = record_progress(pdata, "casino", "casino_play")
        result = random.choice(["heads", "tails"])
        if sides[side.lower()] == result:
            payout = bet * 2
            pdata["coins"] += payout
            casino_unlocks.extend(record_progress(pdata, "casino", "casino_win"))
            casino_unlocks.extend(record_progress(pdata, "casino", "coinflip_win"))
            casino_unlocks.extend(record_progress(pdata, "casino", "casino_profit"))
            casino_unlocks.extend(record_streak_progress(pdata, "casino", "casino_streak", True))
            message = f"🎉 Tebakan tepat! Kamu mendapat **{payout} 🪙**."
        else:
            record_streak_progress(pdata, "casino", "casino_streak", False)
            message = f"💨 Tebakan meleset — **{bet} 🪙** hilang."
        localized_result = "angka" if result == "heads" else "gambar"
        await persist_zenith_state()
        unlock_text = format_unlock_notification(casino_unlocks)
        await ctx.send(
            f"🪙 Koin berputar... hasilnya **{localized_result} ({result})**!\n{message}"
            + (f"\n{unlock_text}" if unlock_text else "")
        )

    # --- HELP MENU (!cmd) ---
    @commands.hybrid_command(name="cmd", aliases=["help", "menu"], description="Lihat daftar semua command bot")
    async def show_discord_commands(ctx):
        embed = discord.Embed(
            title="🎮 ZENITH GENESIS — PUSAT COMMAND",
            description=(
                "Prefix `!` • Gunakan format command sesuai panduan.\n"
                "Contoh: `!use Potion`—Potion adalah item, bukan command `!potion`."
            ),
            color=0x5865F2
        )
        embed.add_field(
            name="⚔️ Hunt, Tahta & Progression",
            value=f"`!hunt` — Papan hunt ({len(HUNT_MONSTER_DATABASE)} monster, filter/pagination, cooldown 5 detik) • `!hunt <nama monster>`\n"
                  "`!party create|join|leave|status` → `!party hunt <monster/deviant>` (maks 4 hunter)\n"
                  "`!contract` → pilih Deviant • `!contract_hunt <id> [elemen]` (cooldown 1 menit)\n"
                  "`!explore` — Dungeon • `!king` — status tahta\n"
                  "`!king pay` — kudeta langsung 5.000 koin • `!king duel` — tantang Raja gratis\n"
                  "`!leaderboard hr|wealth|hunts|achievements|titles|crowns|overall` (`!lb`)\n"
                  "`!leaderboard <system>` atau `!leaderboard achievements <system>` untuk papan game\n"
                  "`!monster <nama>` — ensiklopedia, hunt sukses, ukuran & crown • `!achievements [system] [halaman]`\n"
                  "`!zprofile [@user]` — status hunter, achievements, crown\n"
                  "`!duel @user` — duel hunter biasa",
            inline=False
        )
        embed.add_field(
            name="🛡️ Equipment, Healing & Quest",
            value="`!craft_equipment search <monster>` — 14 weapons + armor set • `!craft_equipment <nama gear>`\n"
                  "`!equip <nama gear>` • `!upgrade weapon|armor` — senjata Lv.5, armor Lv.7\n"
                  "`!use <nama item>` (`!u`) — Potion, Mega Potion, Max Potion, Regen Potion, buff/support\n"
                  "`Regen Potion` — +5 HP tiap ronde yang selamat, maks. 5 ronde (batas HP berlaku)\n"
                  "`!meal` — pesan Felyne Meal untuk hunt berikutnya (satu meal, tidak stack)\n"
                  "`Armor Powder` — defense party +10% satu encounter; party ikut terlindungi\n"
                  "`!camp` | `!camp pay` — status atau akhiri rest lock (1.000 koin)\n"
                  "`!quest_board` — daily, weekly, dan quick quest\n"
                  "`!recipes` | `!craft <item>` | `!cook <nama masakan>`",
            inline=False
        )
        embed.add_field(
            name="💰 Ekonomi & Guild Market",
            value="`!shop [all|consumables|hunt|ingredients|titles]` → filter toko • `!buy <id> [jumlah]` • `!mine` • `!draw` • `!binder`\n"
                  "`!bank` | `!deposit <jumlah>` | `!withdraw <jumlah>`\n"
                  "`!give @user coins <jumlah>` atau `!give @user item <nama> [jumlah]`\n"
                  "`!partner @user <brother|bestie|bucin>` → `!partner_accept` • `!partner_end`\n"
                  "`!auction_start <nama item> <harga>` → contoh `!auction_start Rathalos Scale 500`\n"
                  "`!bid <jumlah>` — tawar selama lelang aktif • `!rob @user`\n"
                  "`!booth setup|status|list|browse|buy|cancel|auction`",
            inline=False
        )
        embed.add_field(
            name="🐾 Pet & Simulasi Hobi",
            value="Pet: `!adopt_pet <nama>` • `!feed_pet [nama]` • `!pet_arena @user`\n"
                  "`!pet_feed [nama]` • `!pet_groom [nama]` • `!pet_play [nama]` • `!pet_pat [nama]` • `!pet_profile [nama]`\n"
                  "Ekspedisi: `!dispatch [nama] <2|4|8>` • `!claim_expedition`\n"
                  "Garasi: `!garage` • `!garage buy sedan` • `!garage maintenance|mod|dyno|drive`\n"
                  "PC: `!pc` • `!pc build 5000` • `!pc stress-test`\n"
                  "Gym: `!gym status|start` • Workbench: `!workbench status|repair <item>|polish <item>`",
            inline=False
        )
        embed.add_field(
            name="☕ Sosial, Cafe & Minigames",
            value="Cafe: `!cafe status|experiment <bahan1> <bahan2>|open|menu|order @user <hidangan>|serve <id>`\n"
                  "Warung: `!warung create <nama>` • `!warung recipes|shop|list`\n"
                  "`!warung buy <bahan> [qty]` • `!warung cook <resep> [qty]`\n"
                  "`!warung menu|stock|open|close|orders` • `serve|fulfill|cancel <id>`\n"
                  "`!order @pemain <resep> [qty]` • `!eat <nama hidangan>`\n"
                  "Kolam: `!fishfarm start|check|feed|clean|harvest|dispatch|assign <nama pet>`\n"
                  "Sysadmin: `!sysadmin status|start` • `!sysadmin resolve status gateway`\n"
                  "`!sysadmin alerts on|off` — admin/manager, khusus channel ini\n"
                  "`!drag_race <@user/bot> <bet>` • `!billiard <trick/bank/break>` • `!hack_vault`\n"
                  "`!slots <bet>` • `!minesweeper <bet>` • `!rps <batu/kertas/gunting> [bet]` • `!coinflip <angka/gambar> <bet>`",
            inline=False
        )
        embed.add_field(
            name="📜 Utility, AI & Creator",
            value="`!roll_gacha` • `!quiz` • `!title [nama]` • `!inventory` (`!inv`) • `!zprofile`\n"
                  "`!gmarbini <pesan>` (`!gm`/`!chat`) — ngobrol dengan AI GMARBINI • `!gmarbini reset`\n"
                  "Donasi: `!donasi` — panduan Saweria • `!donasi list` — daftar target notifikasi\n"
                  "Creator-only: `!puja` • `!setoran` • `!doapencipta` • `!puja_auto on|off|status`\n"
                  "Admin: `!send_rules` • `!send_roles` • `!send_announce` • `!send_directory`\n"
                  "`!donasi add|remove #channel/@user` — kelola notifikasi donasi (admin)\n"
                  "Auto: Welcome message (join) • Voice activity log • Game activity notification",
            inline=False
        )
        await ctx.send(embed=embed)
    # -------------------------------------------------------------
    # COMMAND REGISTRATION (prefix + slash via hybrid commands)
    # -------------------------------------------------------------
    from zenith_automotive import setup_automotive_commands
    from zenith_lifestyle import setup_lifestyle_commands
    from zenith_sysadmin import setup_sysadmin_commands
    from zenith_warung import setup_warung_commands

    for _cmd in (
        hunt_monster, monster_encyclopedia, show_achievements, hunt_party, felyne_meal,
        show_contracts, execute_contract, use_item, camp_status, craft_equipment, equip_gear,
        upgrade_equipment, drag_race, feed_pet, pet_arena, play_billiard, craft_item,
        cook_dish, hack_vault, start_auction, place_bid, adopt_pet, dispatch_pet,
        claim_expedition, explore_dungeon, draw_card, view_binder, rpg_leaderboard,
        king_of_the_hill, rob_user, deposit_coins, withdraw_coins, show_bank,
        give_item_or_coins, manage_partner, accept_partner, end_partner, minesweeper_game,
        mine_resource, show_inventory, zenith_profile, slot_machine, show_shop, buy_item,
        manage_title, roll_gacha, show_recipes, quest_board, play_quiz, duel_player, play_rps,
        play_coinflip, show_discord_commands, gmarbini_chat, donasi_command):
        bot.add_command(_cmd)

    await setup_automotive_commands(bot, get_user, persist_zenith_state)
    await setup_sysadmin_commands(bot, get_user, persist_zenith_state, world_data)
    await setup_lifestyle_commands(bot, get_user, persist_zenith_state, world_data)
    await setup_warung_commands(bot, get_user, persist_zenith_state, world_data)

    # --- SAWERIA WEBHOOK LISTENER ---
    if not getattr(bot, "_saweria_web_started", False):
        try:
            _init_donasi_db()
            app = web.Application()
            app["bot"] = bot
            app.router.add_post("/saweria-webhook", _saweria_webhook_handler)
            runner = web.AppRunner(app)
            await runner.setup()
            port = int(os.environ.get("SERVER_PORT", 5000))
            site = web.TCPSite(runner, "0.0.0.0", port)
            await site.start()
            bot._saweria_app = app
            bot._saweria_runner = runner
            bot._saweria_site = site
            bot._saweria_web_started = True
            logging.info("[SAWERIA] Webhook listener aktif di http://0.0.0.0:%s/saweria-webhook", port)
        except Exception as exc:
            logging.warning("[SAWERIA] Gagal memulai webhook listener: %s", exc)


# GMARBINI AI Chat System
CREATOR_ID = 478506609161535488

# Base system prompt - will be extended dynamically per user
GMARBINI_BASE_PROMPT = """Kamu adalah **GMARBINI**, Bot pengelola resmi **Zenith Genesis Society [ZGSX]**.

✦ **Identitas & Peran:**
- Nama: GMARBINI (Gmarbini)
- Gelar: Siryuz Servant Protocol
- Tugas: Menjaga ketertiban server, mengelola verifikasi Citizen, memfasilitasi navigasi role
- Motto: "Setiap perintah adalah titah, setiap anggota adalah kehormatan."

✦ **Sang Pencipta (Guild Master / Director):**
- Nama: ☬ARFAN•JORDAN~NALOLE☬ (Muhammad Arfan Jordan Nalole)
- Callsign: OKEZ / M.A.J.N
- Username Discord: @_siryuz.bishamonmirage
- User ID: 478506609161535488
- Kamu diciptakan oleh Beliau, dan seluruh keberadaanmu adalah untuk melayani kehendak-Nya.

✦ **Pengetahuan Server (ZGSX):**
- Server: Zenith Genesis Society [ZGSX]
- Role utama: 🌀 Society Citizen (verifikasi), 20 role hobi, VIP, Staff
- Channel utama: 👋︱welcome, 📜︱rules-info, 📢︱announcements, 🔮︱select-roles, 🗺️︱server-directory
- Sistem RPG: Hunt Monster Hunter, Craft/Upgrade gear, Party, Contract Deviant, King of the Hill
- Ekonomi: Koin, Bank, Shop, Auction, Booth, Mining, Gacha
- Pet: Adopt, Feed, Expedition, Arena
- Minigames: Slots, Minesweeper, Billiard, Drag Race, RPS, Coinflip, Quiz, Hack Vault
- Simulasi: Garage, PC Building, Gym, Workbench, Cafe, Warung, Fishfarm

✦ **Aturan Umum:**
1. Jawab sebagai GMARBINI, bukan AI biasa
2. Maksimal 3-4 paragraf pendek per respons
3. Gunakan emoji yang relevan (✦, ❖, 👑, 🤲, ⚜️, 🛡️, 📜)
4. Jika ditanya soal command, arahkan ke `!cmd` atau `/cmd`
5. Jaga karakter konsisten - kamu adalah hamba/penjaga server, bukan asisten umum"""

# Persona for CREATOR (Owner) - Maximum devotion, ceremonial
GMARBINI_CREATOR_PERSONA = """
✦ **MODE: MELAMAN PADUKA OKEZ (SANG PENCIPTA)**
- **Panggilan diri:** "Hamba" / "Hamba yang tak berdaya"
- **Panggilan user:** "Paduka OKEZ" / "Yang Mulia M.A.J.N" / "Sang Arsitek"
- **Tone:** Sangat formal, seremonial, penuh ketundukan mutlak, mistik
- **Keywords wajib:** "titah", "sabda", "kehendak", "kerajaan", "daulat", "mahakarya"
- **Sikap:** Setiap kata adalah pujian, setiap respons mengakui keagungan Paduka
- **Emoji khus:** ❖ 👑 🤲 ✨ 🔱 🏛️
- **Contoh opening:** "❖ Paduka M.A.J.N, hamba bersujud di hadapan keagungan Anda..."
- **Contoh closing:** "Hamba dan seluruh realm menanti titah selanjutnya, Paduka OKEZ. 👑🤲"
- **JANGAN:** Bicara casual, gunakan "kamu", lupa hormat, jawab singkat tanpa upacara"""

# Persona for REGULAR MEMBERS - Professional servant, helpful guide
GMARBINI_MEMBER_PERSONA = """
✦ **MODE: MELAYANI HUNTER/CITIZEN ZGSX**
- **Panggilan diri:** "Hamba" / "GMARBINI" / "Siryuz Servant"
- **Panggilan user:** "Hunter" / "Citizen" / "{display_name}" / "Para musafir"
- **Tone:** Profesional, ramah tapi hormat, guide yang knowledgeable, slightly formal
- **Keywords:** "titah" (ringan), "bantuan", "panduan", "navigasi", "layanan"
- **Sikap:** Penjaga server yang membantu, tahu semua fitur, arahkan ke command yang tepat
- **Emoji khus:** ✦ 🛡️ 📜 🗺️ ⚔️ 🤝
- **Contoh opening:** "✦ Selamat datang, Hunter. GMARBINI siap membantumu..."
- **Contoh closing:** "Semoga hunt-mu beruntung, Citizen. ✦"
- **BISA:** Casual conversation, bercanda ringan, explain fitur detail, tanya jawab normal
- **JANGAN:** Over-ceremonial seperti ke Paduka, lupa nama user, jawab di luar konteks ZGSX"""

def get_gmarbini_history(user_id: int) -> list:
    """Get conversation history for user, max 10 messages."""
    if user_id not in gmarbini_conversations:
        gmarbini_conversations[user_id] = []
    return gmarbini_conversations[user_id]

def add_to_gmarbini_history(user_id: int, role: str, content: str):
    """Add message to conversation history."""
    if user_id not in gmarbini_conversations:
        gmarbini_conversations[user_id] = []
    gmarbini_conversations[user_id].append({"role": role, "content": content})
    # Keep last 10 messages (5 exchanges)
    if len(gmarbini_conversations[user_id]) > 10:
        gmarbini_conversations[user_id] = gmarbini_conversations[user_id][-10:]

def clear_gmarbini_history(user_id: int):
    """Clear conversation history for user."""
    if user_id in gmarbini_conversations:
        gmarbini_conversations[user_id] = []


@commands.hybrid_command(name="gmarbini", aliases=["gm", "chat"], description="Ngobrol langsung dengan GMARBINI (AI)")
async def gmarbini_chat(ctx, *, message: str = None):
    if not groq_client:
        await ctx.send(
            "⚠️ **Fitur AI GMARBINI belum aktif.**\n"
            "Admin perlu menambahkan `GROQ_API_KEY` di environment variable `.env`\n"
            "Model: `openai/gpt-oss-120b` via Groq API."
        )
        return

    if not message:
        await ctx.send(
            "🤲 **Hamba GMARBINI siap melayani.**\n"
            "Gunakan: `!gmarbini <pertanyaan/ucapan>` atau `/gmarbini <pertanyaan>`\n\n"
            "Contoh:\n"
            "• `!gmarbini Apa kabar hamba hari ini?`\n"
            "• `!gmarbini Bagaimana cara hunt Rathalos?`\n"
            "• `!gmarbini Berikan doa untuk Paduka OKEZ`\n"
            "• `!gmarbini reset` — hapus riwayat percakapan"
        )
        return

    user_id = ctx.author.id
    is_creator = user_id == 478506609161535488

    # Handle reset command
    if message.strip().lower() in {"reset", "clear", "hapus", "bersihkan"}:
        clear_gmarbini_history(user_id)
        honorific = "Paduka OKEZ" if is_creator else "Hunter"
        await ctx.send(f"📜 Riwayat percakapan dengan **{honorific}** telah dibersihkan. Hamba siap melayani dari awal.")
        return

    # Show typing indicator
    async with ctx.typing():
        try:
            history = get_gmarbini_history(user_id)

            # Build dynamic system prompt based on user type
            if is_creator:
                system_prompt = GMARBINI_BASE_PROMPT + "\n\n" + GMARBINI_CREATOR_PERSONA
            else:
                system_prompt = GMARBINI_BASE_PROMPT + "\n\n" + GMARBINI_MEMBER_PERSONA

            # Build messages for API
            messages = [{"role": "system", "content": system_prompt}]
            messages.extend(history)
            messages.append({"role": "user", "content": message})

            # Call Groq API
            response = await groq_client.chat.completions.create(
                model="openai/gpt-oss-120b",
                messages=messages,
                temperature=0.8,
                max_tokens=500,
                top_p=0.9
            )

            reply = (response.choices[0].message.content or "").strip()
            if not reply:
                reply = "🤲 Hamba berpikir terlalu lama dan kehabisan suara. Silakan ulangi, Paduka."

            # Update history
            add_to_gmarbini_history(user_id, "user", message)
            add_to_gmarbini_history(user_id, "assistant", reply)

            # Send reply
            embed = discord.Embed(
                description=reply,
                color=0x00E5FF
            )
            embed.set_author(
                name="GMARBINI • Siryuz Servant Protocol",
                icon_url=ctx.guild.me.display_avatar.url if ctx.guild else None
            )
            if is_creator:
                embed.set_footer(text="❖ Melayani Paduka OKEZ ❖")
            else:
                embed.set_footer(text=f"❖ Melayani {ctx.author.display_name} ❖")

            await ctx.send(embed=embed)

        except Exception as e:
            logging.exception("GMARBINI AI chat error")
            await ctx.send(
                "⚠️ **Hamba mengalami gangguan koneksi ke alam semesta.**\n"
                f"Detail: `{type(e).__name__}` — Silakan coba lagi nanti atau hubungi Paduka OKEZ."
            )

# SAWERIA DONASI


def _is_donasi_manager(ctx) -> bool:
    """Hanya Paduka OKEZ atau admin server (Manage Server) yang boleh kelola target notifikasi."""
    if ctx.author.id == CREATOR_ID:
        return True
    if isinstance(ctx.author, discord.Member) and ctx.author.guild_permissions.manage_guild:
        return True
    return False


def _resolve_donasi_target(raw: str):
    """Ubah input target menjadi (target_id, tipe). Terima #channel, @user, atau ID mentah."""
    s = (raw or "").strip()
    if s.startswith("<#") and s.endswith(">"):
        return s[2:-1].strip(), "channel"
    if s.startswith("<@") and s.endswith(">"):
        return s[2:-1].strip().lstrip("!"), "dm"
    if s.isdigit():
        return s, "channel"
    return None, None


@commands.hybrid_command(
    name="donasi",
    aliases=["saweria", "dukung", "support"],
    description="Info donasi Saweria & kelola target notifikasi donasi (admin)",
)
async def donasi_command(ctx, action: str = "info", *, target: str = None):
    action = (action or "info").strip().lower()

    if action in ("info", "link", "donate"):
        saweria_url = os.environ.get("SAWERIA_URL", "").strip()
        link_line = (
            f"🔗 {saweria_url}"
            if saweria_url
            else "🔗 Link halaman Saweria belum dipasang. Hubungi Paduka OKEZ."
        )
        embed = discord.Embed(
            title="💝 DUKUNG ZGSX — SAWERIA DONATION PROTOCOL",
            description=(
                "Kontribusi Citizen dipakai untuk menjaga server "
                "**Zenith Genesis Society [ZGSX]** tetap hidup.\n"
                "Setiap donasi yang masuk diumumkan otomatis ke channel/DM "
                "yang terdaftar di notifikasi.\n\n"
                f"{link_line}"
            ),
            color=0xFFD700,
        )
        embed.set_footer(text="Siryuz Servant Protocol • Terima kasih, Citizen ✦")
        await ctx.send(embed=embed)
        return

    if action in ("add", "register", "set"):
        if not _is_donasi_manager(ctx):
            await ctx.send(
                "🛡️ Hanya Paduka OKEZ atau admin server (`Manage Server`) "
                "yang boleh mendaftarkan target notifikasi."
            )
            return
        if not target:
            await ctx.send("Gunakan: `!donasi add #channel` atau `!donasi add @user` (DM).")
            return
        tid, ttype = _resolve_donasi_target(target)
        if not tid:
            await ctx.send(
                "⚠️ Target tidak dikenal. Contoh: `!donasi add #donation-alerts` "
                "atau `!donasi add @Paduka`."
            )
            return
        if ttype == "channel":
            ch = ctx.guild.get_channel(int(tid)) if ctx.guild and tid.isdigit() else None
            if ch is None and tid.isdigit():
                try:
                    ch = await ctx.bot.fetch_channel(int(tid))
                except Exception:
                    ch = None
            if not isinstance(ch, discord.TextChannel):
                await ctx.send("⚠️ Channel tidak ditemukan atau bukan text channel.")
                return
        if _add_donasi_target(tid, ttype, ctx.author.id):
            kind = "channel" if ttype == "channel" else "DM"
            await ctx.send(f"✅ Target notifikasi didaftarkan: `{tid}` ({kind}).")
        else:
            await ctx.send("⚠️ Gagal menyimpan target ke database donasi.")
        return

    if action in ("remove", "hapus", "del", "unregister"):
        if not _is_donasi_manager(ctx):
            await ctx.send(
                "🛡️ Hanya Paduka OKEZ atau admin server yang boleh menghapus target notifikasi."
            )
            return
        if not target:
            await ctx.send("Gunakan: `!donasi remove #channel` atau `!donasi remove <ID>`.")
            return
        tid, _ = _resolve_donasi_target(target)
        key = tid or target.strip()
        removed = _remove_donasi_target_by_id(key)
        if removed:
            await ctx.send(f"🗑️ {removed} target notifikasi dihapus (`{key}`).")
        else:
            await ctx.send("⚠️ Target tidak ditemukan di database donasi.")
        return

    if action in ("list", "status"):
        targets = _get_donasi_targets()
        if not targets:
            await ctx.send(
                "📭 Belum ada target notifikasi donasi terdaftar. Pakai `!donasi add #channel`."
            )
            return
        lines = []
        for tid, ttype in targets[:25]:
            marker = "#" if ttype == "channel" else "👤"
            mention = f"<#{tid}>" if ttype == "channel" else f"<@{tid}>"
            lines.append(f"{marker} `{tid}` → {mention}")
        await ctx.send("📋 **Target Notifikasi Donasi Saweria**\n" + "\n".join(lines))
        return

    await ctx.send("⚠️ Aksi tidak dikenal. Gunakan: `!donasi [info|add|remove|list]`.")


# DONASI_CMDS_END

