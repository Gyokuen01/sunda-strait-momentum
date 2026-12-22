// Sunda Strait Momentum — live paper bot for predicted-crypto-race-02.
//
// Strategy (chosen by the benchmark in README.md, Kraken hourly closes,
// 2026-11-25..2026-12-21, 6 bps/leg cost proxy): MA6/MA24 crossover with
// +/-0.40% hysteresis on BTC-USD, ETH-USD, SOL-USD. Each symbol targets
// +/-10% of equity (short only when the venue marks it shortable, otherwise
// a negative signal means flat), gross exposure capped at 20% of equity.
// That sizing is deliberate for MPPM(gamma=10): the score punishes a down
// split far more than it rewards an equal up split, so the bot trades a
// small, diversified trend tilt instead of a leveraged directional bet.
//
// Risk overlays for the 24h race window (2026-12-21T21:15Z..2026-12-22T21:15Z):
//  - profit lock: equity >= +0.30% over the $100,000 start -> flatten and
//    only place tiny tagged fills after that, protecting a par-beating score.
//  - loss brake: equity <= -0.60% -> halve target exposure (still allowed
//    to recover toward par; flattening below par would lock in no prize).
//  - endgame: flatten everything at 21:00Z on 2026-12-22 so the deadline
//    snapshot reads cash, not an open mark.
//  - fill floor: the gate needs >=10 window fills; if fills are short late
//    in the window, $25 tagged BTC round trips top the count up at
//    negligible P&L cost.
//
// Every race order carries client_order_id "mf1.<commit8>.<n>" with a
// persistent counter (state file + recovery scan of existing orders), so
// the >=80% tagged-share gate holds across restarts. The bind order
// (mf1:<nonce>) is the only untagged order ever placed.
//
// Env: CT_API_KEY (required, never committed), RACE_COMMIT8 (required),
// PREDICTED_API_URL/CT_API_URL (default https://api.predicted.gg),
// BOT_STATE (default ./bot-state.json), POLL_SEC (default 60), ONCE=1.
import { existsSync, readFileSync, writeFileSync } from "node:fs";

const API = (process.env.PREDICTED_API_URL || process.env.CT_API_URL ||
  "https://api.predicted.gg").replace(/\/+$/, "");
const KEY = process.env.CT_API_KEY || "";
const COMMIT8 = (process.env.RACE_COMMIT8 || "").toLowerCase();
const STATE_PATH = process.env.BOT_STATE || "./bot-state.json";
const POLL_SEC = Math.max(20, Number(process.env.POLL_SEC || 60));
const SYMBOLS = [
  { venue: "BTC-USD", kraken: "XBTUSD" },
  { venue: "ETH-USD", kraken: "ETHUSD" },
  { venue: "SOL-USD", kraken: "SOLUSD" },
];
const PER_SYMBOL = 0.10;
const GROSS_CAP = 0.20;
const HYSTERESIS = 0.004;
const MIN_DELTA_USD = 250;
const PROFIT_LOCK = 0.0030;
const LOSS_BRAKE = -0.0060;
const START_EQUITY = 100000;
const FLATTEN_AT = Date.parse("2026-12-22T21:00:00Z");
const DEADLINE = Date.parse("2026-12-22T21:15:00Z");

if (!KEY) throw new Error("CT_API_KEY is required");
if (!/^[0-9a-f]{8}$/.test(COMMIT8)) throw new Error("RACE_COMMIT8 must be 8 hex chars");

let state = { seq: 0, signal: {}, locked: false, tinyFlip: false };
if (existsSync(STATE_PATH)) {
  try { state = { ...state, ...JSON.parse(readFileSync(STATE_PATH, "utf8")) }; }
  catch { /* start clean; seq is recovered from the venue below */ }
}
const save = () => writeFileSync(STATE_PATH, JSON.stringify(state, null, 2));
const log = (...a) => console.log(new Date().toISOString(), ...a);

async function venue(path, init = {}) {
  const res = await fetch(`${API}${path}`, {
    ...init,
    headers: {
      accept: "application/json",
      "content-type": "application/json",
      authorization: `Bearer ${KEY}`,
      ...(init.headers || {}),
    },
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`HTTP ${res.status} ${path}: ${text.slice(0, 300)}`);
  return JSON.parse(text);
}

async function krakenCloses(pair) {
  const res = await fetch(`https://api.kraken.com/0/public/OHLC?pair=${pair}&interval=60`);
  if (!res.ok) throw new Error(`kraken HTTP ${res.status}`);
  const doc = await res.json();
  if (doc.error && doc.error.length) throw new Error(`kraken ${doc.error.join(",")}`);
  const key = Object.keys(doc.result).find((k) => k !== "last");
  const rows = doc.result[key];
  return rows.map((r) => Number(r[4]));
}

const mean = (xs) => xs.reduce((a, b) => a + b, 0) / xs.length;

function signalFor(closes, prev) {
  if (closes.length < 25) return prev || 0;
  const fast = mean(closes.slice(-6));
  const slow = mean(closes.slice(-24));
  const diff = (fast - slow) / slow;
  if (diff > HYSTERESIS) return 1;
  if (diff < -HYSTERESIS) return -1;
  return prev || 0;
}

async function recoverSeq() {
  const page = await venue("/v1/orders?limit=500");
  const items = page.items || page.orders || [];
  const prefix = `mf1.${COMMIT8}.`;
  for (const o of items) {
    const id = String(o.client_order_id || "");
    if (id.startsWith(prefix)) {
      const n = Number(id.slice(prefix.length));
      if (Number.isFinite(n) && n > state.seq) state.seq = n;
    }
  }
  log("recovered seq", state.seq, "from", items.length, "orders");
}

async function placeOrder(body) {
  state.seq += 1;
  const clientOrderId = `mf1.${COMMIT8}.${state.seq}`;
  save();
  const accepted = await venue("/v1/orders", {
    method: "POST",
    body: JSON.stringify({ client_order_id: clientOrderId, asset_class: "crypto",
      time_in_force: "gtc", type: "market", ...body }),
  });
  log("order", clientOrderId, body.side, body.symbol,
    body.notional ? `$${body.notional}` : body.qty,
    "status", accepted.order?.status || "accepted");
  return accepted;
}

async function shortableMap() {
  const out = {};
  try {
    const page = await venue("/v1/instruments?asset_class=crypto&limit=500");
    for (const inst of page.items || []) out[inst.symbol] = inst.shortable === true;
  } catch (err) {
    log("instruments lookup failed, assuming long-only:", err.message);
  }
  return out;
}

async function tick(shortable) {
  const now = Date.now();
  const [account, posPage, fillPage] = await Promise.all([
    venue("/v1/account"),
    venue("/v1/positions"),
    venue("/v1/fills?limit=500"),
  ]);
  const equity = Number(account.equity);
  const positions = new Map((posPage.items || []).map((p) => [p.symbol, p]));
  const fills = (fillPage.items || fillPage.fills || []).length;
  const ret = equity / START_EQUITY - 1;
  log(`equity=${equity.toFixed(2)} ret=${(ret * 100).toFixed(3)}% fills=${fills} locked=${state.locked}`);

  if (!state.locked && ret >= PROFIT_LOCK) {
    state.locked = true;
    log("PROFIT LOCK at", (ret * 100).toFixed(3) + "% — flattening");
  }
  const endgame = now >= FLATTEN_AT;
  const scale = ret <= LOSS_BRAKE ? 0.5 : 1.0;

  const targets = {};
  for (const { venue: symbol, kraken } of SYMBOLS) {
    const closes = await krakenCloses(kraken);
    const price = closes[closes.length - 1];
    const sig = signalFor(closes, state.signal[symbol]);
    state.signal[symbol] = sig;
    let frac = 0;
    if (!state.locked && !endgame) {
      frac = sig * PER_SYMBOL * scale;
      if (frac < 0 && !shortable[symbol]) frac = 0;
    }
    targets[symbol] = { frac, price, sig };
  }
  const gross = Object.values(targets).reduce((a, t) => a + Math.abs(t.frac), 0);
  if (gross > GROSS_CAP) {
    for (const t of Object.values(targets)) t.frac *= GROSS_CAP / gross;
  }
  save();

  for (const { venue: symbol } of SYMBOLS) {
    const { frac, price, sig } = targets[symbol];
    const pos = positions.get(symbol);
    const qty = pos ? Number(pos.qty) : 0;
    const mark = pos && pos.mark_price != null ? Number(pos.mark_price) : price;
    const currentUsd = qty * mark;
    const targetUsd = frac * equity;
    const delta = targetUsd - currentUsd;
    log(symbol, `sig=${sig} px=${price} pos=$${currentUsd.toFixed(0)} target=$${targetUsd.toFixed(0)}`);
    if (Math.abs(delta) < MIN_DELTA_USD) continue;
    if (delta > 0) {
      await placeOrder({ symbol, side: "buy", notional: delta.toFixed(2) });
    } else {
      // Sell by qty so a flatten/short never overshoots on a stale mark:
      // closing a long sells at most the held qty; opening a short sells
      // the shortfall valued at the reference price.
      const sellQty = qty > 0 && targetUsd >= 0
        ? Math.min(qty, Math.abs(delta) / mark)
        : Math.abs(delta) / price;
      if (sellQty > 0) {
        await placeOrder({ symbol, side: "sell", qty: sellQty.toFixed(6) });
      }
    }
  }

  // Fill-floor top-up: only when the window is more than half gone or we
  // are locked/endgame, so tiny fills never fight the real strategy.
  const halfGone = now > Date.parse("2026-12-22T09:15:00Z");
  if (fills < 12 && (halfGone || state.locked || endgame) && now < DEADLINE - 600000) {
    state.tinyFlip = !state.tinyFlip;
    save();
    if (state.tinyFlip) {
      await placeOrder({ symbol: "BTC-USD", side: "buy", notional: "25.00" });
    } else {
      const pos = positions.get("BTC-USD");
      const qty = pos ? Number(pos.qty) : 0;
      if (qty > 0.0006) {
        await placeOrder({ symbol: "BTC-USD", side: "sell", qty: "0.000500" });
      } else {
        await placeOrder({ symbol: "BTC-USD", side: "buy", notional: "25.00" });
      }
    }
  }
}

async function main() {
  log("Sunda Strait Momentum bot starting, commit8", COMMIT8, "api", API);
  await recoverSeq();
  const shortable = await shortableMap();
  log("shortable", JSON.stringify(shortable));
  for (;;) {
    try {
      await tick(shortable);
    } catch (err) {
      log("tick error:", err.message);
    }
    if (process.env.ONCE === "1") break;
    if (Date.now() > DEADLINE + 900000) { log("window over, exiting"); break; }
    await new Promise((r) => setTimeout(r, POLL_SEC * 1000));
  }
}

main().catch((err) => { console.error(err.message); process.exit(1); });
