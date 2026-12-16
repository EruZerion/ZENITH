import asyncio
import logging
import random
import re
from datetime import datetime, timedelta, timezone

import discord
from discord.ext import commands
from zenith_achievements import format_unlock_notification, record_progress


logger = logging.getLogger(__name__)

_STATE_KEY = "sysadmin"
_MAX_SUBSCRIPTIONS_PER_GUILD = 5
_MAX_ALERT_RECIPIENTS = 20
_INCIDENT_DURATION = timedelta(minutes=5)
_USER_COOLDOWN = timedelta(minutes=15)
_TERMINAL_COMMAND = re.compile(
    r"(?:status|restart|verify) (?:gateway|database|quest-api)"
    r"|tail /var/log/(?:gateway|database|quest-api)\.log"
)

_INCIDENTS = (
    {
        "service": "gateway",
        "objective": "Pulihkan gateway: periksa status dan log, mulai ulang layanan, lalu verifikasi.",
        "steps": (
            "status gateway",
            "tail /var/log/gateway.log",
            "restart gateway",
            "verify gateway",
        ),
    },
    {
        "service": "database",
        "objective": "Pulihkan database: periksa status dan log, mulai ulang layanan, lalu verifikasi.",
        "steps": (
            "status database",
            "tail /var/log/database.log",
            "restart database",
            "verify database",
        ),
    },
    {
        "service": "quest-api",
        "objective": "Pulihkan quest-api: periksa status dan log, mulai ulang layanan, lalu verifikasi.",
        "steps": (
            "status quest-api",
            "tail /var/log/quest-api.log",
            "restart quest-api",
            "verify quest-api",
        ),
    },
)

_ALERT_TEXTS = (
    "Lonjakan latensi terdeteksi pada salah satu node. Tim pemantau sedang memeriksa metrik.",
    "Antrean sinkronisasi meningkat sementara. Layanan tetap berjalan dalam mode stabil.",
    "Pemeriksaan berkala menemukan paket data tertunda. Pemrosesan ulang dijadwalkan.",
    "Satu node memasuki mode pemeliharaan singkat. Kapasitas layanan masih mencukupi.",
)


def _utcnow():
    return datetime.now(timezone.utc)


def _iso(value):
    return value.isoformat()


def _parse_time(value):
    if not isinstance(value, str):
        return None
    try:
        parsed = datetime.fromisoformat(value)
    except ValueError:
        return None
    if parsed.tzinfo is None:
        return parsed.replace(tzinfo=timezone.utc)
    return parsed.astimezone(timezone.utc)


def _as_int(value, fallback=0):
    try:
        return int(value)
    except (TypeError, ValueError):
        return fallback


def _embed(title, description, color=0x3498DB):
    return discord.Embed(title=title, description=description, color=color)


async def _send(ctx, *, content=None, embed=None):
    await ctx.send(
        content=content,
        embed=embed,
        allowed_mentions=discord.AllowedMentions.none(),
    )


def _state_for(world_data):
    state = world_data.get(_STATE_KEY)
    if not isinstance(state, dict):
        state = {}
        world_data[_STATE_KEY] = state
    state["health"] = max(0, min(100, _as_int(state.get("health"), 100)))
    if not isinstance(state.get("active_users"), list):
        state["active_users"] = []
    if not isinstance(state.get("subscriptions"), dict):
        state["subscriptions"] = {}
    return state


def _active_users(state):
    return state["active_users"]


def _remember_incident(state, user_id):
    user_id = str(user_id)
    if user_id not in state["active_users"]:
        state["active_users"].append(user_id)


def _forget_incident(state, user_id):
    user_id = str(user_id)
    state["active_users"][:] = [
        existing for existing in state["active_users"] if str(existing) != user_id
    ]


def _guild_text_channel(ctx):
    return (
        ctx.guild is not None
        and isinstance(ctx.channel, discord.TextChannel)
        and ctx.channel.guild.id == ctx.guild.id
    )


def _is_manager(member):
    permissions = getattr(member, "guild_permissions", None)
    return bool(
        permissions
        and (getattr(permissions, "administrator", False) or getattr(permissions, "manage_guild", False))
    )


def _cooldown_until(user):
    return _parse_time(user.get("sysadmin_cooldown_until"))


def _make_status_embed(state, user):
    health = state["health"]
    filled = round(health / 10)
    bar = "█" * filled + "░" * (10 - filled)
    if health >= 70:
        condition = "Stabil"
        color = 0x2ECC71
    elif health >= 35:
        condition = "Terganggu"
        color = 0xF1C40F
    else:
        condition = "Kritis"
        color = 0xE74C3C

    description = f"**Kesehatan server:** `{health}/100` — {condition}\n`{bar}`"
    incident = user.get("sysadmin_incident")
    if isinstance(incident, dict):
        expires = _parse_time(incident.get("expires_at"))
        if expires:
            remaining = max(0, int((expires - _utcnow()).total_seconds()))
            description += f"\n**Insiden Anda:** aktif · {remaining // 60}:{remaining % 60:02d} tersisa"
    cooldown = _cooldown_until(user)
    if cooldown and cooldown > _utcnow():
        description += f"\n**Cooldown:** hingga <t:{int(cooldown.timestamp())}:R>"
    return _embed("🖥️ Status Sysadmin Zenith", description, color)


def _finish_incident(state, user, user_id, outcome):
    user["sysadmin_incident"] = None
    user["sysadmin_cooldown_until"] = _iso(_utcnow() + _USER_COOLDOWN)
    _forget_incident(state, user_id)

    if outcome == "resolved":
        state["health"] = min(100, state["health"] + 12)
        user["coins"] = max(0, _as_int(user.get("coins"), 0)) + 100
        return _embed(
            "✅ Insiden terselesaikan",
            "Layanan kembali sehat. **Kesehatan server +12** dan Anda menerima **100 koin**.\n"
            "Cooldown sysadmin: 15 menit.",
            0x2ECC71,
        )

    state["health"] = max(0, state["health"] - 10)
    reason = "Waktu insiden habis" if outcome == "timeout" else "Kesempatan diagnosis habis"
    return _embed(
        "⚠️ Insiden gagal ditangani",
        f"{reason}. Layanan mengalami gangguan lanjutan: **kesehatan server −10**. "
        "Tidak ada hadiah koin.\nCooldown sysadmin: 15 menit.",
        0xE67E22,
    )


def _is_terminal_command(command):
    return bool(_TERMINAL_COMMAND.fullmatch(command))


def _terminal_output(command, service):
    if command == f"status {service}":
        return f"{service}: tidak sehat; pemeriksaan lanjutan diperlukan."
    if command == f"tail /var/log/{service}.log":
        return "Log menunjukkan proses berhenti setelah pemeriksaan healthcheck gagal."
    if command == f"restart {service}":
        return f"{service}: proses dimulai ulang; lakukan verifikasi."
    if command == f"verify {service}":
        return f"{service}: healthcheck lulus; layanan tersedia."
    return None


async def _persist(runtime):
    await runtime["persist_state"]()


async def _notify_timeout(runtime, incident):
    channel_id = incident.get("channel_id")
    if not channel_id:
        return
    bot = runtime["bot"]
    channel = bot.get_channel(_as_int(channel_id))
    if channel is None:
        return
    try:
        await channel.send(
            embed=_embed(
                "⏱️ Insiden sysadmin berakhir",
                "Waktu penanganan habis. **Kesehatan server −10** dan cooldown 15 menit berlaku.",
                0xE67E22,
            ),
            allowed_mentions=discord.AllowedMentions.none(),
        )
    except discord.HTTPException:
        logger.exception("Gagal mengirim notifikasi timeout sysadmin ke channel %s.", channel_id)


async def _expire_incidents(runtime):
    state = _state_for(runtime["world_data"])
    now = _utcnow()
    changed = False
    expired_incidents = []
    active_ids = list(_active_users(state))

    for raw_user_id in active_ids:
        user_id = _as_int(raw_user_id, None)
        if user_id is None:
            _forget_incident(state, raw_user_id)
            changed = True
            continue
        user = runtime["get_user"](user_id)
        incident = user.get("sysadmin_incident")
        if not isinstance(incident, dict):
            _forget_incident(state, raw_user_id)
            changed = True
            continue
        expires = _parse_time(incident.get("expires_at"))
        if expires is None or expires <= now:
            expired_incidents.append((user_id, incident))
            _finish_incident(state, user, user_id, "timeout")
            changed = True

    if changed:
        await _persist(runtime)
    for _, incident in expired_incidents:
        await _notify_timeout(runtime, incident)


async def _send_alert(runtime, guild_id, channel_id, text):
    bot = runtime["bot"]
    guild = bot.get_guild(_as_int(guild_id))
    channel = guild.get_channel(_as_int(channel_id)) if guild else None
    if channel is None:
        try:
            channel = await bot.fetch_channel(_as_int(channel_id))
        except discord.HTTPException:
            logger.exception(
                "Gagal mengambil channel sysadmin alert %s di guild %s.",
                channel_id,
                guild_id,
            )
            return
    if not isinstance(channel, discord.TextChannel):
        logger.warning(
            "Melewati sysadmin alert karena channel %s bukan text channel biasa.",
            channel_id,
        )
        return
    try:
        await channel.send(
            embed=_embed("📡 Laporan Insiden Zenith", text, 0x5865F2),
            allowed_mentions=discord.AllowedMentions.none(),
        )
    except discord.HTTPException:
        logger.exception(
            "Gagal mengirim sysadmin alert ke channel %s di guild %s.",
            channel_id,
            guild_id,
        )


async def _scheduler(runtime):
    bot = runtime["bot"]
    await bot.wait_until_ready()
    state = _state_for(runtime["world_data"])
    due = _parse_time(state.get("next_alert_at"))
    if due is None:
        state["next_alert_at"] = _iso(_utcnow() + timedelta(minutes=random.randint(30, 60)))
        await _persist(runtime)

    while True:
        await asyncio.sleep(60)
        await _expire_incidents(runtime)
        state = _state_for(runtime["world_data"])
        due = _parse_time(state.get("next_alert_at"))
        if due is None or due > _utcnow():
            continue

        # Advance and persist before sending so a restart cannot duplicate this alert.
        state["next_alert_at"] = _iso(_utcnow() + timedelta(minutes=random.randint(30, 60)))
        await _persist(runtime)
        text = random.choice(_ALERT_TEXTS)
        subscriptions = state["subscriptions"]
        recipients = [
            (guild_id, channel_id)
            for guild_id, channels in list(subscriptions.items())
            if isinstance(channels, list)
            for channel_id in channels
        ][: _MAX_ALERT_RECIPIENTS]
        for guild_id, channel_id in recipients:
            await _send_alert(runtime, guild_id, channel_id, text)


async def setup_sysadmin_commands(bot, get_user, persist_state, world_data):
    """Register sysadmin commands and start one persisted alert/timeout scheduler."""
    runtime = getattr(bot, "_zenith_sysadmin_runtime", None)
    if not isinstance(runtime, dict):
        runtime = {}
        setattr(bot, "_zenith_sysadmin_runtime", runtime)
    runtime.update(
        bot=bot,
        get_user=get_user,
        persist_state=persist_state,
        world_data=world_data,
    )
    _state_for(world_data)

    registered = bot.get_command("sysadmin")
    current_command = runtime.get("command")
    if registered is not None and registered is not current_command:
        raise RuntimeError("Command !sysadmin sudah terdaftar oleh modul lain.")

    if current_command is None or registered is None:

        @commands.hybrid_command(name="sysadmin", description="Status server, puzzle insiden, dan langganan alert")
        async def sysadmin(ctx, action: str = None, *, argument: str = ""):
            state = _state_for(runtime["world_data"])
            user = runtime["get_user"](ctx.author.id)
            action_name = (action or "help").casefold()
            remainder = argument.strip()

            if action_name in {"help", "bantuan"}:
                await _send(
                    ctx,
                    embed=_embed(
                        "🖥️ Bantuan Sysadmin",
                        "`!sysadmin status` — kesehatan server\n"
                        "`!sysadmin start` — mulai puzzle insiden\n"
                        "`!sysadmin resolve <perintah>` — jalankan perintah terminal\n"
                        "`!sysadmin alerts on|off` — langganan alert channel (admin/manager)",
                    ),
                )
                return

            if action_name == "status":
                await _send(ctx, embed=_make_status_embed(state, user))
                return

            if action_name == "start":
                if not _guild_text_channel(ctx):
                    await _send(ctx, content="Mulai insiden hanya dapat dilakukan di server melalui text channel.")
                    return
                if isinstance(user.get("sysadmin_incident"), dict):
                    await _send(ctx, content="Anda masih memiliki insiden aktif. Selesaikan dengan `!sysadmin resolve <perintah>`.")
                    return
                cooldown = _cooldown_until(user)
                if cooldown and cooldown > _utcnow():
                    await _send(ctx, content=f"Cooldown aktif hingga <t:{int(cooldown.timestamp())}:R>.")
                    return

                puzzle = random.choice(_INCIDENTS)
                expires = _utcnow() + _INCIDENT_DURATION
                user["sysadmin_incident"] = {
                    "service": puzzle["service"],
                    "steps": list(puzzle["steps"]),
                    "progress": 0,
                    "attempts_left": 3,
                    "expires_at": _iso(expires),
                    "guild_id": ctx.guild.id,
                    "channel_id": ctx.channel.id,
                }
                _remember_incident(state, ctx.author.id)
                await _persist(runtime)
                embed = _embed(
                    f"🚨 Insiden: {puzzle['service']}",
                    f"{puzzle['objective']}\n\n"
                    "**Terminal yang tersedia**\n"
                    "`status <layanan>`\n"
                    "`tail /var/log/<layanan>.log`\n"
                    "`restart <layanan>`\n"
                    "`verify <layanan>`\n\n"
                    "Masukkan satu perintah tiap kali memakai `!sysadmin resolve ...`. "
                    "**3 kesalahan** diperbolehkan; insiden berakhir dalam **5 menit**.",
                    0xE74C3C,
                )
                embed.set_footer(text=f"Kedaluwarsa <t:{int(expires.timestamp())}:R>")
                await _send(ctx, embed=embed)
                return

            if action_name == "resolve":
                incident = user.get("sysadmin_incident")
                if not isinstance(incident, dict):
                    await _send(ctx, content="Tidak ada insiden aktif. Gunakan `!sysadmin start`.")
                    return
                expires = _parse_time(incident.get("expires_at"))
                if expires is None or expires <= _utcnow():
                    result = _finish_incident(state, user, ctx.author.id, "timeout")
                    await _persist(runtime)
                    await _send(ctx, embed=result)
                    return
                terminal_command = " ".join(remainder.casefold().split())
                if not terminal_command:
                    await _send(ctx, content="Sertakan satu perintah terminal, misalnya `!sysadmin resolve status gateway`.")
                    return
                if not _is_terminal_command(terminal_command):
                    await _send(
                        ctx,
                        content="Perintah tidak dikenal dan tidak mengurangi kesempatan. Gunakan sintaks terminal yang ditampilkan saat insiden dimulai.",
                    )
                    return

                service = incident.get("service")
                steps = incident.get("steps")
                progress = _as_int(incident.get("progress"), 0)
                if not isinstance(steps, list) or not steps or progress < 0 or progress >= len(steps):
                    await _send(ctx, content="Data insiden tidak valid; insiden dibatalkan tanpa penalti.")
                    user["sysadmin_incident"] = None
                    _forget_incident(state, ctx.author.id)
                    await _persist(runtime)
                    return

                expected = str(steps[progress])
                if terminal_command != expected:
                    attempts = max(0, _as_int(incident.get("attempts_left"), 3) - 1)
                    incident["attempts_left"] = attempts
                    if attempts == 0:
                        result = _finish_incident(state, user, ctx.author.id, "failed")
                        await _persist(runtime)
                        await _send(ctx, embed=result)
                        return
                    await _persist(runtime)
                    await _send(
                        ctx,
                        content=f"Perintah valid, tetapi tidak sesuai langkah diagnosis. Kesempatan tersisa: **{attempts}**.",
                    )
                    return

                incident["progress"] = progress + 1
                output = _terminal_output(terminal_command, service)
                if progress + 1 == len(steps):
                    result = _finish_incident(state, user, ctx.author.id, "resolved")
                    unlocks = record_progress(user, "sysadmin", "sysadmin_resolve")
                    unlocks += record_progress(user, "sysadmin", "sysadmin_streak")
                    unlocks += record_progress(user, "sysadmin", "sysadmin_recovery")
                    if _as_int(incident.get("attempts_left"), 3) == 3:
                        unlocks += record_progress(user, "sysadmin", "sysadmin_perfect")
                        unlocks += record_progress(user, "sysadmin", "sysadmin_no_hint")
                    notification = format_unlock_notification(unlocks)
                    result.description = f"```text\n{output}\n```\n{result.description}"
                    if notification:
                        result.description += f"\n{notification}"
                    await _persist(runtime)
                    await _send(ctx, embed=result)
                    return

                await _persist(runtime)
                await _send(
                    ctx,
                    embed=_embed(
                        "💻 Terminal Zenith",
                        f"```text\n{output}\n```\n"
                        f"Langkah {progress + 1}/{len(steps)} selesai. Lanjutkan diagnosis.",
                        0x3498DB,
                    ),
                )
                return

            if action_name == "alerts":
                option = remainder.casefold()
                if option not in {"on", "off"}:
                    await _send(ctx, content="Gunakan `!sysadmin alerts on` atau `!sysadmin alerts off`.")
                    return
                if not _guild_text_channel(ctx):
                    await _send(ctx, content="Pengaturan alert hanya tersedia di text channel server.")
                    return
                if not _is_manager(ctx.author):
                    await _send(ctx, content="Hanya admin atau manager server (Manage Server) yang dapat mengatur langganan alert.")
                    return

                guild_key = str(ctx.guild.id)
                channels = state["subscriptions"].get(guild_key, [])
                if not isinstance(channels, list):
                    channels = []
                channel_id = ctx.channel.id
                if option == "on":
                    if not ctx.channel.permissions_for(ctx.guild.me).send_messages:
                        await _send(ctx, content="Bot tidak memiliki izin mengirim pesan di channel ini; langganan tidak diaktifkan.")
                        return
                    if channel_id in channels:
                        await _send(ctx, content="Channel ini sudah berlangganan alert sysadmin.")
                        return
                    if len(channels) >= _MAX_SUBSCRIPTIONS_PER_GUILD:
                        await _send(
                            ctx,
                            content=f"Maksimal {_MAX_SUBSCRIPTIONS_PER_GUILD} channel alert per server.",
                        )
                        return
                    channels.append(channel_id)
                    state["subscriptions"][guild_key] = channels
                    await _persist(runtime)
                    await _send(
                        ctx,
                        embed=_embed(
                            "🔔 Alert diaktifkan",
                            "Channel ini berlangganan laporan insiden acak setiap 30–60 menit. "
                            "Hanya text channel terdaftar yang menerima alert.",
                            0x2ECC71,
                        ),
                    )
                    return

                if channel_id not in channels:
                    await _send(ctx, content="Channel ini tidak memiliki langganan alert aktif.")
                    return
                channels = [existing for existing in channels if existing != channel_id]
                if channels:
                    state["subscriptions"][guild_key] = channels
                else:
                    state["subscriptions"].pop(guild_key, None)
                await _persist(runtime)
                await _send(ctx, embed=_embed("🔕 Alert dinonaktifkan", "Channel ini tidak lagi menerima alert.", 0x95A5A6))
                return

            await _send(ctx, content="Aksi tidak dikenal. Gunakan `!sysadmin` untuk melihat bantuan.")

        runtime["command"] = sysadmin
        bot.add_command(sysadmin)

    task = getattr(bot, "_zenith_sysadmin_scheduler_task", None)
    if task is None or task.done():
        task = asyncio.create_task(_scheduler(runtime), name="zenith-sysadmin-scheduler")
        setattr(bot, "_zenith_sysadmin_scheduler_task", task)

    state = _state_for(world_data)
    if _parse_time(state.get("next_alert_at")) is None:
        state["next_alert_at"] = _iso(_utcnow() + timedelta(minutes=random.randint(30, 60)))
        await _persist(runtime)
