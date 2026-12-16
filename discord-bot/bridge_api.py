"""REST API bridge: WhatsApp (GMAROKEZ) -> Discord (GMARBINI).

Endpoint : POST /api/v1/bridge/execute
Header   : x-bridge-token: <BRIDGE_SECRET_KEY>
Body     : {"command": str, "sender": str, "args": [str]}

Kenapa perlu FakeContext?
-------------------------
Semua command Discord di codebase ini menerima `ctx` berupa objek
`discord.Message` sungguhan. Command accessing `ctx.author.id`,
`ctx.author.display_avatar.url`, `ctx.send(embed=..., view=...)`, dan
`ctx.guild`. WhatsApp tidak punya konsep guild/channel/button, jadi kita
membuat objek tiruan yang methode-nya menangkap output, lalu mengubah
markdown-nya menjadi teks WhatsApp.
"""

import hmac
import logging
import os
import time
from threading import Lock

from flask import Blueprint, Flask, jsonify, request

from bridge_format import chunk_text, convert_embed_to_wa_text

logger = logging.getLogger(__name__)

# -------------------------------------------------------------
# WHITELIST COMMAND  (OPSI A - READ-ONLY MIRROR)
# -------------------------------------------------------------
# Discord adalah SATU-SATUNYA sumber data (single source of truth).
# Bot WA hanya MEMBACA lewat bridge; tidak ada write balik ke WA,
# sehingga mustahil terjadi koin ganda / data bentrok.
#
# Hanya command yang terbukti read-only (diverifikasi AST oleh
# audit_readonly.py). Command yang menulis state TIDAK boleh masuk.
ALLOWED_COMMANDS = {
    "profile": "zenith_profile",
    "inventory": "inventory",
    "bank": "bank",
    "shop": "shop",
    "recipes": "recipes",
    "achievements": "achievements",
    "leaderboard": "leaderboard",
    "title": "title",
    "monster": "monster",
    "cmd": "cmd",
}

# Command yang KENAPA dikeluarkan (terbukti menulis ke SQLite):
#   quest_board -> claim_completed_quests() memberi +koin saat board dibuka
#   hunt        -> persist_zenith_state() + record_progress() (combat & reward)
#   roll_gacha  -> menulis pdata["coins"] + persist (gacha harian)
# Ketiganya tetap bisa dipakai di Discord, hanya TIDAK lewat WA.
WRITE_COMMANDS = {
    "quest": "quest_board",
    "hunt": "hunt",
    "roll": "roll_gacha",
}


# Command yang mustahil dijalankan lewat bridge, dengan alasan:
# - minesweeper / billiard / quiz memanggil `await bot.wait_for("message")`
#   (zenith_features.py:3555, 4505, 4990) -> HTTP thread menggantung 20 detik.
# - sysadmin & command admin butuh permission Discord asli.
# - give/rob/duel/partner/party butuh objek Member Discord sungguhan.
BLOCKED_COMMANDS = {
    "minesweeper", "billiard", "quiz",
    "sysadmin", "puja", "setoran", "doapencipta", "puja_auto",
    "build_super_server", "send_rules", "send_roles", "setup_roles_and_locks",
    "give", "rob", "duel", "partner", "party",
}

# -------------------------------------------------------------
# NAMESPACE ID PEMAIN WHATSAPP
# -------------------------------------------------------------

# Parameter yang WAJIB dilewati: bertipe discord.Member, karena objek
# Member asli tidak ada di WhatsApp (butuh guild Discord sungguhan).
_MEMBER_PARAM_NAMES = {"target", "opponent"}

# Goal: user_id pemain WhatsApp tidak akan PERNAH menimpa user_id
#
# Strategi: offset numerik ke rentang ID yang tidak mungkin dipakai Discord.
#   - Discord snowflake = 17-19 digit (timestamp 64-bit << 22).
#   - Rentang WA bridge  : 9_000_000_000_000_000 s/d 9_999_999_999_999_999
#     (tepat 16 digit, 1e15 nilai).
#
# Syarat yang dijaga ketat:
#   WA_ID_BASE (16 digit) + nomor WA maks 15 digit = 9999999999999999
#   -> hasil SELALU 16 digit, tidak pernah jadi 17 digit seperti snowflake.
#
# Harus int (bukan string "ZGSX_62812") karena `zenith_automotive.py:298`
# melakukan `ctx.author.id % 6` dan `zenith_storage.load_all()` baris 66
# mengonversi key numerik ke int.
WA_ID_BASE = 9_000_000_000_000_000
WA_ID_MAX_SPAN = 1_000_000_000_000_000        # 1e15 -> batas atas nomor WA
WA_ID_MIN = WA_ID_BASE                        # 9_000_000_000_000_000
WA_ID_MAX = WA_ID_BASE + WA_ID_MAX_SPAN - 1   # 9_999_999_999_999_999

# Nomor WhatsApp internasional maksimal 15 digit (tanpa "+" / spasi).
WA_NUMBER_MAX_DIGITS = 15


def wa_number_to_id(wa_number: str) -> int:
    """Nomor WA -> user_id Discord 16 digit deterministik di namespace bridge.

    Bersifat one-to-one: nomor yang sama selalu menghasilkan ID yang sama,
    jadi progres pemain WA tetap konsisten antar-restart bot.

    Raises:
        ValueError: jika nomor kosong, bukan angka, atau terlalu panjang.
    """
    digits = "".join(ch for ch in str(wa_number) if ch.isdigit())
    if not digits:
        raise ValueError("nomor WhatsApp tidak valid")

    # Buang nol di depan supaya "+62 0812..." dan "62812..." tetap sama ID.
    digits = digits.lstrip("0") or "0"

    if len(digits) > WA_NUMBER_MAX_DIGITS:
        raise ValueError(
            f"nomor WhatsApp terlalu panjang ({len(digits)} digit, "
            f"maks {WA_NUMBER_MAX_DIGITS})"
        )

    uid = WA_ID_BASE + int(digits)

    # Guard terakhir: pastikan hasil benar-benar di rentang 16 digit.
    if not (WA_ID_MIN <= uid <= WA_ID_MAX):
        raise ValueError("user_id di luar rentang namespace bridge")

    return uid


def is_bridge_id(user_id) -> bool:
    """True kalau user_id berasal dari namespace WhatsApp bridge."""
    try:
        return WA_ID_MIN <= int(user_id) <= WA_ID_MAX
    except (TypeError, ValueError):
        return False


def bridge_id_to_wa_number(user_id) -> str:
    """Kebalikan dari `wa_number_to_id` (berguna untuk log/debugging)."""
    return str(int(user_id) - WA_ID_BASE)


def assert_read_only_policy():
    """Jaring pengaman: pastikan tidak ada command tulis yang masuk whitelist.

    Dipanggil saat modul diimpor supaya policy Opsi A tidak bisa dilanggar
    tanpa langsung ketahuan (mis. developer menambah command baru).
    """
    leak = set(ALLOWED_COMMANDS) & set(WRITE_COMMANDS)
    if leak:
        raise RuntimeError(
            "Pelanggaran policy read-only: command "
            f"{sorted(leak)} ada di ALLOWED_COMMANDS dan WRITE_COMMANDS."
        )
    overlap = set(ALLOWED_COMMANDS) & set(BLOCKED_COMMANDS)
    if overlap:
        raise RuntimeError(
            f"Command {sorted(overlap)} ada di ALLOWED dan BLOCKED sekaligus."
        )
    return True


assert_read_only_policy()


def is_secret_valid(provided: str) -> bool:
    expected = os.environ.get("BRIDGE_SECRET_KEY", "")
    if not expected or not provided:
        return False
    return hmac.compare_digest(str(provided), str(expected))


def secret_strength() -> dict:
    """Audit kekuatan BRIDGE_SECRET_KEY supaya bisa dipantau dari /health.

    Secret < 32 karakter tetap diterima (biar tidak mengunci user), tapi
    ditandai lemah lewat /health supaya bisa diamankan.
    """
    value = os.environ.get("BRIDGE_SECRET_KEY", "")
    length = len(value)
    if not value:
        level, warning = "none", "BRIDGE_SECRET_KEY belum di-set di .env"
    elif length < 32:
        level, warning = "weak", f"Secret hanya {length} karakter (min 32)"
    elif length < 48:
        level, warning = "fair", f"Secret {length} karakter, disarankan 64"
    else:
        level, warning = "strong", ""

    return {
        "length": length,
        "level": level,
        "warning": warning,
        "usable": length >= 32,
    }


# -------------------------------------------------------------
# RATE LIMIT SEDERHANA (per pengirim)
# -------------------------------------------------------------
RATE_LIMIT_MAX = 8
RATE_LIMIT_WINDOW = 60.0

_rate_state = {}
_rate_lock = Lock()


def rate_limit_ok(uid: str) -> bool:
    now = time.monotonic()
    with _rate_lock:
        hits = [t for t in _rate_state.get(uid, []) if now - t < RATE_LIMIT_WINDOW]
        if len(hits) >= RATE_LIMIT_MAX:
            _rate_state[uid] = hits
            return False
        hits.append(now)
        _rate_state[uid] = hits
        return True


# -------------------------------------------------------------
# OBJEK TIRUAN (Fake Discord objects)
# -------------------------------------------------------------

class _FakeAvatar:
    def __init__(self, url: str):
        self.url = url


class FakeMember:
    """Menggantikan `discord.Member` yang dipakai `ctx.author`.

    `zenith_profile` (zenith_features.py:4565) memanggil
    `member.display_avatar.url` -> wajib ada, kalau tidak AttributeError.
    """

    def __init__(self, uid: int, name: str):
        self.id = uid
        self.name = name[:80]
        self.display_name = self.name
        self.display_avatar = _FakeAvatar("")
        self.avatar = self.display_avatar
        self.bot = False
        self.system = False
        self.mention = f"<@{uid}>"

    def __str__(self) -> str:
        return self.display_name


class FakeSentMessage:
    """Objek hasil `ctx.send()`. `send_creator_posts` menambahkannya ke list."""

    def __init__(self, text: str = ""):
        self.id = 0
        self.content = text
        self.embeds = []

    async def delete(self):
        return None


class FakeContext:
    """Menggantikan `discord.Message` sebagai `ctx` pada command."""

    def __init__(self, bot, uid: int, name: str):
        self.bot = bot
        self.author = FakeMember(uid, name)
        # WA tidak punya guild/channel/message -> None aman; codebase sudah
        # gracefully handle `ctx.guild is None` (zenith_features.py:4097).
        self.guild = None
        self.channel = None
        self.message = None
        self.sent_parts = []

    async def send(self, content=None, embed=None, view=None, **kwargs):
        """Tangkap output. `view` (tombol Discord) sengaja DIABAIKAN.

        Button/Select tidak bisa dipakai di WhatsApp, jadi isinya hilang.
        """
        text = convert_embed_to_wa_text(embed)
        if content:
            extra = convert_embed_to_wa_text(content)
            text = f"{text}\n\n{extra}".strip() if text else extra
        if text:
            self.sent_parts.append(text)
        return FakeSentMessage(text)

    async def reply(self, content=None, **kwargs):
        return await self.send(content=content, **kwargs)

    def collected_text(self) -> str:
        return "\n\n".join(self.sent_parts).strip()


# -------------------------------------------------------------
# ROUTE FLASK
# -------------------------------------------------------------
# `bot` diisi oleh main.py begitu bot siap. Module ini tetap bisa di-import
# tanpa token Discord (dipakai oleh bridge_test.py).
bot = None
COMMAND_TIMEOUT = 20.0

# Diekspos sebagai Blueprint supaya bisa dipasang pada app Flask milik
# keep_alive.py (satu port 8080 untuk semua route).
bridge_bp = Blueprint("bridge", __name__)

# App mandiri supaya modul ini bisa langsung dijalankan/testing sendiri.
# Registrasi blueprint dilakukan SETELAH semua route terdefinisi (lihat
# bagian paling bawah file ini) karena Flask mengunci blueprint setelah
# didaftarkan sekali.
app = Flask(__name__)


def _error(code, message, status):
    return jsonify({"status": "error", "code": code, "response": message}), status


def _build_call_args(cmd, args):
    """Petakan argumen string ke parameter command berdasarkan signaturenya.

    Kenapa perlu: beberapa command punya parameter keyword-only, misalnya
    `hunt(ctx, *, monster_name=None)` (zenith_features.py:2260) dan
    `monster(ctx, *, query=None)` (baris 2349). Kalau argumen dikirim
    positional, Python melempar TypeError. inspected approach ini aman
    untuk kedua gaya parameter.

    Parameter bertipe `discord.Member` dilewati karena tidak ada di WA.
    Parameter bertipe `int` dikonversi dari string.
    """
    import inspect

    try:
        signature = inspect.signature(cmd.callback)
    except (TypeError, ValueError):
        return []

    positional, keywords = [], {}

    for name, param in signature.parameters.items():
        if name == "ctx" or name in _MEMBER_PARAM_NAMES:
            continue

        annotation_name = getattr(param.annotation, "__name__", "")
        if annotation_name == "Member":
            continue

        if not args:
            break

        value = args.pop(0)
        if param.annotation is int:
            try:
                value = int(str(value).strip())
            except (TypeError, ValueError):
                pass

        if param.kind is inspect.Parameter.KEYWORD_ONLY:
            keywords[name] = value
        else:
            positional.append(value)

    return positional, keywords


def _run_on_bot_loop(cmd, ctx, args):
    """Jalankan command Discord DI DALAM event loop bot.

    WAJIB: `persist_zenith_state()` (zenith_features.py:86) memakai
    `asyncio.Lock` + `asyncio.to_thread(sqlite)`. Kalau dipanggil dari
    thread Flask, lock-nya akan mengikat ke loop yang salah dan SQLite bisa
    korup. Karena itu coroutine diteruskan ke `bot.loop`.
    """
    import asyncio

    async def runner():
        # `cmd.callback` dipilih (bukan `cmd.invoke`) supaya converter
        # discord.py tidak mencari Member sungguhan lewat `ctx.guild`.
        positional, keywords = _build_call_args(cmd, args)
        return await cmd.callback(ctx, *positional, **keywords)

    future = asyncio.run_coroutine_threadsafe(runner(), bot.loop)
    return future.result(timeout=COMMAND_TIMEOUT)


@bridge_bp.route("/health", methods=["GET"])
def health():
    ready = bool(bot) and bool(getattr(bot, "is_ready", lambda: False)())
    return jsonify({
        "status": "ok",
        "bot_ready": ready,
        "commands": len(getattr(bot, "commands", []) or []),
        "bridge_secret": secret_strength(),
        "wa_namespace": {
            "base": WA_ID_BASE,
            "min": WA_ID_MIN,
            "max": WA_ID_MAX,
            "digits": 16,
            "max_wa_digits": WA_NUMBER_MAX_DIGITS,
        },
        "allowed_commands": sorted(ALLOWED_COMMANDS),
    })


@bridge_bp.route("/api/v1/bridge/execute", methods=["POST"])
def bridge_execute():
    if not is_secret_valid(request.headers.get("x-bridge-token", "")):
        return _error("unauthorized", "Token bridge tidak valid.", 401)

    payload = request.get_json(silent=True) or {}
    command = str(payload.get("command", "")).strip().lower()
    sender = str(payload.get("sender", "")).strip()
    args = payload.get("args") or []

    if not command or not sender:
        return _error("bad_request", "Field 'command' dan 'sender' wajib diisi.", 400)

    if command in BLOCKED_COMMANDS:
        return _error(
            "forbidden",
            f"Command '{command}' tidak tersedia lewat bridge WhatsApp.",
            403,
        )

    target_name = ALLOWED_COMMANDS.get(command)
    if not target_name:
        # Alasan khusus kalau command sengaja dikeluarkan karena menulis
        # state (bukan sekadar tidak dikenal).
        if command in WRITE_COMMANDS:
            return _error(
                "read_only",
                f"{command} mengubah data pemain (koin/progress), jadi tidak "
                "bisa lewat WhatsApp. Mainkan di Discord saja supaya aman "
                "dari data dobel.",
                403,
            )
        allowed = ", ".join(sorted(ALLOWED_COMMANDS))
        return _error(
            "forbidden",
            f"Command '{command}' tidak diizinkan. Pilihan: {allowed}",
            403,
        )

    if not isinstance(args, list):
        args = [args]
    args = [str(item) for item in args][:20]

    try:
        uid = wa_number_to_id(sender)
    except ValueError:
        return _error("bad_request", "Nomor WhatsApp pengirim tidak valid.", 400)

    if not rate_limit_ok(str(uid)):
        return _error("rate_limited", "Terlalu banyak permintaan. Tunggu sebentar.", 429)

    if bot is None:
        return _error("bot_not_ready", "Bot Discord belum siap. Coba lagi sebentar.", 503)

    cmd = bot.get_command(target_name)
    if cmd is None:
        return _error(
            "bot_not_ready",
            f"Command Discord '{target_name}' belum terdaftar.",
            503,
        )

    name = str(payload.get("name") or f"Hunter {uid}")[:80]
    fake_ctx = FakeContext(bot, uid, name)

    try:
        _run_on_bot_loop(cmd, fake_ctx, list(args))
    except TimeoutError:
        return _error("command_failed", "Perintah terlalu lama, dibatalkan.", 504)
    except Exception as exc:  # noqa: BLE001 - balasan aman, tanpa traceback
        logger.exception("Bridge command '%s' gagal: %s", command, exc)
        return _error("command_failed", "Perintah gagal diproses di sisi Discord.", 500)

    text = fake_ctx.collected_text()
    if not text.strip():
        text = "Perintah selesai tanpa output. Coba lagi dengan argumen yang sesuai."

    return jsonify({
        "status": "success",
        "command": command,
        "response": chunk_text(text),
    }), 200


# Semua route sudah terdaftar -> baru daftarkan blueprint ke app mandiri.
# (keep_alive.py mendaftarkannya ke app-nya sendiri lewat `bridge_bp`.)
app.register_blueprint(bridge_bp)
