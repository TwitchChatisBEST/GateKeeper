import test from 'node:test';
import assert from 'node:assert/strict';
import { backtestCandles, wilsonLowerBound } from '../lib/prediction.js';
import { applyStrictTradePlan } from '../server.js';

function syntheticCandles(length = 260, drift = 0.0008) {
  const candles = [];
  let close = 100;
  for (let index = 0; index < length; index += 1) {
    const wave = Math.sin(index / 8) * 0.35;
    const prev = close;
    close = Math.max(1, close * (1 + drift) + wave);
    candles.push({
      time: 1_700_000_000 + index * 3600,
      open: prev,
      high: Math.max(prev, close) + 0.8,
      low: Math.min(prev, close) - 0.8,
      close,
      vwap: (prev + close) / 2,
      volume: 10 + (index % 7),
      count: 20
    });
  }
  return candles;
}

function passingFixture() {
  const setupStats = {
    id: 'support_bounce_long',
    name: 'Support Bounce Long',
    samples: 120,
    hitRate: 0.7,
    avgReturnAfterCostsPct: 0.4,
    profitFactor: 1.6,
    splitHalves: {
      first: { trades: 60, avgReturnPct: 0.35, profitFactor: 1.5 },
      second: { trades: 60, avgReturnPct: 0.45, profitFactor: 1.7 }
    }
  };
  const prediction = {
    horizon: 1,
    tradePlan: {
      state: 'SETUP_FORMING',
      side: 'LONG',
      setupTypeId: 'support_bounce_long',
      setupType: 'Support Bounce Long',
      markerLabel: 'BUY - Support bounce',
      rewardRisk: 2.1,
      regime: { id: 'uptrend', trend: 'UP' },
      whyThisCouldFail: []
    }
  };
  const backtest = { setupStats: [setupStats], baselineUpRate: 0.5, baselineDownRate: 0.5, strategy: { avgReturnPct: 0.4, profitFactor: 1.6 } };
  const market = { closedCandles: [{ close: 100 }], closedCandleStatus: 'latest_kraken_candle_omitted_from_signals_as_forming' };
  const liquidity = { ok: true, spreadPct: 0.02 };
  const freshness = { freshDataOk: true };
  return { prediction, backtest, market, liquidity, freshness };
}

test('wilsonLowerBound is a sane one-sided binomial lower bound', () => {
  const bound = wilsonLowerBound(60, 100);
  assert.equal(bound !== null && bound < 0.6, true, 'lower bound must sit below the point estimate');
  assert.equal(bound > 0.5 && bound < 0.55, true, `expected roughly 0.52, got ${bound}`);
  assert.equal(wilsonLowerBound(0, 0), null);
  assert.equal(wilsonLowerBound(10, 10) <= 1, true);
  assert.equal(wilsonLowerBound(0, 50) >= 0, true);
});

test('setup stats expose chronological split halves that add up to the sample count', () => {
  const backtest = backtestCandles(syntheticCandles(), { horizon: 1, maxSamples: 160 });
  assert.equal(backtest.setupStats.length > 0, true);
  for (const row of backtest.setupStats) {
    assert.equal(typeof row.splitHalves, 'object');
    assert.equal(row.splitHalves.first.trades + row.splitHalves.second.trades, row.samples);
  }
});

test('strict gates confirm only a fully evidenced setup fixture', () => {
  const { prediction, backtest, market, liquidity, freshness } = passingFixture();
  const result = applyStrictTradePlan(prediction, backtest, null, market, [], liquidity, freshness);
  assert.equal(result.tradePlan.state, 'CONFIRMED');
  assert.equal(result.tradePlan.gates.every((gate) => gate.passed), true);
  assert.equal(Number.isFinite(result.tradePlan.hitRateLowerBound), true);
});

test('regression: a setup with no history of its own cannot pass on borrowed calibration or whole-strategy stats', () => {
  const { prediction, backtest, market, liquidity, freshness } = passingFixture();
  backtest.setupStats = []; // this setup has zero samples of its own
  const richCalibration = { samples: 200, hitRate: 0.72 }; // old code borrowed these
  const result = applyStrictTradePlan(prediction, backtest, richCalibration, market, [], liquidity, freshness);
  assert.notEqual(result.tradePlan.state, 'CONFIRMED');
  const sampleGate = result.tradePlan.gates.find((gate) => gate.id === 'similar_samples');
  const pfGate = result.tradePlan.gates.find((gate) => gate.id === 'profit_factor');
  assert.equal(sampleGate.passed, false);
  assert.equal(pfGate.passed, false);
  assert.equal(result.tradePlan.sampleCount, 0);
});

test('an edge that exists only in one half of the samples is blocked by the consistency gate', () => {
  const { prediction, backtest, market, liquidity, freshness } = passingFixture();
  backtest.setupStats[0].splitHalves.second = { trades: 60, avgReturnPct: -0.15, profitFactor: 0.8 };
  const result = applyStrictTradePlan(prediction, backtest, null, market, [], liquidity, freshness);
  assert.notEqual(result.tradePlan.state, 'CONFIRMED');
  const gate = result.tradePlan.gates.find((item) => item.id === 'split_half_consistency');
  assert.equal(gate.passed, false);
});

test('a thin hit-rate edge inside sampling noise is blocked by the Wilson significance gate', () => {
  const { prediction, backtest, market, liquidity, freshness } = passingFixture();
  // 0.585 vs 0.50 baseline clears the raw +8pp rule but its 95% lower bound
  // on 120 effective samples (~0.51 raw, ~0.44 at horizon 3) does not clear noise reliably.
  backtest.setupStats[0].hitRate = 0.585;
  prediction.horizon = 3; // overlapping returns shrink the effective sample size to 40
  const result = applyStrictTradePlan(prediction, backtest, null, market, [], liquidity, freshness);
  const rawGate = result.tradePlan.gates.find((item) => item.id === 'hit_rate_vs_baseline');
  const sigGate = result.tradePlan.gates.find((item) => item.id === 'hit_rate_significance');
  assert.equal(rawGate.passed, true, 'raw 8pp rule alone would have let this through');
  assert.equal(sigGate.passed, false, 'significance gate must catch the noisy edge');
  assert.equal(sigGate.effectiveSamples, 40);
  assert.notEqual(result.tradePlan.state, 'CONFIRMED');
});

test('short-side plans carry the spot execution note', () => {
  const { prediction, backtest, market, liquidity, freshness } = passingFixture();
  prediction.tradePlan.side = 'SHORT';
  const result = applyStrictTradePlan(prediction, backtest, null, market, [], liquidity, freshness);
  assert.match(result.tradePlan.executionNote, /margin shorting/);
});
