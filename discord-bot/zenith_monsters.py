"""Mainline large-monster names and original Zenith RPG balance data."""

import hashlib


# Names and taxonomy only; combat values are generated for Zenith rather than copied.
ROSTER_SOURCE = "https://monsterhunterwiki.org/wiki/Monster_List"
MONSTER_RECORDS = (
    ('Chatacabra', 'Amphibian', 'MHWilds'),
    ('Tetranadon', 'Amphibian', 'MHRise'),
    ('Tetsucabra', 'Amphibian', 'MH4'),
    ('Berserk Tetsucabra', 'Amphibian', 'MH4U'),
    ('Drilltusk Tetsucabra', 'Amphibian', 'MHGen'),
    ('Zamtrios', 'Amphibian', 'MH4'),
    ('Tigerstripe Zamtrios', 'Amphibian', 'MH4U'),
    ('Aknosom', 'Bird Wyvern', 'MHRise'),
    ('Gendrome', 'Bird Wyvern', 'MH1'),
    ('Giadrome', 'Bird Wyvern', 'MHF2'),
    ('Great Baggi', 'Bird Wyvern', 'MH3'),
    ('Great Izuchi', 'Bird Wyvern', 'MHRise'),
    ('Great Jaggi', 'Bird Wyvern', 'MH3'),
    ('Great Maccao', 'Bird Wyvern', 'MHGen'),
    ('Great Wroggi', 'Bird Wyvern', 'MHP3'),
    ('Gypceros', 'Bird Wyvern', 'MH1'),
    ('Purple Gypceros', 'Bird Wyvern', 'MHG'),
    ('Iodrome', 'Bird Wyvern', 'MH1'),
    ('Kulu-Ya-Ku', 'Bird Wyvern', 'MHWorld'),
    ('Malfestio', 'Bird Wyvern', 'MHGen'),
    ('Nightcloak Malfestio', 'Bird Wyvern', 'MHGU'),
    ('Pukei-Pukei', 'Bird Wyvern', 'MHWorld'),
    ('Coral Pukei-Pukei', 'Bird Wyvern', 'MHWI'),
    ('Qurupeco', 'Bird Wyvern', 'MH3'),
    ('Crimson Qurupeco', 'Bird Wyvern', 'MHP3'),
    ('Tzitzi-Ya-Ku', 'Bird Wyvern', 'MHWorld'),
    ('Velocidrome', 'Bird Wyvern', 'MH1'),
    ('Yian Garuga', 'Bird Wyvern', 'MHF1'),
    ('Scarred Yian Garuga', 'Bird Wyvern', 'MHWI'),
    ('Deadeye Yian Garuga', 'Bird Wyvern', 'MHGen'),
    ('Yian Kut-Ku', 'Bird Wyvern', 'MH1'),
    ('Blue Yian Kut-Ku', 'Bird Wyvern', 'MHG'),
    ('Anjanath', 'Brute Wyvern', 'MHWorld'),
    ('Fulgur Anjanath', 'Brute Wyvern', 'MHWI'),
    ('Banbaro', 'Brute Wyvern', 'MHWI'),
    ('Barroth', 'Brute Wyvern', 'MH3'),
    ('Jade Barroth', 'Brute Wyvern', 'MHP3'),
    ('Brachydios', 'Brute Wyvern', 'MH3U'),
    ('Raging Brachydios', 'Brute Wyvern', 'MH4U'),
    ('Deviljho', 'Brute Wyvern', 'MH3'),
    ('Savage Deviljho', 'Brute Wyvern', 'MH3U'),
    ('Duramboros', 'Brute Wyvern', 'MHP3'),
    ('Rust Duramboros', 'Brute Wyvern', 'MH3U'),
    ('Glavenus', 'Brute Wyvern', 'MHGen'),
    ('Acidic Glavenus', 'Brute Wyvern', 'MHWI'),
    ('Hellblade Glavenus', 'Brute Wyvern', 'MHGen'),
    ('Quematrice', 'Brute Wyvern', 'MHWilds'),
    ('Radobaan', 'Brute Wyvern', 'MHWorld'),
    ('Rompopolo', 'Brute Wyvern', 'MHWilds'),
    ('Uragaan', 'Brute Wyvern', 'MH3'),
    ('Steel Uragaan', 'Brute Wyvern', 'MHP3'),
    ('Crystalbeard Uragaan', 'Brute Wyvern', 'MHGen'),
    ('Daimyo Hermitaur', 'Carapaceon', 'MH2'),
    ('Plum Daimyo Hermitaur', 'Carapaceon', 'MHFU'),
    ('Stonefist Hermitaur', 'Carapaceon', 'MHGen'),
    ('Shen Gaoren', 'Carapaceon', 'MH2'),
    ('Shogun Ceanataur', 'Carapaceon', 'MH2'),
    ('Terra Shogun Ceanataur', 'Carapaceon', 'MHFU'),
    ('Rustrazor Ceanataur', 'Carapaceon', 'MHGU'),
    ('Nu Udra', 'Cephalopod', 'MHWilds'),
    ('Xu Wu', 'Cephalopod', 'MHWilds'),
    ('Guardian Arkveld', 'Construct', 'MHWilds'),
    ('Guardian Doshaguma', 'Construct', 'MHWilds'),
    ('Guardian Ebony Odogaron', 'Construct', 'MHWilds'),
    ('Guardian Fulgur Anjanath', 'Construct', 'MHWilds'),
    ('Guardian Rathalos', 'Construct', 'MHWilds'),
    ('Zoh Shia', 'Construct', 'MHWilds'),
    ('Gore Magala', 'Demi Elder', 'MH4'),
    ('Alatreon', 'Elder Dragon', 'MH3'),
    ('Amatsu', 'Elder Dragon', 'MHP3'),
    ('Ceadeus', 'Elder Dragon', 'MH3'),
    ('Goldbeard Ceadeus', 'Elder Dragon', 'MH3U'),
    ('Chameleos', 'Elder Dragon', 'MH2'),
    ('Risen Chameleos', 'Elder Dragon', 'MHRS'),
    ("Dah'ren Mohran", 'Elder Dragon', 'MH4'),
    ('Dalamadur', 'Elder Dragon', 'MH4'),
    ('Shah Dalamadur', 'Elder Dragon', 'MH4U'),
    ('Dire Miralis', 'Elder Dragon', 'MH3U'),
    ('Fatalis', 'Elder Dragon', 'MH1'),
    ('Crimson Fatalis', 'Elder Dragon', 'MHG'),
    ('Old Fatalis', 'Elder Dragon', 'MH2'),
    ('Gaismagorm', 'Elder Dragon', 'MHRS'),
    ('Gogmazios', 'Elder Dragon', 'MH4U'),
    ('Jhen Mohran', 'Elder Dragon', 'MH3'),
    ('Hallowed Jhen Mohran', 'Elder Dragon', 'MH3U'),
    ('Kirin', 'Elder Dragon', 'MH1'),
    ('Oroshi Kirin', 'Elder Dragon', 'MH4'),
    ('Kulve Taroth', 'Elder Dragon', 'MHWorld'),
    ('Kushala Daora', 'Elder Dragon', 'MH2'),
    ('Risen Kushala Daora', 'Elder Dragon', 'MHRS'),
    ('Rusted Kushala Daora', 'Elder Dragon', 'MH2'),
    ('Lao-Shan Lung', 'Elder Dragon', 'MH1'),
    ('Ashen Lao-Shan Lung', 'Elder Dragon', 'MHG'),
    ('Lunastra', 'Elder Dragon', 'MH2'),
    ('Malzeno', 'Elder Dragon', 'MHRS'),
    ('Primordial Malzeno', 'Elder Dragon', 'MHRS'),
    ('Nakarkos', 'Elder Dragon', 'MHGen'),
    ('Namielle', 'Elder Dragon', 'MHWI'),
    ('Nergigante', 'Elder Dragon', 'MHWorld'),
    ('Ruiner Nergigante', 'Elder Dragon', 'MHWI'),
    ("Safi'jiiva", 'Elder Dragon', 'MHWI'),
    ('Shagaru Magala', 'Elder Dragon', 'MH4'),
    ('Risen Shagaru Magala', 'Elder Dragon', 'MHRS'),
    ('Shara Ishvalda', 'Elder Dragon', 'MHWI'),
    ('Teostra', 'Elder Dragon', 'MH2'),
    ('Risen Teostra', 'Elder Dragon', 'MHRS'),
    ('Thunder Serpent Narwa', 'Elder Dragon', 'MHRise'),
    ('Narwa the Allmother', 'Elder Dragon', 'MHRise'),
    ('Vaal Hazak', 'Elder Dragon', 'MHWorld'),
    ('Blackveil Vaal Hazak', 'Elder Dragon', 'MHWI'),
    ('Valstrax', 'Elder Dragon', 'MHGU'),
    ('Crimson Glow Valstrax', 'Elder Dragon', 'MHRise'),
    ('Risen Crimson Glow Valstrax', 'Elder Dragon', 'MHRS'),
    ('Velkhana', 'Elder Dragon', 'MHWI'),
    ('Wind Serpent Ibushi', 'Elder Dragon', 'MHRise'),
    ("Xeno'jiiva", 'Elder Dragon', 'MHWorld'),
    ('Yama Tsukami', 'Elder Dragon', 'MH2'),
    ('Zorah Magdaros', 'Elder Dragon', 'MHWorld'),
    ('Ajarakan', 'Fanged Beast', 'MHWilds'),
    ('Arzuros', 'Fanged Beast', 'MHP3'),
    ('Apex Arzuros', 'Fanged Beast', 'MHRise'),
    ('Redhelm Arzuros', 'Fanged Beast', 'MHGen'),
    ('Bishaten', 'Fanged Beast', 'MHRise'),
    ('Blood Orange Bishaten', 'Fanged Beast', 'MHRS'),
    ('Blangonga', 'Fanged Beast', 'MH2'),
    ('Copper Blangonga', 'Fanged Beast', 'MHFU'),
    ('Bulldrome', 'Fanged Beast', 'MH2'),
    ('Congalala', 'Fanged Beast', 'MH2'),
    ('Emerald Congalala', 'Fanged Beast', 'MHFU'),
    ('Doshaguma', 'Fanged Beast', 'MHWilds'),
    ('Gammoth', 'Fanged Beast', 'MHGen'),
    ('Elderfrost Gammoth', 'Fanged Beast', 'MHGU'),
    ('Garangolm', 'Fanged Beast', 'MHRS'),
    ('Goss Harag', 'Fanged Beast', 'MHRise'),
    ('Kecha Wacha', 'Fanged Beast', 'MH4'),
    ('Ash Kecha Wacha', 'Fanged Beast', 'MH4U'),
    ('Lagombi', 'Fanged Beast', 'MHP3'),
    ('Snowbaron Lagombi', 'Fanged Beast', 'MHGen'),
    ('Rajang', 'Fanged Beast', 'MH2'),
    ('Furious Rajang', 'Fanged Beast', 'MHFU'),
    ('Volvidon', 'Fanged Beast', 'MHP3'),
    ('Dodogama', 'Fanged Wyvern', 'MHWorld'),
    ('Great Girros', 'Fanged Wyvern', 'MHWorld'),
    ('Great Jagras', 'Fanged Wyvern', 'MHWorld'),
    ('Lunagaron', 'Fanged Wyvern', 'MHRS'),
    ('Magnamalo', 'Fanged Wyvern', 'MHRise'),
    ('Scorned Magnamalo', 'Fanged Wyvern', 'MHRS'),
    ('Odogaron', 'Fanged Wyvern', 'MHWorld'),
    ('Ebony Odogaron', 'Fanged Wyvern', 'MHWI'),
    ('Tobi-Kadachi', 'Fanged Wyvern', 'MHWorld'),
    ('Viper Tobi-Kadachi', 'Fanged Wyvern', 'MHWI'),
    ('Zinogre', 'Fanged Wyvern', 'MHP3'),
    ('Apex Zinogre', 'Fanged Wyvern', 'MHRise'),
    ('Stygian Zinogre', 'Fanged Wyvern', 'MH3U'),
    ('Thunderlord Zinogre', 'Fanged Wyvern', 'MHGen'),
    ('Akantor', 'Flying Wyvern', 'MHF2'),
    ('Arkveld', 'Flying Wyvern', 'MHWilds'),
    ('Astalos', 'Flying Wyvern', 'MHGen'),
    ('Boltreaver Astalos', 'Flying Wyvern', 'MHGU'),
    ('Barioth', 'Flying Wyvern', 'MH3'),
    ('Frostfang Barioth', 'Flying Wyvern', 'MHWI'),
    ('Sand Barioth', 'Flying Wyvern', 'MHP3'),
    ('Basarios', 'Flying Wyvern', 'MH1'),
    ('Ruby Basarios', 'Flying Wyvern', 'MH4'),
    ('Bazelgeuse', 'Flying Wyvern', 'MHWorld'),
    ('Seething Bazelgeuse', 'Flying Wyvern', 'MHWI'),
    ('Diablos', 'Flying Wyvern', 'MH1'),
    ('Apex Diablos', 'Flying Wyvern', 'MHRise'),
    ('Black Diablos', 'Flying Wyvern', 'MHG'),
    ('Bloodbath Diablos', 'Flying Wyvern', 'MHGU'),
    ('Espinas', 'Flying Wyvern', 'MHFrontier'),
    ('Flaming Espinas', 'Flying Wyvern', 'MHFrontier'),
    ('Gigginox', 'Flying Wyvern', 'MH3'),
    ('Baleful Gigginox', 'Flying Wyvern', 'MHP3'),
    ('Gravios', 'Flying Wyvern', 'MH1'),
    ('Black Gravios', 'Flying Wyvern', 'MHG'),
    ('Khezu', 'Flying Wyvern', 'MH1'),
    ('Red Khezu', 'Flying Wyvern', 'MHG'),
    ('Legiana', 'Flying Wyvern', 'MHWorld'),
    ('Shrieking Legiana', 'Flying Wyvern', 'MHWI'),
    ('Monoblos', 'Flying Wyvern', 'MH1'),
    ('White Monoblos', 'Flying Wyvern', 'MHG'),
    ('Nargacuga', 'Flying Wyvern', 'MHFU'),
    ('Green Nargacuga', 'Flying Wyvern', 'MHP3'),
    ('Lucent Nargacuga', 'Flying Wyvern', 'MH3U'),
    ('Silverwind Nargacuga', 'Flying Wyvern', 'MHGen'),
    ('Paolumu', 'Flying Wyvern', 'MHWorld'),
    ('Nightshade Paolumu', 'Flying Wyvern', 'MHWI'),
    ('Rathalos', 'Flying Wyvern', 'MH1'),
    ('Azure Rathalos', 'Flying Wyvern', 'MHG'),
    ('Silver Rathalos', 'Flying Wyvern', 'MHG'),
    ('Dreadking Rathalos', 'Flying Wyvern', 'MHGen'),
    ('Apex Rathalos', 'Flying Wyvern', 'MHRise'),
    ('Rathian', 'Flying Wyvern', 'MH1'),
    ('Pink Rathian', 'Flying Wyvern', 'MHG'),
    ('Gold Rathian', 'Flying Wyvern', 'MHG'),
    ('Dreadqueen Rathian', 'Flying Wyvern', 'MHGen'),
    ('Apex Rathian', 'Flying Wyvern', 'MHRise'),
    ('Rey Dau', 'Flying Wyvern', 'MHWilds'),
    ('Seregios', 'Flying Wyvern', 'MH4U'),
    ('Tigrex', 'Flying Wyvern', 'MHF2'),
    ('Brute Tigrex', 'Flying Wyvern', 'MHP3'),
    ('Molten Tigrex', 'Flying Wyvern', 'MH4'),
    ('Grimclaw Tigrex', 'Flying Wyvern', 'MHGen'),
    ('Ukanlos', 'Flying Wyvern', 'MHFU'),
    ('Agnaktor', 'Leviathan', 'MH3'),
    ('Glacial Agnaktor', 'Leviathan', 'MHP3'),
    ('Almudron', 'Leviathan', 'MHRise'),
    ('Magma Almudron', 'Leviathan', 'MHRS'),
    ('Balahara', 'Leviathan', 'MHWilds'),
    ('Gobul', 'Leviathan', 'MH3'),
    ('Hirabami', 'Leviathan', 'MHWilds'),
    ('Jin Dahaad', 'Leviathan', 'MHWilds'),
    ('Lagiacrus', 'Leviathan', 'MH3'),
    ('Ivory Lagiacrus', 'Leviathan', 'MH3U'),
    ('Abyssal Lagiacrus', 'Leviathan', 'MH3U'),
    ('Mizutsune', 'Leviathan', 'MHGen'),
    ('Violet Mizutsune', 'Leviathan', 'MHRS'),
    ('Soulseer Mizutsune', 'Leviathan', 'MHGU'),
    ('Apex Mizutsune', 'Leviathan', 'MHRise'),
    ('Nibelsnarf', 'Leviathan', 'MHP3'),
    ('Royal Ludroth', 'Leviathan', 'MH3'),
    ('Purple Ludroth', 'Leviathan', 'MHP3'),
    ('Somnacanth', 'Leviathan', 'MHRise'),
    ('Aurora Somnacanth', 'Leviathan', 'MHRS'),
    ('Uth Duna', 'Leviathan', 'MHWilds'),
    ('King Shakalaka', 'Lynian', 'MH2'),
    ('Ahtal-Ka', 'Neopteron', 'MHGU'),
    ('Ahtal-Neset', 'Neopteron', 'MHGU'),
    ('Seltas', 'Neopteron', 'MH4'),
    ('Desert Seltas', 'Neopteron', 'MH4U'),
    ('Seltas Queen', 'Neopteron', 'MH4'),
    ('Desert Seltas Queen', 'Neopteron', 'MH4U'),
    ('Vespoid Queen', 'Neopteron', 'MHFU'),
    ('Beotodus', 'Piscine Wyvern', 'MHWI'),
    ('Cephadrome', 'Piscine Wyvern', 'MH1'),
    ('Jyuratodus', 'Piscine Wyvern', 'MHWorld'),
    ('Lavasioth', 'Piscine Wyvern', 'MHFrontier'),
    ('Plesioth', 'Piscine Wyvern', 'MH1'),
    ('Green Plesioth', 'Piscine Wyvern', 'MHG'),
    ('Najarala', 'Snake Wyvern', 'MH4'),
    ('Tidal Najarala', 'Snake Wyvern', 'MH4U'),
    ('Lala Barina', 'Temnoceran', 'MHWilds'),
    ('Nerscylla', 'Temnoceran', 'MH4'),
    ('Shrouded Nerscylla', 'Temnoceran', 'MH4U'),
    ('Rakna-Kadaki', 'Temnoceran', 'MHRise'),
    ('Pyre Rakna-Kadaki', 'Temnoceran', 'MHRS'),
    ('Chaotic Gore Magala', '???', 'MH4U'),
)

WEAPON_CLASSES = (
    "Great Sword",
    "Long Sword",
    "Sword & Shield",
    "Dual Blades",
    "Hammer",
    "Hunting Horn",
    "Lance",
    "Gunlance",
    "Switch Axe",
    "Charge Blade",
    "Insect Glaive",
    "Light Bowgun",
    "Heavy Bowgun",
    "Bow",
)

WEAPON_CLASS_PROFILES = {
    "Great Sword": {"power": 1.24, "element": 0.78, "guard": 0.0, "evade": 0.04},
    "Long Sword": {"power": 1.08, "element": 0.94, "guard": 0.02, "evade": 0.08},
    "Sword & Shield": {"power": 0.92, "element": 1.08, "guard": 0.14, "evade": 0.14},
    "Dual Blades": {"power": 0.82, "element": 1.22, "guard": 0.0, "evade": 0.19},
    "Hammer": {"power": 1.22, "element": 0.76, "guard": 0.0, "evade": 0.08},
    "Hunting Horn": {"power": 0.99, "element": 1.0, "guard": 0.03, "evade": 0.1},
    "Lance": {"power": 1.02, "element": 0.91, "guard": 0.24, "evade": 0.04},
    "Gunlance": {"power": 1.1, "element": 0.82, "guard": 0.19, "evade": 0.03},
    "Switch Axe": {"power": 1.12, "element": 0.95, "guard": 0.0, "evade": 0.09},
    "Charge Blade": {"power": 1.13, "element": 0.96, "guard": 0.15, "evade": 0.05},
    "Insect Glaive": {"power": 0.98, "element": 0.99, "guard": 0.0, "evade": 0.17},
    "Light Bowgun": {"power": 0.91, "element": 1.12, "guard": 0.0, "evade": 0.16},
    "Heavy Bowgun": {"power": 1.2, "element": 0.78, "guard": 0.08, "evade": 0.02},
    "Bow": {"power": 0.96, "element": 1.1, "guard": 0.0, "evade": 0.14},
}

ELEMENT_FAMILY_HINTS = {
    "fire": (
        "Agnaktor", "Aknosom", "Anjanath", "Brachydios", "Espinas", "Glavenus",
        "Gravios", "Lavasioth", "Lunastra", "Magnamalo", "Rathalos", "Rathian",
        "Rakna-Kadaki", "Teostra", "Uragaan", "Yian Kut-Ku",
    ),
    "water": (
        "Almudron", "Ceadeus", "Mizutsune", "Namielle", "Plesioth",
        "Royal Ludroth", "Somnacanth", "Tetranadon",
    ),
    "thunder": (
        "Astalos", "Khezu", "Kirin", "Lagiacrus", "Narwa", "Rajang",
        "Tobi-Kadachi", "Zinogre",
    ),
    "ice": (
        "Barioth", "Blangonga", "Gammoth", "Goss Harag", "Kushala Daora",
        "Legiana", "Lunagaron", "Velkhana", "Zamtrios",
    ),
    "dragon": (
        "Alatreon", "Deviljho", "Fatalis", "Gore Magala", "Malzeno",
        "Nergigante", "Safi'jiiva", "Shagaru Magala", "Valstrax", "Xeno'jiiva",
    ),
}

ICON_BY_CLASS = {
    "Amphibian": "🐸",
    "Bird Wyvern": "🪶",
    "Brute Wyvern": "🦖",
    "Carapaceon": "🦀",
    "Cephalopod": "🦑",
    "Construct": "⚙️",
    "Demi Elder": "🌋",
    "Elder Dragon": "🐉",
    "Fanged Beast": "🐾",
    "Fanged Wyvern": "🐺",
    "Flying Wyvern": "🪽",
    "Leviathan": "🌊",
    "Lynian": "🐱",
    "Neopteron": "🪲",
    "Piscine Wyvern": "🐟",
    "Snake Wyvern": "🐍",
    "Temnoceran": "🕷️",
    "???": "✨",
}

MATERIAL_OVERRIDES = {
    "Rathalos": "Rathalos Scale",
    "Rathian": "Rathian Webbing",
    "Zinogre": "Zinogre Shockfur",
    "Nargacuga": "Nargacuga Cutwing",
    "Tigrex": "Tigrex Claw",
    "Diablos": "Majestic Horn",
    "Mizutsune": "Mizutsune Fin",
    "Glavenus": "Glavenus Tailedge",
    "Astalos": "Astalos Crest",
    "Gammoth": "Gammoth Trunk",
    "Brachydios": "Pounder Shell",
    "Lagiacrus": "Lagiacrus Hide",
    "Barioth": "Barioth Amber",
    "Gore Magala": "Gore Magala Wing",
    "Deviljho": "Deviljho Tallfang",
    "Rajang": "Rajang Horn",
    "Kirin": "Kirin Thunderhorn",
    "Kushala Daora": "Daora Webbing",
    "Teostra": "Teostra Horn",
    "Fatalis": "Fatalis Eye",
}

FINAL_BOSSES = {
    "Ahtal-Ka", "Ahtal-Neset", "Alatreon", "Dalamadur", "Dire Miralis",
    "Fatalis", "Gaismagorm", "Gogmazios", "Nakarkos", "Safi'jiiva",
    "Shara Ishvalda", "Shah Dalamadur", "Xeno'jiiva", "Zorah Magdaros",
}

HARD_VARIANT_MARKERS = (
    " Apex ", " Apex", " Deviant", " Frenzied", " Furious", " Risen",
    " Savage", " Scorned", " Seething", " Shrieking", " Tempered",
    " Arch-Tempered", " Bloodbath", " Boltreaver", " Dread", " Elderfrost",
    " Hellblade", " Ruiner", " Silverwind", " Soulseer", " Thunderlord",
)

HR_UNLOCK_BY_THREAT = {1: 1, 2: 5, 3: 15, 4: 25, 5: 40}


def _stable_roll(name, slot, low, high):
    digest = hashlib.blake2s(f"{name}:{slot}".encode("utf-8"), digest_size=4).digest()
    return low + int.from_bytes(digest, "big") % (high - low + 1)


def _threat_for(name, monster_class):
    threat = {
        "Amphibian": 1,
        "Bird Wyvern": 1,
        "Piscine Wyvern": 1,
        "Lynian": 1,
        "Carapaceon": 2,
        "Fanged Beast": 2,
        "Neopteron": 2,
        "Temnoceran": 2,
        "Brute Wyvern": 3,
        "Fanged Wyvern": 3,
        "Flying Wyvern": 3,
        "Leviathan": 3,
        "Cephalopod": 4,
        "Construct": 4,
        "Demi Elder": 4,
        "Elder Dragon": 4,
        "Snake Wyvern": 4,
        "???": 4,
    }.get(monster_class, 2)
    if any(marker.casefold() in f" {name} ".casefold() for marker in HARD_VARIANT_MARKERS):
        threat += 1
    if name in FINAL_BOSSES:
        threat = 5
    return min(5, threat)


def _element_for(name):
    for element, families in ELEMENT_FAMILY_HINTS.items():
        if any(name == family or name.endswith(" " + family) or family in name for family in families):
            return element
    return "none"


def build_monster_roster(records=MONSTER_RECORDS):
    roster = []
    weakness_map = {
        "fire": "water",
        "water": "thunder",
        "thunder": "ice",
        "ice": "fire",
        "dragon": "dragon",
        "none": "none",
    }
    for name, monster_class, introduced_in in records:
        threat = _threat_for(name, monster_class)
        element = _element_for(name)
        roster.append({
            "name": name,
            "icon": ICON_BY_CLASS.get(monster_class, "🐉"),
            "category": monster_class,
            "introduced_in": introduced_in,
            "elder_dragon": monster_class in {"Elder Dragon", "Demi Elder"},
            "threat": threat,
            "unlock_hr": HR_UNLOCK_BY_THREAT[threat],
            "hp": 180 + (threat - 1) * 120 + _stable_roll(name, "hp", 0, 35),
            "atk": 18 + (threat - 1) * 8 + _stable_roll(name, "atk", 0, 5),
            "elem": element,
            "weakness": weakness_map[element],
            "reward_coin": 150 + threat * 150 + _stable_roll(name, "coin", 0, 80),
            "exp": 60 + threat * 70 + _stable_roll(name, "exp", 0, 30),
            "drop": MATERIAL_OVERRIDES.get(name, f"{name} Material"),
        })
    return sorted(
        roster,
        key=lambda entry: (
            not entry["elder_dragon"],
            entry["category"],
            entry["name"].casefold(),
        ),
    )


def build_weapon_catalog(roster):
    recipes = {}
    for monster in roster:
        threat = monster["threat"]
        base_attack = 35 + threat * 10
        element = monster["elem"]
        for weapon_class in WEAPON_CLASSES:
            profile = WEAPON_CLASS_PROFILES[weapon_class]
            name = f"{monster['name']} {weapon_class}"
            recipes[name] = {
                "type": weapon_class,
                "atk": round(base_attack * profile["power"]),
                "elem": element,
                "elem_atk": round((12 + threat * 5) * profile["element"]) if element != "none" else 0,
                "req": {monster["drop"]: 3 + threat // 2, "Iron Ore": 1 + threat // 2},
                "tier": (
                    "Newbie" if threat == 1 else
                    "Hunter" if threat == 2 else
                    "Elite" if threat == 3 else "Deviant"
                ),
                "monster_name": monster["name"],
                "monster_threat": threat,
                "unlock_hr": monster["unlock_hr"],
            }
    return recipes


def build_armor_catalog(roster):
    armors = {}
    for monster in roster:
        threat = monster["threat"]
        element = monster["elem"]
        resistances = {key: 0 for key in ("fire", "water", "thunder", "ice", "dragon")}
        if element != "none":
            resistances[element] = 8 + threat * 2
            opposing = {
                "fire": "water",
                "water": "thunder",
                "thunder": "ice",
                "ice": "fire",
                "dragon": "dragon",
            }[element]
            resistances[opposing] = -(3 + threat)
        armors[f"{monster['name']} Armor Set"] = {
            "def": 8 + threat * 8,
            "res": resistances,
            "req": {monster["drop"]: 5 + threat, "Iron Ore": 2 + threat},
            "tier": (
                "Newbie" if threat == 1 else
                "Hunter" if threat == 2 else
                "Elite" if threat == 3 else "Deviant"
            ),
            "monster_name": monster["name"],
            "monster_threat": threat,
            "unlock_hr": monster["unlock_hr"],
        }
    return armors


MONSTER_ROSTER = build_monster_roster()
MONSTER_BY_NAME = {monster["name"].casefold(): monster for monster in MONSTER_ROSTER}
GENERATED_WEAPONS = build_weapon_catalog(MONSTER_ROSTER)
GENERATED_ARMORS = build_armor_catalog(MONSTER_ROSTER)
