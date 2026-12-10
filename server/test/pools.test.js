import { test } from "node:test";
import assert from "node:assert/strict";
import {
  parsePairName, isExcludedPool, riskFlags, mapPool, mapTrendingPayload,
  checkThreshold, isValidSolanaAddress,
} from "../src/pools.js";
import { SAMPLE_TRENDING_PAYLOAD } from "../src/fixture.js";

test("parsePairName splits base/quote", () => {
  assert.deepEqual(parsePairName("BONK / SOL"), ["BONK", "SOL"]);
  assert.deepEqual(parsePairName(""), [null, null]);
  assert.deepEqual(parsePairName(null), [null, null]);
});

test("isExcludedPool drops stablecoin and wrapped bases", () => {
  assert.equal(isExcludedPool({ baseSymbol: "USDC", quoteSymbol: "SOL" }), true);
  assert.equal(isExcludedPool({ baseSymbol: "SOL", quoteSymbol: "USDC" }), true);
  assert.equal(isExcludedPool({ baseSymbol: "WSOL", quoteSymbol: "USDC" }), true);
  assert.equal(isExcludedPool({ baseSymbol: "BONK", quoteSymbol: "SOL" }), false);
  assert.equal(isExcludedPool({ name: "USDC / SOL" }), true);
  assert.equal(isExcludedPool({ name: "WIF / SOL" }), false);
});

test("riskFlags: low liquidity and new pool", () => {
  const now = Date.parse("2026-12-10T12:00:00Z");
  assert.deepEqual(riskFlags({ liquidityUsd: 5_000, poolCreatedAt: "2026-12-01T00:00:00Z" }, now), ["low_liquidity"]);
  assert.deepEqual(riskFlags({ liquidityUsd: 50_000, poolCreatedAt: "2026-12-10T10:00:00Z" }, now), ["new_pool"]);
  assert.deepEqual(riskFlags({ liquidityUsd: 1_000, poolCreatedAt: "2026-12-10T10:00:00Z" }, now), ["low_liquidity", "new_pool"]);
  assert.deepEqual(riskFlags({ liquidityUsd: 500_000, poolCreatedAt: "2026-01-01T00:00:00Z" }, now), []);
  assert.deepEqual(riskFlags({ liquidityUsd: null, poolCreatedAt: null }, now), []);
});

test("mapPool maps a CoinGecko pool to a consumer card", () => {
  const included = new Map(SAMPLE_TRENDING_PAYLOAD.included.map((i) => [`${i.type}:${i.id}`, i]));
  const card = mapPool(SAMPLE_TRENDING_PAYLOAD.data[0], included);
  assert.equal(card.baseSymbol, "SBONK");
  assert.equal(card.baseName, "Sample Bonk");
  assert.equal(card.dexName, "Raydium");
  assert.equal(card.priceUsd, 0.0000214);
  assert.equal(card.priceChange24hPct, 12.4);
  assert.equal(card.volume24hUsd, 1840000);
  assert.equal(card.liquidityUsd, 920000);
  assert.equal(card.txns24h.buys, 4210);
  assert.deepEqual(card.riskFlags, []);
});

test("mapTrendingPayload filters stable pools and sorts by volume", () => {
  const cards = mapTrendingPayload(SAMPLE_TRENDING_PAYLOAD);
  assert.equal(cards.length, 5); // USDC/SOL pool excluded
  assert.ok(cards.every((c) => c.baseSymbol !== "USDC"));
  assert.equal(cards[0].baseSymbol, "SBONK"); // highest 24h volume
  const thin = cards.find((c) => c.baseSymbol === "STHIN");
  assert.deepEqual(thin.riskFlags, ["low_liquidity"]);
  const fresh = cards.find((c) => c.baseSymbol === "SNEW");
  assert.deepEqual(fresh.riskFlags, ["new_pool"]);
});

test("checkThreshold fires on any/up/down crossings", () => {
  assert.equal(checkThreshold({ baselinePrice: 100, currentPrice: 112, thresholdPct: 10 }).fired, true);
  assert.equal(checkThreshold({ baselinePrice: 100, currentPrice: 105, thresholdPct: 10 }).fired, false);
  assert.equal(checkThreshold({ baselinePrice: 100, currentPrice: 88, thresholdPct: 10 }).fired, true);
  assert.equal(checkThreshold({ baselinePrice: 100, currentPrice: 88, thresholdPct: 10, direction: "up" }).fired, false);
  assert.equal(checkThreshold({ baselinePrice: 100, currentPrice: 88, thresholdPct: 10, direction: "down" }).fired, true);
  assert.equal(checkThreshold({ baselinePrice: 100, currentPrice: 110, thresholdPct: 10 }).fired, true); // boundary
  const r = checkThreshold({ baselinePrice: 200, currentPrice: 150, thresholdPct: 25 });
  assert.equal(r.changePct, -25);
  assert.equal(checkThreshold({ baselinePrice: 0, currentPrice: 10, thresholdPct: 10 }).fired, false);
});

test("isValidSolanaAddress", () => {
  assert.equal(isValidSolanaAddress("So11111111111111111111111111111111111111112"), true);
  assert.equal(isValidSolanaAddress("EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v"), true);
  assert.equal(isValidSolanaAddress("0OIl-not-base58"), false);
  assert.equal(isValidSolanaAddress("short"), false);
  assert.equal(isValidSolanaAddress(""), false);
  assert.equal(isValidSolanaAddress(null), false);
});
