"""Offline Monster Hunter encyclopedia and Zenith hunt-size model."""

from urllib.parse import quote

from zenith_monsters import MONSTER_RECORDS


_SPECIES_FACTS = {
    "Amphibian": "A powerful amphibian adapted to wetlands and aquatic terrain.",
    "Bird Wyvern": "An agile wyvern known for clever movement, calls, or flock behavior.",
    "Brute Wyvern": "A heavy-bodied wyvern that relies on strength and forceful attacks.",
    "Carapaceon": "A hard-shelled crustacean that uses its shell for protection and attack.",
    "Cephalopod": "A highly adapted cephalopod with flexible limbs and unusual defenses.",
    "Construct": "An artificial guardian whose behavior is tied to its engineered origin.",
    "Demi Elder": "A powerful monster with unusual abilities and a deep ecological impact.",
    "Elder Dragon": "A rare, powerful creature whose presence can reshape its environment.",
    "Fanged Beast": "A mammalian monster built for powerful movement and close-range attacks.",
    "Fanged Wyvern": "A quadrupedal wyvern that combines speed with elemental or physical attacks.",
    "Flying Wyvern": "A winged wyvern adapted for aerial movement and devastating dives.",
    "Leviathan": "A long-bodied monster adapted to water, sand, or other flowing terrain.",
    "Piscine Wyvern": "A fish-like wyvern specialized for aquatic or subterranean movement.",
    "Temnoceran": "An arachnid-like monster that uses agility, webbing, or venom.",
    "Snake Wyvern": "A serpentine wyvern with exceptional reach and flexible movement.",
    "Unknown": "A remarkable creature whose ecology varies across the New World and beyond.",
}

_SMALL_MONSTERS = (
    ("Aptonoth", "Herbivore", "MH1"),
    ("Apceros", "Herbivore", "MH1"),
    ("Kelbi", "Herbivore", "MH1"),
    ("Mosswine", "Herbivore", "MH1"),
    ("Popo", "Herbivore", "MH2"),
    ("Rhenoplos", "Herbivore", "MH3"),
    ("Slagtoth", "Herbivore", "MH3"),
    ("Anteka", "Herbivore", "MHF2"),
    ("Gargwa", "Herbivore", "MH3"),
    ("Larinoth", "Herbivore", "MHGen"),
    ("Epioth", "Herbivore", "MH3"),
    ("Gajau", "Piscine", "MHWorld"),
    ("Jaggi", "Bird Wyvern", "MH3"),
    ("Jaggia", "Bird Wyvern", "MH3"),
    ("Baggi", "Bird Wyvern", "MH3"),
    ("Wroggi", "Bird Wyvern", "MHP3"),
    ("Izuchi", "Bird Wyvern", "MHRise"),
    ("Jagras", "Fanged Wyvern", "MHWorld"),
    ("Ludroth", "Leviathan", "MH3"),
    ("Uroktor", "Leviathan", "MH3"),
    ("Giggi", "Flying Wyvern", "MH3"),
    ("Delex", "Piscine Wyvern", "MH3"),
    ("Zamite", "Amphibian", "MH4"),
    ("Blango", "Fanged Beast", "MH2"),
    ("Conga", "Fanged Beast", "MH2"),
    ("Bullfango", "Fanged Beast", "MH1"),
    ("Remobra", "Flying Wyvern", "MH2"),
    ("Konchu", "Neopteron", "MH4"),
    ("Bombadgy", "Fanged Beast", "MHRise"),
    ("Velociprey", "Bird Wyvern", "MH1"),
    ("Genprey", "Bird Wyvern", "MH1"),
    ("Ioprey", "Bird Wyvern", "MH1"),
    ("Giaprey", "Bird Wyvern", "MHF2"),
    ("Cephalos", "Piscine Wyvern", "MH1"),
    ("Seltas", "Neopteron", "MH4"),
    ("Rachnoid", "Temnoceran", "MHRise"),
    ("Gowngoat", "Herbivore", "MHWilds"),
    ("Mernos", "Wingdrake", "MHWorld"),
    ("Kestodon", "Herbivore", "MHWorld"),
    ("Gastodon", "Herbivore", "MHWorld"),
    ("Noios", "Wingdrake", "MHWorld"),
    ("Raphinos", "Wingdrake", "MHWorld"),
    ("Barnos", "Wingdrake", "MHWorld"),
    ("Cortos", "Wingdrake", "MHWI"),
    ("Wulg", "Fanged Beast", "MHWI"),
    ("Shamos", "Fanged Wyvern", "MHWorld"),
    ("Girros", "Fanged Wyvern", "MHWorld"),
    ("Hornetaur", "Neopteron", "MH1"),
    ("Vespoid", "Neopteron", "MH1"),
    ("Bnahabra", "Neopteron", "MH3"),
    ("Altaroth", "Neopteron", "MH3"),
    ("Boulder Lizard", "Wildlife", "MHWilds"),
    ("Dalthydon", "Herbivore", "MHWilds"),
    ("Ceratonoth", "Herbivore", "MHWilds"),
    ("Talioth", "Bird Wyvern", "MHWilds"),
    ("Porkeplume", "Herbivore", "MHWilds"),
    ("Galoop", "Herbivore", "MHWilds"),
    ("Harpios", "Wingdrake", "MHWilds"),
    ("Seikret", "Mount", "MHWilds"),
    ("Bulaqchi", "Neopteron", "MHWilds"),
)

_LYNIANS = (
    ("Felyne", "Lynian", "MH1"),
    ("Melynx", "Lynian", "MH1"),
    ("Shakalaka", "Lynian", "MH2"),
    ("Gajalaka", "Lynian", "MHWorld"),
    ("Grimalkyne", "Lynian", "MHWorld"),
    ("Boaboa", "Lynian", "MHWI"),
    ("Palico", "Lynian companion", "MH2"),
    ("Meowster Hunter", "Lynian crew", "MHGen"),
    ("Wudwud", "Lynian", "MHWilds"),
)

_ENDEMIC_LIFE = (
    ("Cactuar", "Endemic life", "MHWorld"),
    ("Wiggler", "Endemic life", "MHWorld"),
    ("Branched Wiggler", "Endemic life", "MHWorld"),
    ("Pearl Snatchers", "Endemic life", "MHWorld"),
    ("Downy Crake", "Rare wildlife", "MHWorld"),
    ("Shipwrecked Wreckfish", "Rare wildlife", "MHWorld"),
    ("Prism Hercudrome", "Rare wildlife", "MHWorld"),
    ("Crown Toad", "Endemic life", "MHRise"),
    ("Giganha", "Wildlife", "MHWilds"),
    ("Dapperwings", "Endemic life", "MHWilds"),
    ("Gravios Moss", "Endemic life", "MHWilds"),
    ("Sandstar", "Endemic life", "MHWilds"),
    ("Dazzlewing", "Endemic life", "MHWilds"),
    ("Flashfly", "Endemic life", "MHWilds"),
    ("Gloomflower", "Endemic life", "MHWilds"),
    ("Emperor Hopper", "Endemic life", "MHWilds"),
    ("Tsuchinoko", "Rare wildlife", "MH2"),
    ("Goldenfish", "Wildlife", "MH1"),
    ("Sushifish", "Wildlife", "MH3"),
    ("Tropical Berry", "Endemic life", "MHWilds"),
    ("Peeper", "Wildlife", "MHWorld"),
    ("Bomb Arowana", "Wildlife", "MHWorld"),
    ("Carrier Ant", "Endemic life", "MHWorld"),
    ("Torch Pod Bug", "Endemic life", "MHWilds"),
    ("Giant Vigorwasp", "Endemic life", "MHWorld"),
    ("Paratoad", "Endemic life", "MHWorld"),
    ("Sleeptoad", "Endemic life", "MHWorld"),
    ("Poisoncup", "Endemic life", "MHWilds"),
    ("Escunite", "Endemic life", "MHWilds"),
    ("Giant Dragonfly", "Endemic life", "MHWilds"),
    ("Thunderbug", "Endemic life", "MH2"),
    ("Flashbug", "Endemic life", "MH3"),
    ("Godbug", "Endemic life", "MH1"),
    ("Bitterbug", "Endemic life", "MHWorld"),
    ("Nulberry", "Endemic life", "MH3"),
    ("Nitrotoad", "Endemic life", "MHWorld"),
    ("Blasttoad", "Endemic life", "MHWorld"),
    ("Goldspring Macaque", "Rare wildlife", "MHWI"),
    ("Whetfish", "Wildlife", "MHWorld"),
    ("Bomb Beetle", "Endemic life", "MHWilds"),
)


def _wiki_url(name):
    return "https://monsterhunterwiki.org/wiki/" + quote(name.replace(" ", "_"), safe="_'()-")


def _large_entry(record, category="large monster"):
    species = record[1]
    first_title = record[2]
    return {
        "name": record[0],
        "category": category,
        "species": species,
        "introduced_in": first_title,
        "description": _SPECIES_FACTS.get(species, _SPECIES_FACTS["Unknown"]),
        "icon": "🐉" if species in {"Elder Dragon", "Demi Elder"} else "🐲",
        "huntable": True,
        "source": _wiki_url(record[0]),
    }


def _creature_entry(name, species, first_title, category, description, icon):
    return {
        "name": name,
        "category": category,
        "species": species,
        "introduced_in": first_title,
        "description": description,
        "icon": icon,
        "huntable": False,
        "source": _wiki_url(name),
    }


ENCYCLOPEDIA = {}
for _record in MONSTER_RECORDS:
    _entry = _large_entry(_record)
    ENCYCLOPEDIA[_entry["name"].casefold()] = _entry

for _name, _species, _title in _SMALL_MONSTERS:
    _entry = _creature_entry(
        _name, _species, _title, "small monster",
        f"A small {_species.lower()} species encountered across mainline hunting grounds.",
        "🐾",
    )
    ENCYCLOPEDIA[_entry["name"].casefold()] = _entry

for _name, _species, _title in _LYNIANS:
    _entry = _creature_entry(
        _name, _species, _title, "Lynian",
        "A small, intelligent native species known for its culture, tools, and interactions with hunters.",
        "🐱",
    )
    ENCYCLOPEDIA[_entry["name"].casefold()] = _entry

for _name, _species, _title in _ENDEMIC_LIFE:
    _entry = _creature_entry(
        _name, _species, _title, "endemic life",
        "A local wildlife species or endemic creature that contributes to the ecosystem of its habitat.",
        "🦋",
    )
    ENCYCLOPEDIA[_entry["name"].casefold()] = _entry

for _deviant_name in (
    "Dreadking Rathalos", "Dreadqueen Rathian", "Silverwind Nargacuga",
    "Grimclaw Tigrex", "Bloodbath Diablos", "Thunderlord Zinogre",
    "Hellblade Glavenus", "Soulseer Mizutsune", "Boltreaver Astalos",
    "Elderfrost Gammoth", "Rustrazor Ceanataur", "Redhelm Arzuros",
    "Snowbaron Lagombi", "Stonefist Hermitaur", "Crystalbeard Uragaan",
    "Deadeye Yian Garuga", "Drilltusk Tetsucabra",
):
    _base_name = next(
        (
            record[0] for record in MONSTER_RECORDS
            if record[0].casefold() in _deviant_name.casefold()
            and record[0].casefold() != _deviant_name.casefold()
        ),
        "Unknown",
    )
    _base_species = next(
        (record[1] for record in MONSTER_RECORDS if record[0] == _base_name),
        "Unknown",
    )
    _entry = {
        "name": _deviant_name,
        "category": "deviant",
        "species": _base_species,
        "introduced_in": "MHGen",
        "description": f"A Deviant variant of {_base_name}, shaped by exceptional survival and combat experience.",
        "icon": "👑",
        "huntable": True,
        "source": _wiki_url(_deviant_name),
    }
    ENCYCLOPEDIA[_deviant_name.casefold()] = _entry

_entry = _creature_entry(
    "Vespoid Queen",
    "Neopteron",
    "MH2",
    "large monster",
    "A queen-sized Neopteron that commands nearby Vespoids; this historic large target is documented but is not part of the current Zenith hunt board.",
    "🐝",
)
ENCYCLOPEDIA[_entry["name"].casefold()] = _entry


def find_monsters(query):
    query = query.strip().casefold()
    if not query:
        return []
    exact = ENCYCLOPEDIA.get(query)
    if exact:
        return [exact]
    return sorted(
        (entry for key, entry in ENCYCLOPEDIA.items() if query in key),
        key=lambda entry: (entry["category"], entry["name"].casefold()),
    )


def monster_size_baseline(monster):
    """Return a plausible cm baseline; it is a Zenith approximation, not a canon table."""
    name = monster.get("name", "")
    giant_names = {
        "Zorah Magdaros": 2500,
        "Lao-Shan Lung": 2300,
        "Dalamadur": 4400,
        "Shah Dalamadur": 4500,
        "Jhen Mohran": 2000,
        "Hallowed Jhen Mohran": 2100,
        "Dah'ren Mohran": 2100,
        "Ceadeus": 1900,
        "Goldbeard Ceadeus": 2000,
        "Shen Gaoren": 2000,
        "Gogmazios": 2800,
        "Dire Miralis": 2500,
        "Nakarkos": 2100,
        "Gaismagorm": 1900,
    }
    if name in giant_names:
        return giant_names[name]
    category = monster.get("category", "Unknown")
    threat = max(1, min(5, int(monster.get("threat", 2))))
    base_by_class = {
        "Elder Dragon": 900,
        "Demi Elder": 800,
        "Brute Wyvern": 650,
        "Flying Wyvern": 700,
        "Leviathan": 850,
        "Fanged Beast": 520,
        "Fanged Wyvern": 500,
        "Bird Wyvern": 400,
        "Amphibian": 450,
        "Carapaceon": 380,
        "Temnoceran": 500,
        "Piscine Wyvern": 800,
        "Snake Wyvern": 1500,
        "Cephalopod": 900,
        "Construct": 700,
    }
    return base_by_class.get(category, 650) + (threat - 1) * 120


def roll_monster_size(monster, random_source=None):
    """Roll the requested 15% Silver / 5% Gold Zenith crown distribution."""
    if random_source is None:
        import random
        random_source = random
    roll = random_source.random()
    if roll < 0.05:
        crown, scale = "Gold", random_source.uniform(0.85, 0.90) if random_source.random() < 0.5 else random_source.uniform(1.10, 1.15)
    elif roll < 0.20:
        crown, scale = "Silver", random_source.uniform(0.94, 0.97) if random_source.random() < 0.5 else random_source.uniform(1.03, 1.06)
    else:
        crown, scale = None, random_source.uniform(0.98, 1.02)
    size_cm = max(1, round(monster_size_baseline(monster) * scale))
    return {
        "size_cm": size_cm,
        "scale": scale,
        "crown": crown,
        "modelled": True,
    }


def record_monster_hunt(pdata, monster, size_record):
    hunts = pdata.setdefault("monster_hunts", {})
    monster_key = monster["name"]
    record = hunts.setdefault(
        monster_key,
        {
            "count": 0,
            "smallest_cm": None,
            "largest_cm": None,
            "silver_crowns": 0,
            "gold_crowns": 0,
        },
    )
    size_cm = int(size_record["size_cm"])
    record["count"] += 1
    record["smallest_cm"] = size_cm if record["smallest_cm"] is None else min(record["smallest_cm"], size_cm)
    record["largest_cm"] = size_cm if record["largest_cm"] is None else max(record["largest_cm"], size_cm)
    if size_record["crown"] == "Silver":
        record["silver_crowns"] += 1
    elif size_record["crown"] == "Gold":
        record["gold_crowns"] += 1
    return record
