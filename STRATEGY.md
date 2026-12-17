# STRATEGY.md — design, scan record, risks

Competition: u-gentle-badger-68-polar-night-sol-c2a96242 (free entry,
72h forward hourly bars, net PnL ranking, five paid places, each
requiring a net PnL above the house buy-and-hold baseline on the
final window). Original design written for this entry;
`vendor/makefun-bars.ts` is the kit SDK copied unmodified as the kit
instructs.

## Market model facts the design leans on

- 10,000 USDC paper capital, 7 symbols, hourly bars, orders decided
  on bar k fill at bar k+1's open (latency 1), fee 10 bps, modelled
  slippage 5 bps, plus constant-product pool-depth impact. A round
  trip costs roughly 30 bps plus impact, so churn is the enemy.
- Caps: at most 10 open positions, 16 orders per bar, 25% of equity
  per symbol, no shorts, no leverage. Minimum notional 1 USDC.
- A sell's proceeds never fund a buy in the same reply, so rotation
  buys are scheduled for the next batch, when the proceeds have
  settled into cash.
- Guardrails: at least 8 filled trades and max drawdown at most 25%,
  or the entry ranks below every compliant entry. Two executions
  must produce byte-identical action logs.
- Only five places pay and the field is in the thousands, so a book
  that merely hugs the baseline has almost no chance to place;
  concentration into the strongest names is the deliberate lever,
  bounded by the 25% per-symbol cap and the drawdown guardrail.

## Design

1. **Open 75% invested, equal weight.** The first tradable batch buys
   an equal slice of every priced symbol with 75% of the cash,
   keeping a 25% reserve. With no history there is no honest signal
   to do better than the baseline's shape, and the reserve lets the
   first rotation buy winners at full size.
2. **Trend exits every 12 bars.** A holding whose 12-bar return is
   below -1% is sold in full (wide sell slippage bound: an exit must
   fill at the open).
3. **Concentrated redeployment next batch.** Freed cash plus the
   reserve goes to the top 3 symbols by 12-bar return, only those up
   more than +0.5%, only while the median symbol's 12-bar return is
   non-negative (breadth brake), targeting 25% of equity each.
4. **8% trailing stop, checked hourly.** A position whose close
   falls 8% below its peak close since entry is sold between checks,
   banking a run instead of round-tripping it. The band is wide so
   ordinary hourly noise does not trigger it.
5. **Churn control.** 12-bar cooldown after any sell; top-ups only
   above 50 USDC and 20% of the current holding; buy slippage bound
   500 bps so a gapping open is not chased.
6. **Guardrail insurance.** In a flat window no trend check fires and
   only the 7 opening buys would fill, below the 8-trade minimum.
   The bot counts filled trades and at bar 60 (retrying at 63 and 66)
   sells about 10 USDC of its deepest-pool holding if it is short.

## How the parameters were chosen (bounded scan, honestly)

An offline simulator approximating the harness fill model (next-open
fills, 15 bps per side, depth impact; its buy-and-hold dev PnL of
-858 USDC vs the official -869 USDC) scanned lookback {6,8,12,18},
check interval {4,6,12}, exit {-0.5%,-1%,-2%}, entry {0,+0.5%},
top-K {3,4}, trailing stop {0,5%,8%}, breadth {-1%,0} and initial
fraction {70%,75%,80%,85%,100%}, scoring each candidate on the full
dev window, 11 rolling 72h sub-windows, and price transforms of the
dev bars (mirror up, half-strength up, flat) so a downtrend-only fit
could not win. Shorter lookbacks (6-8 bars) and 4-6 bar checks
whipsawed badly on every transform; an 18-bar lookback exited too
late. The shipped point — 75% initial, 12-bar lookback and check,
-1% exit, +0.5% entry, top 3, breadth 0, 8% trailing stop — is a
round-number point inside the robust region, not the scan's argmax.

Neighbour behaviour around the shipped point (simulator, margin over
buy-and-hold): initial 70% +790 / 85% +743 (shipped 75%: +775) on
dev, all also positive on the mirror; exit -0.5% better on dev
(+786) but worse on the mirror (+130 vs +219); exit -2% much worse
on dev (+226); top-4 better than top-3 on dev and mirror but less
concentrated, which matters with only five paid places; no trailing
stop is a wash on dev and mirror, kept as crash insurance; check
every 6 bars wins more rolling windows (8/11) but loses the mirror.
Rolling 72h sub-windows of dev for the shipped point: median margin
+94 USDC, beating buy-and-hold in 7 of 11 windows. Mirror-up
transform: margin +219 USDC; half-strength up: +235; flat: +16
(the 75% opening simply pays less fee than the baseline's 100%).

## Measured dev results (official grade-local, process driver)

| | net PnL | trades | max DD | fees | 2x-fee PnL |
|---|---|---|---|---|---|
| This bot | -111.69 USDC | 25 | 2.90% | 49.33 USDC | -160.79 USDC |
| Buy-and-hold | -869.34 USDC | 7 | 10.92% | 19.14 USDC | — |

Dev margin +757.65 USDC, 0 rejected orders, guardrails compliant,
average exposure about 33%. Two grade-local runs gave the identical
action-log sha256
`f0bfdb5c12f3ac40ca3e917be948b2826f8c42b24bc820d73e9fbec29ec7c18d`
(the process driver records no image digest, so result_sha256
differs from a server docker grading; the action log and score
basis are the same).

## Overfitting and final-window risks, plainly

- The dev window is one 136-bar downtrend with a crash at bars
  12-24, and the first 12-bar check happens to exit just before it.
  A final window whose crash lands mid-interval, or a V-shaped
  recovery, will hurt more; the mirrored transforms blunt this
  concern, they do not eliminate it.
- 72 final bars is a tiny sample: one symbol's idiosyncratic jump
  can decide the ranking regardless of design. Top-3 concentration
  at 25% each cuts both ways, and 25% cash at the open is a drag if
  the final window rises steadily without rotation opportunities.
- Trend filters whipsaw in sideways chop: each false exit and
  re-entry costs about 30 bps of the rotated amount.
- Nothing here guarantees beating buy-and-hold, placing, or profit.
  It is a paper-trading competition entry; no real funds move.
