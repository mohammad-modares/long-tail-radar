import { test } from "node:test";
import assert from "node:assert/strict";
import {
  createWebacy,
  normalizeTokenRisk,
  webacyLevelForScore,
  webacyRiskFlags,
  webacyAlertLine,
} from "../src/webacy.js";
import { alertMessage } from "../src/telegram.js";
import { createStore } from "../src/store.js";
import { runAlertPass } from "../src/alerts.js";

const MINT = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";

function jsonRes(status, body) {
  return { ok: status >= 200 && status < 300, status, json: async () => body };
}

test("webacyLevelForScore follows the documented bands", () => {
  assert.equal(webacyLevelForScore(0), "low");
  assert.equal(webacyLevelForScore(23), "low");
  assert.equal(webacyLevelForScore(24), "medium");
  assert.equal(webacyLevelForScore(50), "medium");
  assert.equal(webacyLevelForScore(51), "high");
});

test("normalizeTokenRisk handles overallRisk + issue tags", () => {
  const risk = normalizeTokenRisk(
    {
      overallRisk: 72.6,
      count: 3,
      issues: [{ score: 30, tags: ["is_honeypot", "mintable"] }, { score: 5, tags: ["mintable"] }],
    },
    Date.parse("2026-12-11T00:00:00Z")
  );
  assert.equal(risk.score, 73);
  assert.equal(risk.level, "high");
  assert.equal(risk.honeypot, true);
  assert.deepEqual(risk.tags, ["is_honeypot", "mintable"]);
  assert.equal(risk.issueCount, 3);
  assert.equal(risk.source, "webacy");
  assert.equal(risk.checkedAt, "2026-12-11T00:00:00.000Z");
});

test("normalizeTokenRisk handles score/riskScore variants and rejects junk", () => {
  assert.equal(normalizeTokenRisk({ score: 10 }).level, "low");
  const lite = normalizeTokenRisk({ riskScore: 40, isHoneypot: true });
  assert.equal(lite.level, "medium");
  assert.equal(lite.honeypot, true);
  assert.equal(normalizeTokenRisk(null), null);
  assert.equal(normalizeTokenRisk({}), null);
  assert.equal(normalizeTokenRisk("nope"), null);
});

test("webacyRiskFlags derives card flags from the verdict", () => {
  assert.deepEqual(webacyRiskFlags(null), []);
  assert.deepEqual(webacyRiskFlags({ level: "low", honeypot: false }), []);
  assert.deepEqual(webacyRiskFlags({ level: "medium", honeypot: false }), ["webacy_medium_risk"]);
  assert.deepEqual(webacyRiskFlags({ level: "high", honeypot: true }), ["honeypot", "webacy_high_risk"]);
});

test("disabled without a key: no fetch, cards unchanged", async () => {
  let calls = 0;
  const webacy = createWebacy({
    apiKey: "",
    fetchFn: async () => {
      calls++;
      return jsonRes(200, { overallRisk: 90 });
    },
  });
  assert.equal(webacy.enabled, false);
  assert.equal(await webacy.tokenRisk(MINT), null);
  const card = { baseMint: MINT, riskFlags: ["new_pool"] };
  assert.equal(await webacy.enrichCard(card, { fetchMissing: true }), card);
  assert.equal(calls, 0);
});

test("tokenRisk sends x-api-key + chain=sol and caches for the TTL", async () => {
  const calls = [];
  let now = 1_000_000;
  const webacy = createWebacy({
    apiKey: "test-key",
    cacheMs: 60_000,
    now: () => now,
    fetchFn: async (url, init) => {
      calls.push({ url, init });
      return jsonRes(200, { overallRisk: 12, count: 0, issues: [] });
    },
  });
  const risk = await webacy.tokenRisk(MINT);
  assert.equal(risk.level, "low");
  assert.ok(calls[0].url.startsWith("https://api.webacy.com/tokens/"));
  assert.ok(calls[0].url.includes("chain=sol"));
  assert.equal(calls[0].init.headers["x-api-key"], "test-key");
  await webacy.tokenRisk(MINT);
  assert.equal(calls.length, 1); // cache hit
  now += 61_000;
  await webacy.tokenRisk(MINT);
  assert.equal(calls.length, 2);
});

test("tokenRisk returns null on errors and starts a cooldown on 429", async () => {
  const failing = createWebacy({ apiKey: "k", fetchFn: async () => jsonRes(500, {}) });
  assert.equal(await failing.tokenRisk(MINT), null);
  const throwing = createWebacy({
    apiKey: "k",
    fetchFn: async () => {
      throw new Error("down");
    },
  });
  assert.equal(await throwing.tokenRisk(MINT), null);

  let calls = 0;
  let now = 1_000_000;
  const limited = createWebacy({
    apiKey: "k",
    now: () => now,
    fetchFn: async () => {
      calls++;
      return jsonRes(429, { details: { resetAt: new Date(2_000_000).toISOString() } });
    },
  });
  assert.equal(await limited.tokenRisk(MINT), null);
  assert.equal(await limited.tokenRisk(MINT), null);
  assert.equal(calls, 1); // cooldown: no second call
  now = 2_000_001;
  await limited.tokenRisk(MINT);
  assert.equal(calls, 2);
});

test("enrichCard merges flags; enrichCards fetches only up to the limit", async () => {
  const fetched = [];
  const webacy = createWebacy({
    apiKey: "k",
    fetchFn: async (url) => {
      fetched.push(url);
      return jsonRes(200, { overallRisk: 88, issues: [{ tags: ["is_honeypot"] }] });
    },
  });
  const cards = [
    { baseMint: MINT, riskFlags: ["low_liquidity"] },
    { baseMint: "So11111111111111111111111111111111111111112", riskFlags: [] },
    { baseMint: null, riskFlags: [] },
  ];
  const out = await webacy.enrichCards(cards, { limit: 1 });
  assert.equal(fetched.length, 1);
  assert.equal(out[0].webacy.level, "high");
  assert.deepEqual(out[0].riskFlags, ["low_liquidity", "honeypot", "webacy_high_risk"]);
  assert.equal(out[1].webacy, undefined); // cache-only, nothing cached
  assert.equal(out[2], cards[2]); // no mint: untouched
  // After the first fetch, cache-only enrichment sees the verdict.
  const again = await webacy.enrichCards(cards, { limit: 0 });
  assert.equal(again[0].webacy.score, 88);
  assert.equal(fetched.length, 1);
});

test("alertMessage includes the Webacy line only when provided", () => {
  const alert = { tokenSymbol: "TEST", baselinePrice: 100 };
  const plain = alertMessage(alert, 15, 115);
  assert.doesNotMatch(plain, /Webacy/);
  assert.match(plain, /Data: CoinGecko\./);
  const line = webacyAlertLine({ score: 72, level: "high", honeypot: true, tags: ["is_honeypot", "mintable"] });
  const enriched = alertMessage(alert, 15, 115, line);
  assert.match(enriched, /Webacy token risk: <b>72\/100 \(high\)<\/b>/);
  assert.match(enriched, /possible honeypot/);
  assert.match(enriched, /Risk: Webacy/);
  assert.equal(webacyAlertLine(null), null);
});

test("alert pass appends the Webacy line and survives lookup failures", async () => {
  const store = createStore(":memory:");
  store.createAlert({
    userId: "777", poolAddress: "PoolAAA111111111111111111111111111111111",
    tokenSymbol: "TEST", baselinePrice: 100, thresholdPct: 10, direction: "any",
  });
  const coingecko = {
    sampleMode: false,
    async getPoolPrices() {
      return new Map([["PoolAAA111111111111111111111111111111111", 120]]);
    },
    async getPool() {
      return { sample: false, card: { baseMint: MINT } };
    },
  };
  const sent = [];
  const fetchFn = async (url, opts) => {
    sent.push(JSON.parse(opts.body));
    return { ok: true, json: async () => ({ ok: true }) };
  };
  const webacy = createWebacy({
    apiKey: "k",
    fetchFn: async () => jsonRes(200, { overallRisk: 65, issues: [{ tags: ["mintable"] }] }),
  });
  const r = await runAlertPass({ store, coingecko, botToken: "x", fetchFn, webacy });
  assert.deepEqual(r, { checked: 1, fired: 1 });
  assert.match(sent[0].text, /Webacy token risk: <b>65\/100 \(high\)<\/b>/);

  // A Webacy outage must not block the alert.
  const store2 = createStore(":memory:");
  store2.createAlert({
    userId: "888", poolAddress: "PoolAAA111111111111111111111111111111111",
    tokenSymbol: "TEST", baselinePrice: 100, thresholdPct: 10, direction: "any",
  });
  const broken = createWebacy({
    apiKey: "k",
    fetchFn: async () => {
      throw new Error("webacy down");
    },
  });
  const sent2 = [];
  const r2 = await runAlertPass({
    store: store2, coingecko, botToken: "x", webacy: broken,
    fetchFn: async (url, opts) => {
      sent2.push(JSON.parse(opts.body));
      return { ok: true, json: async () => ({ ok: true }) };
    },
  });
  assert.deepEqual(r2, { checked: 1, fired: 1 });
  assert.doesNotMatch(sent2[0].text, /Webacy/);
});
