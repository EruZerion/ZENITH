"""Warung simulator for Zenith, designed to plug into the existing player state."""

import asyncio
import inspect
import logging
import random
import time

import discord
from discord.ext import commands
from zenith_achievements import format_unlock_notification, record_progress


WARUNG_INGREDIENTS = {
    "beras": {"name": "Beras", "price": 18},
    "telur": {"name": "Telur", "price": 24},
    "ayam": {"name": "Ayam", "price": 48},
    "udang": {"name": "Udang", "price": 68},
    "cumi": {"name": "Cumi", "price": 62},
    "mie": {"name": "Mi", "price": 20},
    "sawi": {"name": "Sawi", "price": 14},
    "ayam_cincang": {"name": "Ayam Cincang", "price": 42},
    "bakso": {"name": "Bakso", "price": 36},
    "urat": {"name": "Urat Sapi", "price": 52},
    "cabai": {"name": "Cabai", "price": 12},
    "bumbu": {"name": "Bumbu Warung", "price": 16},
    "dragon_scale": {"name": "Rathalos Scale", "price": 420},
}

WARUNG_RECIPES = {
    "nasgor_polos": {
        "name": "Nasgor Polos",
        "ingredients": {"beras": 2, "telur": 1, "bumbu": 1},
        "reputation": 0,
        "min_hr": 1,
        "price": 95,
        "effects": {"energy": 18, "hp": 0, "buff": None},
    },
    "nasgor_telur_spesial": {
        "name": "Nasgor Telur Spesial",
        "ingredients": {"beras": 2, "telur": 2, "ayam": 1, "bumbu": 1},
        "reputation": 1,
        "min_hr": 1,
        "price": 175,
        "effects": {"energy": 26, "hp": 8, "buff": None},
    },
    "nasgor_gila_seafood": {
        "name": "Nasgor Gila/Seafood",
        "ingredients": {"beras": 2, "telur": 1, "udang": 1, "cumi": 1, "cabai": 1},
        "reputation": 3,
        "min_hr": 3,
        "price": 340,
        "effects": {"energy": 32, "hp": 14, "buff": None},
    },
    "dragon_flame": {
        "name": "Dragon Flame",
        "ingredients": {"beras": 2, "telur": 1, "ayam": 1, "dragon_scale": 1, "cabai": 2},
        "reputation": 5,
        "min_hr": 5,
        "price": 780,
        "effects": {"energy": 36, "hp": 18, "buff": {"key": "warung_flame", "label": "Semangat Api", "amount": 8, "stat": "damage_pct", "duration": 1200}},
    },
    "mie_ayam_biasa": {
        "name": "Mie Ayam Biasa",
        "ingredients": {"mie": 2, "ayam_cincang": 1, "sawi": 1, "bumbu": 1},
        "reputation": 0,
        "min_hr": 1,
        "price": 105,
        "effects": {"energy": 20, "hp": 4, "buff": None},
    },
    "mie_ayam_yamin_pedas": {
        "name": "Mie Ayam Yamin Pedas",
        "ingredients": {"mie": 2, "ayam_cincang": 1, "sawi": 1, "cabai": 2, "bumbu": 1},
        "reputation": 2,
        "min_hr": 2,
        "price": 210,
        "effects": {"energy": 28, "hp": 10, "buff": {"key": "warung_focus", "label": "Fokus Yamin", "amount": 12, "stat": "element_pct", "duration": 900}},
    },
    "bakso_urat_jumbo": {
        "name": "Bakso Urat Jumbo",
        "ingredients": {"bakso": 2, "urat": 1, "sawi": 1, "bumbu": 1},
        "reputation": 1,
        "min_hr": 1,
        "price": 185,
        "effects": {"energy": 20, "hp": 24, "buff": None},
    },
    "bakso_granat": {
        "name": "Bakso Granat",
        "ingredients": {"bakso": 2, "urat": 1, "cabai": 3, "bumbu": 1},
        "reputation": 4,
        "min_hr": 4,
        "price": 390,
        "effects": {"energy": 30, "hp": 28, "buff": {"key": "warung_grit", "label": "Tekad Granat", "amount": 10, "stat": "damage_reduction_pct", "duration": 1200}},
    },
}


_STATE_KEY = "zenith_warung"
_MEAL_PREFIX = "Warung Meal: "
_MAX_INVENTORY = 1000
_MAX_QUANTITY = 20
_MAX_ACTIVE = 3
_ORDER_LIFETIME = 20 * 60
_NPC_REFRESH = 15 * 60
_NPC_NAMES = (
    "Nara", "Bima", "Sora", "Raka", "Mira", "Tara", "Damar", "Lani",
    "Kirana", "Arga", "Citra", "Reno", "Ayu", "Jati", "Niko",
)
_warung_lock = asyncio.Lock()
_logger = logging.getLogger(__name__)


def _key(value):
    return str(value or "").strip().casefold()


def _inventory(user):
    inventory = user.get("inventory")
    if not isinstance(inventory, list):
        if inventory is not None:
            _logger.warning("Invalid inventory state for a warung player; replacing non-list inventory.")
        inventory = []
        user["inventory"] = inventory
    return inventory


def _coins(user):
    try:
        return max(0, int(user.get("coins", 0)))
    except (TypeError, ValueError):
        _logger.warning("Invalid coin balance encountered by the warung module.")
        return 0


def _user_id(ctx):
    return int(ctx.author.id)


def _warung(user):
    data = user.setdefault(_STATE_KEY, {})
    if not isinstance(data, dict):
        _logger.warning("Invalid warung state encountered; replacing non-dictionary data.")
        data = {}
        user[_STATE_KEY] = data
    data.setdefault("name", "")
    data.setdefault("open", False)
    data.setdefault("menu", {})
    data.setdefault("cooked", [])
    data.setdefault("reputation", 0)
    data.setdefault("npc_refreshed_at", 0)
    return data


def _orders(world_data):
    entries = world_data.setdefault(_STATE_KEY + "_orders", [])
    if not isinstance(entries, list):
        _logger.warning("Invalid shared warung orders encountered; replacing non-list data.")
        entries = []
        world_data[_STATE_KEY + "_orders"] = entries
    return entries


def _owners(world_data):
    entries = world_data.setdefault(_STATE_KEY + "_owners", [])
    if not isinstance(entries, list):
        _logger.warning("Invalid warung owner registry encountered; replacing non-list data.")
        entries = []
        world_data[_STATE_KEY + "_owners"] = entries
    valid = []
    for entry in entries:
        try:
            owner_id = int(entry)
        except (TypeError, ValueError):
            continue
        if owner_id not in valid:
            valid.append(owner_id)
    entries[:] = valid
    return entries


def _recipe_by_key(value):
    key = _key(value)
    recipe = WARUNG_RECIPES.get(key)
    if recipe is not None:
        return key, recipe
    for recipe_key, candidate in WARUNG_RECIPES.items():
        if _key(candidate["name"]) == key:
            return recipe_key, candidate
    return None, None


def _hr(user):
    for key in ("HR", "hr", "hunter_rank", "hunterRank", "rank", "level"):
        value = user.get(key)
        if value is None:
            continue
        try:
            return max(1, int(value))
        except (TypeError, ValueError):
            continue
    return 1


def _rep(data):
    try:
        return max(0, int(data.get("reputation", 0)))
    except (TypeError, ValueError):
        return 0


def _unlock_error(user, data, recipe):
    missing = []
    if _rep(data) < recipe["reputation"]:
        missing.append(f"reputasi {recipe['reputation']}")
    if _hr(user) < recipe["min_hr"]:
        missing.append(f"HR {recipe['min_hr']}")
    if missing:
        return "🔒 Resep terkunci; perlu " + " dan ".join(missing) + "."
    return None


def _stock(user, item_name):
    wanted = _key(item_name)
    return sum(1 for item in _inventory(user) if _key(item) == wanted)


def _reserved(orders, seller_id, meal_name, excluding=None):
    wanted = _key(meal_name)
    return sum(
        int(order.get("quantity", 0))
        for order in orders
        if order.get("status") in ("held", "open")
        and int(order.get("seller_id", -1)) == seller_id
        and _key(order.get("meal_name")) == wanted
        and order.get("id") != excluding
    )


def _available_stock(user, orders, seller_id, meal_name, excluding=None):
    return max(0, _stock(user, meal_name) - _reserved(orders, seller_id, meal_name, excluding))


def _remove_items(inventory, name, quantity):
    wanted = _key(name)
    removed = 0
    for item in list(inventory):
        if _key(item) == wanted and removed < quantity:
            inventory.remove(item)
            removed += 1
    return removed == quantity


def _active_pair_count(orders, buyer_id, seller_id):
    return sum(
        1 for order in orders
        if order.get("kind") == "player"
        and order.get("status") == "held"
        and int(order.get("buyer_id", -1)) == buyer_id
        and int(order.get("seller_id", -1)) == seller_id
    )


def _trim_orders(orders):
    active = [order for order in orders if order.get("status") in ("held", "open")]
    history = [order for order in orders if order.get("status") not in ("held", "open")][-500:]
    orders[:] = history + active


def _order_id(world_data, prefix):
    counter_key = _STATE_KEY + "_next_id"
    try:
        value = int(world_data.get(counter_key, 0)) + 1
    except (TypeError, ValueError):
        value = 1
    world_data[counter_key] = value
    return f"{prefix}{value:06d}"


def _stars(rep):
    return "⭐" * min(5, 1 + rep // 3)


def _embed(title, description, color=0xD9822B):
    return discord.Embed(title=title, description=description[:3900], color=color)


async def setup_warung_commands(bot, get_user, persist_state, world_data):
    """Register warung, order, and eat commands if the bot does not already own them."""

    async def save():
        result = persist_state()
        if inspect.isawaitable(result):
            await result

    def expire_orders(now):
        changed = False
        for order in _orders(world_data):
            if order.get("status") not in ("held", "open"):
                continue
            try:
                expires_at = float(order.get("expires_at", 0))
            except (TypeError, ValueError):
                expires_at = 0
            if expires_at > now:
                continue
            if order.get("kind") == "player" and order.get("status") == "held":
                buyer = get_user(int(order["buyer_id"]))
                buyer["coins"] = _coins(buyer) + max(0, int(order.get("escrow", 0)))
                order["status"] = "refunded"
            else:
                order["status"] = "expired"
            changed = True
        _trim_orders(_orders(world_data))
        return changed

    async def warung(ctx, action=None, *, details=""):
        user_id = _user_id(ctx)
        user = get_user(user_id)
        data = _warung(user)
        action = _key(action or "status")
        details = (details or "").strip()

        async with _warung_lock:
            changed = expire_orders(time.time())
            if action == "list":
                shops = []
                for seller_id in _owners(world_data):
                    if ctx.guild and ctx.guild.get_member(seller_id) is None:
                        continue
                    seller_data = _warung(get_user(seller_id))
                    if not seller_data["name"] or not seller_data["open"]:
                        continue
                    menu = [
                        f"{WARUNG_RECIPES[key]['name']} ({int(seller_data['menu'][key])} koin)"
                        for key in seller_data["cooked"][:6]
                        if key in seller_data["menu"] and key in WARUNG_RECIPES
                    ]
                    if menu:
                        shops.append(
                            f"🏮 <@{seller_id}> · **{seller_data['name']}**\n"
                            + " • ".join(menu)
                        )
                if changed:
                    await save()
                await ctx.send(embed=_embed(
                    "🏮 Warung Terbuka",
                    "\n\n".join(shops) if shops else
                    "Belum ada warung terbuka dengan stok menu di server ini."
                ))
                return
            if action == "cancel":
                order_id = details.strip().split()[0] if details.strip() else ""
                order = next((entry for entry in _orders(world_data) if entry.get("id", "").casefold() == order_id.casefold()), None)
                if not order or order.get("kind") != "player" or order.get("status") != "held":
                    if changed:
                        await save()
                    await ctx.send("❌ Hanya pesanan pemain yang masih aktif dapat dibatalkan.")
                    return
                if user_id not in (int(order.get("buyer_id", -1)), int(order.get("seller_id", -1))):
                    if changed:
                        await save()
                    await ctx.send("⛔ Hanya pembeli atau penjual dalam pesanan yang boleh membatalkannya.")
                    return
                buyer = get_user(int(order["buyer_id"]))
                refund = max(0, int(order.get("escrow", 0)))
                buyer["coins"] = _coins(buyer) + refund
                order["status"] = "cancelled"
                await save()
                await ctx.send(f"↩️ Pesanan **{order['id']}** dibatalkan; escrow **{refund} koin** dikembalikan dan stok tersedia lagi.")
                return

            if action == "create":
                if data["name"]:
                    await ctx.send("🍳 Kamu sudah memiliki warung. Gunakan `!warung status` untuk melihatnya.")
                    if changed:
                        await save()
                    return
                if not details or len(details) > 48:
                    await ctx.send("Nama warung wajib diisi (maksimal 48 karakter). Contoh: `!warung create Dapur Naga`.")
                    if changed:
                        await save()
                    return
                data["name"] = details
                if user_id not in _owners(world_data):
                    _owners(world_data).append(user_id)
                unlocks = record_progress(user, "warung", "warung_create")
                await save()
                notification = format_unlock_notification(unlocks)
                await ctx.send(
                    f"🏮 Warung **{details}** resmi berdiri! Buka dengan `!warung open`."
                    + (f"\n{notification}" if notification else "")
                )
                return

            if action in ("recipes", "resep"):
                lines = []
                for recipe_key, recipe in WARUNG_RECIPES.items():
                    requirements = ", ".join(
                        f"{WARUNG_INGREDIENTS[key]['name']} ×{amount}"
                        for key, amount in recipe["ingredients"].items()
                    )
                    locked = _unlock_error(user, data, recipe)
                    status = f"🔒 {locked[2:]}" if locked else "✅ Terbuka"
                    lines.append(
                        f"`{recipe_key}` · **{recipe['name']}** · {recipe['price']} koin\n"
                        f"└ {requirements} · {status}"
                    )
                await ctx.send(embed=_embed("📖 Buku Resep Warung", "\n".join(lines)))
                if changed:
                    await save()
                return

            if not data["name"]:
                await ctx.send("🏚️ Kamu belum punya warung. Buat dulu: `!warung create Nama Warung`.")
                if changed:
                    await save()
                return

            if action in ("open", "buka"):
                data["open"] = True
                if user_id not in _owners(world_data):
                    _owners(world_data).append(user_id)
                await save()
                await ctx.send(f"🟢 **{data['name']}** buka! Pelanggan datang saat `!warung orders` diperiksa.")
                return
            if action in ("close", "tutup"):
                data["open"] = False
                await save()
                await ctx.send(f"🔴 **{data['name']}** tutup sementara. Pesanan aktif tetap bisa diselesaikan.")
                return

            if action in ("shop", "toko", "bahan"):
                lines = [
                    f"`{key}` · **{item['name']}** — {item['price']} koin"
                    for key, item in WARUNG_INGREDIENTS.items()
                ]
                await ctx.send(embed=_embed(
                    "🧺 Katalog Bahan",
                    "\n".join(lines) + "\n\nBeli: `!warung buy <ingredient-key> [qty]`",
                ))
                if changed:
                    await save()
                return

            if action == "stock":
                inventory = _inventory(user)
                rows = [
                    f"• {ingredient['name']}: **{_stock(user, ingredient['name'])}**"
                    for ingredient in WARUNG_INGREDIENTS.values()
                    if _stock(user, ingredient["name"])
                ]
                for recipe_key in data["cooked"]:
                    recipe = WARUNG_RECIPES.get(recipe_key)
                    if recipe:
                        cooked_name = _MEAL_PREFIX + recipe["name"]
                        reserved = _reserved(_orders(world_data), user_id, cooked_name)
                        available = max(0, _stock(user, cooked_name) - reserved)
                        if available or reserved:
                            rows.append(
                                f"• {recipe['name']}: **{available} siap** · **{reserved} dipesan**"
                            )
                await ctx.send(embed=_embed(
                    "🧺 Stok Dapur",
                    "\n".join(rows) if rows else "Belum ada bahan atau makanan di inventori."
                ))
                if changed:
                    await save()
                return

            if action == "buy":
                args = details.split()
                if not args:
                    await ctx.send("Format: `!warung buy beras [qty]`. Lihat katalog dengan `!warung shop`.")
                    if changed:
                        await save()
                    return
                ingredient_key = _key(args[0])
                ingredient = WARUNG_INGREDIENTS.get(ingredient_key)
                quantity = _quantity(args[1] if len(args) > 1 else "1")
                if ingredient is None or quantity is None or len(args) > 2:
                    await ctx.send("❌ Bahan/kuantitas tidak valid. Kuantitas 1–20; cek key melalui `!warung shop`.")
                    if changed:
                        await save()
                    return
                total = ingredient["price"] * quantity
                inventory = _inventory(user)
                if len(inventory) + quantity > _MAX_INVENTORY:
                    await ctx.send("🎒 Inventori penuh; tidak ada koin yang dipakai.")
                    if changed:
                        await save()
                    return
                if _coins(user) < total:
                    await ctx.send(f"💰 Koin kurang: perlu {total}, kamu punya {_coins(user)}. Tidak ada perubahan.")
                    if changed:
                        await save()
                    return
                user["coins"] = _coins(user) - total
                inventory.extend([ingredient["name"]] * quantity)
                unlocks = record_progress(user, "warung", "warung_stock", amount=quantity)
                await save()
                notification = format_unlock_notification(unlocks)
                await ctx.send(
                    f"🧺 Dibeli **{ingredient['name']} ×{quantity}** seharga **{total} koin**."
                    + (f"\n{notification}" if notification else "")
                )
                return

            if action == "cook":
                args = details.split()
                if not args:
                    await ctx.send("Format: `!warung cook nasgor_polos [qty]`. Lihat resep: `!warung recipes`.")
                    if changed:
                        await save()
                    return
                recipe_key, recipe = _recipe_by_key(args[0])
                quantity = _quantity(args[1] if len(args) > 1 else "1")
                if recipe is None or quantity is None or len(args) > 2:
                    await ctx.send("❌ Resep/kuantitas tidak valid. Kuantitas 1–20; gunakan key resep.")
                    if changed:
                        await save()
                    return
                locked = _unlock_error(user, data, recipe)
                if locked:
                    await ctx.send(locked)
                    if changed:
                        await save()
                    return
                inventory = _inventory(user)
                meals = _MEAL_PREFIX + recipe["name"]
                if len(inventory) + quantity > _MAX_INVENTORY:
                    await ctx.send("🎒 Inventori penuh; bahan tetap utuh.")
                    if changed:
                        await save()
                    return
                shortages = [
                    f"{WARUNG_INGREDIENTS[key]['name']} kurang {needed * quantity - _stock(user, WARUNG_INGREDIENTS[key]['name'])}"
                    for key, needed in recipe["ingredients"].items()
                    if _stock(user, WARUNG_INGREDIENTS[key]["name"]) < needed * quantity
                ]
                if shortages:
                    await ctx.send("❌ Bahan kurang: " + ", ".join(shortages) + ". Tidak ada bahan yang dikonsumsi.")
                    if changed:
                        await save()
                    return
                for key, needed in recipe["ingredients"].items():
                    _remove_items(inventory, WARUNG_INGREDIENTS[key]["name"], needed * quantity)
                inventory.extend([meals] * quantity)
                cooked = data["cooked"]
                if recipe_key not in cooked:
                    cooked.append(recipe_key)
                unlocks = record_progress(user, "warung", "warung_cook", amount=quantity)
                unlocks += record_progress(user, "warung", "warung_recipe", amount=quantity)
                await save()
                notification = format_unlock_notification(unlocks)
                await ctx.send(
                    f"🍳 Berhasil memasak **{recipe['name']} ×{quantity}**. Stok tersimpan sebagai `{meals}`."
                    + (f"\n{notification}" if notification else "")
                )
                return

            if action == "menu":
                args = details.split()
                if not args:
                    rows = []
                    for recipe_key in data["cooked"]:
                        recipe = WARUNG_RECIPES.get(recipe_key)
                        if recipe:
                            price = int(data["menu"].get(recipe_key, recipe["price"]))
                            stock = _available_stock(user, _orders(world_data), user_id, _MEAL_PREFIX + recipe["name"])
                            rows.append(f"`{recipe_key}` · **{recipe['name']}** — {price} koin · stok siap {stock}")
                    description = "\n".join(rows) if rows else "Belum ada resep di menu. Masak resep yang sudah terbuka terlebih dahulu."
                    await ctx.send(embed=_embed("📜 Menu Warung", description + "\n\nAtur harga: `!warung menu <recipe-key> <price>`"))
                    if changed:
                        await save()
                    return
                if len(args) != 2:
                    await ctx.send("Format: `!warung menu <recipe-key> <price>` atau `!warung menu` untuk melihat menu.")
                    if changed:
                        await save()
                    return
                recipe_key, recipe = _recipe_by_key(args[0])
                price = _positive_int(args[1])
                if recipe is None or recipe_key not in data["cooked"]:
                    await ctx.send("❌ Resep harus sudah dimasak dan terbuka sebelum dimasukkan ke menu.")
                    if changed:
                        await save()
                    return
                minimum = max(1, recipe["price"] // 2)
                maximum = min(10000, recipe["price"] * 2)
                if price is None or not minimum <= price <= maximum:
                    await ctx.send(f"💸 Harga harus antara {minimum}–{maximum} koin untuk resep ini.")
                    if changed:
                        await save()
                    return
                data["menu"][recipe_key] = price
                await save()
                await ctx.send(f"📜 **{recipe['name']}** dipasang di menu seharga **{price} koin** per porsi.")
                return

            if action == "orders":
                if data["open"]:
                    now = time.time()
                    if now - float(data.get("npc_refreshed_at", 0) or 0) >= _NPC_REFRESH:
                        orders = _orders(world_data)
                        active_npc = sum(
                            1 for order in orders
                            if order.get("kind") == "npc"
                            and order.get("status") == "open"
                            and int(order.get("seller_id", -1)) == user_id
                        )
                        possible = []
                        for recipe_key in data["cooked"]:
                            recipe = WARUNG_RECIPES.get(recipe_key)
                            if not recipe or recipe_key not in data["menu"]:
                                continue
                            name = _MEAL_PREFIX + recipe["name"]
                            available = _available_stock(user, orders, user_id, name)
                            if available:
                                possible.append((recipe_key, recipe, available))
                        slots = max(0, _MAX_ACTIVE - active_npc)
                        generated = 0
                        while slots and possible:
                            recipe_key, recipe, available = random.choice(possible)
                            quantity = random.randint(1, min(2, available))
                            meal_name = _MEAL_PREFIX + recipe["name"]
                            order = {
                                "id": _order_id(world_data, "W"),
                                "kind": "npc",
                                "status": "open",
                                "seller_id": user_id,
                                "buyer_id": None,
                                "buyer_name": random.choice(_NPC_NAMES),
                                "recipe_key": recipe_key,
                                "meal_name": meal_name,
                                "quantity": quantity,
                                "unit_price": int(data["menu"][recipe_key]),
                                "created_at": now,
                                "expires_at": now + _ORDER_LIFETIME,
                            }
                            orders.append(order)
                            generated += 1
                            slots -= 1
                            updated = []
                            for entry in possible:
                                remaining = entry[2] - (quantity if entry[0] == recipe_key else 0)
                                if remaining > 0:
                                    updated.append((entry[0], entry[1], remaining))
                            possible = updated
                        data["npc_refreshed_at"] = now
                        changed = True
                if changed:
                    await save()
                active = [
                    order for order in _orders(world_data)
                    if order.get("seller_id") == user_id
                    and order.get("status") in ("held", "open")
                ]
                if not active:
                    message = "📭 Belum ada pesanan aktif."
                    if not data["open"]:
                        message += " Warung sedang tutup; buka dengan `!warung open`."
                    await ctx.send(message)
                    return
                lines = []
                for order in active[:12]:
                    kind_label = "NPC" if order.get("kind") == "npc" else "Pemain"
                    buyer_name = order.get("buyer_name", "Pelanggan")
                    expiry = max(0, int((float(order.get("expires_at", 0)) - time.time()) / 60))
                    lines.append(
                        f"`{order['id']}` · {kind_label} **{buyer_name}** — "
                        f"{order['quantity']}× {order['meal_name'].replace(_MEAL_PREFIX, '')} · "
                        f"habis {expiry} mnt · `!warung {'serve' if order.get('kind') == 'npc' else 'fulfill'} {order['id']}`"
                    )
                await ctx.send(embed=_embed("🧾 Pesanan Warung", "\n".join(lines)))
                return

            if action in ("serve", "fulfill"):
                order_id = details.strip().split()[0] if details.strip() else ""
                order = next((entry for entry in _orders(world_data) if entry.get("id", "").casefold() == order_id.casefold()), None)
                expected_kind = "npc" if action == "serve" else "player"
                expected_status = "open" if expected_kind == "npc" else "held"
                if not order or order.get("kind") != expected_kind or order.get("status") != expected_status:
                    if changed:
                        await save()
                    await ctx.send(f"❌ ID pesanan {action} tidak aktif/valid. Lihat `!warung orders`.")
                    return
                if int(order.get("seller_id", -1)) != user_id:
                    if changed:
                        await save()
                    await ctx.send("⛔ Hanya pemilik warung penjual yang dapat menyelesaikan pesanan ini.")
                    return
                meal_name = order["meal_name"]
                quantity = int(order["quantity"])
                if _available_stock(user, _orders(world_data), user_id, meal_name, excluding=order["id"]) < quantity:
                    if changed:
                        await save()
                    await ctx.send("❌ Stok porsi tidak cukup untuk pesanan ini; tidak ada perubahan.")
                    return
                if expected_kind == "player":
                    buyer = get_user(int(order["buyer_id"]))
                    if len(_inventory(buyer)) + quantity > _MAX_INVENTORY:
                        if changed:
                            await save()
                        await ctx.send("🎒 Inventori pembeli penuh; pesanan tetap aktif dan escrow aman.")
                        return
                if not _remove_items(_inventory(user), meal_name, quantity):
                    if changed:
                        await save()
                    await ctx.send("❌ Stok berubah sebelum pesanan dapat diselesaikan; pesanan tetap aktif.")
                    return
                _trim_orders(_orders(world_data))
                unlocks = []
                if expected_kind == "npc":
                    total = int(order["unit_price"]) * quantity
                    tip = min(max(1, total // 20), 25 * quantity)
                    user["coins"] = _coins(user) + total + tip
                    order["status"] = "fulfilled"
                    order["payout"] = total + tip
                    unlocks += record_progress(user, "warung", "warung_serve", amount=quantity)
                    unlocks += record_progress(user, "warung", "warung_profit", amount=total + tip)
                    unlocks += record_progress(user, "warung", "warung_tip", amount=tip)
                else:
                    buyer = get_user(int(order["buyer_id"]))
                    _inventory(buyer).extend([meal_name] * quantity)
                    escrow = max(0, int(order.get("escrow", 0)))
                    payout = escrow * 9 // 10
                    user["coins"] = _coins(user) + payout
                    order["status"] = "fulfilled"
                    order["payout"] = payout
                    order["fee"] = escrow - payout
                    unlocks += record_progress(user, "warung", "warung_serve", amount=quantity)
                    unlocks += record_progress(user, "warung", "warung_profit", amount=payout)
                    unlocks += record_progress(buyer, "warung", "warung_player_order", amount=quantity)
                unlocks += record_progress(user, "warung", "warung_streak")
                data["reputation"] = _rep(data) + 1
                unlocks += record_progress(user, "warung", "warung_rating")
                notification = format_unlock_notification(unlocks)
                await save()
                if expected_kind == "npc":
                    await ctx.send(
                        f"✅ Pesanan **{order['id']}** disajikan! {quantity} porsi terjual "
                        f"seharga {total} + tip {tip} koin. Reputasi {_rep(data)} {_stars(_rep(data))}."
                        + (f"\n{notification}" if notification else "")
                    )
                else:
                    await ctx.send(
                        f"✅ Pesanan **{order['id']}** dipenuhi. {quantity} porsi dikirim; "
                        f"kamu menerima {payout} koin (biaya pasar {order['fee']})."
                        + (f"\n{notification}" if notification else "")
                    )
                return

            if action != "status":
                if changed:
                    await save()
                await ctx.send(
                    "❔ Pilihan: `create`, `status`, `open`, `close`, `orders`, `shop`, `buy`, "
                    "`list`, `recipes`, `stock`, `cook`, `menu`, `serve`, `fulfill`, `cancel`. "
                    "Contoh: `!warung cook nasgor_polos 2`."
                )
                return

            orders = _orders(world_data)
            active_count = sum(
                1 for order in orders
                if order.get("seller_id") == user_id and order.get("status") in ("held", "open")
            )
            menu_lines = []
            for recipe_key in data["cooked"][:8]:
                recipe = WARUNG_RECIPES.get(recipe_key)
                if recipe and recipe_key in data["menu"]:
                    stock = _available_stock(user, orders, user_id, _MEAL_PREFIX + recipe["name"])
                    menu_lines.append(f"• {recipe['name']} · {int(data['menu'][recipe_key])} koin · stok {stock}")
            if changed:
                await save()
            embed = _embed(
                f"🏮 {data['name']}",
                f"Status: {'🟢 BUKA' if data['open'] else '🔴 TUTUP'}\n"
                f"Reputasi: **{_rep(data)}** {_stars(_rep(data))} · Level: **{1 + _rep(data) // 5}**\n"
                f"Pesanan aktif: **{active_count}/{_MAX_ACTIVE}**\n\n"
                + ("**Menu**\n" + "\n".join(menu_lines) if menu_lines else "Menu belum tersedia.")
                + "\n\n`!warung open/close` · `!warung menu` · `!warung orders`",
            )
            await ctx.send(embed=embed)

    async def order(ctx, seller: discord.Member, recipe_key: str, quantity: int = 1):
        buyer_id = _user_id(ctx)
        seller_id = int(seller.id)
        if getattr(seller, "bot", False) or seller_id == buyer_id:
            await ctx.send("❌ Pesanan harus ditujukan kepada pemain lain, bukan dirimu atau bot.")
            return
        if quantity < 1 or quantity > _MAX_QUANTITY:
            await ctx.send("❌ Kuantitas pesanan harus 1–20. Contoh: `!order @seller nasgor_polos 2`.")
            return
        key, recipe = _recipe_by_key(recipe_key)
        if not recipe:
            await ctx.send("❌ Resep tidak ditemukan. Gunakan key yang tercantum pada menu warung.")
            return
        async with _warung_lock:
            changed = expire_orders(time.time())
            seller_user = get_user(seller_id)
            seller_data = _warung(seller_user)
            buyer = get_user(buyer_id)
            if not seller_data["name"] or not seller_data["open"]:
                if changed:
                    await save()
                await ctx.send("🔴 Warung pemain tersebut belum dibuat atau sedang tutup.")
                return
            if key not in seller_data["menu"]:
                if changed:
                    await save()
                await ctx.send("📜 Resep itu tidak tersedia di menu penjual. Lihat `!warung menu`.")
                return
            entries = _orders(world_data)
            if _active_pair_count(entries, buyer_id, seller_id) >= _MAX_ACTIVE:
                if changed:
                    await save()
                await ctx.send("📦 Batas 3 pesanan aktif untuk pasangan pembeli/penjual tercapai.")
                return
            meal_name = _MEAL_PREFIX + recipe["name"]
            if _available_stock(seller_user, entries, seller_id, meal_name) < quantity:
                if changed:
                    await save()
                await ctx.send("🍽️ Stok menu tidak cukup (termasuk porsi yang sudah dipesan); tidak ada koin ditahan.")
                return
            unit_price = int(seller_data["menu"][key])
            total = unit_price * quantity
            if _coins(buyer) < total:
                if changed:
                    await save()
                await ctx.send(f"💰 Pesanan perlu {total} koin; saldo { _coins(buyer) }. Tidak ada perubahan.")
                return
            buyer["coins"] = _coins(buyer) - total
            entry = {
                "id": _order_id(world_data, "P"),
                "kind": "player",
                "status": "held",
                "seller_id": seller_id,
                "seller_name": str(getattr(seller, "display_name", getattr(seller, "name", seller_id)))[:80],
                "buyer_id": buyer_id,
                "buyer_name": str(getattr(ctx.author, "display_name", getattr(ctx.author, "name", buyer_id)))[:80],
                "recipe_key": key,
                "meal_name": meal_name,
                "quantity": quantity,
                "unit_price": unit_price,
                "escrow": total,
                "created_at": time.time(),
                "expires_at": time.time() + _ORDER_LIFETIME,
            }
            entries.append(entry)
            _trim_orders(entries)
            await save()
            await ctx.send(
                f"🧾 Pesanan **{entry['id']}** dibuat untuk {quantity}× **{recipe['name']}**. "
                f"**{total} koin** ditahan; penjual harus memakai `!warung fulfill {entry['id']}` "
                f"dalam 20 menit."
            )

    async def eat(ctx, *, food_name: str):
        user_id = _user_id(ctx)
        user = get_user(user_id)
        requested = (food_name or "").strip()
        if not requested:
            await ctx.send("Format: `!eat Nasgor Polos` — nama harus tepat seperti hidangan warung.")
            return
        meal_name = _MEAL_PREFIX + requested
        async with _warung_lock:
            changed = expire_orders(time.time())
            inventory = _inventory(user)
            meal = next((item for item in inventory if isinstance(item, str) and _key(item) == _key(meal_name)), None)
            if meal is None:
                if changed:
                    await save()
                await ctx.send(f"🍽️ `{meal_name}` tidak ada di inventori. Makanan warung harus memiliki nama tepat.")
                return
            _, recipe = _recipe_by_key(requested)
            if recipe is None or _key(recipe["name"]) != _key(requested):
                if changed:
                    await save()
                await ctx.send("❓ Efek hidangan tidak dikenali; makanan tetap utuh.")
                return
            effects = recipe["effects"]
            recoveries = []
            effect_applied = False
            for aliases, amount, label in (
                (("energy", "stamina", "energi"), int(effects.get("energy", 0)), "energi"),
                (("hp", "health", "health_points"), int(effects.get("hp", 0)), "HP"),
            ):
                target_state = user
                if label == "energi":
                    target_state = user.get("lifestyle_gym")
                    if not isinstance(target_state, dict):
                        target_state = user.setdefault(
                            "lifestyle_gym",
                            {"energy": 0, "cooldown_until": 0, "rested_until": 0}
                        )
                    current_key = "energy"
                else:
                    current_key = next((name for name in aliases if name in user), None)
                if current_key is None or amount <= 0:
                    continue
                try:
                    current = max(0, int(target_state[current_key]))
                except (TypeError, ValueError):
                    continue
                if label == "energi":
                    maximum = 100
                else:
                    max_key = next((name for name in (f"max_{current_key}", "max_hp", "max_health") if name in target_state), None)
                    try:
                        maximum = int(target_state[max_key]) if max_key else 100
                    except (TypeError, ValueError):
                        maximum = current + amount
                restored = min(amount, max(0, maximum - current))
                if restored:
                    target_state[current_key] = current + restored
                    recoveries.append(f"+{restored} {label}")
                    effect_applied = True
            buff = effects.get("buff")
            buff_text = ""
            if isinstance(buff, dict):
                buffs = user.get("buffs")
                if not isinstance(buffs, dict):
                    buffs = {}
                    user["buffs"] = buffs
                existing = buffs.get(buff["key"])
                try:
                    expiry = float(existing.get("expires_at", 0)) if isinstance(existing, dict) else float(existing or 0)
                except (TypeError, ValueError):
                    expiry = 0
                if expiry <= time.time():
                    buffs[buff["key"]] = {
                        "amount": int(buff["amount"]),
                        "stat": buff.get("stat", "damage_pct"),
                        "expires_at": time.time() + min(1200, int(buff["duration"])),
                        "label": buff["label"],
                    }
                    effect_applied = True
                    stat_label = {
                        "damage_pct": "damage",
                        "element_pct": "damage elemen",
                        "damage_reduction_pct": "pertahanan",
                    }.get(buff.get("stat"), "bonus")
                    buff_text = f"{buff['label']} +{buff['amount']}% {stat_label} (maks. 20 menit)"
            if not effect_applied:
                if changed:
                    await save()
                await ctx.send("😋 Efek tidak dapat diterapkan (HP/energi penuh atau buff aktif); makanan tidak dikonsumsi.")
                return
            inventory.remove(meal)
            await save()
            effect_lines = recoveries + ([buff_text] if buff_text else [])
            await ctx.send(
                f"🍽️ Kamu menyantap **{recipe['name']}**. Efek: **{', '.join(effect_lines)}**. "
                "Buff sejenis tidak menumpuk."
            )

    def _quantity(value):
        try:
            amount = int(value)
        except (TypeError, ValueError):
            return None
        return amount if 1 <= amount <= _MAX_QUANTITY else None

    def _positive_int(value):
        try:
            amount = int(value)
        except (TypeError, ValueError):
            return None
        return amount if amount > 0 else None

    registrations = (
        ("warung", warung, "Kelola warung, stok, menu, dan pesanan."),
        ("order", order, "Pesan hidangan dari warung pemain lain."),
        ("eat", eat, "Santap hidangan warung dari inventori."),
    )
    for name, callback, help_text in registrations:
        if bot.get_command(name) is None:
            bot.add_command(commands.Command(callback, name=name, help=help_text))
