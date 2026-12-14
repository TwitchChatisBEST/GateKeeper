// Cycle Tracker math utilities.
// All date operations are UTC-safe. All functions are pure and easy to test.
// Nothing here fabricates data - callers must supply real candles.

const MS_PER_DAY = 86_400_000;

/**
 * Parse a YYYY-MM-DD string as UTC midnight (strict).
 *
 * V10.4/F-005: input must be EXACTLY YYYY-MM-DD (no trailing text, no time part),
 * the month must be 01-12, the day must exist in that month, and the round-trip
 * back to ISO must equal the trimmed input. Impossible calendar dates such as
 * 2025-02-31 or 2025-13-01 return null instead of silently rolling forward.
 *
 * Date instances and numeric epoch inputs are still accepted (used internally when
 * iterating candles) but they are not user input paths.
 */
export function parseUtcDate(value) {
  if (value instanceof Date) {
    return Number.isFinite(value.getTime()) ? new Date(Date.UTC(value.getUTCFullYear(), value.getUTCMonth(), value.getUTCDate())) : null;
  }
  if (typeof value === 'number' && Number.isFinite(value)) {
    // Accept seconds or milliseconds (used by Kraken OHLC rows).
    const ms = value > 1e12 ? value : value * 1000;
    const d = new Date(ms);
    if (!Number.isFinite(d.getTime())) return null;
    return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
  }
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (!trimmed) return null;
  // If the string carries an ISO time component we treat it as an internal timestamp
  // (e.g. Kraken candle ISO string) and normalize it to UTC midnight.
  if (trimmed.includes('T')) {
    const d = new Date(trimmed);
    if (!Number.isFinite(d.getTime())) return null;
    return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
  }
  // Strict date-only path (user input).
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(trimmed);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  const utc = Date.UTC(year, month - 1, day);
  if (!Number.isFinite(utc)) return null;
  const built = new Date(utc);
  // Round-trip catches impossible dates like 2025-02-31 (would roll to 2025-03-03).
  if (built.toISOString().slice(0, 10) !== trimmed) return null;
  return built;
}

/**
 * Assert that a user-supplied [from, to] range is a valid, non-reversed pair of UTC dates.
 * Throws Error with a descriptive message on failure. V10.4/F-015.
 */
export function assertDateRange(from, to, { label = 'range' } = {}) {
  const start = parseUtcDate(from);
  const end = parseUtcDate(to);
  if (!start) throw new Error(`Invalid start date for ${label}: expected YYYY-MM-DD, got ${JSON.stringify(from)}`);
  if (!end) throw new Error(`Invalid end date for ${label}: expected YYYY-MM-DD, got ${JSON.stringify(to)}`);
  if (start.getTime() > end.getTime()) {
    throw new Error(`Reversed ${label}: start ${start.toISOString().slice(0, 10)} is after end ${end.toISOString().slice(0, 10)}.`);
  }
  return { start, end };
}

export function toIsoDate(value) {
  const d = parseUtcDate(value);
  if (!d) return null;
  return d.toISOString().slice(0, 10);
}

/**
 * UTC day difference. Rounds to whole days, ignoring DST and local timezone.
 * Example: daysBetween('2018-09-12','2021-04-07') === 938.
 */
export function daysBetween(startInput, endInput) {
  const start = parseUtcDate(startInput);
  const end = parseUtcDate(endInput);
  if (!start || !end) return null;
  return Math.round((end.getTime() - start.getTime()) / MS_PER_DAY);
}

export function addUtcDays(base, days) {
  const b = parseUtcDate(base);
  if (!b || !Number.isFinite(days)) return null;
  return new Date(b.getTime() + Math.round(days) * MS_PER_DAY);
}

/**
 * Given an array of candles ({date: 'YYYY-MM-DD', close, ...}) sorted by date,
 * return the nearest available candle to a target date.
 * Returns { candle, distanceDays, exact } or null when the series is empty.
 * Distance is measured in whole UTC days; ties break to the earlier candle
 * (avoids leaking future data into historical lookups).
 */
export function nearestCandle(candles, targetDate) {
  if (!Array.isArray(candles) || !candles.length) return null;
  const target = parseUtcDate(targetDate);
  if (!target) return null;
  const targetTs = target.getTime();

  // Binary search for the largest candle date <= target.
  let lo = 0;
  let hi = candles.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    const midTs = parseUtcDate(candles[mid].date)?.getTime();
    if (midTs === undefined) { hi = mid - 1; continue; }
    if (midTs <= targetTs) lo = mid; else hi = mid - 1;
  }

  const before = candles[lo];
  const beforeTs = parseUtcDate(before?.date)?.getTime();
  const after = candles[lo + 1];
  const afterTs = parseUtcDate(after?.date)?.getTime();

  let chosen = before;
  if (beforeTs === undefined || (afterTs !== undefined && Math.abs(afterTs - targetTs) < Math.abs(beforeTs - targetTs))) {
    chosen = after;
  }
  const chosenTs = parseUtcDate(chosen?.date)?.getTime();
  if (chosenTs === undefined) return null;
  return {
    candle: chosen,
    distanceDays: Math.round((chosenTs - targetTs) / MS_PER_DAY),
    exact: chosenTs === targetTs
  };
}

export function percentChange(startPrice, endPrice) {
  if (!Number.isFinite(startPrice) || !Number.isFinite(endPrice) || startPrice === 0) return null;
  return ((endPrice - startPrice) / startPrice) * 100;
}

/**
 * Normalize a candle series to a percentage return from the first close.
 * Returns [{ date, value }] where value is percent change from start (0% at start).
 */
export function normalizeReturns(candles) {
  if (!Array.isArray(candles) || !candles.length) return [];
  const base = Number(candles[0]?.close);
  if (!Number.isFinite(base) || base === 0) return [];
  return candles.map((c) => ({ date: c.date, value: ((Number(c.close) - base) / base) * 100 }));
}

/**
 * Max drawdown as a positive percentage (0-100). Also returns peak & trough dates.
 */
export function maxDrawdown(candles) {
  if (!Array.isArray(candles) || !candles.length) return { drawdownPct: null, peakDate: null, troughDate: null, peakPrice: null, troughPrice: null };
  let peak = -Infinity;
  let peakDate = null;
  let worst = 0;
  let worstPeakDate = null;
  let worstTroughDate = null;
  let worstPeakPrice = null;
  let worstTroughPrice = null;
  for (const c of candles) {
    const close = Number(c.close);
    if (!Number.isFinite(close)) continue;
    if (close > peak) { peak = close; peakDate = c.date; }
    if (peak > 0) {
      const dd = (close - peak) / peak * 100;
      if (dd < worst) {
        worst = dd;
        worstPeakDate = peakDate;
        worstTroughDate = c.date;
        worstPeakPrice = peak;
        worstTroughPrice = close;
      }
    }
  }
  return { drawdownPct: worst, peakDate: worstPeakDate, troughDate: worstTroughDate, peakPrice: worstPeakPrice, troughPrice: worstTroughPrice };
}

/**
 * Max run-up: the largest peak-over-prior-trough percentage rise.
 */
export function maxRunup(candles) {
  if (!Array.isArray(candles) || !candles.length) return { runupPct: null, troughDate: null, peakDate: null };
  let trough = Infinity;
  let troughDate = null;
  let best = 0;
  let bestTroughDate = null;
  let bestPeakDate = null;
  for (const c of candles) {
    const close = Number(c.close);
    if (!Number.isFinite(close)) continue;
    if (close < trough) { trough = close; troughDate = c.date; }
    if (trough > 0) {
      const ru = (close - trough) / trough * 100;
      if (ru > best) { best = ru; bestTroughDate = troughDate; bestPeakDate = c.date; }
    }
  }
  return { runupPct: best, troughDate: bestTroughDate, peakDate: bestPeakDate };
}

export function dailyReturns(candles) {
  if (!Array.isArray(candles) || candles.length < 2) return [];
  const out = [];
  for (let i = 1; i < candles.length; i++) {
    const prev = Number(candles[i - 1].close);
    const cur = Number(candles[i].close);
    if (Number.isFinite(prev) && Number.isFinite(cur) && prev > 0) {
      out.push({ date: candles[i].date, r: (cur - prev) / prev });
    }
  }
  return out;
}

/**
 * Realized volatility (annualized) from daily returns.
 * Uses sample stdev (n-1) and sqrt(365) for crypto (24/7 markets).
 */
export function realizedVolatility(candles) {
  const rets = dailyReturns(candles).map((r) => r.r);
  if (rets.length < 2) return null;
  const mean = rets.reduce((a, b) => a + b, 0) / rets.length;
  const variance = rets.reduce((s, r) => s + (r - mean) ** 2, 0) / (rets.length - 1);
  return Math.sqrt(variance) * Math.sqrt(365) * 100; // percent
}

export function downsideVolatility(candles) {
  const rets = dailyReturns(candles).map((r) => r.r).filter((r) => r < 0);
  if (rets.length < 2) return null;
  const mean = rets.reduce((a, b) => a + b, 0) / rets.length;
  const variance = rets.reduce((s, r) => s + (r - mean) ** 2, 0) / (rets.length - 1);
  return Math.sqrt(variance) * Math.sqrt(365) * 100;
}

export function bestWorstDay(candles) {
  const rets = dailyReturns(candles);
  if (!rets.length) return { best: null, worst: null };
  let best = rets[0];
  let worst = rets[0];
  for (const r of rets) {
    if (r.r > best.r) best = r;
    if (r.r < worst.r) worst = r;
  }
  return {
    best: { date: best.date, returnPct: best.r * 100 },
    worst: { date: worst.date, returnPct: worst.r * 100 }
  };
}

/**
 * Pearson correlation between two aligned daily-return series.
 * Callers should align on shared dates before calling this.
 */
export function pearsonCorrelation(xs, ys) {
  const n = Math.min(xs.length, ys.length);
  if (n < 3) return null;
  let sx = 0, sy = 0;
  for (let i = 0; i < n; i++) { sx += xs[i]; sy += ys[i]; }
  const mx = sx / n;
  const my = sy / n;
  let num = 0, dx2 = 0, dy2 = 0;
  for (let i = 0; i < n; i++) {
    const a = xs[i] - mx;
    const b = ys[i] - my;
    num += a * b;
    dx2 += a * a;
    dy2 += b * b;
  }
  const denom = Math.sqrt(dx2 * dy2);
  if (denom === 0) return null;
  return num / denom;
}

/**
 * Beta of asset vs benchmark using daily returns aligned on shared dates.
 * Returns null when either variance is zero or sample is too small.
 */
export function betaAgainst(assetCandles, benchCandles) {
  const aligned = alignByDate(assetCandles, benchCandles);
  const aRet = dailyReturns(aligned.a).map((r) => r.r);
  const bRet = dailyReturns(aligned.b).map((r) => r.r);
  const n = Math.min(aRet.length, bRet.length);
  if (n < 3) return null;
  let sumA = 0, sumB = 0;
  for (let i = 0; i < n; i++) { sumA += aRet[i]; sumB += bRet[i]; }
  const meanA = sumA / n;
  const meanB = sumB / n;
  let cov = 0, varB = 0;
  for (let i = 0; i < n; i++) {
    cov += (aRet[i] - meanA) * (bRet[i] - meanB);
    varB += (bRet[i] - meanB) ** 2;
  }
  if (varB === 0) return null;
  return cov / varB;
}

/**
 * Align two candle series by shared UTC date. Returns { a, b } with equal length.
 */
export function alignByDate(a, b) {
  const mapB = new Map();
  for (const c of b || []) mapB.set(c.date, c);
  const outA = [];
  const outB = [];
  for (const c of a || []) {
    const match = mapB.get(c.date);
    if (match) { outA.push(c); outB.push(match); }
  }
  return { a: outA, b: outB };
}

/**
 * Slice candles to a date range (inclusive), UTC-based.
 */
export function sliceByDate(candles, startDate, endDate) {
  if (!Array.isArray(candles)) return [];
  const s = startDate ? parseUtcDate(startDate)?.getTime() : -Infinity;
  const e = endDate ? parseUtcDate(endDate)?.getTime() : Infinity;
  return candles.filter((c) => {
    const t = parseUtcDate(c.date)?.getTime();
    return Number.isFinite(t) && t >= s && t <= e;
  });
}

/**
 * Detect local highs/lows using a zig-zag style algorithm.
 * Options:
 *   minPct: minimum percentage move required to confirm a pivot flip.
 *   minGapDays: minimum days between pivots.
 * Auto-detected pivots must be labelled "calculated" by the caller (never "verified").
 */
export function detectPivots(candles, { minPct = 20, minGapDays = 14 } = {}) {
  if (!Array.isArray(candles) || candles.length < 3) return [];
  const threshold = minPct / 100;
  const pivots = [];
  let dir = 0; // 1 up, -1 down, 0 initial
  let anchor = { date: candles[0].date, price: Number(candles[0].close), index: 0 };
  let extreme = { ...anchor };

  for (let i = 1; i < candles.length; i++) {
    const price = Number(candles[i].close);
    if (!Number.isFinite(price)) continue;
    const move = (price - extreme.price) / extreme.price;

    if (dir >= 0 && move > 0) {
      extreme = { date: candles[i].date, price, index: i };
    } else if (dir <= 0 && move < 0) {
      extreme = { date: candles[i].date, price, index: i };
    }

    // Check for reversal.
    const reverseFromExtreme = (price - extreme.price) / extreme.price;
    const daysFromAnchor = daysBetween(anchor.date, extreme.date) || 0;

    if (dir >= 0 && reverseFromExtreme <= -threshold && daysFromAnchor >= minGapDays) {
      // Confirm previous extreme as HIGH pivot.
      if (!pivots.length || pivots[pivots.length - 1].date !== extreme.date) {
        pivots.push({ date: extreme.date, price: extreme.price, type: 'high' });
      }
      anchor = { ...extreme };
      extreme = { date: candles[i].date, price, index: i };
      dir = -1;
    } else if (dir <= 0 && reverseFromExtreme >= threshold && daysFromAnchor >= minGapDays) {
      if (!pivots.length || pivots[pivots.length - 1].date !== extreme.date) {
        pivots.push({ date: extreme.date, price: extreme.price, type: 'low' });
      }
      anchor = { ...extreme };
      extreme = { date: candles[i].date, price, index: i };
      dir = 1;
    } else if (dir === 0) {
      const anchorMove = (price - anchor.price) / anchor.price;
      if (anchorMove >= threshold) dir = 1;
      else if (anchorMove <= -threshold) dir = -1;
    }
  }
  return pivots;
}

/**
 * Summarize a candle range: start/end price, days elapsed, percent change,
 * drawdown, run-up, volatility, best/worst day.
 */
export function rangeStats(candles) {
  if (!Array.isArray(candles) || !candles.length) return null;
  const start = candles[0];
  const end = candles[candles.length - 1];
  const startPrice = Number(start.close);
  const endPrice = Number(end.close);
  const pctChange = percentChange(startPrice, endPrice);
  const dd = maxDrawdown(candles);
  const ru = maxRunup(candles);
  const vol = realizedVolatility(candles);
  const downVol = downsideVolatility(candles);
  const bw = bestWorstDay(candles);
  return {
    startDate: start.date,
    endDate: end.date,
    daysElapsed: daysBetween(start.date, end.date),
    startPrice,
    endPrice,
    absoluteChange: endPrice - startPrice,
    percentChange: pctChange,
    maxDrawdownPct: dd.drawdownPct,
    drawdownPeakDate: dd.peakDate,
    drawdownTroughDate: dd.troughDate,
    maxRunupPct: ru.runupPct,
    runupTroughDate: ru.troughDate,
    runupPeakDate: ru.peakDate,
    realizedVolatilityPct: vol,
    downsideVolatilityPct: downVol,
    bestDay: bw.best,
    worstDay: bw.worst,
    candleCount: candles.length
  };
}

/**
 * Cross-asset relative strength score (transparent formula):
 *   score = (assetReturn - btcReturn) - drawdownPenalty*(assetDrawdown - btcDrawdown)
 *         - volPenalty*(assetVol - btcVol)
 * Higher is stronger.
 */
export function relativeStrengthScore(assetStats, btcStats, { drawdownPenalty = 0.5, volPenalty = 0.25 } = {}) {
  if (!assetStats || !btcStats) return null;
  const rDiff = (assetStats.percentChange ?? 0) - (btcStats.percentChange ?? 0);
  const ddDiff = Math.abs(assetStats.maxDrawdownPct ?? 0) - Math.abs(btcStats.maxDrawdownPct ?? 0);
  const volDiff = (assetStats.realizedVolatilityPct ?? 0) - (btcStats.realizedVolatilityPct ?? 0);
  const score = rDiff - drawdownPenalty * ddDiff - volPenalty * volDiff;
  return {
    score,
    formula: 'score = (assetReturn% - btcReturn%) - 0.5*(assetDD% - btcDD%) - 0.25*(assetVol% - btcVol%)',
    components: { returnEdge: rDiff, drawdownPenalty: ddDiff, volatilityPenalty: volDiff }
  };
}

/**
 * Fractal / range comparison. Given two candle windows (each pre-sliced),
 * normalize both to day-0 percent returns and compute a similarity read.
 * Uses Pearson correlation on the day-indexed normalized paths.
 */
/**
 * V10.4/F-009: compareRanges returns TWO correlations because they measure different things:
 *   - pricePathCorrelation: correlation of cumulative normalized returns (path shape).
 *     Highly sensitive to drift and can be inflated when both series trend the same way.
 *   - returnCorrelation: correlation of daily returns (co-movement of day-to-day changes).
 *     Much stricter; the honest "do these behave alike" signal.
 * We keep `correlation` as an alias for pricePathCorrelation for backward compatibility.
 */
export function compareRanges(rangeA, rangeB) {
  if (!Array.isArray(rangeA) || !Array.isArray(rangeB) || !rangeA.length || !rangeB.length) {
    return {
      similarity: 'Insufficient data',
      pricePathCorrelation: null,
      returnCorrelation: null,
      correlation: null,
      warning: 'Empty range'
    };
  }
  const normA = normalizeReturns(rangeA);
  const normB = normalizeReturns(rangeB);
  const n = Math.min(normA.length, normB.length);
  if (n < 20) {
    return {
      similarity: 'Insufficient data',
      pricePathCorrelation: null,
      returnCorrelation: null,
      correlation: null,
      daysCompared: n,
      warning: `Only ${n} shared day positions - need at least 20.`
    };
  }
  const xs = normA.slice(0, n).map((p) => p.value);
  const ys = normB.slice(0, n).map((p) => p.value);
  const pathCorr = pearsonCorrelation(xs, ys);

  // Daily-return correlation: co-movement of day-to-day % changes.
  const retA = dailyReturns(rangeA).map((r) => r.r);
  const retB = dailyReturns(rangeB).map((r) => r.r);
  const mRet = Math.min(retA.length, retB.length);
  const retCorr = mRet >= 20 ? pearsonCorrelation(retA.slice(0, mRet), retB.slice(0, mRet)) : null;

  // Label is driven by the STRICTER of the two signals so we don't overstate similarity.
  const primary = Number.isFinite(retCorr) ? retCorr : pathCorr;
  let label = 'Insufficient data';
  if (Number.isFinite(primary)) {
    if (primary >= 0.85) label = 'Similar interval detected';
    else if (primary >= 0.65) label = 'Moderate structural similarity';
    else if (primary >= 0.4) label = 'Weak similarity';
    else if (primary >= 0) label = 'Visual similarity only';
    else label = 'Diverging paths';
  }
  const warnings = [];
  if (n < 60) warnings.push(`Small sample (${n} days). Treat similarity read with caution.`);
  if (Number.isFinite(pathCorr) && Number.isFinite(retCorr) && Math.abs(pathCorr - retCorr) > 0.3) {
    warnings.push('Price-path correlation and return correlation diverge — the shapes look alike but daily returns move differently.');
  }
  return {
    similarity: label,
    pricePathCorrelation: pathCorr,
    returnCorrelation: retCorr,
    correlation: pathCorr, // legacy alias
    daysCompared: n,
    daysA: daysBetween(rangeA[0].date, rangeA[rangeA.length - 1].date),
    daysB: daysBetween(rangeB[0].date, rangeB[rangeB.length - 1].date),
    returnA: percentChange(Number(rangeA[0].close), Number(rangeA[rangeA.length - 1].close)),
    returnB: percentChange(Number(rangeB[0].close), Number(rangeB[rangeB.length - 1].close)),
    normalizedA: normA,
    normalizedB: normB,
    warning: warnings.length ? warnings.join(' ') : null,
    disclaimer: 'Historical similarity does not guarantee a repeat. Path correlation measures shape; return correlation measures day-to-day co-movement.'
  };
}

/**
 * Verified BTC halving anchor dates (UTC).
 * See CoinGecko / Kraken / on-chain block data. Do not add non-halving events here.
 */
export const BTC_HALVINGS = [
  { date: '2012-11-28', block: 210_000, reward: '50 -> 25 BTC', source: 'verified' },
  { date: '2016-07-09', block: 420_000, reward: '25 -> 12.5 BTC', source: 'verified' },
  { date: '2020-05-11', block: 630_000, reward: '12.5 -> 6.25 BTC', source: 'verified' },
  { date: '2024-04-20', block: 840_000, reward: '6.25 -> 3.125 BTC', source: 'verified' }
];

// Projected but explicitly not verified.
export const BTC_HALVINGS_PROJECTED = [
  { date: '2028-04-17', block: 1_050_000, reward: '3.125 -> 1.5625 BTC', source: 'calculated', note: 'Projected from ~10-min block time; will drift with hashrate.' }
];

export function lastHalvingBefore(date) {
  const t = parseUtcDate(date)?.getTime();
  if (!Number.isFinite(t)) return null;
  let last = null;
  for (const h of BTC_HALVINGS) {
    const ht = parseUtcDate(h.date).getTime();
    if (ht <= t) last = h;
  }
  return last;
}

export function nextProjectedHalvingAfter(date) {
  const t = parseUtcDate(date)?.getTime();
  if (!Number.isFinite(t)) return null;
  const upcoming = [...BTC_HALVINGS, ...BTC_HALVINGS_PROJECTED].find((h) => parseUtcDate(h.date).getTime() > t);
  return upcoming || null;
}
