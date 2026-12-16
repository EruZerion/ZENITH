"""Persistent achievement definitions and progress helpers for Zenith gameplay."""


GAME_SYSTEMS = {
    "monster_hunter": {
        "title": "Monster Hunter",
        "icon": "🐉",
        "events": (
            ("hunt_success", "Successful Hunts"),
            ("deviant_success", "Deviant Contracts"),
            ("party_hunt_success", "Party Victories"),
            ("equipment_craft", "Equipment Crafted"),
            ("weapon_upgrade", "Weapon Upgrades"),
            ("armor_upgrade", "Armor Upgrades"),
            ("meal_use", "Felyne Meals"),
            ("potion_use", "Healing Items Used"),
            ("crown_silver", "Silver Crowns"),
            ("crown_gold", "Gold Crowns"),
        ),
    },
    "exploration": {
        "title": "Exploration",
        "icon": "🗺️",
        "events": tuple((key, label) for key, label in (
            ("explore_success", "Expeditions"),
            ("explore_boss", "Dungeon Bosses"),
            ("explore_relic", "Relics Found"),
            ("explore_depth", "Dungeon Depth"),
            ("explore_treasure", "Treasure Finds"),
            ("explore_survival", "Survived Runs"),
            ("explore_secret", "Secret Rooms"),
            ("explore_elite", "Elite Encounters"),
            ("explore_reward", "Dungeon Rewards"),
            ("explore_streak", "Exploration Streak"),
        )),
    },
    "mining_crafting": {
        "title": "Mining & Crafting",
        "icon": "⛏️",
        "events": tuple((key, label) for key, label in (
            ("mine_success", "Mining Trips"),
            ("ore_found", "Ore Collected"),
            ("craft_item", "Items Crafted"),
            ("craft_rare", "Rare Crafts"),
            ("shop_buy", "Market Purchases"),
            ("coins_earned", "Coins Earned"),
            ("market_sale", "Market Sales"),
            ("recipe_discover", "Recipes Used"),
            ("craft_material", "Materials Gathered"),
            ("economy_streak", "Daily Economy Actions"),
        )),
    },
    "cards_gacha": {
        "title": "Cards & Gacha",
        "icon": "🎴",
        "events": tuple((key, label) for key, label in (
            ("card_draw", "Cards Drawn"),
            ("rare_card", "Rare Cards Found"),
            ("unique_card", "Unique Cards Collected"),
            ("binder_complete", "Binder Milestones"),
            ("gacha_roll", "Gacha Rolls"),
            ("gacha_rare", "Rare Gacha Rewards"),
            ("card_trade", "Card Trades"),
            ("collection_streak", "Collection Days"),
            ("card_duplicate", "Duplicate Cards"),
            ("card_set", "Card Sets Completed"),
        )),
    },
    "pets_expedition": {
        "title": "Pets & Expedition",
        "icon": "🐾",
        "events": tuple((key, label) for key, label in (
            ("pet_adopt", "Pets Adopted"),
            ("pet_feed", "Feedings"),
            ("pet_arena_win", "Pet Arena Wins"),
            ("expedition_claim", "Expeditions Claimed"),
            ("dispatch", "Pets Dispatched"),
            ("pet_groom", "Grooming Sessions"),
            ("pet_play", "Play Sessions"),
            ("pet_level", "Pet Levels"),
            ("pet_loot", "Expedition Finds"),
            ("pet_bond", "Bond Milestones"),
        )),
    },
    "casino": {
        "title": "Casino",
        "icon": "🎰",
        "events": tuple((key, label) for key, label in (
            ("casino_play", "Casino Games"),
            ("casino_win", "Casino Wins"),
            ("casino_big_win", "Big Wins"),
            ("slot_win", "Slot Wins"),
            ("minesweeper_win", "Minesweeper Wins"),
            ("vault_hack", "Vaults Cracked"),
            ("coinflip_win", "Coinflip Wins"),
            ("casino_streak", "Winning Streak"),
            ("casino_jackpot", "Jackpots"),
            ("casino_profit", "Net Profit Milestones"),
        )),
    },
    "pvp_king": {
        "title": "PvP & King",
        "icon": "⚔️",
        "events": tuple((key, label) for key, label in (
            ("duel_win", "Duels Won"),
            ("duel_play", "Duels Fought"),
            ("king_coup", "Successful Coup"),
            ("king_duel_win", "King Duels Won"),
            ("king_defense", "Throne Defenses"),
            ("pvp_streak", "PvP Win Streak"),
            ("rps_win", "RPS Wins"),
            ("pet_pvp_win", "Pet PvP Wins"),
            ("king_tenure", "Throne Tenure"),
            ("pvp_sportsmanship", "Fair Duels"),
        )),
    },
    "drag_racing": {
        "title": "Drag Racing",
        "icon": "🏎️",
        "events": tuple((key, label) for key, label in (
            ("race_finish", "Races Finished"),
            ("race_win", "Races Won"),
            ("race_clean", "Clean Races"),
            ("race_bot_win", "Bot Races Won"),
            ("race_player_win", "Player Races Won"),
            ("race_streak", "Race Win Streak"),
            ("race_bet_profit", "Race Betting Profit"),
            ("race_challenge", "Rival Challenges"),
            ("race_comeback", "Comeback Wins"),
            ("race_podium", "Podium Finishes"),
        )),
    },
    "billiards": {
        "title": "Billiards",
        "icon": "🎱",
        "events": tuple((key, label) for key, label in (
            ("billiard_play", "Games Played"),
            ("billiard_win", "Games Won"),
            ("billiard_trick", "Trick Shots"),
            ("billiard_bank", "Bank Shots"),
            ("billiard_break", "Break Shots"),
            ("billiard_streak", "Win Streak"),
            ("billiard_reward", "Rewards Earned"),
            ("billiard_challenge", "Challenges"),
            ("billiard_comeback", "Comeback Games"),
            ("billiard_clean", "Clean Games"),
        )),
    },
    "warung": {
        "title": "Warung",
        "icon": "🍜",
        "events": tuple((key, label) for key, label in (
            ("warung_create", "Warungs Opened"),
            ("warung_cook", "Dishes Cooked"),
            ("warung_serve", "Orders Served"),
            ("warung_profit", "Profit Milestones"),
            ("warung_player_order", "Player Orders"),
            ("warung_recipe", "Recipes Cooked"),
            ("warung_rating", "Reputation Milestones"),
            ("warung_stock", "Stocked Ingredients"),
            ("warung_tip", "Tips Earned"),
            ("warung_streak", "Service Streak"),
        )),
    },
    "cafe": {
        "title": "Cafe",
        "icon": "☕",
        "events": tuple((key, label) for key, label in (
            ("cafe_discovery", "Recipes Discovered"),
            ("cafe_open", "Cafe Sessions"),
            ("cafe_order", "Orders Received"),
            ("cafe_serve", "Orders Served"),
            ("cafe_profit", "Cafe Profit"),
            ("cafe_menu", "Menu Items"),
            ("cafe_reputation", "Reputation Milestones"),
            ("cafe_player_order", "Player Customers"),
            ("cafe_experiment", "Recipe Experiments"),
            ("cafe_streak", "Service Streak"),
        )),
    },
    "garage": {
        "title": "Garage",
        "icon": "🚘",
        "events": tuple((key, label) for key, label in (
            ("garage_buy", "Vehicles Purchased"),
            ("garage_maintenance", "Maintenance Jobs"),
            ("garage_mod", "Vehicle Mods"),
            ("garage_drive", "Drives Completed"),
            ("garage_condition", "Condition Milestones"),
            ("garage_dynotest", "Dyno Tests"),
            ("garage_collection", "Vehicles Owned"),
            ("garage_repair", "Repairs Completed"),
            ("garage_tuning", "Tuning Sessions"),
            ("garage_streak", "Garage Days"),
        )),
    },
    "pc_building": {
        "title": "PC Building",
        "icon": "🖥️",
        "events": tuple((key, label) for key, label in (
            ("pc_build", "PC Builds"),
            ("pc_stress_test", "Stress Tests"),
            ("pc_benchmark", "Benchmarks"),
            ("pc_upgrade", "PC Upgrades"),
            ("pc_balanced", "Balanced Builds"),
            ("pc_cool", "Cool Stress Tests"),
            ("pc_budget", "Budget Builds"),
            ("pc_performance", "Performance Milestones"),
            ("pc_repair", "PC Repairs"),
            ("pc_streak", "Builder Sessions"),
        )),
    },
    "fish_farm": {
        "title": "Fish Farm",
        "icon": "🐟",
        "events": tuple((key, label) for key, label in (
            ("fishfarm_harvest", "Harvests"),
            ("fishfarm_care", "Care Actions"),
            ("fishfarm_quality", "Water Quality Milestones"),
            ("fishfarm_dispatch", "Pet Dispatches"),
            ("fishfarm_sale", "Fish Sales"),
            ("fishfarm_feed", "Feedings"),
            ("fishfarm_clean", "Filter Cleanings"),
            ("fishfarm_growth", "Growth Milestones"),
            ("fishfarm_yield", "Harvest Yield"),
            ("fishfarm_streak", "Farm Days"),
        )),
    },
    "gym": {
        "title": "Gym",
        "icon": "🏋️",
        "events": tuple((key, label) for key, label in (
            ("gym_workout", "Workouts"),
            ("gym_streak", "Workout Streak"),
            ("gym_energy", "Energy Restored"),
            ("gym_session", "Training Sessions"),
            ("gym_recovery", "Recovery Sessions"),
            ("gym_milestone", "Fitness Milestones"),
            ("gym_daily", "Training Days"),
            ("gym_challenge", "Challenges Completed"),
            ("gym_perfect", "Perfect Sessions"),
            ("gym_rest", "Rest Sessions"),
        )),
    },
    "workbench": {
        "title": "Workbench",
        "icon": "🛠️",
        "events": tuple((key, label) for key, label in (
            ("workbench_repair", "Repairs"),
            ("workbench_polish", "Polish Jobs"),
            ("workbench_bonus_sale", "Value Upgrades"),
            ("workbench_craft", "Workbench Crafts"),
            ("workbench_precision", "Precision Jobs"),
            ("workbench_material", "Materials Used"),
            ("workbench_repair_streak", "Repair Streak"),
            ("workbench_sale", "Polished Sales"),
            ("workbench_mastery", "Mastery Milestones"),
            ("workbench_sessions", "Workshop Sessions"),
        )),
    },
    "sysadmin": {
        "title": "Sysadmin",
        "icon": "🖥️",
        "events": tuple((key, label) for key, label in (
            ("sysadmin_resolve", "Incidents Resolved"),
            ("sysadmin_streak", "Resolution Streak"),
            ("sysadmin_alert_resolve", "Alerts Resolved"),
            ("sysadmin_uptime", "Uptime Milestones"),
            ("sysadmin_security", "Security Incidents"),
            ("sysadmin_recovery", "Recoveries"),
            ("sysadmin_no_hint", "No-Hint Resolutions"),
            ("sysadmin_fast", "Fast Resolutions"),
            ("sysadmin_maintenance", "Maintenance Tasks"),
            ("sysadmin_perfect", "Perfect Resolutions"),
        )),
    },
    "booth_auction": {
        "title": "Booth & Auction",
        "icon": "🏪",
        "events": tuple((key, label) for key, label in (
            ("booth_setup", "Booths Set Up"),
            ("booth_sale", "Booth Sales"),
            ("auction_win", "Auctions Won"),
            ("auction_bid", "Bids Placed"),
            ("booth_auction", "Auctions Hosted"),
            ("booth_listing", "Listings Created"),
            ("booth_profit", "Market Profit"),
            ("booth_item", "Rare Items Sold"),
            ("auction_compete", "Competitive Auctions"),
            ("booth_streak", "Market Sessions"),
        )),
    },
}

_ACHIEVEMENT_EVENTS = {
    "monster_hunter": ("hunt_success", "deviant_success", "party_hunt_success", "equipment_craft", "weapon_upgrade", "armor_upgrade", "meal_use", "potion_use", "crown_silver", "crown_gold"),
    "exploration": ("explore_success", "explore_boss", "explore_depth", "explore_treasure", "explore_survival", "explore_reward"),
    "mining_crafting": ("mine_success", "ore_found", "craft_item", "shop_buy", "coins_earned", "market_sale", "recipe_discover"),
    "cards_gacha": ("card_draw", "rare_card", "unique_card", "gacha_roll", "gacha_rare", "card_duplicate", "collection_streak"),
    "pets_expedition": ("pet_adopt", "pet_feed", "pet_arena_win", "expedition_claim", "dispatch", "pet_groom", "pet_play", "pet_level", "pet_loot", "pet_bond"),
    "casino": ("casino_play", "casino_win", "casino_big_win", "slot_win", "minesweeper_win", "vault_hack", "coinflip_win", "casino_streak", "casino_jackpot", "casino_profit"),
    "pvp_king": ("duel_win", "duel_play", "king_coup", "king_duel_win", "king_defense", "pvp_streak", "rps_win", "pet_pvp_win", "king_tenure", "pvp_sportsmanship"),
    "drag_racing": ("race_finish", "race_win", "race_bot_win", "race_player_win", "race_streak", "race_bet_profit", "race_challenge", "race_podium"),
    "billiards": ("billiard_play", "billiard_win", "billiard_trick", "billiard_bank", "billiard_break", "billiard_streak", "billiard_reward", "billiard_clean"),
    "warung": ("warung_create", "warung_cook", "warung_serve", "warung_profit", "warung_player_order", "warung_recipe", "warung_rating", "warung_stock", "warung_tip", "warung_streak"),
    "cafe": ("cafe_discovery", "cafe_open", "cafe_order", "cafe_serve", "cafe_profit", "cafe_menu", "cafe_reputation", "cafe_player_order", "cafe_experiment"),
    "garage": ("garage_buy", "garage_maintenance", "garage_mod", "garage_drive", "garage_condition", "garage_dynotest", "garage_repair"),
    "pc_building": ("pc_build", "pc_stress_test", "pc_cool"),
    "fish_farm": ("fishfarm_harvest", "fishfarm_care", "fishfarm_quality", "fishfarm_dispatch", "fishfarm_sale", "fishfarm_feed", "fishfarm_clean"),
    "gym": ("gym_workout", "gym_energy"),
    "workbench": ("workbench_repair", "workbench_polish", "workbench_bonus_sale"),
    "sysadmin": ("sysadmin_resolve", "sysadmin_streak", "sysadmin_recovery", "sysadmin_perfect", "sysadmin_no_hint"),
    "booth_auction": ("booth_listing", "booth_sale", "auction_win", "auction_bid", "booth_profit", "auction_compete"),
}


def _milestone_thresholds(count):
    if count == 1:
        return (1,)
    return tuple(
        max(1, round(1 + 149 * ((index / (count - 1)) ** 1.45)))
        for index in range(count)
    )


def iter_achievements(game=None):
    """Yield stable achievement definitions, optionally for one gameplay system."""
    games = (game,) if game else GAME_SYSTEMS
    for game_key in games:
        system = GAME_SYSTEMS[game_key]
        event_labels = dict(system["events"])
        event_keys = _ACHIEVEMENT_EVENTS[game_key]
        base_count, extra_count = divmod(50, len(event_keys))
        for event_index, event_key in enumerate(event_keys):
            event_label = event_labels[event_key]
            achievement_count = base_count + (1 if event_index < extra_count else 0)
            for tier, threshold in enumerate(_milestone_thresholds(achievement_count), start=1):
                achievement_id = f"{game_key}:{event_key}:{tier}"
                points = 1 + round(4 * (tier - 1) / max(1, achievement_count - 1))
                yield {
                    "id": achievement_id,
                    "game": game_key,
                    "event": event_key,
                    "event_label": event_label,
                    "tier": tier,
                    "threshold": threshold,
                    "points": points,
                    "name": f"{system['icon']} {event_label} · Milestone {tier:02}",
                    "description": f"Reach {threshold} {event_label.lower()}.",
                }


ACHIEVEMENTS_BY_ID = {entry["id"]: entry for entry in iter_achievements()}


def _achievement_state(pdata):
    state = pdata.setdefault("achievements", {})
    if not isinstance(state, dict):
        state = {}
        pdata["achievements"] = state
    progress = state.setdefault("progress", {})
    unlocked = state.setdefault("unlocked", [])
    if not isinstance(progress, dict):
        progress = {}
        state["progress"] = progress
    if not isinstance(unlocked, list):
        unlocked = []
        state["unlocked"] = unlocked
    return state, progress, unlocked


def record_progress(pdata, game, event, amount=1):
    """Increment a valid achievement counter and return newly unlocked definitions."""
    if game not in GAME_SYSTEMS:
        raise ValueError(f"Unknown achievement game: {game}")
    valid_events = {event_key for event_key, _ in GAME_SYSTEMS[game]["events"]}
    if event not in valid_events:
        raise ValueError(f"Unknown event {event!r} for achievement game {game!r}")
    try:
        amount = int(amount)
    except (TypeError, ValueError) as exc:
        raise ValueError("Achievement progress amount must be a positive integer.") from exc
    if amount <= 0:
        raise ValueError("Achievement progress amount must be a positive integer.")

    _, progress, unlocked = _achievement_state(pdata)
    current = max(0, int(progress.get(game, {}).get(event, 0)))
    current = min(1_000_000, current + amount)
    progress.setdefault(game, {})[event] = current
    newly_unlocked = []
    for entry in iter_achievements(game):
        if entry["event"] == event and current >= entry["threshold"] and entry["id"] not in unlocked:
            unlocked.append(entry["id"])
            newly_unlocked.append(entry)
    return newly_unlocked


def unlocked_count(pdata, game=None):
    _, _, unlocked = _achievement_state(pdata)
    return sum(
        1 for achievement_id in unlocked
        if achievement_id in ACHIEVEMENTS_BY_ID
        and (game is None or ACHIEVEMENTS_BY_ID[achievement_id]["game"] == game)
    )


def achievement_points(pdata, game=None):
    _, _, unlocked = _achievement_state(pdata)
    return sum(
        ACHIEVEMENTS_BY_ID[achievement_id]["points"]
        for achievement_id in unlocked
        if achievement_id in ACHIEVEMENTS_BY_ID
        and (game is None or ACHIEVEMENTS_BY_ID[achievement_id]["game"] == game)
    )


def format_unlock_notification(unlocked, limit=5):
    if not unlocked:
        return ""
    shown = unlocked[:limit]
    lines = [f"🏆 **Achievement Unlocked!** {entry['name']} (+{entry['points']} AP)" for entry in shown]
    remaining = len(unlocked) - len(shown)
    if remaining:
        lines.append(f"…dan **{remaining}** achievement lain terbuka.")
    return "\n".join(lines)
