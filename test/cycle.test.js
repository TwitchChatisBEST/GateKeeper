import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  addUtcDays,
  alignByDate,
  assertDateRange,
  betaAgainst,
  BTC_HALVINGS,
  compareRanges,
  daysBetween,
  detectPivots,
  lastHalvingBefore,
  maxDrawdown,
  maxRunup,
  nearestCandle,
  normalizeReturns,
  parseUtcDate,
  pearsonCorrelation,
  percentChange,
  rangeStats,
  realizedVolatility,
  relativeStrengthScore,
  sliceByDate,
  toIsoDate
} from '../lib/cycleMath.js';
import { resolveCoingeckoId, resolveQuoteCurrency } from '../lib/assetMappings.js';

describe('UTC date math', () => {
  it('parses YYYY-MM-DD as UTC midnight', () => {
    const d = parseUtcDate('2018-09-12');
    assert.equal(d.toISOString(), '2018-09-12T00:00:00.000Z');
  });

  it('rejects malformed input', () => {
    assert.equal(parseUtcDate('not-a-date'), null);
    assert.equal(parseUtcDate(null), null);
    assert.equal(parseUtcDate(undefined), null);
  });

  it('V10.4/F-005: parseUtcDate strictly rejects impossible or non-canonical dates', () => {
    // Impossible calendar dates that would silently roll over in Date().
    assert.equal(parseUtcDate('2025-02-31'), null, 'Feb 31 must be rejected');
    assert.equal(parseUtcDate('2025-13-01'), null, 'Month 13 must be rejected');
    assert.equal(parseUtcDate('2025-00-10'), null, 'Month 0 must be rejected');
    assert.equal(parseUtcDate('2025-04-31'), null, 'Apr 31 must be rejected');
    // Trailing garbage / partial input.
    assert.equal(parseUtcDate('2025-01-01abc'), null);
    // Non-padded numeric fields must be rejected (strict YYYY-MM-DD only).
    assert.equal(parseUtcDate('2025-1-1'), null);
    assert.equal(parseUtcDate('25-01-01'), null);
    // Non-string / empty / non-plain-object inputs.
    assert.equal(parseUtcDate(''), null);
    assert.equal(parseUtcDate('   '), null);
    assert.equal(parseUtcDate({}), null);
    assert.equal(parseUtcDate([]), null);
    assert.equal(parseUtcDate(true), null);
    // Valid date still parses.
    assert.equal(parseUtcDate('2025-02-28').toISOString(), '2025-02-28T00:00:00.000Z');
    // Leap year day is valid; non-leap Feb 29 is not.
    assert.equal(parseUtcDate('2024-02-29').toISOString(), '2024-02-29T00:00:00.000Z');
    assert.equal(parseUtcDate('2023-02-29'), null);
  });

  it('V10.4/F-015: assertDateRange accepts good ranges and throws on bad ones', () => {
    const out = assertDateRange('2024-01-01', '2024-06-01', { label: 'test range' });
    assert.ok(out.start instanceof Date);
    assert.ok(out.end instanceof Date);
    assert.equal(out.start.toISOString().slice(0, 10), '2024-01-01');
    assert.equal(out.end.toISOString().slice(0, 10), '2024-06-01');

    // Reversed range must throw with a clear message.
    assert.throws(
      () => assertDateRange('2024-06-01', '2024-01-01', { label: 'A' }),
      /Reversed/i,
      'Reversed date range must throw'
    );
    // Invalid start.
    assert.throws(() => assertDateRange('2024-02-31', '2024-03-01'), /Invalid start date/i);
    // Invalid end.
    assert.throws(() => assertDateRange('2024-01-01', 'nope'), /Invalid end date/i);
    // Same-day range is allowed (start <= end).
    const same = assertDateRange('2024-01-01', '2024-01-01');
    assert.equal(same.start.getTime(), same.end.getTime());
  });

  it('toIsoDate handles Date and epoch inputs', () => {
    assert.equal(toIsoDate('2021-04-07T12:34:56Z'), '2021-04-07');
    assert.equal(toIsoDate(1_617_753_600_000), '2021-04-07');
  });

  it('calculates the trader test-case day intervals exactly', () => {
    assert.equal(daysBetween('2018-02-28', '2018-09-12'), 196);
    assert.equal(daysBetween('2018-09-12', '2021-04-07'), 938);
    assert.equal(daysBetween('2021-04-07', '2021-07-17'), 101);
    assert.equal(daysBetween('2021-07-17', '2021-08-18'), 32);
    assert.equal(daysBetween('2021-08-18', '2022-06-15'), 301);
    assert.equal(daysBetween('2022-06-15', '2025-01-08'), 938);
    assert.equal(daysBetween('2025-01-08', '2025-03-26'), 77);
    assert.equal(daysBetween('2025-03-26', '2025-08-06'), 133);
  });

  it('addUtcDays produces stable dates ignoring DST', () => {
    // 2020-03-08 is a US DST spring-forward day.
    assert.equal(toIsoDate(addUtcDays('2020-03-07', 1)), '2020-03-08');
    assert.equal(toIsoDate(addUtcDays('2020-03-07', 2)), '2020-03-09');
  });
});

describe('Return, drawdown, and volatility math', () => {
  it('percentChange handles zero and non-finite inputs', () => {
    assert.equal(percentChange(100, 150), 50);
    assert.equal(percentChange(100, 90), -10);
    assert.equal(percentChange(0, 100), null);
    assert.equal(percentChange(100, NaN), null);
  });

  it('normalizeReturns starts at 0 and produces correct percentages', () => {
    const candles = [
      { date: '2024-01-01', close: 100 },
      { date: '2024-01-02', close: 110 },
      { date: '2024-01-03', close: 90 }
    ];
    const out = normalizeReturns(candles);
    assert.equal(out[0].value, 0);
    assert.equal(out[1].value, 10);
    assert.equal(out[2].value, -10);
  });

  it('maxDrawdown finds the deepest peak-to-trough decline', () => {
    const candles = [
      { date: '2024-01-01', close: 100 },
      { date: '2024-01-02', close: 200 },
      { date: '2024-01-03', close: 150 },
      { date: '2024-01-04', close: 80 },
      { date: '2024-01-05', close: 300 }
    ];
    const dd = maxDrawdown(candles);
    assert.equal(dd.peakDate, '2024-01-02');
    assert.equal(dd.troughDate, '2024-01-04');
    assert.equal(Math.round(dd.drawdownPct), -60);
  });

  it('maxRunup finds the largest trough-to-peak rise', () => {
    const candles = [
      { date: '2024-01-01', close: 100 },
      { date: '2024-01-02', close: 50 },
      { date: '2024-01-03', close: 250 }
    ];
    const ru = maxRunup(candles);
    assert.equal(ru.troughDate, '2024-01-02');
    assert.equal(ru.peakDate, '2024-01-03');
    assert.equal(Math.round(ru.runupPct), 400);
  });

  it('realizedVolatility produces a positive annualized figure', () => {
    const candles = Array.from({ length: 60 }, (_, i) => ({
      date: `2024-01-${String((i % 28) + 1).padStart(2, '0')}`,
      close: 100 * (1 + Math.sin(i / 3) * 0.05)
    })).map((c, i) => ({ ...c, date: toIsoDate(new Date(Date.UTC(2024, 0, 1) + i * 86400000)) }));
    const vol = realizedVolatility(candles);
    assert.ok(vol > 0);
    assert.ok(vol < 500);
  });
});

describe('Nearest-candle lookup', () => {
  const candles = [
    { date: '2020-05-10', close: 8_700 },
    { date: '2020-05-11', close: 8_600 }, // halving day
    { date: '2020-05-12', close: 8_900 },
    { date: '2020-05-15', close: 9_100 }
  ];

  it('returns exact match when the date exists', () => {
    const n = nearestCandle(candles, '2020-05-11');
    assert.equal(n.candle.date, '2020-05-11');
    assert.equal(n.distanceDays, 0);
    assert.equal(n.exact, true);
  });

  it('falls back to the nearest candle when the exact date has no data', () => {
    const n = nearestCandle(candles, '2020-05-13');
    // 2020-05-12 is 1 day away, 2020-05-15 is 2 days away
    assert.equal(n.candle.date, '2020-05-12');
    assert.equal(n.exact, false);
  });

  it('handles empty series safely', () => {
    assert.equal(nearestCandle([], '2020-01-01'), null);
  });
});

describe('Correlation and beta', () => {
  it('pearsonCorrelation is ~1 for identical series and ~-1 for negated', () => {
    const xs = [0.01, -0.02, 0.03, 0.04, -0.01];
    const ys = xs.map((v) => v);
    const yn = xs.map((v) => -v);
    assert.ok(pearsonCorrelation(xs, ys) > 0.999);
    assert.ok(pearsonCorrelation(xs, yn) < -0.999);
  });

  it('betaAgainst returns 1.0 for identical price paths', () => {
    const c = Array.from({ length: 20 }, (_, i) => ({ date: toIsoDate(new Date(Date.UTC(2024, 0, 1) + i * 86400000)), close: 100 + i }));
    const b = betaAgainst(c, c);
    assert.ok(Math.abs(b - 1) < 1e-9);
  });

  it('alignByDate keeps only shared UTC dates', () => {
    const a = [{ date: '2024-01-01', close: 1 }, { date: '2024-01-02', close: 2 }];
    const b = [{ date: '2024-01-02', close: 20 }, { date: '2024-01-03', close: 30 }];
    const out = alignByDate(a, b);
    assert.equal(out.a.length, 1);
    assert.equal(out.a[0].date, '2024-01-02');
    assert.equal(out.b[0].close, 20);
  });
});

describe('Range slicing and compare', () => {
  const candles = Array.from({ length: 200 }, (_, i) => ({
    date: toIsoDate(new Date(Date.UTC(2024, 0, 1) + i * 86400000)),
    close: 100 + Math.sin(i / 5) * 30 + i * 0.5
  }));

  it('sliceByDate is UTC-inclusive', () => {
    const slice = sliceByDate(candles, '2024-01-10', '2024-01-20');
    assert.equal(slice[0].date, '2024-01-10');
    assert.equal(slice.at(-1).date, '2024-01-20');
  });

  it('compareRanges returns a similarity label and correlation', () => {
    const A = sliceByDate(candles, '2024-01-01', '2024-03-01');
    const B = sliceByDate(candles, '2024-04-01', '2024-06-01');
    const out = compareRanges(A, B);
    assert.ok(['Similar interval detected', 'Moderate structural similarity', 'Weak similarity', 'Visual similarity only', 'Diverging paths'].includes(out.similarity));
    assert.ok(Number.isFinite(out.correlation));
  });

  it('V10.4/F-009: compareRanges exposes BOTH path and return correlations plus a disclaimer', () => {
    const A = sliceByDate(candles, '2024-01-01', '2024-04-01');
    const B = sliceByDate(candles, '2024-04-01', '2024-07-01');
    const out = compareRanges(A, B);
    assert.ok(Object.prototype.hasOwnProperty.call(out, 'pricePathCorrelation'), 'must expose pricePathCorrelation');
    assert.ok(Object.prototype.hasOwnProperty.call(out, 'returnCorrelation'), 'must expose returnCorrelation');
    assert.ok(Object.prototype.hasOwnProperty.call(out, 'correlation'), 'legacy correlation alias must remain');
    // Legacy alias equals the price-path correlation.
    assert.equal(out.correlation, out.pricePathCorrelation);
    assert.ok(Number.isFinite(out.pricePathCorrelation));
    assert.ok(Number.isFinite(out.returnCorrelation));
    assert.ok(typeof out.disclaimer === 'string' && out.disclaimer.length > 0, 'must carry an anti-overclaim disclaimer');
  });

  it('compareRanges warns on insufficient data', () => {
    const A = candles.slice(0, 5);
    const B = candles.slice(20, 25);
    const out = compareRanges(A, B);
    assert.equal(out.similarity, 'Insufficient data');
  });
});

describe('Pivot detection', () => {
  it('detects clear zig-zag pivots and labels them low/high', () => {
    // Synthetic: rise 30%, fall 30%, rise 40%, gap-days spacing.
    const candles = [];
    let price = 100;
    for (let i = 0; i < 30; i++) { candles.push({ date: toIsoDate(new Date(Date.UTC(2024, 0, 1) + i * 86400000)), close: price }); price *= 1.01; }
    for (let i = 30; i < 60; i++) { candles.push({ date: toIsoDate(new Date(Date.UTC(2024, 0, 1) + i * 86400000)), close: price }); price *= 0.985; }
    for (let i = 60; i < 90; i++) { candles.push({ date: toIsoDate(new Date(Date.UTC(2024, 0, 1) + i * 86400000)), close: price }); price *= 1.012; }
    const pivots = detectPivots(candles, { minPct: 20, minGapDays: 10 });
    assert.ok(pivots.length >= 2);
    // First pivot should be a high (uptrend then reversal).
    assert.ok(pivots.some((p) => p.type === 'high'));
    assert.ok(pivots.some((p) => p.type === 'low'));
  });

  it('does not overfit small noise', () => {
    const candles = Array.from({ length: 40 }, (_, i) => ({
      date: toIsoDate(new Date(Date.UTC(2024, 0, 1) + i * 86400000)),
      close: 100 + Math.sin(i) * 0.5
    }));
    const pivots = detectPivots(candles, { minPct: 20, minGapDays: 14 });
    assert.equal(pivots.length, 0);
  });
});

describe('BTC halving anchors', () => {
  it('exposes exactly four verified halvings on the expected dates', () => {
    assert.equal(BTC_HALVINGS.length, 4);
    assert.deepEqual(BTC_HALVINGS.map((h) => h.date), ['2012-11-28', '2016-07-09', '2020-05-11', '2024-04-20']);
    for (const h of BTC_HALVINGS) assert.equal(h.source, 'verified');
  });

  it('lastHalvingBefore returns the correct anchor', () => {
    assert.equal(lastHalvingBefore('2024-04-19').date, '2020-05-11');
    assert.equal(lastHalvingBefore('2024-04-20').date, '2024-04-20');
    assert.equal(lastHalvingBefore('2025-06-01').date, '2024-04-20');
    assert.equal(lastHalvingBefore('2000-01-01'), null);
  });
});

describe('Asset mapping', () => {
  it('maps Kraken XBT and BTC to bitcoin with high confidence', () => {
    assert.equal(resolveCoingeckoId('XBT').id, 'bitcoin');
    assert.equal(resolveCoingeckoId('BTC').id, 'bitcoin');
    assert.equal(resolveCoingeckoId('XBT').confidence, 'high');
  });

  it('maps common majors', () => {
    assert.equal(resolveCoingeckoId('ETH').id, 'ethereum');
    assert.equal(resolveCoingeckoId('XRP').id, 'ripple');
    assert.equal(resolveCoingeckoId('SOL').id, 'solana');
    assert.equal(resolveCoingeckoId('ADA').id, 'cardano');
    assert.equal(resolveCoingeckoId('DOGE').id, 'dogecoin');
    assert.equal(resolveCoingeckoId('AVAX').id, 'avalanche-2');
    assert.equal(resolveCoingeckoId('DOT').id, 'polkadot');
    assert.equal(resolveCoingeckoId('LINK').id, 'chainlink');
  });

  it('returns low confidence for unknown symbols and includes a note', () => {
    const out = resolveCoingeckoId('ZZZUNKNOWN');
    assert.equal(out.confidence, 'low');
    assert.equal(out.id, null);
    assert.ok(out.note);
  });

  it('resolves quote currency preference', () => {
    assert.deepEqual(resolveQuoteCurrency('USD').vsCurrency, 'usd');
    assert.deepEqual(resolveQuoteCurrency('CAD').vsCurrency, 'cad');
    // V10.4/F-004: stablecoins are always routed through the USD proxy with an explicit note.
    for (const stable of ['USDT', 'USDC', 'DAI', 'PYUSD', 'TUSD', 'BUSD']) {
      const out = resolveQuoteCurrency(stable);
      assert.equal(out.vsCurrency, 'usd', `${stable} should proxy to USD`);
      assert.equal(out.normalizePct, false);
      assert.ok(out.note && /proxy/i.test(out.note), `${stable} must carry a proxy note`);
    }
    // Unknown fiat triggers percentage normalization
    const weird = resolveQuoteCurrency('ZZZ');
    assert.equal(weird.normalizePct, true);
  });
});

describe('rangeStats and relativeStrengthScore', () => {
  const candles = [
    { date: '2024-01-01', close: 100 },
    { date: '2024-01-02', close: 105 },
    { date: '2024-01-03', close: 110 },
    { date: '2024-01-04', close: 95 },
    { date: '2024-01-05', close: 130 }
  ];

  it('computes headline range stats', () => {
    const s = rangeStats(candles);
    assert.equal(s.startDate, '2024-01-01');
    assert.equal(s.endDate, '2024-01-05');
    assert.equal(s.daysElapsed, 4);
    assert.equal(s.startPrice, 100);
    assert.equal(s.endPrice, 130);
    assert.equal(Math.round(s.percentChange), 30);
    assert.equal(s.candleCount, 5);
    // deepest DD: 110 -> 95 = -13.6%
    assert.ok(s.maxDrawdownPct < -10 && s.maxDrawdownPct > -20);
  });

  it('relativeStrengthScore reflects excess return net of drawdown/volatility penalties', () => {
    const strong = { percentChange: 100, maxDrawdownPct: -20, realizedVolatilityPct: 50 };
    const btc =    { percentChange: 40,  maxDrawdownPct: -20, realizedVolatilityPct: 50 };
    const out = relativeStrengthScore(strong, btc);
    assert.ok(out.score > 0);
    assert.ok(out.formula.includes('score'));
  });
});
