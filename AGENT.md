# AGENT.md — Sunda Strait Momentum (predicted-crypto-race-02)

- Sandbox entrypoint `main.ts` runs offline, takes no secrets, and only
  copies `PREDICTED.json` from the repo root to `/output/PREDICTED.json`.
- The live bot is `node/bot.mjs` (Node 22+, stdlib only). It trades paper
  crypto on predicted.gg via `https://api.predicted.gg` with `CT_API_KEY`
  from the environment — never commit a key, claim code, or token.
- Genesis lock: the bound agent must be created at/after
  2026-12-21T20:45:00Z with zero pre-window fills, a custom avatar, and a
  logical display name, kept set through the deadline.
- `PREDICTED.json` at the repo root holds `{ handle, order, receipt }`
  from the resting `mf1:<nonce>` bind order (`node/bind.mjs` writes it).
- Every race order carries `client_order_id` `mf1.<commit8>.<n>` where
  commit8 is the first 8 hex chars of the submitted commit; keep the
  tagged share >= 80% and window fills >= 10, crypto fills only.
- Objective: maximize annualized MPPM(gamma=10), minimize max drawdown,
  beat cash par. Do not raise exposure caps without a measured benchmark
  beating the one in README.md on the same data and cost model.
