# 📡 Long Tail Radar

**Solana's long tail, in plain language.** A Telegram Mini App that turns
CoinGecko's onchain data into something a crypto newcomer can actually use:
trending Solana tokens as plain-language cards, "what this means" explainers
for every number, one-tap price-move alerts delivered by a Telegram bot, and
a read-only wallet view for any Solana address.

Built for the **Superteam Long Tail hackathon — Consumer Apps with CoinGecko
Data** track (December 2026).

![Radar home](screenshots/01-radar-home.png)
![Token detail](screenshots/02-token-detail.png)
![Wallet view](screenshots/03-wallet.png)

*Screenshots above were taken in sample mode (see "Sample mode" below);
live screenshots from the deployed app will replace them.*

## What it does

- **Radar** — the trending Solana DEX pools right now, each as a card with
  price, 24h change, 24h volume, liquidity and pool age, plus one
  plain-language line ("Liquidity $6.4K — thin: even small trades can swing
  the price hard"). Stablecoin and wrapped-token pools are filtered out —
  this is the long tail, not the majors. Risk badges flag thin liquidity
  (< $10k) and brand-new pools (< 24h).
- **Token page** — stats grid plus "What this means" explainers: what
  liquidity, turnover, pool age and trade counts actually tell you, in
  mechanism terms. No predictions, no buy/sell language anywhere.
- **Alerts (the one real action)** — tap "Alert me", pick ±10/25/50%, and
  the bot sends you a real Telegram message when the price crosses your
  threshold from the moment you set it.
- **Wallet view** — paste any Solana address and see its SOL + token
  holdings priced in USD. Read-only: the app never asks for keys, never
  signs, and cannot move funds.

## How CoinGecko API is used

CoinGecko data is the core of the app — every number on screen comes from
it, and "Data: CoinGecko" attribution is shown wherever data appears.

Server-side only (the key never reaches the browser or this repo):

| Endpoint | Used for |
|---|---|
| `GET /api/v3/onchain/networks/solana/trending_pools?include=base_token,quote_token,dex` | Radar home cards (price, 24h change, 24h volume, liquidity/reserve, pool age, buy/sell counts, DEX name) |
| `GET /api/v3/onchain/networks/solana/pools/{pool}` | Token detail page + alert baseline price |
| `GET /api/v3/onchain/networks/solana/pools/multi/{pools}` | Alert engine price checks every 2 minutes |
| `GET /api/v3/onchain/networks/solana/tokens/multi/{mints}` | Wallet view pricing (SOL + top token holdings) |

Host `pro-api.coingecko.com`, header `x-cg-pro-api-key`. Trending responses
are cached server-side for 60 seconds. The mapper
(`server/src/pools.js`) filters stablecoin/wrapped pools, computes risk
flags, and is unit-tested against the real payload shape; it was also
validated against the live endpoint during development (20 live pools →
19 long-tail cards, all fields populated).

## How Solana is used

- **Onchain market data**: trending DEX pools on Solana (Raydium, Orca,
  Meteora, PumpSwap, …) via the CoinGecko onchain API.
- **Wallet balances**: read-only Solana JSON-RPC
  (`getBalance`, `getTokenAccountsByOwner` with `jsonParsed`) against
  `https://api.mainnet-beta.solana.com` (configurable via `SOLANA_RPC_URL`).
- **No transactions**: no wallet connection, no signing, no program calls.
  Addresses are validated as base58 before any RPC call.

## Architecture

```
client/   Vite + React Telegram Mini App (mobile-first, dark theme)
server/   Zero-dependency Node (node:http) API
          ├─ coingecko.js  API client + 60s cache + sample fallback
          ├─ pools.js      pure mapping/filter/risk/threshold logic (tested)
          ├─ solana.js     read-only RPC portfolio view
          ├─ store.js      alerts in SQLite (node:sqlite)
          ├─ alerts.js     2-minute alert engine
          └─ telegram.js   initData HMAC validation + Bot API delivery
```

Telegram identity: the client sends signed Mini App `initData`; the server
validates the HMAC against the bot token before touching alerts. Without a
bot token (local dev), the server accepts a labelled dev user id instead.

## Setup

Requirements: Node.js ≥ 22 (uses built-in `node:sqlite` and `node --test`).

### 1. Server

```bash
cd server
cp .env.example .env   # then fill in your keys (see below)
npm test               # 12 unit tests
npm start              # listens on :8787 (PORT env)
```

The server has **zero npm dependencies** — nothing to install.

### 2. Client

```bash
cd client
npm install
npm run dev            # http://localhost:5173, proxies /api to :8787
npm run build          # production build in dist/
```

For a deployed client, set `VITE_API_URL` to your API origin at build time
(see `client/.env.example`).

### Environment variables (server)

| Variable | Required | Purpose |
|---|---|---|
| `COINGECKO_API_KEY` | for live data | CoinGecko Pro/Analyst key. Without it the server runs in labelled sample mode. |
| `TELEGRAM_BOT_TOKEN` | for real alerts | BotFather token. Enables initData validation + alert delivery. Without it, alerts are log-only and dev identity is accepted. |
| `PORT` | no | Default `8787`. |
| `SOLANA_RPC_URL` | no | Default `https://api.mainnet-beta.solana.com`. |
| `ALERTS_DB_PATH` | no | SQLite path, default `./alerts.db`. |
| `CORS_ORIGIN` | no | Default `*`; set to your client origin in production. |

Never commit real keys — `.env` is gitignored.

## Sample mode

With no `COINGECKO_API_KEY`, the API serves clearly-labelled sample data
(`"sample": true` in every response, a visible banner in the UI) so the app
can be run and judged from this README alone. Sample numbers are invented
and are never presented as live market data.

## Honest limits

- **Free-tier hosting sleeps.** On Render's free tier the server sleeps
  after ~15 minutes idle; alert checks pause while asleep and resume on
  wake. A keep-alive ping mitigates this; a paid instance removes it.
- **Alerts are one-shot** and checked every 2 minutes — a fast spike that
  fully reverses inside one interval can be missed.
- **Wallet pricing covers the top 30 token accounts** by balance order;
  unpriced holdings are listed but excluded from the total (and counted in
  the UI).
- **Not financial advice.** The app explains market mechanics; it makes no
  predictions and no recommendations.

## Demo

Demo video (≤3 min): _link added at submission._

Live app: https://long-tail-radar-5p7.pages.dev (API: https://long-tail-radar.onrender.com/api/health)

## License

MIT — see [LICENSE](LICENSE).
