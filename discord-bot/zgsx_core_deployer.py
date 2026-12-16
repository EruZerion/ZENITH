import discord
from discord.ext import commands, tasks
from discord.ui import Button, View
import asyncio
import aiohttp
import time
from typing import Union

# Owner ID for security checks
CREATOR_USER_ID = 478506609161535488

def is_creator():
    """Check if user is the bot creator/owner."""
    async def predicate(ctx):
        return ctx.author.id == CREATOR_USER_ID
    return commands.check(predicate)

# Helper to safely delete invoking message (only works for prefix commands)
async def safe_delete_message(ctx: commands.Context):
    """Delete invoking message if it's a prefix command (not slash)."""
    if ctx.message is not None and ctx.interaction is None:
        try:
            await ctx.message.delete()
        except (discord.NotFound, discord.Forbidden, discord.HTTPException):
            pass

# -------------------------------------------------------------
# 1. DATABASE STRUKTUR CHANNEL & KATEGORI SUPER SERVER
# -------------------------------------------------------------
CORE_STRUCTURE = {
    "📌 ─── GATHERING HUB ───": [
        ("👋︱welcome", "text"),
        ("📜︱rules-info", "text"),
        ("📢︱announcements", "text"),
        ("🔮︱select-roles", "text"),
        ("🗺️︱server-directory", "text")
    ],
    "💬 ─── MAIN TAVERN ───": [
        ("💬︱obrolan-santai", "text"),
        ("🎮︱general-gaming", "text"),
        ("📸︱gallery-media", "text"),
        ("🤖︱bot-commands", "text"),
        ("🎭︱memes-and-random", "text")
    ],
    "🎙️ ─── DYNAMIC VOICE HUB ───": [
        ("☕︱General Lounge #1", "voice"),
        ("☕︱General Lounge #2", "voice"),
        ("🎮︱Gaming Squad Room", "voice")
    ],
    "🛡️ ─── SYSTEM & LOGS ───": [
        ("📜︱server-logs", "text"),
        ("⚙️︱bot-control", "text")
    ]
}

HOBBY_MASTER = {
    "⚔️ ─── HUNTING & ACTION REALM ───": {"prefix": "mh", "vname": "MH Hunting Room"},
    "🎰 ─── STRATEGY & GACHA ZONE ───": {"prefix": "gacha", "vname": "Gacha Lounge"},
    "🌸 ─── ANIME & MANGA LAB ───": {"prefix": "anime", "vname": "Anime & Watch Lounge"},
    "🎙️ ─── VTUBER & STREAMING ───": {"prefix": "vtuber", "vname": "VTuber Stream Room"},
    "💻 ─── TECH & DEV LAB ───": {"prefix": "tech", "vname": "Dev & Tech Lounge"},
    "📸 ─── CREATIVE & MEDIA ───": {"prefix": "creative", "vname": "Creative Jamming Room"},
    "🎵 ─── MUSIC & AUDIO ───": {"prefix": "music", "vname": "Listening Room"},
    "🏎️ ─── AUTOMOTIVE & RIDE ───": {"prefix": "automotive", "vname": "Garage & Ride Voice"},
    "⚽ ─── SPORTS & RECREATION ───": {"prefix": "sports", "vname": "Sports Lounge"},
    "🎱 ─── LEISURE & BOARD GAMES ───": {"prefix": "leisure", "vname": "Billiard & Card Room"},
    "☕ ─── LIFESTYLE & CULINARY ───": {"prefix": "culinary", "vname": "Culinary Hangout"},
    "📚 ─── STUDY & SELF GROWTH ───": {"prefix": "study", "vname": "Quiet Study Room"},
    "💃 ─── COSPLAY & FASHION ───": {"prefix": "cosplay", "vname": "Cosplay Prep Lounge"},
    "🧸 ─── HOBBY COLLECTIBLES ───": {"prefix": "collectibles", "vname": "Builders Lounge"},
    "🏋️ ─── FITNESS & HEALTH ───": {"prefix": "fitness", "vname": "Workout Session Voice"},
    "✈️ ─── TRAVEL & EXPLORATION ───": {"prefix": "travel", "vname": "Travel Planning Lounge"},
    "🎪 ─── EVENT & POP HUNTER ───": {"prefix": "event", "vname": "Event Coordination Room"},
    "🐾 ─── PETS & ANIMAL CARE ───": {"prefix": "pets", "vname": "Pet Lovers Lounge"},
    "🎥 ─── MOVIES & SHOWS ───": {"prefix": "movies", "vname": "Movie Watch Room"},
    "🛋️ ─── ROOM SETUP & DIY ───": {"prefix": "diy", "vname": "DIY Workshop Voice"}
}

# -------------------------------------------------------------
# 2. DATABASE HAK AKSES & HIRARKI ROLE
# -------------------------------------------------------------
ADMIN_PERMS = discord.Permissions(administrator=True)

STAFF_PERMS = discord.Permissions(
    view_channel=True, send_messages=True, manage_messages=True,
    kick_members=True, ban_members=True, moderate_members=True,
    manage_threads=True, mute_members=True, deafen_members=True,
    move_members=True, read_message_history=True, attach_files=True, embed_links=True
)

MEMBER_PERMS = discord.Permissions(
    view_channel=True, send_messages=True, read_message_history=True,
    attach_files=True, embed_links=True, use_external_emojis=True,
    add_reactions=True, connect=True, speak=True, use_voice_activation=True,
    mention_everyone=False
)

DIVIDER_PERMS = discord.Permissions(view_channel=True, read_message_history=True)

ROLES_TO_CREATE = [
    # 1. MEMBER BASE
    {"name": "🌀 Society Citizen", "color": 0x95A5A6, "hoist": True, "mention": False, "perms": MEMBER_PERMS},
    {"name": "════ COMMUNITY ═════", "color": 0x2C2F33, "hoist": False, "mention": False, "perms": DIVIDER_PERMS},

    # 2. 20 HOBBY ROLES
    {"name": "🛋️ Room Setup & DIY", "color": 0x95A5A6, "hoist": False, "mention": True, "perms": MEMBER_PERMS},
    {"name": "🎥 Cinephile & Movie Buff", "color": 0xC0392B, "hoist": False, "mention": True, "perms": MEMBER_PERMS},
    {"name": "🐾 Pet Lover", "color": 0xF39C12, "hoist": False, "mention": True, "perms": MEMBER_PERMS},
    {"name": "🎪 Event & Pop Hunter", "color": 0x8E44AD, "hoist": False, "mention": True, "perms": MEMBER_PERMS},
    {"name": "✈️ Traveler & Explorer", "color": 0x2980B9, "hoist": False, "mention": True, "perms": MEMBER_PERMS},
    {"name": "🏋️ Fitness & Gym", "color": 0x27AE60, "hoist": False, "mention": True, "perms": MEMBER_PERMS},
    {"name": "🧸 Modelers & Builder", "color": 0x7F8C8D, "hoist": False, "mention": True, "perms": MEMBER_PERMS},
    {"name": "💃 Cosplayer & Fashion", "color": 0xEA4C89, "hoist": False, "mention": True, "perms": MEMBER_PERMS},
    {"name": "📚 Scholar & Self-Growth", "color": 0x34495E, "hoist": False, "mention": True, "perms": MEMBER_PERMS},
    {"name": "☕ Culinary & Lifestyle", "color": 0xE74C3C, "hoist": False, "mention": True, "perms": MEMBER_PERMS},
    {"name": "🎱 Leisure & Board Gamer", "color": 0x16A085, "hoist": False, "mention": True, "perms": MEMBER_PERMS},
    {"name": "⚽ Sports Enthusiast", "color": 0x2ECC71, "hoist": False, "mention": True, "perms": MEMBER_PERMS},
    {"name": "🏎️ Petrolhead & Rider", "color": 0xD35400, "hoist": False, "mention": True, "perms": MEMBER_PERMS},
    {"name": "🎵 Audiophile & Musician", "color": 0x1F8B4C, "hoist": False, "mention": True, "perms": MEMBER_PERMS},
    {"name": "📸 Creative & Media", "color": 0x9B59B6, "hoist": False, "mention": True, "perms": MEMBER_PERMS},
    {"name": "💻 Dev & Tech Specialist", "color": 0x3498DB, "hoist": False, "mention": True, "perms": MEMBER_PERMS},
    {"name": "🎙️ VTuber & Streamer", "color": 0x1ABC9C, "hoist": False, "mention": True, "perms": MEMBER_PERMS},
    {"name": "🌸 Anime Otaku", "color": 0xFF69B4, "hoist": False, "mention": True, "perms": MEMBER_PERMS},
    {"name": "🎰 Gacha Strategist", "color": 0xF1C40F, "hoist": False, "mention": True, "perms": MEMBER_PERMS},
    {"name": "⚔️ Hunter & Action Gamer", "color": 0xE67E22, "hoist": False, "mention": True, "perms": MEMBER_PERMS},
    {"name": "════ HOBBY INTERESTS ═══", "color": 0x2C2F33, "hoist": False, "mention": False, "perms": DIVIDER_PERMS},

    # 3. SPECIAL & VIP
    {"name": "⭐ Genesis Elite", "color": 0xE91E63, "hoist": True, "mention": True, "perms": MEMBER_PERMS},
    {"name": "════ VIP & SPECIAL ════", "color": 0x2C2F33, "hoist": False, "mention": False, "perms": DIVIDER_PERMS},

    # 4. STAFF & MANAGEMENT
    {"name": "🤖 Automaton", "color": 0x7289DA, "hoist": True, "mention": False, "perms": MEMBER_PERMS},
    {"name": "🛡️ Tavern Staff", "color": 0xE74C3C, "hoist": True, "mention": True, "perms": STAFF_PERMS},
    {"name": "⚜️ Siryuz Servant", "color": 0x00E5FF, "hoist": True, "mention": True, "perms": ADMIN_PERMS},
    {"name": "👑 Guild Master", "color": 0xFFD700, "hoist": True, "mention": True, "perms": ADMIN_PERMS}
]

# -------------------------------------------------------------
# 3. HELPER & UI VIEWS (TOMBOL ROLE ASSIGNMENT)
# -------------------------------------------------------------
async def toggle_user_role(interaction: discord.Interaction, role_name: str):
    role = discord.utils.get(interaction.guild.roles, name=role_name)
    if role:
        if role in interaction.user.roles:
            await interaction.user.remove_roles(role)
            await interaction.response.send_message(f"🗑️ Role **{role_name}** berhasil dilepas.", ephemeral=True)
        else:
            await interaction.user.add_roles(role)
            await interaction.response.send_message(f"🎉 Role **{role_name}** berhasil ditambahkan!", ephemeral=True)
    else:
        await interaction.response.send_message(f"⚠️ Role `{role_name}` tidak ditemukan di server.", ephemeral=True)

class UnifiedRoleView(View):
    def __init__(self):
        super().__init__(timeout=None)

    # ROW 0: VERIFICATION
    @discord.ui.button(label="Verifikasi Member (Citizen)", style=discord.ButtonStyle.success, emoji="🌀", custom_id="btn_citizen", row=0)
    async def btn_citizen(self, interaction: discord.Interaction, button: Button):
        await toggle_user_role(interaction, "🌀 Society Citizen")

    # ROW 1: GAMING & TECH
    @discord.ui.button(label="Hunter & Gamer", style=discord.ButtonStyle.primary, emoji="⚔️", custom_id="btn_hunter", row=1)
    async def btn_hunter(self, interaction: discord.Interaction, button: Button):
        await toggle_user_role(interaction, "⚔️ Hunter & Action Gamer")

    @discord.ui.button(label="Gacha Strategist", style=discord.ButtonStyle.primary, emoji="🎰", custom_id="btn_gacha", row=1)
    async def btn_gacha(self, interaction: discord.Interaction, button: Button):
        await toggle_user_role(interaction, "🎰 Gacha Strategist")

    @discord.ui.button(label="Anime Otaku", style=discord.ButtonStyle.primary, emoji="🌸", custom_id="btn_anime", row=1)
    async def btn_anime(self, interaction: discord.Interaction, button: Button):
        await toggle_user_role(interaction, "🌸 Anime Otaku")

    @discord.ui.button(label="VTuber & Streamer", style=discord.ButtonStyle.primary, emoji="🎙️", custom_id="btn_vtuber", row=1)
    async def btn_vtuber(self, interaction: discord.Interaction, button: Button):
        await toggle_user_role(interaction, "🎙️ VTuber & Streamer")

    @discord.ui.button(label="Dev & Tech", style=discord.ButtonStyle.primary, emoji="💻", custom_id="btn_tech", row=1)
    async def btn_tech(self, interaction: discord.Interaction, button: Button):
        await toggle_user_role(interaction, "💻 Dev & Tech Specialist")

    # ROW 2: MEDIA & ENTERTAINMENT
    @discord.ui.button(label="Creative & Media", style=discord.ButtonStyle.secondary, emoji="📸", custom_id="btn_media", row=2)
    async def btn_media(self, interaction: discord.Interaction, button: Button):
        await toggle_user_role(interaction, "📸 Creative & Media")

    @discord.ui.button(label="Audiophile & Music", style=discord.ButtonStyle.secondary, emoji="🎵", custom_id="btn_music", row=2)
    async def btn_music(self, interaction: discord.Interaction, button: Button):
        await toggle_user_role(interaction, "🎵 Audiophile & Musician")

    @discord.ui.button(label="Petrolhead & Rider", style=discord.ButtonStyle.secondary, emoji="🏎️", custom_id="btn_rider", row=2)
    async def btn_rider(self, interaction: discord.Interaction, button: Button):
        await toggle_user_role(interaction, "🏎️ Petrolhead & Rider")

    @discord.ui.button(label="Sports Enthusiast", style=discord.ButtonStyle.secondary, emoji="⚽", custom_id="btn_sports", row=2)
    async def btn_sports(self, interaction: discord.Interaction, button: Button):
        await toggle_user_role(interaction, "⚽ Sports Enthusiast")

    @discord.ui.button(label="Leisure & Board", style=discord.ButtonStyle.secondary, emoji="🎱", custom_id="btn_board", row=2)
    async def btn_board(self, interaction: discord.Interaction, button: Button):
        await toggle_user_role(interaction, "🎱 Leisure & Board Gamer")

    # ROW 3: LIFESTYLE & GROWTH
    @discord.ui.button(label="Culinary & Lifestyle", style=discord.ButtonStyle.secondary, emoji="☕", custom_id="btn_culinary", row=3)
    async def btn_culinary(self, interaction: discord.Interaction, button: Button):
        await toggle_user_role(interaction, "☕ Culinary & Lifestyle")

    @discord.ui.button(label="Scholar & Growth", style=discord.ButtonStyle.secondary, emoji="📚", custom_id="btn_scholar", row=3)
    async def btn_scholar(self, interaction: discord.Interaction, button: Button):
        await toggle_user_role(interaction, "📚 Scholar & Self-Growth")

    @discord.ui.button(label="Cosplayer & Fashion", style=discord.ButtonStyle.secondary, emoji="💃", custom_id="btn_cosplay", row=3)
    async def btn_cosplay(self, interaction: discord.Interaction, button: Button):
        await toggle_user_role(interaction, "💃 Cosplayer & Fashion")

    @discord.ui.button(label="Modelers & Builder", style=discord.ButtonStyle.secondary, emoji="🧸", custom_id="btn_modeler", row=3)
    async def btn_modeler(self, interaction: discord.Interaction, button: Button):
        await toggle_user_role(interaction, "🧸 Modelers & Builder")

    @discord.ui.button(label="Fitness & Gym", style=discord.ButtonStyle.secondary, emoji="🏋️", custom_id="btn_gym", row=3)
    async def btn_gym(self, interaction: discord.Interaction, button: Button):
        await toggle_user_role(interaction, "🏋️ Fitness & Gym")

    # ROW 4: ACTIVITY & HOBBY
    @discord.ui.button(label="Traveler & Explorer", style=discord.ButtonStyle.secondary, emoji="✈️", custom_id="btn_traveler", row=4)
    async def btn_traveler(self, interaction: discord.Interaction, button: Button):
        await toggle_user_role(interaction, "✈️ Traveler & Explorer")

    @discord.ui.button(label="Event & Pop Hunter", style=discord.ButtonStyle.secondary, emoji="🎪", custom_id="btn_event", row=4)
    async def btn_event(self, interaction: discord.Interaction, button: Button):
        await toggle_user_role(interaction, "🎪 Event & Pop Hunter")

    @discord.ui.button(label="Pet Lover", style=discord.ButtonStyle.secondary, emoji="🐾", custom_id="btn_pet", row=4)
    async def btn_pet(self, interaction: discord.Interaction, button: Button):
        await toggle_user_role(interaction, "🐾 Pet Lover")

    @discord.ui.button(label="Cinephile & Movie", style=discord.ButtonStyle.secondary, emoji="🎥", custom_id="btn_movie", row=4)
    async def btn_movie(self, interaction: discord.Interaction, button: Button):
        await toggle_user_role(interaction, "🎥 Cinephile & Movie Buff")

    @discord.ui.button(label="Room Setup & DIY", style=discord.ButtonStyle.secondary, emoji="🛋️", custom_id="btn_diy", row=4)
    async def btn_diy(self, interaction: discord.Interaction, button: Button):
        await toggle_user_role(interaction, "🛋️ Room Setup & DIY")

# -------------------------------------------------------------
# 4. COG COMMANDS (CORE DEPLOYER)
# -------------------------------------------------------------
class CoreDeployer(commands.Cog):
    def __init__(self, bot):
        self.bot = bot
        self.game_cooldown = {}
        self.live_stream_checker.start()

    def cog_unload(self):
        self.live_stream_checker.cancel()

    @commands.Cog.listener()
    async def on_member_join(self, member: discord.Member):
        try:
            guild = member.guild
            welcome_ch = discord.utils.get(guild.text_channels, name="👋︱welcome")
            if welcome_ch:
                embed = discord.Embed(
                    title="✨ NEW CITIZEN ARRIVED! ✨",
                    description=(
                        f"Selamat datang di **Zenith Genesis Society [ZGSX]**, {member.mention}!\n\n"
                        "Silakan periksa <#rules-info> untuk regulasi server dan ambil role hobi kamu di <#select-roles>."
                    ),
                    color=0x00E5FF
                )
                if member.display_avatar:
                    embed.set_thumbnail(url=member.display_avatar.url)
                embed.set_footer(text=f"ID: {member.id} • Total Member: {guild.member_count}")
                await welcome_ch.send(embed=embed)

            logs_ch = discord.utils.get(guild.text_channels, name="📜︱server-logs")
            if logs_ch:
                log_embed = discord.Embed(
                    title="📥 Member Joined",
                    description=f"{member} (`{member.id}`) telah bergabung ke server.",
                    color=0x2ECC71,
                    timestamp=discord.utils.utcnow()
                )
                await logs_ch.send(embed=log_embed)
        except Exception as e:
            print(f"Error in on_member_join: {e}")

    @commands.Cog.listener()
    async def on_member_remove(self, member: discord.Member):
        try:
            guild = member.guild
            logs_ch = discord.utils.get(guild.text_channels, name="📜︱server-logs")
            if logs_ch:
                log_embed = discord.Embed(
                    title="📤 Member Left",
                    description=f"{member} (`{member.id}`) telah meninggalkan server.",
                    color=0xE74C3C,
                    timestamp=discord.utils.utcnow()
                )
                await logs_ch.send(embed=log_embed)
        except Exception as e:
            print(f"Error in on_member_remove: {e}")

    @commands.Cog.listener()
    async def on_voice_state_update(self, member: discord.Member, before: discord.VoiceState, after: discord.VoiceState):
        try:
            if member.bot:
                return
            guild = member.guild
            logs_ch = discord.utils.get(guild.text_channels, name="📜︱server-logs")
            if not logs_ch:
                return

            if before.channel is None and after.channel is not None:
                embed = discord.Embed(
                    description=f"🔊 **{member}** bergabung ke voice channel **{after.channel.name}**.",
                    color=0x3498DB
                )
                await logs_ch.send(embed=embed)
            elif before.channel is not None and after.channel is None:
                embed = discord.Embed(
                    description=f"🔇 **{member}** meninggalkan voice channel **{before.channel.name}**.",
                    color=0x95A5A6
                )
                await logs_ch.send(embed=embed)
            elif before.channel != after.channel and before.channel is not None and after.channel is not None:
                embed = discord.Embed(
                    description=f"🔀 **{member}** pindah dari **{before.channel.name}** ke **{after.channel.name}**.",
                    color=0xF1C40F
                )
                await logs_ch.send(embed=embed)
        except Exception as e:
            print(f"Error in on_voice_state_update: {e}")

    @commands.Cog.listener()
    async def on_presence_update(self, before: discord.Member, after: discord.Member):
        try:
            if after.bot:
                return

            watchlist = [
                "monster hunter", "honkai: star rail", "zenless zone zero", 
                "delta force", "genshin impact", "valorant", "mobile legends", "roblox"
            ]

            old_games = {act.name.lower() for act in before.activities if isinstance(act, discord.Game) or isinstance(act, discord.RichPresence)}
            new_games = [act for act in after.activities if (isinstance(act, discord.Game) or isinstance(act, discord.RichPresence)) and act.name.lower() not in old_games]

            for activity in new_games:
                game_name_lower = activity.name.lower()
                if any(w in game_name_lower for w in watchlist):
                    cooldown_key = (after.id, activity.name)
                    current_time = time.time()
                    if cooldown_key in self.game_cooldown and current_time - self.game_cooldown[cooldown_key] < 900:
                        continue
                    self.game_cooldown[cooldown_key] = current_time

                    gaming_ch = discord.utils.get(after.guild.text_channels, name="🎮︱general-gaming") or \
                                discord.utils.get(after.guild.text_channels, name="📜︱server-logs")
                    if gaming_ch:
                        embed = discord.Embed(
                            title="🎮 GAMING ACTIVITY DETECTED",
                            description=f"**{after.mention}** (`{after}`) sedang memainkan **{activity.name}**!",
                            color=0x9B59B6,
                            timestamp=discord.utils.utcnow()
                        )
                        if after.display_avatar:
                            embed.set_thumbnail(url=after.display_avatar.url)
                        if getattr(activity, 'details', None):
                            embed.add_field(name="Details", value=activity.details, inline=False)
                        if getattr(activity, 'state', None):
                            embed.add_field(name="State", value=activity.state, inline=False)
                        
                        await gaming_ch.send(embed=embed)
                        break
        except Exception as e:
            print(f"Error in on_presence_update: {e}")

    @tasks.loop(minutes=5)
    async def live_stream_checker(self):
        try:
            async with aiohttp.ClientSession() as session:
                pass
        except Exception as e:
            print(f"Error in live_stream_checker background task: {e}")

    @live_stream_checker.before_loop
    async def before_live_stream_checker(self):
        await self.bot.wait_until_ready()

    @commands.hybrid_command(name="build_super_server", description="Rakit struktur kategori & channel super server ZGSX", hidden=True)
    @is_creator()
    async def build_super_server(self, ctx):
        guild = ctx.guild
        new_server_name = "Zenith Genesis Society [ZGSX]"

        await ctx.send(f"🚀 **MEMULAI PROSES PERAKITAN SUPER SERVER: {new_server_name}**")
        
        try:
            await guild.edit(name=new_server_name)
            await ctx.send("📝 Nama server berhasil diubah!")
        except Exception as e:
            print(f"Gagal ubah nama server: {e}")

        await ctx.send("🧹 **Menghapus seluruh channel lama... (Mohon tunggu)**")
        for channel in guild.channels:
            try:
                await channel.delete()
                await asyncio.sleep(0.2)
            except Exception as e:
                print(f"Gagal menghapus {channel.name}: {e}")

        for cat_name, channels in CORE_STRUCTURE.items():
            category = await guild.create_category(cat_name)
            for ch_name, ch_type in channels:
                if ch_type == "text":
                    await guild.create_text_channel(ch_name, category=category)
                elif ch_type == "voice":
                    await guild.create_voice_channel(ch_name, category=category, user_limit=0)
                await asyncio.sleep(0.2)

        for cat_name, data in HOBBY_MASTER.items():
            category = await guild.create_category(cat_name)
            p = data["prefix"]
            v_name = data["vname"]

            await guild.create_text_channel(f"💬︱{p}-chat", category=category)
            await guild.create_text_channel(f"📂︱{p}-database", category=category)
            await guild.create_text_channel(f"🎯︱{p}-showcase", category=category)
            
            try:
                await guild.create_forum(f"📌︱{p}-forum", category=category)
            except Exception:
                await guild.create_text_channel(f"📌︱{p}-forum-threads", category=category)

            await guild.create_voice_channel(f"🔊 {v_name} #1", category=category, user_limit=0)
            await guild.create_voice_channel(f"🔊 {v_name} #2", category=category, user_limit=0)
            
            await asyncio.sleep(0.3)

        await ctx.send("✨ **PERAKITAN SUPER SERVER SELESAI DENGAN SEMPURNA!**")

    @commands.hybrid_command(name="setup_roles_and_locks", description="Buat hirarki role lengkap & gembok channel informasi", hidden=True)
    @is_creator()
    async def setup_roles_and_locks(self, ctx):
        guild = ctx.guild

        await ctx.send("🧹 **[1/3] Membersihkan role bawaan/lama... (Channel tidak akan disentuh)**")
        for role in guild.roles:
            if role.name != "@everyone" and not role.managed and role < guild.me.top_role:
                try:
                    await role.delete()
                    await asyncio.sleep(0.15)
                except Exception as e:
                    print(f"Gagal hapus role: {e}")

        await ctx.send("👑 **[2/3] Membangun Hirarki Role lengkap dengan Hak Akses...**")
        role_map = {}
        for rdata in ROLES_TO_CREATE:
            try:
                role_obj = await guild.create_role(
                    name=rdata["name"],
                    color=discord.Color(rdata["color"]),
                    hoist=rdata["hoist"],
                    mentionable=rdata["mention"],
                    permissions=rdata["perms"]
                )
                role_map[rdata["name"]] = role_obj
                await asyncio.sleep(0.2)
            except Exception as e:
                print(f"Gagal membuat role {rdata['name']}: {e}")

        await guild.default_role.edit(permissions=discord.Permissions(
            view_channel=True, read_message_history=True, send_messages=True, connect=True, speak=True, mention_everyone=False
        ))

        await ctx.send("🔒 **[3/3] Menerapkan Sistem Gembok (Read-Only) pada Channel Informasi...**")

        read_only_rules = {
            guild.default_role: discord.PermissionOverwrite(send_messages=False, add_reactions=True),
            role_map.get("🌀 Society Citizen"): discord.PermissionOverwrite(send_messages=False, add_reactions=True),
            role_map.get("🛡️ Tavern Staff"): discord.PermissionOverwrite(send_messages=True, embed_links=True, attach_files=True, mention_everyone=True),
            role_map.get("⚜️ Siryuz Servant"): discord.PermissionOverwrite(send_messages=True, embed_links=True, attach_files=True),
            role_map.get("👑 Guild Master"): discord.PermissionOverwrite(send_messages=True, embed_links=True, attach_files=True)
        }
        
        clean_rules = {k: v for k, v in read_only_rules.items() if k is not None}
        target_keywords = ["welcome", "rules", "announcement", "directory", "select-roles", "pengumuman", "info"]

        locked_count = 0
        for ch in guild.text_channels:
            if any(key in ch.name.lower() for key in target_keywords):
                await ch.edit(overwrites=clean_rules)
                locked_count += 1
                print(f"🔒 Channel {ch.name} berhasil dikunci!")
                await asyncio.sleep(0.2)

        await ctx.send(f"✨ **SELESAI!** {len(role_map)} Role telah dibuat & {locked_count} Channel Informasi telah digembok (Read-Only)!")

    @commands.hybrid_command(name="send_rules", description="Deploy embed aturan server (Rules)")
    @commands.has_permissions(administrator=True)
    async def send_rules(self, ctx):
        await safe_delete_message(ctx)

        embed = discord.Embed(
            title="🏛️ ZENITH GENESIS SOCIETY [ZGSX] — SERVER PROTOCOLS & CODEX",
            description=(
                "Salam sejahtera. Saya **GMARBINI**, representatif dari **Siryuz Servant**.\n"
                "Selamat datang di **Zenith Genesis Society [ZGSX]**. Server ini dirancang sebagai ruang berkumpul, "
                "berdiskusi, dan berkreasi yang santai namun tetap saling menghormati. "
                "Untuk menjaga kenyamanan bersama tanpa membatasi kebebasan berekspresi, berikut adalah kode etik yang berlaku:\n\n"
                "──────────── **[ BASIC RULES & ETHICS ]** ────────────"
            ),
            color=0x00E5FF
        )

        embed.add_field(
            name="1. Saling Menghormati & Etika Berinteraksi",
            value=(
                "• Bersikaplah sopan dan gunakan tata bahasa yang wajar.\n"
                "• Dilarang keras melakukan tindakan *harassment*, *hate speech*, diskriminasi SARA, maupun provokasi berlebihan.\n"
                "• Beda pendapat itu wajar, namun jaga perdebatan tetap dingin dan berbobot tanpa menyerang pribadi (*no ad hominem*)."
            ),
            inline=False
        )

        embed.add_field(
            name="2. Penggunaan Channel Sesuai Topik",
            value=(
                "• Manfaatkan channel hobi & minat yang tersedia sesuai peruntukannya.\n"
                "• Diskusi seputar Monster Hunter, Gacha, Coding, Anime, dll. dapat dilakukan di channel kategori masing-masing agar obrolan utama tetap teratur.\n"
                "• Gunakan channel `#bot-commands` untuk mengeksekusi perintah bot."
            ),
            inline=False
        )

        embed.add_field(
            name="3. Konten Sensitif & Media (NSFW/Spam)",
            value=(
                "• Dilarang membagikan konten NSFW, gore, atau materi yang melanggar hukum.\n"
                "• Hindari melakukan *spamming* dalam bentuk pesan berulang, pemakaian Emoji masif, maupun *mass ping* (`@everyone` / `@here`).\n"
                "• Kirimkan *link* atau file sesuai dengan konteks obrolan."
            ),
            inline=False
        )

        embed.add_field(
            name="4. Promosi & Transaksi",
            value=(
                "• Dilarang melakukan promosi tak terdistribusi (*self-promotion*) atau membagikan link undangan server lain tanpa izin dari **Tavern Staff** / **Guild Master**.\n"
                "• Segala bentuk transaksi RMT (Real Money Trading) atau jual-beli akun adalah tanggung jawab pribadi."
            ),
            inline=False
        )

        embed.add_field(
            name="5. Moderasi & Otoritas",
            value=(
                "• Keputusan **Tavern Staff** dan **Guild Master** berdasar pada menjaga ketertiban umum.\n"
                "• Jika terjadi kendala, perselisihan, atau terdapat user yang mengganggu, silakan laporkan ke tim Staf."
            ),
            inline=False
        )

        bot_avatar_url = ctx.guild.me.display_avatar.url if ctx.guild else None

        embed.set_footer(
            text="Zenith Genesis Society [ZGSX] ☬ Si. 🎙️ Servant Protocol",
            icon_url=bot_avatar_url
        )

        await ctx.send(embed=embed)

    @commands.hybrid_command(name="send_roles", description="Deploy form self-role button assignment")
    @commands.has_permissions(administrator=True)
    async def send_roles(self, ctx):
        await safe_delete_message(ctx)

        unified_embed = discord.Embed(
            title="🔮 REGISTRATION & ROLE ASSIGNMENT",
            description=(
                "Salam. Saya **GMARBINI**, perwakilan dari **Siryuz Servant** yang bertugas melayani kebutuhan navigasi kamu di server ini.\n\n"
                "Silakan klik tombol **`Verifikasi Member (Citizen)`** di bawah untuk membuka akses penuh ke seluruh channel komunikasi Zenith Genesis Society.\n\n"
                "Kamu juga dapat memilih role hobi spesifik di bawah untuk mendapatkan akses panggil (*ping notification*) sesuai minat kamu:"
            ),
            color=0xFFD700
        )

        unified_embed.add_field(
            name="🌀 Member Verification",
            value="• **Society Citizen**: Akses umum & obrolan server.",
            inline=False
        )
        unified_embed.add_field(
            name="🎮 Gaming, Anime & Tech",
            value="• ⚔️ Hunter & Action Gamer | 🎰 Gacha Strategist | 🌸 Anime Otaku\n• 🎙️ VTuber & Streamer | 💻 Dev & Tech Specialist",
            inline=False
        )
        unified_embed.add_field(
            name="🎨 Media, Lifestyle & Sport",
            value="• 📸 Creative & Media | 🎵 Audiophile & Musician | 🏎️ Petrolhead & Rider\n• ⚽ Sports Enthusiast | 🎱 Leisure & Board Gamer",
            inline=False
        )
        unified_embed.add_field(
            name="☕ Life, Hobby & Growth",
            value="• ☕ Culinary & Lifestyle | 📚 Scholar & Self-Growth | 💃 Cosplayer & Fashion\n• 🧸 Modelers & Builder | 🏋️ Fitness & Gym | ✈️ Traveler & Explorer\n• 🎪 Event & Pop Hunter | 🐾 Pet Lover | 🎥 Cinephile & Movie Buff | 🛋️ Room Setup & DIY",
            inline=False
        )

        bot_avatar_url = ctx.guild.me.display_avatar.url if ctx.guild else None

        unified_embed.set_footer(
            text="Klik tombol sekali lagi untuk melepaskan role yang sudah diambil.",
            icon_url=bot_avatar_url
        )

        await ctx.send(embed=unified_embed, view=UnifiedRoleView())

    @commands.hybrid_command(name="send_announce", description="Deploy welcome/announcement embed")
    @commands.has_permissions(administrator=True)
    async def send_announce(self, ctx):
        await safe_delete_message(ctx)

        announce_embed = discord.Embed(
            title="🚀 WELCOME TO ZENITH GENESIS SOCIETY [ZGSX] 🚀",
            description=(
                "Selamat datang di **Zenith Genesis Society!** Server ini dirancang sebagai community hub "
                "tempat berkumpulnya para gamer, kreator, dan teman nongkrong untuk berdiskusi, mabar, "
                "serta berbagi konten interaktif."
            ),
            color=0x00E5FF
        )

        announce_embed.add_field(
            name="📌 PANDUAN NAVIGASI SERVER (GETTING STARTED)",
            value=(
                "Sebelum kamu mulai meramaikan obrolan, pastikan untuk menyelesaikan langkah-langkah awal berikut:\n\n"
                "1️⃣ Pertemuan Pertama & Aturan Dasar\n"
                "📜 <#rules-info> : Wajib dibaca! Regulasi komunitas untuk menjaga kenyamanan bersama.\n"
                "🗺️ <#server-directory> : Peta navigasi lengkap seluruh category dan channel di server."
            ),
            inline=False
        )

        announce_embed.add_field(
            name="2️⃣ Personalisi Profil",
            value=(
                "🎭 <#select-roles> : Ambil role game, minat, dan notifikasi kamu di sini agar tidak ketinggalan event atau pingsan mabar!"
            ),
            inline=False
        )

        announce_embed.add_field(
            name="💬 RUANG DISKUSI UTAMA (MAIN TAVERN)",
            value=(
                ":idle_tavern: <#obrolan-santai> : Tempat lounge umum untuk sapa-sapaan, rehat, dan ngobrol bebas.\n"
                "🎮 <#general-gaming> : Pusat diskusi taktik, patch note, lore, hingga janjian mabar berbagai judul game.\n"
                "📸 <#gallery-media> : Galeri khusus buat pamer screenshot, gameplay clip, artwork, atau setups!\n"
                "🤖 <#bot-commands> : Area khusus kirim perintah bot (music, mini-games, leveling) agar channel obrolan tetap bersih.\n"
                "🎭 <#memes-and-random> : Pojok humor dan kehaluan harian."
            ),
            inline=False
        )

        announce_embed.add_field(
            name="🔊 DYNAMIC VOICE HUB",
            value=(
                "Langsung masuk ke Voice Channel untuk mabar atau sekadar listen-along lagu bareng member lain!"
            ),
            inline=False
        )

        announce_embed.add_field(
            name="💡 Catatan Admin",
            value=(
                "Jika ada kendala, pertanyaan, atau butuh bantuan teknis seputar server, silakan hubungi tim Moderator/Admin "
                "atau gunakan sistem tiket jika tersedia."
            ),
            inline=False
        )

        announce_embed.set_footer(
            text="Enjoy your stay and let's build a great community together! 🔥",
            icon_url=ctx.guild.me.display_avatar.url if ctx.guild else None
        )

        await ctx.send(embed=announce_embed)

    @commands.hybrid_command(name="send_directory", description="Deploy server directory embed")
    @commands.has_permissions(administrator=True)
    async def send_directory(self, ctx):
        await safe_delete_message(ctx)

        guild = ctx.guild

        # --- STEP 1: Cari channel dengan multiple fallback ---
        directory_channel = None

        # 1a. Exact match
        directory_channel = discord.utils.get(guild.text_channels, name="\U0001f5fa\ufe0fserver-directory")

        # 1b. Partial name match
        if not directory_channel:
            for ch in guild.text_channels:
                if "server-directory" in ch.name.lower():
                    directory_channel = ch
                    break

        # 1c. Try common alternative names
        if not directory_channel:
            for alt_name in ["server-directory", "directory", "server-dir", "peta-server"]:
                directory_channel = discord.utils.get(guild.text_channels, name=alt_name)
                if directory_channel:
                    break

        # --- STEP 2: Jika tidak ditemukan, buat channel otomatis ---
        if not directory_channel:
            try:
                target_cat = None
                for cat in guild.categories:
                    if "GATHERING" in cat.name.upper() or "HUB" in cat.name.upper():
                        target_cat = cat
                        break
                if not target_cat and guild.categories:
                    target_cat = guild.categories[0]

                directory_channel = await guild.create_text_channel(
                    "\U0001f5fa\ufe0fserver-directory",
                    category=target_cat,
                    reason="Auto-created by !send_directory"
                )
                await ctx.send(
                    f"🔧 Channel server-directory dibuat otomatis.",
                    delete_after=5
                )
            except Exception as e:
                print(f"Gagal buat channel server-directory: {e}")

        # --- STEP 3: Jika masih gagal, fallback ke channel invoking ---
        if not directory_channel:
            await ctx.send(
                "⚠️ Tidak bisa menemukan atau membuat channel server-directory. "
                "Embed akan dikirim ke channel ini sebagai fallback.",
                delete_after=5
            )
            directory_channel = ctx.channel

        # --- Build embed ---
        field_value = ""
        for category in sorted(guild.categories, key=lambda c: c.position):
            if category.name in CORE_STRUCTURE:
                field_value += f"\n**{category.name}**\n"
                for ch_name, _ in CORE_STRUCTURE[category.name]:
                    channel = discord.utils.get(guild.text_channels, name=ch_name) or \
                              discord.utils.get(guild.voice_channels, name=ch_name)
                    if channel:
                        field_value += f"  ┣ {channel.mention} — {ch_name.split(chr(0x200B))[0].strip() or ch_name}\n"

        embed = discord.Embed(
            title="🗺️ SERVER DIRECTORY — ZENITH GENESIS SOCIETY [ZGSX]",
            description=(
                "Berikut adalah peta navigasi lengkap seluruh category dan channel di server ini. "
                "Sesuaikan kebutuhanmu dengan memilih channel yang relevan!\n\n"
                f"📊 **Total Kategori:** {len(guild.categories)} | "
                f"📱 **Total Channel:** {len(guild.channels)}"
            ),
            color=0x95A5A6
        )

        embed.add_field(name="📌 CORE HUB CATEGORIES", value=field_value.strip() or "Channel belum tersedia.", inline=False)

        # Hobby categories summary
        hobby_lines = ""
        for cat_name, data in HOBBY_MASTER.items():
            prefix = data["prefix"]
            hobby_lines += (
                f"**{cat_name}**\n"
                f"  ┣ 💬︱{prefix}-chat | 📂︱{prefix}-database | 🎯︱{prefix}-showcase\n"
                f"  ┣ 📌︱{prefix}-forum | 🔊 {data['vname']} #1 | 🔊 {data['vname']} #2\n\n"
            )
        embed.add_field(name="🎨 HOBBY INTERESTS (20 KATEGORI)", value=hobby_lines.strip(), inline=False)

        embed.add_field(
            name="💡 PETUNJUK PENGGUNAAN",
            value=(
                "• Klik tombol role di <#select-roles> untuk mendapatkan notifikasi sesuai minat\n"
                "• Gunakan <#bot-commands> untuk menjalankan perintah bot\n"
                "• Baca <#rules-info> sebelum berpartisipasi di server\n"
                "• Voice Channel bersifat dinamis — join bila ingin ngobrol langsung!"
            ),
            inline=False
        )

        embed.set_footer(
            text="Zenith Genesis Society [ZGSX] ☬ Si. 🎙️ Servant Protocol",
            icon_url=ctx.guild.me.display_avatar.url if ctx.guild else None
        )

        await directory_channel.send(embed=embed)
        await ctx.send("✅ Server directory telah terposting di channel `🗺️︱server-directory`!", ephemeral=True)

    @send_directory.error
    async def send_directory_error(self, ctx, error):
        if isinstance(error, commands.MissingPermissions):
            await ctx.send(
                "⚠️ Kamu tidak memiliki izin Administrator untuk menjalankan perintah ini.",
                delete_after=10
            )

# -------------------------------------------------------------
# 5. SETUP FUNCTION (HOOKED BY MAIN.PY)
# -------------------------------------------------------------
async def setup_core_commands(bot: commands.Bot):
    await bot.add_cog(CoreDeployer(bot))
    bot.add_view(UnifiedRoleView())