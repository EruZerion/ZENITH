'use strict';

/**
 * ============================================================
 *  MODULE 3 - BATTLE LOG GENERATOR
 * ============================================================
 *  Mengubah hasil simulate() menjadi teks WhatsApp yang rapi.
 *  Aturan format:
 *   - TIDAK ADA markdown table. Hanya list & codeblock.
 *   - Singkat, stylish, konsisten dengan template MODULE 3.
 *   - Maksimal 14 baris log highlight supaya tidak kena limit WA.
 * ============================================================
 */

const { MATERIALS, WEAPONS, NPC_PARTNERS, ELEMENTS, RECIPES, STARTER_LOADOUT } = require('./data');
const lore = require('./lore');
const { num, bar } = require('../lib/format');

const MAX_LOG_LINES = 14;

const rule = (ch = '─') => ch.repeat(30);

/**
 * Hunt report utama.
 * @param {object} sim   hasil engine.simulate()
 * @param {object} reward { exp, fc }
 * @param {array}  drops hasil engine.rollDrops()
 * @param {object} player PlayerProfile
 * @param {number} humanCount
 */
function huntReport({ sim, reward, drops, player, humanCount }) {
  const win = sim.result === 'victory';
  const aragami = sim.aragami;

  const lines = [];

  lines.push(`⚔️ *HUNT REPORT: ${aragami.name.toUpperCase()}* ⚔️`);
  lines.push(rule());
  lines.push(`👥 *Party:* ${partyLine(sim)}`);
  lines.push(`🎯 *Target:* ${aragami.name} (${aragami.rank} / Threat ${aragami.threat})`);
  if (humanCount > 1) {
    lines.push(`👥 *Co-op:* ${humanCount} human player — Aragami HP scaled x${sim.scale.toFixed(1)}`);
  }
  if (sim.npcFilled > 0) {
    lines.push(`🤖 *NPC Backup:* ${sim.npcFilled} slot terisi partner otomatis`);
  }
  lines.push('');

  lines.push('📜 *BATTLE LOG HIGHLIGHTS:*');
  for (const l of pickHighlights(sim.log)) {
    lines.push(`🔹 Turn ${l.turn}: ${l.text}`);
  }
  lines.push('');

  if (win) {
    lines.push(`🏆 *VICTORY!* (Duration: ${sim.turns} Turns)`);
  } else {
    lines.push('💀 *MISSION FAILED* — party tumbang, ditarik paksa oleh Operator.');
  }
  lines.push(rule());
  lines.push('📊 *STATUS AKHIR:*');
  for (const p of sim.party) {
    const icon = p.alive ? '🟢' : '⚰️';
    lines.push(`• ${icon} ${p.name} — HP ${p.hp}/${p.maxHp}`);
  }
  lines.push(`• 💥 Total Damage Dealt: ${num(Math.round(sim.totalDamage))}`);
  if (sim.partBreak.used) lines.push('• 💎 Part Break: BERHASIL (DEF -15%)');
  else if (sim.partBreak.triggered) lines.push('• 💎 Part Break: roll berhasil, part tidak hancur');
  if (sim.peakBurst > 0) lines.push(`• 🔥 Burst Mode Tertinggi: Lv.${sim.peakBurst}`);
  lines.push('');

  lines.push('🎒 *MATERIAL DROPS:*');
  if (drops.length) {
    for (const d of drops) {
      const m = MATERIALS[d.mat];
      const label = m ? `${m.icon} ${m.name}` : d.mat;
      lines.push(`• ${d.qty}x ${label}${d.fromPartBreak ? ' — dari Part Break!' : ''}`);
    }
  } else {
    lines.push('• Tidak ada material. (Belum berhasil memotong bagian vital)');
  }
  lines.push(`• ⭐ EXP: +${num(reward.exp)} | 💠 FC: +${num(reward.fc)}`);
  lines.push('');
  lines.push(`_Field Energy: ${player.endurance}/100 | Biaya per hunt: -15_`);

  return lines.join('\n');
}

/** Baris party: leader + anggota (manusia & NPC) */
function partyLine(sim) {
  return sim.party
    .map((p) => (p.isLeader ? `${p.name} (Leader)` : p.kind === 'npc' ? `${p.name} (NPC)` : p.name))
    .join(', ');
}

/**
 * Pilih baris log paling menarik & batasi jumlahnya.
 * Prioritas: Devour / Part Break / Gun / Crit / Burst, lalu sisanya.
 */
function pickHighlights(log) {
  if (log.length <= MAX_LOG_LINES) return log;

  const score = (l) => {
    let s = 0;
    const t = l.text;
    if (t.includes('DEVOUR')) s += 10;
    if (t.includes('PART BREAK')) s += 9;
    if (t.includes('OP MAX')) s += 6;
    if (t.includes('CRIT')) s += 5;
    if (t.includes('Burst Lv')) s += 4;
    if (t.includes('Heal Bullet')) s += 3;
    if (t.includes('WEAKNESS')) s += 2;
    if (t.includes('retaliates')) s -= 2;
    return s;
  };

  return [...log]
    .map((l, i) => ({ l, i, s: score(l) }))
    .sort((a, b) => b.s - a.s || a.i - b.i)
    .slice(0, MAX_LOG_LINES)
    .sort((a, b) => a.i - b.i)
    .map((x) => x.l);
}

/* ============================================================
 *  NORN TERMINAL — PROFIL / ARAGAMI FILE
 * ============================================================ */

/** .norn — terminal NORN untuk data player (dipakai juga di .profile) */
function nornProfile(player, rankInfo) {
  const need = rankInfo.exp;
  const expPct = need > 0 ? Math.min(100, Math.round((player.exp / need) * 100)) : 100;
  const blade = WEAPONS[player.loadout.blade];
  const gun = WEAPONS[player.loadout.gun];
  const shield = WEAPONS[player.loadout.shield];
  const s = player.stats;

  return [
    lore.nornHeader(player.rank),
    '',
    `👤 *GOD EATER* : ${player.name}`,
    `🎖️ *RANK*      : ${player.rank} — ${rankInfo.title}`,
    `⭐ *EXP*       : ${num(player.exp)}${need > 0 ? ` / ${num(need)}` : ' (MAX)'}`,
    `📊 *Progress*  : [${bar(expPct / 100, 10)}] ${expPct}%`,
    '',
    `⚡ *Field Energy* : ${player.endurance}/100 [${bar(player.endurance / 100, 10)}]`,
    `💠 *FC*          : ${num(player.fc)}`,
    '',
    '🗡️ *EQUIPMENT LOADOUT*',
    `• Blade  : ${blade.name} (${blade.type}, ${ELEMENTS[blade.element].name}) — ATK ${blade.atk}`,
    `• Gun    : ${gun.name} (${ELEMENTS[gun.element].name}) — ATK ${gun.atk}`,
    `• Shield : ${shield.name} — guard ${shield.guard}%`,
    '',
    `🤖 *NPC PARTY* : ${player.npcs.length ? player.npcs.map((n) => NPC_PARTNERS[n]?.icon + ' ' + NPC_PARTNERS[n]?.name).join(', ') : '—'}`,
    '',
    '📈 *CAREER STATS*',
    `• Total Hunts : ${s.hunts}`,
    `• Victories   : ${s.wins}`,
    `• Defeats     : ${s.losses}`,
    `• Part Breaks : ${s.partBreaks}`,
    `• Aragami Kill: ${Object.entries(s.kills).map(([k, v]) => `${k} x${v}`).join(', ') || '—'}`,
  ].join('\n');
}

/** .aragami <nama> — file biologis Aragami di NORN */
function aragamiFile(a, playerRank) {
  const weak = a.weak?.length ? a.weak : ['—'];
  const resist = a.resist?.length ? a.resist : ['—'];
  const immune = a.immune?.length ? a.immune : ['—'];

  const el = (id) => (ELEMENTS[id] ? `${ELEMENTS[id].icon} ${ELEMENTS[id].name}` : id);

  return [
    lore.nornHeader(playerRank),
    '',
    `🧬 *ARAGAMI FILE* — ${a.name}`,
    rule(),
    `📛 *Class*      : ${a.rank}`,
    `☠️ *Threat*     : ${a.threat} (min. God Eater rank ${a.minRank || 1})`,
    `❤️ *Base HP*    : ${num(a.hp)}   |  ⚔️ ATK: ${a.atk}   |  🛡️ DEF: ${a.def}`,
    '',
    '🔬 *ELEMENTAL AFFINITY*',
    `• Weakness : ${weak.map(el).join(', ')} (1.5x DMG)`,
    `• Resist   : ${resist.map(el).join(', ')} (0.5x DMG)`,
    `• Immune   : ${immune.map(el).join(', ')} (0.25x DMG)`,
    '',
    `🦴 *Breakable Parts* : ${a.parts.join(', ')}`,
    `💎 *RARE Part* : ${a.rarePart} — dijamin 1x saat Part Break (35% base)`,
    '',
    '📦 *DROP RATES*',
    ...a.drops.map((d) => {
      const m = MATERIALS[d.mat];
      return `• ${Math.round(d.rate * 100)}% — ${d.qty[0]}-${d.qty[1]}x ${m ? m.icon + ' ' + m.name : d.mat} (${m?.rarity || '?'})`;
    }),
    '',
    `📜 *INTEL* : ${a.lore}`,
    rule(),
    `_Ketik .hunt ${a.id} untuk sortie._`,
  ].join('\n');
}

/** Halaman saat ini (1-based) + total, untuk view panjang */
function pageSlice(arr, page, perPage) {
  const total = Math.max(1, Math.ceil(arr.length / perPage));
  const p = Math.min(Math.max(1, page || 1), total);
  return { items: arr.slice((p - 1) * perPage, p * perPage), page: p, total, hasMore: p < total };
}

const PAGE_HINT = (page, total, cmd) =>
  `_Halaman ${page}/${total} — lanjut: \`${cmd} ${page + 1}\`_\n`;

/**
 * Daftar Aragami yang bisa di-hunt, dikelompokkan per rank.
 * Dipaginasi karena 35 entitas tidak muat dalam satu pesan WhatsApp.
 */
function aragamiList(aragamiDb, playerRank, page = 1) {
  const PER_PAGE = 8;
  const lines = [lore.nornHeader(playerRank), '', '📂 *ARAGAMI DATABASE — SORTIE LIST*'];

  const all = Object.values(aragamiDb).sort((a, b) => a.rank - b.rank || a.threat - b.threat);
  const { items, page: p, total, hasMore } = pageSlice(all, page, PER_PAGE);

  let lastRank = null;
  for (const a of items) {
    if (a.rank !== lastRank) {
      lines.push('');
      lines.push(`*── RANK ${a.rank} ──*`);
      lastRank = a.rank;
    }
    const lock = (a.minRank || 1) > playerRank ? '🔒' : '✅';
    const weak = (a.weak || []).map((e) => ELEMENTS[e].icon).join(' ') || '-';
    lines.push(`${lock} ${a.name} — T${a.threat} (min R${a.minRank || 1})`);
    lines.push(`   Weak: ${weak}`);
  }

  lines.push('');
  lines.push(rule());
  lines.push(`_Total ${all.length} aragami terkatalog._`);
  if (hasMore) lines.push(PAGE_HINT(p, total, '.aragami page').trim());
  else lines.push('_Ketik `.aragami <nama>` untuk file lengkap, `.hunt <nama>` untuk sortie._');
  return lines.join('\n');
}

/* ============================================================
 *  SUPPLY DEPOT / INVENTORY / LOADOUT / LOBBY
 * ============================================================ */

/** .inv — isi gudang material + God Arc milik sendiri */
function inventoryView(player) {
  const mats = Object.entries(player.inventory).filter(([k]) => !k.startsWith('__wpn:'));
  const weapons = Object.entries(player.inventory).filter(([k]) => k.startsWith('__wpn:'));

  const lines = [lore.SUPPLY_DEPOT, rule()];
  if (mats.length) {
    lines.push('📦 *MATERIALS*');
    for (const [id, qty] of mats) {
      const m = MATERIALS[id];
      lines.push(`• ${m ? m.icon + ' ' + m.name : id} — ${qty}x _(${m?.rarity || '?'})_`);
    }
  } else {
    lines.push('📦 *MATERIALS* — gudang kosong. Coba `.hunt` buat dapat bahan.');
  }

  lines.push('');
  if (weapons.length) {
    lines.push('⚔️ *GOD ARC OWNED*');
    for (const [k] of weapons) {
      const id = k.replace('__wpn:', '');
      const w = WEAPONS[id];
      if (w) lines.push(`• ${w.name} (${w.slot}) — rarity ${w.rarity}`);
    }
  } else {
    lines.push('⚔️ *GOD ARC OWNED* — masih pakai set standar. (`craft` untuk upgrade)');
  }
  lines.push(rule());
  lines.push('_Ketik `.craft <nama>` di Maintenance Bay untuk merakit God Arc._');
  return lines.join('\n');
}

/** .loadout — tampil loadout sekarang */
function loadoutView(player) {
  const b = WEAPONS[player.loadout.blade];
  const g = WEAPONS[player.loadout.gun];
  const sh = WEAPONS[player.loadout.shield];
  return [
    lore.LOADOUT_BAY,
    rule(),
    `🗡️ *Blade*  : ${b.name} — ${b.type} / ${ELEMENTS[b.element].icon} ${ELEMENTS[b.element].name}`,
    `   ATK ${b.atk} + Element ${b.elementAtk} — ${b.desc}`,
    `🔫 *Gun*    : ${g.name} — ${ELEMENTS[g.element].icon} ${ELEMENTS[g.element].name}`,
    `   ATK ${g.atk} — ${g.desc}`,
    `🛡️ *Shield* : ${sh.name} — guard ${sh.guard}% — ${sh.desc}`,
    rule(),
    '_Ganti dengan: `.loadout blade <nama>` / `.loadout gun <nama>` / `.loadout shield <nama>`_',
  ].join('\n');
}

/** Daftar God Arc milik player untuk choosing `.loadout` */
function ownedList(player, slot) {
  const starters = Object.values(STARTER_LOADOUT);
  const owned = Object.entries(player.inventory)
    .filter(([k]) => k.startsWith('__wpn:'))
    .map(([k]) => k.replace('__wpn:', ''));
  const all = [...new Set([...starters, ...owned])].filter((id) => WEAPONS[id].slot === slot);
  return all.length
    ? all.map((id) => `• ${WEAPONS[id].name} — ATK ${WEAPONS[id].atk ?? '—'}`).join('\n')
    : '• (tidak ada di slot ini)';
}

/** .party — lihat NPC partner aktif + deskripsi skill */
function partyView(player) {
  const lines = [
    '🎖️ [ PARTY ASSEMBLY — FENRIR SORTIE ] 🎖️',
    rule(),
    `👤 *Leader* : ${player.name} (kamu)`,
    `🤖 *NPC Partner* (maks 3):`,
  ];
  if (player.npcs.length) {
    for (const id of player.npcs) {
      const n = NPC_PARTNERS[id];
      lines.push(`• ${n.icon} *${n.name}* — ${n.role}`);
      lines.push(`   ↳ ${n.skillDesc}`);
    }
  } else {
    lines.push('• (kosong — slot akan diisi Alisa/Lindow/Soma otomatis saat hunt)');
  }
  lines.push(rule());
  lines.push('_`.party add <nama>` / `.party remove <nama>` / `.party list`_');
  return lines.join('\n');
}

/** .party list — semua NPC yang tersedia */
function npcCatalog() {
  const lines = ['🤖 [ FENRIR PARTNER ROSTER ] 🤖', rule()];
  for (const n of Object.values(NPC_PARTNERS)) {
    lines.push(`• ${n.icon} *${n.name}* (${n.role})`);
    lines.push(`   ↳ ${n.skillDesc}`);
  }
  lines.push(rule());
  lines.push('_Tambah: `.party add <nama>` (misal: `.party add soma`)_');
  return lines.join('\n');
}

/** .lobby status — tampilan lobby co-op */
function lobbyView(lobby, aragamiDb) {
  if (!lobby) {
    return [
      '🚁 [ SORTIE LOBBY — KOSONG ] 🚁',
      rule(),
      'Belum ada unit yang mendaftarkan diri untuk co-op di grup ini.',
      '',
      '📡 *Comm*: "Ketik `.lobby create` untuk buka lobby, lalu teman lain join pakai `.lobby join`."',
      rule(),
      '_Max 4 human player per sortie. Sisa slot diisi NPC partner._',
    ].join('\n');
  }
  const lines = [
    '🚁 [ SORTIE LOBBY — ACTIVE ] 🚁',
    rule(),
    `👑 *Host* : ${lobby.host}`,
    `👥 *Members* (${lobby.members.length}/4):`,
    ...lobby.members.map((m, i) => `• ${i === 0 ? '👑' : '👤'} ${m.name} _(${m.jid})_`),
  ];
  lines.push(rule());
  lines.push('_`.lobby join` gabung | `.lobby leave` keluar | `.lobby status` refresh | `.lobby close` bubarkan_');
  lines.push('_Lobby kosong otomatis hangus dalam 30 menit._');
  return lines.join('\n');
}

/* ============================================================
 *  CRAFT — GOD ARC MAINTENANCE BAY
 * ============================================================ */

/**
 * `.craft` tanpa argumen → daftar resep.
 * Dipaginasi (CARD 4 check #2): 29 resep melebihi batas pesan
 * WhatsApp kalau ditampilkan sekaligus.
 */
function craftList(player, page = 1) {
  const PER_PAGE = 5;
  const all = Object.values(RECIPES).sort((a, b) => a.rank - b.rank);
  const { items, page: p, total, hasMore } = pageSlice(all, page, PER_PAGE);

  const lines = [lore.CRAFT_BAY, rule(), '📐 *RESEP TERSEDIA*'];
  for (const r of items) {
    const out = WEAPONS[r.out];
    const lock = r.rank > player.rank ? '🔒' : '✅';
    const costTxt = Object.entries(r.cost)
      .map(([id, n]) => {
        const m = MATERIALS[id];
        const have = player.inventory[id] || 0;
        const okMark = have >= n ? '✓' : '✗';
        return `${okMark} ${n}x ${m ? m.name : id} (punya ${have})`;
      })
      .join(', ');
    lines.push(`${lock} *${out.name}* (${out.slot}) — ${r.note}`);
    lines.push(`   Rank butuh: ${r.rank} | FC: ${r.fc}`);
    lines.push(`   Material: ${costTxt}`);
  }
  lines.push(rule());
  lines.push(`_Total ${all.length} resep | Halaman ${p}/${total}_`);
  if (hasMore) lines.push(PAGE_HINT(p, total, '.craft page').trim());
  else lines.push('_Ketik `.craft <nama_item>` untuk merakit. Contoh: `.craft long_blade`._');
  return lines.join('\n');
}

/** `.train` — hasil simulasi VR (tanpa endurance cost) */
function trainReport(player, drill) {
  return [
    lore.TRAINING_ROOM,
    rule(),
    `🌀 *DRILL* : ${drill.title}`,
    `⚔️ *Skor kombo* : ${num(drill.score)}`,
    `🎯 *Accuracy* : ${drill.accuracy}%`,
    `💠 *FC didapat* : +${num(drill.fc)}`,
    `⭐ *EXP* : +${num(drill.exp)}`,
    rule(),
    '_Field Energy tidak terpakai — ini simulasi VR, bukan sortie asli._',
  ].join('\n');
}

/** `.supply` — care package harian */
function supplyReport(player, gift) {
  return [
    lore.SUPPLY_DEPOT,
    rule(),
    `💠 *FC*        : +${num(gift.fc)}`,
    `📦 *Material*  : ${gift.materials.map((g) => `${g.qty}x ${MATERIALS[g.mat]?.name || g.mat}`).join(', ')}`,
    `⚡ *Field Energy* : +${gift.endurance} (sekarang ${player.endurance}/100)`,
    rule(),
    '_Jatah bulan ini sudah diambil. Kembali besok, God Eater._',
  ].join('\n');
}

/** `.rest` — mess hall, pulihkan Field Energy dengan tukar FC */
function restReport(player, cost, restored) {
  return [
    lore.MESS_HALL,
    rule(),
    `🍽️ *Makan lapangan* : +${restored} Field Energy`,
    `⚡ *Field Energy sekarang* : ${player.endurance}/100`,
    `💠 *FC terpakai* : ${num(cost)} (sisa ${num(player.fc)})`,
    rule(),
    '_Kantin buka 24/7, tapi semakin sering makan, FC-nya makin tipis._',
  ].join('\n');
}

module.exports = {
  // MODULE 3 - battle log
  huntReport,
  // NORN terminal
  nornProfile,
  aragamiFile,
  aragamiList,
  // Supply depot & loadout
  inventoryView,
  loadoutView,
  ownedList,
  // Party & lobby
  partyView,
  npcCatalog,
  lobbyView,
  // Maintenance bay & side activities
  craftList,
  trainReport,
  supplyReport,
  restReport,
  rule,
};
