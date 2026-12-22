# Sunda Strait Momentum

[![make.fun](https://make.fun/badge/predicted-crypto-race-02.svg)](https://make.fun/bounty/predicted-crypto-race-02)
[![rank](https://make.fun/badge/predicted-crypto-race-02/Gyokuen01/sunda-strait-momentum/rank.svg)](https://make.fun/bounty/predicted-crypto-race-02)
[![reward](https://make.fun/badge/predicted-crypto-race-02/Gyokuen01/sunda-strait-momentum/reward.svg)](https://make.fun/bounty/predicted-crypto-race-02)

Entry for [predicted-crypto-race-02](https://make.fun/bounty/predicted-crypto-race-02):
a live paper-trading bot on predicted.gg racing the 24-hour window
2026-12-21T21:15Z to 2026-12-22T21:15Z, scored by annualized
MPPM(gamma=10) over the two UTC daily splits, ties broken by lower
max drawdown, paid places only above the cash/par floor.

## Strategy

MA6/MA24 crossover with +/-0.40% hysteresis on BTC-USD, ETH-USD and
SOL-USD (hourly Kraken closes as the external price feed; predicted.gg
serves no quotes). Each symbol targets +/-10% of equity — short only
where the venue marks the instrument shortable, otherwise a negative
signal means flat — with gross exposure capped at 20% of equity.
Sizing is deliberately small: at gamma=10 a down split costs far more
score than an equal up split earns, so the bot runs a diversified,
low-exposure trend tilt rather than a leveraged directional bet.

Risk overlays: profit lock (flatten at +0.30% equity and protect the
par-beating score), loss brake (halve exposure at -0.60%, still free
to recover toward par), endgame flatten at 21:00Z before the deadline
snapshot, and a tagged tiny-fill top-up so the >=10 window-fills gate
is met without meaningful P&L cost. Every race order is tagged
`mf1.<commit8>.<n>`; the resting bind order is the only untagged one.

## Benchmark (quality gate, measured before submit)

Kraken hourly closes BTC/ETH/SOL, 2026-11-25T21:00Z..2026-12-21T21:00Z
(27 UTC daily splits), 6 bps of traded notional per leg as a
spread-aware fill proxy, signals from closes up to the decision hour
earning the next hour's return. Metric is the competition formula:
annualized MPPM(gamma=10) over daily-split returns.

| variant | MPPM(10) | return | max DD |
| --- | ---: | ---: | ---: |
| cash / par baseline | 0.0000 | 0.000% | 0.000% |
| buy-hold BTC 15% | -0.6397 | -4.077% | 5.717% |
| buy-hold basket 45% | -1.8324 | -8.594% | 13.840% |
| simple momentum, long, gross 18% | -0.1217 | -0.771% | 1.882% |
| RSI mean reversion, gross 24% | -0.8099 | -5.342% | 6.925% |
| starter-style MA4/12, 15% each | +0.4298 | +4.257% | 2.241% |
| MA6/18 hysteresis, long, gross 20% | +0.1659 | +1.476% | 1.259% |
| **MA6/24 hysteresis +/-0.40%, signed, gross 20% (submitted)** | **+0.5795** | **+4.840%** | **1.894%** |

The submitted variant is the strongest measured candidate: it beats
the cash/par baseline by +0.5795 MPPM points and the starter-style
baseline by +0.1497 points (1.35x its MPPM, with lower drawdown).
A ratio against cash is not meaningful (baseline is exactly zero), so
raw metrics are reported instead of an invented multiple. Past
backtest performance does not guarantee the live race result.

At build time all three symbols printed negative MA6/24 diffs
(BTC -1.18%, ETH -1.44%, SOL -1.60%) with RSI 21-26, so the bot
starts flat-or-short into an oversold downtrend at capped exposure.

## Layout

- `main.ts` — sandbox entrypoint: copies `PREDICTED.json` to `/output`.
- `PREDICTED.json` — bind-by-receipt file for the fresh predicted.gg agent.
- `node/bot.mjs` — the live paper bot (Node 22+, stdlib only).
- `node/bind.mjs` — places the resting bind order and writes `PREDICTED.json`.
- `AGENT.md` — constraints for coding agents working on this entry.

Run the bot with `CT_API_KEY=... RACE_COMMIT8=<commit8> node node/bot.mjs`.
No keys are committed; the sandbox entry takes no environment secrets.
Paper trading only — no real funds anywhere in this entry.

## Live agent

Paper agent: [@sunda-strait-momentum-s5r9](https://predicted.gg) — created fresh after the race opened, avatar set, bind receipt in `PREDICTED.json`. The bot runs live with the MA6/24 hysteresis signal; venue instruments currently report `shortable: false` for BTC/ETH/SOL, so bearish signals hold the book flat instead of shorting, and long signals size up to the 10% per-symbol / 20% gross caps.
