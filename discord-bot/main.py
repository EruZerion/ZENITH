import discord
from discord.ext import commands
import asyncio
import os
import sys

from bridge_env import load_env_file

# Muat .env sebelum apa pun yang membaca environment.
# Variabel dari Discloud tetap menang atas isi file.
load_env_file()

# -------------------------------------------------------------
# 1. BOT CONFIGURATION & INTENTS
# -------------------------------------------------------------
intents = discord.Intents.default()
intents.guilds = True
intents.members = True
intents.messages = True
intents.message_content = True

bot = commands.Bot(command_prefix="!", intents=intents, help_command=None)
# Token TIDAK lagi ditulis plaintext di file ini.
TOKEN = os.environ.get("DISCORD_TOKEN", "").strip()

# -------------------------------------------------------------
# 2. MODULE LOADER (CORE DEPLOYER & ZENITH SYSTEM)
# -------------------------------------------------------------
@bot.event
async def setup_hook():
    print("\n⚙️  [SYSTEM] Memulai pemuatan modul internal...")

    # Load Module 1: ZGSX Core Deployer (Server Setup & Deployment)
    try:
        import zgsx_core_deployer
        # Mendaftarkan command dari core deployer jika menggunakan fungsi setup
        if hasattr(zgsx_core_deployer, "setup_core_commands"):
            await zgsx_core_deployer.setup_core_commands(bot)
        print("  ├─ 🟢 [CORE] Module 'zgsx_core_deployer' terhubung!")
    except Exception as e:
        print(f"  ├─ 🔴 [CORE ERROR] Gagal memuat zgsx_core_deployer: {e}")

    # Load Module 2: Zenith Features (RPG, Economy, Minigames & Utility)
    try:
        from zenith_features import setup_zenith_commands
        await setup_zenith_commands(bot)
        print("  └─ 🟢 [ZENITH] Module 'zenith_features' terhubung!")
    except Exception as e:
        print(f"  └─ 🔴 [ZENITH ERROR] Gagal memuat zenith_features: {e}")


# -------------------------------------------------------------
# 3. STARTUP BANNER & SYSTEM MONITOR
# -------------------------------------------------------------
def print_feature_overview():
    print("\n" + "─" * 60)
    print(" ✨ ZENITH GENESIS — FITUR TERBARU")
    print(" ⚔️  RPG      : !hunt [monster], !party, !contract, !explore, !king, !monster <nama>")
    print("               !leaderboard [hr|wealth|hunts|achievements|titles|crowns|overall]")
    print("               !achievements [system] [halaman] — 50 achievement per sistem")
    print("               !use Potion|Mega Potion|Max Potion|Regen Potion — Regen: 5 HP × 5 ronde")
    print(" 🛡️  Gear     : !craft_equipment search, !equip, !upgrade, !meal, !camp, !quest_board")
    print(" 💰 Ekonomi  : !shop [kategori], !buy, !mine, !bank, !deposit, !withdraw, !give, !rob")
    print(" 🍜 Warung   : !warung recipes/shop/buy/cook/menu/orders, !order, !eat")
    print(" 🏪 Market   : !auction_start <nama item> <harga>, !bid <jumlah>, !booth")
    print(" 🐾 Pet      : !adopt_pet, !feed_pet, !pet_profile, !pet_feed, !pet_groom, !pet_play, !pet_pat")
    print(" 🎨 Simulasi : !garage, !pc, !cafe, !fishfarm, !gym, !workbench")
    print(" 🖥️  Sistem   : !sysadmin status/start/resolve • alerts on/off (admin)")
    print(" 🎲 Games    : !slots, !minesweeper, !drag_race, !billiard, !rps, !coinflip")
    print(" 📜 Lainnya  : !recipes, !cook, !quiz, !title (50k–300k), !zprofile, !cmd")
    print(" 👑 Creator  : !puja, !setoran, !doapencipta, !puja_auto (1 jam/server opt-in)")
    print(" 💡 Gunakan !cmd di Discord untuk panduan argumen lengkap.")
    print(f" 📌 {len(bot.commands)} command tersedia.")
    print("─" * 60 + "\n")


@bot.event
async def on_ready():
    bot.help_command = None

    print(f"🔍 [DEBUG] Bot commands: {len(bot.commands)}")
    print(f"🔍 [DEBUG] Tree commands: {len(bot.tree.get_commands())}")

    # Hybrid commands are registered in the GLOBAL scope. A guild-scoped sync
    # only sends commands registered for that specific guild, so the global set
    # must be copied into the guild first, otherwise the payload is empty and
    # Discord ends up with zero slash commands.
    try:
        for guild in bot.guilds:
            bot.tree.copy_global_to(guild=guild)
            synced = await bot.tree.sync(guild=guild)
            print(f"✅ Guild {guild.name} ({guild.id}): {len(synced)} Slash Commands synced")
    except Exception as e:
        print(f"❌ Gagal sync command: {e}")

    print("\n" + "=" * 60)
    print("  ███████╗ ██████╗  ███████╗ ██╗  ██╗")
    print("  ╚══███╔╝██╔════╝  ██╔════╝ ╚██╗██╔╝")
    print("    ███╔╝ ██║  ███╗ ███████╗  ╚███╔╝ ")
    print("   ███╔╝  ██║   ██║ ╚════██║  ██╔██╗ ")
    print("  ███████╗╚██████╔╝ ███████║ ██╔╝ ██╗")
    print("  ╚══════╝ ╚═════╝  ╚══════╝ ╚═╝  ╚═╝")
    print("   --- ZENITH GENESIS SOCIETY EXECUTIVE SYSTEM ---")
    print("=" * 60)
    print(f" 🤖 BOT STATUS   : ONLINE & OPERATIONAL")
    print(f" 👤 BOT IDENTITY : {bot.user.name} (ID: {bot.user.id})")
    print(f" 🌐 SERVERS      : Active in {len(bot.guilds)} Guild(s)")
    print("═"*60)
    print(" 📌 ADMIN DEPLOYMENT COMMANDS:")
    print("   ├─ !build_super_server    : Rakit Struktur Kategori & Channel")
    print("   ├─ !setup_roles_and_locks : Buat Hirarki Role & Gembok Info")
    print("   ├─ !send_rules            : Deploy Protocol Embed (Rules)")
    print("   ├─ !send_roles            : Deploy Self-Role Button Form")
    print("   ├─ !send_announce         : Deploy Welcome/Announcement Embed")
    print("   └─ !send_directory        : Deploy Server Directory Embed")
    print_feature_overview()

    # Kirim referensi objek bot ke bridge_api supaya endpoint bisa
    # menjalankan command Discord (butuh bot.loop + bot.get_command).
    try:
        import bridge_api
        bridge_api.bot = bot
        print("═" * 60)
        print(" 🌐 BRIDGE STATUS : AKTIF")
        print(f"   ├─ Command bridged : {len(bridge_api.ALLOWED_COMMANDS)}")
        print(f"   ├─ Endpoint        : POST /api/v1/bridge/execute")
        print(f"   ├─ Health          : GET /health")
        print(f"   └─ Secret terpasang: "
              f"{'YA' if os.environ.get('BRIDGE_SECRET_KEY') else 'BELUM'}")
        print("═" * 60)
    except Exception as exc:  # noqa: BLE001
        print(f" 🌐 BRIDGE STATUS : GAGAL ({exc})")


# Force sync slash commands to Discord (Owner only)
@bot.hybrid_command(
    name="sync_commands",
    description="[OWNER ONLY] Force sync all slash commands to Discord"
)
@commands.is_owner()
async def force_sync_commands(ctx: commands.Context):
    if ctx.guild is None:
        if ctx.interaction is not None:
            await ctx.interaction.response.send_message(
                "Perintah ini hanya bisa dipakai di dalam server.", ephemeral=True
            )
        else:
            await ctx.send("Perintah ini hanya bisa dipakai di dalam server.")
        return

    lines_out = []
    try:
        bot.tree.copy_global_to(guild=ctx.guild)
        synced = await bot.tree.sync(guild=ctx.guild)
        lines_out.append(f"✅ {ctx.guild.name}: {len(synced)} slash commands")
    except Exception as e:
        lines_out.append(f"❌ {ctx.guild.name}: {e}")

    try:
        synced_global = await bot.tree.sync()
        lines_out.append(f"🌐 Global: {len(synced_global)} slash commands")
    except Exception as e:
        lines_out.append(f"❌ Global: {e}")

    msg = "\n".join(lines_out)
    if ctx.interaction is not None:
        await ctx.interaction.response.send_message(msg, ephemeral=True)
    else:
        await ctx.send(msg)
    print(f"[SYNC] {ctx.author} ({ctx.author.id}) -> {msg}")



# -------------------------------------------------------------
# 5. RUN BOT
# -------------------------------------------------------------
if __name__ == "__main__":
    if not TOKEN:
        print("\n🔴 [FATAL] DISCORD_TOKEN tidak ditemukan.")
        print("   Buat file .env di folder bot ini, berisi:")
        print("   DISCORD_TOKEN=<token dari Discord Developer Portal>")
        print("   Lihat .env.example untuk template.\n")
        sys.exit(1)

    # Aktifkan web server + REST API bridge di background thread
    # (Flask, port 8080) supaya tidak memblokir event loop discord.py.
    try:
        import keep_alive
        keep_alive.keep_alive()
        print("  ├─ 🔌 [WEB] Server bridge aktif di port 8080.")
    except Exception as exc:  # noqa: BLE001
        print(f"  ├─ 🔴 [WEB ERROR] Gagal menyalakan web server: {exc}")

    if os.environ.get("BRIDGE_SECRET_KEY", "").strip():
        print("  ├─ 🔑 [BRIDGE] BRIDGE_SECRET_KEY terpasang.")
    else:
        print("  ├─ 🟡 [BRIDGE] BRIDGE_SECRET_KEY belum di-set di .env.")

    bot.run(TOKEN)