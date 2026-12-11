// Long Tail Radar API server — zero-dependency node:http.
// Env: PORT, COINGECKO_API_KEY, TELEGRAM_BOT_TOKEN, SOLANA_RPC_URL, ALERTS_DB_PATH, CORS_ORIGIN,
// WEBACY_API_KEY (optional token-risk enrichment), WEBACY_TRENDING_LIMIT (optional, default 0)
import { createServer } from "node:http";
import { createCoinGecko } from "./coingecko.js";
import { createWebacy } from "./webacy.js";
import { createStore } from "./store.js";
import { getWalletView } from "./solana.js";
import { validateInitData, startReply, sendBotReply } from "./telegram.js";
import { startAlertEngine } from "./alerts.js";
import { isValidSolanaAddress } from "./pools.js";

const PORT = Number(process.env.PORT || 8787);
const BOT_TOKEN = process.env.TELEGRAM_BOT_TOKEN || "";
const CORS_ORIGIN = process.env.CORS_ORIGIN || "*";

const coingecko = createCoinGecko();
const webacy = createWebacy();
// How many trending cards may trigger a live Webacy fetch (the rest
// read the cache only). Default 0 keeps the free 500 CU/month budget
// for token detail views and fired alerts.
const WEBACY_TRENDING_LIMIT = Math.max(0, Number(process.env.WEBACY_TRENDING_LIMIT || 0) || 0);
const store = createStore();

function send(res, status, body) {
  const json = JSON.stringify(body);
  res.writeHead(status, {
    "content-type": "application/json",
    "access-control-allow-origin": CORS_ORIGIN,
    "access-control-allow-methods": "GET,POST,DELETE,OPTIONS",
    "access-control-allow-headers": "content-type,x-telegram-init-data",
  });
  res.end(json);
}

async function readJson(req) {
  const chunks = [];
  for await (const c of req) chunks.push(c);
  const text = Buffer.concat(chunks).toString("utf8");
  return text ? JSON.parse(text) : {};
}

/**
 * Resolve the requesting Telegram user.
 * With a bot token: initData (header x-telegram-init-data or ?initData=) must validate.
 * Without one (local dev): accept ?user= / body.userId and label it dev.
 */
function resolveUser(req, url, body = {}) {
  const initData = req.headers["x-telegram-init-data"] || url.searchParams.get("initData") || body.initData;
  if (BOT_TOKEN) {
    const { ok, user } = validateInitData(initData, BOT_TOKEN);
    if (!ok || !user?.id) return null;
    return { id: String(user.id), dev: false };
  }
  const devId = url.searchParams.get("user") || body.userId || body.telegramUserId;
  return devId ? { id: String(devId), dev: true } : null;
}

const server = createServer(async (req, res) => {
  const url = new URL(req.url, `http://localhost:${PORT}`);
  const path = url.pathname;
  try {
    if (req.method === "OPTIONS") return send(res, 204, {});

    if (path === "/api/health" && req.method === "GET") {
      return send(res, 200, {
        ok: true,
        service: "long-tail-radar",
        dataMode: coingecko.sampleMode ? "sample" : "live",
        telegramAlerts: BOT_TOKEN ? "enabled" : "log-only (no TELEGRAM_BOT_TOKEN)",
        webacy: webacy.enabled ? "enabled" : "disabled (no WEBACY_API_KEY)",
        alertsPersistent: store.persistent,
        attribution: "Data: CoinGecko",
      });
    }

    if (path === "/api/trending" && req.method === "GET") {
      const { sample, cards } = await coingecko.getTrending();
      const enriched = await webacy.enrichCards(cards, { limit: WEBACY_TRENDING_LIMIT });
      return send(res, 200, { sample, attribution: "Data: CoinGecko", cards: enriched });
    }

    const tokenMatch = path.match(/^\/api\/token\/(.+)$/);
    if (tokenMatch && req.method === "GET") {
      const poolAddress = decodeURIComponent(tokenMatch[1]);
      if (!isValidSolanaAddress(poolAddress)) {
        return send(res, 400, { error: "Invalid pool address." });
      }
      const { sample, card } = await coingecko.getPool(poolAddress);
      if (!card) return send(res, 404, { error: "Pool not found." });
      const enriched = await webacy.enrichCard(card, { fetchMissing: true });
      return send(res, 200, { sample, attribution: "Data: CoinGecko", card: enriched });
    }

    const walletMatch = path.match(/^\/api\/wallet\/(.+)$/);
    if (walletMatch && req.method === "GET") {
      const view = await getWalletView(decodeURIComponent(walletMatch[1]), { coingecko });
      return send(res, 200, { attribution: "Prices: CoinGecko", ...view });
    }

    if (path === "/api/alerts" && req.method === "GET") {
      const user = resolveUser(req, url);
      if (!user) return send(res, 401, { error: "Telegram identity required (initData)." });
      return send(res, 200, { dev: user.dev, alerts: store.listAlerts(user.id) });
    }

    if (path === "/api/alerts" && req.method === "POST") {
      const body = await readJson(req);
      const user = resolveUser(req, url, body);
      if (!user) return send(res, 401, { error: "Telegram identity required (initData)." });
      const { poolAddress, tokenSymbol, thresholdPct, direction = "any" } = body;
      if (!isValidSolanaAddress(poolAddress || "")) {
        return send(res, 400, { error: "Invalid pool address." });
      }
      const threshold = Number(thresholdPct);
      if (![10, 25, 50].includes(threshold) && !(threshold > 0 && threshold <= 500)) {
        return send(res, 400, { error: "thresholdPct must be a positive number (10, 25 or 50 recommended)." });
      }
      if (!["any", "up", "down"].includes(direction)) {
        return send(res, 400, { error: "direction must be any, up or down." });
      }
      const { card } = await coingecko.getPool(poolAddress);
      if (!card?.priceUsd) return send(res, 404, { error: "Pool not found; cannot set a baseline price." });
      const alert = store.createAlert({
        userId: user.id,
        poolAddress,
        tokenSymbol: tokenSymbol || card.baseSymbol,
        baselinePrice: card.priceUsd,
        thresholdPct: threshold,
        direction,
      });
      return send(res, 201, { dev: user.dev, alert });
    }

    const alertMatch = path.match(/^\/api\/alerts\/(\d+)$/);
    if (alertMatch && req.method === "DELETE") {
      const user = resolveUser(req, url);
      if (!user) return send(res, 401, { error: "Telegram identity required (initData)." });
      const removed = store.deleteAlert(Number(alertMatch[1]), user.id);
      return send(res, removed ? 200 : 404, { removed });
    }

    if (path === "/api/telegram/webhook" && req.method === "POST") {
      // Optional: point the bot webhook here so /start replies with an
      // "Open Radar" Mini App button. Set WEBAPP_URL to the client origin.
      const update = await readJson(req).catch(() => ({}));
      const reply = startReply(update, process.env.WEBAPP_URL || "https://example.com");
      if (reply && BOT_TOKEN) await sendBotReply({ botToken: BOT_TOKEN, payload: reply }).catch(() => {});
      return send(res, 200, { ok: true });
    }

    return send(res, 404, { error: "Not found." });
  } catch (err) {
    return send(res, err.status || 500, { error: err.message || "Internal error." });
  }
});

startAlertEngine({ store, coingecko, botToken: BOT_TOKEN, webacy });

server.listen(PORT, () => {
  console.log(
    `[long-tail-radar] listening on :${PORT} — data mode: ${coingecko.sampleMode ? "SAMPLE (no COINGECKO_API_KEY)" : "live CoinGecko"}`
  );
  // Self-register the Telegram webhook + menu button when a token is present.
  // The token is read from the environment only and never logged.
  if (BOT_TOKEN) {
    const base = process.env.PUBLIC_BASE_URL || "https://long-tail-radar.onrender.com";
    const webAppUrl = process.env.WEBAPP_URL || "https://long-tail-radar-5p7.pages.dev";
    const api = (method, body) =>
      fetch(`https://api.telegram.org/bot${BOT_TOKEN}/${method}`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      })
        .then((r) => r.json())
        .then((j) => console.log(`[telegram] ${method}: ${j.ok ? "ok" : "failed"}`))
        .catch(() => console.log(`[telegram] ${method}: request error`));
    api("setWebhook", { url: `${base}/api/telegram/webhook` });
    api("setChatMenuButton", {
      menu_button: { type: "web_app", text: "Open Radar", web_app: { url: webAppUrl } },
    });
  }
});
