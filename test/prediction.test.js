import test from 'node:test';
import assert from 'node:assert/strict';
import { backtestCandles, calculateIndicators, classifyRegime, confidenceBucket, createPredictionSnapshot, ema, identifySetupType, linearRegression, predictAt, rsi, STRATEGY_VERSION } from '../lib/prediction.js';

function syntheticCandles(length = 180, drift = 0.0015) {
  const candles = [];
  let close = 100;
  for (let index = 0; index < length; index += 1) {
    const wave = Math.sin(index / 8) * 0.35;
    const prev = close;
    close = Math.max(1, close * (1 + drift) + wave);
    const open = prev;
    const high = Math.max(open, close) + 0.8;
    const low = Math.min(open, close) - 0.8;
    candles.push({
      time: 1_700_000_000 + index * 3600,
      open,
      high,
      low,
      close,
      vwap: (open + close) / 2,
      volume: 10 + (index % 7),
      count: 20
    });
  }
  return candles;
}

test('ema seeds from the simple average and then smooths', () => {
  const result = ema([1, 2, 3, 4, 5], 3);
  assert.equal(result[0], null);
  assert.equal(result[1], null);
  assert.equal(result[2], 2);
  assert.equal(result[3], 3);
  assert.equal(result[4], 4);
});

test('rsi returns bounded oscillator values after warmup', () => {
  const values = Array.from({ length: 40 }, (_, index) => 100 + Math.sin(index / 3) * 2 + index * 0.1);
  const result = rsi(values, 14);
  const latest = result.at(-1);
  assert.equal(result.slice(0, 14).every((value) => value === null), true);
  assert.equal(Number.isFinite(latest), true);
  assert.equal(latest >= 0 && latest <= 100, true);
});

test('linear regression identifies a positive slope', () => {
  const trend = linearRegression([2, 4, 6, 8, 10]);
  assert.equal(Math.round(trend.slope * 100) / 100, 2);
  assert.equal(trend.r2 > 0.99, true);
});

test('prediction snapshot and backtest produce finite measured metrics on candle data', () => {
  const candles = syntheticCandles();
  const snapshot = createPredictionSnapshot(candles, { horizon: 1 });
  assert.equal(snapshot.indicatorsAvailable, true);
  assert.equal(Number.isFinite(snapshot.prediction.target), true);
  assert.match(snapshot.prediction.direction, /^(UP|DOWN)$/);
  assert.equal(snapshot.prediction.confidence >= 50, true);

  const backtest = backtestCandles(candles, { horizon: 1, maxSamples: 80 });
  assert.equal(backtest.samples > 30, true);
  assert.equal(backtest.hitRate >= 0 && backtest.hitRate <= 1, true);
  assert.equal(Number.isFinite(backtest.mae), true);
  assert.equal(Number.isFinite(backtest.rmse), true);
});

test('predictAt uses indicator context without looking ahead', () => {
  const candles = syntheticCandles(130);
  const indicators = calculateIndicators(candles);
  const first = predictAt(80, candles, indicators, { horizon: 1 });
  const second = predictAt(80, candles.slice(0, 81), calculateIndicators(candles.slice(0, 81)), { horizon: 1 });
  assert.equal(first.direction, second.direction);
  assert.equal(Math.round(first.target * 100), Math.round(second.target * 100));
});


test('confidenceBucket groups model confidence for historical calibration', () => {
  assert.equal(confidenceBucket(55).id, 'b50_57');
  assert.equal(confidenceBucket(62).id, 'b58_65');
  assert.equal(confidenceBucket(70).id, 'b66_73');
  assert.equal(confidenceBucket(80).id, 'b74_88');
});

test('backtest includes strategy version, calibration buckets, baselines, and costs', () => {
  const candles = syntheticCandles(220, 0.0008);
  const backtest = backtestCandles(candles, { horizon: 1, maxSamples: 90, feePct: 0.2, slippagePct: 0.05, spreadPct: 0.03 });
  assert.equal(backtest.strategyVersion, STRATEGY_VERSION);
  assert.equal(Math.round(backtest.costModel.roundTripCostPct * 100), 48);
  assert.equal(backtest.calibrationBuckets.length > 0, true);
  assert.equal(Number.isFinite(backtest.strategy.avgReturnPct), true);
  assert.equal(Number.isFinite(backtest.baselines.alwaysUp.avgReturnPct), true);
  assert.equal(Number.isFinite(backtest.baselines.buyHoldReturnPct), true);
});

test('prediction emits a structured educational trade plan', () => {
  const candles = syntheticCandles(180, 0.0012);
  const prediction = createPredictionSnapshot(candles, { horizon: 2 }).prediction;
  assert.equal(prediction.strategyVersion, STRATEGY_VERSION);
  assert.match(prediction.tradePlan.state, /^(SETUP_FORMING|NO_TRADE|WAIT|CONFIRMED|INVALIDATED|EXPIRED)$/);
  assert.match(prediction.tradePlan.side, /^(LONG|SHORT|NONE)$/);
  assert.equal(typeof prediction.tradePlan.note, 'string');
  assert.equal(Array.isArray(prediction.tradePlan.tradeStateMachine), true);
  assert.equal(typeof prediction.tradePlan.setupType, 'string');
  assert.equal(typeof prediction.tradePlan.qualityLevel, 'string');
});

test('prediction classifies regime and named setup types from closed candles', () => {
  const candles = syntheticCandles(180, 0.001);
  const indicators = calculateIndicators(candles);
  const regime = classifyRegime(candles, candles.length - 1, indicators);
  const setup = identifySetupType(candles.length - 1, candles, indicators);
  assert.equal(typeof regime.label, 'string');
  assert.equal(typeof setup.name, 'string');
  assert.match(setup.side, /^(LONG|SHORT|NONE)$/);
});

test('backtest includes setup stats, outcome log, and additional baselines', () => {
  const candles = syntheticCandles(240, 0.0005);
  const backtest = backtestCandles(candles, { horizon: 1, maxSamples: 100 });
  assert.equal(Array.isArray(backtest.setupStats), true);
  assert.equal(Array.isArray(backtest.outcomeLog), true);
  assert.equal(Number.isFinite(backtest.baselines.emaCross.avgReturnPct), true);
  assert.equal(Number.isFinite(backtest.baselines.random.avgReturnPct), true);
});
