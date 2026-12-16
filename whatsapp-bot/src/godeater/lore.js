'use strict';

/**
 * ============================================================
 *  MODULE 5 - FENRIR COUNTER & NORN TERMINAL IMMERSION
 * ============================================================
 *  Semua interaksi bot diperlakukan seolah player berdiri di
 *  depan meja Fenrir Branch, bukan sekadar-teks fungsi RPG.
 *
 *  Lokasi:
 *    A. Reception Counter      -> .counter / .menu
 *    B. Mission Deployment Gate -> .hunt / .lobby
 *    C. God Arc Maintenance Bay -> .craft / .loadout
 *    D. NORN Central System     -> .aragami / .norn / .rank
 *    E. Fenrir Mess Hall        -> .rest / .canteen
 *    F. Supply Depot            -> .supply / .inv
 *    G. Anagura Training Room   -> .train
 *
 *  Aturan narasi:
 *  - DILARANG pakai istilah generic RPG ("Gold", "Shop Keeper").
 *    Selalu "FC (Fenrir Credits)", "Supply Depot", "Operator", "Mechanic".
 *  - Stamina habis / misi gagal = Sensory Overload / Oracle Cell
 *    Exhaustion, bukan "tunggu cooldown".
 * ============================================================
 */

/* ---------- A. FENRIR RECEPTION COUNTER ---------- */
function receptionCounter(player) {
  const name = player?.name || 'God Eater';
  return [
    '🏢 [ FENRIR BRANCH: RECEPTION DESK ] 🏢',
    `👩‍💼 *Operator Hibari Takeda*: "Selamat datang kembali, God Eater ${name}.`,
    'Ada yang bisa saya bantu untuk operasional hari ini?"',
    '',
    '[ 1 ] 📋 *Mission Deployment Counter* — `.hunt` / `.lobby`',
    '[ 2 ] 🗡️ *God Arc Repair & Crafting Bay* — `.craft` / `.loadout`',
    '[ 3 ] 💻 *NORN Database Terminal* — `.aragami` / `.norn`',
    '[ 4 ] 🎒 *Supply Depot & Inventory* — `.inv` / `.supply`',
    '[ 5 ] 🍛 *Fenrir Mess Hall* — `.rest` / `.canteen`',
    '[ 6 ] 🏋️ *Anagura Training Room* — `.train`',
    '',
    '_💡 Tips: Ketik perintah langsung atau pilih nomor layanan di meja counter._',
  ].join('\n');
}

/* ---------- B. MISSION DEPLOYMENT GATE ---------- */
function sortieBriefing(targetName) {
  return [
    '🚁 [ FENRIR SORTIE BRIEFING ] 🚁',
    `📡 *Comm Support*: "Izin melakukan perburuan diterbitkan. Target *${targetName}* telah dikunci di Radar.`,
    'Tetap waspada di area pertempuran, Clearance-level kamu sudah dicek."',
  ].join('\n');
}

/* ---------- C. GOD ARC MAINTENANCE BAY ---------- */
const CRAFT_BAY = [
  '🔧 [ GOD ARC MAINTENANCE BAY ] 🔧',
  '👩‍🔧 *Tech Licca Kusunoki*: "Mau penyesuaian Senjata atau upgrade bias Oracle Cell?',
  'Pastikan material dari Aragami kamu mencukupi, ya. Paylor sudah standby di bengkel.',
].join('\n');

const LOADOUT_BAY = [
  '🔧 [ GOD ARC LOADOUT RACK ] 🔧',
  '👩‍🔧 *Paylor Sakaki*: "God Arc mana yang mau ridden hari ini?',
  'Bladenya harus cocok karakter, jangan asal mount di socket."',
].join('\n');

/* ---------- D. NORN CENTRAL SYSTEM ---------- */
function nornHeader(clearance = 1) {
  return [
    '💻 [ NORN CENTRAL SYSTEM v4.02 ] 💻',
    `ACCESS GRANTED // CLEARANCE: RANK ${clearance} GOD EATER`,
    '----------------------------------------',
  ].join('\n');
}

/* ---------- E. FENRIR MESS HALL ---------- */
const MESS_HALL = [
  '🍛 [ FENRIR MESS HALL — ANAGURA ] 🍛',
  '👩‍🍳 *Koki Pangkalan*: "Sudah lama tidak makan yang bener, ya?',
  'Duduk dulu. Food energy buat ngeisi ulang Field Energy kamu."',
].join('\n');

/* ---------- F. SUPPLY DEPOT ---------- */
const SUPPLY_DEPOT = [
  '🎒 [ FENRIR SUPPLY DEPOT ] 🎒',
  '📦 *Stocker*: "Ini jatah bulan ini: bahan makanan, Oracle Cell, dan Fenrir Credits.',
  'Ambil yang kamu butuh, jangan lebih — jatah next month lama juga."',
].join('\n');

/* ---------- G. ANAGURA TRAINING ROOM ---------- */
const TRAINING_ROOM = [
  '🏋️ [ ANAGURA TRAINING ROOM — VR COMBAT SIM ] 🏋️',
  '🎮 *Instructor Bard*: "Simulasi combat, tanpa risiko. Field Energy kamu tidak tersentuh.',
  'Coba kombinasikan Burst + Gun di sini, biar nanti di lapangan tidak mati mendadak."',
].join('\n');

/* ---------- EVAC / FAILURE (Sensor Overload) ---------- */
function evacuation(player, reason) {
  return [
    '🚑 [ EMERGENCY MEDICAL EVACUATION ] 🚑',
    `⚠️ *${reason}*`,
    `Operator Hibari langsung menarik unit ${player?.name || 'kamu'} ke Anagura Rest Area.`,
    'Tenang, ini prosedur standar — bukan downgrade pangkat.',
  ].join('\n');
}

const STAMINA_EMPTY = (player) =>
  evacuation(player, 'Sensory Overload / Oracle Cell Exhaustion. Field Energy kamu habis total.');

const MISSION_FAILED = (player) =>
  evacuation(player, 'Seluruh unit tumbang. Kontrak perburuan di wilderness dibatalkan paksa.');

module.exports = {
  receptionCounter,
  sortieBriefing,
  CRAFT_BAY,
  LOADOUT_BAY,
  nornHeader,
  MESS_HALL,
  SUPPLY_DEPOT,
  TRAINING_ROOM,
  evacuation,
  STAMINA_EMPTY,
  MISSION_FAILED,
};
