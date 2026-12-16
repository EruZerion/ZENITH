'use strict';

/**
 * ============================================================
 *  JADWAL SHOLAT — MyQuran API (gratis, tanpa API key)
 * ============================================================
 *
 *  Struktur respons yang sudah diverifikasi (bukan asumsi):
 *    GET /v2/sholat/kota/semua
 *      -> data: [{ id: "1301", lokasi: "KOTA JAKARTA" }, ...]  (518 kota)
 *         CATATAN: nama field-nya `lokasi`, BUKAN `lok`.
 *         Contoh di internet yang memakai `lok` akan gagal diam-diam.
 *
 *    GET /v2/sholat/jadwal/{id}/{YYYY-MM-DD}
 *      -> data: { id, lokasi, daerah,
 *                  jadwal: { tanggal, imsak, subuh, terbit, dhuha,
 *                             dzuhur, ashar, maghrib, isya, date } }
 *
 * myQuran membungkus respons dengan { status, request, data }.
 * Field `data` hanya ada kalau request-nya valid.
 */

const { requestJson } = require('./api');

const UA = 'GMAROKEZ-Bot/1.0';
const BASE = 'https://api.myquran.com/v2/sholat';

/** Cache daftar kota: 518 kota, tak perlu diunduh tiap kali. */
const CITY_TTL_MS = 24 * 60 * 60 * 1000;
let _cities = null;
let _citiesAt = 0;

/**
 * Alias nama gaul -> nama resmi di MyQuran.
 * User mengetik "jogja", server harus mencari "KOTA YOGYAKARTA".
 */
const CITY_ALIASES = {
  jakarta: 'KOTA JAKARTA',
  jaksel: 'KOTA JAKARTA SELATAN',
  jakbar: 'KOTA JAKARTA BARAT',
  jaktim: 'KOTA JAKARTA TIMUR',
  jakut: 'KOTA JAKARTA UTARA',
  bekasi: 'KOTA BEKASI',
  Depok: 'KOTA DEPOK',
  bogor: 'KOTA BOGOR',
  bandung: 'KOTA BANDUNG',
  surabaya: 'KOTA SURABAYA',
  malang: 'KOTA MALANG',
  jogja: 'KOTA YOGYAKARTA',
  yogya: 'KOTA YOGYAKARTA',
  yogyakarta: 'KOTA YOGYAKARTA',
  semarang: 'KOTA SEMARANG',
  denpasar: 'KOTA DENPASAR',
  balikpapan: 'KOTA BALIKPAPAN',
  medan: 'KOTA MEDAN',
  padang: 'KOTA PADANG',
  makassar: 'KOTA MAKASSAR',
  manado: 'KOTA MANADO',
  jayapura: 'KOTA JAYAPURA',
  ambon: 'KOTA AMBON',
  ternate: 'KOTA TERNATE',
  gorontalo: 'KOTA GORONTALO',
  palembang: 'KOTA PALEMBANG',
  Pekanbaru: 'KOTA PEKANBARU',
  pontianak: 'KOTA PONTIANAK',
  banjarmasin: 'KOTA BANJARMASIN',
  kupang: 'KOTA KUPANG',
  banda: 'KOTA BANDA ACEH',
  padangpanjang: 'KOTA PADANG PANJANG',
};

/** Buang prefiks wilayah supaya perbandingan lebih mudah. */
function stripPrefix(name) {
  return String(name || '')
    .toUpperCase()
    .replace(/^(KOTA|KAB\.?|KECAMATAN|DAERAH)\s+/, '')
    .trim();
}
/** Ambil daftar kota (cache 24 jam). */
async function listCities(force) {
  const now = Date.now();
  if (!force && _cities && now - _citiesAt < CITY_TTL_MS) return _cities;

  const json = await requestJson(`${BASE}/kota/semua`, {
    headers: { 'User-Agent': UA, Accept: 'application/json' },
    timeout: 15000,
    useCache: true,
  });

  const data = (json && json.data) || [];
  if (!data.length) return _cities || [];

  _cities = data.map((c) => {
    const name = String(c.lokasi || '').trim();
    return { id: String(c.id), name, upper: name.toUpperCase(), core: stripPrefix(name) };
  });
  _citiesAt = now;
  return _cities;
}

/** Cari ID kota dari nama yang diketik user. */
async function findCity(query) {
  const cities = await listCities();
  if (!cities.length) return null;

  const raw = String(query || '').trim();
  const q = raw.toUpperCase();

  // 1) Alias manual (paling akurat untuk nama gaul).
  const alias = CITY_ALIASES[raw.toLowerCase()];
  if (alias) {
    const hit = cities.find((c) => c.upper === alias);
    if (hit) return hit;
  }

  // 2) Persis, dengan atau tanpa prefiks wilayah.
  const exact = cities.find((c) => c.upper === q);
  if (exact) return exact;

  const core = stripPrefix(raw);
  if (core) {
    const byCore = cities.find((c) => c.core === core);
    if (byCore) return byCore;

    // 3) Awalan cocok, minimal 4 huruf supaya tidak terlalu longgar.
    const byPrefix = cities.find((c) => c.core.startsWith(core) && core.length >= 4);
    if (byPrefix) return byPrefix;
  }

  return null;
}

/** Tanggal hari ini menurut zona WIB (WIB = UTC+7, tanpa DST). */
function todayWIB() {
  // Tambah 7 jam ke waktu UTC supaya tanggalnya sama dengan tanggal WIB.
  const wib = new Date(Date.now() + (7 * 60 * 60 * 1000));
  return wib.toISOString().slice(0, 10);
}

/** Ambil jadwal sholat sebuah kota. */
async function getJadwal(cityQuery) {
  const city = await findCity(cityQuery);
  if (!city) return { ok: false, reason: 'notfound' };

  const date = todayWIB();
  const json = await requestJson(`${BASE}/jadwal/${city.id}/${date}`, {
    headers: { 'User-Agent': UA, Accept: 'application/json' },
    timeout: 12000,
    useCache: true,
  });

  const data = json && json.data;
  if (!data || !data.jadwal) return { ok: false, reason: 'nodata' };

  const j = data.jadwal;
  return {
    ok: true,
    city: { id: city.id, name: city.name, area: data.daerah || null },
    date,
    jadwal: {
      tanggal: j.tanggal || null,
      imsak: j.imsak || null,
      subuh: j.subuh || null,
      terbit: j.terbit || null,
      dhuha: j.dhuha || null,
      dzuhur: j.dzuhur || null,
      ashar: j.ashar || null,
      maghrib: j.maghrib || null,
      isya: j.isya || null,
    },
  };
}

/** Lima waktu wajib + emoji, siap ditampilkan. */
function wajib(j) {
  return [
    ['Subuh', j.subuh, '\u{1F50B}'],
    ['Dzuhur', j.dzuhur, '\u2600\uFE0F'],
    ['Ashar', j.ashar, '\u{1F31E}'],
    ['Maghrib', j.maghrib, '\u{1F319}'],
    ['Isya', j.isya, '\u{1F312}'],
  ].filter((row) => row[1]);
}

module.exports = {
  getJadwal,
  findCity,
  listCities,
  wajib,
  todayWIB,
  stripPrefix,
  MAX_QUERY: 60,
};