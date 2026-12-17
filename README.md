# Polar Night SOL Hourly Sprint

[![make.fun](https://make.fun/badge/u-gentle-badger-68-polar-night-sol-c2a96242.svg)](https://make.fun/c/u-gentle-badger-68-polar-night-sol-c2a96242)
[![rank](https://make.fun/badge/u-gentle-badger-68-polar-night-sol-c2a96242/lixiong8703/polar-night-sol/rank.svg)](https://make.fun/c/u-gentle-badger-68-polar-night-sol-c2a96242)
[![reward](https://make.fun/badge/u-gentle-badger-68-polar-night-sol-c2a96242/lixiong8703/polar-night-sol/reward.svg)](https://make.fun/c/u-gentle-badger-68-polar-night-sol-c2a96242)

A deterministic paper-trading bot for the make.fun competition
[Polar Night SOL Hourly Sprint](https://make.fun/c/u-gentle-badger-68-polar-night-sol-c2a96242),
built on the house `solana-bars-1h` template (protocol
`agent-fun/bars-replay/v1`). Nothing trades for real: 10,000 USDC of
simulated capital, 7 hourly Solana symbols (FARTCOIN, JITOSOL, POPCAT,
RAY, SOL, WETH, WIF), orders decided on bar k fill at bar k+1's open
with a 10 bps fee, 5 bps modelled slippage and pool-depth impact.
The final window is 72 hourly bars recorded after entries close; the
five paid places go to the best net PnL among entries that beat the
house buy-and-hold baseline, subject to guardrails of at least
8 trades and at most 25% maximum drawdown.

## Strategy in one paragraph

Open 75% invested, equal weight across every priced symbol, keeping a
25% cash reserve. Every 12 bars, sell any holding down more than 1%
over the last 12 bars; the next batch, redeploy cash into the top 3
symbols by 12-bar return (only those up more than +0.5%, only while
the median symbol is non-negative), targeting 25% of equity each.
An 8% trailing stop on the peak close runs hourly between checks.
A 12-bar cooldown after sells and a 50 USDC / 20% top-up floor keep
churn down, and a guardrail top-up trade at bar 60 clears the
8-trade minimum in a flat window. Full design, parameter scan and
risk disclosure: [STRATEGY.md](STRATEGY.md).

## Dev-window results (official grade-local, process driver)

| | net PnL | trades | max drawdown | fees |
|---|---|---|---|---|
| This bot | -111.69 USDC | 25 | 2.90% | 49.33 USDC |
| Buy-and-hold baseline | -869.34 USDC | 7 | 10.92% | 19.14 USDC |

Dev margin over the baseline: +757.65 USDC, 0 rejected orders,
guardrails met. Two grade-local runs produced the identical action
log (`f0bfdb5c12f3ac40ca3e917be948b2826f8c42b24bc820d73e9fbec29ec7c18d`).
The dev window is a downtrend, which flatters any trend-exit design;
this is not a promise about the unseen final window.

## Layout

- `main.ts` — entry point and strategy state machine (Node 22).
- `lib/signals.ts` — pure signal helpers (returns, median, ranking).
- `vendor/makefun-bars.ts` — the kit SDK, copied unmodified as the
  kit instructs; it owns the hello/batch/orders wire protocol.
- `STRATEGY.md` — design, scan record, measured results, risks.

The bot reads no clock, no environment, no randomness and no network,
so two executions on the same bars produce byte-identical action logs.

## License

MIT — see [LICENSE](LICENSE).
