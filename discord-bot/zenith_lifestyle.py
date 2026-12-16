"""Optional lifestyle commands for Zenith.

All durable player fields are stored in the user dictionaries supplied by the
host. Shared cafe orders and booth listings live in the supplied world dict.
"""

import inspect
import math
import random
import re
import shlex
import time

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


def _append_notice(message, notice):
    return f"{message}\n\n{notice}" if notice else message


_PREFIX = "lifestyle_"
_CAFE_RECIPES = {
    frozenset(("monster meat", "herb")): ("Hunter Stew", 90),
    frozenset(("fish", "herb")): ("Grilled Fish", 75),
    frozenset(("apple", "honey")): ("Honey Tart", 110),
}
_ITEM_VALUES = {
    "potion": 50,
    "monster meat": 45,
    "herb": 35,
    "fish": 60,
    "apple": 35,
    "honey": 50,
}


def _key(name):
    return str(name or "").strip().casefold()


def _bounded_text(value, limit=1800):
    value = str(value)
    return value if len(value) <= limit else value[: limit - 1] + "…"


def _inventory(user):
    items = user.get("inventory")
    if not isinstance(items, list):
        items = []
        user["inventory"] = items
    return items


def _find_item(items, name):
    wanted = _key(name)
    return next((item for item in items if _key(item) == wanted), None)


def _count_item(items, name):
    wanted = _key(name)
    return sum(1 for item in items if _key(item) == wanted)


def _coins(user):
    try:
        return max(0, int(user.get("coins", 0)))
    except (TypeError, ValueError):
        return 0


def _change_coins(user, delta):
    user["coins"] = _coins(user) + int(delta)


def _pet_label(pet):
    return _bounded_text(pet.get("name", "Companion"), 60)


def _pet_state(pet, now=None):
    now = time.time() if now is None else float(now)
    try:
        last = float(pet.get("lifestyle_updated_at", now))
    except (TypeError, ValueError):
        last = now
    elapsed = max(0.0, min(now - last, 365 * 86400))
    hours = elapsed / 3600
    hunger = max(0.0, min(100.0, float(pet.get("lifestyle_hunger", 75))))
    hygiene = max(0.0, min(100.0, float(pet.get("lifestyle_hygiene", 75))))
    mood = max(
        0.0,
        min(100.0, float(pet.get("lifestyle_mood", pet.get("happiness", 75)))),
    )
    hunger = max(0.0, hunger - 1.2 * hours)
    hygiene = max(0.0, hygiene - 0.8 * hours)
    mood = max(0.0, mood - (0.35 + max(0, 45 - hunger) * 0.01 + max(0, 40 - hygiene) * 0.01) * hours)
    pet["lifestyle_hunger"] = hunger
    pet["lifestyle_hygiene"] = hygiene
    pet["lifestyle_mood"] = mood
    pet["happiness"] = int(round(mood))
    pet["lifestyle_updated_at"] = now
    return hunger, hygiene, mood


def apply_pet_decay(pet, now=None):
    """Apply elapsed-time pet needs decay and return (hunger, hygiene, mood).

    Pass an optional Unix timestamp in seconds for deterministic integrations
    and tests. Elapsed decay is capped at 365 days.
    """
    return _pet_state(pet, now)


def _target_pet(user, name):
    pets = user.get("pets")
    if not isinstance(pets, list) or not pets:
        return None
    if not name:
        return pets[0]
    wanted = _key(name)
    return next((pet for pet in pets if _key(pet.get("name")) == wanted), None)


def _farm_tick(farm):
    if not farm.get("started"):
        return
    now = time.time()
    try:
        last = float(farm.get("updated_at", now))
    except (TypeError, ValueError):
        last = now
    hours = max(0.0, min((now - last) / 3600, 365 * 24))
    water = max(0.0, min(100.0, float(farm.get("water", 100))))
    feed = max(0.0, min(100.0, float(farm.get("feed", 100))))
    clean = max(0.0, min(100.0, float(farm.get("cleanliness", 100))))
    health = min(water, feed, clean)
    if health >= 25:
        pet_bonus = 1.1 if farm.get("pet") else 1.0
        farm["ready"] = min(1000.0, float(farm.get("ready", 0)) + hours * health / 100 / 8 * pet_bonus)
    farm["water"] = max(0.0, water - 3 * hours)
    farm["feed"] = max(0.0, feed - 3 * hours)
    farm["cleanliness"] = max(0.0, clean - 0.5 * hours)
    farm["updated_at"] = now


def _int_arg(text, minimum=1, maximum=1_000_000):
    try:
        value = int(text)
    except (TypeError, ValueError):
        return None
    return value if minimum <= value <= maximum else None


def _cafe_data(user):
    data = user.setdefault(_PREFIX + "cafe", {})
    if not isinstance(data, dict):
        data = {}
        user[_PREFIX + "cafe"] = data
    data.setdefault("open", False)
    data.setdefault("menu", {})
    data.setdefault("discoveries", [])
    data.setdefault("reputation", 0)
    data.setdefault("cashier", 0)
    return data


def _booth_listings(world_data):
    entries = world_data.setdefault(_PREFIX + "booth_listings", [])
    if not isinstance(entries, list):
        entries = []
        world_data[_PREFIX + "booth_listings"] = entries
    return entries


def _cafe_orders(world_data):
    entries = world_data.setdefault(_PREFIX + "cafe_orders", [])
    if not isinstance(entries, list):
        entries = []
        world_data[_PREFIX + "cafe_orders"] = entries
    return entries


def _trim_history(entries, active_status, limit=500):
    active = [entry for entry in entries if entry.get("status") == active_status]
    history = [entry for entry in entries if entry.get("status") != active_status][-limit:]
    entries[:] = history + active


def _parse_words(text):
    try:
        return shlex.split(text or "")
    except ValueError:
        return None


def get_polish_floor(user_data, item_name):
    """Return the polished minimum sale value for this player's item, in coins.

    Core auction/sale code can call this helper without importing the lifestyle
    command setup or creating a circular dependency. Unpolished items have no
    lifestyle floor and return zero.
    """
    polished = user_data.get(_PREFIX + "polish", {})
    if not isinstance(polished, dict):
        return 0
    entry = polished.get(_key(item_name))
    if not isinstance(entry, dict):
        return 0
    try:
        return max(0, int(entry.get("floor", 0)))
    except (TypeError, ValueError):
        return 0


async def setup_lifestyle_commands(bot, get_user, persist_state, world_data):
    """Register optional commands without replacing commands already on the bot."""

    async def save():
        result = persist_state()
        if inspect.isawaitable(result):
            await result

    async def pet_feed(ctx, *, pet_name=None):
        user = get_user(ctx.author.id)
        pet = _target_pet(user, pet_name)
        if pet is None:
            await ctx.send("🐾 Belum ada pet. Adopsi pet terlebih dahulu.")
            return
        hunger, _, _ = _pet_state(pet)
        if hunger >= 98:
            await ctx.send(f"🍽️ {_pet_label(pet)} belum lapar.")
            return
        items = _inventory(user)
        food = _find_item(items, "Monster Meat")
        fee = 35 if food is None else 0
        if _coins(user) < fee:
            await ctx.send("❌ Butuh 35 koin untuk membeli jatah pet; tidak ada koin/material yang digunakan.")
            return
        if food is not None:
            items.remove(food)
        else:
            _change_coins(user, -fee)
        pet["lifestyle_hunger"] = min(100.0, hunger + 42)
        pet["lifestyle_mood"] = min(100.0, pet["lifestyle_mood"] + 5)
        pet["happiness"] = int(round(pet["lifestyle_mood"]))
        notice = _progress_notice(user, ("pets_expedition", "pet_feed"))
        await save()
        suffix = "Monster Meat" if food is not None else "jatah seharga 35 koin"
        await ctx.send(_append_notice(
            f"🍖 {ctx.author.mention} memberi makan **{_pet_label(pet)}** ({suffix}). Lapar {pet['lifestyle_hunger']:.0f}/100.",
            notice,
        ))

    async def pet_groom(ctx, *, pet_name=None):
        user = get_user(ctx.author.id)
        pet = _target_pet(user, pet_name)
        if pet is None:
            await ctx.send("🐾 Belum ada pet. Adopsi pet terlebih dahulu.")
            return
        _, hygiene, _ = _pet_state(pet)
        if hygiene >= 98:
            await ctx.send(f"🧼 {_pet_label(pet)} sudah bersih.")
            return
        fee = 20
        if _coins(user) < fee:
            await ctx.send("❌ Grooming perlu 20 koin; tidak ada koin yang digunakan.")
            return
        _change_coins(user, -fee)
        pet["lifestyle_hygiene"] = min(100.0, hygiene + 40)
        notice = _progress_notice(user, ("pets_expedition", "pet_groom"))
        await save()
        await ctx.send(_append_notice(
            f"🧼 **{_pet_label(pet)}** sudah dirawat. Kebersihan {pet['lifestyle_hygiene']:.0f}/100 (-20 koin).",
            notice,
        ))

    async def pet_play(ctx, *, pet_name=None):
        user = get_user(ctx.author.id)
        pet = _target_pet(user, pet_name)
        if pet is None:
            await ctx.send("🐾 Belum ada pet. Adopsi pet terlebih dahulu.")
            return
        hunger, _, mood = _pet_state(pet)
        if mood >= 98:
            await ctx.send(f"🎾 {_pet_label(pet)} sedang sangat senang.")
            return
        if hunger < 8:
            await ctx.send(f"🍽️ {_pet_label(pet)} terlalu lapar untuk bermain; beri makan dulu.")
            return
        fee = 20
        if _coins(user) < fee:
            await ctx.send("❌ Bermain perlu 20 koin; tidak ada koin yang digunakan.")
            return
        _change_coins(user, -fee)
        pet["lifestyle_mood"] = min(100.0, mood + 28)
        pet["lifestyle_hunger"] = max(0.0, hunger - 5)
        pet["happiness"] = int(round(pet["lifestyle_mood"]))
        notice = _progress_notice(user, ("pets_expedition", "pet_play"))
        await save()
        await ctx.send(_append_notice(
            f"🎾 **{_pet_label(pet)}** bermain denganmu! Mood {pet['lifestyle_mood']:.0f}/100 (-20 koin).",
            notice,
        ))

    async def pet_pat(ctx, *, pet_name=None):
        user = get_user(ctx.author.id)
        pet = _target_pet(user, pet_name)
        if pet is None:
            await ctx.send("🐾 Belum ada pet. Adopsi pet terlebih dahulu.")
            return
        _pet_state(pet)
        pet["lifestyle_mood"] = min(100.0, pet["lifestyle_mood"] + 8)
        pet["happiness"] = int(round(pet["lifestyle_mood"]))
        notice = _progress_notice(user, ("pets_expedition", "pet_bond"))
        await save()
        await ctx.send(_append_notice(
            f"💛 Kamu mengelus **{_pet_label(pet)}**. Mood {pet['lifestyle_mood']:.0f}/100.",
            notice,
        ))

    async def pet_profile(ctx, *, pet_name=None):
        user = get_user(ctx.author.id)
        pets = user.get("pets", [])
        if not pets:
            await ctx.send("🐾 Belum ada pet. Adopsi pet terlebih dahulu.")
            return
        if pet_name:
            pet = _target_pet(user, pet_name)
            if pet is None:
                await ctx.send("❌ Pet dengan nama itu tidak ditemukan.")
                return
            selected = [pet]
        else:
            selected = pets[:12]
        rows = []
        for pet in selected:
            hunger, hygiene, mood = _pet_state(pet)
            rows.append(
                f"**{_pet_label(pet)}** · Lv.{max(1, int(pet.get('level', 1)))}"
                f"\nLapar {hunger:.0f}/100 · Bersih {hygiene:.0f}/100 · Mood {mood:.0f}/100"
            )
        await save()
        await ctx.send(_bounded_text("🐾 **Profil Pet**\n" + "\n\n".join(rows)))

    async def cafe(ctx, action=None, *, details=""):
        user_id = int(ctx.author.id)
        user = get_user(user_id)
        data = _cafe_data(user)
        action = _key(action)
        details = (details or "").strip()
        orders = _cafe_orders(world_data)
        now = time.time()
        changed = False
        for order in orders:
            if order.get("status") == "held" and float(order.get("expires_at", 0)) <= now:
                buyer = get_user(int(order["buyer_id"]))
                _change_coins(buyer, int(order.get("amount", 0)))
                order["status"] = "refunded"
                changed = True
        if changed:
            await save()

        if action == "experiment":
            words = _parse_words(details)
            if not words or len(words) != 2:
                await ctx.send('🧪 Format: `!cafe experiment "Monster Meat" Herb` — butuh dua bahan.')
                return
            materials = _inventory(user)
            first, second = words
            item1, item2 = _find_item(materials, first), _find_item(materials, second)
            if item1 is None or item2 is None or (_key(item1) == _key(item2) and _count_item(materials, item1) < 2):
                await ctx.send("❌ Bahan eksperimen tidak cukup; tidak ada bahan yang dikonsumsi.")
                return
            recipe = _CAFE_RECIPES.get(frozenset((_key(item1), _key(item2))))
            if recipe is None:
                await ctx.send("🧪 Kombinasi ini belum menghasilkan resep. Bahan tetap utuh; coba bahan lain.")
                return
            dish, default_price = recipe
            if dish in data["discoveries"]:
                await ctx.send(f"📖 Resep **{dish}** sudah ditemukan; bahan tetap utuh.")
                return
            materials.remove(item1)
            materials.remove(item2)
            data["discoveries"].append(dish)
            data["menu"][dish] = default_price
            data["reputation"] = int(data["reputation"]) + 1
            notice = _progress_notice(
                user,
                ("cafe", "cafe_discovery"),
                ("cafe", "cafe_experiment"),
                ("cafe", "cafe_reputation"),
            )
            await save()
            await ctx.send(_append_notice(
                f"✨ Resep ditemukan: **{dish}**! Ditambahkan ke menu dengan harga {default_price} koin.",
                notice,
            ))
            return

        if action == "open":
            if _key(details) in ("close", "off", "tutup"):
                data["open"] = False
                await save()
                await ctx.send("☕ Kafe ditutup sementara; pesanan yang sudah dibayar tetap aman.")
                return
            data["open"] = True
            notice = _progress_notice(user, ("cafe", "cafe_open"))
            await save()
            await ctx.send(_append_notice("☕ Kafe dibuka! Pembeli dapat membuat pesanan dari menu.", notice))
            return

        if action == "menu":
            words = _parse_words(details) if details else []
            if words:
                price = _int_arg(words[-1], 10, 5000) if len(words) >= 2 else None
                dish = " ".join(words[:-1]) if price is not None else ""
                if not dish or dish not in data["discoveries"]:
                    await ctx.send("❌ Hanya resep yang ditemukan yang bisa diatur. Format: `!cafe menu <nama resep> <harga 10-5000>`.")
                    return
                data["menu"][dish] = price
                notice = _progress_notice(user, ("cafe", "cafe_menu"))
                await save()
                await ctx.send(_append_notice(f"📋 Harga **{dish}** ditetapkan {price} koin.", notice))
                return
            if not data["menu"]:
                await ctx.send("📋 Menu masih kosong. Temukan resep dengan `!cafe experiment`.")
                return
            await ctx.send(_bounded_text("📋 **Menu " + _bounded_text(ctx.author.display_name, 60) + "**\n" + "\n".join(
                f"• {_bounded_text(name, 80)} — {max(1, int(price))} koin" for name, price in list(data["menu"].items())[:20]
            )))
            return

        if action == "order":
            mentions = getattr(getattr(ctx, "message", None), "mentions", [])
            seller_member = next((member for member in mentions if member.id != user_id and not getattr(member, "bot", False)), None)
            if seller_member is None:
                await ctx.send("🧾 Format: `!cafe order @penjual <nama hidangan>`.")
                return
            seller = get_user(int(seller_member.id))
            seller_cafe = _cafe_data(seller)
            dish_text = re.sub(r"<@!?\d+>", "", details, count=1).strip()
            dish = next((name for name in seller_cafe["menu"] if _key(name) == _key(dish_text)), None)
            if not seller_cafe["open"] or dish is None:
                await ctx.send("❌ Kafe tidak buka atau hidangan tidak ada di menu.")
                return
            active_buyer_orders = sum(
                1 for order in orders
                if order.get("status") == "held" and int(order.get("buyer_id", -1)) == user_id
            )
            if active_buyer_orders >= 5:
                await ctx.send("❌ Maksimal 5 pesanan cafe tertahan per pembeli.")
                return
            amount = _int_arg(seller_cafe["menu"].get(dish), 10, 5000)
            if amount is None or _coins(user) < amount:
                await ctx.send(f"❌ Pesanan memerlukan {amount or 0} koin; pembayaran tidak diambil.")
                return
            _change_coins(user, -amount)
            order_id = "C" + str(int(world_data.get(_PREFIX + "next_order_id", 1))).zfill(5)
            world_data[_PREFIX + "next_order_id"] = int(world_data.get(_PREFIX + "next_order_id", 1)) + 1
            orders.append({
                "id": order_id,
                "buyer_id": user_id,
                "seller_id": int(seller_member.id),
                "dish": dish,
                "amount": amount,
                "status": "held",
                "created_at": now,
                "expires_at": now + 1800,
            })
            _trim_history(orders, "held")
            notice = _progress_notice(user, ("cafe", "cafe_order"))
            seller_notice = _progress_notice(seller, ("cafe", "cafe_player_order"))
            await save()
            result = _append_notice(
                f"🧾 Pesanan **{order_id}** dibuat. {amount} koin ditahan aman hingga penjual menyajikan; batal/timeout akan mengembalikan pembayaran.",
                notice,
            )
            if seller_notice:
                result = _append_notice(result, f"🏪 Penjual:\n{seller_notice}")
            await ctx.send(result)
            return

        if action == "serve":
            order_id = details.strip().upper()
            order = next((entry for entry in orders if entry.get("id") == order_id and entry.get("status") == "held"), None)
            if order is None or int(order["seller_id"]) != user_id:
                await ctx.send("❌ Pesanan aktif milikmu tidak ditemukan.")
                return
            if float(order.get("expires_at", 0)) <= now:
                buyer = get_user(int(order["buyer_id"]))
                _change_coins(buyer, int(order["amount"]))
                order["status"] = "refunded"
                await save()
                await ctx.send("⌛ Pesanan kedaluwarsa dan pembayaran dikembalikan.")
                return
            _change_coins(user, int(order["amount"]))
            data["cashier"] = int(data["cashier"]) + int(order["amount"])
            data["reputation"] = int(data["reputation"]) + 1
            order["status"] = "served"
            order["served_at"] = now
            notice = _progress_notice(
                user,
                ("cafe", "cafe_serve"),
                ("cafe", "cafe_profit", int(order["amount"])),
                ("cafe", "cafe_reputation"),
            )
            await save()
            await ctx.send(_append_notice(
                f"✅ Pesanan **{order_id}** ({order['dish']}) disajikan; {order['amount']} koin dibayarkan dari escrow.",
                notice,
            ))
            return

        if action == "status":
            held = sum(1 for order in orders if order.get("status") == "held" and int(order["seller_id"]) == user_id)
            await ctx.send(
                f"☕ Kafe: {'buka' if data['open'] else 'tutup'} · reputasi {int(data['reputation'])}"
                f" · kasir {int(data['cashier'])} koin · pesanan aktif {held}."
            )
            return
        await ctx.send("☕ Aksi: `experiment`, `open [close]`, `menu [hidangan harga]`, `order @penjual hidangan`, `serve ID`, `status`.")

    async def fishfarm(ctx, action=None, *, details=""):
        user = get_user(ctx.author.id)
        farm = user.setdefault(_PREFIX + "fishfarm", {})
        if not isinstance(farm, dict):
            farm = {}
            user[_PREFIX + "fishfarm"] = farm
        farm.setdefault("started", False)
        _farm_tick(farm)
        action = _key(action)
        items = _inventory(user)

        if action == "start":
            if farm["started"]:
                await ctx.send("🐟 Kolam sudah berjalan; gunakan `!fishfarm check`.")
                return
            fee = 250
            if _coins(user) < fee:
                await ctx.send("❌ Membuka kolam perlu 250 koin; tidak ada koin yang digunakan.")
                return
            _change_coins(user, -fee)
            farm.update({"started": True, "water": 100.0, "feed": 100.0, "cleanliness": 100.0, "ready": 0.0, "updated_at": time.time(), "pet": None})
            await save()
            await ctx.send("🐟 Kolam dibuka (-250 koin). Periksa air, pakan, dan kebersihan agar ikan tumbuh.")
            return
        if not farm["started"]:
            await ctx.send("🐟 Kolam belum ada. Mulai dengan `!fishfarm start` (250 koin).")
            return
        if action in ("check", "status"):
            await save()
            pet = farm.get("pet") or "tidak ada"
            await ctx.send(
                f"🐟 Kolam: air {farm['water']:.0f}/100 · pakan {farm['feed']:.0f}/100"
                f" · bersih {farm['cleanliness']:.0f}/100 · ikan siap {math.floor(farm['ready'])}"
                f" · pet penjaga: {_bounded_text(pet, 60)}."
            )
            return
        if action == "feed":
            food = _find_item(items, "Monster Meat")
            if food is None:
                await ctx.send("❌ Pakan kolam memakai 1 Monster Meat; inventori tidak berubah.")
                return
            if farm["feed"] >= 95:
                await ctx.send("🐟 Pakan masih cukup; simpan Monster Meat-mu.")
                return
            items.remove(food)
            farm["feed"] = min(100.0, farm["feed"] + 45)
            notice = _progress_notice(
                user,
                ("fish_farm", "fishfarm_care"),
                ("fish_farm", "fishfarm_feed"),
            )
            await save()
            await ctx.send(_append_notice(f"🐟 Kolam diberi pakan (Monster Meat). Pakan {farm['feed']:.0f}/100.", notice))
            return
        if action == "clean":
            fee = 40
            if farm["cleanliness"] >= 98:
                await ctx.send("🧹 Kolam sudah bersih.")
                return
            if _coins(user) < fee:
                await ctx.send("❌ Membersihkan kolam perlu 40 koin; tidak ada koin yang digunakan.")
                return
            _change_coins(user, -fee)
            farm["cleanliness"] = 100.0
            water_before = farm["water"]
            farm["water"] = min(100.0, farm["water"] + 10)
            events = [
                ("fish_farm", "fishfarm_care"),
                ("fish_farm", "fishfarm_clean"),
            ]
            water_gain = farm["water"] - water_before
            if water_gain > 0:
                events.append(("fish_farm", "fishfarm_quality"))
            notice = _progress_notice(user, *events)
            await save()
            await ctx.send(_append_notice(
                f"🧹 Kolam dibersihkan (-40 koin). Bersih {farm['cleanliness']:.0f}/100.",
                notice,
            ))
            return
        if action == "harvest":
            amount = min(math.floor(float(farm.get("ready", 0))), 100)
            if amount < 1:
                await ctx.send("🐟 Belum ada ikan matang untuk dipanen.")
                return
            if len(items) + amount > 1000:
                await ctx.send("🎒 Inventori hampir penuh; kosongkan ruang sebelum panen.")
                return
            items.extend(["Fish"] * amount)
            farm["ready"] -= amount
            notice = _progress_notice(user, ("fish_farm", "fishfarm_harvest", amount))
            await save()
            await ctx.send(_append_notice(
                f"🐟 Panen {amount} **Fish** masuk inventori untuk resep atau dijual dengan `!fishfarm dispatch`.",
                notice,
            ))
            return
        if action == "dispatch":
            amount = min(_count_item(items, "Fish"), 100)
            if amount < 1:
                await ctx.send("🐟 Tidak ada Fish di inventori untuk dijual.")
                return
            for _ in range(amount):
                items.remove(_find_item(items, "Fish"))
            earned = amount * 30
            _change_coins(user, earned)
            notice = _progress_notice(
                user,
                ("fish_farm", "fishfarm_dispatch", amount),
                ("fish_farm", "fishfarm_sale", amount),
            )
            await save()
            await ctx.send(_append_notice(
                f"📦 Menjual {amount} Fish ke pasar kolam (+{earned} koin; 30 per ekor).",
                notice,
            ))
            return
        if action == "assign":
            pet = _target_pet(user, details)
            if pet is None:
                await ctx.send("❌ Sebutkan nama pet milikmu: `!fishfarm assign <nama pet>`.")
                return
            farm["pet"] = pet.get("name", "Companion")
            await save()
            await ctx.send(f"🐾 **{_pet_label(pet)}** ditugaskan sebagai penjaga kolam (+10% laju pertumbuhan). Penugasan tidak membatasi perawatan/ekspedisi pet.")
            return
        await ctx.send("🐟 Aksi: `start`, `check`, `feed`, `clean`, `harvest`, `dispatch`, `assign <nama pet>`.")

    async def gym(ctx, action=None, *, details=""):
        user = get_user(ctx.author.id)
        state = user.setdefault(_PREFIX + "gym", {})
        if not isinstance(state, dict):
            state = {}
            user[_PREFIX + "gym"] = state
        state.setdefault("energy", 0)
        state.setdefault("cooldown_until", 0)
        state.setdefault("rested_until", 0)
        action = _key(action)
        if action == "status":
            cooldown = max(0, int(float(state["cooldown_until"]) - time.time()))
            rested = max(0, int(float(state["rested_until"]) - time.time()))
            await ctx.send(f"🏋️ Energi latihan {int(state['energy'])}/100 · cooldown {cooldown // 3600}j {(cooldown % 3600) // 60}m · rested {rested // 60}m tersisa. Efek tersimpan terpisah dari ekspedisi.")
            return
        if action != "start":
            await ctx.send("🏋️ Gunakan `!gym status` atau `!gym start`.")
            return
        now = time.time()
        cooldown = max(0, int(float(state["cooldown_until"]) - now))
        if cooldown:
            await ctx.send(f"⏳ Latihan berikutnya tersedia dalam {cooldown // 3600}j {(cooldown % 3600) // 60}m.")
            return
        if _coins(user) < 100:
            await ctx.send("❌ Latihan perlu 100 koin; tidak ada koin yang digunakan.")
            return
        _change_coins(user, -100)
        energy_before = int(state["energy"])
        state["energy"] = min(100, int(state["energy"]) + 25)
        state["cooldown_until"] = now + 4 * 3600
        state["rested_until"] = now + 2 * 3600
        events = [("gym", "gym_workout")]
        energy_gain = state["energy"] - energy_before
        if energy_gain > 0:
            events.append(("gym", "gym_energy", energy_gain))
        notice = _progress_notice(user, *events)
        await save()
        await ctx.send(_append_notice(
            "💪 Latihan selesai (-100 koin): +25 energi (maks 100), rested 2 jam; cooldown 4 jam. Bonus tersimpan dan tidak mengubah command ekspedisi.",
            notice,
        ))

    async def workbench(ctx, action=None, *, item_name=""):
        user = get_user(ctx.author.id)
        items = _inventory(user)
        action = _key(action)
        item = _find_item(items, item_name) if item_name else None
        condition = user.setdefault(_PREFIX + "condition", {})
        polish = user.setdefault(_PREFIX + "polish", {})
        if not isinstance(condition, dict):
            condition = {}
            user[_PREFIX + "condition"] = condition
        if not isinstance(polish, dict):
            polish = {}
            user[_PREFIX + "polish"] = polish
        if action == "status":
            rows = []
            for owned in items[:20]:
                ident = _key(owned)
                current = condition.get(ident, 75)
                p = polish.get(ident, {})
                polished = f" · polish +{int(p.get('bonus_pct', 0))}%" if isinstance(p, dict) and p else ""
                rows.append(f"• {_bounded_text(owned, 70)} — durability {int(current)}/100{polished}")
            await ctx.send(_bounded_text("🛠️ **Workbench** (repair 50 koin; polish 100 koin)\n" + ("\n".join(rows) if rows else "Inventori kosong.")))
            return
        if action not in ("repair", "polish"):
            await ctx.send("🛠️ Aksi: `status`, `repair <item>`, `polish <item>`.")
            return
        if item is None:
            await ctx.send("❌ Item tidak ditemukan di inventori; tidak ada koin/material yang digunakan.")
            return
        ident = _key(item)
        if action == "repair":
            current = int(condition.get(ident, 75))
            if current >= 100:
                await ctx.send(f"🛠️ **{item}** sudah dalam kondisi prima.")
                return
            fee = 50
            if _coins(user) < fee:
                await ctx.send("❌ Repair perlu 50 koin; tidak ada koin yang digunakan.")
                return
            _change_coins(user, -fee)
            condition[ident] = min(100, current + 35)
            notice = _progress_notice(user, ("workbench", "workbench_repair"))
            await save()
            await ctx.send(_append_notice(
                f"🔧 **{item}** diperbaiki ke durability {condition[ident]}/100 (-50 koin).",
                notice,
            ))
            return
        if ident in polish:
            await ctx.send(f"✨ **{item}** sudah dipoles; efek per item tidak ditumpuk.")
            return
        fee = 100
        if _coins(user) < fee:
            await ctx.send("❌ Polish perlu 100 koin; tidak ada koin yang digunakan.")
            return
        _change_coins(user, -fee)
        bonus = random.randint(10, 20)
        base = _ITEM_VALUES.get(ident, 100)
        floor = max(1, math.ceil(base * (100 + bonus) / 100))
        polish[ident] = {"bonus_pct": bonus, "floor": floor, "polished_at": time.time()}
        notice = _progress_notice(user, ("workbench", "workbench_polish"))
        await save()
        await ctx.send(_append_notice(
            f"✨ **{item}** dipoles (+{bonus}% nilai jual; minimum {floor} koin, tersimpan per nama item; -100 koin).",
            notice,
        ))

    async def booth(ctx, action=None, *, details=""):
        user_id = int(ctx.author.id)
        user = get_user(user_id)
        booth_data = user.setdefault(_PREFIX + "booth", {})
        if not isinstance(booth_data, dict):
            booth_data = {}
            user[_PREFIX + "booth"] = booth_data
        listings = _booth_listings(world_data)
        action = _key(action)
        words = _parse_words(details) if details else []
        if words is None:
            await ctx.send("❌ Format argumen tidak valid.")
            return

        if action == "setup":
            if booth_data.get("active"):
                await ctx.send("🏪 Booth-mu sudah aktif.")
                return
            fee = 200
            if _coins(user) < fee:
                await ctx.send("❌ Membuka booth perlu 200 koin; tidak ada koin yang digunakan.")
                return
            _change_coins(user, -fee)
            booth_data.update({"active": True, "created_at": time.time()})
            await save()
            await ctx.send("🏪 Booth dibuka (-200 koin). Gunakan `!booth list <item> [harga]` untuk membuat listing.")
            return
        if action == "status":
            active = [entry for entry in listings if entry.get("status") == "active" and int(entry.get("seller_id", -1)) == user_id]
            await ctx.send(f"🏪 Booth {'aktif' if booth_data.get('active') else 'belum dibuka'} · listing aktif: {len(active)}.")
            return
        if action == "list":
            if not booth_data.get("active"):
                await ctx.send("🏪 Buka booth dahulu dengan `!booth setup`.")
                return
            if len(words) < 1:
                await ctx.send("📦 Format: `!booth list <nama item> [harga koin]`.")
                return
            requested_price = None
            if words[-1].isdigit() and len(words) >= 2:
                requested_price = _int_arg(words[-1], 1, 1_000_000)
                item_query = " ".join(words[:-1])
            else:
                item_query = " ".join(words)
            if words[-1].isdigit() and requested_price is None:
                await ctx.send("❌ Harga harus 1–1.000.000 koin; item tetap di inventori.")
                return
            items = _inventory(user)
            item = _find_item(items, item_query)
            if item is None:
                await ctx.send("❌ Item tidak ditemukan; inventori tidak berubah.")
                return
            floor = get_polish_floor(user, item)
            price = requested_price if requested_price is not None else max(floor, _ITEM_VALUES.get(_key(item), 100))
            if price < floor:
                await ctx.send(f"❌ Harga minimum item yang dipoles adalah {floor} koin; item tetap di inventori.")
                return
            active_for_user = sum(1 for entry in listings if entry.get("status") == "active" and int(entry.get("seller_id", -1)) == user_id)
            if active_for_user >= 10:
                await ctx.send("❌ Maksimal 10 listing aktif per booth.")
                return
            items.remove(item)
            listing_id = "B" + str(int(world_data.get(_PREFIX + "next_listing_id", 1))).zfill(5)
            world_data[_PREFIX + "next_listing_id"] = int(world_data.get(_PREFIX + "next_listing_id", 1)) + 1
            listings.append({
                "id": listing_id,
                "seller_id": user_id,
                "item": item,
                "price": price,
                "status": "active",
                "created_at": time.time(),
            })
            _trim_history(listings, "active")
            await save()
            await ctx.send(f"📦 **{item}** terdaftar sebagai **{listing_id}** (harga {price} koin); barang ditahan booth agar tidak dijual dua kali. Beli: `!booth buy {listing_id}`.")
            return
        if action == "buy":
            listing_id = words[0].upper() if len(words) == 1 else ""
            listing = next((entry for entry in listings if entry.get("id") == listing_id and entry.get("status") == "active"), None)
            if listing is None or int(listing.get("seller_id", -1)) == user_id:
                await ctx.send("❌ Listing tidak ditemukan atau kamu tidak dapat membeli listing sendiri.")
                return
            price = int(listing["price"])
            if _coins(user) < price:
                await ctx.send(f"❌ Butuh {price} koin; listing dan saldo tidak berubah.")
                return
            if len(_inventory(user)) >= 1000:
                await ctx.send("🎒 Inventori penuh; listing dan saldo tidak berubah.")
                return
            seller = get_user(int(listing["seller_id"]))
            seller_polish = seller.get(_PREFIX + "polish", {})
            polished = seller_polish.get(_key(listing["item"]), {}) if isinstance(seller_polish, dict) else {}
            _change_coins(user, -price)
            _change_coins(seller, price)
            _inventory(user).append(listing["item"])
            listing.update({"status": "sold", "buyer_id": user_id, "sale_price": price, "sold_at": time.time()})
            bonus_pct = polished.get("bonus_pct", 0) if isinstance(polished, dict) else 0
            seller_notice = ""
            if isinstance(bonus_pct, (int, float)) and bonus_pct > 0:
                seller_notice = _progress_notice(
                    seller,
                    ("workbench", "workbench_bonus_sale", price),
                )
            await save()
            result = f"✅ Membeli **{listing['item']}** dari listing {listing_id} seharga {price} koin."
            if seller_notice:
                result = _append_notice(result, f"🛠️ Penjual:\n{seller_notice}")
            await ctx.send(result)
            return
        if action == "cancel":
            listing_id = words[0].upper() if len(words) == 1 else ""
            listing = next((entry for entry in listings if entry.get("id") == listing_id and entry.get("status") == "active" and int(entry.get("seller_id", -1)) == user_id), None)
            if listing is None:
                await ctx.send("❌ Listing aktif milikmu tidak ditemukan.")
                return
            _inventory(user).append(listing["item"])
            listing["status"] = "cancelled"
            await save()
            await ctx.send(f"↩️ **{listing['item']}** dikembalikan ke inventori.")
            return
        if action == "auction":
            if len(words) < 2:
                await ctx.send("🔨 Format: `!booth auction <nama item> <harga awal>`.")
                return
            starting_price = _int_arg(words[-1], 1, 1_000_000)
            if starting_price is None:
                await ctx.send("❌ Harga awal harus 1–1.000.000 koin.")
                return
            auction_item = _find_item(_inventory(user), " ".join(words[:-1]))
            floor = get_polish_floor(user, auction_item) if auction_item is not None else 0
            if starting_price < floor:
                await ctx.send(f"❌ Harga awal minimum untuk item yang dipoles adalah {floor} koin; item tetap di inventori.")
                return
            command = bot.get_command("auction_start")
            if command is None:
                await ctx.send("❌ Command auction core belum tersedia; tidak ada item yang diambil.")
                return
            listing_text = f'"{" ".join(words[:-1])}" {starting_price}'
            callback = getattr(command, "callback", None)
            if callback is None:
                await ctx.send("❌ Callback auction core tidak dapat dipanggil; tidak ada item yang diambil.")
                return
            # Invoke the existing core callback; never establish a second auction.
            await callback(ctx, listing=listing_text)
            return
        if action == "browse":
            active = [entry for entry in listings if entry.get("status") == "active"][-20:]
            if not active:
                await ctx.send("🏪 Belum ada listing booth.")
                return
            rows = [
                f"• {entry['id']} — {_bounded_text(entry.get('item', 'Item'), 80)}"
                f" — {'tawaran terbuka' if entry.get('price') is None else str(entry['price']) + ' koin'}"
                f" (penjual <@{entry['seller_id']}>)"
                for entry in reversed(active)
            ]
            await ctx.send(_bounded_text("🏪 **Listing Booth**\n" + "\n".join(rows)))
            return
        await ctx.send("🏪 Aksi: `setup`, `status`, `list <item> [harga]`, `browse`, `buy <ID>`, `cancel <ID>`, `auction <item> <harga>`.")

    commands_to_add = (
        ("pet_feed", pet_feed),
        ("pet_groom", pet_groom),
        ("pet_play", pet_play),
        ("pet_pat", pet_pat),
        ("pet_profile", pet_profile),
        ("cafe", cafe),
        ("fishfarm", fishfarm),
        ("gym", gym),
        ("workbench", workbench),
        ("booth", booth),
    )
    registered = []
    for name, callback in commands_to_add:
        if bot.get_command(name) is None:
            bot.command(name=name)(callback)
            registered.append(name)
    return registered
