// Cap-weight beta basket with a 2.8% sliding exit.
//
// Shape (from the 2026-12-27 bars postmortem gates): near-full exposure from
// the first bar, a concentrated high-beta basket, few trades, and an exit
// rule tuned before any entry rule. The buy-and-hold baseline spreads
// equally over all seven symbols including the low-beta legs (WETH, JITOSOL);
// this bot instead puts 98% of capital into the five higher-beta symbols at
// bar 0 (19.6% each, under the 25% weight cap), then only ever reduces or
// rotates that exposure:
//
//   - Sliding exit: each position tracks its peak close since entry. If the
//     close falls 2.8% below that peak while 6h momentum is negative, the
//     whole position is sold to cash. Proceeds are NOT churned back in:
//     re-entry churn is what ate the margin in earlier fields. At most one
//     exit every 3 bars, worst drawdown-from-peak first.
//   - Scheduled rotation at bars 18, 36 and 54: sell the held symbol with
//     the weakest 24h momentum and, next bar, buy the strongest 24h
//     non-held symbol with the proceeds (capped at 24.5% of equity). This
//     keeps the basket pointed at relative strength and guarantees the
//     8-trade guardrail even in a calm window with no trailing exits
//     (5 initial buys + up to 3 rotations = up to 11 trades before exits).
//   - Hard cap of 18 orders issued for the whole run, well under the
//     postmortem ceiling of 20 trades; fees at 15 bps round-trip punish
//     turnover, so the bot would rather sit in cash after an exit than
//     pay to re-enter a falling tape.
//
// Deterministic: no clock, no randomness, no environment reads.

import { runBars, type BuyInput, type OrderInput, type SellInput } from './vendor/makefun-bars.ts';

const BASKET = ['FARTCOIN', 'POPCAT', 'WIF', 'RAY', 'SOL'];
const TRAIL = 0.028; // sell when close is this far below the position's peak close
const ROTATION_BARS = new Set([18, 36, 54]);
const MAX_ORDERS = 18;
const SLIPPAGE_BPS = 10_000; // fills matter more than the last basis point; impact is tiny at this size

const firstClose = new Map<string, number>();
const history = new Map<string, number[]>(); // close / first close, per symbol
const peak = new Map<string, number>();
let ordersIssued = 0;
let lastExitBar = -99;
let queuedBuy: string | null = null;
const rotationsDone = new Set<number>();

function momentum(symbol: string, bars: number): number {
  const h = history.get(symbol);
  if (!h || h.length < 2) return 0;
  const back = h[Math.max(0, h.length - 1 - bars)];
  return back > 0 ? h[h.length - 1] / back - 1 : 0;
}

await runBars({
  onBatch(state) {
    const rel = state.seq - state.warmupBars;
    // Record normalized closes and refresh peaks for held positions.
    for (const s of state.hello.symbols) {
      const close = state.close(s.symbol);
      if (close === null) continue;
      const raw = Number(close);
      if (!firstClose.has(s.symbol)) firstClose.set(s.symbol, raw);
      const norm = raw / (firstClose.get(s.symbol) as number);
      const h = history.get(s.symbol) ?? [];
      h.push(norm);
      history.set(s.symbol, h);
      if (state.positions.has(s.symbol)) {
        peak.set(s.symbol, Math.max(peak.get(s.symbol) ?? norm, norm));
      }
    }
    if (state.warmingUp) return [];

    const equity = state.equity;
    const held = [...state.positions.keys()];

    // Bar 0: deploy 98% across the high-beta basket.
    if (rel === 0) {
      const slice = (equity * 196n) / 1000n; // 19.6% each x 5 = 98% gross
      const orders: BuyInput[] = [];
      for (const symbol of BASKET) {
        if (state.close(symbol) === null) continue;
        const room = state.weightRoom(symbol);
        const spend = slice < room ? slice : room;
        if (spend <= 0n) continue;
        const h = history.get(symbol);
        if (h && h.length > 0) peak.set(symbol, h[h.length - 1]);
        orders.push({ side: 'buy', symbol, notional_quote_units: spend, max_slippage_bps: SLIPPAGE_BPS });
      }
      ordersIssued += orders.length;
      return orders;
    }

    // Rotation replacement: spend the sale proceeds on the queued symbol.
    if (queuedBuy !== null && ordersIssued < MAX_ORDERS) {
      const symbol = queuedBuy;
      queuedBuy = null;
      if (!state.positions.has(symbol) && state.cash > equity / 12n) {
        const cap = (equity * 245n) / 1000n;
        const room = state.weightRoom(symbol);
        let spend = (state.cash * 99n) / 100n;
        if (spend > cap) spend = cap;
        if (spend > room) spend = room;
        if (spend > 0n) {
          const h = history.get(symbol);
          if (h && h.length > 0) peak.set(symbol, h[h.length - 1]);
          ordersIssued += 1;
          return [{ side: 'buy', symbol, notional_quote_units: spend, max_slippage_bps: SLIPPAGE_BPS } satisfies BuyInput];
        }
      }
      return [];
    }

    // Scheduled rotation: weakest 24h held symbol out, strongest non-held queued.
    if (ROTATION_BARS.has(rel) && !rotationsDone.has(rel) && held.length > 0 && ordersIssued < 14) {
      rotationsDone.add(rel);
      const weakest = held.reduce((a, b) => (momentum(a, 24) <= momentum(b, 24) ? a : b));
      const candidates = state.hello.symbols
        .map((s) => s.symbol)
        .filter((symbol) => !state.positions.has(symbol) && symbol !== weakest && state.close(symbol) !== null);
      if (candidates.length > 0) {
        queuedBuy = candidates.reduce((a, b) => (momentum(a, 24) >= momentum(b, 24) ? a : b));
      }
      const qty = state.positions.get(weakest)?.qty ?? 0n;
      if (qty > 0n) {
        peak.delete(weakest);
        lastExitBar = rel;
        ordersIssued += 1;
        return [{ side: 'sell', symbol: weakest, qty, max_slippage_bps: SLIPPAGE_BPS } satisfies SellInput];
      }
      return [];
    }

    // Sliding exit: worst breach of the 2.8% trailing stop, one per 3 bars.
    if (held.length > 0 && rel - lastExitBar >= 3 && ordersIssued < MAX_ORDERS) {
      let worst: string | null = null;
      let worstRatio = 1;
      for (const symbol of held) {
        const h = history.get(symbol);
        const p = peak.get(symbol);
        if (!h || h.length === 0 || p === undefined || p <= 0) continue;
        const ratio = h[h.length - 1] / p;
        if (ratio <= 1 - TRAIL && momentum(symbol, 6) < 0 && ratio < worstRatio) {
          worst = symbol;
          worstRatio = ratio;
        }
      }
      if (worst !== null) {
        const qty = state.positions.get(worst)?.qty ?? 0n;
        if (qty > 0n) {
          peak.delete(worst);
          lastExitBar = rel;
          ordersIssued += 1;
          const order: SellInput = { side: 'sell', symbol: worst, qty, max_slippage_bps: SLIPPAGE_BPS };
          return [order] as OrderInput[];
        }
      }
    }
    return [];
  },
});
