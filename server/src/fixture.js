// SAMPLE data — used only when COINGECKO_API_KEY is not configured, so the
// app still runs for local development and judging from the README.
// Every response built from this is labelled sample:true end-to-end.
// These are invented numbers, not live market data.

const now = Date.now();
const iso = (msAgo) => new Date(now - msAgo).toISOString();
const H = 3_600_000;

function pool(id, attrs, base, quote, dexId) {
  return {
    id,
    type: "pool",
    attributes: attrs,
    relationships: {
      base_token: { data: { id: `solana_${base.address}`, type: "token" } },
      quote_token: { data: { id: `solana_${quote.address}`, type: "token" } },
      dex: { data: { id: dexId, type: "dex" } },
    },
  };
}

const SOL = { address: "So11111111111111111111111111111111111111112", name: "Wrapped SOL", symbol: "SOL" };
const USDC = { address: "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v", name: "USD Coin", symbol: "USDC" };

const TOKENS = [
  { address: "Samp1eBONKxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx", name: "Sample Bonk", symbol: "SBONK" },
  { address: "Samp1eWIFxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx", name: "Sample Wif", symbol: "SWIF" },
  { address: "Samp1ePOPxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx", name: "Sample Popcat", symbol: "SPOP" },
  { address: "Samp1eNEWxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx", name: "Sample Newcoin", symbol: "SNEW" },
  { address: "Samp1eTHINxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx", name: "Sample Thinpool", symbol: "STHIN" },
];

export const SAMPLE_TRENDING_PAYLOAD = {
  data: [
    pool("sample_pool_1", {
      name: "SBONK / SOL", address: "Samp1ePoo1111111111111111111111111111111",
      base_token_price_usd: "0.0000214", price_change_percentage: { h24: "12.4" },
      volume_usd: { h24: "1840000" }, reserve_in_usd: "920000",
      pool_created_at: iso(400 * H), transactions: { h24: { buys: 4210, sells: 3890 } },
    }, TOKENS[0], SOL, "raydium"),
    pool("sample_pool_2", {
      name: "SWIF / SOL", address: "Samp1ePoo1222222222222222222222222222222",
      base_token_price_usd: "1.84", price_change_percentage: { h24: "-6.2" },
      volume_usd: { h24: "960000" }, reserve_in_usd: "540000",
      pool_created_at: iso(900 * H), transactions: { h24: { buys: 1980, sells: 2240 } },
    }, TOKENS[1], SOL, "orca"),
    pool("sample_pool_3", {
      name: "SPOP / SOL", address: "Samp1ePoo1333333333333333333333333333333",
      base_token_price_usd: "0.62", price_change_percentage: { h24: "31.7" },
      volume_usd: { h24: "610000" }, reserve_in_usd: "210000",
      pool_created_at: iso(200 * H), transactions: { h24: { buys: 1540, sells: 1120 } },
    }, TOKENS[2], SOL, "meteora"),
    pool("sample_pool_4", {
      name: "SNEW / SOL", address: "Samp1ePoo1444444444444444444444444444444",
      base_token_price_usd: "0.0042", price_change_percentage: { h24: "148.0" },
      volume_usd: { h24: "240000" }, reserve_in_usd: "38000",
      pool_created_at: iso(5 * H), transactions: { h24: { buys: 860, sells: 410 } },
    }, TOKENS[3], SOL, "raydium"),
    pool("sample_pool_5", {
      name: "STHIN / USDC", address: "Samp1ePoo1555555555555555555555555555555",
      base_token_price_usd: "0.91", price_change_percentage: { h24: "-18.3" },
      volume_usd: { h24: "12000" }, reserve_in_usd: "6400",
      pool_created_at: iso(70 * H), transactions: { h24: { buys: 64, sells: 91 } },
    }, TOKENS[4], USDC, "orca"),
    // Stablecoin pool — must be filtered out by the mapper:
    pool("sample_pool_6", {
      name: "USDC / SOL", address: "Samp1ePoo1666666666666666666666666666666",
      base_token_price_usd: "1.00", price_change_percentage: { h24: "0.0" },
      volume_usd: { h24: "9000000" }, reserve_in_usd: "5000000",
      pool_created_at: iso(2000 * H), transactions: { h24: { buys: 9000, sells: 9000 } },
    }, USDC, SOL, "raydium"),
  ],
  included: [
    ...TOKENS.map((t) => ({ id: `solana_${t.address}`, type: "token", attributes: t })),
    { id: `solana_${SOL.address}`, type: "token", attributes: SOL },
    { id: `solana_${USDC.address}`, type: "token", attributes: USDC },
    { id: "raydium", type: "dex", attributes: { name: "Raydium" } },
    { id: "orca", type: "dex", attributes: { name: "Orca" } },
    { id: "meteora", type: "dex", attributes: { name: "Meteora" } },
  ],
};

export const SAMPLE_WALLET = {
  solBalance: 4.25,
  solPriceUsd: 172.4,
  holdings: [
    { mint: TOKENS[0].address, symbol: "SBONK", name: "Sample Bonk", amount: 12500000, priceUsd: 0.0000214 },
    { mint: TOKENS[1].address, symbol: "SWIF", name: "Sample Wif", amount: 140, priceUsd: 1.84 },
    { mint: TOKENS[2].address, symbol: "SPOP", name: "Sample Popcat", amount: 85, priceUsd: 0.62 },
  ],
};
