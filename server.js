import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import { backtestCandles, confidenceBucket, createPredictionSnapshot, SUPPORTED_INTERVALS, wilsonLowerBound } from './lib/prediction.js';
import { getDailyHistory, cycleCacheStats } from './lib/cycleData.js';
import {
  BTC_HALVINGS,
  BTC_HALVINGS_PROJECTED,
  alignByDate,
  assertDateRange,
  betaAgainst,
  compareRanges,
  daysBetween,
  detectPivots,
  lastHalvingBefore,
  maxDrawdown,
  nearestCandle,
  nextProjectedHalvingAfter,
  normalizeReturns,
  parseUtcDate,
  pearsonCorrelation,
  percentChange,
  rangeStats,
  relativeStrengthScore,
  sliceByDate,
  toIsoDate,
  dailyReturns
} from './lib/cycleMath.js';
import { resolveQuoteCurrency } from './lib/assetMappings.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const PORT = process.env.PORT || 3000;
const KRAKEN_REST = 'https://api.kraken.com/0/public';
const CACHE_TTL_MS = 60_000;
const MAX_CACHE_ENTRIES = 300;
const cache = new Map();

app.use(express.static(path.join(__dirname, 'public')));

function cacheKey(url) {
  return url.toString();
}

function setCache(key, data) {
  if (cache.size >= MAX_CACHE_ENTRIES && !cache.has(key)) {
    const oldestKey = cache.keys().next().value;
    if (oldestKey) cache.delete(oldestKey);
  }
  cache.set(key, { timestamp: Date.now(), data });
}

function parseIntegerParam(value, fallback, min, max) {
  const number = Number(value);
  if (!Number.isFinite(number)) return fallback;
  return Math.min(max, Math.max(min, Math.trunc(number)));
}

function parseInterval(value, fallback = 60) {
  const interval = parseIntegerParam(value, fallback, 1, 21600);
  return SUPPORTED_INTERVALS.has(interval) ? interval : null;
}

function ohlcCacheTtl(interval) {
  // Keep protection against repeated refreshes without letting daily/weekly crypto data stay stale for hours.
  if (interval <= 5) return 10_000;
  if (interval <= 60) return 20_000;
  if (interval <= 240) return 45_000;
  return 60_000;
}

function normalizeOhlcRows(rows = []) {
  return rows
    .map((row) => ({
      time: Number(row[0]),
      open: Number(row[1]),
      high: Number(row[2]),
      low: Number(row[3]),
      close: Number(row[4]),
      vwap: Number(row[5]),
      volume: Number(row[6]),
      count: Number(row[7])
    }))
    .filter((candle) => (
      Number.isFinite(candle.time) &&
      Number.isFinite(candle.open) &&
      Number.isFinite(candle.high) &&
      Number.isFinite(candle.low) &&
      Number.isFinite(candle.close) &&
      Number.isFinite(candle.volume) &&
      candle.high >= candle.low &&
      candle.open > 0 &&
      candle.close > 0
    ))
    .sort((a, b) => a.time - b.time)
    .filter((candle, index, candles) => index === 0 || candle.time !== candles[index - 1].time);
}

async function krakenGet(endpoint, params = {}, ttl = CACHE_TTL_MS) {
  const url = new URL(`${KRAKEN_REST}/${endpoint}`);
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== null && value !== '') {
      url.searchParams.set(key, String(value));
    }
  }

  const key = cacheKey(url);
  const cached = cache.get(key);
  if (cached && Date.now() - cached.timestamp < ttl) return cached.data;

  const response = await fetch(url, {
    headers: {
      'User-Agent': 'twitchs-trading-tracker/1.7 read-only local app'
    }
  });

  if (!response.ok) {
    throw new Error(`Kraken HTTP ${response.status}: ${response.statusText}`);
  }

  const json = await response.json();
  if (Array.isArray(json.error) && json.error.length > 0) {
    throw new Error(json.error.join(', '));
  }

  setCache(key, json.result);
  return json.result;
}

function cleanAssetSymbol(symbol = '') {
  return String(symbol)
    .replace(/^XXBT$/, 'BTC')
    .replace(/^XBT$/, 'BTC')
    .replace(/^XETH$/, 'ETH')
    .replace(/^ZEUR$/, 'EUR')
    .replace(/^ZUSD$/, 'USD')
    .replace(/^ZCAD$/, 'CAD')
    .replace(/^ZGBP$/, 'GBP')
    .replace(/^ZJPY$/, 'JPY')
    .replace(/^ZAUD$/, 'AUD')
    .replace(/^ZCHF$/, 'CHF')
    .replace(/^X/, '')
    .replace(/^Z/, '');
}

function normalizeWsName(wsname = '') {
  return wsname
    .replace(/^XBT\//, 'BTC/')
    .replace('/XBT', '/BTC')
    .split('/')
    .map(cleanAssetSymbol)
    .join('/');
}

function quoteFromPair(pair) {
  if (pair.wsname?.includes('/')) return normalizeWsName(pair.wsname).split('/')[1];
  return cleanAssetSymbol(pair.quote || '');
}

function normalizePair(id, pair) {
  const rawWsname = pair.wsname || '';
  const wsname = rawWsname || pair.altname || id;
  const base = cleanAssetSymbol(pair.base || '');
  const quoteName = cleanAssetSymbol(pair.quote || quoteFromPair(pair) || '');
  const displayName = normalizeWsName(
    rawWsname.includes('/') ? rawWsname :
      base && quoteName ? `${base}/${quoteName}` :
        String(id).includes('/') ? id : wsname
  );
  return {
    id,
    altname: pair.altname,
    wsname,
    displayName,
    base,
    quote: cleanAssetSymbol(pair.quote),
    quoteName,
    pairDecimals: pair.pair_decimals,
    lotDecimals: pair.lot_decimals,
    orderMin: pair.ordermin
  };
}

async function getNormalizedPairs(ttl = 5 * 60_000) {
  const result = await krakenGet('AssetPairs', { info: 'info', assetVersion: 1 }, ttl);
  return Object.entries(result)
    .map(([id, pair]) => normalizePair(id, pair))
    .filter((pair) => pair.displayName && pair.displayName.includes('/'));
}

async function getOhlcCandles(pair, interval) {
  const result = await krakenGet('OHLC', { pair, interval }, ohlcCacheTtl(interval));
  const resultKey = Object.keys(result).find((key) => key !== 'last');
  const candles = normalizeOhlcRows(resultKey ? result[resultKey] : []);
  const closedCandles = candles.length > 1 ? candles.slice(0, -1) : candles;
  const formingCandle = candles.length > 1 ? candles.at(-1) : null;
  return { pair: resultKey || pair, last: result.last, candles, closedCandles, formingCandle, closedCandleStatus: formingCandle ? 'latest_kraken_candle_omitted_from_signals_as_forming' : 'no_forming_candle_detected' };
}

function higherTimeframeIntervals(interval) {
  if (interval <= 5) return [15, 60];
  if (interval <= 15) return [60, 240];
  if (interval <= 60) return [240, 1440];
  if (interval <= 240) return [1440];
  return [];
}

async function getHigherTimeframeContext(pair, interval, horizon) {
  const intervals = higherTimeframeIntervals(interval);
  const results = await Promise.allSettled(intervals.map(async (higherInterval) => {
    const market = await getOhlcCandles(pair, higherInterval);
    const snapshot = createPredictionSnapshot(market.closedCandles || market.candles, { horizon });
    return {
      interval: higherInterval,
      candles: (market.closedCandles || market.candles).length,
      closedCandleStatus: market.closedCandleStatus,
      regime: snapshot.prediction?.regime || null,
      side: snapshot.prediction?.tradePlan?.side || 'NONE',
      state: snapshot.prediction?.tradePlan?.state || 'WAIT',
      confidence: snapshot.prediction?.confidence || null
    };
  }));
  return results.map((result, index) => result.status === 'fulfilled'
    ? result.value
    : { interval: intervals[index], error: result.reason?.message || 'Higher timeframe unavailable' });
}

async function getLiquiditySnapshot(pair, displayPair = '') {
  const [tickerResult, depthResult] = await Promise.allSettled([
    krakenGet('Ticker', { pair }, 10_000),
    krakenGet('Depth', { pair, count: 25 }, 5_000)
  ]);

  const tickerPayload = tickerResult.status === 'fulfilled' ? tickerResult.value : null;
  const tickerKey = tickerPayload ? Object.keys(tickerPayload)[0] : null;
  const ticker = tickerKey ? tickerPayload[tickerKey] : null;
  const ask = Number(ticker?.a?.[0]);
  const bid = Number(ticker?.b?.[0]);
  const last = Number(ticker?.c?.[0]);
  const mid = Number.isFinite(ask) && Number.isFinite(bid) ? (ask + bid) / 2 : last;
  const spreadPct = Number.isFinite(ask) && Number.isFinite(bid) && mid > 0 ? ((ask - bid) / mid) * 100 : null;

  const depthPayload = depthResult.status === 'fulfilled' ? depthResult.value : null;
  const depthKey = depthPayload ? Object.keys(depthPayload)[0] : null;
  const book = depthKey ? depthPayload[depthKey] : null;
  const bids = (book?.bids || []).map((row) => ({ price: Number(row[0]), volume: Number(row[1]) })).filter((row) => Number.isFinite(row.price) && Number.isFinite(row.volume));
  const asks = (book?.asks || []).map((row) => ({ price: Number(row[0]), volume: Number(row[1]) })).filter((row) => Number.isFinite(row.price) && Number.isFinite(row.volume));
  const bidNotional1Pct = mid ? bids.filter((row) => row.price >= mid * 0.99).reduce((sum, row) => sum + row.price * row.volume, 0) : null;
  const askNotional1Pct = mid ? asks.filter((row) => row.price <= mid * 1.01).reduce((sum, row) => sum + row.price * row.volume, 0) : null;
  const quote = displayPair.includes('/') ? displayPair.split('/')[1] : '';
  const majorPair = /^(BTC|XBT|ETH)\/(USD|CAD|EUR|GBP|USDT)$/i.test(displayPair);
  const maxSpreadPct = majorPair ? 0.25 : 0.5;
  const minDepthNotional = majorPair ? 25_000 : 5_000;
  const depthOk = Number.isFinite(bidNotional1Pct) && Number.isFinite(askNotional1Pct) && Math.min(bidNotional1Pct, askNotional1Pct) >= minDepthNotional;
  const spreadOk = Number.isFinite(spreadPct) && spreadPct <= maxSpreadPct;

  return {
    ok: Boolean(spreadOk && depthOk),
    pair: tickerKey || depthKey || pair,
    quote,
    spreadPct,
    maxSpreadPct,
    bidNotional1Pct,
    askNotional1Pct,
    minDepthNotional,
    spreadOk,
    depthOk,
    errors: [tickerResult, depthResult].filter((result) => result.status === 'rejected').map((result) => result.reason?.message || 'liquidity fetch failed')
  };
}

function blocksHigherTimeframe(side, contexts = []) {
  return contexts.some((context) => {
    if (context.error || !context.regime) return false;
    return (side === 'LONG' && context.regime.trend === 'DOWN') || (side === 'SHORT' && context.regime.trend === 'UP');
  });
}

function applyStrictTradePlan(prediction, backtest, calibration, market, contexts, liquidity, freshness = {}) {
  if (!prediction?.tradePlan) return prediction;
  const plan = prediction.tradePlan;
  const setupStats = (backtest.setupStats || []).find((row) => row.id === plan.setupTypeId) || null;
  // Gate inputs must come from THIS setup's own history only. Falling back to
  // confidence-bucket calibration or whole-strategy stats let a setup with no
  // history of its own pass the "similar samples" and edge gates on borrowed
  // numbers, which contradicts what the gates claim to verify.
  const sampleCount = setupStats?.samples || 0;
  const hitRate = setupStats?.hitRate ?? null;
  const baseline = plan.side === 'SHORT' ? backtest.baselineDownRate : backtest.baselineUpRate;
  const avgReturn = setupStats?.avgReturnAfterCostsPct ?? null;
  const profitFactor = setupStats?.profitFactor ?? null;
  // Horizon-candle returns overlap when horizon > 1, so consecutive samples are
  // not independent. Shrink the effective sample size before testing significance.
  const horizon = Math.max(1, Number(prediction.horizon) || 1);
  const effectiveSamples = Math.max(1, Math.floor(sampleCount / horizon));
  const hitRateLowerBound = Number.isFinite(hitRate)
    ? wilsonLowerBound(hitRate * effectiveSamples, effectiveSamples)
    : null;
  const halves = setupStats?.splitHalves || null;
  const halfHoldsUp = (half) => Boolean(
    half &&
    Number.isFinite(half.trades) && half.trades >= 25 &&
    Number.isFinite(half.avgReturnPct) && half.avgReturnPct > 0 &&
    half.profitFactor !== null && half.profitFactor >= 1.1
  );
  const htfBlocked = blocksHigherTimeframe(plan.side, contexts);
  const closedCandleOk = Boolean((market.closedCandles || []).length && market.closedCandleStatus);
  const freshDataOk = Boolean(freshness?.freshDataOk);
  const setupRecognized = Boolean(plan.setupTypeId && plan.setupTypeId !== 'chop_no_trade' && plan.side !== 'NONE');
  const gates = [
    { id: 'closed_candle', label: 'Closed candle only', passed: closedCandleOk, detail: market.closedCandleStatus },
    { id: 'fresh_data', label: 'Fresh Kraken data within 3 candles', passed: freshDataOk, value: freshness },
    { id: 'named_setup', label: 'Named setup type', passed: setupRecognized, detail: plan.setupType },
    { id: 'similar_samples', label: 'At least 80 similar samples', passed: sampleCount >= 80, value: sampleCount },
    { id: 'profit_factor', label: 'Profit factor after costs >= 1.30', passed: Number.isFinite(profitFactor) && profitFactor >= 1.3, value: profitFactor },
    { id: 'avg_return', label: 'Average return after costs positive', passed: Number.isFinite(avgReturn) && avgReturn > 0, value: avgReturn },
    { id: 'hit_rate_vs_baseline', label: 'Hit rate at least 8pp above baseline', passed: Number.isFinite(hitRate) && Number.isFinite(baseline) && hitRate >= baseline + 0.08, value: hitRate, baseline },
    { id: 'hit_rate_significance', label: 'Hit-rate edge clears sampling noise (Wilson 95% lower bound above baseline)', passed: Number.isFinite(hitRateLowerBound) && Number.isFinite(baseline) && hitRateLowerBound >= baseline, value: hitRateLowerBound, baseline, effectiveSamples },
    { id: 'split_half_consistency', label: 'Edge holds in both older and newer halves of samples', passed: halfHoldsUp(halves?.first) && halfHoldsUp(halves?.second), value: halves },
    { id: 'reward_risk', label: 'Reward/risk >= 1.8', passed: Number.isFinite(plan.rewardRisk) && plan.rewardRisk >= 1.8, value: plan.rewardRisk },
    { id: 'liquidity', label: 'Spread/liquidity acceptable', passed: Boolean(liquidity?.ok), value: liquidity },
    { id: 'higher_timeframe', label: 'Higher timeframe not strongly against signal', passed: !htfBlocked, value: contexts },
    { id: 'regime', label: 'Regime permits this setup', passed: !['low_volume', 'high_volatility'].includes(plan.regime?.id), value: plan.regime }
  ];
  const failed = gates.filter((gate) => !gate.passed);
  const allPassed = setupRecognized && failed.length === 0;
  const qualityLevel = allPassed
    ? (sampleCount >= 120 && Number.isFinite(profitFactor) && profitFactor >= 1.5 ? 'A+' : 'A')
    : setupRecognized ? (plan.state === 'SETUP_FORMING' && failed.length <= 3 ? 'Watch' : 'Blocked') : 'Blocked';
  const state = allPassed ? 'CONFIRMED' : setupRecognized ? (plan.state === 'SETUP_FORMING' && failed.length <= 3 ? 'SETUP_FORMING' : 'NO_TRADE') : 'WAIT';
  const markerLabel = state === 'CONFIRMED'
    ? plan.markerLabel
    : state === 'SETUP_FORMING'
      ? 'WATCH - Needs confirm'
      : failed.some((gate) => gate.id === 'liquidity' || gate.id === 'regime' || gate.id === 'higher_timeframe')
        ? 'BLOCKED - Risk gate'
        : 'NO TRADE - No edge';

  return {
    ...prediction,
    tradePlan: {
      ...plan,
      state,
      markerLabel,
      qualityLevel,
      gates,
      blocker: failed.length ? failed.map((gate) => gate.label).join('; ') : null,
      setupStats: setupStats ? { ...setupStats } : null,
      calibration: calibration ? { ...calibration } : null,
      sampleCount,
      historicalHitRate: hitRate,
      hitRateLowerBound,
      effectiveSamples,
      avgReturnAfterCostsPct: avgReturn,
      profitFactor,
      baselineHitRate: baseline,
      higherTimeframes: contexts,
      liquidity,
      executionFreshness: freshness,
      executionNote: plan.side === 'SHORT'
        ? 'Short-side historical returns assume margin shorting. On plain spot Kraken, treat SELL/EXIT as exit or stand-aside guidance for coins you already hold, not as capturable downside profit.'
        : null,
      whyThisCouldFail: [
        ...(plan.whyThisCouldFail || []),
        ...failed.slice(0, 4).map((gate) => `${gate.label} failed.`)
      ]
    }
  };
}

app.get('/api/status', async (_req, res) => {
  try {
    const result = await krakenGet('SystemStatus', {}, 20_000);
    res.json({ ok: true, result });
  } catch (error) {
    res.status(502).json({ ok: false, error: error.message });
  }
});

app.get('/api/pairs', async (req, res) => {
  try {
    const quote = String(req.query.quote || '').toUpperCase();
    const pairs = (await getNormalizedPairs())
      .filter((pair) => !quote || pair.displayName.endsWith(`/${quote}`))
      .sort((a, b) => a.displayName.localeCompare(b.displayName));

    res.json({ ok: true, pairs });
  } catch (error) {
    res.status(502).json({ ok: false, error: error.message });
  }
});

app.get('/api/fx-rate', async (req, res) => {
  try {
    const from = cleanAssetSymbol(String(req.query.from || '').toUpperCase());
    const to = cleanAssetSymbol(String(req.query.to || '').toUpperCase());
    if (!from || !to) return res.status(400).json({ ok: false, error: 'Missing from/to currency.' });
    if (from === to) return res.json({ ok: true, from, to, rate: 1, sourcePair: `${from}/${to}` });

    const pairs = await getNormalizedPairs();
    const direct = pairs.find((pair) => pair.displayName === `${from}/${to}`);
    const inverse = pairs.find((pair) => pair.displayName === `${to}/${from}`);
    const selected = direct || inverse;

    if (!selected) {
      return res.json({ ok: true, from, to, rate: null, sourcePair: null, note: `No direct ${from}/${to} or ${to}/${from} Kraken market found.` });
    }

    const result = await krakenGet('Ticker', { pair: selected.id }, 15_000);
    const resultKey = Object.keys(result)[0];
    const ticker = result[resultKey];
    const last = Number(ticker.c?.[0]);
    if (!Number.isFinite(last) || last <= 0) {
      return res.json({ ok: true, from, to, rate: null, sourcePair: selected.displayName, note: 'Ticker returned no usable price.' });
    }

    const rate = direct ? last : 1 / last;
    res.json({ ok: true, from, to, rate, sourcePair: selected.displayName, inverted: Boolean(inverse && !direct) });
  } catch (error) {
    res.status(502).json({ ok: false, error: error.message });
  }
});

app.get('/api/ohlc', async (req, res) => {
  try {
    const pair = String(req.query.pair || '').trim();
    const interval = parseInterval(req.query.interval || 60);
    if (!pair) return res.status(400).json({ ok: false, error: 'Missing pair parameter.' });
    if (!interval) return res.status(400).json({ ok: false, error: 'Unsupported interval.' });

    const result = await getOhlcCandles(pair, interval);
    res.json({ ok: true, ...result });
  } catch (error) {
    res.status(502).json({ ok: false, error: error.message });
  }
});

app.get('/api/prediction', async (req, res) => {
  try {
    const pair = String(req.query.pair || '').trim();
    const interval = parseInterval(req.query.interval || 60);
    const horizon = parseIntegerParam(req.query.horizon || 1, 1, 1, 24);
    const maxSamples = parseIntegerParam(req.query.maxSamples || 240, 240, 30, 1000);
    const feePct = Number.isFinite(Number(req.query.feePct)) ? Number(req.query.feePct) : 0.26;
    const userSpreadPct = Number.isFinite(Number(req.query.spreadPct)) ? Number(req.query.spreadPct) : null;
    const slippagePct = Number.isFinite(Number(req.query.slippagePct)) ? Number(req.query.slippagePct) : 0.05;
    if (!pair) return res.status(400).json({ ok: false, error: 'Missing pair parameter.' });
    if (!interval) return res.status(400).json({ ok: false, error: 'Unsupported interval.' });

    const market = await getOhlcCandles(pair, interval);
    const signalCandles = market.closedCandles || market.candles;
    const dataAgeSeconds = signalCandles.at(-1)?.time ? Math.max(0, Math.round(Date.now() / 1000 - signalCandles.at(-1).time)) : null;
    // "3 selected candles" must mean 3 candles on every timeframe. The old
    // Math.max(1800, ...) floor silently allowed 30 stale candles on a 1m chart.
    const maxAllowedDataAgeSeconds = Math.max(interval * 60 * 3, 300);
    const freshness = {
      dataAgeSeconds,
      maxAllowedDataAgeSeconds,
      freshDataOk: Number.isFinite(dataAgeSeconds) && dataAgeSeconds <= maxAllowedDataAgeSeconds,
      rule: 'closed candle must be no older than 3 selected candles (minimum 5 minutes)'
    };
    const snapshot = createPredictionSnapshot(signalCandles, { horizon });
    const displayPair = (await getNormalizedPairs().catch(() => [])).find((item) => item.id === pair)?.displayName || pair;
    const [higherTimeframes, liquidity] = await Promise.all([
      getHigherTimeframeContext(pair, interval, horizon).catch((error) => [{ error: error.message }]),
      getLiquiditySnapshot(pair, displayPair).catch((error) => ({ ok: false, errors: [error.message] }))
    ]);
    // Cost realism: unless the caller pins a spread, charge the live measured
    // spread instead of the old optimistic default of zero.
    const liveSpreadPct = Number.isFinite(liquidity?.spreadPct) ? liquidity.spreadPct : null;
    const spreadPct = userSpreadPct ?? liveSpreadPct ?? 0;
    const spreadSource = userSpreadPct !== null ? 'user_provided' : liveSpreadPct !== null ? 'live_kraken_order_book' : 'unavailable_default_zero';
    const backtest = backtestCandles(signalCandles, { horizon, maxSamples, feePct, spreadPct, slippagePct, spreadSource });
    const prediction = snapshot.prediction ? { ...snapshot.prediction } : null;
    if (prediction) {
      const bucket = confidenceBucket(prediction.confidence);
      const calibration = backtest.calibrationBuckets.find((item) => item.id === bucket.id) || null;
      prediction.calibration = calibration;
      Object.assign(prediction, applyStrictTradePlan(prediction, backtest, calibration, market, higherTimeframes, liquidity, freshness));
    }
    res.json({ ok: true, pair: market.pair, interval, horizon, candles: market.candles.length, closedCandles: signalCandles.length, formingCandleTime: market.formingCandle?.time || null, closedCandleStatus: market.closedCandleStatus, dataAgeSeconds, maxAllowedDataAgeSeconds, freshness, higherTimeframes, liquidity, prediction, backtest });
  } catch (error) {
    res.status(502).json({ ok: false, error: error.message });
  }
});

app.get('/api/ticker', async (req, res) => {
  try {
    const pair = String(req.query.pair || '').trim();
    if (!pair) return res.status(400).json({ ok: false, error: 'Missing pair parameter.' });
    const result = await krakenGet('Ticker', { pair }, 10_000);
    const resultKey = Object.keys(result)[0];
    const ticker = result[resultKey];
    res.json({
      ok: true,
      pair: resultKey,
      ticker: {
        ask: Number(ticker.a?.[0]),
        bid: Number(ticker.b?.[0]),
        last: Number(ticker.c?.[0]),
        volumeToday: Number(ticker.v?.[0]),
        volume24h: Number(ticker.v?.[1]),
        vwapToday: Number(ticker.p?.[0]),
        vwap24h: Number(ticker.p?.[1]),
        tradesToday: Number(ticker.t?.[0]),
        trades24h: Number(ticker.t?.[1]),
        lowToday: Number(ticker.l?.[0]),
        low24h: Number(ticker.l?.[1]),
        highToday: Number(ticker.h?.[0]),
        high24h: Number(ticker.h?.[1]),
        openToday: Number(ticker.o)
      }
    });
  } catch (error) {
    res.status(502).json({ ok: false, error: error.message });
  }
});

app.get('/api/depth', async (req, res) => {
  try {
    const pair = String(req.query.pair || '').trim();
    const count = parseIntegerParam(req.query.count || 25, 25, 10, 100);
    if (!pair) return res.status(400).json({ ok: false, error: 'Missing pair parameter.' });

    const result = await krakenGet('Depth', { pair, count }, 5_000);
    const resultKey = Object.keys(result)[0];
    const book = result[resultKey] || { asks: [], bids: [] };
    const normalizeSide = (rows = []) => rows.map((row) => ({
      price: Number(row[0]),
      volume: Number(row[1]),
      time: Number(row[2])
    })).filter((row) => Number.isFinite(row.price) && Number.isFinite(row.volume));

    res.json({
      ok: true,
      pair: resultKey || pair,
      depth: {
        asks: normalizeSide(book.asks),
        bids: normalizeSide(book.bids)
      }
    });
  } catch (error) {
    res.status(502).json({ ok: false, error: error.message });
  }
});

// ==============================
// Cycle Tracker endpoints
// ==============================

function parseIsoDateParam(value, fallback) {
  const iso = toIsoDate(value);
  return iso || fallback;
}

// V10.4/F-015: helper for endpoints that take a client-supplied [from, to] pair.
// Rejects malformed, impossible, or reversed dates with a 400 JSON error.
function parseUserDateRange(req, { fromKey = 'from', toKey = 'to', label = 'range', requireBoth = false } = {}) {
  const rawFrom = req.query[fromKey];
  const rawTo = req.query[toKey];
  if (!requireBoth && rawFrom == null && rawTo == null) return { from: null, to: null };
  if (requireBoth && (rawFrom == null || rawTo == null)) {
    throw Object.assign(new Error(`Provide ${fromKey} and ${toKey} as YYYY-MM-DD.`), { statusCode: 400 });
  }
  try {
    const { start, end } = assertDateRange(rawFrom ?? '1970-01-01', rawTo ?? new Date().toISOString().slice(0, 10), { label });
    return { from: start.toISOString().slice(0, 10), to: end.toISOString().slice(0, 10) };
  } catch (err) {
    throw Object.assign(err, { statusCode: 400 });
  }
}

// V10.4/F-007: resolve the correct Kraken pair + vs_currency for the BTC benchmark
// instead of hardcoding XXBTZUSD (which forced USD quotes for CAD/EUR/etc. requests).
function resolveBtcBenchmarkQuote(historyQuote) {
  const vs = String(historyQuote?.vsCurrency || 'usd').toLowerCase();
  const bench = resolveQuoteCurrency(vs);
  const upper = bench.vsCurrency.toUpperCase();
  // Prefer well-known Kraken pair aliases; otherwise let the resolver pick.
  const pairAlias = { USD: 'XXBTZUSD', CAD: 'XBTCAD', EUR: 'XXBTZEUR', GBP: 'XXBTZGBP', JPY: 'XXBTZJPY' }[upper] || null;
  return { quote: upper, krakenPair: pairAlias, note: bench.note };
}

function defaultRange() {
  // V10.5 default: use the exchange-history window Kraken can actually return.
  // Long synthetic defaults caused CoinGecko public API errors and misleading cycle tables.
  const today = new Date();
  const to = today.toISOString().slice(0, 10);
  const from = new Date(today.getTime() - 720 * 86_400_000).toISOString().slice(0, 10);
  return { from, to };
}

function candleNearDate(candles, targetDate, maxAbsDistanceDays = 14) {
  const n = nearestCandle(candles, targetDate);
  if (!n || !Number.isFinite(n.distanceDays) || Math.abs(n.distanceDays) > maxAbsDistanceDays) return null;
  return n;
}

async function loadHistory(req) {
  const base = String(req.query.base || '').toUpperCase().trim();
  const quote = String(req.query.quote || 'USD').toUpperCase().trim();
  const krakenPair = String(req.query.pair || '').trim() || null;
  const range = defaultRange();
  // V10.4/F-015: strictly validate date parameters if the caller supplied them.
  let fromDate = range.from;
  let toDate = range.to;
  if (req.query.from != null || req.query.to != null) {
    const { from, to } = parseUserDateRange(req, { fromKey: 'from', toKey: 'to', label: 'history range' });
    fromDate = from || range.from;
    toDate = to || range.to;
  }
  if (!base) throw Object.assign(new Error('Missing base parameter.'), { statusCode: 400 });
  return getDailyHistory({ krakenBase: base, krakenQuote: quote, krakenPair, fromDate, toDate });
}

// Wraps an endpoint handler and turns errors annotated with `statusCode` into JSON
// responses with that status. Other errors fall through as 502 (upstream/data failure).
function jsonErr(res, error) {
  const status = Number.isInteger(error?.statusCode) ? error.statusCode : 502;
  return res.status(status).json({ ok: false, error: error?.message || 'Unknown server error.' });
}

app.get('/api/cycle/halvings', (_req, res) => {
  res.json({
    ok: true,
    verified: BTC_HALVINGS,
    projected: BTC_HALVINGS_PROJECTED,
    warning: 'BTC halvings are optional market context. They are not asset-specific predictions.'
  });
});

app.get('/api/cycle/history', async (req, res) => {
  try {
    const history = await loadHistory(req);
    res.json({ ok: true, ...history });
  } catch (error) {
    jsonErr(res, error);
  }
});

app.get('/api/cycle/stats', async (req, res) => {
  try {
    const history = await loadHistory(req);
    if (!history.candles.length) {
      return res.json({ ok: true, ...history, stats: null, note: 'Not enough historical data available for this asset.' });
    }
    const fromDate = req.query.from ? toIsoDate(req.query.from) : history.candles[0].date;
    const toDate = req.query.to ? toIsoDate(req.query.to) : history.candles.at(-1).date;
    const slice = sliceByDate(history.candles, fromDate, toDate);
    const stats = rangeStats(slice);
    res.json({ ok: true, ...history, stats, sliceStart: fromDate, sliceEnd: toDate });
  } catch (error) {
    jsonErr(res, error);
  }
});

app.get('/api/cycle/pivots', async (req, res) => {
  try {
    const history = await loadHistory(req);
    if (!history.candles.length) return res.json({ ok: true, ...history, pivots: [] });
    const minPct = Number(req.query.minPct);
    const minGapDays = Number(req.query.minGapDays);
    const pivots = detectPivots(history.candles, {
      minPct: Number.isFinite(minPct) ? minPct : (['BTC','XBT','ETH'].includes(history.mapping.symbol) ? 20 : 35),
      minGapDays: Number.isFinite(minGapDays) ? minGapDays : 14
    }).map((p) => ({ ...p, source: 'calculated', sourceConfidence: 'medium', label: p.type === 'high' ? 'Local high' : 'Local low' }));
    res.json({ ok: true, ...history, pivots });
  } catch (error) {
    jsonErr(res, error);
  }
});

app.get('/api/cycle/halving-analysis', async (req, res) => {
  try {
    // Asset history for the whole covered range (CoinGecko has BTC from 2013 onward).
    const history = await loadHistory(req);
    if (!history.candles.length) return res.json({ ok: true, ...history, cycles: [] });

    // V10.4/F-007: resolve BTC benchmark quote to match the asset's vs_currency
    // instead of forcing XXBTZUSD.
    const bench = resolveBtcBenchmarkQuote(history.quote);
    const btcHistory = await getDailyHistory({
      krakenBase: 'BTC', krakenQuote: bench.quote, krakenPair: bench.krakenPair,
      fromDate: history.candles[0].date, toDate: history.candles.at(-1).date
    });

    const windows = [90, 180, 365];
    const cycles = BTC_HALVINGS.map((h) => {
      const anchor = candleNearDate(history.candles, h.date, 14);
      const btcAnchor = candleNearDate(btcHistory.candles, h.date, 14);
      if (!anchor || !btcAnchor) {
        return {
          halving: h,
          note: `No ${history.mapping?.symbol || 'asset'} candle close enough to this BTC halving. Available asset data: ${history.candles[0]?.date || '—'} → ${history.candles.at(-1)?.date || '—'}.`
        };
      }

      const rows = windows.map((days) => {
        const targetDate = toIsoDate(new Date(parseUtcDate(h.date).getTime() + days * 86_400_000));
        const after = candleNearDate(history.candles, targetDate, 14);
        const btcAfter = candleNearDate(btcHistory.candles, targetDate, 14);
        const assetReturn = after ? percentChange(anchor.candle.close, after.candle.close) : null;
        const btcReturn = btcAfter ? percentChange(btcAnchor.candle.close, btcAfter.candle.close) : null;
        return {
          window: days,
          targetDate,
          assetPrice: after?.candle?.close ?? null,
          nearestAssetDate: after?.candle?.date ?? null,
          assetReturnPct: assetReturn,
          btcPrice: btcAfter?.candle?.close ?? null,
          nearestBtcDate: btcAfter?.candle?.date ?? null,
          btcReturnPct: btcReturn,
          relativeStrength: Number.isFinite(assetReturn) && Number.isFinite(btcReturn) ? assetReturn - btcReturn : null
        };
      });

      // Peak within cycle window (up to next halving or end of data).
      const nextHalving = BTC_HALVINGS.find((x) => x.date > h.date);
      const cycleEnd = nextHalving?.date || history.candles.at(-1).date;
      const cycleSlice = sliceByDate(history.candles, anchor.candle.date, cycleEnd);
      const cyclePeak = cycleSlice.reduce((best, c) => (best && Number(best.close) > Number(c.close)) ? best : c, null);
      const cycleTrough = cycleSlice.reduce((worst, c) => (worst && Number(worst.close) < Number(c.close)) ? worst : c, null);
      const cycleDrawdown = maxDrawdown(cycleSlice);

      return {
        halving: h,
        halvingAssetPrice: anchor.candle.close,
        halvingAssetNearestDate: anchor.candle.date,
        halvingBtcPrice: btcAnchor.candle.close,
        halvingBtcNearestDate: btcAnchor.candle.date,
        cycleEndDate: cycleEnd,
        cyclePeak: cyclePeak ? { date: cyclePeak.date, price: cyclePeak.close, gainPct: percentChange(anchor.candle.close, cyclePeak.close), daysAfterHalving: daysBetween(anchor.candle.date, cyclePeak.date) } : null,
        cycleTrough: cycleTrough ? { date: cycleTrough.date, price: cycleTrough.close, lossPct: percentChange(anchor.candle.close, cycleTrough.close), daysAfterHalving: daysBetween(anchor.candle.date, cycleTrough.date) } : null,
        maxDrawdownAfterHalving: cycleDrawdown,
        rows
      };
    });

    res.json({
      ok: true,
      ...history,
      benchmark: {
        source: btcHistory.source,
        sourceUrl: btcHistory.sourceUrl,
        candles: btcHistory.candles.length,
        quote: bench.quote,
        krakenPair: bench.krakenPair,
        note: bench.note
      },
      cycles,
      warning: 'BTC halvings are optional market context. They are not asset-specific predictions.'
    });
  } catch (error) {
    jsonErr(res, error);
  }
});

app.get('/api/cycle/btc-comparison', async (req, res) => {
  try {
    const history = await loadHistory(req);
    if (!history.candles.length) return res.json({ ok: true, ...history, comparison: null });
    const bench = resolveBtcBenchmarkQuote(history.quote);
    const btcHistory = await getDailyHistory({
      krakenBase: 'BTC', krakenQuote: bench.quote, krakenPair: bench.krakenPair,
      fromDate: history.candles[0].date, toDate: history.candles.at(-1).date
    });
    const aligned = alignByDate(history.candles, btcHistory.candles);
    const assetRet = dailyReturns(aligned.a).map((r) => r.r);
    const btcRet = dailyReturns(aligned.b).map((r) => r.r);
    const corr = pearsonCorrelation(assetRet, btcRet);
    const beta = betaAgainst(aligned.a, aligned.b);
    const assetStats = rangeStats(aligned.a);
    const btcStats = rangeStats(aligned.b);
    const rss = relativeStrengthScore(assetStats, btcStats);

    // Last-halving cycle stats.
    const last = lastHalvingBefore(aligned.a.at(-1)?.date || new Date().toISOString().slice(0, 10));
    const sinceHalving = last ? sliceByDate(aligned.a, last.date, aligned.a.at(-1).date) : [];
    const sinceHalvingBtc = last ? sliceByDate(aligned.b, last.date, aligned.b.at(-1).date) : [];

    res.json({
      ok: true,
      ...history,
      benchmark: {
        source: btcHistory.source,
        sourceUrl: btcHistory.sourceUrl,
        candles: btcHistory.candles.length,
        quote: bench.quote,
        krakenPair: bench.krakenPair,
        note: bench.note
      },
      benchmarkCandles: aligned.b.map((c) => ({ date: c.date, close: Number(c.close) })),
      comparison: {
        sharedDays: aligned.a.length,
        correlation: corr,
        beta,
        assetStats,
        btcStats,
        relativeStrengthScore: rss,
        lastHalving: last,
        nextProjectedHalving: nextProjectedHalvingAfter(new Date().toISOString().slice(0, 10)),
        sinceLastHalving: {
          assetReturnPct: sinceHalving.length ? percentChange(Number(sinceHalving[0].close), Number(sinceHalving.at(-1).close)) : null,
          btcReturnPct: sinceHalvingBtc.length ? percentChange(Number(sinceHalvingBtc[0].close), Number(sinceHalvingBtc.at(-1).close)) : null,
          daysSinceHalving: last ? daysBetween(last.date, aligned.a.at(-1)?.date) : null
        }
      }
    });
  } catch (error) {
    jsonErr(res, error);
  }
});

app.get('/api/cycle/compare-ranges', async (req, res) => {
  try {
    // V10.4/F-015: strictly validate BOTH ranges and reject reversed dates BEFORE loading history.
    const a = parseUserDateRange(req, { fromKey: 'aStart', toKey: 'aEnd', label: 'range A', requireBoth: true });
    const b = parseUserDateRange(req, { fromKey: 'bStart', toKey: 'bEnd', label: 'range B', requireBoth: true });
    const history = await loadHistory(req);
    if (!history.candles.length) return res.json({ ok: true, ...history, comparison: null });
    const rangeA = sliceByDate(history.candles, a.from, a.to);
    const rangeB = sliceByDate(history.candles, b.from, b.to);
    const comparison = compareRanges(rangeA, rangeB);
    res.json({
      ok: true,
      ...history,
      rangeA: { start: a.from, end: a.to, candles: rangeA.length },
      rangeB: { start: b.from, end: b.to, candles: rangeB.length },
      comparison,
      disclaimer: 'Historical similarity does not guarantee a repeat. This is a data-backed observation, not a prediction.'
    });
  } catch (error) {
    jsonErr(res, error);
  }
});

app.get('/api/cycle/cache-stats', (_req, res) => {
  res.json({ ok: true, ...cycleCacheStats() });
});

// V10.4/F-025: unknown /api routes must return JSON, not the SPA HTML shell.
// This handler MUST be registered before the SPA fallback below.
app.use('/api', (_req, res) => {
  res.status(404).json({ ok: false, error: 'API route not found.' });
});

app.use((_req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

if (process.argv[1] && path.resolve(process.argv[1]) === __filename) {
  app.listen(PORT, () => {
    console.log(`Twitch's Trading Tracker running at http://localhost:${PORT}`);
    console.log('Read-only mode: no private API keys, no trading permissions, no order endpoints.');
  });
}

export {
  app,
  applyStrictTradePlan,
  cache,
  cleanAssetSymbol,
  normalizePair,
  normalizeOhlcRows,
  ohlcCacheTtl,
  parseIntegerParam,
  parseInterval,
  parseUserDateRange,
  resolveBtcBenchmarkQuote
};
