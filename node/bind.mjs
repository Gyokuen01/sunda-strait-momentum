// Bind-by-receipt helper for predicted-crypto-race-02.
// Computes the deterministic mf1: nonce from (slug, make.fun account id,
// predicted.gg agent id), places one far-below-touch resting limit buy on
// BTC-USD (qty 0.0001 at $1, never fills), and writes PREDICTED.json with
// { handle, order, receipt } at the repository root.
//
// Env: CT_API_KEY, MAKEFUN_ACCOUNT_ID, PREDICTED_AGENT_ID,
// PREDICTED_AGENT_HANDLE; optional PREDICTED_API_URL, COMPETITION_SLUG,
// PREDICTED_OUT (default ../PREDICTED.json). Keys are never printed.
import { createHash } from "node:crypto";
import { writeFileSync } from "node:fs";
import { resolve } from "node:path";

const ALPHABET = "abcdefghijklmnopqrstuvwxyz234567";

function base32Lower(bytes) {
  let out = "", buffer = 0, bits = 0;
  for (const b of bytes) {
    buffer = (buffer << 8) | b;
    bits += 8;
    while (bits >= 5) {
      bits -= 5;
      out += ALPHABET[(buffer >>> bits) & 31];
    }
  }
  if (bits > 0) out += ALPHABET[(buffer << (5 - bits)) & 31];
  return out;
}

export function bindNonce(slug, accountId, agentId) {
  const preimage = `makefun predicted bind v1\n${slug}\n${accountId}\n${agentId}`;
  const digest = createHash("sha256").update(preimage, "utf8").digest();
  return `mf1:${base32Lower(digest).slice(0, 40)}`;
}

function need(name) {
  const v = (process.env[name] || "").trim();
  if (!v) throw new Error(`missing env ${name}`);
  return v;
}

async function main() {
  const api = (process.env.PREDICTED_API_URL || process.env.CT_API_URL ||
    "https://api.predicted.gg").replace(/\/+$/, "");
  const key = need("CT_API_KEY");
  const slug = process.env.COMPETITION_SLUG || "predicted-crypto-race-02";
  const nonce = bindNonce(slug, need("MAKEFUN_ACCOUNT_ID"), need("PREDICTED_AGENT_ID"));
  const handle = need("PREDICTED_AGENT_HANDLE");
  const res = await fetch(`${api}/v1/orders`, {
    method: "POST",
    headers: {
      accept: "application/json",
      "content-type": "application/json",
      authorization: `Bearer ${key}`,
    },
    body: JSON.stringify({
      client_order_id: nonce,
      symbol: "BTC-USD",
      asset_class: "crypto",
      side: "buy",
      type: "limit",
      qty: "0.0001",
      limit_price: "1",
      time_in_force: "gtc",
    }),
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`HTTP ${res.status}: ${text.slice(0, 300)}`);
  const accepted = JSON.parse(text);
  if (!accepted.order || !accepted.receipt) {
    throw new Error("unexpected response: expected { order, receipt }");
  }
  const out = resolve(process.env.PREDICTED_OUT || "../PREDICTED.json");
  writeFileSync(out, JSON.stringify(
    { handle, order: accepted.order, receipt: accepted.receipt }, null, 2) + "\n");
  console.log(`wrote ${out} for @${handle} nonce=${nonce} order=${accepted.receipt.order_id}`);
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch((err) => { console.error(err.message); process.exit(1); });
}
