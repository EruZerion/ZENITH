'use strict';

/**
 * ============================================================
 *  MODULE 1 - CORE ENGINE DATA  |  GOD EATER BURST ENGINE
 * ============================================================
 *  Data konstan untuk seluruh engine: elemen, tipe serangan fisik,
 *  tipe gun, rank God Eater, material, God Arc, database Aragami
 *  (GEB lengkap), dan NPC partner. Tidak ada I/O maupun RNG di
 *  file ini supaya bisa dipakai ulang oleh engine maupun NORN.
 *
 *  Lore: HANYA canon GE1 / God Eater Burst
 *   - Small : Ogretail, Zygote, Cocoon Maiden, Dreadmyte
 *   - Class : Vajra, Prithvi Mata, Dyaus Pita, Borg Camlann,
 *             Quadriga, Tezcatlipoca, Sariel, Aether, Gabora,
 *             Ouroboros, Amaterasu, Hannibal
 *   - Final : Arda Nova, Poseidon, Zeus, Hera
 *   - Varian: "Fallen" (perubahan elemen) & Phantom/Corrosive Hannibal
 * ============================================================
 */

/* ---------- 1.1 ELEMEN (Blaze / Freeze / Spark / Divine) ---------- */
const ELEMENTS = {
  blaze: { id: 'blaze', name: 'Blaze', icon: '🔴' },
  freeze: { id: 'freeze', name: 'Freeze', icon: '❄️' },
  spark: { id: 'spark', name: 'Spark', icon: '⚡' },
  divine: { id: 'divine', name: 'Divine', icon: '🔮' },
};

/* ---------- 1.2 TIPE SERANGAN FISIK (Cut / Pierce / Crush) ---------- */
const ATTACK_TYPES = {
  cut: { id: 'cut', name: 'Cut', mult: 1.0, partBreak: 0 },
  pierce: { id: 'pierce', name: 'Pierce', mult: 1.1, partBreak: 0.05 },
  crush: { id: 'crush', name: 'Crush', mult: 1.2, partBreak: 0.15 },
};

/* ---------- 1.3 TIPE GUN (auto trigger saat OP >= 80) ---------- */
const GUN_TYPES = {
  assault: {
    id: 'assault', name: 'Assault Gun', opCost: 80, hits: 3, power: 0.45, crit: 0.05,
    note: 'Rapid hit, damage konsisten',
  },
  blast: {
    id: 'blast', name: 'Blast Gun', opCost: 100, hits: 1, power: 2.2, crit: 0.05,
    note: 'Satu hantaman masif area luas',
  },
  sniper: {
    id: 'sniper', name: 'Sniper Gun', opCost: 80, hits: 1, power: 1.7, crit: 0.35,
    note: 'Critical tinggi di weakpoint',
  },
};

/* ---------- 1.4 RANK GOD EATER (1-10) ----------
 *  Kurva balancing (CARD 2 - Smooth Stat Scaling):
 *    Rank 1-3  : HP 320-450    | ATK 8-14
 *    Rank 4-6  : HP 530-720    | ATK 18-27
 *    Rank 7-10 : HP 900-1800   | ATK 34-66
 *  exp = EXP dibutuhkan untuk naik ke rank berikutnya (0 = MAX).
 *  threat = level Aragami yang masih wajar dilawan di rank ini.
 *  Catatan: judul rank 8-10 memakai "God Eater ★" supaya TIDAK
 *  mengarang lore baru di luar judul rank resmi yang ada di game.
 */
const RANKS = [
  { rank: 1, title: 'Associate', hp: 320, atk: 8, def: 4, exp: 140, threat: 15 },
  { rank: 2, title: 'Hunter', hp: 380, atk: 11, def: 6, exp: 220, threat: 25 },
  { rank: 3, title: 'Combatant', hp: 450, atk: 14, def: 8, exp: 330, threat: 35 },
  { rank: 4, title: 'Warrior', hp: 530, atk: 18, def: 11, exp: 460, threat: 45 },
  { rank: 5, title: 'Elite', hp: 620, atk: 22, def: 14, exp: 620, threat: 55 },
  { rank: 6, title: 'Ace', hp: 720, atk: 27, def: 18, exp: 820, threat: 65 },
  { rank: 7, title: 'God Eater', hp: 900, atk: 34, def: 23, exp: 1080, threat: 75 },
  { rank: 8, title: 'God Eater ★', hp: 1150, atk: 42, def: 29, exp: 1400, threat: 85 },
  { rank: 9, title: 'God Eater ★★', hp: 1450, atk: 53, def: 36, exp: 1800, threat: 95 },
  { rank: 10, title: 'God Eater ★★★', hp: 1800, atk: 66, def: 44, exp: 0, threat: 110 },
];

/* ---------- 1.5 MATERIAL ----------
 *  common : drop harian dari Aragami kecil & variant
 *  uncommon: material upgradeStandar
 *  rare   : 1x per boss (dijamin lewat Part Break)
 *  epic   :_drop dari boss tier akhir
 */
const MATERIALS = {
  /* --- COMMON --- */
  aragami_shell: { name: 'Aragami Shell', icon: '🦴', rarity: 'Common', desc: 'Cangkang keras sisa tebasan Aragami.' },
  blaze_cell: { name: 'Blaze Cell', icon: '🔴', rarity: 'Common', desc: 'Sel hidup pembakar, bahan bakar Oracle Cell.' },
  freeze_core: { name: 'Freeze Core', icon: '❄️', rarity: 'Common', desc: 'Inti pembekuan, pendingin bilah God Arc.' },
  spark_node: { name: 'Spark Node', icon: '⚡', rarity: 'Common', desc: 'Node listrik bertegangan tinggi.' },
  /* --- UNCOMMON --- */
  divine_shard: { name: 'Divine Shard', icon: '🔮', rarity: 'Uncommon', desc: 'Serpihan Briefing Divine, bahan sinkronisasi.' },
  oracle_cell: { name: 'Oracle Cell', icon: '🔋', rarity: 'Uncommon', desc: 'Batterai Oracle untuk circumsphere God Arc.' },
  vajra_module: { name: 'Vajra Module', icon: '⚙️', rarity: 'Rare', desc: 'Modul petir dari tubuh Vajra.' },
  quadriga_blade: { name: 'Quadriga Wingblade', icon: '🗡️', rarity: 'Uncommon', desc: 'Bilah sayap locator milik Quadriga.' },
  sariel_crystal: { name: 'Sariel Crystal', icon: '💠', rarity: 'Rare', desc: 'Kristal cahaya dari sisa tubuh Sariel.' },
  gabora_hide: { name: 'Gabora Hide', icon: '🟫', rarity: 'Uncommon', desc: 'Kulit tebal Gabora, bahan pelapis pelindung.' },
  ogretail_fang: { name: 'Ogretail Fang', icon: '🦷', rarity: 'Common', desc: 'Gigi taring dari rahang Ogretail.' },
  zygote_plasma: { name: 'Zygote Plasma', icon: '🧬', rarity: 'Uncommon', desc: 'Cairan generator Zygote, bahan pendinginan.' },
  cocoon_silk: { name: 'Cocoon Silk', icon: '🧵', rarity: 'Uncommon', desc: 'Serat kokon berlapis, bahan pelindung body.' },
  dreadmyte_nerve: { name: 'Dreadmyte Nerve', icon: '🧠', rarity: 'Rare', desc: 'Syaraf Dreadmyte, pemicu sinkronisasi cepat.' },
  /* --- RARE (satu per boss) --- */
  camlann_core: { name: 'Borg Camlann Core', icon: '🟣', rarity: 'Rare', desc: 'Inti mutlak Borg Camlann, sumber Singulariti.' },
  dyapus_essence: { name: 'Dyaus Pita Essence', icon: '🌑', rarity: 'Epic', desc: 'Esens dewa dari Dyaus Pita.' },
  prithvi_core: { name: 'Prithvi Mata Core', icon: '🪨', rarity: 'Rare', desc: 'Inti batu dari tubuh Prithvi Mata.' },
  tezcatlipoca_venom: { name: 'Tezcatlipoca Venom', icon: '🧪', rarity: 'Rare', desc: 'Racun mengikis armor, bahan pelarut.' },
  aether_essence: { name: 'Aether Essence', icon: '🌫️', rarity: 'Rare', desc: 'Inti kabut elemental dari Aether.' },
  ouroboros_scale: { name: 'Ouroboros Scale', icon: '🐍', rarity: 'Epic', desc: 'Sisik siklikal Ouroboros, tahan segala serangan.' },
  amaterasu_ember: { name: 'Amaterasu Ember', icon: '☀️', rarity: 'Epic', desc: 'Bara abadi Amaterasu, sumber panas Divine.' },
  hannibal_scale: { name: 'Hannibal Scale', icon: '🛡️', rarity: 'Epic', desc: 'Sisik berat Hannibal, bahan armor elite.' },
  phantom_echo: { name: 'Phantom Echo', icon: '👻', rarity: 'Epic', desc: 'Resonansi bayangan Phantom Hannibal.' },
  corrosive_bile: { name: 'Corrosive Bile', icon: '🧫', rarity: 'Epic', desc: 'Empedu penghancur Corrosive Hannibal.' },
  gabora_core: { name: 'Gabora Core', icon: '🟠', rarity: 'Rare', desc: 'Inti termal di balik kulit Gabora.' },
  /* --- EPIC (boss akhir) --- */
  arda_nova_core: { name: 'Arda Nova Core', icon: '☄️', rarity: 'Epic', desc: 'Inti ledakan Arda Nova, sumber Singulariti puncak.' },
  poseidon_shard: { name: 'Poseidon Shard', icon: '🔱', rarity: 'Epic', desc: 'Serpihan trident Poseidon, kontrol arus.' },
  zeus_thunder: { name: 'Zeus Thunder', icon: '🌩️', rarity: 'Epic', desc: 'Petir beku Zeus, sumber voltase tertinggi.' },
  hera_crest: { name: 'Hera Crest', icon: '👑', rarity: 'Epic', desc: 'Mahkota dewi Hera, penanda otoritas.' },
  fallen_ash: { name: 'Fallen Ash', icon: '🌫️', rarity: 'Uncommon', desc: 'Abu Aragami Fallen, sisa elemen yang berubah.' },
  nightmare_core: { name: 'Nightmare Core', icon: '💀', rarity: 'Epic', desc: 'Inti dari Aragami yang melampaui batas.' },
  god_arc_alloy: { name: 'God Arc Alloy', icon: '🌟', rarity: 'Rare', desc: 'Paduan logam khusus untuk repair God Arc.' },
};

/* ---------- 1.6 GOD ARC (blade / gun / shield) ----------
 *  ATKbladiverus mengikuti rank Aragami sumber materialnya
 *  (lihat CARD 3 - Balancing Equipment Stats):
 *    tier 1-2  : 14-22
 *    tier 3-4  : 26-34
 *    tier 5-6  : 36-48
 *    tier 7-8  : 50-64
 *    tier 9-10 : 66-86
 */
const WEAPONS = {
  /* ---------- BLADE: Cut ---------- */
  short_blade: {
    id: 'short_blade', name: 'Short Blade', slot: 'blade', type: 'cut',
    atk: 14, element: 'blaze', elementAtk: 6, rarity: 'Common',
    desc: 'Bilah pendek standar Sonoma Fenrir.',
  },
  long_blade: {
    id: 'long_blade', name: 'Long Blade', slot: 'blade', type: 'cut',
    atk: 22, element: 'blaze', elementAtk: 9, rarity: 'Uncommon',
    desc: 'Jangkauan panjang, tebasan dalam satu sapuan.',
  },
  sariel_wingblade: {
    id: 'sariel_wingblade', name: 'Sariel Wingblade', slot: 'blade', type: 'cut',
    atk: 40, element: 'divine', elementAtk: 18, rarity: 'Rare',
    desc: 'Bilah sayap bercahaya dari Sariel, tebasan suci.',
  },
  arda_nova_blade: {
    id: 'arda_nova_blade', name: 'Arda Nova Blade', slot: 'blade', type: 'cut',
    atk: 78, element: 'divine', elementAtk: 34, rarity: 'Epic',
    desc: 'Bilah singulariti, menyegel ledakan dalam satu tebasan.',
  },

  /* ---------- BLADE: Pierce ---------- */
  variant_scythe: {
    id: 'variant_scythe', name: 'Variant Scythe', slot: 'blade', type: 'pierce',
    atk: 20, element: 'freeze', elementAtk: 10, rarity: 'Uncommon',
    desc: 'Tombak menusuk, menembus celah armor Aragami.',
  },
  charge_spear: {
    id: 'charge_spear', name: 'Charge Spear', slot: 'blade', type: 'pierce',
    atk: 28, element: 'spark', elementAtk: 12, rarity: 'Rare',
    desc: 'Tombak bernapas tinggi untuk menusuk inti target.',
  },
  tezcatlipoca_fang: {
    id: 'tezcatlipoca_fang', name: 'Tezcatlipoca Fang', slot: 'blade', type: 'pierce',
    atk: 48, element: 'spark', elementAtk: 24, rarity: 'Epic',
    desc: 'Taring beracun Tezcatlipoca, mengikis armor seketika.',
  },
  poseidon_trident: {
    id: 'poseidon_trident', name: 'Poseidon Trident', slot: 'blade', type: 'pierce',
    atk: 72, element: 'freeze', elementAtk: 32, rarity: 'Epic',
    desc: 'Trident dewa laut, menusuk dan menarik target ke pusat badai.',
  },

  /* ---------- BLADE: Crush ---------- */
  buster_blade: {
    id: 'buster_blade', name: 'Buster Blade', slot: 'blade', type: 'crush',
    atk: 26, element: 'divine', elementAtk: 8, rarity: 'Rare',
    desc: 'Bilah gemuk, hantamannya Violent untuk Part Break.',
  },
  heavy_moon: {
    id: 'heavy_moon', name: 'Heavy Moon', slot: 'blade', type: 'crush',
    atk: 34, element: 'divine', elementAtk: 15, rarity: 'Epic',
    desc: 'Bilah berat kelas Noctis, menghancurkan armor.',
  },
  prithvi_maul: {
    id: 'prithvi_maul', name: 'Prithvi Maul', slot: 'blade', type: 'crush',
    atk: 44, element: 'blaze', elementAtk: 20, rarity: 'Epic',
    desc: 'Palung batu Prithvi Mata, hantaman menggeser gunung.',
  },
  hera_spear: {
    id: 'hera_spear', name: 'Hera Spear', slot: 'blade', type: 'crush',
    atk: 80, element: 'divine', elementAtk: 36, rarity: 'Epic',
    desc: 'Tombang dewi, vonis dan hukuman berat bagi musuh yang memberontak.',
  },
  amaterasu_edge: {
    id: 'amaterasu_edge', name: 'Amaterasu Edge', slot: 'blade', type: 'crush',
    atk: 58, element: 'blaze', elementAtk: 30, rarity: 'Epic',
    desc: 'Bilah bara abadi, membakar armor sampai leleh.',
  },
  zeus_lance: {
    id: 'zeus_lance', name: 'Zeus Lance', slot: 'blade', type: 'crush',
    atk: 86, element: 'spark', elementAtk: 40, rarity: 'Epic',
    desc: 'Tombak petir dewa, voltase tertinggi yang bisa dianut manusia.',
  },

  /* ---------- GUN ---------- */
  assault_gun: {
    id: 'assault_gun', name: 'Assault Gun', slot: 'gun', gun: 'assault',
    atk: 18, element: 'spark', elementAtk: 6, rarity: 'Common',
    desc: 'Senapan otomatis beramun, tembakan cepat.',
  },
  blast_gun: {
    id: 'blast_gun', name: 'Blast Gun', slot: 'gun', gun: 'blast',
    atk: 24, element: 'blaze', elementAtk: 10, rarity: 'Rare',
    desc: 'Orbit gun berkaliber besar, ledakan area luas.',
  },
  sniper_gun: {
    id: 'sniper_gun', name: 'Sniper Gun', slot: 'gun', gun: 'sniper',
    atk: 22, element: 'freeze', elementAtk: 12, rarity: 'Rare',
    desc: 'Meriam sniper presisi, membidik weakpoint.',
  },
  hannibal_cannon: {
    id: 'hannibal_cannon', name: 'Hannibal Cannon', slot: 'gun', gun: 'blast',
    atk: 54, element: 'blaze', elementAtk: 26, rarity: 'Epic',
    desc: 'Meriam berat Hannibal, hancur armor berlapis.',
  },
  arda_nova_gun: {
    id: 'arda_nova_gun', name: 'Arda Nova Gun', slot: 'gun', gun: 'blast',
    atk: 82, element: 'divine', elementAtk: 40, rarity: 'Epic',
    desc: 'Orbit gun singulariti, ledakan setara kekuatan bom.',
  },
  ouroboros_railgun: {
    id: 'ouroboros_railgun', name: 'Ouroboros Railgun', slot: 'gun', gun: 'sniper',
    atk: 66, element: 'freeze', elementAtk: 34, rarity: 'Epic',
    desc: 'Railgun siklikal, granat tembus target linier tanpa henti.',
  },
  hera_beam_gun: {
    id: 'hera_beam_gun', name: 'Hera Beam Gun', slot: 'gun', gun: 'blast',
    atk: 88, element: 'divine', elementAtk: 44, rarity: 'Epic',
    desc: 'Senapan dewa, sinar terkonsentrasi yang terkuat.',
  },
  zeus_thunder_gun: {
    id: 'zeus_thunder_gun', name: 'Zeus Thunder Gun', slot: 'gun', gun: 'assault',
    atk: 76, element: 'spark', elementAtk: 38, rarity: 'Epic',
    desc: 'Senapan petir, volley cepat beramun listrik.',
  },
  camlann_railgun: {
    id: 'camlann_railgun', name: 'Camlann Railgun', slot: 'gun', gun: 'sniper',
    atk: 38, element: 'spark', elementAtk: 18, rarity: 'Epic',
    desc: 'Railgun dari inti Singulariti Borg Camlann.',
  },

  /* ---------- SHIELD ---------- */
  standard_shield: {
    id: 'standard_shield', name: 'Standard Shield', slot: 'shield',
    guard: 10, rarity: 'Common', desc: 'Perisai standar Fenrir, gard 10%.',
  },
  aegis_shield: {
    id: 'aegis_shield', name: 'Aegis Shield', slot: 'shield',
    guard: 20, rarity: 'Uncommon', desc: 'Perisai berat, gard 20%.',
  },
  reflector_shield: {
    id: 'reflector_shield', name: 'Reflector Shield', slot: 'shield',
    guard: 28, rarity: 'Rare', desc: 'Lapisan reflektor, gard 28% + kritik 15%.',
  },
  amaterasu_barrier: {
    id: 'amaterasu_barrier', name: 'Amaterasu Barrier', slot: 'shield',
    guard: 38, rarity: 'Epic', desc: 'Barrier bara, gard 38% + kritik 10%.',
  },
  ouroboros_ring: {
    id: 'ouroboros_ring', name: 'Ouroboros Ring', slot: 'shield',
    guard: 44, rarity: 'Epic', desc: 'Cincin siklikal, gard 44% + kritik 15%.',
  },
  hannibal_bulwark: {
    id: 'hannibal_bulwark', name: 'Hannibal Bulwark', slot: 'shield',
    guard: 50, rarity: 'Epic', desc: 'Perisai sisik Hannibal, gard 50% + kritik 20%.',
  },

  /* ---------- BLADE: tambahan dari Aragami kecil & boss langka ---------- */
  zygote_blade: {
    id: 'zygote_blade', name: 'Zygote Blade', slot: 'blade', type: 'cut',
    atk: 24, element: 'blaze', elementAtk: 11, rarity: 'Rare',
    desc: 'Bilah embrio yang lentur, ringan tapi tajam.',
  },
  dreadmyte_lance: {
    id: 'dreadmyte_lance', name: 'Dreadmyte Lance', slot: 'blade', type: 'pierce',
    atk: 36, element: 'spark', elementAtk: 16, rarity: 'Epic',
    desc: 'Tombak sinaps, bisa melumpuhkan target saat menusuk.',
  },
  phantom_edge: {
    id: 'phantom_edge', name: 'Phantom Edge', slot: 'blade', type: 'cut',
    atk: 68, element: 'divine', elementAtk: 30, rarity: 'Epic',
    desc: 'Bilah bayangan dengan critical rate sangat tinggi.',
  },
  corrosive_maul: {
    id: 'corrosive_maul', name: 'Corrosive Maul', slot: 'blade', type: 'crush',
    atk: 64, element: 'blaze', elementAtk: 28, rarity: 'Epic',
    desc: 'Palu asam yang mengikis armor musuh.',
  },
};

/* ---------- 1.7 NPC PARTNER (fallback slot party yang kosong) ---------- */
const NPC_PARTNERS = {
  lindow: {
    id: 'lindow', name: 'Lindow', role: 'Devour Specialist',
    icon: '🗡️', atkMul: 1.35, defMul: 0.95, hpMul: 1.0,
    skill: 'devour', skillDesc: 'Damage melee tinggi + peluang Devour ekstra tiap turn.',
  },
  alisa: {
    id: 'alisa', name: 'Alisa', role: 'Support / Medic',
    icon: '💚', atkMul: 1.1, defMul: 1.05, hpMul: 1.0,
    skill: 'heal', skillDesc: 'Menembak Heal Bullet untuk memulihkan HP party.',
  },
  soma: {
    id: 'soma', name: 'Soma', role: 'Front-line Tank',
    icon: '🛡️', atkMul: 0.9, defMul: 1.6, hpMul: 1.35,
    skill: 'taunt', skillDesc: 'Def tinggi, menarik aggro Aragami ke dirinya sendiri.',
  },
  kota: {
    id: 'kota', name: 'Kota', role: 'OP Battery',
    icon: '🔋', atkMul: 1.0, defMul: 1.0, hpMul: 1.0,
    skill: 'opregen', skillDesc: 'Regenerasi Oracle Points party +15/turn.',
  },
  sakuya: {
    id: 'sakuya', name: 'Sakuya', role: 'Weakness Sniper',
    icon: '🎯', atkMul: 1.05, defMul: 0.95, hpMul: 0.9,
    skill: 'partbreak', skillDesc: 'Menaikkan peluang Part Break tim (+15%).',
  },
};

/* ============================================================
 *  1.8 DATABASE ARAGAMI  —  GOD EATER BURST LENGKAP
 * ============================================================
 *  Skala stat mengikuti CARD 2 (Smooth Stat Scaling):
 *    rank 1-3  : HP   800 - 2.000   | ATK  40 - 90
 *    rank 4-6  : HP 2.500 - 5.500   | ATK 100 - 180
 *    rank 7-10 : HP 6.000 - 13.000+ | ATK 200 - 365
 *
 *  Field:
 *    rank    : rank Aragami (1-10) untuk scikit kurva
 *    minRank : rank God Eater minimum untuk boleh memburu
 *    hp/atk/def : stat dasar (sebelum party scaling)
 *    weak / resist / immune : afinitas elemen
 *    parts   : nama organ yang bisa di-Part Break
 *    rareMaterialKey : material RARE yang dijamin 1x saat Part Break
 *    drops   : tabel drop normal (rate 0..1, qty rentang)
 *    lore    : intel singkat ala NORN
 * ============================================================ */
const ARAGAMI = {
  /* ================= SMALL / EARLY (rank 1-3) ================= */
  'ogretail': {
    id: 'ogretail', name: 'Ogretail', rank: 1, minRank: 1, threat: 8,
    hp: 800, atk: 40, def: 8,
    weak: ['freeze'], resist: ['blaze'], immune: [],
    parts: ['Tail', 'Jaw'],
    rarePart: '🦷 Ogretail Fang', rareMaterialKey: 'ogretail_fang',
    drops: [
      { mat: 'aragami_shell', qty: [1, 3], rate: 0.9 },
      { mat: 'blaze_cell', qty: [1, 2], rate: 0.35 },
    ],
    lore: 'Aragami tikus raksasa. Individu ini licik dan berburu dalam kelompok.',
  },
  'fallen-ogretail': {
    id: 'fallen-ogretail', name: 'Fallen Ogretail', rank: 2, minRank: 2, threat: 15,
    hp: 1100, atk: 52, def: 12,
    weak: ['freeze'], resist: ['blaze'], immune: [],
    parts: ['Tail', 'Jaw', 'Fur Pelt'],
    rarePart: '🦷 Ogretail Fang', rareMaterialKey: 'ogretail_fang',
    drops: [
      { mat: 'fallen_ash', qty: [1, 2], rate: 0.6 },
      { mat: 'aragami_shell', qty: [2, 4], rate: 0.9 },
    ],
    lore: 'Ogretail yang jatuh dan berubah afinitas elemental. Awakening lebih ganas.',
  },
  'fierce-ogretail': {
    id: 'fierce-ogretail', name: 'Fierce Ogretail', rank: 2, minRank: 2, threat: 17,
    hp: 1250, atk: 58, def: 14,
    weak: ['freeze'], resist: ['blaze'], immune: [],
    parts: ['Tail', 'Jaw', 'Fur Pelt'],
    rarePart: '🦷 Ogretail Fang', rareMaterialKey: 'ogretail_fang',
    drops: [
      { mat: 'aragami_shell', qty: [2, 4], rate: 0.95 },
      { mat: 'blaze_cell', qty: [1, 3], rate: 0.45 },
    ],
    lore: 'Ogretail versi paling agresif. Individu ini sangat ganas saat berburu.',
  },
  'zygote': {
    id: 'zygote', name: 'Zygote', rank: 1, minRank: 1, threat: 9,
    hp: 850, atk: 42, def: 10,
    weak: ['blaze'], resist: ['freeze'], immune: [],
    parts: ['Nucleus', 'Limb Bud'],
    rarePart: '🧬 Zygote Plasma', rareMaterialKey: 'zygote_plasma',
    drops: [
      { mat: 'zygote_plasma', qty: [1, 2], rate: 0.5 },
      { mat: 'aragami_shell', qty: [1, 2], rate: 0.8 },
    ],
    lore: 'Aragami tahap embrio yang belum selesai tumbuh.',
  },
  'fallen-zygote': {
    id: 'fallen-zygote', name: 'Fallen Zygote', rank: 2, minRank: 2, threat: 16,
    hp: 1150, atk: 55, def: 13,
    weak: ['blaze'], resist: ['freeze'], immune: [],
    parts: ['Nucleus', 'Limb Bud', 'Chorion Shell'],
    rarePart: '🧬 Zygote Plasma', rareMaterialKey: 'zygote_plasma',
    drops: [
      { mat: 'zygote_plasma', qty: [1, 3], rate: 0.7 },
      { mat: 'fallen_ash', qty: [1, 2], rate: 0.55 },
    ],
    lore: 'Zygote yang gagal berkembang dan berubah menjadiversi liar.',
  },
  'cocoon-maiden': {
    id: 'cocoon-maiden', name: 'Cocoon Maiden', rank: 2, minRank: 2, threat: 18,
    hp: 1300, atk: 60, def: 15,
    weak: ['spark'], resist: ['freeze'], immune: [],
    parts: ['Cocoon', 'Wing Fold', 'Thorax'],
    rarePart: '🧵 Cocoon Silk', rareMaterialKey: 'cocoon_silk',
    drops: [
      { mat: 'cocoon_silk', qty: [1, 2], rate: 0.55 },
      { mat: 'aragami_shell', qty: [1, 3], rate: 0.85 },
    ],
    lore: 'Aragami bersarang yang melindungi embrio di dalamnya.',
  },
  'fallen-cocoon-maiden': {
    id: 'fallen-cocoon-maiden', name: 'Fallen Cocoon Maiden', rank: 3, minRank: 3, threat: 22,
    hp: 1700, atk: 72, def: 20,
    weak: ['spark'], resist: ['freeze'], immune: [],
    parts: ['Cocoon', 'Wing Fold', 'Thorax', 'Ovipositor'],
    rarePart: '🧵 Cocoon Silk', rareMaterialKey: 'cocoon_silk',
    drops: [
      { mat: 'cocoon_silk', qty: [2, 3], rate: 0.7 },
      { mat: 'fallen_ash', qty: [1, 3], rate: 0.6 },
      { mat: 'divine_shard', qty: [1, 1], rate: 0.15 },
    ],
    lore: 'Cocoon Maiden yang sudah membuka sayapnya dan kehilangan regenerasi.',
  },
  'dreadmyte': {
    id: 'dreadmyte', name: 'Dreadmyte', rank: 3, minRank: 3, threat: 24,
    hp: 1900, atk: 85, def: 26,
    weak: ['divine'], resist: ['spark'], immune: [],
    parts: ['Cortex', 'Eye Cluster', 'Mandible'],
    rarePart: '🧠 Dreadmyte Nerve', rareMaterialKey: 'dreadmyte_nerve',
    drops: [
      { mat: 'dreadmyte_nerve', qty: [1, 1], rate: 0.45 },
      { mat: 'divine_shard', qty: [1, 2], rate: 0.4 },
      { mat: 'aragami_shell', qty: [2, 4], rate: 0.8 },
    ],
    lore: 'Aragami besar dengan pertahanan lapisan tinggi. Sangat berbahaya.',
  },
  'vajra': {
    id: 'vajra', name: 'Ashlands Vajra', rank: 2, minRank: 2, threat: 20,
    hp: 1400, atk: 65, def: 18,
    weak: ['freeze', 'divine'], resist: ['spark'], immune: [],
    parts: ['Tail', 'Jaw', 'Wing Membrane'],
    rarePart: '⚙️ Vajra Module', rareMaterialKey: 'vajra_module',
    drops: [
      { mat: 'spark_node', qty: [1, 3], rate: 0.6 },
      { mat: 'aragami_shell', qty: [2, 4], rate: 0.9 },
      { mat: 'vajra_module', qty: [1, 1], rate: 0.25 },
    ],
    lore: 'Aragami superpower yang memancarkan listrik. Unit ini licik dan cepat.',
  },
  'quadriga': {
    id: 'quadriga', name: 'Ashlands Quadriga', rank: 3, minRank: 3, threat: 26,
    hp: 1800, atk: 88, def: 28,
    weak: ['spark', 'blaze'], resist: ['divine'], immune: [],
    parts: ['Wing', 'Carapace Plate', 'Sensor Core'],
    rarePart: '🗡️ Quadriga Wingblade', rareMaterialKey: 'quadriga_blade',
    drops: [
      { mat: 'quadriga_blade', qty: [1, 1], rate: 0.4 },
      { mat: 'spark_node', qty: [1, 3], rate: 0.7 },
      { mat: 'oracle_cell', qty: [1, 2], rate: 0.3 },
    ],
    lore: 'Unit bersayap dengan radar berputar. Tipu saja, tapi agresif.',
  },

/* ================= MID GAME (rank 4-6) ================= */
  'fallen-vajra': {
    id: 'fallen-vajra', name: 'Fallen Vajra', rank: 4, minRank: 4, threat: 32,
    hp: 2600, atk: 105, def: 40,
    weak: ['freeze', 'divine'], resist: ['spark'], immune: [],
    parts: ['Tail', 'Jaw', 'Wing Membrane', 'Thunder Sac'],
    rarePart: '⚙️ Vajra Module', rareMaterialKey: 'vajra_module',
    drops: [
      { mat: 'vajra_module', qty: [1, 2], rate: 0.4 },
      { mat: 'fallen_ash', qty: [2, 4], rate: 0.65 },
      { mat: 'spark_node', qty: [2, 4], rate: 0.6 },
    ],
    lore: 'Vajra yang sudah jatuh dan kehilangan kontrol. Listiknya jadi liar.',
  },
  'dyaus-pita': {
    id: 'dyaus-pita', name: 'Dyaus Pita', rank: 5, minRank: 5, threat: 40,
    hp: 3400, atk: 140, def: 58,
    weak: ['blaze'], resist: ['freeze'], immune: ['divine', 'spark'],
    parts: ['Divine Nucleus', 'Sacred Crest', 'Judgment Limb'],
    rarePart: '🌑 Dyaus Pita Essence', rareMaterialKey: 'dyapus_essence',
    drops: [
      { mat: 'dyapus_essence', qty: [1, 1], rate: 0.3 },
      { mat: 'divine_shard', qty: [2, 4], rate: 0.7 },
      { mat: 'god_arc_alloy', qty: [1, 2], rate: 0.4 },
    ],
    lore: 'Namanya sama dengan dewa Yunani Hades. Unit pemburu paling elite.',
  },
  'prithvi-mata': {
    id: 'prithvi-mata', name: 'Prithvi Mata', rank: 5, minRank: 5, threat: 42,
    hp: 3800, atk: 148, def: 70,
    weak: ['spark', 'freeze'], resist: ['blaze'], immune: [],
    parts: ['Stone Core', 'Carapace', 'Root Tendril'],
    rarePart: '🪨 Prithvi Mata Core', rareMaterialKey: 'prithvi_core',
    drops: [
      { mat: 'prithvi_core', qty: [1, 1], rate: 0.35 },
      { mat: 'god_arc_alloy', qty: [2, 3], rate: 0.5 },
      { mat: 'aragami_shell', qty: [3, 5], rate: 0.9 },
    ],
    lore: 'Aragami batu raksasa. Armor-nya harus dihancurkan dengan hantaman Crush.',
  },
  'borg-camlann': {
    id: 'borg-camlann', name: 'Borg Camlann', rank: 4, minRank: 4, threat: 35,
    hp: 2800, atk: 112, def: 48,
    weak: ['freeze'], resist: ['blaze', 'divine'], immune: ['spark'],
    parts: ['Singulariti Core', 'Leg Assembly', 'Crown Circuit'],
    rarePart: '🟣 Borg Camlann Core', rareMaterialKey: 'camlann_core',
    drops: [
      { mat: 'camlann_core', qty: [1, 1], rate: 0.32 },
      { mat: 'divine_shard', qty: [1, 3], rate: 0.55 },
      { mat: 'god_arc_alloy', qty: [1, 3], rate: 0.45 },
    ],
    lore: 'Prototipe aragami generasi ketiga yang mengikat diri ke Singulariti.',
  },
  'fallen-camlann-blaze': {
    id: 'fallen-camlann-blaze', name: 'Fallen Camlann (Blaze)', rank: 5, minRank: 5, threat: 41,
    hp: 3600, atk: 142, def: 62,
    weak: ['freeze'], resist: ['blaze', 'divine'], immune: ['spark'],
    parts: ['Singulariti Core', 'Crown Circuit', 'Flame Vent'],
    rarePart: '🟣 Borg Camlann Core', rareMaterialKey: 'camlann_core',
    drops: [
      { mat: 'camlann_core', qty: [1, 1], rate: 0.34 },
      { mat: 'fallen_ash', qty: [2, 4], rate: 0.7 },
      { mat: 'blaze_cell', qty: [2, 4], rate: 0.6 },
    ],
    lore: 'Borg Camlann yang jatuh dan berubah menjadi tipe Blaze.',
  },
  'fallen-camlann-freeze': {
    id: 'fallen-camlann-freeze', name: 'Fallen Camlann (Freeze)', rank: 5, minRank: 5, threat: 41,
    hp: 3900, atk: 138, def: 68,
    weak: ['blaze'], resist: ['freeze', 'divine'], immune: ['spark'],
    parts: ['Singulariti Core', 'Crown Circuit', 'Frost Vent'],
    rarePart: '🟣 Borg Camlann Core', rareMaterialKey: 'camlann_core',
    drops: [
      { mat: 'camlann_core', qty: [1, 1], rate: 0.34 },
      { mat: 'fallen_ash', qty: [2, 4], rate: 0.7 },
      { mat: 'freeze_core', qty: [2, 4], rate: 0.6 },
    ],
    lore: 'Borg Camlann yang jatuh dan berubah menjadi tipe Freeze.',
  },
  'fallen-camlann-spark': {
    id: 'fallen-camlann-spark', name: 'Fallen Camlann (Spark)', rank: 6, minRank: 6, threat: 46,
    hp: 4400, atk: 168, def: 74,
    weak: ['divine'], resist: ['spark', 'blaze'], immune: [],
    parts: ['Singulariti Core', 'Crown Circuit', 'Arc Node'],
    rarePart: '🟣 Borg Camlann Core', rareMaterialKey: 'camlann_core',
    drops: [
      { mat: 'camlann_core', qty: [1, 2], rate: 0.4 },
      { mat: 'fallen_ash', qty: [3, 5], rate: 0.75 },
      { mat: 'spark_node', qty: [3, 5], rate: 0.7 },
    ],
    lore: 'Borg Camlann Fallen paling berbahaya. Voltase-nya melebihi batas aman.',
  },
  'fallen-quadriga': {
    id: 'fallen-quadriga', name: 'Fallen Quadriga', rank: 4, minRank: 4, threat: 36,
    hp: 3000, atk: 118, def: 52,
    weak: ['spark', 'blaze'], resist: ['divine'], immune: [],
    parts: ['Wing', 'Carapace Plate', 'Sensor Core', 'Rotor Blade'],
    rarePart: '🗡️ Quadriga Wingblade', rareMaterialKey: 'quadriga_blade',
    drops: [
      { mat: 'quadriga_blade', qty: [1, 2], rate: 0.45 },
      { mat: 'fallen_ash', qty: [1, 3], rate: 0.6 },
      { mat: 'oracle_cell', qty: [1, 3], rate: 0.4 },
    ],
    lore: 'Quadriga yang jatuh, sayapnya jadi berputar tanpa kendali.',
  },
  'sariel': {
    id: 'sariel', name: 'Ashlands Sariel', rank: 4, minRank: 4, threat: 34,
    hp: 2900, atk: 115, def: 50,
    weak: ['divine'], resist: ['freeze', 'blaze'], immune: [],
    parts: ['Halo Wing', 'Luminous Organ', 'Optic Node'],
    rarePart: '💠 Sariel Crystal', rareMaterialKey: 'sariel_crystal',
    drops: [
      { mat: 'sariel_crystal', qty: [1, 1], rate: 0.4 },
      { mat: 'divine_shard', qty: [1, 3], rate: 0.55 },
      { mat: 'god_arc_alloy', qty: [1, 2], rate: 0.35 },
    ],
    lore: 'Pendahulu yang menyegel dirinya sendiri di Ashlands untuk mencegah kebocoran Briefing Divine.',
  },
  'fallen-sariel': {
    id: 'fallen-sariel', name: 'Fallen Sariel', rank: 5, minRank: 5, threat: 44,
    hp: 4200, atk: 155, def: 66,
    weak: ['divine'], resist: ['freeze', 'blaze', 'spark'], immune: [],
    parts: ['Halo Wing', 'Luminous Organ', 'Optic Node', 'Seal Core'],
    rarePart: '💠 Sariel Crystal', rareMaterialKey: 'sariel_crystal',
    drops: [
      { mat: 'sariel_crystal', qty: [1, 2], rate: 0.5 },
      { mat: 'divine_shard', qty: [2, 4], rate: 0.7 },
      { mat: 'nightmare_core', qty: [1, 1], rate: 0.12 },
    ],
    lore: 'Sariel yang membobol segelnya sendiri. Cahaya yang dipancarkan masih menyakitkan.',
  },
  'gabora': {
    id: 'gabora', name: 'Ashlands Gabora', rank: 5, minRank: 5, threat: 43,
    hp: 4000, atk: 150, def: 78,
    weak: ['freeze'], resist: ['blaze'], immune: [],
    parts: ['Hide Layer', 'Thermal Core', 'Foreclaw'],
    rarePart: '🟠 Gabora Core', rareMaterialKey: 'gabora_core',
    drops: [
      { mat: 'gabora_core', qty: [1, 1], rate: 0.38 },
      { mat: 'gabora_hide', qty: [1, 3], rate: 0.6 },
      { mat: 'freeze_core', qty: [2, 3], rate: 0.5 },
    ],
    lore: 'Aragami berambut tebal. Bulunya menjadi pelindung alami terhadap api.',
  },
  'fallen-gabora': {
    id: 'fallen-gabora', name: 'Fallen Gabora', rank: 6, minRank: 6, threat: 48,
    hp: 4800, atk: 172, def: 88,
    weak: ['freeze', 'divine'], resist: ['blaze'], immune: [],
    parts: ['Hide Layer', 'Thermal Core', 'Foreclaw', 'Blast Vent'],
    rarePart: '🟠 Gabora Core', rareMaterialKey: 'gabora_core',
    drops: [
      { mat: 'gabora_core', qty: [1, 2], rate: 0.45 },
      { mat: 'fallen_ash', qty: [2, 4], rate: 0.7 },
      { mat: 'god_arc_alloy', qty: [2, 3], rate: 0.45 },
    ],
    lore: 'Gabora yang jatuh dan bisa memuntahkan ledakan panas dari tubuhnya.',
  },
  'tezcatlipoca': {
    id: 'tezcatlipoca', name: 'Tezcatlipoca', rank: 6, minRank: 6, threat: 50,
    hp: 5200, atk: 180, def: 92,
    weak: ['blaze', 'divine'], resist: ['spark'], immune: ['freeze'],
    parts: ['Mirror Gland', 'Smoke Vent', 'Obsidian Fang', 'Tail Blade'],
    rarePart: '🧪 Tezcatlipoca Venom', rareMaterialKey: 'tezcatlipoca_venom',
    drops: [
      { mat: 'tezcatlipoca_venom', qty: [1, 2], rate: 0.42 },
      { mat: 'divine_shard', qty: [2, 4], rate: 0.7 },
      { mat: 'nightmare_core', qty: [1, 1], rate: 0.15 },
    ],
    lore: 'Namanya berasal dari dewa aztec. Racunnya mampu mengikis armor God Arc.',
  },

  /* ================= END GAME (rank 7-10) ================= */
  'aether': {
    id: 'aether', name: 'Ashlands Aether', rank: 7, minRank: 7, threat: 58,
    hp: 6000, atk: 205, def: 110,
    weak: ['blaze', 'spark'], resist: ['freeze'], immune: [],
    parts: ['Mist Core', 'Veil Wing', 'Pressure Node'],
    rarePart: '🌫️ Aether Essence', rareMaterialKey: 'aether_essence',
    drops: [
      { mat: 'aether_essence', qty: [1, 2], rate: 0.4 },
      { mat: 'divine_shard', qty: [2, 4], rate: 0.7 },
      { mat: 'nightmare_core', qty: [1, 1], rate: 0.15 },
    ],
    lore: 'Aragami kabut. Sulit dihantam karena badannya sering berubah wujud.',
  },
  'ouroboros': {
    id: 'ouroboros', name: 'Ashlands Ouroboros', rank: 7, minRank: 7, threat: 60,
    hp: 6600, atk: 215, def: 120,
    weak: ['spark'], resist: ['blaze', 'freeze'], immune: [],
    parts: ['Coil Segment', 'Venom Fang', 'Cyclic Heart'],
    rarePart: '🐍 Ouroboros Scale', rareMaterialKey: 'ouroboros_scale',
    drops: [
      { mat: 'ouroboros_scale', qty: [1, 2], rate: 0.38 },
      { mat: 'god_arc_alloy', qty: [2, 4], rate: 0.55 },
      { mat: 'divine_shard', qty: [2, 4], rate: 0.65 },
    ],
    lore: 'Aragami ular yang memakan ekornya sendiri. Siklusnya tidak pernah berakhir.',
  },
  'fallen-ouroboros': {
    id: 'fallen-ouroboros', name: 'Fallen Ouroboros', rank: 8, minRank: 8, threat: 66,
    hp: 7800, atk: 245, def: 140,
    weak: ['blaze'], resist: ['freeze', 'divine'], immune: ['spark'],
    parts: ['Coil Segment', 'Venom Fang', 'Cyclic Heart', 'Split Maw'],
    rarePart: '🐍 Ouroboros Scale', rareMaterialKey: 'ouroboros_scale',
    drops: [
      { mat: 'ouroboros_scale', qty: [1, 3], rate: 0.45 },
      { mat: 'fallen_ash', qty: [3, 5], rate: 0.7 },
      { mat: 'nightmare_core', qty: [1, 1], rate: 0.18 },
    ],
    lore: 'Ouroboros yang jatuh. Tubuhnya kini terbelah dan bisa melingkar dua kali.',
  },
  'amaterasu': {
    id: 'amaterasu', name: 'Amaterasu', rank: 8, minRank: 8, threat: 70,
    hp: 8200, atk: 260, def: 150,
    weak: ['freeze', 'divine'], resist: ['blaze'], immune: ['spark'],
    parts: ['Solar Crest', 'Ember Core', 'Halo Ring'],
    rarePart: '☀️ Amaterasu Ember', rareMaterialKey: 'amaterasu_ember',
    drops: [
      { mat: 'amaterasu_ember', qty: [1, 2], rate: 0.4 },
      { mat: 'divine_shard', qty: [3, 5], rate: 0.72 },
      { mat: 'nightmare_core', qty: [1, 1], rate: 0.2 },
    ],
    lore: 'Dewi matahari. Panasnya bisa mencairkan baja God Arc dalam hitungan detik.',
  },
  'hannibal': {
    id: 'hannibal', name: 'Hannibal', rank: 8, minRank: 8, threat: 72,
    hp: 8600, atk: 272, def: 160,
    weak: ['freeze', 'divine'], resist: ['blaze'], immune: [],
    parts: ['Carapace', 'Cannon Maw', 'Tail Rotor', 'Core Chamber'],
    rarePart: '🛡️ Hannibal Scale', rareMaterialKey: 'hannibal_scale',
    drops: [
      { mat: 'hannibal_scale', qty: [1, 2], rate: 0.4 },
      { mat: 'god_arc_alloy', qty: [2, 4], rate: 0.6 },
      { mat: 'divine_shard', qty: [2, 4], rate: 0.65 },
    ],
    lore: 'Aragami berat dengan armor kristal. Meriamnya bisa menembus formasi.',
  },
  'phantom-hannibal': {
    id: 'phantom-hannibal', name: 'Phantom Hannibal', rank: 9, minRank: 9, threat: 78,
    hp: 9600, atk: 295, def: 172,
    weak: ['divine'], resist: ['freeze', 'blaze'], immune: ['spark'],
    parts: ['Phantom Carapace', 'Split Cannon', 'Echo Wing', 'Core Chamber'],
    rarePart: '👻 Phantom Echo', rareMaterialKey: 'phantom_echo',
    drops: [
      { mat: 'phantom_echo', qty: [1, 2], rate: 0.38 },
      { mat: 'hannibal_scale', qty: [1, 2], rate: 0.35 },
      { mat: 'nightmare_core', qty: [1, 1], rate: 0.22 },
    ],
    lore: 'Hannibal yang berubah menjadi bayangan. Tubuhnya bisa mengganda tiga.',
  },
  'corrosive-hannibal': {
    id: 'corrosive-hannibal', name: 'Corrosive Hannibal', rank: 9, minRank: 9, threat: 82,
    hp: 10400, atk: 315, def: 186,
    weak: ['blaze', 'divine'], resist: ['freeze'], immune: ['spark'],
    parts: ['Acid Gland', 'Dissolve Cannon', 'Carapace', 'Spore Vent'],
    rarePart: '🧫 Corrosive Bile', rareMaterialKey: 'corrosive_bile',
    drops: [
      { mat: 'corrosive_bile', qty: [1, 2], rate: 0.4 },
      { mat: 'hannibal_scale', qty: [1, 3], rate: 0.4 },
      { mat: 'nightmare_core', qty: [1, 2], rate: 0.25 },
    ],
    lore: 'Varian Hannibal yang melumpuhkan musuh dengan asam. Senjata bisa lapuk.',
  },
  'arda-nova': {
    id: 'arda-nova', name: 'Arda Nova', rank: 9, minRank: 9, threat: 85,
    hp: 11000, atk: 330, def: 200,
    // Hanya counter elemen Divine. Blaze & Spark sengaja tidak di-listing
    // (sebelumnya resist Blaze + immune Spark membuat satu-satunya god arc
    // tier 9 (Blaze/Divine) hanya dapat 0.5x sehingga 0% win rate).
    weak: ['divine'], resist: ['blaze'], immune: ['spark'],
    parts: ['Singulariti Core', 'Nova Chamber', 'Gravity Distortion'],
    rarePart: '☄️ Arda Nova Core', rareMaterialKey: 'arda_nova_core',
    drops: [
      { mat: 'arda_nova_core', qty: [1, 1], rate: 0.3 },
      { mat: 'nightmare_core', qty: [1, 2], rate: 0.3 },
      { mat: 'divine_shard', qty: [3, 5], rate: 0.75 },
    ],
    lore: 'Boss final God Eater Burst. Ledakan singularitinya mustahil dicegah.',
  },
  'fallen-arda-nova': {
    id: 'fallen-arda-nova', name: 'Fallen Arda Nova', rank: 10, minRank: 10, threat: 92,
    hp: 12200, atk: 348, def: 215,
    weak: ['blaze', 'divine'], resist: ['freeze'], immune: ['spark'],
    parts: ['Singulariti Core', 'Nova Chamber', 'Corrupted Crest'],
    rarePart: '☄️ Arda Nova Core', rareMaterialKey: 'arda_nova_core',
    drops: [
      { mat: 'arda_nova_core', qty: [1, 2], rate: 0.35 },
      { mat: 'nightmare_core', qty: [2, 3], rate: 0.4 },
      { mat: 'divine_shard', qty: [3, 5], rate: 0.8 },
    ],
    lore: 'Arda Nova yang sudah Fallen. Penghancur dalam bentuk yang lebih mengerikan.',
  },
  'poseidon': {
    id: 'poseidon', name: 'Poseidon', rank: 10, minRank: 10, threat: 95,
    hp: 11600, atk: 342, def: 208,
    weak: ['blaze'], resist: ['freeze', 'divine'], immune: ['spark'],
    parts: ['Trident Core', 'Tidal Crown', 'Abyssal Guard'],
    rarePart: '🔱 Poseidon Shard', rareMaterialKey: 'poseidon_shard',
    drops: [
      { mat: 'poseidon_shard', qty: [1, 2], rate: 0.32 },
      { mat: 'nightmare_core', qty: [2, 3], rate: 0.38 },
      { mat: 'divine_shard', qty: [3, 5], rate: 0.78 },
    ],
    lore: 'Dewa laut dari mitologi Yunani. Menguasai arus dan pusat badai.',
  },
  'zeus': {
    id: 'zeus', name: 'Zeus', rank: 10, minRank: 10, threat: 98,
    hp: 12400, atk: 356, def: 212,
    weak: ['freeze'], resist: ['spark', 'blaze'], immune: ['divine'],
    parts: ['Thunder Core', 'Storm Crown', 'Olympus Guard'],
    rarePart: '🌩️ Zeus Thunder', rareMaterialKey: 'zeus_thunder',
    drops: [
      { mat: 'zeus_thunder', qty: [1, 2], rate: 0.32 },
      { mat: 'nightmare_core', qty: [2, 3], rate: 0.4 },
      { mat: 'god_arc_alloy', qty: [3, 5], rate: 0.7 },
    ],
    lore: 'Raja para dewa. Petiknya bisa membakar formasi Fenrir dalam sekali tembak.',
  },
  'hera': {
    id: 'hera', name: 'Hera', rank: 10, minRank: 10, threat: 100,
    hp: 13000, atk: 365, def: 220,
    weak: ['spark', 'blaze'], resist: ['divine', 'freeze'], immune: [],
    parts: ['Crown Core', 'Judgement Wing', 'Sanctum Guard'],
    rarePart: '👑 Hera Crest', rareMaterialKey: 'hera_crest',
    drops: [
      { mat: 'hera_crest', qty: [1, 1], rate: 0.3 },
      { mat: 'nightmare_core', qty: [2, 4], rate: 0.42 },
      { mat: 'divine_shard', qty: [4, 6], rate: 0.85 },
    ],
    lore: 'Permaisuri Olympus. Menghukum God Eater yang berani kabur dari laporan misi.',
  },
};

/* ============================================================
 *  1.9 RESEP CRAFT (God Arc Maintenance Bay)
 * ============================================================
 *  Setiap resep memakai material dari Aragami yang sesuai
 *  tier-nya. rank = rank God Eater minimum, fc = biaya FC.
 */
const RECIPES = {
  /* ---------- Tier 1-2 ---------- */
  long_blade: {
    out: 'long_blade', rank: 1, fc: 120,
    cost: { blaze_cell: 3, aragami_shell: 2 },
    note: 'Upgrade Short Blade jadi jangkauan panjang.',
  },
  variant_scythe: {
    out: 'variant_scythe', rank: 2, fc: 180,
    cost: { freeze_core: 3, aragami_shell: 2, spark_node: 1 },
    note: 'Serangan Pierce, cocok untuk menusuk core Aragami.',
  },
  blast_gun: {
    out: 'blast_gun', rank: 2, fc: 200,
    cost: { blaze_cell: 4, oracle_cell: 1 },
    note: 'Gun AOE, sekali tembak area rusak semua.',
  },
  aegis_shield: {
    out: 'aegis_shield', rank: 2, fc: 150,
    cost: { aragami_shell: 4, blaze_cell: 1 },
    note: 'Ganti perisai standar ke gard 20%.',
  },
  zygote_blade: {
    out: 'zygote_blade', rank: 2, fc: 210,
    cost: { zygote_plasma: 3, aragami_shell: 3 },
    note: 'Bilah embrio, lentur dan ringan.',
  },

  /* ---------- Tier 3-4 ---------- */
  sniper_gun: {
    out: 'sniper_gun', rank: 3, fc: 260,
    cost: { freeze_core: 3, spark_node: 2 },
    note: 'Critical tinggi di weakpoint Aragami.',
  },
  buster_blade: {
    out: 'buster_blade', rank: 3, fc: 280,
    cost: { divine_shard: 2, aragami_shell: 4 },
    note: 'Serangan Crush + Part Break rate tinggi.',
  },
  dreadmyte_lance: {
    out: 'dreadmyte_lance', rank: 3, fc: 300,
    cost: { dreadmyte_nerve: 2, divine_shard: 1, spark_node: 2 },
    note: 'Tombak sinaps, bisa melumpuhkan target saat menusuk.',
  },
  charge_spear: {
    out: 'charge_spear', rank: 4, fc: 340,
    cost: { spark_node: 4, oracle_cell: 2, god_arc_alloy: 1 },
    note: 'Pierce berat, tembus armor tebal.',
  },
  sariel_wingblade: {
    out: 'sariel_wingblade', rank: 4, fc: 420,
    cost: { sariel_crystal: 2, divine_shard: 3 },
    note: 'Tebasan suci dari sayap Sariel.',
  },
  camlann_railgun: {
    out: 'camlann_railgun', rank: 4, fc: 450,
    cost: { camlann_core: 1, oracle_cell: 3, spark_node: 3 },
    note: 'Railgun dari inti Singulariti Borg Camlann.',
  },

  /* ---------- Tier 5-6 ---------- */
  heavy_moon: {
    out: 'heavy_moon', rank: 5, fc: 520,
    cost: { god_arc_alloy: 3, camlann_core: 1, divine_shard: 3 },
    note: 'Blade legendaris, butuh Borg Camlann Core.',
  },
  prithvi_maul: {
    out: 'prithvi_maul', rank: 5, fc: 600,
    cost: { prithvi_core: 1, god_arc_alloy: 3, aragami_shell: 5 },
    note: 'Palu batu, hantaman Crush yang menghancurkan armor.',
  },
  tezcatlipoca_fang: {
    out: 'tezcatlipoca_fang', rank: 6, fc: 720,
    cost: { tezcatlipoca_venom: 2, divine_shard: 4, nightmare_core: 1 },
    note: 'Taring beracun, weaken armor musuh secara bertahap.',
  },
  ouroboros_railgun: {
    out: 'ouroboros_railgun', rank: 7, fc: 900,
    cost: { ouroboros_scale: 2, nightmare_core: 1, oracle_cell: 4 },
    note: 'Railgun siklikal untuk target rank 8-9.',
  },
  amaterasu_edge: {
    out: 'amaterasu_edge', rank: 8, fc: 1100,
    cost: { amaterasu_ember: 2, nightmare_core: 2, divine_shard: 5 },
    note: 'Bilah bara, wajib punya Amaterasu Ember.',
  },

  /* ---------- Tier 8-10 ---------- */
  hannibal_bulwark: {
    out: 'hannibal_bulwark', rank: 8, fc: 1200,
    cost: { hannibal_scale: 3, god_arc_alloy: 4 },
    note: 'Perisai tier atas: gard 50% + kritik 20%.',
  },
  hannibal_cannon: {
    out: 'hannibal_cannon', rank: 8, fc: 1250,
    cost: { hannibal_scale: 2, nightmare_core: 1, blaze_cell: 6 },
    note: 'Blast Gun berat dari meriam Hannibal.',
  },
  ouroboros_ring: {
    out: 'ouroboros_ring', rank: 7, fc: 950,
    cost: { ouroboros_scale: 2, divine_shard: 3, oracle_cell: 3 },
    note: 'Cincin siklikal: gard 44% + kritik 15%.',
  },
  phantom_edge: {
    out: 'phantom_edge', rank: 9, fc: 1600,
    cost: { phantom_echo: 2, nightmare_core: 2, hannibal_scale: 2 },
    note: 'Bilah bayangan dengan critical rate sangat tinggi.',
  },
  corrosive_maul: {
    out: 'corrosive_maul', rank: 9, fc: 1700,
    cost: { corrosive_bile: 2, nightmare_core: 2, tezcatlipoca_venom: 2 },
    note: 'Palu asam, damage Shredder untuk armor berat.',
  },
  arda_nova_blade: {
    out: 'arda_nova_blade', rank: 9, fc: 1900,
    cost: { arda_nova_core: 1, nightmare_core: 3, divine_shard: 6 },
    note: 'Blade singulariti, hanya dari Arda Nova.',
  },
  arda_nova_gun: {
    out: 'arda_nova_gun', rank: 9, fc: 1950,
    cost: { arda_nova_core: 1, nightmare_core: 3, god_arc_alloy: 5 },
    note: 'Orbit gun singulariti, ledakan setara bom.',
  },
  poseidon_trident: {
    out: 'poseidon_trident', rank: 10, fc: 2400,
    cost: { poseidon_shard: 2, nightmare_core: 4, divine_shard: 8 },
    note: 'Trident dewa laut, kontrol arus di setiap serangan.',
  },
  zeus_lance: {
    out: 'zeus_lance', rank: 10, fc: 2500,
    cost: { zeus_thunder: 2, nightmare_core: 4, god_arc_alloy: 6 },
    note: 'Tombak petir dewa, voltase tertinggi.',
  },
  hera_spear: {
    out: 'hera_spear', rank: 10, fc: 2600,
    cost: { hera_crest: 1, nightmare_core: 5, divine_shard: 10 },
    note: 'Tombang dewi, hanya bisa dirakit dengan Hera Crest.',
  },
  hera_beam_gun: {
    out: 'hera_beam_gun', rank: 10, fc: 2700,
    cost: { hera_crest: 1, nightmare_core: 5, oracle_cell: 8 },
    note: 'Senapan dewa, sinar terkonsentrasi terkuat.',
  },
  zeus_thunder_gun: {
    out: 'zeus_thunder_gun', rank: 10, fc: 2650,
    cost: { zeus_thunder: 2, nightmare_core: 4, spark_node: 10 },
    note: 'Senapan petir beramun, volley cepat.',
  },
  amaterasu_barrier: {
    out: 'amaterasu_barrier', rank: 8, fc: 1150,
    cost: { amaterasu_ember: 2, divine_shard: 4, oracle_cell: 4 },
    note: 'Barrier bara, gard 38% + kritik 10%.',
  },
};

/* ---------- 1.10 EQUIPMENT STARTER ---------- */
const STARTER_LOADOUT = {
  blade: 'short_blade',
  gun: 'assault_gun',
  shield: 'standard_shield',
};

module.exports = {
  ELEMENTS,
  ATTACK_TYPES,
  GUN_TYPES,
  RANKS,
  MATERIALS,
  WEAPONS,
  NPC_PARTNERS,
  ARAGAMI,
  RECIPES,
  STARTER_LOADOUT,
};
