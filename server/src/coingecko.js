// CoinGecko onchain API client (server-side only; key never leaves the server).
// Falls back to clearly-labelled SAMPLE data when no key is configured.
import { SAMPLE_TRENDING_PAYLOAD } from "./fixture.js";
import { mapTrendingPayload, mapPool } from "./pools.js";

const HOST = "https://pro-api.coingecko.com";
const CACHE_MS = 60_000;

export function createCoinGecko({ apiKey = process.env.COINGECKO_API_KEY, fetchFn = fetch } = {}) {
  const sampleMode = !apiKey;
  let trendingCache = { at: 0, cards: null };

  async function cgGet(path) {
    const res = await fetchFn(`${HOST}${path}`, {
      headers: { "x-cg-pro-api-key": apiKey, accept: "application/json" },
    });
    if (!res.ok) throw new Error(`CoinGecko ${res.status} for ${path}`);
    return res.json();
  }

  async function getTrending() {
    if (sampleMode) {
      return { sample: true, cards: mapTrendingPayload(SAMPLE_TRENDING_PAYLOAD) };
    }
    if (trendingCache.cards && Date.now() - trendingCache.at < CACHE_MS) {
      return { sample: false, cards: trendingCache.cards };
    }
    const payload = await cgGet(
      "/api/v3/onchain/networks/solana/trending_pools?include=base_token,quote_token,dex&page=1"
    );
    const cards = mapTrendingPayload(payload);
    trendingCache = { at: Date.now(), cards };
    return { sample: false, cards };
  }

  async function getPool(poolAddress) {
    if (sampleMode) {
      const cards = mapTrendingPayload(SAMPLE_TRENDING_PAYLOAD);
      return { sample: true, card: cards.find((c) => c.poolAddress === poolAddress) || null };
    }
    const payload = await cgGet(
      `/api/v3/onchain/networks/solana/pools/${encodeURIComponent(poolAddress)}?include=base_token,quote_token,dex`
    );
    const includedById = new Map((payload?.included ?? []).map((i) => [`${i.type}:${i.id}`, i]));
    return { sample: false, card: payload?.data ? mapPool(payload.data, includedById) : null };
  }

  /** Current USD prices for a list of pool addresses (alert engine). */
  async function getPoolPrices(poolAddresses) {
    const out = new Map();
    if (sampleMode) {
      for (const c of mapTrendingPayload(SAMPLE_TRENDING_PAYLOAD)) {
        if (poolAddresses.includes(c.poolAddress)) out.set(c.poolAddress, c.priceUsd);
      }
      return out;
    }
    // One multi-pool call when possible; falls back to per-pool reads.
    try {
      const joined = poolAddresses.map(encodeURIComponent).join(",");
      const payload = await cgGet(`/api/v3/onchain/networks/solana/pools/multi/${joined}`);
      for (const p of payload?.data ?? []) {
        const addr = p?.attributes?.address;
        const price = Number(p?.attributes?.base_token_price_usd);
        if (addr && Number.isFinite(price)) out.set(addr, price);
      }
    } catch {
      for (const addr of poolAddresses) {
        try {
          const { card } = await getPool(addr);
          if (card?.priceUsd != null) out.set(addr, card.priceUsd);
        } catch { /* skip pool this round */ }
      }
    }
    return out;
  }

  /** USD prices + metadata for token mints (wallet view). */
  async function getTokenPrices(mints) {
    const out = new Map();
    if (!mints.length) return out;
    if (sampleMode) return out; // wallet sample handled by caller
    const joined = mints.map(encodeURIComponent).join(",");
    const payload = await cgGet(`/api/v3/onchain/networks/solana/tokens/multi/${joined}`);
    for (const t of payload?.data ?? []) {
      const a = t?.attributes ?? {};
      const price = Number(a.price_usd);
      if (a.address && Number.isFinite(price)) {
        out.set(a.address, { priceUsd: price, symbol: a.symbol || null, name: a.name || null });
      }
    }
    return out;
  }

  return { sampleMode, getTrending, getPool, getPoolPrices, getTokenPrices };
}
