'use strict';

/**
 * ============================================================
 *  STEAM STORE API  —  Pencarian Game & Harga di Steam Indonesia
 * ============================================================
 *
 *  Endpoint publik Steam Store API tidak butuh API key.
 *  Data langsung dalam Rupiah (cc=id) dan bahasa Indonesia (l=indonesia).
 */

const axios = require('axios');

const STEAM_SEARCH_API = 'https://store.steampowered.com/api/storesearch/';
const STEAM_APP_DETAILS_API = 'https://store.steampowered.com/api/appdetails';

/**
 * Cari game di Steam Store Indonesia.
 * 
 * @param {string} query - Nama game yang dicari
 * @returns {Promise<Object|null>} Data game atau null jika tidak ditemukan
 */
async function searchSteamGame(query) {
  if (!query || typeof query !== 'string') {
    return null;
  }

  const searchUrl = `${STEAM_SEARCH_API}?term=${encodeURIComponent(query)}&l=indonesia&cc=id`;

  try {
    const response = await axios.get(searchUrl, {
      timeout: 10000,
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
      },
    });

    const data = response.data;

    // Validasi struktur respons
    if (!data || !data.items || !Array.isArray(data.items) || data.items.length === 0) {
      return null;
    }

    // Ambil item teratas (paling relevan)
    const game = data.items[0];

    // Ekstrak data dasar
    const result = {
      id: game.id,
      title: game.name,
      tinyImage: game.tiny_image,
      headerImage: `https://cdn.akamai.steamstatic.com/steam/apps/${game.id}/header.jpg`,
      link: `https://store.steampowered.com/app/${game.id}`,
    };

    // Handling harga & diskon
    if (game.price && typeof game.price === 'object') {
      const priceData = game.price;

      // Harga dalam sen, wajib dibagi 100
      const initialPrice = priceData.initial ? priceData.initial / 100 : 0;
      const finalPrice = priceData.final ? priceData.final / 100 : 0;

      // Format ke Rupiah
      const formatRupiah = (amount) => {
        if (amount === 0) return 'Gratis / Belum Ada Harga';
        return 'Rp ' + new Intl.NumberFormat('id-ID').format(amount);
      };

      result.initialPrice = formatRupiah(initialPrice);
      result.finalPrice = formatRupiah(finalPrice);

      // Hitung diskon
      if (priceData.discount_percent && priceData.discount_percent > 0) {
        result.discount = priceData.discount_percent;
      } else {
        result.discount = 0;
      }

      // Untuk game gratis atau belum ada harga
      if (initialPrice === 0 && finalPrice === 0) {
        result.initialPrice = 'Gratis / Belum Ada Harga';
        result.finalPrice = 'Gratis / Belum Ada Harga';
        result.discount = 0;
      }
    } else {
      // Tidak ada info harga (coming soon, unreleased, dll)
      result.initialPrice = 'Gratis / Belum Ada Harga';
      result.finalPrice = 'Gratis / Belum Ada Harga';
      result.discount = 0;
    }

    return result;

  } catch (error) {
    // Log error untuk debugging (opsional)
    if (error.code === 'ECONNABORTED') {
      console.error('[Steam API] Timeout:', query);
    } else if (error.response) {
      console.error('[Steam API] HTTP Error:', error.response.status);
    } else {
      console.error('[Steam API] Error:', error.message);
    }

    return null;
  }
}

/**
 * Ambil detail lengkap game dari Steam (opsional, untuk fitur lanjutan).
 * Endpoint ini memberikan data lebih detail tapi response-nya lebih berat.
 * 
 * @param {number} appId - Steam App ID
 * @returns {Promise<Object|null>} Detail game atau null
 */
async function getGameDetails(appId) {
  if (!appId) return null;

  const detailUrl = `${STEAM_APP_DETAILS_API}?appids=${appId}&l=indonesia&cc=id`;

  try {
    const response = await axios.get(detailUrl, {
      timeout: 10000,
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
      },
    });

    const data = response.data;
    
    if (!data || !data[appId] || !data[appId].success) {
      return null;
    }

    return data[appId].data;

  } catch (error) {
    console.error('[Steam API Details] Error:', error.message);
    return null;
  }
}

module.exports = {
  searchSteamGame,
  getGameDetails,
};
