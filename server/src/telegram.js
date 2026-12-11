// Telegram Mini App initData validation + Bot API message delivery.
import { createHmac, timingSafeEqual } from "node:crypto";

/**
 * Validate Telegram WebApp initData per Telegram docs:
 * secret = HMAC_SHA256(key="WebAppData", msg=bot_token);
 * hash == HMAC_SHA256(key=secret, msg=data_check_string).
 * Returns { ok, user } — user parsed from the `user` field when present.
 */
export function validateInitData(initData, botToken, { maxAgeSec = 24 * 3600 } = {}) {
  if (!initData || !botToken) return { ok: false, user: null, reason: "missing" };
  const params = new URLSearchParams(initData);
  const hash = params.get("hash");
  if (!hash) return { ok: false, user: null, reason: "no-hash" };
  params.delete("hash");
  const checkString = [...params.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([k, v]) => `${k}=${v}`)
    .join("\n");
  const secret = createHmac("sha256", "WebAppData").update(botToken).digest();
  const computed = createHmac("sha256", secret).update(checkString).digest("hex");
  const a = Buffer.from(computed, "hex");
  const b = Buffer.from(hash, "hex");
  if (a.length !== b.length || !timingSafeEqual(a, b)) {
    return { ok: false, user: null, reason: "bad-hash" };
  }
  const authDate = Number(params.get("auth_date"));
  if (Number.isFinite(authDate) && Date.now() / 1000 - authDate > maxAgeSec) {
    return { ok: false, user: null, reason: "stale" };
  }
  let user = null;
  try { user = JSON.parse(params.get("user") || "null"); } catch { /* ignore */ }
  return { ok: true, user, reason: null };
}

export async function sendTelegramMessage({ botToken, chatId, text, fetchFn = fetch }) {
  if (!botToken) {
    console.log(`[alert] (no TELEGRAM_BOT_TOKEN; log only) to ${chatId}: ${text}`);
    return { sent: false, logged: true };
  }
  const res = await fetchFn(`https://api.telegram.org/bot${botToken}/sendMessage`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ chat_id: chatId, text, parse_mode: "HTML" }),
  });
  if (!res.ok) throw new Error(`Telegram sendMessage ${res.status}`);
  return { sent: true, logged: false };
}

/** Build the /start reply (pure; returns null for non-/start updates). */
export function startReply(update, webAppUrl) {
  const msg = update?.message;
  if (!msg?.chat?.id || typeof msg.text !== "string") return null;
  if (!msg.text.trim().startsWith("/start")) return null;
  return {
    chat_id: msg.chat.id,
    text:
      "📡 <b>Long Tail Radar</b>\n" +
      "Solana's trending long-tail tokens, explained in plain language — with price-move alerts and a read-only wallet view.\n" +
      "Data: CoinGecko. Not financial advice.",
    parse_mode: "HTML",
    reply_markup: {
      inline_keyboard: [[{ text: "Open Radar", web_app: { url: webAppUrl } }]],
    },
  };
}

export async function sendBotReply({ botToken, payload, fetchFn = fetch }) {
  if (!botToken) return { sent: false };
  const res = await fetchFn(`https://api.telegram.org/bot${botToken}/sendMessage`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(payload),
  });
  if (!res.ok) throw new Error(`Telegram sendMessage ${res.status}`);
  return { sent: true };
}

export function alertMessage(alert, changePct, currentPrice, webacyLine = null) {
  const dir = changePct >= 0 ? "up" : "down";
  const sym = alert.tokenSymbol || "token";
  return (
    `📡 <b>Long Tail Radar alert</b>\n` +
    `${sym} moved <b>${dir} ${Math.abs(changePct).toFixed(1)}%</b> since you set this alert.\n` +
    `Price now: $${currentPrice} (was $${alert.baselinePrice}).\n` +
    (webacyLine ? `${webacyLine}\n` : "") +
    `This is a price-move notification, not financial advice. Data: CoinGecko${webacyLine ? " · Risk: Webacy" : ""}.`
  );
}
