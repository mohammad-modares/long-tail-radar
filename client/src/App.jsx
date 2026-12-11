import { useEffect, useState } from "react";
import { api } from "./api.js";
import { fmtUsd, fmtPrice, fmtPct, fmtAge, cardOneLiner, explainers, RISK_LABELS } from "./format.js";
import { haptic } from "./telegram.js";

function RiskBadges({ flags }) {
  if (!flags?.length) return null;
  return (
    <span className="badges">
      {flags.map((f) => (
        <span key={f} className="badge badge-risk">⚠ {RISK_LABELS[f] || f}</span>
      ))}
    </span>
  );
}

function Change({ pct }) {
  if (pct == null) return <span className="muted">—</span>;
  return <span className={pct >= 0 ? "up" : "down"}>{fmtPct(pct)}</span>;
}

function TokenCard({ card, onOpen }) {
  return (
    <button className="card" onClick={() => { haptic(); onOpen(card); }}>
      <div className="card-top">
        <div>
          <div className="card-symbol">{card.baseSymbol || "?"}</div>
          <div className="muted small">{card.baseName || card.name} · {card.dexName || "Solana DEX"}</div>
        </div>
        <div className="card-price">
          <div>{fmtPrice(card.priceUsd)}</div>
          <div className="small"><Change pct={card.priceChange24hPct} /> <span className="muted">24h</span></div>
        </div>
      </div>
      <div className="card-stats">
        <span>Vol 24h <b>{fmtUsd(card.volume24hUsd)}</b></span>
        <span>Liquidity <b>{fmtUsd(card.liquidityUsd)}</b></span>
        <span>{fmtAge(card.poolAgeHours)}</span>
      </div>
      <RiskBadges flags={card.riskFlags} />
      <p className="oneliner">{cardOneLiner(card)}</p>
      <div className="attrib">Data: CoinGecko</div>
    </button>
  );
}

function Home({ onOpen }) {
  const [state, setState] = useState({ loading: true });
  const load = () => {
    setState({ loading: true });
    api.trending()
      .then((d) => setState({ loading: false, ...d }))
      .catch((e) => setState({ loading: false, error: e.message }));
  };
  useEffect(load, []);
  if (state.loading) return <p className="center muted">Scanning Solana's long tail…</p>;
  if (state.error) return (
    <div className="center">
      <p>Could not load trending tokens: {state.error}</p>
      <button className="btn" onClick={load}>Try again</button>
    </div>
  );
  return (
    <div>
      <p className="intro">
        Solana's most-traded long-tail tokens right now, explained in plain language.
        Tap any token to see what its numbers actually mean.
      </p>
      {state.sample && <p className="sample-note">Sample data — connect a CoinGecko API key on the server for live prices.</p>}
      <div className="cards">
        {state.cards.map((c) => <TokenCard key={c.poolAddress} card={c} onOpen={onOpen} />)}
      </div>
    </div>
  );
}

function AlertPicker({ card }) {
  const [threshold, setThreshold] = useState(25);
  const [status, setStatus] = useState(null);
  const create = async () => {
    setStatus("saving");
    try {
      await api.createAlert({ poolAddress: card.poolAddress, tokenSymbol: card.baseSymbol, thresholdPct: threshold });
      haptic("medium");
      setStatus("done");
    } catch (e) {
      setStatus(e.message);
    }
  };
  if (status === "done") {
    return <p className="alert-done">🔔 Alert set. The bot will message you if {card.baseSymbol} moves ±{threshold}% from {fmtPrice(card.priceUsd)}.</p>;
  }
  return (
    <div className="alert-box">
      <h3>Alert me</h3>
      <p className="muted small">Get a Telegram message when the price moves this much from now. A notification, not advice.</p>
      <div className="chips">
        {[10, 25, 50].map((t) => (
          <button key={t} className={`chip ${threshold === t ? "chip-on" : ""}`} onClick={() => setThreshold(t)}>±{t}%</button>
        ))}
      </div>
      <button className="btn btn-main" onClick={create} disabled={status === "saving"}>
        {status === "saving" ? "Setting…" : `Alert me at ±${threshold}%`}
      </button>
      {status && status !== "saving" && <p className="error">{status}</p>}
    </div>
  );
}

function TokenDetail({ card: initial, onBack }) {
  const [card, setCard] = useState(initial);
  useEffect(() => {
    api.token(initial.poolAddress).then((d) => d.card && setCard(d.card)).catch(() => {});
  }, [initial.poolAddress]);
  return (
    <div>
      <button className="btn btn-ghost" onClick={onBack}>← Back</button>
      <h2 className="detail-title">{card.baseSymbol} <span className="muted small">{card.baseName || ""}</span></h2>
      <div className="detail-price">{fmtPrice(card.priceUsd)} <Change pct={card.priceChange24hPct} /> <span className="muted small">24h</span></div>
      <RiskBadges flags={card.riskFlags} />
      {card.webacy && (
        <p className="muted small">
          🛡 Webacy token risk: <b>{card.webacy.score}/100 ({card.webacy.level})</b>
          {card.webacy.honeypot ? " — possible honeypot" : ""}
        </p>
      )}
      <div className="grid">
        <div className="stat"><span>Volume 24h</span><b>{fmtUsd(card.volume24hUsd)}</b></div>
        <div className="stat"><span>Liquidity</span><b>{fmtUsd(card.liquidityUsd)}</b></div>
        <div className="stat"><span>Pool age</span><b>{fmtAge(card.poolAgeHours)}</b></div>
        <div className="stat"><span>Exchange</span><b>{card.dexName || "—"}</b></div>
        <div className="stat"><span>Buys 24h</span><b>{card.txns24h?.buys?.toLocaleString() ?? "—"}</b></div>
        <div className="stat"><span>Sells 24h</span><b>{card.txns24h?.sells?.toLocaleString() ?? "—"}</b></div>
      </div>
      <div className="attrib">Data: CoinGecko{card.webacy ? " · Risk: Webacy" : ""}</div>
      <AlertPicker card={card} />
      <h3>What this means</h3>
      {explainers(card).map((e) => (
        <div key={e.title} className="explainer">
          <b>{e.title}</b>
          <p>{e.body}</p>
        </div>
      ))}
      <p className="muted small">
        Long Tail Radar shows market mechanics, not predictions. Nothing here is a recommendation
        to buy or sell anything. Data: CoinGecko.
      </p>
    </div>
  );
}

function Wallet() {
  const [address, setAddress] = useState(localStorage.getItem("ltr-wallet") || "");
  const [state, setState] = useState(null);
  const load = async () => {
    setState({ loading: true });
    try {
      const view = await api.wallet(address.trim());
      localStorage.setItem("ltr-wallet", address.trim());
      setState({ loading: false, view });
    } catch (e) {
      setState({ loading: false, error: e.message });
    }
  };
  const v = state?.view;
  return (
    <div>
      <p className="intro">Paste any Solana address to see what it holds, priced in dollars. Read-only — this app never asks for keys and cannot move funds.</p>
      <div className="wallet-form">
        <input
          value={address}
          onChange={(e) => setAddress(e.target.value)}
          placeholder="Solana address (e.g. HeaR27Pq…)"
          inputMode="text"
          autoCapitalize="none"
          autoCorrect="off"
        />
        <button className="btn btn-main" onClick={load} disabled={!address.trim() || state?.loading}>
          {state?.loading ? "Loading…" : "View"}
        </button>
      </div>
      {state?.error && <p className="error">{state.error}</p>}
      {v && (
        <div>
          {v.sample && <p className="sample-note">Sample data — connect a CoinGecko API key on the server for live prices.</p>}
          <div className="total">
            <span className="muted small">Total value</span>
            <b>{fmtUsd(v.totalUsd, { compact: false })}</b>
          </div>
          <div className="holding">
            <span><b>SOL</b> <span className="muted small">{v.solBalance.toFixed(4)} SOL</span></span>
            <span>{v.solValueUsd != null ? fmtUsd(v.solValueUsd, { compact: false }) : "—"}</span>
          </div>
          {v.holdings.map((h) => (
            <div key={h.mint} className="holding">
              <span><b>{h.symbol || "Unknown token"}</b> <span className="muted small">{h.amount.toLocaleString()} · {h.mint.slice(0, 4)}…{h.mint.slice(-4)}</span></span>
              <span>{h.valueUsd != null ? fmtUsd(h.valueUsd, { compact: false }) : <span className="muted small">no price</span>}</span>
            </div>
          ))}
          {v.unpricedCount > 0 && <p className="muted small">{v.unpricedCount} holding(s) have no CoinGecko price and are excluded from the total.</p>}
          <div className="attrib">Prices: CoinGecko · Balances: Solana RPC</div>
        </div>
      )}
    </div>
  );
}

function Alerts() {
  const [state, setState] = useState({ loading: true });
  const load = () => {
    setState({ loading: true });
    api.alerts()
      .then((d) => setState({ loading: false, alerts: d.alerts }))
      .catch((e) => setState({ loading: false, error: e.message }));
  };
  useEffect(load, []);
  const remove = async (id) => {
    await api.deleteAlert(id).catch(() => {});
    load();
  };
  if (state.loading) return <p className="center muted">Loading alerts…</p>;
  if (state.error) return <p className="error center">{state.error}</p>;
  if (!state.alerts.length) {
    return <p className="center muted">No alerts yet. Open a token on the Radar tab and tap “Alert me”.</p>;
  }
  return (
    <div>
      {state.alerts.map((a) => (
        <div key={a.id} className="holding">
          <span>
            <b>{a.tokenSymbol || "Token"}</b>{" "}
            <span className="muted small">
              ±{a.thresholdPct}% from {fmtPrice(a.baselinePrice)}
              {a.status === "fired" ? ` · fired (${fmtPct(a.firedChangePct)})` : " · watching"}
            </span>
          </span>
          <button className="btn btn-ghost small" onClick={() => remove(a.id)}>Delete</button>
        </div>
      ))}
      <p className="muted small">Alerts fire once, then stop. Prices checked every 2 minutes. Data: CoinGecko.</p>
    </div>
  );
}

export default function App() {
  const [tab, setTab] = useState("radar");
  const [openCard, setOpenCard] = useState(null);
  return (
    <div className="app">
      <header>
        <h1>📡 Long Tail Radar</h1>
        <p className="muted small">Solana's long tail, in plain language</p>
      </header>
      <main>
        {openCard ? (
          <TokenDetail card={openCard} onBack={() => setOpenCard(null)} />
        ) : tab === "radar" ? (
          <Home onOpen={setOpenCard} />
        ) : tab === "wallet" ? (
          <Wallet />
        ) : (
          <Alerts />
        )}
      </main>
      <nav className="tabbar">
        {[["radar", "📡 Radar"], ["wallet", "👛 Wallet"], ["alerts", "🔔 Alerts"]].map(([id, label]) => (
          <button
            key={id}
            className={tab === id && !openCard ? "tab-on" : ""}
            onClick={() => { setTab(id); setOpenCard(null); haptic(); }}
          >
            {label}
          </button>
        ))}
      </nav>
      <footer>Market data: CoinGecko · Read-only · Not financial advice</footer>
    </div>
  );
}
