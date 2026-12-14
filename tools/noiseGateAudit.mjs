// Noise-gate audit: feeds the strategy's statistical gates with ZERO-EDGE
// synthetic candles. Because the generators have no directional edge by
// construction, any setup that passes the gates here is a false positive.
// The pass rate therefore estimates how often the gates confirm pure luck.
// Two regimes are tested: plain Gaussian random walk, and a fat-tailed
// volatility-clustered walk that better resembles crypto. Deterministic seed
// so results are comparable across strategy versions.
//
// Usage: node tools/noiseGateAudit.mjs [seriesPerRegime]
import { backtestCandles, wilsonLowerBound } from '../lib/prediction.js';

function mulberry32(seed) {
  let a = seed >>> 0;
  return function next() {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function gaussian(rand) {
  let u = 0; let v = 0;
  while (u === 0) u = rand();
  while (v === 0) v = rand();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
}

function buildCandles(rand, length, nextReturn) {
  const candles = [];
  let close = 100;
  for (let index = 0; index < length; index += 1) {
    const open = close;
    close = Math.max(0.01, close * (1 + nextReturn()));
    const wickUp = Math.abs(nextReturn()) * open * 0.6;
    const wickDown = Math.abs(nextReturn()) * open * 0.6;
    candles.push({
      time: 1_700_000_000 + index * 3600,
      open,
      high: Math.max(open, close) + wickUp,
      low: Math.max(0.01, Math.min(open, close) - wickDown),
      close,
      vwap: (open + close) / 2,
      volume: 5 + rand() * 15,
      count: 20
    });
  }
  return candles;
}

// Regime A: plain Gaussian random walk, zero drift.
function gaussianWalk(rand, length = 720, sigma = 0.009) {
  return buildCandles(rand, length, () => sigma * gaussian(rand));
}

// Regime B: zero-drift walk with volatility clustering and fat tails.
// Returns stay symmetric (no directional edge) but calm and violent stretches
// alternate, which is how in-sample stats get flattered on real crypto data.
function clusteredWalk(rand, length = 720, baseSigma = 0.008) {
  let logVol = 0;
  return buildCandles(rand, length, () => {
    logVol = 0.97 * logVol + 0.28 * gaussian(rand);
    const sigma = baseSigma * Math.exp(logVol);
    const fatTail = rand() < 0.05 ? 3 : 1;
    return sigma * fatTail * gaussian(rand);
  });
}

function statGatesOld(row, baseline) {
  return row.samples >= 80 &&
    Number.isFinite(row.profitFactor) && row.profitFactor >= 1.3 &&
    Number.isFinite(row.avgReturnAfterCostsPct) && row.avgReturnAfterCostsPct > 0 &&
    Number.isFinite(row.hitRate) && Number.isFinite(baseline) && row.hitRate >= baseline + 0.08;
}

function halfHoldsUp(half) {
  return Boolean(half && half.trades >= 25 && Number.isFinite(half.avgReturnPct) && half.avgReturnPct > 0 && half.profitFactor !== null && half.profitFactor >= 1.1);
}

function statGatesNew(row, baseline, horizon) {
  if (!statGatesOld(row, baseline)) return false;
  const effective = Math.max(1, Math.floor(row.samples / horizon));
  const lower = wilsonLowerBound(row.hitRate * effective, effective);
  if (!Number.isFinite(lower) || lower < baseline) return false;
  return halfHoldsUp(row.splitHalves?.first) && halfHoldsUp(row.splitHalves?.second);
}

function runRegime(name, makeCandles, series, horizon) {
  let oldSeriesFooled = 0;
  let newSeriesFooled = 0;
  let oldRows = 0;
  let newRows = 0;
  let namedRows = 0;
  let eligibleRows = 0;
  for (let index = 0; index < series; index += 1) {
    const candles = makeCandles();
    const backtest = backtestCandles(candles, { horizon, maxSamples: 650, feePct: 0.26, spreadPct: 0.04, slippagePct: 0.05 });
    let oldHit = false;
    let newHit = false;
    for (const row of backtest.setupStats || []) {
      if (row.id === 'chop_no_trade' || row.id === 'unknown') continue;
      namedRows += 1;
      if (row.samples >= 80) eligibleRows += 1;
      const baseline = 0.5; // zero-drift generators: the true base rate is 50%
      if (statGatesOld(row, baseline)) { oldRows += 1; oldHit = true; }
      if (statGatesNew(row, baseline, horizon)) { newRows += 1; newHit = true; }
    }
    if (oldHit) oldSeriesFooled += 1;
    if (newHit) newSeriesFooled += 1;
  }
  console.log(`\n${name} (${series} series, ${namedRows} named setup rows, ${eligibleRows} rows with >=80 samples):`);
  console.log(`  old statistical gates: fooled on ${oldSeriesFooled}/${series} series (${(oldSeriesFooled / series * 100).toFixed(1)}%), ${oldRows} rows passed`);
  console.log(`  new statistical gates: fooled on ${newSeriesFooled}/${series} series (${(newSeriesFooled / series * 100).toFixed(1)}%), ${newRows} rows passed`);
  return { oldSeriesFooled, newSeriesFooled };
}

const SERIES = Number(process.argv[2]) || 400;
const rand = mulberry32(20260704);
console.log('noise-gate audit on zero-edge synthetic candles (any pass = false positive by construction)');
const a = runRegime('Regime A: Gaussian random walk', () => gaussianWalk(rand), SERIES, 1);
const b = runRegime('Regime B: fat-tailed, volatility-clustered walk', () => clusteredWalk(rand), SERIES, 1);
console.log('\nreminder: even the new gates cannot prove a real edge; they only make it harder for luck to look like one.');
if (a.newSeriesFooled > a.oldSeriesFooled || b.newSeriesFooled > b.oldSeriesFooled) {
  console.error('REGRESSION: new gates are easier to fool than old gates.');
  process.exitCode = 1;
}
