// Read-only Solana portfolio view via public JSON-RPC. No signing anywhere.
import { isValidSolanaAddress } from "./pools.js";
import { SAMPLE_WALLET } from "./fixture.js";

const RPC = process.env.SOLANA_RPC_URL || "https://api.mainnet-beta.solana.com";
const SOL_MINT = "So11111111111111111111111111111111111111112";

async function rpc(method, params, fetchFn) {
  const res = await fetchFn(RPC, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
  });
  if (!res.ok) throw new Error(`Solana RPC ${res.status}`);
  const body = await res.json();
  if (body.error) throw new Error(`Solana RPC error: ${body.error.message || "unknown"}`);
  return body.result;
}

export async function getWalletView(address, { coingecko, fetchFn = fetch } = {}) {
  if (!isValidSolanaAddress(address)) {
    const err = new Error("That does not look like a Solana address (base58, 32–44 characters).");
    err.status = 400;
    throw err;
  }
  if (coingecko?.sampleMode) {
    const holdings = SAMPLE_WALLET.holdings.map((h) => ({
      ...h,
      valueUsd: h.amount * h.priceUsd,
    }));
    const solValueUsd = SAMPLE_WALLET.solBalance * SAMPLE_WALLET.solPriceUsd;
    return {
      sample: true,
      address,
      solBalance: SAMPLE_WALLET.solBalance,
      solPriceUsd: SAMPLE_WALLET.solPriceUsd,
      solValueUsd,
      holdings,
      totalUsd: solValueUsd + holdings.reduce((s, h) => s + h.valueUsd, 0),
    };
  }

  const [balanceRes, tokenRes] = await Promise.all([
    rpc("getBalance", [address], fetchFn),
    rpc("getTokenAccountsByOwner", [
      address,
      { programId: "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA" },
      { encoding: "jsonParsed" },
    ], fetchFn),
  ]);
  const solBalance = (balanceRes?.value ?? 0) / 1e9;

  const raw = (tokenRes?.value ?? [])
    .map((acc) => acc?.account?.data?.parsed?.info)
    .filter(Boolean)
    .map((info) => ({
      mint: info.mint,
      amount: info.tokenAmount?.uiAmount ?? 0,
    }))
    .filter((h) => h.amount > 0);

  // Price the top holdings by amount (bounded API usage).
  const top = raw.slice(0, 30);
  const prices = await coingecko.getTokenPrices([SOL_MINT, ...top.map((h) => h.mint)]);
  const solPriceUsd = prices.get(SOL_MINT)?.priceUsd ?? null;

  const holdings = top
    .map((h) => {
      const p = prices.get(h.mint);
      return {
        mint: h.mint,
        symbol: p?.symbol || null,
        name: p?.name || null,
        amount: h.amount,
        priceUsd: p?.priceUsd ?? null,
        valueUsd: p?.priceUsd != null ? h.amount * p.priceUsd : null,
      };
    })
    .sort((a, b) => (b.valueUsd ?? 0) - (a.valueUsd ?? 0));

  const solValueUsd = solPriceUsd != null ? solBalance * solPriceUsd : null;
  const pricedTotal = holdings.reduce((s, h) => s + (h.valueUsd ?? 0), 0);
  return {
    sample: false,
    address,
    solBalance,
    solPriceUsd,
    solValueUsd,
    holdings,
    unpricedCount: holdings.filter((h) => h.valueUsd == null).length,
    totalUsd: (solValueUsd ?? 0) + pricedTotal,
  };
}
