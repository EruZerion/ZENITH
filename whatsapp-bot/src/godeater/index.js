'use strict';

/**
 * ============================================================
 *  MODULE 4 - COMMAND MATRIX
 * ============================================================
 *  Router perintah God Eater sesuai spec:
 *    .hunt <aragami_name>          : simulasi battle instan (solo / party)
 *    .lobby <create|join|leave|status|close>
 *    .party <add|remove|list> <npc>
 *    .profile                     : NORN dossier (lihat juga commands/index.js)
 *    .norn                        : terminal NORN penuh
 *    .loadout <blade|gun|shield> [nama]
 *    .craft <item_name>
 *    .aragami [nama]
 *    .counter | .fenrir           : meja resepsionis
 *    .inv | .supply | .rest | .canteen | .train
 * ============================================================
 */

const store = require('./store');
const engine = require('./engine');
const report = require('./report');
const lore = require('./lore');
const {
  ARAGAMI, WEAPONS, RECIPES, NPC_PARTNERS, MATERIALS, STARTER_LOADOUT,
} = require('./data');
const { num, randInt, pick, chance, duration } = require('../lib/format');

/* ---------- helper: cari player ---------- */
const me = (ctx) => store.getPlayer(ctx.sender, ctx.name);

/** Cari key aragami dari input user (case-insensitive, toleran spasi) */
function findAragami(query) {
  if (!query) return null;
  const q = String(query).toLowerCase().trim();
  const keys = Object.keys(ARAGAMI);
  return (
    keys.find((k) => k === q) ||
    keys.find((k) => k.replace(/-/g, ' ') === q) ||
    keys.find((k) => ARAGAMI[k].name.toLowerCase() === q) ||
    keys.find((k) => ARAGAMI[k].name.toLowerCase().includes(q)) ||
    keys.find((k) => k.includes(q)) ||
    null
  );
}

/** Cari id weapon / material / npc dari input user */
function findWeapon(query) {
  const q = String(query || '').toLowerCase().trim();
  const keys = Object.keys(WEAPONS);
  return (
    keys.find((k) => k === q) ||
    keys.find((k) => k.replace(/_/g, ' ') === q) ||
    keys.find((k) => WEAPONS[k].name.toLowerCase() === q) ||
    keys.find((k) => WEAPONS[k].name.toLowerCase().includes(q)) ||
    null
  );
}

function findNpc(query) {
  const q = String(query || '').toLowerCase().trim();
  return (
    Object.keys(NPC_PARTNERS).find((k) => k === q) ||
    Object.keys(NPC_PARTNERS).find((k) => NPC_PARTNERS[k].name.toLowerCase() === q) ||
    null
  );
}

/** Rank minimum untuk berburu aragami tertentu (mengacu field minRank) */
const minRankFor = (a) => a.minRank || 1;

/* ============================================================
 *  .hunt <aragami_name>
 * ============================================================ */
async function hunt(ctx) {
  const player = me(ctx);
  const query = (ctx.rawArgs || []).join(' ').trim();

  // Tanpa argumen → tampilkan sortie list
  if (!query) {
    return ctx.reply(report.aragamiList(ARAGAMI, player.rank, 1));
  }

  const key = findAragami(query);
  if (!key) {
    return ctx.reply(
      `❌ *Aragami "${query}" tidak ada di NORN database.*\n` +
        `Ketik *.aragami* untuk lihat daftar target yang tersedia.`
    );
  }
  const aragami = ARAGAMI[key];

  // Cek rank minimum
  const need = minRankFor(aragami);
  if (player.rank < need) {
    return ctx.reply(
      `⛔ *ACCESS DENIED*\n${aragami.name} membutuhkan minimal *RANK ${need}* God Eater.\n` +
        `Clearance kamu sekarang: *RANK ${player.rank}*.\n` +
        `_Naik rank dulu lewat hunt target yang lebih ringan._`
    );
  }

  // Cek Field Energy (stamina)
  if (player.endurance < store.HUNT_COST) {
    return ctx.reply(
      lore.STAMINA_EMPTY(player) +
        `\n\n⚡ *Field Energy*: ${player.endurance}/100 (butuh ${store.HUNT_COST})\n` +
        `_Recovery: .rest / .canteen (tukar FC) atau tunggu jatah supply besok._`
    );
  }

  // Susun party: humans dari lobby (kalau di grup), sisanya NPC partner
  const { members, humanCount } = resolveParty(ctx, player);

  // Kuras Field Energy
  store.useEndurance(player, store.HUNT_COST);

  // Simulasi
  const sim = engine.simulate({
    leader: player,
    members,
    npcOrder: player.npcs,
    aragamiId: key,
    rankInfo: store.rankInfo(player.rank),
  });

  const victory = sim.result === 'victory';
  const reward = engine.calcReward(aragami, humanCount, victory);
  const drops = victory ? engine.rollDrops(sim.aragami, sim.partBreak.used) : [];

  // Terapkan hasil ke semua human participant
  const participants = [player, ...members];
  const rankUps = [];
  for (const p of participants) {
    const share = Math.max(1, Math.round(reward.exp / participants.length));
    const { levels } = store.addExp(p, share);
    store.addFc(p, Math.max(1, Math.round(reward.fc / participants.length)));
    for (const d of drops) store.addMaterial(p, d.mat, d.qty);
    p.stats.hunts += 1;
    if (victory) {
      p.stats.wins += 1;
      p.stats.kills[key] = (p.stats.kills[key] || 0) + 1;
      if (sim.partBreak.used) p.stats.partBreaks += 1;
    } else {
      p.stats.losses += 1;
    }
    if (levels > 0) rankUps.push({ name: p.name, levels });
  }
  store.save();

  // Susun output
  const out = [];
  out.push(lore.sortieBriefing(aragami.name));
  out.push('');
  out.push(report.huntReport({ sim, reward, drops, player, humanCount }));

  if (rankUps.length) {
    out.push('');
    out.push('🎊 *PROMOTION!*');
    for (const r of rankUps) {
      const rk = store.rankInfo(participants.find((p) => p.name === r.name)?.rank || 1);
      out.push(`• ${r.name} naik ${r.levels} rank → *RANK ${rk.rank} ${rk.title}*`);
    }
  }

  if (!victory) {
    out.push('');
    out.push(lore.MISSION_FAILED(player));
  }

  out.push('');
  out.push(report.rule());
  out.push('_Ketik `.norn` untuk lihat stats | `.rest` untuk pulihkan Field Energy_');

  return ctx.reply(out.join('\n'));
}

/**
 * Tentukan party co-op.
 * Di grup: kalau ada lobby aktif dan pemanggil ikut lobby, human lain
 * ikut berangkat. Di chat pribadi: solo + NPC pengisi slot.
 */
function resolveParty(ctx, player) {
  const defaultNpc = { members: [], humanCount: 1 };

  if (!ctx.isGroup) return defaultNpc;

  const lobby = store.getLobby(ctx.jid);
  if (!lobby) return defaultNpc;

  const meJid = String(player.jid);
  const inLobby = lobby.members.some((m) => m.jid === meJid);
  if (!inLobby) return defaultNpc;

  // Human lain di lobby (selain pemanggil) ikut sortie
  const others = lobby.members
    .filter((m) => m.jid !== meJid)
    .map((m) => store.getPlayer(m.jid, m.name));

  return { members: others, humanCount: others.length + 1 };
}

/* ============================================================
 *  .lobby <create|join|leave|status|close>   (group only)
 * ============================================================ */
async function lobby(ctx) {
  if (!ctx.isGroup) {
    return ctx.reply('⛔ *Lobby co-op hanya bisa di grup.*\nBuat grup, invite teman, lalu `.lobby create` di sana.');
  }
  const player = me(ctx);
  const sub = String((ctx.rawArgs || [])[0] || 'status').toLowerCase();

  if (sub === 'create' || sub === 'new' || sub === 'buka') {
    const res = store.createLobby(ctx.jid, player.jid, player.name);
    if (!res.ok) {
      return ctx.reply('⚠️ Lobby sudah ada di grup ini.\nKetik *.lobby join* untuk gabung, atau *.lobby status*.');
    }
    return ctx.reply(
      report.lobbyView(res.lobby) +
        `\n\n📡 *Comm*: "Lobby dibuka. Max 4 human, dan hangus otomatis dalam 30 menit. Temanmu bisa \`.lobby join\`."`
    );
  }

  if (sub === 'join' || sub === 'gabung') {
    const res = store.joinLobby(ctx.jid, player.jid, player.name);
    if (!res.ok) {
      const msg = {
        nolobby: 'Belum ada lobby di grup ini. Ketik `.lobby create` dulu.',
        already: 'Kamu sudah tercatat di lobby ini.',
        full: 'Lobby penuh (4/4). Tunggu ada yang keluar.',
      };
      return ctx.reply(`⚠️ ${msg[res.reason] || 'Gagal join lobby.'}`);
    }
    return ctx.reply(
      `✅ *Berhasil join sortie!* ${player.name} tercatat sebagai anggota.\n\n` +
        report.lobbyView(res.lobby)
    );
  }

  if (sub === 'leave' || sub === 'keluar') {
    const res = store.leaveLobby(ctx.jid, player.jid);
    if (!res.ok) return ctx.reply('⚠️ Kamu bukan anggota lobby ini.');
    return ctx.reply(
      res.closed
        ? '🚪 *Lobby dibubarkan.* Semua anggota kembali ke base.'
        : `👋 ${player.name} keluar dari lobby.\n\n${report.lobbyView(res.lobby)}`
    );
  }

  if (sub === 'close' || sub === 'bubar') {
    return store.closeLobby(ctx.jid)
      ? ctx.reply('🧹 *Lobby dibubarkan.* Terima kasih sudah koordinasi, God Eaters.')
      : ctx.reply('⚠️ Tidak ada lobby aktif di grup ini.');
  }

  // default: status
  return ctx.reply(report.lobbyView(store.getLobby(ctx.jid)));
}

/* ============================================================
 *  .party <add|remove|list> [npc]
 * ============================================================ */
async function party(ctx) {
  const player = me(ctx);
  const sub = String((ctx.rawArgs || [])[0] || '').toLowerCase();

  if (!sub || sub === 'status' || sub === 'view') {
    return ctx.reply(report.partyView(player));
  }

  if (sub === 'list' || sub === 'all' || sub === 'roster') {
    return ctx.reply(report.npcCatalog());
  }

  const npcQuery = (ctx.rawArgs || []).slice(1).join(' ');
  const npcId = findNpc(npcQuery);
  if (!npcId) {
    return ctx.reply(
      `❌ NPC "${npcQuery || '?'}" tidak dikenal.\n` +
        `Ketik *.party list* untuk lihat semua partner yang tersedia.`
    );
  }

  if (sub === 'add' || sub === 'tambah' || sub === 'gas') {
    const res = store.toggleNpc(player, npcId);
    if (!res.ok) return ctx.reply('⚠️ Slot party penuh (maks 3 NPC partner).');
    if (!res.added) return ctx.reply(`ℹ️ *${NPC_PARTNERS[npcId].name}* sudah ada di party. Ketik *.party remove ${npcId}* untuk keluarkan.`);
    return ctx.reply(
      `✅ *${NPC_PARTNERS[npcId].icon} ${NPC_PARTNERS[npcId].name}* ditambahkan ke party!\n` +
        `↳ ${NPC_PARTNERS[npcId].skillDesc}\n\n` +
        report.partyView(player)
    );
  }

  if (sub === 'remove' || sub === 'hapus' || sub === 'drop' || sub === 'kick') {
    if (!player.npcs.includes(npcId)) {
      return ctx.reply(`⚠️ *${NPC_PARTNERS[npcId].name}* tidak ada di party kamu.`);
    }
    store.toggleNpc(player, npcId);
    return ctx.reply(`🗑️ *${NPC_PARTNERS[npcId].name}* dikeluarkan dari party.\n\n${report.partyView(player)}`);
  }

  return ctx.reply('❓ Cara pakai: `.party add <nama>` | `.party remove <nama>` | `.party list`');
}

/* ============================================================
 *  .loadout <blade|gun|shield> [weapon_name]
 * ============================================================ */
async function loadout(ctx) {
  const player = me(ctx);
  const args = ctx.rawArgs || [];
  const slot = String(args[0] || '').toLowerCase();

  if (!slot) return ctx.reply(report.loadoutView(player));

  if (!['blade', 'gun', 'shield'].includes(slot)) {
    return ctx.reply('❓ Slot harus: *blade* / *gun* / *shield*\nContoh: `.loadout blade long_blade`');
  }

  // Tanpa nama weapon → tampilkan yang dimiliki di slot tsb
  if (!args[1]) {
    return ctx.reply(
      `🔧 *God Arc tersedia — ${slot}*\n${report.rule()}\n${report.ownedList(player, slot)}\n\n` +
        `_Pakai: .loadout ${slot} <nama>_`
    );
  }

  const weaponId = findWeapon(args.slice(1).join(' '));
  if (!weaponId) return ctx.reply(`❌ God Arc "${args.slice(1).join(' ')}" tidak ada di katalog.`);
  if (WEAPONS[weaponId].slot !== slot) {
    return ctx.reply(`❌ *${WEAPONS[weaponId].name}* bukan ${slot}, itu ${WEAPONS[weaponId].slot}.`);
  }

  const res = store.equip(player, slot, weaponId);
  if (!res.ok) {
    return ctx.reply(
      res.reason === 'unowned'
        ? `🔒 *${WEAPONS[weaponId].name} belum kamu miliki.*\nCraft dulu di Maintenance Bay: \`.craft ${weaponId}\``
        : `❌ Gagal equips.`
    );
  }
  return ctx.reply(
    `✅ *${WEAPONS[weaponId].name}* berhasil di-equip ke slot *${slot}*.\n\n${report.loadoutView(player)}`
  );
}

/* ============================================================
 *  .craft <item_name>
 * ============================================================ */
async function craft(ctx) {
  const player = me(ctx);
  const query = (ctx.rawArgs || []).join(' ').trim();

  if (!query) return ctx.reply(report.craftList(player, 1));

  // navigasi halaman: .craft page 2 / .craft list 2
  const nav = String(query).toLowerCase().match(/^(?:page\s+|list\s*)?(\d+)$/);
  if (nav) return ctx.reply(report.craftList(player, parseInt(nav[1], 10)));

  // Cari resep
  const recipeKey =
    Object.keys(RECIPES).find((k) => k === query.toLowerCase()) ||
    Object.keys(RECIPES).find((k) => k.replace(/_/g, ' ') === query.toLowerCase()) ||
    Object.keys(RECIPES).find((k) => WEAPONS[RECIPES[k].out].name.toLowerCase() === query.toLowerCase()) ||
    Object.keys(RECIPES).find((k) => WEAPONS[RECIPES[k].out].name.toLowerCase().includes(query.toLowerCase()));

  if (!recipeKey) {
    return ctx.reply(`❌ Resep "${query}" tidak ada di NORN.\nKetik *.craft* untuk lihat semua resep.`);
  }
  const recipe = RECIPES[recipeKey];
  const out = WEAPONS[recipe.out];

  // Syarat rank
  if (player.rank < recipe.rank) {
    return ctx.reply(`🔒 Butuh *RANK ${recipe.rank}* untuk merakit *${out.name}*. Rank kamu: ${player.rank}.`);
  }
  // Sudah punya
  if (store.hasWeapon(player, recipe.out)) {
    return ctx.reply(`ℹ️ *${out.name}* sudah kamu miliki. Tinggal \`.loadout ${out.slot} ${recipe.out}\`.`);
  }
  // Syarat FC
  if (player.fc < recipe.fc) {
    return ctx.reply(
      `💠 *FC kurang.* Butuh *${num(recipe.fc)}*, kamu punya *${num(player.fc)}*.\n` +
        `_Dapatkan FC dari .hunt (win) atau .supply (jatah harian)._`
    );
  }
  // Syarat material
  const missing = Object.entries(recipe.cost).filter(([id, n]) => (player.inventory[id] || 0) < n);
  if (missing.length) {
    const detail = missing
      .map(([id, n]) => `• ${MATERIALS[id]?.icon || ''} ${MATERIALS[id]?.name || id}: butuh ${n}x, punya ${player.inventory[id] || 0}x`)
      .join('\n');
    return ctx.reply(`🔧 *Material kurang:*\n${detail}\n\n_Hunt Aragami yang drop material ini, atau tukar di Supply Depot._`);
  }

  // Bayes: potong material, bayar FC, keluarkan God Arc
  const spend = store.spendMaterials(player, recipe.cost);
  if (!spend.ok) return ctx.reply('❌ Gagal memotong material. Coba lagi.');
  store.addFc(player, -recipe.fc);
  store.markWeaponOwned(player, recipe.out);

  return ctx.reply(
    [
      lore.CRAFT_BAY,
      report.rule(),
      `🔧 *CRAFT SUCCESS!*`,
      `⚔️ *${out.name}* (${out.slot}, rarity ${out.rarity}) selesai dirakit!`,
      `💠 FC terpakai: ${num(recipe.fc)} (sisa ${num(player.fc)})`,
      '📦 Material dipotong:',
      ...Object.entries(recipe.cost).map(([id, n]) => `• ${MATERIALS[id]?.icon || ''} ${MATERIALS[id]?.name || id} -${n}x`),
      report.rule(),
      `Pasang sekarang: \`.loadout ${out.slot} ${recipe.out}\``,
    ].join('\n')
  );
}

/* ============================================================
 *  .aragami [nama|page] / .craft <nama|page>
 * ============================================================ */
async function aragamiCmd(ctx) {
  const player = me(ctx);
  const query = (ctx.rawArgs || []).join(' ').trim();

  if (!query) return ctx.reply(report.aragamiList(ARAGAMI, player.rank, 1));

  // navigasi halaman: .aragami page 2 / .aragami 2
  const nav = String(query).toLowerCase().match(/^(?:page\s*)?(\d+)$/);
  if (nav) return ctx.reply(report.aragamiList(ARAGAMI, player.rank, parseInt(nav[1], 10)));

  const key = findAragami(query);
  if (!key) return ctx.reply(`❌ Aragami "${query}" tidak ditemukan di NORN database.\nKetik *.aragami* untuk daftar target.`);
  return ctx.reply(report.aragamiFile(ARAGAMI[key], player.rank));
}

/* ============================================================
 *  .norn — terminal NORN penuh (dipakai juga oleh .profile)
 * ============================================================ */
async function norn(ctx) {
  const player = me(ctx);
  return ctx.reply(report.nornProfile(player, store.rankInfo(player.rank)));
}

/* ============================================================
 *  .counter — meja resepsionis Fenrir
 * ============================================================ */
async function counter(ctx) {
  const player = me(ctx);
  return ctx.reply(
    lore.receptionCounter(player) +
      `\n\n_⚡ Field Energy: ${player.endurance}/100 | 💠 FC: ${num(player.fc)}_`
  );
}

/* ============================================================
 *  SIDE ACTIVITIES (Fenrir Mess Hall / Supply Depot / Training)
 * ============================================================ */

const DAILY_COOLDOWN = 24 * 60 * 60 * 1000;

/** .rest / .canteen — pulihkan Field Energy dengan FC */
async function rest(ctx) {
  const player = me(ctx);
  if (player.endurance >= store.ENDURANCE_MAX) {
    return ctx.reply(
      `${lore.MESS_HALL}\n${report.rule()}\n✅ *Field Energy sudah penuh* (${player.endurance}/100). Nggak perlu makan, saves FC.`
    );
  }
  // Biaya proporsional: 8 FC per 10 point
  const missing = store.ENDURANCE_MAX - player.endurance;
  const cost = Math.max(5, Math.round((missing / 10) * 8));
  if (player.fc < cost) {
    return ctx.reply(
      `${lore.MESS_HALL}\n${report.rule()}\n💠 *FC kurang* untuk makan. Butuh *${num(cost)}*, punya *${num(player.fc)}*.\n_Get FC dari .hunt atau .supply._`
    );
  }
  store.addFc(player, -cost);
  store.restoreEndurance(player, missing);
  return ctx.reply(report.restReport(player, cost, missing));
}

/** .supply / .carepackage — jatah harian Fenrir (FC + material + food) */
async function supply(ctx) {
  const player = me(ctx);
  const now = Date.now();
  if (player.lastSupply && now - player.lastSupply < DAILY_COOLDOWN) {
    const wait = DAILY_COOLDOWN - (now - player.lastSupply);
    return ctx.reply(
      `📦 *Jatah bulan ini sudah diklaim.*\nKembali dalam *${duration(wait)}*, God Eater.`
    );
  }
  player.lastSupply = now;

  const gift = {
    fc: 150 + player.rank * 60,
    endurance: Math.min(30, Math.max(0, store.ENDURANCE_MAX - player.endurance)),
    materials: [
      { mat: 'aragami_shell', qty: randInt(2, 4) },
      { mat: 'blaze_cell', qty: randInt(1, 2) },
      { mat: 'oracle_cell', qty: 1 },
    ],
  };

  store.addFc(player, gift.fc);
  if (gift.endurance > 0) store.restoreEndurance(player, gift.endurance);
  for (const g of gift.materials) store.addMaterial(player, g.mat, g.qty);
  store.save();

  return ctx.reply(report.supplyReport(player, gift));
}

/** .train — simulasi VR (tanpa endurance cost, cooldown 10 menit) */
async function train(ctx) {
  const player = me(ctx);
  const now = Date.now();
  if (player.lastTrain && now - player.lastTrain < 10 * 60 * 1000) {
    const wait = 10 * 60 * 1000 - (now - player.lastTrain);
    return ctx.reply(`⏳ Simulator lagi *cooldown ${duration(wait)}*. Tunggu sebentar ya, God Eater.`);
  }
  player.lastTrain = now;

  const DRILLS = [
    { title: 'Blade Combo Drill (Cut)', focus: 'cut' },
    { title: 'Pierce Line Drill', focus: 'pierce' },
    { title: 'Crush Impact Drill', focus: 'crush' },
    { title: 'Burst + Gun Sync Drill', focus: 'burst' },
    { title: 'Elemental Matchup Drill', focus: 'element' },
  ];
  const drill = pick(DRILLS);
  const base = store.rankInfo(player.rank).atk * 6;

  const result = {
    title: drill.title,
    score: Math.round(base * (2 + Math.random()) * (chance(0.2) ? 1.5 : 1)),
    accuracy: randInt(58, 99),
    fc: randInt(20, 40) + player.rank * 8,
    exp: randInt(15, 30) + player.rank * 6,
  };
  store.addFc(player, result.fc);
  store.addExp(player, result.exp);
  store.save();

  return ctx.reply(report.trainReport(player, result));
}

/** .inv — Supply Depot */
async function inv(ctx) {
  const player = me(ctx);
  return ctx.reply(report.inventoryView(player));
}

module.exports = {
  hunt,
  lobby,
  party,
  loadout,
  craft,
  aragamiCmd,
  norn,
  counter,
  rest,
  canteen: rest,
  supply,
  carepackage: supply,
  train,
  inv,
  inventory: inv,
  godArcProfile: norn,
};
