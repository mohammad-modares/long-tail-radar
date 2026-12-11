// Alert engine: every 2 minutes, compare live pool prices with alert
// baselines and fire Telegram messages when a threshold is crossed.
import { checkThreshold } from "./pools.js";
import { sendTelegramMessage, alertMessage } from "./telegram.js";
import { webacyAlertLine } from "./webacy.js";

export async function runAlertPass({ store, coingecko, botToken, fetchFn = fetch, webacy = null }) {
  const active = store.listActive();
  if (!active.length) return { checked: 0, fired: 0 };
  const pools = [...new Set(active.map((a) => a.poolAddress))];
  const prices = await coingecko.getPoolPrices(pools);
  let fired = 0;
  for (const alert of active) {
    const currentPrice = prices.get(alert.poolAddress);
    if (currentPrice == null) continue;
    const { fired: hit, changePct } = checkThreshold({
      baselinePrice: alert.baselinePrice,
      currentPrice,
      thresholdPct: alert.thresholdPct,
      direction: alert.direction,
    });
    if (!hit) continue;
    // Best-effort Webacy risk line: a failed lookup must never block
    // or delay the price alert itself.
    let webacyLine = null;
    if (webacy?.enabled) {
      try {
        const { card } = (await coingecko.getPool?.(alert.poolAddress)) || {};
        if (card?.baseMint) webacyLine = webacyAlertLine(await webacy.tokenRisk(card.baseMint));
      } catch {
        webacyLine = null;
      }
    }
    try {
      await sendTelegramMessage({
        botToken,
        chatId: alert.userId,
        text: alertMessage(alert, changePct, currentPrice, webacyLine),
        fetchFn,
      });
    } catch (err) {
      console.error(`[alert] delivery failed for alert ${alert.id}: ${err.message}`);
      continue; // keep active; retry next pass
    }
    store.markFired(alert.id, changePct);
    fired += 1;
  }
  return { checked: active.length, fired };
}

export function startAlertEngine({ store, coingecko, botToken, webacy = null, intervalMs = 120_000 }) {
  const tick = () =>
    runAlertPass({ store, coingecko, botToken, webacy }).catch((err) =>
      console.error(`[alert] pass failed: ${err.message}`)
    );
  const timer = setInterval(tick, intervalMs);
  timer.unref?.();
  return timer;
}
