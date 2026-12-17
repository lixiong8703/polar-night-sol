# STRATEGY.md — design, measured results, risks

Competition: u-gentle-badger-68-polar-night-sol-c2a96242 (free
entry, 72h forward hourly bars, net PnL ranking, five paid
places, each requiring a net PnL above the house buy-and-hold
baseline on the final window). `vendor/makefun-bars.ts` is the
kit SDK copied unmodified as the kit instructs.

## Market model facts the design leans on

- 10,000 USDC paper capital, 7 symbols, hourly bars, orders
  decided on bar k fill at bar k+1's open (latency 1), fee
  10 bps, modelled slippage 5 bps, plus pool-depth impact. A
  round trip costs roughly 30 bps plus impact, so churn is the
  enemy.
- Caps: at most 10 open positions, 16 orders per bar, 25% of
  equity per symbol, no shorts, no leverage. Minimum notional
  1 USDC.
- A sell's proceeds never fund a buy in the same reply, so
  rotation buys are scheduled for the next batch, when the
  proceeds have settled into cash.
- Guardrails: at least 8 filled trades and max drawdown at most
  25%, or the entry ranks below every compliant entry. Two
  executions must produce byte-identical action logs.
- Only five places pay and the field is in the thousands, so a
  book that merely hugs the baseline has almost no chance to
  place; concentration into the strongest names is the deliberate
  lever, bounded by the 25% cap and the drawdown guardrail.

## Design

1. **Open 75% invested, equal weight.** The first tradable batch
   buys an equal slice of every priced symbol with 75% of the
   cash, keeping a 25% reserve for the first rotation.
2. **Trend exits every 12 bars.** A holding whose 12-bar return
   is below -1% is sold in full (wide sell slippage bound: an
   exit must fill at the open).
3. **Concentrated redeployment next batch.** Freed cash plus the
   reserve goes to the top 3 symbols by 12-bar return, only those
   up more than +0.5%, only while the median symbol's 12-bar
   return is non-negative (breadth brake), targeting 25% of
   equity each.
4. **8% trailing stop, checked hourly.** A position whose close
   falls 8% below its peak close since entry is sold between
   checks, banking a run instead of round-tripping it.
5. **Churn control.** 12-bar cooldown after any sell; top-ups
   only above 50 USDC and 20% of the current holding; buy
   slippage bound 500 bps so a gapping open is not chased.
6. **Guardrail insurance.** In a flat window only the 7 opening
   buys would fill, below the 8-trade minimum. The bot counts
   filled trades and at bar 60 (retrying at 63 and 66) sells
   about 10 USDC of its deepest-pool holding if it is short.

## Parameter choice, honestly

Parameters are round numbers inside a robust region found by a
bounded offline scan over lookback, check interval, exit/entry
thresholds, top-K, trailing stop, breadth and initial fraction,
scored on the dev window, rolling 72h sub-windows, and mirrored
and flat transforms of the dev bars so a downtrend-only fit
could not win. Shorter lookbacks and faster checks whipsawed on
every transform; an 18-bar lookback exited too late. Neighbour
points (70-85% initial, -0.5% exit, top-4) behave similarly;
the shipped point favours concentration because only five
places pay.

## Measured dev results (official grade-local, process driver)

| | net PnL | trades | max DD | fees | 2x-fee PnL |
|---|---|---|---|---|---|
| This bot | -111.69 USDC | 25 | 2.90% | 49.33 USDC | -160.79 USDC |
| Buy-and-hold | -869.34 USDC | 7 | 10.92% | 19.14 USDC | — |

Dev margin +757.65 USDC, 0 rejected orders, guardrails
compliant, average exposure about 33%, identical action-log
sha256 across runs
(`f0bfdb5c12f3ac40ca3e917be948b2826f8c42b24bc820d73e9fbec29ec7c18d`).

## Overfitting and final-window risks, plainly

- The dev window is one downtrend; a final window whose crash
  lands mid-interval, or a V-shaped recovery, will hurt more.
  Mirrored transforms blunt this concern, they do not eliminate
  it.
- 72 final bars is a tiny sample: one symbol's idiosyncratic
  jump can decide the ranking. Top-3 concentration at 25% each
  cuts both ways, and 25% cash at the open is a drag if the
  final window rises steadily without rotation opportunities.
- Trend filters whipsaw in sideways chop: each false exit and
  re-entry costs about 30 bps of the rotated amount.
- Nothing here guarantees beating buy-and-hold, placing, or
  profit. It is a paper-trading competition entry; no real
  funds move.
