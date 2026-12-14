import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import fs from 'node:fs';
import vm from 'node:vm';

class FakeElement {
  constructor(id) {
    this.id = id;
    this.value = '';
    this.checked = false;
    this.textContent = '';
    this.innerHTML = '';
    this.dataset = {};
    this.files = [];
    this.selectedOptions = [];
    this.listeners = {};
    this.attributes = {};
    this.classList = { add() {}, remove() {}, contains() { return false; } };
  }
  setAttribute(name, value) { this.attributes[name] = String(value); }
  getAttribute(name) { return this.attributes[name]; }
  addEventListener(type, fn) { this.listeners[type] = fn; }
  removeEventListener() {}
  appendChild() {}
  remove() {}
  click() { this.listeners.click?.({ target: this }); }
}

function setupCycleContext() {
  const elements = new Map();
  const get = (id) => {
    if (!elements.has(id)) elements.set(id, new FakeElement(id));
    return elements.get(id);
  };

  const defaults = {
    cycleMode: 'btc',
    cycleFrom: '2024-07-14',
    cycleTo: '2026-07-04',
    cycleMarkerFilter: 'ALL',
    tpAccount: '10000',
    tpRiskPct: '1',
    tpFeePct: '0.26',
    tpSlipPct: '0.05'
  };
  for (const [id, value] of Object.entries(defaults)) get(id).value = value;
  get('cycleShowHalvings').checked = true;
  get('cycleShowPivots').checked = true;
  get('cycleShowUserMarkers').checked = true;

  const candles = [
    { date: '2024-07-14', close: 100 },
    { date: '2024-07-15', close: 110 },
    { date: '2024-07-16', close: 105 },
    { date: '2024-07-17', close: 120 },
    { date: '2024-07-18', close: 115 }
  ];
  const commonHistory = {
    ok: true,
    base: 'ETH',
    quote: { vsCurrency: 'cad' },
    mapping: { symbol: 'ETH', coingeckoId: 'ethereum', confidence: 'high' },
    source: 'kraken_daily_ohlc',
    candles,
    stats: {
      startDate: '2024-07-14', endDate: '2024-07-18', daysElapsed: 4,
      startPrice: 100, endPrice: 115, percentChange: 15,
      maxDrawdownPct: -4.54, drawdownPeakDate: '2024-07-15', drawdownTroughDate: '2024-07-16',
      maxRunupPct: 20, runupTroughDate: '2024-07-14', runupPeakDate: '2024-07-17',
      realizedVolatilityPct: 40, downsideVolatilityPct: 20,
      bestDay: { date: '2024-07-15', returnPct: 10 },
      worstDay: { date: '2024-07-16', returnPct: -4.54 }
    },
    warnings: []
  };

  const context = {
    console,
    window: {},
    document: {
      readyState: 'loading',
      getElementById: get,
      addEventListener() {}
    },
    localStorage: {
      getItem() { return null; },
      setItem() {},
      removeItem() {}
    },
    confirm: () => true,
    URL: { createObjectURL: () => 'blob:fake', revokeObjectURL() {} },
    Blob: class Blob {},
    FileReader: class FileReader {},
    AbortController,
    setTimeout,
    clearTimeout,
    LightweightCharts: {
      createChart() {
        return {
          addLineSeries() { return { setData() {}, setMarkers() {} }; },
          addAreaSeries() { return { setData() {}, setMarkers() {} }; },
          removeSeries() {},
          remove() {},
          timeScale() { return { fitContent() {}, setVisibleLogicalRange() {} }; }
        };
      }
    },
    fetch: async (path) => {
      let body = commonHistory;
      if (String(path).includes('/btc-comparison')) {
        body = { ok: true, benchmarkCandles: candles.map((c, index) => ({ date: c.date, close: 100 + index * 2 })), comparison: {
          sharedDays: 5, correlation: 0.8, beta: 1.2,
          assetStats: commonHistory.stats,
          btcStats: { percentChange: 5, maxDrawdownPct: -10, realizedVolatilityPct: 30 },
          relativeStrengthScore: { score: 5, formula: 'assetReturn - btcReturn' },
          lastHalving: { date: '2024-04-20' },
          sinceLastHalving: { daysSinceHalving: 85, assetReturnPct: 15, btcReturnPct: 5 }
        } };
      } else if (String(path).includes('/halving-analysis')) {
        body = { ok: true, cycles: [{ halving: { date: '2024-04-20', reward: '6.25 → 3.125 BTC' }, note: 'outside available range' }] };
      } else if (String(path).includes('/pivots')) {
        body = { ok: true, pivots: [{ date: '2024-07-15', type: 'high', price: 110, label: 'Local high' }] };
      }
      return { ok: true, status: 200, statusText: 'OK', text: async () => JSON.stringify(body) };
    }
  };
  context.window = context;
  context.window.getTrackerSelectedPair = () => ({ id: 'ETHCAD', displayName: 'ETH/CAD', base: 'ETH', quoteName: 'CAD' });
  return { context, get };
}

describe('frontend smoke tests', () => {
  it('public scripts parse successfully', () => {
    for (const file of ['public/app.js', 'public/cycleTracker.js']) {
      const code = fs.readFileSync(file, 'utf8');
      assert.doesNotThrow(() => new vm.Script(code, { filename: file }));
    }
  });

  it('Cycle Tracker opens and renders with mocked API data', async () => {
    const { context, get } = setupCycleContext();
    const code = fs.readFileSync('public/cycleTracker.js', 'utf8');
    vm.runInNewContext(code, context, { filename: 'public/cycleTracker.js' });
    assert.equal(typeof context.window.CycleTracker.open, 'function');
    context.window.CycleTracker.open();
    await new Promise((resolve) => setTimeout(resolve, 20));
    assert.equal(get('cycleTitle').textContent, 'Cycle Tracker · ETH/CAD');
    assert.match(get('cycleStats').innerHTML, /Start \/ end price|change/i);
    assert.doesNotMatch(get('cycleWarnings').innerHTML, /not defined|maximumFractionDigits|CoinGecko failed|HTTP 401/i);
    assert.match(get('cycleModeHelp').innerHTML, /Blue = ETH|Orange = BTC|not a prediction/i);
    assert.match(get('cycleChartLegend').innerHTML, /ETH return since start|BTC return since start/i);
  });



  it('V10.5.6 strict trading decisions are integrated into the forecast details instead of duplicated panels', () => {
    const html = fs.readFileSync('public/index.html', 'utf8');
    const app = fs.readFileSync('public/app.js', 'utf8');
    assert.doesNotMatch(html, /id="realTradeDecision"/);
    assert.doesNotMatch(app, /function renderRealTradeDecision/);
    assert.match(app, /tradeDecisionDetailTiles/);
    assert.match(app, /Decision details/);
    assert.match(app, /Entry \/ invalidation/);
    assert.match(app, /Target \/ edge/);
    assert.match(app, /Blockers/);
    assert.match(app, /BUY SETUP CONFIRMED/);
    assert.match(app, /SELL \/ EXIT SETUP CONFIRMED/);
    assert.match(app, /WATCH BUY — WAIT FOR CONFIRMATION/);
    assert.match(app, /confirmedServerSetup/);
    assert.match(app, /failed\.length === 0/);
    assert.match(app, /Reward\/risk|rewardRisk|profitFactor/);
    assert.doesNotMatch(app, /guaranteed profit|always buy|always sell|risk-free/i);
  });

  it('V10.5.6 exposes safer defaults without the duplicated real-trading panel', () => {
    const html = fs.readFileSync('public/index.html', 'utf8');
    const app = fs.readFileSync('public/app.js', 'utf8');
    const cycle = fs.readFileSync('public/cycleTracker.js', 'utf8');
    assert.doesNotMatch(html, /id="realTradeDecision"/);
    assert.match(html, /<option value="price" selected>Price<\/option>/);
    assert.match(html, /id="cycleModeHelp"/);
    assert.match(html, /id="cycleChartLegend"/);
    assert.match(app, /tradeDecisionDetailTiles/);
    assert.match(cycle, /benchmarkCandles|Compare with BTC: return since the start date/);
    assert.match(cycle, /function ensureChart/);
    assert.match(cycle, /percentPriceFormat/);
    assert.doesNotMatch(app, /minimumFractionDigits:\s*value < 1 \? Math\.min\(6, maximumFractionDigits\)/);
  });

  it('V10.5.4 real-use guardrails require entry zone and stricter evidence', () => {
    const app = fs.readFileSync('public/app.js', 'utf8');
    const server = fs.readFileSync('server.js', 'utf8');
    assert.match(app, /WAIT — PRICE OUTSIDE ENTRY ZONE/);
    assert.match(app, /currentPriceInEntryZone/);
    assert.match(app, /confidence >= 70/);
    assert.match(app, /rewardRisk >= 1\.8/);
    assert.match(app, /Entry \/ invalidation/);
    assert.match(app, /Do not chase outside the zone/);
    assert.match(server, /At least 80 similar samples/);
    assert.match(server, /Profit factor after costs >= 1\.30/);
    assert.match(server, /Hit rate at least 8pp above baseline/);
    assert.match(server, /Reward\/risk >= 1\.8/);
  });


  it('V10.5.5 real-use guardrails require fresh market data before confirmed action', () => {
    const app = fs.readFileSync('public/app.js', 'utf8');
    const server = fs.readFileSync('server.js', 'utf8');
    const audit = fs.readFileSync('tools/realUseAudit.mjs', 'utf8');
    assert.match(server, /Fresh Kraken data within 3 candles/);
    assert.match(server, /maxAllowedDataAgeSeconds/);
    assert.match(app, /Data freshness/);
    assert.match(app, /freshDataOk/);
    assert.match(app, /Refresh before acting|Fresh enough/);
    assert.match(audit, /fresh_data_gate/);
  });

  it('V10.7 exposes conservative allocation planning without rehearsal-mode bias', () => {
    const html = fs.readFileSync('public/index.html', 'utf8');
    const cycle = fs.readFileSync('public/cycleTracker.js', 'utf8');
    const readme = fs.readFileSync('README.md', 'utf8');

    assert.match(html, /tpHeldUnits/);
    assert.match(html, /tpCashAvailable/);
    assert.match(html, /tpMaxAllocPct/);
    assert.match(html, /tpSignalQuality/);
    assert.match(cycle, /computeAllocationRecommendation/);
    assert.match(cycle, /recommendedPctOfCash/);
    assert.doesNotMatch(readme, /paper-trade|paper record/i);
  });

  it('V10.8 keeps scope focused while improving executive UI polish', () => {
    const app = fs.readFileSync('public/app.js', 'utf8');
    const css = fs.readFileSync('public/styles.css', 'utf8');
    const changelog = fs.readFileSync('CHANGELOG.md', 'utf8');

    assert.match(app, /customSelects/);
    assert.match(app, /compactMarkerText/);
    assert.match(app, /Raw signal:/);
    assert.match(css, /custom-select-menu/);
    assert.match(css, /transition: transform 160ms ease/);
    assert.match(changelog, /no portfolio-awareness|portfolio-awareness/i);
    assert.doesNotMatch(app, /current units held|average buy price|portfolio exposure/i);
  });


  it('V10.10 adds signal density control and premium cycle/UI consistency without scope creep', () => {
    const html = fs.readFileSync('public/index.html', 'utf8');
    const app = fs.readFileSync('public/app.js', 'utf8');
    const css = fs.readFileSync('public/styles.css', 'utf8');
    const changelog = fs.readFileSync('CHANGELOG.md', 'utf8');

    assert.match(app, /applySignalDensityLimiter/);
    assert.match(app, /markerCategory/);
    assert.match(app, /cooldownSeconds/);
    assert.match(html, /cycle-advanced-details/);
    assert.match(html, /Show advanced cycle tools/);
    assert.match(html, /Show benchmark \+ data source/);
    assert.match(css, /V10\.10 executive polish/);
    assert.match(css, /cyclePanelIn/);
    assert.match(css, /surface-card/);
    assert.match(changelog, /V10\.10\.0/);
    assert.match(changelog, /no portfolio-awareness/i);
    assert.doesNotMatch(app, /placeOrder|private Kraken|portfolio exposure/i);
  });


});
