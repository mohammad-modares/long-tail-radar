// Webacy (DD.xyz) token-risk client — server-side only; the key never
// leaves the server. Env-gated and fail-open: without WEBACY_API_KEY
// every lookup returns null and cards/alerts render exactly as before.
// A null result means "no verdict", never "safe".
//
// API facts (docs.webacy.com, verified 11 Dec 2026):
// - Base https://api.webacy.com, auth via the `x-api-key` header.
// - Token risk: GET /tokens/{tokenAddress}?chain=sol → risk score
//   0–100 (overallRisk; some surfaces expose score/riskScore) with
//   issues[] carrying tags (is_honeypot, mintable, freezeable, …).
//   Bands: 0–23 low, 23.1–50 medium, 50.1–100 high.
// - 429 = rate limit or compute-unit quota. The free DEMO tier
//   allows 500 CU/month, so results cache for 1h and a 429 starts a
//   cooldown until the reset time when one is given. Trending cards
//   only read the cache unless WEBACY_TRENDING_LIMIT opts into
//   fetching for the top cards; token detail views and fired alerts
//   fetch on demand.

const DEFAULT_BASE_URL = "https://api.webacy.com";
const DEFAULT_CACHE_MS = 60 * 60_000;

function num(v) {
  return typeof v === "number" && Number.isFinite(v) ? v : null;
}

function strList(v) {
  return Array.isArray(v) ? v.filter((x) => typeof x === "string" && x.length > 0) : [];
}

/** Webacy score bands: 0–23 low, 23.1–50 medium, 50.1–100 high. */
export function webacyLevelForScore(score) {
  if (score > 50) return "high";
  if (score > 23) return "medium";
  return "low";
}

/** Normalize a /tokens payload into the card-facing risk signal. */
export function normalizeTokenRisk(body, now = Date.now()) {
  if (!body || typeof body !== "object") return null;
  if (body.data && typeof body.data === "object") body = body.data;
  // Live /tokens shape (verified 11 Dec 2026): {risk:{score,issues|tags,…},
  // metadata, metrics, verified, check_id, checked_at, data_as_of}.
  const riskObj = body.risk && typeof body.risk === "object" ? body.risk : {};
  const score =
    num(body.overallRisk) ?? num(body.score) ?? num(body.riskScore) ??
    num(body.overall_risk) ?? num(body.risk_score) ??
    num(riskObj.score) ?? num(riskObj.overallRisk) ?? num(riskObj.riskScore) ??
    num(riskObj.overall_risk) ?? num(riskObj.risk_score);
  if (score === null) return null;
  const tags = new Set([...strList(body.tags), ...strList(riskObj.tags)]);
  for (const issues of [body.issues, riskObj.issues]) {
    if (Array.isArray(issues)) {
      for (const issue of issues) {
        if (issue && typeof issue === "object") {
          for (const tag of strList(issue.tags)) tags.add(tag);
          if (typeof issue.tag === "string" && issue.tag) tags.add(issue.tag);
        }
      }
    }
  }
  const tagList = [...tags];
  const honeypot =
    body.isHoneypot === true || riskObj.isHoneypot === true ||
    tagList.includes("is_honeypot") || tagList.includes("honeypot");
  return {
    score: Math.round(score),
    level: webacyLevelForScore(score),
    honeypot,
    tags: tagList.slice(0, 8),
    issueCount:
      num(body.count) ?? num(riskObj.count) ??
      (Array.isArray(riskObj.issues) ? riskObj.issues.length : Array.isArray(body.issues) ? body.issues.length : 0),
    source: "webacy",
    checkedAt: new Date(now).toISOString(),
  };
}

/** Extra card risk flags derived from a Webacy verdict. */
export function webacyRiskFlags(risk) {
  if (!risk) return [];
  const flags = [];
  if (risk.honeypot) flags.push("honeypot");
  if (risk.level === "high") flags.push("webacy_high_risk");
  else if (risk.level === "medium") flags.push("webacy_medium_risk");
  return flags;
}

function escapeHtml(text) {
  return String(text).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

/** One-line Webacy summary for Telegram alert messages (HTML mode). */
export function webacyAlertLine(risk) {
  if (!risk) return null;
  const honeypot = risk.honeypot ? " — flagged as a possible honeypot (selling may be blocked)" : "";
  const tags = risk.tags?.length ? ` Tags: ${escapeHtml(risk.tags.slice(0, 4).join(", "))}.` : "";
  return `🛡 Webacy token risk: <b>${risk.score}/100 (${risk.level})</b>${honeypot}.${tags}`;
}

export function createWebacy({
  apiKey = process.env.WEBACY_API_KEY || process.env.Webacy_api_key,
  baseUrl = process.env.WEBACY_API_BASE_URL || DEFAULT_BASE_URL,
  fetchFn = fetch,
  timeoutMs = 4000,
  cacheMs = DEFAULT_CACHE_MS,
  now = Date.now,
} = {}) {
  const key = (apiKey || "").trim();
  const enabled = key.length > 0;
  const base = String(baseUrl).replace(/\/+$/, "");
  const cache = new Map(); // mint -> { at, risk }
  let cooldownUntil = 0;

  function startCooldown(body) {
    let until = now() + 60 * 60_000;
    const resetAt = body?.details?.resetAt;
    if (typeof resetAt === "string") {
      const parsed = Date.parse(resetAt);
      if (Number.isFinite(parsed) && parsed > now()) until = parsed;
    }
    cooldownUntil = until;
  }

  /** Cached verdict only — never triggers a network call. */
  function cachedTokenRisk(mint) {
    if (!enabled || !mint) return null;
    const entry = cache.get(mint);
    if (entry && now() - entry.at < cacheMs) return entry.risk;
    return null;
  }

  /** Token risk for a Solana mint, or null when unavailable. */
  async function tokenRisk(mint) {
    if (!enabled || !mint) return null;
    const cached = cachedTokenRisk(mint);
    if (cached) return cached;
    if (now() < cooldownUntil) return null;
    let risk = null;
    try {
      const res = await fetchFn(`${base}/tokens/${encodeURIComponent(mint)}?chain=sol`, {
        headers: { "x-api-key": key, accept: "application/json" },
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (res.status === 429) {
        startCooldown(await res.json().catch(() => null));
        return null;
      }
      if (!res.ok) {
        console.warn(`webacy tokens lookup failed: HTTP ${res.status}`);
        return null;
      }
      const body = await res.json().catch(() => null);
      risk = normalizeTokenRisk(body, now());
      if (!risk) {
        const keys = body && typeof body === "object" ? Object.keys(body).join(",") : typeof body;
        const riskKeys =
          body?.risk && typeof body.risk === "object" ? Object.keys(body.risk).join(",") : "";
        console.warn(`webacy tokens lookup: unrecognized response shape (keys: ${keys}; risk: ${riskKeys})`);
      }
    } catch {
      return null;
    }
    if (risk) cache.set(mint, { at: now(), risk });
    return risk;
  }

  /**
   * Attach the Webacy signal to a card (additive: `webacy` field +
   * derived riskFlags). With fetchMissing=false only the cache is
   * consulted, which keeps trending responses inside the CU budget.
   */
  async function enrichCard(card, { fetchMissing = false } = {}) {
    if (!enabled || !card?.baseMint) return card;
    const risk = fetchMissing ? await tokenRisk(card.baseMint) : cachedTokenRisk(card.baseMint);
    if (!risk) return card;
    const flags = [...new Set([...(card.riskFlags || []), ...webacyRiskFlags(risk)])];
    return { ...card, webacy: risk, riskFlags: flags };
  }

  /** Enrich a card list; fetches only for the first `limit` cards. */
  async function enrichCards(cards, { limit = 0 } = {}) {
    if (!enabled || !Array.isArray(cards)) return cards;
    const out = [];
    for (let i = 0; i < cards.length; i++) {
      out.push(await enrichCard(cards[i], { fetchMissing: i < limit }));
    }
    return out;
  }

  return { enabled, tokenRisk, cachedTokenRisk, enrichCard, enrichCards };
}
