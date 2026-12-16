"""Standalone garage and PC-building commands for Zenith."""

from datetime import datetime
from itertools import product
import time

import discord
from discord.ext import commands

try:
    from zenith_achievements import format_unlock_notification, record_progress
except ImportError:
    def record_progress(pdata, category, event, amount=1):
        return []

    def format_unlock_notification(unlocked, limit=5):
        return ""


def _progress_notice(pdata, *events):
    unlocked = []
    for event in events:
        category, name = event[:2]
        amount = event[2] if len(event) > 2 else 1
        unlocked.extend(record_progress(pdata, category, name, amount=amount))
    return format_unlock_notification(unlocked)


def _add_embed_notice(embed, notice):
    if notice:
        embed.description = f"{embed.description}\n\n{notice}"
    return embed


VEHICLES = {
    "city": {
        "label": "Kancil Kota",
        "price": 2800,
        "hp": 78,
        "torque": 105,
        "tuning": {"hp": 0, "torque": 0},
        "emoji": "🚙",
    },
    "sedan": {
        "label": "Sedan Senja",
        "price": 5200,
        "hp": 142,
        "torque": 190,
        "tuning": {"hp": 8, "torque": 12},
        "emoji": "🚘",
    },
    "sport": {
        "label": "Zenith Sprint",
        "price": 8500,
        "hp": 225,
        "torque": 280,
        "tuning": {"hp": 18, "torque": 20},
        "emoji": "🏎️",
    },
}

COSMETIC_MODS = {
    "sunset": ("🌇 Sunset Wrap", 350),
    "neon": ("💜 Neon Underglow", 450),
    "racing": ("🏁 Racing Livery", 600),
    "classic": ("✨ Klasik Chrome", 500),
}

PC_CATALOG = {
    "cpus": [
        {"name": "Core i3-12100F", "socket": "LGA1700", "ram": "DDR4", "tdp": 65, "score": 55, "price": 650},
        {"name": "Core i5-13400F", "socket": "LGA1700", "ram": "DDR4", "tdp": 65, "score": 82, "price": 1150},
        {"name": "Ryzen 5 7600", "socket": "AM5", "ram": "DDR5", "tdp": 65, "score": 88, "price": 1450},
    ],
    "gpus": [
        {"name": "Radeon RX 6400", "watts": 53, "score": 35, "price": 650},
        {"name": "GeForce RTX 4060", "watts": 115, "score": 72, "price": 1500},
        {"name": "Radeon RX 7700 XT", "watts": 245, "score": 105, "price": 2350},
    ],
    "ram": [
        {"name": "16 GB DDR4", "type": "DDR4", "price": 350},
        {"name": "32 GB DDR5", "type": "DDR5", "price": 700},
    ],
    "psus": [
        {"name": "450 W Bronze", "watts": 450, "price": 450},
        {"name": "650 W Gold", "watts": 650, "price": 750},
        {"name": "750 W Gold", "watts": 750, "price": 950},
    ],
    "cooling": [
        {"name": "Air Cooler 95 W", "rating": 95, "price": 250},
        {"name": "Tower Cooler 150 W", "rating": 150, "price": 500},
    ],
}

_drive_cooldowns = {}
_stress_cooldowns = {}


def _embed(title, description, color=0x4C8BF5):
    return discord.Embed(title=title, description=description, color=color)


def _money(amount):
    return f"{amount:,} koin".replace(",", ".")


def _garage_status(state):
    car = state.get("vehicle")
    if not car:
        return _embed(
            "🧰 Garasi Masih Kosong",
            "Ketik `!garage buy city`, `!garage buy sedan`, atau `!garage buy sport` untuk memulai.",
            0x9B59B6,
        )
    condition = max(0, min(100, int(car.get("condition", 100))))
    mods = car.get("mods", [])
    mod_text = ", ".join(COSMETIC_MODS[key][0] for key in mods if key in COSMETIC_MODS) or "Belum ada"
    embed = _embed(f"{car.get('emoji', '🚗')} Garasi Zenith", f"**{car['label']}**\nKondisi: **{condition}/100**")
    embed.add_field(name="Mod kosmetik", value=mod_text, inline=False)
    embed.add_field(
        name="Tuning tersimpan",
        value=f"+{car.get('tuning', {}).get('hp', 0)} HP · +{car.get('tuning', {}).get('torque', 0)} Nm",
        inline=True,
    )
    embed.set_footer(text="!garage maintenance · !garage mod <nama> · !garage dyno · !garage drive")
    return embed


def _valid_build(cpu, gpu, ram, psu, cooler):
    if cpu["socket"] not in ("LGA1700", "AM5") or cpu["ram"] != ram["type"]:
        return False
    if cpu["tdp"] > cooler["rating"]:
        return False
    if cpu["tdp"] + gpu["watts"] + 100 > psu["watts"]:
        return False
    ratio = max(cpu["score"], gpu["score"]) / min(cpu["score"], gpu["score"])
    return ratio <= 2.1


def _build_options(budget):
    options = []
    for cpu, gpu, ram, psu, cooler in product(
        PC_CATALOG["cpus"],
        PC_CATALOG["gpus"],
        PC_CATALOG["ram"],
        PC_CATALOG["psus"],
        PC_CATALOG["cooling"],
    ):
        components = {"cpu": cpu, "gpu": gpu, "ram": ram, "psu": psu, "cooling": cooler}
        cost = sum(part["price"] for part in components.values())
        if cost <= budget and _valid_build(cpu, gpu, ram, psu, cooler):
            score = cpu["score"] + gpu["score"] + (10 if ram["type"] == "DDR5" else 0)
            options.append((score, cost, components))
    return options


def _pc_embed(build):
    embed = _embed("🖥️ PC Rakitan Zenith", "Semua komponen sudah terpasang dan kompatibel.")
    for slot in ("cpu", "gpu", "ram", "psu", "cooling"):
        embed.add_field(name=slot.upper(), value=build["components"][slot]["name"], inline=True)
    embed.add_field(name="Total belanja", value=_money(build["cost"]), inline=True)
    embed.add_field(name="Anggaran performa", value=f"{build['score']} poin", inline=True)
    parts = build["components"]
    required_watts = parts["cpu"]["tdp"] + parts["gpu"]["watts"] + 100
    bottleneck_ratio = max(parts["cpu"]["score"], parts["gpu"]["score"]) / min(
        parts["cpu"]["score"], parts["gpu"]["score"]
    )
    balance = "seimbang" if bottleneck_ratio <= 1.4 else "cukup seimbang"
    embed.add_field(
        name="Pemeriksaan kompatibilitas",
        value=(
            f"✅ Soket {parts['cpu']['socket']} · RAM {parts['ram']['type']}\n"
            f"✅ Daya perlu {required_watts} W / PSU {parts['psu']['watts']} W\n"
            f"✅ Bottleneck {balance} · rasio {bottleneck_ratio:.2f}×"
        ),
        inline=False,
    )
    return embed


async def setup_automotive_commands(bot, get_user, persist_state):
    async def garage_command(ctx, *args):
        user = get_user(ctx.author.id)
        garage = user.setdefault("garage", {})
        if not args or args[0].lower() == "status":
            await ctx.send(embed=_garage_status(garage))
            return

        action = args[0].lower()
        if action == "buy":
            if len(args) != 2 or args[1].lower() not in VEHICLES:
                await ctx.send("❌ Pilih kendaraan: `city`, `sedan`, atau `sport`. Contoh: `!garage buy sedan`.")
                return
            if garage.get("vehicle"):
                await ctx.send("❌ Garasimu sudah punya kendaraan. Rawat dulu kendaraan itu sebelum membeli lagi.")
                return
            vehicle = VEHICLES[args[1].lower()]
            if user.get("coins", 0) < vehicle["price"]:
                await ctx.send(f"❌ Koin belum cukup. **{vehicle['label']}** harganya {_money(vehicle['price'])}.")
                return
            user["coins"] -= vehicle["price"]
            garage["vehicle"] = {
                "model": args[1].lower(),
                "label": vehicle["label"],
                "emoji": vehicle["emoji"],
                "base_hp": vehicle["hp"],
                "base_torque": vehicle["torque"],
                "tuning": dict(vehicle["tuning"]),
                "condition": 100,
                "mods": [],
            }
            notice = _progress_notice(user, ("garage", "garage_buy"))
            await persist_state()
            embed = _embed(
                "🔑 Kunci Baru!",
                f"Kamu membeli **{vehicle['label']}** seharga {_money(vehicle['price'])}. Semoga perjalananmu menyenangkan!",
                0x2ECC71,
            )
            await ctx.send(embed=_add_embed_notice(embed, notice))
            return

        car = garage.get("vehicle")
        if not car:
            await ctx.send("❌ Kamu belum punya kendaraan. Gunakan `!garage buy city` untuk membeli kendaraan pertamamu.")
            return

        if action in ("maintenance", "service", "servis"):
            condition = max(0, min(100, int(car.get("condition", 100))))
            if condition >= 100:
                await ctx.send("✅ Kendaraanmu masih prima—belum perlu masuk bengkel.")
                return
            cost = (100 - condition) * 12
            if user.get("coins", 0) < cost:
                await ctx.send(f"❌ Saldo tidak cukup untuk servis penuh. Biayanya {_money(cost)}.")
                return
            user["coins"] -= cost
            car["condition"] = 100
            notice = _progress_notice(
                user,
                ("garage", "garage_maintenance"),
                ("garage", "garage_repair"),
                ("garage", "garage_condition", 100 - condition),
            )
            await persist_state()
            await ctx.send(embed=_add_embed_notice(
                _embed("🔧 Servis Tuntas", f"Kendaraan kembali ke **100/100**. Biaya: {_money(cost)}.", 0x2ECC71),
                notice,
            ))
            return

        if action == "mod":
            if len(args) != 2 or args[1].lower() not in COSMETIC_MODS:
                choices = ", ".join(f"`{key}` ({_money(price)})" for key, (_, price) in COSMETIC_MODS.items())
                await ctx.send(f"❌ Mod hanya kosmetik. Pilihan: {choices}. Contoh: `!garage mod sunset`.")
                return
            key = args[1].lower()
            label, cost = COSMETIC_MODS[key]
            if key in car.setdefault("mods", []):
                await ctx.send("❌ Mod kosmetik itu sudah terpasang.")
                return
            if user.get("coins", 0) < cost:
                await ctx.send(f"❌ Koin belum cukup. Mod itu berharga {_money(cost)}.")
                return
            user["coins"] -= cost
            car["mods"].append(key)
            notice = _progress_notice(user, ("garage", "garage_mod"))
            await persist_state()
            await ctx.send(embed=_add_embed_notice(
                _embed("🎨 Tampil Beda!", f"{label} terpasang. Tenang, mod kosmetik tidak mengubah performa atau balancing.", 0x9B59B6),
                notice,
            ))
            return

        if action == "dyno":
            tune = car.get("tuning", {})
            hp = max(1, car.get("base_hp", 0) + tune.get("hp", 0))
            torque = max(1, car.get("base_torque", 0) + tune.get("torque", 0))
            condition = max(0, min(100, int(car.get("condition", 100))))
            factor = 0.75 + condition / 400
            notice = _progress_notice(user, ("garage", "garage_dynotest"))
            embed = _embed("📈 Hasil Dyno", f"**{car['label']}** diuji di atas dyno.", 0x3498DB)
            embed.add_field(name="Tenaga", value=f"**{round(hp * factor)} HP** (rating {hp} HP)", inline=True)
            embed.add_field(name="Torsi", value=f"**{round(torque * factor)} Nm** (rating {torque} Nm)", inline=True)
            embed.set_footer(text=f"Output aktual menyesuaikan kondisi kendaraan: {condition}/100.")
            await ctx.send(embed=_add_embed_notice(embed, notice))
            return

        if action == "drive":
            now = time.monotonic()
            last_drive = _drive_cooldowns.get(ctx.author.id, 0)
            if now - last_drive < 30:
                await ctx.send(f"⏳ Mesin masih istirahat. Coba lagi dalam {int(30 - (now - last_drive)) + 1} detik.")
                return
            condition = max(0, min(100, int(car.get("condition", 100))))
            if condition <= 0:
                await ctx.send("🛑 **Mobil mogok!** Kondisi 0/100—servis dulu dengan `!garage maintenance`.")
                return
            loss = min(condition, 4 + (ctx.author.id % 6))
            car["condition"] = condition - loss
            _drive_cooldowns[ctx.author.id] = now
            notice = _progress_notice(
                user,
                ("garage", "garage_drive"),
                ("garage", "garage_condition", loss),
            )
            await persist_state()
            embed = _embed(
                "🛣️ Jalan-Jalan Selesai",
                f"Kamu menikmati perjalanan singkat dengan **{car['label']}**. Kondisi turun **{loss}** poin menjadi **{car['condition']}/100**.\nServis jika sudah waktunya, ya!",
                0x2ECC71,
            )
            await ctx.send(embed=_add_embed_notice(embed, notice))
            return

        await ctx.send("❌ Aksi tidak dikenal. Gunakan `!garage status|buy|maintenance|mod|dyno|drive`.")

    async def pc_command(ctx, *args):
        user = get_user(ctx.author.id)
        if not args or args[0].lower() == "status":
            build = user.get("pc_build")
            if not build:
                await ctx.send(embed=_embed(
                    "🧩 Meja Rakit Kosong",
                    "Lihat katalog lewat `!pc build <anggaran>`. Contoh: `!pc build 5000`.",
                    0x9B59B6,
                ))
            else:
                await ctx.send(embed=_pc_embed(build))
            return

        action = args[0].lower()
        if action == "build":
            if len(args) != 2 or not args[1].isdigit():
                await ctx.send("❌ Masukkan anggaran angka, misalnya `!pc build 5000`.")
                return
            budget = int(args[1])
            if not 2000 <= budget <= 8000:
                await ctx.send("❌ Anggaran rakit harus antara **2.000–8.000 koin**.")
                return
            if user.get("pc_build"):
                await ctx.send("❌ Kamu sudah memiliki PC rakitan. Sistem ini belum mendukung pembelian komponen ganda.")
                return
            choices = _build_options(budget)
            if not choices:
                await ctx.send("❌ Belum ada konfigurasi kompatibel dalam anggaran itu. Coba naikkan anggaran atau gunakan `!pc build 5000`.")
                return
            _, cost, components = max(choices, key=lambda choice: (choice[0], -choice[1]))
            if user.get("coins", 0) < cost:
                await ctx.send(f"❌ Komponen terbaik yang sesuai berharga {_money(cost)}, tetapi saldomu belum cukup.")
                return
            score = max(choices, key=lambda choice: (choice[0], -choice[1]))[0]
            build = {"components": components, "cost": cost, "score": score}
            user["coins"] -= cost
            user["pc_build"] = build
            notice = _progress_notice(user, ("pc_building", "pc_build"))
            await persist_state()
            await ctx.send(embed=_add_embed_notice(_pc_embed(build), notice))
            return

        if action in ("stress-test", "stress"):
            build = user.get("pc_build")
            if not build:
                await ctx.send("❌ Rakit PC dulu dengan `!pc build <anggaran>`.")
                return
            now = time.monotonic()
            last_test = _stress_cooldowns.get(ctx.author.id, 0)
            if now - last_test < 180:
                await ctx.send(f"⏳ Biarkan komponen mendingin. Tes lagi dalam {int(180 - (now - last_test)) + 1} detik.")
                return
            parts = build["components"]
            cpu = parts["cpu"]
            gpu = parts["gpu"]
            cooler = parts["cooling"]
            cpu_temp = round(64 + cpu["tdp"] * 0.14 - max(0, cooler["rating"] - cpu["tdp"]) * 0.06)
            shared_heat = max(0, cpu["tdp"] + gpu["watts"] - 180)
            gpu_temp = round(
                62
                + gpu["watts"] * 0.08
                + shared_heat * 0.06
                - max(0, cooler["rating"] - 95) * 0.1
            )
            cpu_throttle = cpu_temp >= 90
            gpu_throttle = gpu_temp >= 85
            _stress_cooldowns[ctx.author.id] = now
            build["last_stress_at"] = datetime.now()
            build["last_stress_result"] = {
                "cpu_c": cpu_temp,
                "gpu_c": gpu_temp,
                "throttled": cpu_throttle or gpu_throttle,
            }
            events = [("pc_building", "pc_stress_test")]
            if not cpu_throttle and not gpu_throttle:
                events.append(("pc_building", "pc_cool"))
            notice = _progress_notice(user, *events)
            await persist_state()
            verdict = "⚠️ **Thermal throttling terdeteksi.** Tingkatkan pendinginan agar performa stabil." if cpu_throttle or gpu_throttle else "✅ **Lulus!** Suhu terkendali, belum ada thermal throttling."
            embed = _embed("🌡️ Stress Test", verdict, 0xE67E22 if cpu_throttle or gpu_throttle else 0x2ECC71)
            embed.add_field(name="Suhu CPU", value=f"{cpu_temp}°C", inline=True)
            embed.add_field(name="Suhu GPU", value=f"{gpu_temp}°C", inline=True)
            embed.add_field(name="Batas aman", value="CPU < 90°C · GPU < 85°C", inline=False)
            await ctx.send(embed=_add_embed_notice(embed, notice))
            return

        if action == "catalog":
            embed = _embed("🧰 Katalog Komponen PC", "Rakit sistem kompatibel dengan `!pc build <anggaran>`.")
            for category in ("cpus", "gpus", "ram", "psus", "cooling"):
                entries = "\n".join(f"• {part['name']} — {_money(part['price'])}" for part in PC_CATALOG[category])
                embed.add_field(name=category.upper(), value=entries, inline=False)
            await ctx.send(embed=embed)
            return

        await ctx.send("❌ Aksi tidak dikenal. Gunakan `!pc status|catalog|build <anggaran>|stress-test`.")

    for name, callback in (("garage", garage_command), ("pc", pc_command)):
        if bot.get_command(name) is None:
            bot.add_command(commands.Command(callback, name=name))
