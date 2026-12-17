// Pure signal helpers for the Polar Night bot. No clock, no
// randomness, no environment, no network: every output is a
// function of the closes the harness has already shown in
// hello/batch messages, so two runs of the same bar stream
// produce byte-identical orders.

/** Return over the last `lookback` bars, or null without enough closes. */
export function trailingReturn(
  closes: readonly number[],
  lookback: number,
): number | null {
  if (closes.length <= lookback) return null;
  const then = closes[closes.length - 1 - lookback]!;
  const now = closes[closes.length - 1]!;
  if (!(then > 0) || !(now > 0)) return null;
  return now / then - 1;
}

/** Median of a non-empty list (mean of the two middles when even). */
export function median(values: readonly number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1
    ? sorted[mid]!
    : (sorted[mid - 1]! + sorted[mid]!) / 2;
}

/**
 * Symbols ranked by return, best first. Ties break by symbol name
 * so the order is total and deterministic across runs and engines.
 */
export function rankByReturn(
  returns: ReadonlyMap<string, number>,
): string[] {
  return [...returns.entries()]
    .sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0))
    .map(([symbol]) => symbol);
}

/** True when the latest close has fallen `fraction` below the peak. */
export function trailingStopHit(
  peakClose: number,
  latestClose: number,
  fraction: number,
): boolean {
  return (
    peakClose > 0 &&
    latestClose > 0 &&
    latestClose < peakClose * (1 - fraction)
  );
}

/** Clamp a bigint amount into [low, high]. */
export function clampBig(amount: bigint, low: bigint, high: bigint): bigint {
  return amount < low ? low : amount > high ? high : amount;
}
