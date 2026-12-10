// Alert engine: every 2 minutes, compare live pool prices with alert
// baselines and fire Telegram messages when a threshold is crossed.
import { checkThreshold } from "./pools.js";
import { sendTelegramMessage, alertMessage } from "./telegram.js";

export async function runAlertPass({ store, coingecko, botToken, fetchFn = fetch }) {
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
    try {
      await sendTelegramMessage({
        botToken,
        chatId: alert.userId,
        text: alertMessage(alert, changePct, currentPrice),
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

export function startAlertEngine({ store, coingecko, botToken, intervalMs = 120_000 }) {
  const tick = () =>
    runAlertPass({ store, coingecko, botToken }).catch((err) =>
      console.error(`[alert] pass failed: ${err.message}`)
    );
  const timer = setInterval(tick, intervalMs);
  timer.unref?.();
  return timer;
}
