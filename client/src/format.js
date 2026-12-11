// Plain-language formatting + explainers. Mechanism, never prediction:
// no buy/sell language anywhere in this file.

export function fmtUsd(v, { compact = true } = {}) {
  if (v == null || !Number.isFinite(v)) return "—";
  if (compact && Math.abs(v) >= 1000) {
    return "$" + Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 1 }).format(v);
  }
  if (Math.abs(v) < 0.01 && v !== 0) return "$" + v.toPrecision(2);
  return "$" + v.toLocaleString("en-US", { maximumFractionDigits: 2 });
}

export function fmtPrice(v) {
  if (v == null || !Number.isFinite(v)) return "—";
  if (v >= 1) return "$" + v.toLocaleString("en-US", { maximumFractionDigits: 2 });
  if (v >= 0.01) return "$" + v.toFixed(4);
  return "$" + v.toPrecision(2);
}

export function fmtPct(v) {
  if (v == null || !Number.isFinite(v)) return "—";
  const sign = v > 0 ? "+" : "";
  return `${sign}${v.toFixed(1)}%`;
}

export function fmtAge(hours) {
  if (hours == null) return "age unknown";
  if (hours < 1) return "under an hour old";
  if (hours < 24) return `${Math.round(hours)}h old`;
  const days = hours / 24;
  if (days < 30) return `${Math.round(days)}d old`;
  if (days < 365) return `${Math.round(days / 30)}mo old`;
  return `${(days / 365).toFixed(1)}y old`;
}

/** One plain-language line per card: the single most useful fact, explained. */
export function cardOneLiner(card) {
  if (card.riskFlags?.includes("low_liquidity")) {
    return `Liquidity ${fmtUsd(card.liquidityUsd)} — thin: even small trades can swing the price hard.`;
  }
  if (card.riskFlags?.includes("new_pool")) {
    return `Brand-new pool (${fmtAge(card.poolAgeHours)}): almost no track record yet.`;
  }
  if (card.volume24hUsd && card.liquidityUsd) {
    const ratio = card.volume24hUsd / card.liquidityUsd;
    if (ratio >= 2) return `Heavy trading today: ${fmtUsd(card.volume24hUsd)} changed hands — ${ratio.toFixed(1)}× the pool's liquidity.`;
    if (ratio <= 0.2) return `Quiet today: ${fmtUsd(card.volume24hUsd)} traded in 24h. Prices move less when few people trade.`;
  }
  return `${fmtUsd(card.volume24hUsd)} traded in the last 24 hours on ${card.dexName || "a Solana DEX"}.`;
}

/** "What this means" lines for the token page. Facts about mechanics only. */
export function explainers(card) {
  const lines = [];
  if (card.liquidityUsd != null) {
    lines.push({
      title: "Liquidity",
      body:
        card.liquidityUsd < 10_000
          ? `${fmtUsd(card.liquidityUsd)} sits in this pool. That is thin — a single modest trade can move the price a lot, in either direction.`
          : `${fmtUsd(card.liquidityUsd)} sits in this pool. Deeper pools absorb trades with smaller price moves.`,
    });
  }
  if (card.volume24hUsd != null && card.liquidityUsd) {
    const ratio = card.volume24hUsd / card.liquidityUsd;
    lines.push({
      title: "Trading activity",
      body: `${fmtUsd(card.volume24hUsd)} was traded in 24h — about ${ratio.toFixed(1)}× the pool's liquidity. High turnover means the price you see can change quickly.`,
    });
  }
  if (card.poolAgeHours != null) {
    lines.push({
      title: "Pool age",
      body:
        card.poolAgeHours < 24
          ? `This pool is ${fmtAge(card.poolAgeHours)}. New pools have little history, and early prices are often the most volatile.`
          : `This pool is ${fmtAge(card.poolAgeHours)}. Older pools have more trading history to judge stability by.`,
    });
  }
  if (card.txns24h?.buys != null && card.txns24h?.sells != null) {
    lines.push({
      title: "Trades in 24h",
      body: `${card.txns24h.buys.toLocaleString()} buys and ${card.txns24h.sells.toLocaleString()} sells. This counts trades, not people — one person can make many trades.`,
    });
  }
  if (card.webacy) {
    const w = card.webacy;
    const tags = w.tags?.length ? ` Signals found: ${w.tags.slice(0, 4).join(", ")}.` : "";
    lines.push({
      title: "Contract risk (Webacy)",
      body:
        `Webacy scores this token's contract ${w.score}/100 (${w.level} risk) from checks like mint/freeze authority, honeypot behavior and holder concentration.${tags}` +
        (w.honeypot
          ? " It is flagged as a possible honeypot — a token you can buy but may not be able to sell."
          : " A low score means fewer of those mechanical red flags were found; it is not a guarantee about price or safety."),
    });
  }
  lines.push({
    title: "What a DEX pool is",
    body: `A pool is a pot of two tokens on ${card.dexName || "a decentralized exchange"}. Prices come from the ratio in the pot, not from an order book — big trades shift the ratio, and the price, immediately.`,
  });
  return lines;
}

export const RISK_LABELS = {
  low_liquidity: "Thin liquidity",
  new_pool: "New pool",
  honeypot: "Possible honeypot",
  webacy_high_risk: "Webacy: high token risk",
  webacy_medium_risk: "Webacy: medium token risk",
};
