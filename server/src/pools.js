// Pure mapping/filtering logic for CoinGecko onchain pool payloads.
// No network, no env — everything here is unit-tested.

const STABLE_OR_WRAPPED_SYMBOLS = new Set([
  "USDC", "USDT", "DAI", "USDS", "PYUSD", "USDH", "UXD", "USDC.E", "USDT.E",
  "CASH", "USDG", "USD1", "FDUSD", "TUSD", "USDP", "FRAX", "GUSD", "LUSD",
  "WSOL", "SOL", "WBTC", "WETH", "CBBTC", "MSOL", "JITOSOL", "BSOL", "STSOL",
]);

const LOW_LIQUIDITY_USD = 10_000;
const NEW_POOL_MS = 24 * 60 * 60 * 1000;

function num(v) {
  const n = typeof v === "string" ? Number(v) : v;
  return typeof n === "number" && Number.isFinite(n) ? n : null;
}

/** Split a pool display name like "BONK / SOL" into [base, quote]. */
export function parsePairName(name) {
  if (!name || typeof name !== "string") return [null, null];
  const parts = name.split("/").map((s) => s.trim());
  return [parts[0] || null, parts[1] || null];
}

/** A pool is excluded when its base token is a stablecoin or wrapped asset. */
export function isExcludedPool({ baseSymbol, quoteSymbol, name }) {
  const base = (baseSymbol || parsePairName(name)[0] || "").toUpperCase();
  if (!base) return true;
  if (STABLE_OR_WRAPPED_SYMBOLS.has(base)) return true;
  // Stable-vs-stable or wrapped-only pools add nothing to a long-tail view.
  const quote = (quoteSymbol || parsePairName(name)[1] || "").toUpperCase();
  if (STABLE_OR_WRAPPED_SYMBOLS.has(base) && STABLE_OR_WRAPPED_SYMBOLS.has(quote)) return true;
  return false;
}

export function riskFlags({ liquidityUsd, poolCreatedAt }, now = Date.now()) {
  const flags = [];
  if (liquidityUsd != null && liquidityUsd < LOW_LIQUIDITY_USD) flags.push("low_liquidity");
  const created = poolCreatedAt ? Date.parse(poolCreatedAt) : NaN;
  if (Number.isFinite(created) && now - created < NEW_POOL_MS) flags.push("new_pool");
  return flags;
}

/**
 * Map one CoinGecko onchain pool object (JSON:API shape) to a consumer card.
 * `includedById` maps "type:id" -> included resource for token/dex lookups.
 */
export function mapPool(pool, includedById = new Map(), now = Date.now()) {
  const a = pool?.attributes ?? {};
  const rel = pool?.relationships ?? {};
  const baseRef = rel.base_token?.data;
  const quoteRef = rel.quote_token?.data;
  const dexRef = rel.dex?.data;
  const baseToken = baseRef ? includedById.get(`${baseRef.type}:${baseRef.id}`) : null;
  const quoteToken = quoteRef ? includedById.get(`${quoteRef.type}:${quoteRef.id}`) : null;
  const dex = dexRef ? includedById.get(`${dexRef.type}:${dexRef.id}`) : null;

  const [nameBase, nameQuote] = parsePairName(a.name);
  const baseSymbol = baseToken?.attributes?.symbol || nameBase;
  const quoteSymbol = quoteToken?.attributes?.symbol || nameQuote;
  const liquidityUsd = num(a.reserve_in_usd);
  const poolCreatedAt = a.pool_created_at || null;

  return {
    poolAddress: a.address || null,
    name: a.name || null,
    baseSymbol: baseSymbol || null,
    baseName: baseToken?.attributes?.name || null,
    baseMint: baseToken?.attributes?.address || null,
    quoteSymbol: quoteSymbol || null,
    dexName: dex?.attributes?.name || dexRef?.id || null,
    priceUsd: num(a.base_token_price_usd),
    priceChange24hPct: num(a.price_change_percentage?.h24),
    volume24hUsd: num(a.volume_usd?.h24),
    liquidityUsd,
    poolCreatedAt,
    poolAgeHours:
      poolCreatedAt && Number.isFinite(Date.parse(poolCreatedAt))
        ? Math.max(0, (now - Date.parse(poolCreatedAt)) / 3_600_000)
        : null,
    txns24h: {
      buys: num(a.transactions?.h24?.buys),
      sells: num(a.transactions?.h24?.sells),
    },
    riskFlags: riskFlags({ liquidityUsd, poolCreatedAt }, now),
  };
}

/** Map a full trending-pools payload to sorted, filtered consumer cards. */
export function mapTrendingPayload(payload, now = Date.now()) {
  const includedById = new Map();
  for (const item of payload?.included ?? []) {
    includedById.set(`${item.type}:${item.id}`, item);
  }
  const cards = (payload?.data ?? [])
    .map((p) => mapPool(p, includedById, now))
    .filter((c) => c.poolAddress && c.priceUsd != null)
    .filter((c) => !isExcludedPool({ baseSymbol: c.baseSymbol, quoteSymbol: c.quoteSymbol, name: c.name }));
  cards.sort((x, y) => (y.volume24hUsd ?? 0) - (x.volume24hUsd ?? 0));
  return cards;
}

/**
 * Pure alert threshold check.
 * direction: "up" | "down" | "any". Returns { fired, changePct }.
 */
export function checkThreshold({ baselinePrice, currentPrice, thresholdPct, direction = "any" }) {
  if (!(baselinePrice > 0) || !(currentPrice > 0) || !(thresholdPct > 0)) {
    return { fired: false, changePct: null };
  }
  const changePct = ((currentPrice - baselinePrice) / baselinePrice) * 100;
  let fired = false;
  if (direction === "up") fired = changePct >= thresholdPct;
  else if (direction === "down") fired = changePct <= -thresholdPct;
  else fired = Math.abs(changePct) >= thresholdPct;
  return { fired, changePct };
}

/** Base58 Solana address validation (32–44 chars, base58 alphabet). */
export function isValidSolanaAddress(addr) {
  if (typeof addr !== "string") return false;
  if (addr.length < 32 || addr.length > 44) return false;
  return /^[1-9A-HJ-NP-Za-km-z]+$/.test(addr);
}
