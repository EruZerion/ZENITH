'use strict';

/**
 * ============================================================
 *  CUACA — Open-Meteo (gratis, TANPA API key)
 * ============================================================
 *
 *  Kenapa Open-Meteo, bukan wttr.in?
 *  - wttr.in sering rate-limit & lambat ( popularly dipakai scraper ).
 *  - Open-Meteo punya API resmi, didokumentasikan, dan gratis 10.000 req/hari.
 *  - wttr.in sering berubah format tanpa pemberitahuan.
 *
 *  Dua tahap:
 *    1) Geocoding  : nama kota  -> latitude/longitude
 *    2) Forecast   : lat/lon    -> cuaca saat ini
 *
 *  Semua request punya timeout + cache (lihat src/lib/api.js).
 */

const { requestJson } = require('./api');

const GEO_URL = 'https://geocoding-api.open-meteo.com/v1/search';
const FORECAST_URL = 'https://api.open-meteo.com/v1/forecast';

/**
 * Peta kode cuaca WMO (dokumen resmi Open-Meteo).
 * Nilai = [kondisi Bahasa Indonesia, emoji].
 */
const WMO = {
  0: ['Cerah', '\u2600\uFE0F'],
  1: ['Cerah berawan', '\u26C5'],
  2: ['Berawan sebagian', '\u26C5'],
  3: ['Mendung', '\u2601\uFE0F'],
  45: ['Berkabut', '\u2601\uFE0F'],
  48: ['Kabut beku', '\u2744\uFE0F'],
  51: ['Gerimis ringan', '\uD74D'],
  53: ['Gerimis sedang', '\uD74D'],
  55: ['Gerimis lebat', '\uD74D'],
  56: ['Gerimis beku ringan', '\uD74D'],
  57: ['Gerimis beku lebat', '\uD74D'],
  61: ['Hujan ringan', '\uD74C\uFE0F'],
  63: ['Hujan sedang', '\uD74C\uFE0F'],
  65: ['Hujan lebat', '\uD74C\uFE0F'],
  66: ['Hujan beku ringan', '\uD74C\uFE0F'],
  67: ['Hujan beku lebat', '\uD74C\uFE0F'],
  71: ['Salju ringan', '\u2744\uFE0F'],
  73: ['Salju sedang', '\u2744\uFE0F'],
  75: ['Salju lebat', '\u2744\uFE0F'],
  77: ['Butiran salju', '\u2744\uFE0F'],
  80: ['Hujan lokal ringan', '\uD74C\uFE0F'],
  81: ['Hujan lokal sedang', '\uD74C\uFE0F'],
  82: ['Hujan lokal deras', '\uD74C\uFE0F'],
  85: ['Salju lokal ringan', '\u2744\uFE0F'],
  86: ['Salju lokal lebat', '\u2744\uFE0F'],
  95: ['Badai petir', '\u26A1'],
  96: ['Badai petir + es', '\u26A1'],
  99: ['Badai petir es berat', '\u26A1'],
};

/** Terjemahkan kode WMO -> [kondisi, emoji]. */
function describeWeather(code) {
  // Number(null) = 0, dan 0 adalah "Cerah" — jadi harus dicek dulu,
  // kalau tidak `null` akan salah tampil sebagai cerah.
  if (code === null || code === undefined || code === '') {
    return ['Tidak diketahui', '\u2753'];
  }
  const n = Number(code);
  if (!Number.isFinite(n)) return ['Tidak diketahui', '\u2753'];
  return WMO[n] || ['Tidak diketahui', '\u2753'];
}

/** Arah angin dari derajat (0 = utara,clockwise). */
function windDirection(deg) {
  const dirs = ['Utara', 'Timur Laut', 'Timur', 'Tenggara',
    'Selatan', 'Barat Daya', 'Barat', 'Barat Laut'];
  const i = Math.round(((Number(deg) || 0) % 360) / 45) % 8;
  return dirs[i];
}

/**
 * Cari koordinat kota.
 * @returns {Promise<object|null>}
 */
async function geocode(query) {
  const url = `${GEO_URL}?name=${encodeURIComponent(query)}&count=5&language=id&format=json`;
  const json = await requestJson(url, { timeout: 12000, useCache: true });
  const results = (json && json.results) || [];
  if (!results.length) return null;

  // Prioritaskan hasil yang namanya persis cocok dengan query,
  // lalu yang berasal dari Indonesia (kalau memang_country Indonesia ),
  // lalu yang palingomini.
  const q = String(query).toLowerCase().trim();
  const scored = results.map((r) => {
    let s = 0;
    const name = String(r.name || '').toLowerCase();
    if (name === q) s += 50;
    else if (name.startsWith(q)) s += 25;
    if (String(r.country || '').toLowerCase() === 'indonesia') s += 12;
    if (r.feature_code === 'PPLC') s += 8; // ibu kota
    if (r.population) s += Math.min(10, Math.round(Math.log10(r.population + 10)));
    return { r, s };
  });

  scored.sort((a, b) => b.s - a.s);
  return scored[0].r;
}

/**
 * Ambil cuaca saat ini di suatu koordinat.
 * @returns {Promise<object|null>}
 */
async function fetchCurrent(latitude, longitude) {
  const url = `${FORECAST_URL}?latitude=${latitude}&longitude=${longitude}`
    + '&current=temperature_2m,relative_humidity_2m,apparent_temperature,'
    + 'weather_code,wind_speed_10m,wind_direction_10m,is_day'
    + '&timezone=auto';

  const json = await requestJson(url, { timeout: 12000, useCache: true });
  const cur = json && json.current;
  if (!cur) return null;

  const [desc, emoji] = describeWeather(cur.weather_code);

  return {
    temperature: cur.temperature_2m,
    feelsLike: cur.apparent_temperature,
    humidity: cur.relative_humidity_2m,
    windSpeed: cur.wind_speed_10m,
    windDir: windDirection(cur.wind_direction_10m),
    windDeg: cur.wind_direction_10m,
    code: cur.weather_code,
    condition: desc,
    emoji,
    isDay: cur.is_day === 1,
    // Waktu lokal di kota tersebut (Open-Meteofurnished).
    localTime: cur.time || null,
    timezone: (json && json.timezone) || null,
  };
}

/**
 * Cari cuaca sebuah kota (geocode + forecast).
 * @returns {Promise<{ok:true, place:object, weather:object}|{ok:false, reason:string, suggestions?:string[]}>}
 */
async function getWeather(query) {
  const q = String(query || '').trim();
  if (!q) return { ok: false, reason: 'empty' };
  if (q.length > 80) return { ok: false, reason: 'toolong' };

  const place = await geocode(q);
  if (!place) return { ok: false, reason: 'notfound' };

  const weather = await fetchCurrent(place.latitude, place.longitude);
  if (!weather) return { ok: false, reason: 'weatherfail' };

  // Nama yang lebih informatif: "Jakarta, DKI Jakarta, Indonesia".
  const label = [place.name, place.admin1, place.country]
    .filter(Boolean)
    .filter((v, i, arr) => arr.indexOf(v) === i)
    .join(', ');

  return {
    ok: true,
    place: {
      name: place.name,
      admin1: place.admin1 || null,
      country: place.country || null,
      latitude: place.latitude,
      longitude: place.longitude,
      label,
    },
    weather,
  };
}

module.exports = {
  getWeather,
  geocode,
  fetchCurrent,
  describeWeather,
  windDirection,
  WMO,
};