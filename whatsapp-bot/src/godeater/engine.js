'use strict';

/**
 * ============================================================
 *  MODULE 2 - COMBAT MECHANICS & BALANCING ENGINE
 * ============================================================
 *  Simulasi satu ".hunt" lengkap dari awal sampai KO / timeout.
 *
 *  Rumus utama (deterministik, hanya ada variance RNG kecil):
 *    Total_DMG = ((Weapon_ATK * Physical_Multiplier)
 *                 + (Element_ATK * Element_Multiplier))
 *                 * Burst_Multiplier
 *
 *  Party scaling (co-op manusia):
 *    Aragami_HP = Base_HP * (1 + (Human_Players - 1) * 0.5)
 *
 *  Burst Mode (Devour):
 *    Lv.1  +20% ATK, +10% OP gain
 *    Lv.2  +35% ATK, +20% OP gain, +10% DEF
 *    Lv.3  +50% ATK, +35% OP gain, +20% DEF, regen 5%/turn
 *  Burst berlangsung 3 turn sejak Devour.
 * ============================================================
 */

const {
  ATTACK_TYPES,
  GUN_TYPES,
  WEAPONS,
  NPC_PARTNERS,
  ARAGAMI,
} = require('./data');

const MAX_TURNS_BASE = 10;
const MELEE_OP_GAIN = 25;
const OP_MAX = 100;
const OP_GUN_TRIGGER = 80;
const VARIANCE = 0.1; // ±10%
const PART_BREAK_BASE = 0.35;
const PART_BREAK_DEF_CUT = 0.15;
const DEVOUR_BASE = 0.28;

/**
 * Kurva mitigasi DEF.
 * Divisor dinaikkan supaya DEF tinggi tetap terasa berat tanpa
 * membuat semua boss high-DEF jadi sama (dulu cap 0.6 membuat
 * def 40 dan def 220 sama-sama jadi 40% damage).
 */
const DEF_DIVISOR = 300;
const DEF_CAP = 0.72;

function defFactor(def, broken = false) {
  const mitigation = Math.min(def / (def + DEF_DIVISOR), DEF_CAP);
  return 1 - mitigation * (broken ? 1 - PART_BREAK_DEF_CUT : 1);
}

/**
 * Batas turn per pertarungan mengikuti ukuran target, supaya
 * boss besar tetap bisa dikuras dalam satu kali hunt.
 * Rank 10 butuh ~40 turn agar HP 13.000 bisa ditembus party
 * dengan God Arc tier akhir.
 */
function maxTurnsFor(aragamiRank) {
  return Math.min(40, MAX_TURNS_BASE + aragamiRank * 3);
}

const BURST = {
  1: { atk: 0.2, op: 0.1, def: 0, regen: 0 },
  2: { atk: 0.35, op: 0.2, def: 0.1, regen: 0 },
  3: { atk: 0.5, op: 0.35, def: 0.2, regen: 0.05 },
};

/* ---------- util angka ---------- */
const clamp = (v, min, max) => Math.max(min, Math.min(max, v));
const randInt = (min, max) => Math.floor(Math.random() * (max - min + 1)) + min;
const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];
const chance = (p) => Math.random() < p;

/** Variance ±10% (satu-satunya sumber ketidakpastian di damage) */
function variance(value) {
  const f = 1 + (Math.random() * 2 - 1) * VARIANCE;
  return Math.max(1, Math.round(value * f));
}

/* ---------- matchup elemen ---------- */
/**
 * 1.5x = weakness, 1.0x = neutral, 0.5x = resistant
 * Immune = 0.25x (bukan 0, supaya fight tetap selesai & ada spectacle)
 */
function elementMultiplier(aragami, element) {
  if (!element) return 1;
  if (aragami.immune?.includes(element)) return 0.25;
  if (aragami.weak?.includes(element)) return 1.5;
  if (aragami.resist?.includes(element)) return 0.5;
  return 1;
}

function elementLabel(mult) {
  if (mult >= 1.5) return 'WEAKNESS!';
  if (mult <= 0.25) return 'IMMUNE!';
  if (mult <= 0.5) return 'RESIST';
  return '';
}

/* ============================================================
 *  PEMBANGUN KOMBATAN
 * ============================================================ */

/**
 * Stats gabungan God Eater manusia.
 * Rank memberi base stat, God Arc menambah ATK & guard.
 */
function buildHuman(player, rankInfo) {
  const blade = WEAPONS[player.loadout.blade] || WEAPONS.short_blade;
  const gun = WEAPONS[player.loadout.gun] || WEAPONS.assault_gun;
  const shield = WEAPONS[player.loadout.shield] || WEAPONS.standard_shield;

  return {
    kind: 'human',
    id: player.jid,
    name: player.name,
    isLeader: false,
    blade,
    gun,
    gunType: GUN_TYPES[gun.gun] || GUN_TYPES.assault,
    shield,
    maxHp: rankInfo.hp,
    hp: rankInfo.hp,
    atk: rankInfo.atk + blade.atk,
    def: rankInfo.def + Math.floor(shield.guard / 4),
    op: 0,
    burst: 0,
    burstTurns: 0,
    devourCount: 0,
    alive: true,
  };
}

/** NPC partner: stats rank leader + pengali specialize-nya */
function buildNpc(npcId, rankInfo) {
  const n = NPC_PARTNERS[npcId];
  return {
    kind: 'npc',
    id: n.id,
    name: n.name,
    npc: n,
    skill: n.skill,
    isLeader: false,
    npcRef: n,
    maxHp: Math.round(rankInfo.hp * n.hpMul),
    hp: Math.round(rankInfo.hp * n.hpMul),
    atk: Math.round((rankInfo.atk + 12) * n.atkMul),
    def: Math.round(rankInfo.def * n.defMul),
    op: 0,
    burst: 0,
    burstTurns: 0,
    devourCount: 0,
    alive: true,
  };
}

/**
 * Susun party final: manusia (1..4) + NPC pengisi slot kosong.
 * Semua slug kosong diisi NPC fallback supaya party tidak pernah
 * cuma 1 orang (bila solo, otomatis Alisa/Lindow/Soma).
 */
function buildParty(humans, rankInfo, npcOrder) {
  const party = humans.map((h) => buildHuman(h, rankInfo));
  party[0].isLeader = true;

  const slots = Math.max(0, 4 - party.length);
  const fill = [];
  for (const id of npcOrder) {
    if (fill.length >= slots) break;
    if (party.some((p) => p.id === id)) continue;
    fill.push(id);
  }
  // Fallback otomatis kalau NPC manual tidak cukup / tidak ada
  if (fill.length < slots) {
    for (const id of ['alisa', 'lindow', 'soma', 'kota', 'sakuya']) {
      if (fill.length >= slots) break;
      if (fill.includes(id) || party.some((p) => p.id === id)) continue;
      fill.push(id);
    }
  }
  for (const id of fill) party.push(buildNpc(id, rankInfo));

  return { party, npcFilled: fill.length };
}

/* ============================================================
 *  PART BREAK & DEVOUR
 * ============================================================ */

/**
 * Part Break roll: 35% base + bonus tipe senjata + bonus Sakuya.
 * Party sudah dibangun sebelum fungsi ini dipanggil, jadi bonus
 * Sakuya bisa ikut dihitung di sini (sebelumnya hanya ditulis
 * ke aragami.partBreakBoost tapi tidak pernah dibaca).
 */
function rollPartBreak(leader, aragami, party) {
  let p = PART_BREAK_BASE;
  p += ATTACK_TYPES[leader.blade?.type]?.partBreak || 0;
  if (leader.shield?.id === 'reflector_shield') p += 0.05;
  // Sakuya di party menambah peluang Part Break
  const sakuya = (party || []).find((m) => m.skill === 'partbreak');
  if (sakuya) p += 0.15;
  return { triggered: chance(Math.min(p, 0.9)), chance: p };
}

/**
 * Devour: menyerap Aragami, memulihkan HP, memberi Aragami Bullets
 * (OP) dan mengaktifkan Burst Mode selama 3 turn.
 *
 * Syaratnya TIDAK hanya HP leader < 45%: dengan party yang kuat,
 * leader jarang sampai separuh HP, sehingga Devour (mekanik inti
 * God Eater) jadi tidak pernah aktif. Karena itu dicek juga damage
 * kumulatif yang sudah diterima leader.
 */
function tryDevour(leader, aragami) {
  const hpRatio = leader.hp / leader.maxHp;
  const dmgTaken = 1 - hpRatio; // sama dengan rasio HP yang sudah hilang
  if (dmgTaken < 0.3) return null;

  // Peluang naik saat leader kritis, dan naik lagi tiap devour berhasil
  const p = DEVOUR_BASE + (dmgTaken - 0.3) * 0.5 + leader.devourCount * 0.05;
  if (!chance(Math.min(p, 0.85))) return null;

  const heal = Math.round(leader.maxHp * 0.18);
  leader.hp = Math.min(leader.maxHp, leader.hp + heal);
  leader.op = Math.min(OP_MAX, leader.op + 15);
  leader.devourCount += 1;
  leader.burst = Math.min(3, leader.burst + 1);
  leader.burstTurns = 3;
  return { heal, burst: leader.burst };
}

/* ============================================================
 *  AKSI SERANGAN
 * ============================================================ */

/**
 * Serangan melee satu member party.
 * @returns jumlah damage (sudah dikurangi DEF Aragami)
 */
function meleeAttack(actor, aragami) {
  const blade = actor.blade || FALLBACK_BLADE;
  const phys = ATTACK_TYPES[blade.type] || ATTACK_TYPES.cut;
  const elemMult = elementMultiplier(aragami, blade.element);

  const burst = BURST[actor.burst] || null;
  const burstMul = burst ? 1 + burst.atk : 1;

  // Total_DMG = ((Weapon_ATK * Physical_Multiplier)
  //              + (Element_ATK * Element_Multiplier)) * Burst_Multiplier
  const weaponAtk = actor.atk;
  const elementAtk = blade.elementAtk;
  const raw = weaponAtk * phys.mult + elementAtk * elemMult;
  let dmg = raw * burstMul;

  // DEF Aragami (dikurangi 15% bila Part Break terjadi)
  dmg *= defFactor(aragami.def, aragami.broken);
  dmg = variance(dmg);

  // Critical
  let crit = false;
  let critRate = blade.type === 'pierce' ? 0.1 : 0.05;
  if (actor.shield?.id === 'reflector_shield') critRate += 0.15;
  if (chance(critRate)) {
    crit = true;
    dmg = Math.round(dmg * 1.6);
  }

  // Sakuya: naikkan peluang Weakpoint hit (crit)
  aragami.hp -= dmg;
  return { dmg, crit, elemMult, phys: phys.name, blade, burst: actor.burst };
}

/** Serangan gun otomatis saat OP >= 80 */
function gunAttack(actor, aragami) {
  const gun = actor.gun || FALLBACK_GUN;
  const g = GUN_TYPES[gun.gun] || GUN_TYPES.assault;
  const burst = BURST[actor.burst] || null;
  const burstMul = burst ? 1 + burst.atk : 1;
  const elemMult = elementMultiplier(aragami, gun.element);

  let total = 0;
  let crit = false;
  for (let i = 0; i < g.hits; i++) {
    // Sniper fokus ke weakpoint: peluang crit jauh lebih tinggi
    let rate = g.crit;
    if (g.id === 'sniper') rate += 0.25;
    if (actor.shield?.id === 'reflector_shield') rate += 0.15;

    let hit = (gun.atk * g.power + gun.elementAtk * elemMult) * burstMul;
    // Serangan area dikurangi DEF hanya separuh
    hit *= (1 + defFactor(aragami.def, aragami.broken)) / 2;
    hit = variance(hit);
    if (chance(rate)) {
      crit = true;
      hit = Math.round(hit * 1.7);
    }
    total += hit;
  }
  aragami.hp -= total;
  return { dmg: total, crit, gun, gunType: g, opSpent: actor.op };
}

/** Reduksi damage terhadap DEF party (menjadi defence God Eater) */
const PARTY_DEF_DIVISOR = 260;
const PARTY_DEF_CAP = 0.6;

function partyDefFactor(def) {
  return 1 - Math.min(def / (def + PARTY_DEF_DIVISOR), PARTY_DEF_CAP);
}

/** Serangan balasan Aragami ke satu member party */
function aragamiAttack(aragami, target) {
  const burst = BURST[target.burst] || null;
  const defBoost = burst ? burst.def : 0;
  const guard = target.shield?.guard || 0;

  // Part Break memotong DEF *Aragami* (party jadi lebih besar damage-nya),
  // jadi damage balasan ini tidak perlu dikalikan faktor broken.
  let dmg = aragami.atk * (1 - defBoost) * partyDefFactor(target.def);
  dmg *= 1 - clamp(guard / 100, 0, 0.4);
  dmg = variance(dmg);

  target.hp -= dmg;
  if (target.hp <= 0) {
    target.hp = 0;
    target.alive = false;
  }
  return { dmg, target };
}

/** Burst Lv.3: regen 5% max HP per turn */
function burstRegen(actor) {
  const burst = BURST[actor.burst];
  if (!burst || !burst.regen) return 0;
  const heal = Math.round(actor.maxHp * burst.regen);
  actor.hp = Math.min(actor.maxHp, actor.hp + heal);
  return heal;
}

/* Fallback stat untuk NPC (tidak punya God Arc) */
const FALLBACK_BLADE = { name: 'God Arc (Basic)', type: 'cut', element: 'blaze', elementAtk: 5 };
const FALLBACK_GUN = { name: 'Standard Gun', gun: 'assault', element: 'spark', elementAtk: 5, atk: 15 };

/* ============================================================
 *  SIMULASI UTAMA
 * ============================================================ */

/**
 * Jalankan satu ".hunt".
 * @param {object} opts
 *  - leader     : PlayerProfile (pemanggil hunt)
 *  - members    : PlayerProfile[] pemain manusia lain (co-op lobby)
 *  - npcOrder   : string[] urutan NPC pilihan player
 *  - aragamiId  : key database ARAGAMI
 *  - rankInfo   : object rank dari store.rankInfo()
 * @returns object hasil (dipakai report.js untuk log)
 */
function simulate({ leader, members = [], npcOrder = [], aragamiId, rankInfo }) {
  const aragamiBase = ARAGAMI[aragamiId];
  const humans = [leader, ...members];

  // Party scaling: HP Aragami naik 50% per pemain manusia tambahan
  const scale = 1 + (humans.length - 1) * 0.5;
  const aragami = {
    ...aragamiBase,
    maxHp: Math.round(aragamiBase.hp * scale),
    hp: Math.round(aragamiBase.hp * scale),
    broken: false,
    baseDef: aragamiBase.def,
  };

  const { party, npcFilled } = buildParty(humans, rankInfo, npcOrder);
  const captain = party[0];

  // Part Break roll sekali di awal (satu chances per hunt)
  const pb = rollPartBreak(captain, aragami, party);
  aragami.broken = pb.triggered;

  const log = [];
  const push = (turn, text) => log.push({ turn, text });

  let totalDamage = 0;
  let turns = 0;
  let result = 'defeat';
  let partBreakUsed = false;
  let devourCount = 0;
  let peakBurst = 0;
  const maxTurns = maxTurnsFor(aragamiBase.rank || 1);

  for (let turn = 1; turn <= maxTurns; turn++) {
    if (aragami.hp <= 0) break;
    turns = turn;

    /* --- Giliran party (semua anggota bergantian) --- */
    for (const actor of party) {
      if (!actor.alive || aragami.hp <= 0) break;

      // Burst counter + regen
      if (actor.burstTurns > 0) {
        const reg = burstRegen(actor);
        if (reg > 0) push(turn, `${actor.name} Burst Lv.${actor.burst} regenerates +${reg} HP.`);
        actor.burstTurns -= 1;
        if (actor.burstTurns === 0) {
          push(turn, `${actor.name} Burst Mode ends.`);
          // Burst Lv.1 = mode masih "baru" dan boleh naik lagi.
          // Lv.2/3 = mode sudah mastered, tidak di-downgrade kalau
          // Devour berikutnya terjadi setelah Burst habis (pertahankan
          // level agar tidak terlihat "naik-turun" di hunt report).
          if (actor.burst <= 1) actor.burst = 0;
        }
      }
      peakBurst = Math.max(peakBurst, actor.burst);

      /* Melee attack */
      const atk = meleeAttack(actor, aragami);
      totalDamage += atk.dmg;
      const elemTag = atk.elemMult >= 1.5 ? ' [WEAKNESS!]' : atk.elemMult <= 0.5 ? ' [RESIST]' : '';
      const critTag = atk.crit ? ' [CRIT!]' : '';
      const burstTag = atk.burst ? ` [Burst Lv.${atk.burst}]` : '';
      push(
        turn,
        `${actor.name} attacks with ${atk.blade.name}! ${varianceStr(atk.dmg)}${elemTag}${critTag}${burstTag}`
      );

      /* OP gain + auto gun (Blast butuh 100 OP, Assault/Sniper 80) */
      const burst = BURST[actor.burst] || null;
      actor.op = Math.min(OP_MAX, actor.op + Math.round(MELEE_OP_GAIN * (burst ? 1 + burst.op : 1)));
      const gunReady = pickGunReady(actor);
      if (gunReady) {
        const g = gunAttack(actor, aragami);
        totalDamage += g.dmg;
        const overkill = aragami.hp < 0 ? -aragami.hp : 0;
        push(
          turn,
          `🔫 OP MAX! ${actor.name} unleashed ${g.gun.name}! ${varianceStr(g.dmg)} damage${g.crit ? ' [CRIT!]' : ''}${overkill ? ` OVERKILL +${overkill}!` : ''}`
        );
        actor.op = Math.max(0, actor.op - gunReady.opCost);
      }

      /* Devour (leader saja) */
      if (actor.isLeader && aragami.hp > 0) {
        const d = tryDevour(actor, aragami);
        if (d) {
          devourCount += 1;
          push(turn, `💥 DEVOUR SUCCESS! ${actor.name} absorbed ${aragami.name} — healed +${d.heal} HP and entered BURST MODE Lv.${d.burst}!`);
        }
      }

      /* Skill NPC */
      if (actor.kind === 'npc') applyNpcSkill(actor, party, aragami, turn, push);
    }

    if (aragami.hp <= 0) {
      result = 'victory';
      break;
    }

    /* Part Break: increasingly likely for bigger enemies, not a fixed turn 3 */
    if (aragami.broken && !partBreakUsed) {
      // Boss besar butuh lebih banyak turn sebelum part-nya bisa dihancurkan
      const breakTurn = Math.min(maxTurns - 1, 2 + Math.floor((aragamiBase.rank || 1) / 2));
      if (turn >= breakTurn) {
        partBreakUsed = true;
        const part = pick(aragami.parts);
        push(turn, `💥 PART BREAK! ${aragami.name}'s ${part} destroyed! DEF Reduced ${Math.round(PART_BREAK_DEF_CUT * 100)}%.`);
      }
    }

    /* --- Giliran Aragami (Soma menarik aggro) --- */
    const alive = party.filter((p) => p.alive);
    if (!alive.length) {
      result = 'defeat';
      break;
    }
    // Soma (taunt) selalu jadi target utama selama masih hidup
    const taunter = alive.find((p) => p.taunting);
    const target = taunter || pick(alive);
    const counter = aragamiAttack(aragami, target);
    const guardTag = target.shield ? ` (${target.shield.name} absorbed)` : '';
    push(turn, `${aragami.name} retaliates on ${target.name} for ${varianceStr(counter.dmg)}${guardTag}.`);

    if (alive.every((p) => !p.alive)) {
      result = 'defeat';
      break;
    }
  }

  if (aragami.hp <= 0 && result !== 'defeat') result = 'victory';

  return {
    result,
    aragami,
    party,
    captain,
    log,
    turns,
    totalDamage,
    npcFilled,
    partBreak: { triggered: aragami.broken, used: partBreakUsed, chance: pb.chance },
    devourCount,
    peakBurst,
    scale,
  };
}

/** Format angka + tanda panah biar enak dibaca di log */
function varianceStr(dmg) {
  return `[${Math.round(dmg)} DMG]`;
}

/* ============================================================
 *  SKILL NPC PARTNER
 * ============================================================ */

/** Alisa: Heal Bullet, Soma: taunt, Kota: OP regen, Sakuya: part break */
function applyNpcSkill(actor, party, aragami, turn, push) {
  switch (actor.skill) {
    case 'heal': {
      // Alisa menembak member party yang HP-nya paling rendah
      const hurt = party
        .filter((p) => p.alive && p.hp < p.maxHp * 0.7)
        .sort((a, b) => a.hp / a.maxHp - b.hp / b.maxHp)[0];
      if (hurt && chance(0.4)) {
        const heal = 150;
        hurt.hp = Math.min(hurt.maxHp, hurt.hp + heal);
        push(turn, `💚 ${actor.name} fires Heal Bullet! ${hurt.name} restored +${heal} HP.`);
      }
      break;
    }
    case 'taunt': {
      // Soma menarik aggro: selama Soma hidup, Aragami mengprioritaskan dia.
      // Log cukup sekali, bukan tiap turn (hemat baris di hunt report).
      if (!actor.taunting) {
        actor.taunting = true;
        push(turn, `🛡️ ${actor.name} draws aggro — protecting the squad!`);
      }
      break;
    }
    case 'opregen': {
      // Kota mengisi ulang OP party (log cukup turn pertama, biar ringkas)
      for (const p of party) {
        if (p.alive && p.op < OP_MAX) p.op = Math.min(OP_MAX, p.op + 15);
      }
      if (!actor.reported) {
        actor.reported = true;
        push(turn, `🔋 ${actor.name} overcharges Oracle Cell — party OP +15!`);
      }
      break;
    }
    case 'partbreak': {
      // Sakuya menganalisis titik lemah Aragami, Part Break jadi lebih mudah
      aragami.partBreakBoost = (aragami.partBreakBoost || 0) + 0.15;
      if (!actor.reported) {
        actor.reported = true;
        push(turn, `🎯 ${actor.name} analyzes weakpoints — Part Break chance up for the squad!`);
      }
      break;
    }
    case 'devour': {
      // Lindow: peluang devour ekstra (sudah otomatis karena Atk tinggi)
      break;
    }
    default:
      break;
  }
}

/** Gun siap pakai? Blast butuh 100 OP, Assault/Sniper 80 OP. */
function pickGunReady(actor) {
  const gun = actor.gun || FALLBACK_GUN;
  const g = GUN_TYPES[gun.gun] || GUN_TYPES.assault;
  if (actor.op >= g.opCost) return g;
  // fallback: kalau OP cukup 80 tapi gun butuh 100, pakai OP penuh saja
  if (g.opCost > OP_GUN_TRIGGER && actor.op >= OP_GUN_TRIGGER) {
    return { ...g, opCost: actor.op };
  }
  return null;
}

/* ============================================================
 *  DROP & REWARD
 * ============================================================ */

/** Roll material drop dari tabel Aragami */
function rollDrops(aragami, partBreakTriggered) {
  const got = [];
  for (const d of aragami.drops) {
    if (chance(d.rate)) {
      const qty = randInt(d.qty[0], d.qty[1]);
      got.push({ mat: d.mat, qty, fromPartBreak: false });
    }
  }
  // Part Break menjamin 1x material RARE
  if (partBreakTriggered && aragami.rarePart) {
    got.push({ mat: aragami.rareMaterialKey, qty: 1, fromPartBreak: true });
  }
  return got;
}

/** Hitung reward EXP & FC (diskalakan jumlah human) */
function calcReward(aragami, humanCount, victory) {
  const baseExp = Math.round(aragami.threat * 12 + aragamiBaseExp(aragami));
  const exp = victory ? baseExp * humanCount : Math.round(baseExp * 0.25);
  const fc = victory ? Math.round(aragami.threat * 6 * humanCount) : Math.round(aragami.threat);
  return { exp, fc };
}

function aragamiBaseExp(aragami) {
  // Exp per tier: makin tinggi threat, makin besar pahala
  return Math.round(aragami.threat * aragami.threat * 0.6);
}

module.exports = {
  simulate,
  rollDrops,
  calcReward,
  elementMultiplier,
  ARAGAMI_KEYS: Object.keys(ARAGAMI),
  MAX_TURNS_BASE,
  maxTurnsFor,
  OP_MAX,
  OP_GUN_TRIGGER,
  BURST,
};
