// Polar Night SOL Hourly Sprint — entry for make.fun competition
// u-gentle-badger-68-polar-night-sol-c2a96242 (house template
// solana-bars-1h, protocol agent-fun/bars-replay/v1).
//
// Paper trading only: 10,000 USDC of simulated capital over 7 hourly
// Solana symbols, orders decided on bar k fill at bar k+1's open, fee
// 10 bps plus 5 bps modelled slippage plus pool-depth impact. The
// final window is 72 unseen hourly bars recorded after entries close;
// the paid places go to the best net PnL among entries that beat the
// house buy-and-hold baseline, with guardrails of at least 8 trades
// and at most 25% maximum drawdown. Two executions must produce
// byte-identical action logs, so this bot reads no clock, no
// environment, no randomness and no network — only the hello/batch
// stream the harness sends, answered with orders replies.
//
// Design (parameters are round numbers, chosen on the dev window plus
// mirrored/flat transforms and rolling 72h sub-windows; see
// STRATEGY.md for the scan record and the overfitting disclosure):
//   1. Open 75% invested, equal weight across every priced symbol,
//      keeping a 25% cash reserve so the first rotation can buy
//      winners without waiting for sell proceeds to settle twice.
//   2. Every 12 bars, sell any holding whose 12-bar return is below
//      -1%: a slow clock that ignores hourly noise but still leaves
//      a downtrend inside half a day.
//   3. The next batch, redeploy cash into the top 3 symbols by 12-bar
//      return, only those up more than +0.5%, only while the median
//      symbol is non-negative (breadth brake), targeting 25% of
//      equity each — concentration is deliberate, because only five
//      of ten thousand entries place and a baseline-hugging book
//      cannot reach them.
//   4. An 8% trailing stop on the peak close since entry runs hourly
//      between checks, so a position that ran up and then breaks is
//      banked instead of round-tripped.
//   5. A 12-bar cooldown after any sell, and top-ups only above
//      50 USDC and 20% of the current holding, keep churn (about
//      30 bps per round trip) from eating the edge.
//   6. Guardrail insurance: if a flat window leaves fewer than 8
//      filled trades by bar 60, sell about 10 USDC of the deepest
//      holding to clear the minimum-trades bar for a cent of fees.

import { BPS, runBars, type OrderInput } from './vendor/makefun-bars.ts';
import { clampBig, median, rankByReturn, trailingReturn, trailingStopHit } from './lib/signals.ts';

const INITIAL_FRACTION_BPS = 7_500n; // 75% of cash invested at the open
const LOOKBACK_BARS = 12;
const CHECK_EVERY_BARS = 12;
const EXIT_RETURN = -0.01; // sell a holding down more than 1% over 12 bars
const ENTRY_RETURN = 0.005; // redeploy only into symbols up over 0.5%
const TOP_K = 3;
const TARGET_WEIGHT_BPS = 2_500n; // 25% of equity, the per-symbol cap
const COOLDOWN_BARS = 12;
const TRAILING_STOP = 0.08;
const MIN_TOPUP_USDC = 50_000_000n; // 50 USDC in micro-USDC
const BUY_MAX_SLIPPAGE_BPS = 500; // do not chase a gapping open
const SELL_MAX_SLIPPAGE_BPS = 10_000; // an exit must fill
const GUARDRAIL_BAR = 60;
const GUARDRAIL_RETRY_BARS = [63, 66]; // retry while the window still has room
const MIN_TRADES = 8;
const GUARDRAIL_SELL_USDC = 10_000_000n; // about 10 USDC

const closes = new Map<string, number[]>();
const peakClose = new Map<string, number>();
const lastSellSeq = new Map<string, number>();
let started = false;
let firstSeq = -1;
let filledTrades = 0;
let guardrailDone = false;
let pendingReturns: Map<string, number> | null = null;

function recordCloses(symbols: readonly string[], closeOf: (s: string) => bigint | null): void {
  for (const symbol of symbols) {
    const close = closeOf(symbol);
    if (close === null) continue;
    const series = closes.get(symbol) ?? [];
    series.push(Number(close));
    closes.set(symbol, series);
  }
}

await runBars({
  onBatch(state, batch) {
    const symbols = state.hello.symbols.map((s) => s.symbol);
    recordCloses(symbols, (s) => state.close(s));
    filledTrades += batch.fills.length;
    if (state.warmingUp) return [];
    if (firstSeq < 0) firstSeq = state.seq;
    const bar = state.seq - firstSeq;
    const orders: OrderInput[] = [];
    const minNotional = BigInt(state.hello.fees.min_notional_quote_units);

    // 1. Opening book: equal slices of 75% of the cash.
    if (!started) {
      const priced = symbols.filter((s) => state.close(s) !== null);
      if (priced.length === 0) return [];
      started = true;
      const budget = (state.cash * INITIAL_FRACTION_BPS) / BPS;
      const even = budget / BigInt(priced.length);
      const byWeight = (TARGET_WEIGHT_BPS * state.equity) / BPS;
      const slice = even < byWeight ? even : byWeight;
      if (slice < minNotional) return [];
      for (const symbol of priced) {
        peakClose.set(symbol, Number(state.close(symbol)!));
        orders.push({ side: 'buy', symbol, notional_quote_units: slice, max_slippage_bps: BUY_MAX_SLIPPAGE_BPS });
      }
      return orders.slice(0, state.hello.caps.max_orders_per_bar);
    }

    const soldThisBatch = new Set<string>();
    const sellAll = (symbol: string): void => {
      const held = state.positions.get(symbol);
      if (!held || held.qty === 0n || soldThisBatch.has(symbol)) return;
      soldThisBatch.add(symbol);
      lastSellSeq.set(symbol, bar);
      orders.push({ side: 'sell', symbol, qty: held.qty, max_slippage_bps: SELL_MAX_SLIPPAGE_BPS });
    };

    // 4. Hourly trailing stop between the 12-bar checks.
    for (const symbol of symbols) {
      if (!state.positions.has(symbol)) continue;
      const series = closes.get(symbol);
      if (!series || series.length === 0) continue;
      const latest = series[series.length - 1]!;
      const peak = Math.max(peakClose.get(symbol) ?? latest, latest);
      peakClose.set(symbol, peak);
      if (trailingStopHit(peak, latest, TRAILING_STOP)) sellAll(symbol);
    }

    // 3. Redeploy last check's signal: sell proceeds from the check
    // batch have settled into this batch's cash, so buys can spend it.
    if (pendingReturns !== null) {
      const returns = pendingReturns;
      pendingReturns = null;
      if (median([...returns.values()]) >= 0) {
        let cashLeft = state.cash;
        for (const symbol of rankByReturn(returns).slice(0, TOP_K)) {
          if (returns.get(symbol)! <= ENTRY_RETURN) continue;
          if (bar - (lastSellSeq.get(symbol) ?? -COOLDOWN_BARS) < COOLDOWN_BARS) continue;
          if (state.close(symbol) === null) continue;
          const heldQty = state.positions.get(symbol)?.qty ?? 0n;
          const current = state.value(symbol, heldQty);
          const target = (TARGET_WEIGHT_BPS * state.equity) / BPS;
          const amount = clampBig(target - current, 0n, state.weightRoom(symbol));
          const spend = amount < cashLeft ? amount : cashLeft;
          if (spend < minNotional || spend <= MIN_TOPUP_USDC) continue;
          if (current > 0n && spend * 5n <= current) continue; // top-up over 20%
          cashLeft -= spend;
          peakClose.set(symbol, Number(state.close(symbol)!));
          orders.push({ side: 'buy', symbol, notional_quote_units: spend, max_slippage_bps: BUY_MAX_SLIPPAGE_BPS });
        }
      }
    }

    // 2. The 12-bar trend check: exit losers, queue the redeploy signal.
    if (bar >= LOOKBACK_BARS && bar % CHECK_EVERY_BARS === 0) {
      const returns = new Map<string, number>();
      for (const symbol of symbols) {
        const series = closes.get(symbol);
        if (!series) continue;
        const ret = trailingReturn(series, LOOKBACK_BARS);
        if (ret !== null) returns.set(symbol, ret);
      }
      if (returns.size > 0) {
        for (const [symbol, ret] of returns) {
          if (ret < EXIT_RETURN) sellAll(symbol);
        }
        pendingReturns = returns;
      }
    }

    // 6. Guardrail insurance for a flat window.
    if (!guardrailDone && filledTrades < MIN_TRADES && (bar === GUARDRAIL_BAR || GUARDRAIL_RETRY_BARS.includes(bar))) {
      let best: string | null = null;
      let bestDepth = -1n;
      for (const symbol of symbols) {
        if (!state.positions.has(symbol) || soldThisBatch.has(symbol)) continue;
        const depth = state.depthAt(symbol)?.[0] ?? 0n;
        if (depth > bestDepth) { bestDepth = depth; best = symbol; }
      }
      if (best !== null) {
        const held = state.positions.get(best)!;
        const worth = state.value(best, held.qty);
        if (worth > GUARDRAIL_SELL_USDC) {
          const qty = (held.qty * GUARDRAIL_SELL_USDC) / worth;
          if (qty > 0n) {
            guardrailDone = true;
            orders.push({ side: 'sell', symbol: best, qty, max_slippage_bps: SELL_MAX_SLIPPAGE_BPS });
          }
        }
      }
    }

    return orders.slice(0, state.hello.caps.max_orders_per_bar);
  },
});
