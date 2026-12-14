
function escapeHtml(value = '') {
  return String(value)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function escapeAttr(value = '') {
  return escapeHtml(value);
}

function parseSavedWatchlist() {
  try {
    const parsed = JSON.parse(localStorage.getItem('watchlist') || '[]');
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((item) => item && typeof item === 'object' && item.id && item.displayName)
      .map((item) => ({
        id: String(item.id),
        displayName: String(item.displayName),
        quote: item.quote ? String(item.quote) : ''
      }));
  } catch (_error) {
    return [];
  }
}

const state = {
  pairs: [],
  filteredPairs: [],
  selectedPair: null,
  interval: Number(localStorage.getItem('timeframe') || 15),
  candles: [],
  ticker: null,
  depth: null,
  priceChart: null,
  volumeChart: null,
  series: {},
  watchlist: parseSavedWatchlist(),
  watchlistStats: {},
  refreshTimer: null,
  fx: null,
  timezone: localStorage.getItem('chartTimezone') || 'LOCAL',
  xAxisStyle: localStorage.getItem('xAxisStyle') || 'CLEAN',
  chartDetail: localStorage.getItem('chartDetail') || 'CLEAN',
  savedPairId: localStorage.getItem('selectedPairId') || null,
  priceLines: [],
  prediction: null,
  formingCandle: null,
  closedCandleStatus: null,
  dataAgeSeconds: null
};

const els = {
  quoteFilter: document.getElementById('quoteFilter'),
  displayCurrencySelect: document.getElementById('displayCurrencySelect'),
  pairSearch: document.getElementById('pairSearch'),
  pairSelect: document.getElementById('pairSelect'),
  timeframeSelect: document.getElementById('timeframeSelect'),
  timezoneSelect: document.getElementById('timezoneSelect'),
  xAxisStyleSelect: document.getElementById('xAxisStyleSelect'),
  chartDetailSelect: document.getElementById('chartDetailSelect'),
  emaToggle: document.getElementById('emaToggle'),
  ema9Toggle: document.getElementById('ema9Toggle'),
  markersToggle: document.getElementById('markersToggle'),
  levelsToggle: document.getElementById('levelsToggle'),
  bollingerToggle: document.getElementById('bollingerToggle'),
  projectionToggle: document.getElementById('projectionToggle'),
  refreshButton: document.getElementById('refreshButton'),
  addWatchButton: document.getElementById('addWatchButton'),
  watchlist: document.getElementById('watchlist'),
  statusPill: document.getElementById('statusPill'),
  selectedTitle: document.getElementById('selectedTitle'),
  signalCard: document.getElementById('signalCard'),
  signalText: document.getElementById('signalText'),
  signalSubtext: document.getElementById('signalSubtext'),
  lastPrice: document.getElementById('lastPrice'),
  priceChange: document.getElementById('priceChange'),
  volume24h: document.getElementById('volume24h'),
  volumeTrend: document.getElementById('volumeTrend'),
  volumeSummary: document.getElementById('volumeSummary'),
  volumeChartAxisLabel: document.getElementById('volumeChartAxisLabel'),
  orderBook: document.getElementById('orderBook'),
  riskText: document.getElementById('riskText'),
  riskSubtext: document.getElementById('riskSubtext'),
  indicatorList: document.getElementById('indicatorList'),
  reasons: document.getElementById('reasons'),
  levels: document.getElementById('levels'),
  areaZones: document.getElementById('areaZones'),
  whyNotBuy: document.getElementById('whyNotBuy'),
  tradeChecklist: document.getElementById('tradeChecklist'),
  forecastBadge: document.getElementById('forecastBadge'),
  forecastBody: document.getElementById('forecastBody'),
  priceChart: document.getElementById('priceChart'),
  volumeChart: document.getElementById('volumeChart')
};

// -------- V10.4 F-001: expose selected-pair context for Cycle Tracker --------
// app.js keeps `state` module-local. Cycle Tracker (and any other overlay) needs a
// safe read-only bridge. Never expose the raw `state` object; return only the fields
// the tracker requires. If nothing is selected, return null so callers can show a
// clear inline error rather than opening with a wrong pair.
window.getTrackerSelectedPair = function getTrackerSelectedPair() {
  if (state.selectedPair) return state.selectedPair;
  const selectedId = els.pairSelect?.value;
  if (selectedId && Array.isArray(state.pairs)) {
    return state.pairs.find((pair) => pair.id === selectedId) || null;
  }
  return null;
};
window.getTrackerContext = function getTrackerContext() {
  return {
    selectedPair: window.getTrackerSelectedPair(),
    interval: state.interval,
    candles: Array.isArray(state.candles) ? state.candles.slice() : [],
    ticker: state.ticker,
    timezone: state.timezone
  };
};


const customSelects = new Map();

function selectedOptionText(select) {
  const option = select?.options?.[select.selectedIndex];
  return option ? option.text : 'Select';
}

function closeCustomSelect(select) {
  const item = customSelects.get(select);
  if (!item) return;
  item.wrapper.classList.remove('open');
  item.button.setAttribute('aria-expanded', 'false');
}

function closeOtherCustomSelects(activeSelect = null) {
  for (const [select] of customSelects) {
    if (select !== activeSelect) closeCustomSelect(select);
  }
}

function syncCustomSelect(select) {
  const item = customSelects.get(select);
  if (!item) return;
  item.value.textContent = selectedOptionText(select);
  item.menu.innerHTML = [...select.options].map((option, index) => {
    const selected = option.value === select.value;
    return `<button type="button" class="custom-select-option ${selected ? 'selected' : ''}" role="option" aria-selected="${selected}" data-value="${escapeAttr(option.value)}" data-index="${index}">${selected ? '<span aria-hidden="true">✓</span>' : '<span aria-hidden="true"></span>'}<strong>${escapeHtml(option.text)}</strong></button>`;
  }).join('');
}

function syncCustomSelects() {
  for (const [select] of customSelects) syncCustomSelect(select);
}

function enhanceSelect(select) {
  if (!select || customSelects.has(select)) return;
  const wrapper = document.createElement('div');
  wrapper.className = 'custom-select';
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'custom-select-button';
  button.setAttribute('aria-haspopup', 'listbox');
  button.setAttribute('aria-expanded', 'false');
  const value = document.createElement('span');
  value.className = 'custom-select-value';
  value.textContent = selectedOptionText(select);
  const chevron = document.createElement('span');
  chevron.className = 'custom-select-chevron';
  chevron.textContent = '⌄';
  button.append(value, chevron);
  const menu = document.createElement('div');
  menu.className = 'custom-select-menu';
  menu.setAttribute('role', 'listbox');
  wrapper.append(button, menu);
  select.classList.add('native-select-hidden');
  select.parentNode.insertBefore(wrapper, select.nextSibling);
  customSelects.set(select, { wrapper, button, value, menu });

  button.addEventListener('click', (event) => {
    event.preventDefault();
    const opening = !wrapper.classList.contains('open');
    closeOtherCustomSelects(select);
    wrapper.classList.toggle('open', opening);
    button.setAttribute('aria-expanded', String(opening));
  });

  menu.addEventListener('click', (event) => {
    const optionButton = event.target.closest('.custom-select-option');
    if (!optionButton) return;
    const previousValue = select.value;
    select.value = optionButton.dataset.value;
    syncCustomSelect(select);
    closeCustomSelect(select);
    if (previousValue !== select.value) {
      select.dispatchEvent(new Event('change', { bubbles: true }));
    }
  });

  select.addEventListener('change', () => syncCustomSelect(select));
  syncCustomSelect(select);
}

function enhanceSelectControls() {
  const knownSelects = [els.quoteFilter, els.displayCurrencySelect, els.pairSelect, els.timeframeSelect, els.timezoneSelect, els.xAxisStyleSelect, els.chartDetailSelect].filter(Boolean);
  const allSelects = [...document.querySelectorAll('select')];
  [...new Set([...knownSelects, ...allSelects])].forEach(enhanceSelect);
}

document.addEventListener('click', (event) => {
  if (!event.target.closest('.custom-select')) closeOtherCustomSelects();
});

document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape') closeOtherCustomSelects();
});

const preferredPairs = [
  'ETH/CAD', 'BTC/CAD', 'XBT/CAD', 'SOL/CAD', 'XRP/CAD',
  'ETH/USD', 'BTC/USD', 'XBT/USD', 'SOL/USD', 'XRP/USD',
  'ESPORTS/USD', 'ESPORTS/CAD', 'BNB/USD', 'BNB/CAD'
];

function formatNumber(value, maximumFractionDigits = 2) {
  if (!Number.isFinite(value)) return '—';
  const requested = Number.isFinite(Number(maximumFractionDigits)) ? Math.trunc(Number(maximumFractionDigits)) : 2;
  const maxDigits = Math.max(0, Math.min(20, requested));
  const minDigits = value !== 0 && Math.abs(value) < 1 ? Math.min(maxDigits, 6) : 0;
  return new Intl.NumberFormat(undefined, {
    maximumFractionDigits: maxDigits,
    minimumFractionDigits: minDigits
  }).format(value);
}

// -------- V10.4 F-002/F-017/F-018: unit-aware volume formatting helpers --------
function baseSymbolFromPair(pair) {
  return (pair?.base || pair?.displayName?.split('/')[0] || '').toUpperCase();
}
function quoteSymbolFromPair(pair) {
  return (pair?.quoteName || pair?.displayName?.split('/')[1] || '').toUpperCase();
}
function formatBaseVolume(value, base, digits = 2) {
  if (!Number.isFinite(value)) return 'Volume unavailable';
  return `${formatNumber(value, digits)} ${base || 'units'}`;
}
function formatQuoteNotional(baseVolume, price, quote) {
  if (!Number.isFinite(baseVolume) || !Number.isFinite(price) || !quote) return '';
  return `≈ ${formatNumber(baseVolume * price, 2)} ${quote} traded`;
}

function formatMoney(value, quote = '') {
  if (!Number.isFinite(value)) return '—';
  const digits = value < 1 ? 6 : value < 10 ? 4 : 2;
  return `${formatNumber(value, digits)} ${escapeHtml(quote)}`.trim();
}

function convertedMoneyHtml(value, quote = '') {
  const native = formatMoney(value, quote);
  const target = els.displayCurrencySelect?.value || 'NATIVE';
  const fx = state.fx;
  if (target === 'NATIVE' || target === quote || !fx || !Number.isFinite(fx.rate) || fx.rate <= 0) return native;
  return `${native}<span class="sub-price">≈ ${formatMoney(value * fx.rate, target)}</span>`;
}

function conversionNote(quote = '') {
  const target = els.displayCurrencySelect?.value || 'NATIVE';
  const fx = state.fx;
  if (target === 'NATIVE' || target === quote) return '';
  if (!fx || !Number.isFinite(fx.rate)) return `<span class="convert-note">No ${escapeHtml(quote)} → ${escapeHtml(target)} estimate available.</span>`;
  return `<span class="convert-note">${escapeHtml(target)} estimate uses Kraken ${escapeHtml(fx.sourcePair)} rate.</span>`;
}

function pct(value) {
  if (!Number.isFinite(value)) return '—';
  const sign = value > 0 ? '+' : '';
  return `${sign}${value.toFixed(2)}%`;
}

function setStatus(text, mode = 'neutral') {
  els.statusPill.textContent = text;
  els.statusPill.className = `status-pill ${mode}`;
}

async function api(path) {
  const response = await fetch(path);
  let data;
  try {
    data = await response.json();
  } catch (_error) {
    data = { ok: false, error: `Request failed with HTTP ${response.status}` };
  }
  if (!response.ok || !data.ok) throw new Error(data.error || 'Request failed');
  return data;
}


function selectedTimezone() {
  const value = els.timezoneSelect?.value || state.timezone || 'LOCAL';
  if (value === 'LOCAL') return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  return value;
}

function timezoneLabel() {
  const value = els.timezoneSelect?.value || state.timezone || 'LOCAL';
  if (value === 'LOCAL') return 'Mac time';
  if (value === 'UTC') return 'UTC';
  const option = [...(els.timezoneSelect?.options || [])].find((item) => item.value === value);
  return option ? option.text : value;
}

function timeParts(timestamp) {
  const date = new Date(Number(timestamp) * 1000);
  const timeZone = selectedTimezone();
  try {
    const parts = new Intl.DateTimeFormat(undefined, {
      timeZone,
      month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', hour12: true
    }).formatToParts(date).reduce((acc, part) => {
      acc[part.type] = part.value;
      return acc;
    }, {});
    return {
      month: parts.month || '',
      day: parts.day || '',
      hour: Number(parts.hour || 0),
      minute: Number(parts.minute || 0),
      dayPeriod: parts.dayPeriod || ''
    };
  } catch (_error) {
    return null;
  }
}

function formatAxisTime(timestamp) {
  const parts = timeParts(timestamp);
  const date = new Date(Number(timestamp) * 1000);
  if (!parts) return date.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });

  const style = state.xAxisStyle || 'CLEAN';
  const dateLabel = `${parts.month} ${parts.day}`.trim();
  const dayMarker = parts.hour === 12 && parts.minute === 0 && String(parts.dayPeriod).toUpperCase().includes('AM');
  const showMinute = state.interval <= 30 || parts.minute !== 0;
  const timeLabel = `${parts.hour}${showMinute ? `:${String(parts.minute).padStart(2, '0')}` : ''} ${parts.dayPeriod}`.trim().replace(':00 ', ' ');

  if (state.interval >= 1440) return dateLabel;
  if (style === 'COMPACT') return dayMarker ? dateLabel : (parts.minute === 0 ? timeLabel : '');
  if (style === 'STACKED') return dayMarker ? dateLabel : `${timeLabel}
${dateLabel}`;
  return dayMarker ? dateLabel : timeLabel;
}

function formatChartTime(timestamp, includeDate = false) {
  const date = new Date(Number(timestamp) * 1000);
  const timeZone = selectedTimezone();
  if (!includeDate) return formatAxisTime(timestamp);
  try {
    return new Intl.DateTimeFormat(undefined, {
      timeZone,
      month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit', hour12: true
    }).format(date).replace(',', '');
  } catch (_error) {
    return date.toLocaleString();
  }
}

function formatStatusTime(date = new Date()) {
  const timeZone = selectedTimezone();
  try {
    return new Intl.DateTimeFormat(undefined, { timeZone, hour: 'numeric', minute: '2-digit', second: '2-digit', hour12: true }).format(date);
  } catch (_error) {
    return date.toLocaleTimeString();
  }
}

function applyChartTimezone() {
  if (!state.priceChart || !state.volumeChart) return;
  const timeScaleOptions = {
    timeVisible: true,
    secondsVisible: state.interval === 1,
    tickMarkFormatter: (time) => formatChartTime(time),
    borderVisible: true
  };
  state.priceChart.applyOptions({ timeScale: timeScaleOptions });
  state.volumeChart.applyOptions({ timeScale: timeScaleOptions });
}

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

function confidenceWord(value) {
  if (!Number.isFinite(value)) return 'Uncalibrated confidence';
  if (value < 58) return 'Low confidence bucket';
  if (value < 66) return 'Medium confidence bucket';
  if (value < 74) return 'Higher confidence bucket';
  return 'Top confidence bucket';
}

function tradePlanLabel(plan, fallbackLabel) {
  if (!plan) return fallbackLabel;
  if (plan.markerLabel) return plan.markerLabel;
  if (plan.state === 'CONFIRMED' && plan.side === 'LONG') return `BUY - ${plan.setupType || 'Confirmed setup'}`;
  if (plan.state === 'CONFIRMED' && plan.side === 'SHORT') return `SELL - ${plan.setupType || 'Confirmed setup'}`;
  if (plan.state === 'SETUP_FORMING') return 'WATCH - Needs confirm';
  if (plan.state === 'NO_TRADE') return 'NO TRADE - No edge';
  if (plan.state === 'WAIT') return 'WAIT';
  if (plan.side === 'LONG') return 'WATCH - Needs confirm';
  if (plan.side === 'SHORT') return 'WATCH - Needs confirm';
  return fallbackLabel;
}

function rememberSetting(key, value) {
  try { localStorage.setItem(key, String(value)); } catch (_error) { /* ignore */ }
}

function captureVisibleRange() {
  return {
    price: state.priceChart?.timeScale().getVisibleLogicalRange?.() || null,
    volume: state.volumeChart?.timeScale().getVisibleLogicalRange?.() || null
  };
}

function restoreVisibleRange(range) {
  if (!range) return;
  requestAnimationFrame(() => {
    try { if (range.price) state.priceChart.timeScale().setVisibleLogicalRange(range.price); } catch (_error) { /* ignore */ }
    try { if (range.volume) state.volumeChart.timeScale().setVisibleLogicalRange(range.volume); } catch (_error) { /* ignore */ }
  });
}

function latestCandleFocusCount() {
  if (state.interval <= 1) return 150;
  if (state.interval <= 5) return 140;
  if (state.interval <= 15) return 110;
  if (state.interval <= 30) return 100;
  if (state.interval <= 60) return 96;
  if (state.interval <= 240) return 90;
  return 120;
}

function focusLatestCandles(extraFutureCandles = 0) {
  const length = state.candles.length;
  if (!length || !state.priceChart || !state.volumeChart) return;
  const visible = Math.min(length, latestCandleFocusCount());
  const range = {
    from: Math.max(0, length - visible),
    to: length + Math.max(3, extraFutureCandles + 3)
  };
  requestAnimationFrame(() => {
    try { state.priceChart.timeScale().setVisibleLogicalRange(range); } catch (_error) { /* ignore */ }
    try { state.volumeChart.timeScale().setVisibleLogicalRange(range); } catch (_error) { /* ignore */ }
  });
}

function priceFormatForChart() {
  const last = state.candles[state.candles.length - 1]?.close || state.ticker?.last || 0;
  const pairDecimals = Number(state.selectedPair?.pairDecimals);
  let precision = Number.isFinite(pairDecimals) ? clamp(pairDecimals, 2, 8) : 2;
  if (!Number.isFinite(pairDecimals)) {
    if (last < 0.01) precision = 8;
    else if (last < 1) precision = 6;
    else if (last < 10) precision = 4;
    else precision = 2;
  }
  return {
    type: 'price',
    precision,
    minMove: Number((1 / Math.pow(10, precision)).toFixed(precision))
  };
}

function percentile(values, p) {
  const clean = values.filter(Number.isFinite).sort((a, b) => a - b);
  if (!clean.length) return null;
  const index = Math.min(clean.length - 1, Math.max(0, Math.floor((clean.length - 1) * p)));
  return clean[index];
}


function initCharts() {
  const commonOptions = {
    layout: { background: { color: 'transparent' }, textColor: '#e5e7ff' },
    grid: {
      vertLines: { color: 'rgba(190, 24, 93, 0.12)' },
      horzLines: { color: 'rgba(168, 85, 247, 0.12)' }
    },
    rightPriceScale: {
      visible: true,
      borderVisible: true,
      borderColor: 'rgba(168, 85, 247, 0.45)',
      ticksVisible: true,
      alignLabels: true,
      minimumWidth: 88,
      scaleMargins: { top: 0.08, bottom: 0.12 }
    },
    timeScale: {
      borderColor: 'rgba(168, 85, 247, 0.45)',
      borderVisible: true,
      timeVisible: true,
      tickMarkFormatter: (time) => formatChartTime(time)
    },
    crosshair: { mode: LightweightCharts.CrosshairMode.Normal },
    localization: { timeFormatter: (time) => formatChartTime(time, true) }
  };

  state.priceChart = LightweightCharts.createChart(els.priceChart, {
    ...commonOptions,
    height: Math.max(460, els.priceChart.clientHeight)
  });

  state.series.candles = state.priceChart.addCandlestickSeries({
    upColor: '#34d399', downColor: '#ff5c8a', borderVisible: false,
    wickUpColor: '#34d399', wickDownColor: '#ff5c8a'
  });
  state.series.ema9 = state.priceChart.addLineSeries({ color: '#22d3ee', lineWidth: 1, title: 'EMA 9', lastValueVisible: false, priceLineVisible: false });
  state.series.ema21 = state.priceChart.addLineSeries({ color: '#c084fc', lineWidth: 1, title: 'EMA 21', lastValueVisible: false, priceLineVisible: false });
  state.series.ema50 = state.priceChart.addLineSeries({ color: '#fbbf24', lineWidth: 1, title: 'EMA 50', lastValueVisible: false, priceLineVisible: false });
  state.series.projection = state.priceChart.addLineSeries({
    color: '#f8fafc',
    lineWidth: 2,
    lineStyle: LightweightCharts.LineStyle.Dotted,
    priceLineVisible: false,
    lastValueVisible: false,
    title: 'Projection'
  });

  state.volumeChart = LightweightCharts.createChart(els.volumeChart, {
    ...commonOptions,
    height: Math.max(250, els.volumeChart.clientHeight)
  });
  state.series.volume = state.volumeChart.addHistogramSeries({ priceFormat: { type: 'volume' } });
  state.series.volumeSma = state.volumeChart.addLineSeries({ color: '#cbd5e1', lineWidth: 1 });

  window.addEventListener('resize', () => {
    state.priceChart.applyOptions({ width: els.priceChart.clientWidth });
    state.volumeChart.applyOptions({ width: els.volumeChart.clientWidth });
  });
}

function sma(values, period) {
  return values.map((_, index) => {
    if (index < period - 1) return null;
    const window = values.slice(index - period + 1, index + 1);
    return window.reduce((sum, value) => sum + value, 0) / period;
  });
}

function ema(values, period) {
  const result = Array(values.length).fill(null);
  if (values.length < period) return result;
  const multiplier = 2 / (period + 1);
  const first = values.slice(0, period).reduce((sum, value) => sum + value, 0) / period;
  result[period - 1] = first;
  for (let index = period; index < values.length; index += 1) {
    result[index] = (values[index] - result[index - 1]) * multiplier + result[index - 1];
  }
  return result;
}

function rsi(values, period = 14) {
  const result = Array(values.length).fill(null);
  if (values.length <= period) return result;

  let gain = 0;
  let loss = 0;
  for (let index = 1; index <= period; index += 1) {
    const change = values[index] - values[index - 1];
    if (change >= 0) gain += change;
    else loss -= change;
  }

  let avgGain = gain / period;
  let avgLoss = loss / period;
  result[period] = avgLoss === 0 ? 100 : 100 - 100 / (1 + avgGain / avgLoss);

  for (let index = period + 1; index < values.length; index += 1) {
    const change = values[index] - values[index - 1];
    const currentGain = Math.max(change, 0);
    const currentLoss = Math.max(-change, 0);
    avgGain = (avgGain * (period - 1) + currentGain) / period;
    avgLoss = (avgLoss * (period - 1) + currentLoss) / period;
    result[index] = avgLoss === 0 ? 100 : 100 - 100 / (1 + avgGain / avgLoss);
  }
  return result;
}

function macd(values, fast = 12, slow = 26, signalPeriod = 9) {
  const fastEma = ema(values, fast);
  const slowEma = ema(values, slow);
  const line = values.map((_, index) => {
    if (fastEma[index] === null || slowEma[index] === null) return null;
    return fastEma[index] - slowEma[index];
  });

  const cleanLine = line.map((value) => value ?? 0);
  const signal = ema(cleanLine, signalPeriod).map((value, index) => line[index] === null ? null : value);
  const histogram = line.map((value, index) => value === null || signal[index] === null ? null : value - signal[index]);
  return { line, signal, histogram };
}

function stddev(values) {
  const mean = values.reduce((sum, value) => sum + value, 0) / values.length;
  const variance = values.reduce((sum, value) => sum + (value - mean) ** 2, 0) / values.length;
  return Math.sqrt(variance);
}

function bollinger(values, period = 20, mult = 2) {
  return values.map((_, index) => {
    if (index < period - 1) return { middle: null, upper: null, lower: null };
    const window = values.slice(index - period + 1, index + 1);
    const middle = window.reduce((sum, value) => sum + value, 0) / period;
    const deviation = stddev(window);
    return { middle, upper: middle + deviation * mult, lower: middle - deviation * mult };
  });
}

function atr(candles, period = 14) {
  const tr = candles.map((candle, index) => {
    if (index === 0) return candle.high - candle.low;
    const prevClose = candles[index - 1].close;
    return Math.max(
      candle.high - candle.low,
      Math.abs(candle.high - prevClose),
      Math.abs(candle.low - prevClose)
    );
  });
  return sma(tr, period);
}

function toLineData(candles, values) {
  return candles
    .map((candle, index) => values[index] === null || !Number.isFinite(values[index]) ? null : ({ time: candle.time, value: values[index] }))
    .filter(Boolean);
}

function calculateIndicators(candles) {
  const closes = candles.map((c) => c.close);
  const volumes = candles.map((c) => c.volume);
  const e9 = ema(closes, 9);
  const e21 = ema(closes, 21);
  const e50 = ema(closes, 50);
  const e200 = ema(closes, 200);
  const r14 = rsi(closes, 14);
  const m = macd(closes);
  const vSma = sma(volumes, 20);
  const bb = bollinger(closes, 20, 2);
  const a14 = atr(candles, 14);
  return { closes, volumes, e9, e21, e50, e200, r14, macd: m, vSma, bb, a14 };
}

function latest(values) {
  for (let index = values.length - 1; index >= 0; index -= 1) {
    if (values[index] !== null && values[index] !== undefined && Number.isFinite(values[index])) return values[index];
  }
  return null;
}

function previous(values) {
  let foundLatest = false;
  for (let index = values.length - 1; index >= 0; index -= 1) {
    if (values[index] !== null && values[index] !== undefined && Number.isFinite(values[index])) {
      if (foundLatest) return values[index];
      foundLatest = true;
    }
  }
  return null;
}


function recentRange(index, candles, lookback = 64) {
  const start = Math.max(0, index - lookback + 1);
  const window = candles.slice(start, index + 1);
  const support = Math.min(...window.map((c) => c.low).filter(Number.isFinite));
  const resistance = Math.max(...window.map((c) => c.high).filter(Number.isFinite));
  const span = resistance - support;
  const close = candles[index]?.close;
  const rangePosition = span > 0 && Number.isFinite(close) ? clamp((close - support) / span, 0, 1) : 0.5;
  return { support, resistance, span, rangePosition };
}

function recentMovePct(index, candles, lookback = 6) {
  const current = candles[index];
  const previousCandle = candles[Math.max(0, index - lookback)];
  if (!current || !previousCandle || !previousCandle.close) return 0;
  return ((current.close - previousCandle.close) / previousCandle.close) * 100;
}

function setupAt(index, candles, indicators, withReasons = false) {
  const last = candles[index];
  const prev = candles[index - 1];
  if (!last || !prev) {
    return { label: 'HOLD', className: 'signal-hold', zone: 'hold', score: 0, confidence: 35, reasons: [] };
  }

  const close = last.close;
  const ema9 = indicators.e9[index];
  const ema21 = indicators.e21[index];
  const ema50 = indicators.e50[index];
  const ema200 = indicators.e200[index];
  const prevEma9 = indicators.e9[index - 1];
  const hist = indicators.macd.histogram[index];
  const prevHist = indicators.macd.histogram[index - 1];
  const rsiValue = indicators.r14[index];
  const volSma = indicators.vSma[index];
  const atrValue = indicators.a14[index];
  const bb = indicators.bb[index] || {};
  const { support, resistance, rangePosition } = recentRange(index, candles, 64);
  const atrPct = atrValue && close ? (atrValue / close) * 100 : 0;
  const recentMove = recentMovePct(index, candles, 6);
  const extensionPct = Number.isFinite(ema21) && close ? ((close - ema21) / close) * 100 : 0;
  const maxReasonableExtension = Math.max(1.2, atrPct * 1.15);
  const nearResistance = Number.isFinite(resistance) && Number.isFinite(atrValue)
    ? (resistance - close) <= Math.max(atrValue * 0.9, close * 0.004)
    : rangePosition >= 0.78;
  const nearSupport = Number.isFinite(support) && Number.isFinite(atrValue)
    ? (close - support) <= Math.max(atrValue * 0.9, close * 0.004)
    : rangePosition <= 0.22;
  const recentlyPumped = recentMove > Math.max(1.5, atrPct * 1.7);
  const recentlyDumped = recentMove < -Math.max(1.5, atrPct * 1.7);
  const green = close > last.open;
  const red = close < last.open;
  const strongVolume = Number.isFinite(volSma) && last.volume > volSma * 1.25;
  const momentumImproving = Number.isFinite(hist) && Number.isFinite(prevHist) && hist > prevHist;
  const momentumFalling = Number.isFinite(hist) && Number.isFinite(prevHist) && hist < prevHist;
  const crossedAboveEma9 = Number.isFinite(ema9) && Number.isFinite(prevEma9) && close > ema9 && prev.close <= prevEma9;
  const crossedBelowEma9 = Number.isFinite(ema9) && Number.isFinite(prevEma9) && close < ema9 && prev.close >= prevEma9;

  let buyScore = 0;
  let sellScore = 0;
  const reasons = [];

  function reason(points, side, title, text) {
    if (side === 'buy') buyScore += points;
    if (side === 'sell') sellScore += points;
    if (withReasons) reasons.push({ points: side === 'sell' ? -points : points, side, title, text });
  }

  function warning(title, text, side = 'neutral') {
    if (withReasons) reasons.push({ points: 0, side, title, text });
  }

  // Buy ideas: prefer pullbacks/reclaims or support bounces, not chasing local highs.
  if (Number.isFinite(ema9) && Number.isFinite(ema21) && ema9 > ema21 && close >= ema21) reason(2, 'buy', 'Bullish EMA structure', 'Fast EMA is above EMA 21 and price is holding the short-term trend.');
  if (Number.isFinite(ema50) && close >= ema50) reason(1, 'buy', 'Above EMA 50', 'Medium trend is still supportive.');
  if (momentumImproving) reason(1, 'buy', 'Momentum improving', 'MACD histogram is improving compared with the previous candle.');
  if (crossedAboveEma9 || (green && close > ema9 && prev.close <= ema9)) reason(2, 'buy', 'Reclaim candle', 'Price is reclaiming the fast EMA instead of chasing a stretched move.');
  if (nearSupport && (green || momentumImproving)) reason(3, 'buy', 'Support bounce area', 'Price is near support and showing early bounce behavior.');
  if (Number.isFinite(rsiValue) && rsiValue >= 35 && rsiValue <= 62) reason(1, 'buy', 'RSI has room', 'RSI is not overbought, so the buy idea is less likely to be a chase.');
  if (Number.isFinite(rsiValue) && rsiValue < 35 && (green || momentumImproving)) reason(1, 'buy', 'Oversold bounce attempt', 'RSI is low, but it needs confirmation from price action.');
  if (strongVolume && green) reason(1, 'buy', 'Green volume confirmation', 'The green candle has volume above the recent average.');
  if (rangePosition < 0.68) reason(1, 'buy', 'Not at local high', 'Price is not sitting at the top of the recent range.');

  // Sell ideas: prefer weakness/rejection, not panic-selling directly into support.
  if (Number.isFinite(ema9) && Number.isFinite(ema21) && ema9 < ema21 && close <= ema21) reason(2, 'sell', 'Bearish EMA structure', 'Fast EMA is below EMA 21 and price is under the short-term trend.');
  if (Number.isFinite(ema50) && close <= ema50) reason(1, 'sell', 'Below EMA 50', 'Medium trend is weak.');
  if (momentumFalling) reason(1, 'sell', 'Momentum weakening', 'MACD histogram is worsening compared with the previous candle.');
  if (crossedBelowEma9 || (red && close < ema9 && prev.close >= ema9)) reason(2, 'sell', 'Lost fast EMA', 'Price lost the fast EMA after trying to hold it.');
  if (nearResistance && (red || momentumFalling)) reason(3, 'sell', 'Resistance rejection area', 'Price is near resistance and showing rejection behavior.');
  if (Number.isFinite(rsiValue) && rsiValue > 65 && (red || momentumFalling)) reason(1, 'sell', 'RSI hot and cooling', 'RSI is high while momentum is starting to weaken.');
  if (strongVolume && red) reason(1, 'sell', 'Red volume confirmation', 'The red candle has volume above the recent average.');
  if (rangePosition > 0.32) reason(1, 'sell', 'Not at local low', 'Price is not already at the bottom of the recent range.');

  // Hard blockers that prevent the dumb behavior: buying tops and selling bottoms.
  const buyBlocked = nearResistance || rangePosition > 0.76 || recentlyPumped || (Number.isFinite(rsiValue) && rsiValue > 68) || extensionPct > maxReasonableExtension;
  const sellBlocked = nearSupport || rangePosition < 0.24 || recentlyDumped || (Number.isFinite(rsiValue) && rsiValue < 32) || extensionPct < -maxReasonableExtension;

  if (buyBlocked) {
    buyScore -= 5;
    warning('Too high to buy', 'The app will not call this a buy when price is near resistance, overbought, or already pumped.', 'sell');
  }
  if (sellBlocked) {
    sellScore -= 5;
    warning('Too low to sell', 'The app will not call this a sell when price is near support, oversold, or already dumped.', 'buy');
  }

  const signedScore = Math.round(buyScore - sellScore);
  let zone = 'hold';
  let label = 'HOLD';
  let className = 'signal-hold';
  let setupStrength = 0;

  if (buyScore >= 6 && buyScore >= sellScore + 2 && !buyBlocked) {
    zone = 'buy';
    label = 'BUY AREA';
    className = 'signal-buy';
    setupStrength = buyScore;
  } else if (sellScore >= 6 && sellScore >= buyScore + 2 && !sellBlocked) {
    zone = 'sell';
    label = 'SELL AREA';
    className = 'signal-sell';
    setupStrength = sellScore;
  } else if (buyScore >= 4 && buyScore >= sellScore + 2 && !buyBlocked) {
    zone = 'buy';
    label = 'WATCHING BUY';
    className = 'signal-buy';
    setupStrength = buyScore;
  } else if (sellScore >= 4 && sellScore >= buyScore + 2 && !sellBlocked) {
    zone = 'sell';
    label = 'WATCHING SELL';
    className = 'signal-sell';
    setupStrength = sellScore;
  } else if (buyBlocked && buyScore > sellScore && (nearResistance || recentlyPumped)) {
    label = 'TOO HIGH TO BUY';
    className = 'signal-hold';
    setupStrength = Math.max(buyScore, sellScore);
  } else if (sellBlocked && sellScore > buyScore && (nearSupport || recentlyDumped)) {
    label = 'TOO LOW TO SELL';
    className = 'signal-hold';
    setupStrength = Math.max(buyScore, sellScore);
  }

  const confidence = Math.min(90, Math.max(35, Math.round(42 + setupStrength * 7 + Math.min(Math.abs(signedScore) * 2, 10))));

  return {
    label,
    className,
    zone,
    score: signedScore,
    buyScore,
    sellScore,
    confidence,
    buyStrength: clamp(Math.round(buyScore), 0, 10),
    sellStrength: clamp(Math.round(sellScore), 0, 10),
    reasons,
    levels: {
      support,
      resistance,
      atr: atrValue,
      bbUpper: bb.upper,
      bbMiddle: bb.middle,
      bbLower: bb.lower,
      quote: state.selectedPair?.displayName?.split('/')[1] || ''
    },
    latest: { close, change: prev ? ((close - prev.close) / prev.close) * 100 : null, rsiValue, ema9, ema21, ema50, ema200, hist, volSma, rangePosition, recentMove, extensionPct, nearSupport, nearResistance, strongVolume, momentumImproving, momentumFalling, buyBlocked, sellBlocked }
  };
}

function scoreAt(index, candles, indicators) {
  return setupAt(index, candles, indicators, false).score;
}

function signalLabelFromScore(score) {
  if (score >= 6) return { label: 'BUY AREA', className: 'signal-buy', zone: 'buy' };
  if (score >= 4) return { label: 'WATCHING BUY', className: 'signal-buy', zone: 'buy' };
  if (score <= -6) return { label: 'SELL AREA', className: 'signal-sell', zone: 'sell' };
  if (score <= -4) return { label: 'WATCHING SELL', className: 'signal-sell', zone: 'sell' };
  return { label: 'HOLD', className: 'signal-hold', zone: 'hold' };
}

function currentChartDetail() {
  return els.chartDetailSelect?.value || state.chartDetail || 'CLEAN';
}

function markerStyleFromLabel(label = '', side = 'NONE') {
  const upper = String(label).toUpperCase();
  if (upper.startsWith('BUY') || side === 'LONG') return { position: 'belowBar', color: '#34d399', shape: 'arrowUp', size: 0.85 };
  if (upper.startsWith('SELL') || side === 'SHORT') return { position: 'aboveBar', color: '#fb7185', shape: 'arrowDown', size: 0.85 };
  if (upper.startsWith('WATCH')) return { position: 'belowBar', color: '#fbbf24', shape: 'circle', size: 0.75 };
  if (upper.startsWith('BLOCKED')) return { position: 'aboveBar', color: '#94a3b8', shape: 'square', size: 0.75 };
  return { position: 'aboveBar', color: '#64748b', shape: 'circle', size: 0.7 };
}



function markerCategory(label = '', side = 'NONE') {
  const upper = String(label).toUpperCase();
  if (upper.startsWith('BUY') || side === 'LONG') return 'BUY';
  if (upper.startsWith('SELL') || side === 'SHORT') return 'SELL';
  if (upper.startsWith('WATCH')) return 'WATCH';
  if (upper.startsWith('BLOCKED')) return 'BLOCKED';
  if (/NO TRADE/.test(upper)) return 'NO_TRADE';
  return 'OTHER';
}

function markerStrength(label = '', side = 'NONE') {
  const category = markerCategory(label, side);
  const upper = String(label).toUpperCase();
  if (upper.includes('CONFIRMED')) return 100;
  if (category === 'BUY' || category === 'SELL') return 80;
  if (category === 'WATCH') return 60;
  if (category === 'BLOCKED') return 35;
  return 10;
}

function applySignalDensityLimiter(rawMarkers = [], detail = currentChartDetail()) {
  if (detail === 'FULL') return rawMarkers.slice(-10);
  const cooldownSeconds = detail === 'SIGNALS' ? 60 * 45 : 60 * 90;
  const kept = [];
  for (const marker of rawMarkers) {
    if (!marker?.time) continue;
    const category = marker.category || markerCategory(marker.originalLabel || marker.text || '', marker.side || 'NONE');
    const lastSameIndex = kept.findLastIndex((item) => item.category === category && Math.abs(Number(marker.time) - Number(item.time)) <= cooldownSeconds);
    if (lastSameIndex >= 0) {
      if ((marker.strength || 0) >= (kept[lastSameIndex].strength || 0)) kept[lastSameIndex] = marker;
      continue;
    }
    kept.push(marker);
  }
  return kept.slice(-(detail === 'SIGNALS' ? 4 : 6));
}

function compactMarkerText(label = '', detail = currentChartDetail()) {
  const upper = String(label).toUpperCase();
  if (detail === 'FULL') return label;
  if (detail === 'CLEAN') {
    if (upper.startsWith('BUY')) return 'BUY';
    if (upper.startsWith('SELL')) return 'SELL';
    if (upper.startsWith('WATCH')) return 'WATCH';
    return '';
  }
  if (upper.startsWith('BUY')) return 'BUY';
  if (upper.startsWith('SELL')) return 'SELL';
  if (upper.startsWith('WATCH')) return 'WATCH';
  if (upper.startsWith('BLOCKED')) return '';
  if (/NO TRADE/.test(upper)) return '';
  return '';
}

function buildSignalMarkers(candles, indicators, signal) {
  if (!els.markersToggle?.checked) return [];
  const latestCandle = candles[candles.length - 1];
  if (!latestCandle) return [];

  const detail = currentChartDetail();
  const latestOnlyMarker = () => {
    const plan = signal.serverTradePlan || state.prediction?.prediction?.tradePlan || null;
    const label = plan?.markerLabel || signal.label;
    if (!label || /^WAIT$/i.test(label)) return [];
    if (/NO TRADE/i.test(label) && detail === 'CLEAN') return [];
    const style = markerStyleFromLabel(label, plan?.side);
    return [{
      time: latestCandle.time,
      ...style,
      text: compactMarkerText(label, detail)
    }];
  };

  if (detail === 'CLEAN') return latestOnlyMarker();

  const outcomeLog = state.prediction?.backtest?.outcomeLog || [];
  const maxMarkers = detail === 'FULL' ? 10 : 5;
  const markers = outcomeLog
    .filter((row) => row?.time && row.marker && !/NO TRADE/i.test(row.marker))
    .slice(-24)
    .map((row) => {
      const category = markerCategory(row.marker);
      return {
        time: row.time,
        ...markerStyleFromLabel(row.marker),
        text: compactMarkerText(row.marker, detail),
        originalLabel: row.marker,
        category,
        strength: markerStrength(row.marker)
      };
    });

  const latest = latestOnlyMarker().map((marker) => ({
    ...marker,
    originalLabel: signal?.serverTradePlan?.markerLabel || signal?.label || marker.text,
    category: markerCategory(signal?.serverTradePlan?.markerLabel || signal?.label || marker.text, signal?.serverTradePlan?.side),
    strength: 120
  }));
  if (latest.length && (!markers.length || markers[markers.length - 1].time !== latest[0].time)) {
    markers.push(latest[0]);
  }
  return applySignalDensityLimiter(markers, detail).map(({ originalLabel, category, strength, side, ...marker }) => marker).slice(-maxMarkers);
}

function clearPriceLines() {
  if (!state.series.candles || !state.priceLines) return;
  for (const line of state.priceLines) {
    try { state.series.candles.removePriceLine(line); } catch (_error) { /* ignore */ }
  }
  state.priceLines = [];
}

function addPriceLine(price, title, color, style = LightweightCharts.LineStyle.Dashed, axisLabelVisible = false) {
  if (!Number.isFinite(price)) return;
  const line = state.series.candles.createPriceLine({
    price,
    color,
    lineWidth: 1,
    lineStyle: style,
    axisLabelVisible,
    title
  });
  state.priceLines.push(line);
}

function updateGraphOverlays(signal) {
  clearPriceLines();
  if (els.levelsToggle?.checked) {
    addPriceLine(signal.levels.support, 'Support', '#34d399');
    addPriceLine(signal.levels.resistance, 'Resistance', '#ff5c8a');
  }
  if (els.bollingerToggle?.checked) {
    addPriceLine(signal.levels.bbUpper, 'BB upper', '#7c3aed', LightweightCharts.LineStyle.Dotted);
    addPriceLine(signal.levels.bbLower, 'BB lower', '#7c3aed', LightweightCharts.LineStyle.Dotted);
  }
}

function averageRecentReturn(candles, lookback = 12) {
  const slice = candles.slice(Math.max(1, candles.length - lookback));
  if (slice.length < 2) return 0;
  let total = 0;
  let count = 0;
  for (let index = 1; index < slice.length; index += 1) {
    const prev = slice[index - 1].close;
    const current = slice[index].close;
    if (prev > 0 && Number.isFinite(prev) && Number.isFinite(current)) {
      total += (current - prev) / prev;
      count += 1;
    }
  }
  return count ? total / count : 0;
}

function buildForecast(candles, indicators, signal, serverPrediction = state.prediction) {
  const last = candles[candles.length - 1];
  const quote = state.selectedPair?.displayName?.split('/')[1] || '';
  const close = last.close;
  if (serverPrediction?.prediction && Number.isFinite(serverPrediction.prediction.target)) {
    const prediction = serverPrediction.prediction;
    const horizonCandles = Number(prediction.horizon || 1);
    const horizonMinutes = horizonCandles * state.interval;
    const confidence = Number(prediction.confidence || 50);
    const biasClass = prediction.bias === 'BULLISH' ? 'positive' : prediction.bias === 'BEARISH' ? 'negative' : 'neutral';
    const bias = prediction.bias === 'BULLISH' ? 'Bullish ensemble forecast' : prediction.bias === 'BEARISH' ? 'Bearish ensemble forecast' : 'Sideways / unclear ensemble forecast';
    const confidenceLabel = confidenceWord(confidence);
    const invalidation = prediction.bias === 'BULLISH' ? prediction.support : prediction.bias === 'BEARISH' ? prediction.resistance : null;
    const horizonText = horizonMinutes < 60 ? `${horizonMinutes} min` : `${Math.round((horizonMinutes / 60) * 10) / 10} hours`;
    return {
      quote,
      close,
      center: prediction.target,
      lower: prediction.lower,
      upper: prediction.upper,
      confidence,
      confidenceLabel,
      bias,
      biasClass,
      invalidation,
      horizonCandles,
      horizonMinutes,
      horizonText,
      driftPct: prediction.predictedReturnPct,
      atrPct: prediction.atrPct,
      direction: prediction.direction,
      probabilityUp: prediction.probabilityUp,
      score: prediction.score,
      model: 'EMA/RSI/MACD/Bollinger/regression ensemble',
      backtest: serverPrediction.backtest || null
    };
  }
  const atrValue = signal.levels.atr || 0;
  const atrPct = close && atrValue ? (atrValue / close) * 100 : 0;
  const horizonCandles = state.interval <= 5 ? 24 : state.interval <= 15 ? 12 : state.interval <= 60 ? 6 : 4;
  const horizonMinutes = horizonCandles * state.interval;
  const emaSpreadPct = signal.latest.ema9 && signal.latest.ema21 && close
    ? ((signal.latest.ema9 - signal.latest.ema21) / close) * 100
    : 0;
  const recentReturnPct = averageRecentReturn(candles, 12) * 100;
  const rawDriftPct = (recentReturnPct * horizonCandles * 0.45) + (emaSpreadPct * 0.6) + (signal.score * 0.18);
  const maxDrift = Math.max(0.4, Math.min(8, atrPct * 2.2 || 2));
  const driftPct = clamp(rawDriftPct, -maxDrift, maxDrift);
  const center = close * (1 + driftPct / 100);
  const range = Math.max(atrValue * Math.sqrt(horizonCandles) * 0.85, close * 0.0025);
  const lower = Math.max(0, center - range);
  const upper = center + range;
  const baseConfidence = Math.min(82, Math.max(34, Math.round(signal.confidence - 12 + Math.min(Math.abs(signal.score) * 2, 10))));
  const threshold = Math.max(0.25, atrPct * 0.25);
  const absDrift = Math.abs(driftPct);
  const isBullish = driftPct > threshold;
  const isBearish = driftPct < -threshold;
  const strengthWord = baseConfidence >= 68 && absDrift > threshold * 2.4 ? 'Strong' : baseConfidence >= 52 && absDrift > threshold * 1.5 ? 'Mild' : 'Slight';
  const bias = isBullish ? `${strengthWord} bullish lean` : isBearish ? `${strengthWord} bearish lean` : 'Sideways / unclear';
  const biasClass = isBullish ? 'positive' : isBearish ? 'negative' : 'neutral';
  const confidenceLabel = confidenceWord(baseConfidence);
  const invalidation = isBullish ? close - Math.max(atrValue * 1.2, close * 0.005) : isBearish ? close + Math.max(atrValue * 1.2, close * 0.005) : null;
  const horizonText = horizonMinutes < 60 ? `${horizonMinutes} min` : `${Math.round((horizonMinutes / 60) * 10) / 10} hours`;

  return { quote, close, center, lower, upper, confidence: baseConfidence, confidenceLabel, bias, biasClass, invalidation, horizonCandles, horizonMinutes, horizonText, driftPct, atrPct };
}

function projectionData(candles, forecast) {
  if (!els.projectionToggle?.checked || !forecast || !Number.isFinite(forecast.center)) return [];
  const last = candles[candles.length - 1];
  const data = [{ time: last.time, value: last.close }];
  const stepSeconds = state.interval * 60;
  for (let index = 1; index <= forecast.horizonCandles; index += 1) {
    const progress = index / forecast.horizonCandles;
    data.push({
      time: last.time + stepSeconds * index,
      value: last.close + (forecast.center - last.close) * progress
    });
  }
  return data;
}

function tradeDecisionDetailTiles(signal, forecast, quote = '') {
  if (!signal) return [];
  const d = realTradingDecision(signal, forecast);
  const plan = signal?.serverTradePlan || null;
  const entryZone = Number.isFinite(d.entryLow) && Number.isFinite(d.entryHigh)
    ? `${convertedMoneyHtml(d.entryLow, quote)} → ${convertedMoneyHtml(d.entryHigh, quote)}`
    : 'No confirmed entry zone';
  const rr = Number.isFinite(d.metrics.rewardRisk) ? `${formatNumber(d.metrics.rewardRisk, 2)}R` : '—';
  const pf = Number.isFinite(d.metrics.profitFactor) ? formatNumber(d.metrics.profitFactor, 2) : '—';
  const hit = Number.isFinite(d.metrics.hitRate) ? `${formatNumber(d.metrics.hitRate * 100, 1)}%` : '—';
  const samples = Number.isFinite(d.metrics.sampleCount) ? formatNumber(d.metrics.sampleCount, 0) : '—';
  const freshnessAge = Number.isFinite(d.metrics.freshness?.dataAgeSeconds) ? `${Math.round(d.metrics.freshness.dataAgeSeconds / 60)}m old` : '—';
  const freshnessMax = Number.isFinite(d.metrics.freshness?.maxAllowedDataAgeSeconds) ? `${Math.round(d.metrics.freshness.maxAllowedDataAgeSeconds / 60)}m max` : '3 candles max';
  const blockers = [
    d.primaryBlocker,
    plan?.blocker,
    ...(plan?.whyThisCouldFail || []),
    ...(d.failed || []).map((gate) => `${gate.label} failed.`),
    ...(signal?.reasons || []).filter((r) => r.points < 0).slice(0, 2).map((r) => r.text)
  ].filter(Boolean);
  const uniqueBlockers = [...new Set(blockers)].slice(0, 4);
  const blockerText = uniqueBlockers.length ? uniqueBlockers.join(' · ') : 'No strict blocker from the closed-candle model. Still confirm directly on Kraken.';
  return [
    `<div class="forecast-tile trade-detail"><span>Decision details</span><strong>${formatNumber(d.readinessScore, 0)} / 100 readiness</strong><p>${escapeHtml(d.readiness)} · ${formatNumber(d.passed, 0)} / ${formatNumber(d.total || 0, 0)} evidence gates passed.</p></div>`,
    `<div class="forecast-tile trade-detail"><span>Entry / invalidation</span><strong>${entryZone}</strong><p>Invalidation: ${moneyOrDash(d.stop, quote)}. Do not chase outside the zone.</p></div>`,
    `<div class="forecast-tile trade-detail"><span>Target / edge</span><strong>${moneyOrDash(d.target, quote)} · ${rr}</strong><p>PF ${escapeHtml(pf)} · hit ${escapeHtml(hit)} · samples ${escapeHtml(samples)}.</p></div>`,
    `<div class="forecast-tile trade-detail"><span>Data freshness</span><strong>${escapeHtml(freshnessAge)}</strong><p>${d.metrics.freshDataOk ? 'Fresh enough' : 'Refresh before acting'} · ${escapeHtml(freshnessMax)}.</p></div>`,
    `<div class="forecast-tile trade-detail trade-detail-wide"><span>Blockers</span><strong>${escapeHtml(d.action)}</strong><p>${escapeHtml(blockerText)}</p></div>`
  ];
}

function renderForecast(forecast, signal = null, quote = '') {
  if (!forecast) return;
  els.forecastBadge.textContent = `${forecast.bias} · ${forecast.confidence}% · ${forecast.confidenceLabel}`;
  els.forecastBadge.className = `badge ${forecast.biasClass}`;
  const backtest = forecast.backtest;
  const backtestText = backtest && Number.isFinite(backtest.hitRate)
    ? `${(backtest.hitRate * 100).toFixed(1)}% hit-rate over ${backtest.samples} recent samples`
    : 'Not enough backtest samples yet';
  const plan = state.prediction?.prediction?.tradePlan || null;
  const calibration = state.prediction?.prediction?.calibration || plan?.calibration || null;
  const calibrationText = calibration && calibration.samples
    ? `Bucket ${escapeHtml(calibration.label)} measured ${(calibration.hitRate * 100).toFixed(1)}% hit-rate from ${calibration.samples} samples`
    : 'Calibration bucket not yet large enough for a measured hit-rate';
  const pnlText = backtest?.strategy && Number.isFinite(backtest.strategy.avgReturnPct)
    ? `After-cost avg ${backtest.strategy.avgReturnPct.toFixed(3)}% · PF ${Number.isFinite(backtest.strategy.profitFactor) ? backtest.strategy.profitFactor.toFixed(2) : '—'}`
    : 'No after-cost P/L sample yet';
  const setupProofText = plan
    ? `${plan.qualityLevel || 'Blocked'} · ${plan.setupType || 'No setup'} · ${plan.regime?.label || 'Regime unknown'}`
    : forecast.bias;
  const modelText = forecast.model || 'EMA spread, MACD/RSI score, recent candles and ATR volatility';
  const details = tradeDecisionDetailTiles(signal, forecast, quote);
  els.forecastBody.innerHTML = [
    `<div class="forecast-tile"><span>Setup state</span><strong class="${forecast.biasClass}">${escapeHtml(plan?.state || forecast.bias)} · ${forecast.confidence}%</strong><p>${escapeHtml(setupProofText)}. ${escapeHtml(calibrationText)}. Based on ${escapeHtml(modelText)}.</p></div>`,
    `<div class="forecast-tile"><span>Window</span><strong>Next ${escapeHtml(forecast.horizonText)}</strong><p>Using the selected ${escapeHtml(els.timeframeSelect.options[els.timeframeSelect.selectedIndex].text)} chart.</p></div>`,
    `<div class="forecast-tile"><span>Estimated range</span><strong>${convertedMoneyHtml(forecast.lower, forecast.quote)} → ${convertedMoneyHtml(forecast.upper, forecast.quote)}</strong><p>Range expands when ATR volatility is higher.</p></div>`,
    `<div class="forecast-tile"><span>Backtest</span><strong>${escapeHtml(backtestText)}</strong><p>${backtest && Number.isFinite(backtest.rmse) ? `MAE ${convertedMoneyHtml(backtest.mae, forecast.quote)} · RMSE ${convertedMoneyHtml(backtest.rmse, forecast.quote)} · ${escapeHtml(pnlText)}` : 'Measured on Kraken OHLC when available.'}</p></div>`,
    `<div class="forecast-tile"><span>Closed-candle status</span><strong>${forecast.invalidation ? convertedMoneyHtml(forecast.invalidation, forecast.quote) : 'No clean level'}</strong><p>${escapeHtml(state.closedCandleStatus || 'Latest Kraken candle is treated as forming and omitted from signal/backtest decisions.')} · ${state.prediction?.closedCandles || state.candles.length} closed candles.</p></div>`,
    ...details
  ].join('');
  applyShowMore(els.forecastBody, 4, 'Show', 'Show fewer details');
}

function buildSignal(candles, indicators, serverPrediction = state.prediction) {
  const current = setupAt(candles.length - 1, candles, indicators, true);
  const plan = serverPrediction?.prediction?.tradePlan || null;
  if (plan) {
    current.serverTradePlan = plan;
    current.label = tradePlanLabel(plan, current.label);
    current.zone = plan.state === 'CONFIRMED' && plan.side === 'LONG' ? 'buy' : plan.state === 'CONFIRMED' && plan.side === 'SHORT' ? 'sell' : plan.state === 'SETUP_FORMING' ? 'watch' : 'hold';
    current.className = current.zone === 'buy' ? 'signal-buy' : current.zone === 'sell' ? 'signal-sell' : 'signal-hold';
    current.confidence = Number(serverPrediction.prediction.confidence || current.confidence);
    current.qualityLevel = plan.qualityLevel || 'Blocked';
    current.regime = plan.regime || serverPrediction.prediction.regime || null;
    current.gates = plan.gates || [];
    current.reasons = [
      { points: 0, side: 'neutral', title: plan.setupType || 'Setup type', text: plan.setupTypeId === 'chop_no_trade' ? 'No named setup is confirmed from closed candles.' : `Server trade plan is the source of truth: ${plan.markerLabel || plan.state}.` },
      ...(plan.blocker ? [{ points: 0, side: 'neutral', title: 'Why not confirmed', text: plan.blocker }] : []),
      ...(current.reasons || [])
    ];
  }
  const close = current.latest.close;
  const volatility = current.levels.atr && close ? (current.levels.atr / close) * 100 : null;
  let risk = 'Medium';
  if (volatility !== null && volatility > 6) risk = 'High';
  if (volatility !== null && volatility < 2) risk = 'Lower';

  let riskNote = volatility !== null ? `ATR volatility near ${volatility.toFixed(2)}% of price.` : 'Not enough data for ATR yet.';
  if (current.label.includes('TOO HIGH')) riskNote = 'Price is stretched upward. The safer move is waiting for a pullback or a clearer area.';
  if (current.label.includes('TOO LOW')) riskNote = 'Price is stretched downward. Avoid panic-selling directly into support.';

  return {
    ...current,
    risk,
    riskNote
  };
}

function updateCharts(candles, indicators, signal, forecast, options = {}) {
  const { preserveView = false, focusLatest = true } = options;
  const savedRange = preserveView ? captureVisibleRange() : null;

  const candleData = candles.map((c) => ({
    time: c.time,
    open: c.open,
    high: c.high,
    low: c.low,
    close: c.close
  }));
  const chartPriceFormat = priceFormatForChart();
  state.series.candles.applyOptions({ priceFormat: chartPriceFormat, lastValueVisible: true, priceLineVisible: true });
  state.series.ema9.applyOptions({ priceFormat: chartPriceFormat });
  state.series.ema21.applyOptions({ priceFormat: chartPriceFormat });
  state.series.ema50.applyOptions({ priceFormat: chartPriceFormat });
  state.series.projection.applyOptions({ priceFormat: chartPriceFormat });
  state.priceChart.applyOptions({ rightPriceScale: { visible: true, minimumWidth: 88, ticksVisible: true, borderVisible: true } });
  state.series.candles.setData(candleData);

  if (els.emaToggle?.checked) {
    state.series.ema21.setData(toLineData(candles, indicators.e21));
    state.series.ema50.setData(toLineData(candles, indicators.e50));
  } else {
    state.series.ema21.setData([]);
    state.series.ema50.setData([]);
  }
  if (els.emaToggle?.checked && els.ema9Toggle?.checked) {
    state.series.ema9.setData(toLineData(candles, indicators.e9));
  } else {
    state.series.ema9.setData([]);
  }

  state.series.candles.setMarkers(buildSignalMarkers(candles, indicators, signal));
  updateGraphOverlays(signal);
  state.series.projection.setData(projectionData(candles, forecast));

  const volumes = candles.map((c) => c.volume);
  const p95 = percentile(volumes, 0.95) || 0;
  const cap = p95 > 0 ? p95 * 3 : null;
  const volumeData = candles.map((c) => ({
    time: c.time,
    value: cap ? Math.min(c.volume, cap) : c.volume,
    color: c.close >= c.open ? 'rgba(52, 211, 153, 0.55)' : 'rgba(255, 92, 138, 0.55)'
  }));
  state.series.volume.setData(volumeData);
  state.series.volumeSma.setData(toLineData(candles, indicators.vSma).map((item) => cap ? { ...item, value: Math.min(item.value, cap) } : item));

  if (preserveView) {
    restoreVisibleRange(savedRange);
  } else if (focusLatest) {
    focusLatestCandles(forecast?.horizonCandles || 0);
  }
}

function row(label, value, valueClass = '') {
  return `<div class="row"><span>${label}</span><strong class="${valueClass}">${value}</strong></div>`;
}

// In-card progressive disclosure: keep a box in its original position but only show
// the top `defaultCount` rows by default, with a "Show more / Show less" toggle inside
// the same box. `container` should already be filled with its full set of row elements.
function applyShowMore(container, defaultCount = 5, moreLabel = 'Show more', lessLabel = 'Show less') {
  if (!container) return;
  // Remove any previous toggle from a prior render so re-rendering stays clean.
  const prev = container.parentElement?.querySelector(':scope > .show-more-toggle');
  if (prev) prev.remove();

  const rows = Array.from(container.children);
  if (rows.length <= defaultCount) return;

  const hiddenCount = rows.length - defaultCount;
  rows.forEach((el, i) => {
    if (i >= defaultCount) el.classList.add('disclosure-hidden');
  });

  const toggle = document.createElement('button');
  toggle.type = 'button';
  toggle.className = 'show-more-toggle';
  toggle.setAttribute('aria-expanded', 'false');
  toggle.textContent = `${moreLabel} ${hiddenCount} more ▾`;

  toggle.addEventListener('click', () => {
    const expanded = toggle.getAttribute('aria-expanded') === 'true';
    rows.forEach((el, i) => {
      if (i >= defaultCount) el.classList.toggle('disclosure-hidden', expanded);
    });
    toggle.setAttribute('aria-expanded', expanded ? 'false' : 'true');
    toggle.textContent = expanded ? `${moreLabel} ${hiddenCount} more ▾` : `${lessLabel} ▴`;
  });

  // Place the toggle right after the container, inside the same box.
  container.insertAdjacentElement('afterend', toggle);
}

function decisionText(signal) {
  if (signal.label?.startsWith('NO TRADE')) return signal.serverTradePlan?.blocker || 'No valid trade plan from the current closed-candle backtest';
  if (signal.label?.startsWith('BLOCKED')) return signal.serverTradePlan?.blocker || 'A risk or evidence gate blocked this setup.';
  if (signal.label?.startsWith('WATCH')) return 'Setup is forming, but strict gates have not confirmed an action signal.';
  if (signal.label?.startsWith('BUY')) return 'Confirmed closed-candle buy setup from the server trade plan.';
  if (signal.label?.startsWith('SELL')) return 'Confirmed closed-candle sell/avoid setup from the server trade plan.';
  if (signal.label === 'WAIT') return 'Wait for a closed-candle setup before acting';
  if (signal.label === 'SETUP FORMING LONG') return 'Long setup forming from closed candles; validate manually';
  if (signal.label === 'SETUP FORMING SHORT') return 'Short setup forming from closed candles; validate manually';
  if (signal.label === 'HOLD') return 'No clean trade right now';
  if (signal.label === 'TOO HIGH TO BUY') return 'Wait for a pullback before buying';
  if (signal.label === 'TOO LOW TO SELL') return 'Avoid panic-selling into support';
  if (signal.label === 'WATCHING BUY') return 'Possible buy forming, but not clean yet';
  if (signal.label === 'WATCHING SELL') return 'Possible sell warning, but not clean yet';
  if (signal.label === 'BUY AREA') return 'Price is in a possible buy area';
  if (signal.label === 'SELL AREA') return 'Price is in a possible sell area';
  return 'Mixed market';
}

function buildMarketPressure(depth, ticker) {
  if (!depth || !Array.isArray(depth.bids) || !Array.isArray(depth.asks) || !depth.bids.length || !depth.asks.length) return null;
  const bestBid = Number.isFinite(ticker?.bid) ? ticker.bid : depth.bids[0].price;
  const bestAsk = Number.isFinite(ticker?.ask) ? ticker.ask : depth.asks[0].price;
  const mid = bestBid && bestAsk ? (bestBid + bestAsk) / 2 : ticker?.last;
  const spreadPct = mid ? ((bestAsk - bestBid) / mid) * 100 : null;
  const bidWindow = depth.bids.filter((row) => row.price >= mid * 0.99);
  const askWindow = depth.asks.filter((row) => row.price <= mid * 1.01);
  const bidNotional = bidWindow.reduce((sum, row) => sum + row.price * row.volume, 0);
  const askNotional = askWindow.reduce((sum, row) => sum + row.price * row.volume, 0);
  const total = bidNotional + askNotional;
  const buyPressure = total > 0 ? (bidNotional / total) * 100 : null;
  const biggestBid = depth.bids.slice(0, 12).reduce((max, row) => row.price * row.volume > (max.price * max.volume || 0) ? row : max, depth.bids[0]);
  const biggestAsk = depth.asks.slice(0, 12).reduce((max, row) => row.price * row.volume > (max.price * max.volume || 0) ? row : max, depth.asks[0]);
  const bidWallValue = biggestBid.price * biggestBid.volume;
  const askWallValue = biggestAsk.price * biggestAsk.volume;
  const pressureText = buyPressure === null ? 'Unknown' : buyPressure >= 58 ? 'Buy side heavier' : buyPressure <= 42 ? 'Sell side heavier' : 'Balanced';
  const liquidity = !Number.isFinite(spreadPct) ? 'Unknown' : spreadPct > 0.5 ? 'Thin' : spreadPct > 0.15 ? 'Okay' : 'Good';
  const wallText = askWallValue > bidWallValue * 1.35 ? 'Sell wall nearby' : bidWallValue > askWallValue * 1.35 ? 'Buy wall nearby' : 'Walls balanced';
  return { bestBid, bestAsk, spreadPct, buyPressure, bidNotional, askNotional, liquidity, pressureText, wallText, biggestBid, biggestAsk };
}

function renderVolumeMarketPressure(signal, quote) {
  if (!els.volumeSummary) return;
  const last = state.candles[state.candles.length - 1];
  const avg = signal.latest.volSma;
  const pressure = buildMarketPressure(state.depth, state.ticker);
  const volumeState = !Number.isFinite(avg) || avg <= 0 ? 'Need more data' : last.volume >= avg * 1.4 ? 'High volume' : last.volume <= avg * 0.35 ? 'Quiet volume' : 'Normal volume';
  const dataWarning = !Number.isFinite(avg) || avg <= 0 || last.volume <= avg * 0.08 ? 'Low data quality — signal may be weak.' : '';
  const ageText = Number.isFinite(state.dataAgeSeconds) ? `${Math.round(state.dataAgeSeconds / 60)}m old` : '—';

  els.volumeSummary.innerHTML = [
    `<div class="summary-pill"><span>Volume</span><strong>${volumeState}</strong></div>`,
    `<div class="summary-pill"><span>Spread</span><strong>${pressure && Number.isFinite(pressure.spreadPct) ? pressure.spreadPct.toFixed(3) + '%' : '—'}</strong></div>`,
    `<div class="summary-pill"><span>Pressure</span><strong>${pressure ? pressure.pressureText : 'Loading'}</strong></div>`,
    `<div class="summary-pill"><span>Liquidity</span><strong>${pressure ? pressure.liquidity : '—'}</strong></div>`,
    `<div class="summary-pill"><span>Closed candles</span><strong>${state.prediction?.closedCandles || state.candles.length}</strong></div>`,
    `<div class="summary-pill"><span>Data age</span><strong>${ageText}</strong></div>`,
    `<div class="summary-pill"><span>Candle status</span><strong>${state.closedCandleStatus ? 'Closed only' : '—'}</strong></div>`,
    dataWarning ? `<div class="summary-warning">${dataWarning}</div>` : ''
  ].filter(Boolean).join('');
  applyShowMore(els.volumeSummary, 4, 'Show', 'Show fewer stats');

  if (!els.orderBook) return;
  if (!pressure) {
    els.orderBook.innerHTML = '<p class="small muted">Order book data not available yet.</p>';
    return;
  }
  // V10.4 F-002/F-017/F-018: order-book volume shown as base amount plus quote notional
  // when the row's price is finite. Never render naked numbers.
  const bookBase = baseSymbolFromPair(state.selectedPair);
  const renderBookRow = (row, cls) => {
    const volText = escapeHtml(formatBaseVolume(row.volume, bookBase, 4));
    const notional = formatQuoteNotional(row.volume, row.price, quote);
    const notionalHtml = notional ? `<span class="sub-price">${escapeHtml(notional)}</span>` : '';
    return `<div class="book-row ${cls}"><span>${convertedMoneyHtml(row.price, quote)}</span><strong>${volText}${notionalHtml}</strong></div>`;
  };
  const bidRows = state.depth.bids.slice(0, 5).map((row) => renderBookRow(row, 'positive')).join('');
  const askRows = state.depth.asks.slice(0, 5).map((row) => renderBookRow(row, 'negative')).join('');
  els.orderBook.innerHTML = `
    <div class="orderbook-summary"><strong>${pressure.wallText}</strong><span>Buy pressure ${pressure.buyPressure?.toFixed(0) ?? '—'}%</span></div>
    <div class="orderbook-columns"><div><h3>Bids / buyers</h3>${bidRows}</div><div><h3>Asks / sellers</h3>${askRows}</div></div>
  `;
}

function renderAreaZones(signal, quote) {
  if (!els.areaZones) return;
  const atrValue = signal.levels.atr || 0;
  const buyLow = signal.levels.support;
  const buyHigh = Number.isFinite(buyLow) ? buyLow + atrValue * 0.8 : null;
  const sellHigh = signal.levels.resistance;
  const sellLow = Number.isFinite(sellHigh) ? sellHigh - atrValue * 0.8 : null;
  els.areaZones.innerHTML = [
    row('Potential support area', Number.isFinite(buyLow) && Number.isFinite(buyHigh) ? `${convertedMoneyHtml(buyLow, quote)} → ${convertedMoneyHtml(buyHigh, quote)}` : '—'),
    row('Chase-risk area', Number.isFinite(sellLow) ? `Above ${convertedMoneyHtml(sellLow, quote)}` : '—', signal.latest.nearResistance ? 'negative' : ''),
    row('Potential sell/avoid area', Number.isFinite(sellLow) && Number.isFinite(sellHigh) ? `${convertedMoneyHtml(sellLow, quote)} → ${convertedMoneyHtml(sellHigh, quote)}` : '—'),
    row('Risk area', signal.latest.nearSupport ? 'Near support — do not panic sell' : signal.latest.nearResistance ? 'Near resistance — do not chase buy' : 'Middle of range')
  ].join('');
}

function renderWhyNotBuy(signal) {
  if (!els.whyNotBuy) return;
  const items = [];
  if (signal.label === 'BUY AREA') items.push(['positive', 'Possible buy area', 'The app sees a cleaner buy area than usual, but still use your own confirmation.']);
  if (!signal.latest.nearSupport) items.push(['neutral', 'Not near support', 'Price is not sitting in the cleanest discount area.']);
  if (signal.latest.nearResistance) items.push(['negative', 'Close to resistance', 'Buying here can become chasing the top of the local range.']);
  if (Number.isFinite(signal.latest.rsiValue) && signal.latest.rsiValue > 65) items.push(['negative', 'RSI is hot', 'Price may already be stretched upward.']);
  if (Number.isFinite(signal.latest.ema9) && Number.isFinite(signal.latest.ema21) && signal.latest.ema9 < signal.latest.ema21) items.push(['negative', 'Short trend is weak', 'EMA 9 is below EMA 21.']);
  if (!signal.latest.strongVolume) items.push(['neutral', 'Volume is not strong', 'There is no clear volume push behind the move right now.']);
  if (!items.length) items.push(['positive', 'No major buy blocker', 'Nothing obvious is blocking a buy idea, but this still is not financial advice.']);
  els.whyNotBuy.innerHTML = items.map(([cls, title, text]) => `<div class="reason-chip"><strong class="${cls}">${escapeHtml(title)}</strong><span>${escapeHtml(text)}</span></div>`).join('');
  applyShowMore(els.whyNotBuy, 3, 'Show', 'Show fewer reasons');
}

function renderTradeChecklist(signal) {
  if (!els.tradeChecklist) return;
  if (Array.isArray(signal.gates) && signal.gates.length) {
    els.tradeChecklist.innerHTML = [
      `<div class="check-row checked"><span>•</span><strong>Quality ${escapeHtml(signal.serverTradePlan?.qualityLevel || 'Blocked')}</strong></div>`,
      ...signal.gates.map((gate) => `<div class="check-row ${gate.passed ? 'checked' : ''}"><span>${gate.passed ? '✓' : '○'}</span><strong>${escapeHtml(gate.label)}</strong></div>`),
      ...(signal.serverTradePlan?.whyThisCouldFail || []).slice(0, 4).map((text) => `<div class="check-row"><span>!</span><strong>${escapeHtml(text)}</strong></div>`)
    ].join('');
    applyShowMore(els.tradeChecklist, 5, 'Show', 'Show fewer gates');
    return;
  }
  const checks = [
    ['Near a good buy area', signal.latest.nearSupport || signal.latest.rangePosition < 0.35],
    ['Not too high in the range', signal.latest.rangePosition < 0.70],
    ['RSI is not overheated', !Number.isFinite(signal.latest.rsiValue) || signal.latest.rsiValue < 65],
    ['Momentum is improving', Boolean(signal.latest.momentumImproving)],
    ['Volume supports the move', Boolean(signal.latest.strongVolume)],
    ['Medium trend is not weak', Number.isFinite(signal.latest.ema50) ? signal.latest.close >= signal.latest.ema50 : false]
  ];
  els.tradeChecklist.innerHTML = checks.map(([label, ok]) => `<div class="check-row ${ok ? 'checked' : ''}"><span>${ok ? '✓' : '○'}</span><strong>${escapeHtml(label)}</strong></div>`).join('');
  applyShowMore(els.tradeChecklist, 5, 'Show', 'Show fewer gates');
}


function gateStats(gates = []) {
  const list = Array.isArray(gates) ? gates : [];
  const passed = list.filter((g) => g?.passed).length;
  return { passed, total: list.length, failed: list.filter((g) => !g?.passed) };
}

function moneyOrDash(value, quote) {
  return Number.isFinite(Number(value)) ? convertedMoneyHtml(Number(value), quote) : '—';
}

function currentPriceInEntryZone(plan, signal) {
  const close = Number(signal?.latest?.close || plan?.entry);
  const low = Number(plan?.entryZoneLow);
  const high = Number(plan?.entryZoneHigh);
  if (!Number.isFinite(close) || !Number.isFinite(low) || !Number.isFinite(high)) return false;
  return close >= Math.min(low, high) && close <= Math.max(low, high);
}

function realTradingDecision(signal, forecast) {
  const label = String(signal?.label || 'HOLD').toUpperCase();
  const plan = signal?.serverTradePlan || null;
  const confidence = Number(forecast?.confidence ?? signal?.confidence ?? 0);
  const gates = Array.isArray(signal?.gates) ? signal.gates : [];
  const { passed, total, failed } = gateStats(gates);
  const passRatio = total ? passed / total : 0;
  const side = String(plan?.side || signal?.zone || 'NONE').toUpperCase();
  const stateName = String(plan?.state || '').toUpperCase();
  const rewardRisk = Number(plan?.rewardRisk);
  const profitFactor = Number(plan?.profitFactor);
  const sampleCount = Number(plan?.sampleCount);
  const hitRate = Number(plan?.historicalHitRate);
  const baselineHitRate = Number(plan?.baselineHitRate);
  const liquidityOk = plan?.liquidity ? Boolean(plan.liquidity.ok) : null;
  const freshness = plan?.executionFreshness || state.prediction?.freshness || null;
  const freshDataOk = freshness ? Boolean(freshness.freshDataOk) : false;
  const inEntryZone = currentPriceInEntryZone(plan, signal);
  const strictFailures = failed.filter((gate) => ['closed_candle', 'fresh_data', 'named_setup', 'similar_samples', 'profit_factor', 'hit_rate_vs_baseline', 'reward_risk', 'liquidity', 'higher_timeframe', 'regime'].includes(gate.id));
  const dataQualityOk = total >= 9 && freshDataOk && Number.isFinite(sampleCount) && sampleCount >= 80 && Number.isFinite(profitFactor) && profitFactor >= 1.3 && Number.isFinite(hitRate) && Number.isFinite(baselineHitRate) && hitRate >= baselineHitRate + 0.08;
  const confirmedServerSetup = stateName === 'CONFIRMED' && total > 0 && failed.length === 0;
  const strongEvidence = confirmedServerSetup && dataQualityOk && confidence >= 70 && passRatio >= 1 && Number.isFinite(rewardRisk) && rewardRisk >= 1.8 && inEntryZone;
  const watchEvidence = (stateName === 'SETUP_FORMING' || /WATCHING|SETUP FORMING/.test(label)) && confidence >= 58 && strictFailures.length <= 2;

  let action = 'WAIT / NO CLEAN TRADE';
  let tone = 'neutral';
  let readiness = 'Not trade-ready';
  let readinessScore = Math.round(Math.max(0, Math.min(100, confidence * 0.35 + passRatio * 45 + (Number.isFinite(rewardRisk) ? Math.min(rewardRisk, 3) * 5 : 0) + (dataQualityOk ? 10 : 0))));
  let subtext = 'No closed-candle setup has passed every strict real-use gate. Waiting is a valid trading decision.';
  let primaryBlocker = failed[0]?.label || plan?.blocker || null;

  if (confirmedServerSetup && !inEntryZone) {
    action = 'WAIT — PRICE OUTSIDE ENTRY ZONE';
    tone = 'neutral';
    readiness = 'Setup exists, price location invalid';
    readinessScore = Math.min(readinessScore, 74);
    subtext = 'The model found a setup, but the current price is outside the planned entry zone. Do not chase it.';
    primaryBlocker = 'Current price is outside the entry zone.';
  } else if (strongEvidence && side === 'LONG') {
    action = 'BUY SETUP CONFIRMED';
    tone = 'positive';
    readiness = 'Trade-ready only if your personal risk size is acceptable';
    readinessScore = Math.max(readinessScore, 90);
    subtext = 'Closed-candle setup, backtest edge, reward/risk, liquidity, higher-timeframe, sample-size, and entry-zone gates all passed.';
    primaryBlocker = null;
  } else if (strongEvidence && side === 'SHORT') {
    action = 'SELL / EXIT SETUP CONFIRMED';
    tone = 'negative';
    readiness = 'Exit-ready if you already hold this asset';
    readinessScore = Math.max(readinessScore, 88);
    subtext = 'The model sees a confirmed downside/avoid-long setup. For spot trading, read this as reduce risk or avoid new buys.';
    primaryBlocker = null;
  } else if (confirmedServerSetup && !dataQualityOk) {
    action = side === 'LONG' ? 'WATCH BUY — EDGE NOT STRONG ENOUGH' : side === 'SHORT' ? 'WATCH EXIT — EDGE NOT STRONG ENOUGH' : 'WAIT / NO CLEAN TRADE';
    tone = 'neutral';
    readiness = 'Setup passed basic gates, but real-use edge is not strong enough';
    readinessScore = Math.min(readinessScore, 78);
    subtext = 'A setup exists, but stricter real-money thresholds need more samples, stronger profit factor, better baseline edge, or higher confidence.';
    primaryBlocker = primaryBlocker || 'Real-use evidence thresholds not strong enough.';
  } else if (watchEvidence && side === 'LONG') {
    action = 'WATCH BUY — WAIT FOR CONFIRMATION';
    tone = 'neutral';
    readiness = 'Setup forming, not ready';
    readinessScore = Math.min(readinessScore, 72);
    subtext = 'A buy idea is forming, but strict real-use gates are still missing. Do not enter until confirmation appears.';
  } else if (watchEvidence && side === 'SHORT') {
    action = 'WATCH EXIT — WAIT FOR CONFIRMATION';
    tone = 'neutral';
    readiness = 'Risk warning forming, not confirmed';
    readinessScore = Math.min(readinessScore, 72);
    subtext = 'A risk-off idea is forming, but it is not confirmed enough to act on by itself.';
  } else if (/SELL AREA|SHORT|EXIT/.test(label) || stateName === 'NO_TRADE' && side === 'SHORT') {
    action = 'EXIT / AVOID NEW BUY';
    tone = 'negative';
    readiness = 'Risk-off warning';
    readinessScore = Math.min(readinessScore, 64);
    subtext = 'The chart is warning against fresh long entries. If already long, review stop, invalidation, or profit-taking.';
  } else if (/TOO HIGH/.test(label)) {
    action = 'DO NOT CHASE BUY';
    tone = 'negative';
    readiness = 'Chase risk';
    readinessScore = Math.min(readinessScore, 45);
    subtext = 'Price is extended or near resistance. Wait for pullback, retest, or a cleaner level.';
  } else if (/TOO LOW/.test(label)) {
    action = 'DO NOT PANIC SELL';
    tone = 'neutral';
    readiness = 'Late-sell risk';
    readinessScore = Math.min(readinessScore, 52);
    subtext = 'Price is near a local low/support area. Selling here can mean reacting late.';
  } else if (/BUY AREA|LONG/.test(label)) {
    action = 'WATCH ONLY — BUY NOT CONFIRMED';
    tone = 'neutral';
    readiness = 'Local buy area, strict gates missing';
    readinessScore = Math.min(readinessScore, 68);
    subtext = 'The frontend sees a possible buy area, but the strict server trade plan has not confirmed it.';
  }

  const stop = Number.isFinite(Number(plan?.invalidation)) ? Number(plan.invalidation)
    : Number.isFinite(Number(plan?.stop)) ? Number(plan.stop)
      : tone === 'positive' && Number.isFinite(Number(signal?.levels?.support)) ? Number(signal.levels.support) : null;
  const target = Number.isFinite(Number(plan?.target)) ? Number(plan.target)
    : tone === 'positive' && Number.isFinite(Number(signal?.levels?.resistance)) ? Number(signal.levels.resistance) : null;
  const entryLow = Number.isFinite(Number(plan?.entryZoneLow)) ? Number(plan.entryZoneLow) : null;
  const entryHigh = Number.isFinite(Number(plan?.entryZoneHigh)) ? Number(plan.entryZoneHigh) : null;
  const metrics = { rewardRisk, profitFactor, sampleCount, hitRate, baselineHitRate, liquidityOk, inEntryZone, freshDataOk, freshness, dataQualityOk };
  return { action, tone, subtext, confidence, passed, total, failed, stop, target, entryLow, entryHigh, readiness, readinessScore, primaryBlocker, metrics, stateName, side };
}

function updateCurrentWatchlistSignal(signal) {
  if (!state.selectedPair) return;
  state.watchlistStats[state.selectedPair.id] = {
    ...(state.watchlistStats[state.selectedPair.id] || {}),
    signal: signal.label,
    quote: state.selectedPair.displayName?.split('/')[1] || ''
  };
  renderWatchlist();
}

function updateUI(signal, indicators) {
  const pair = state.selectedPair;
  const quote = pair?.displayName?.split('/')[1] || '';
  const ticker = state.ticker;
  const last = state.candles[state.candles.length - 1];
  const first = state.candles[0];
  const rangeChange = first ? ((last.close - first.close) / first.close) * 100 : null;
  const todayChange = ticker?.openToday ? ((ticker.last - ticker.openToday) / ticker.openToday) * 100 : rangeChange;

  els.selectedTitle.textContent = `${pair.displayName} · ${els.timeframeSelect.options[els.timeframeSelect.selectedIndex].text} · ${timezoneLabel()}`;
  const executiveDecision = realTradingDecision(signal, buildForecast(state.candles, indicators, signal, state.prediction));
  els.signalCard.className = `metric-card large-signal ${executiveDecision.tone === 'positive' ? 'signal-buy' : executiveDecision.tone === 'negative' ? 'signal-sell' : 'signal-hold'}`;
  els.signalText.textContent = executiveDecision.action;
  const plan = signal.serverTradePlan || null;
  const proofLine = plan
    ? `Setup ${escapeHtml(plan.setupType || '—')} · Quality ${escapeHtml(plan.qualityLevel || 'Blocked')} · Samples ${escapeHtml(plan.sampleCount ?? '—')} · PF ${Number.isFinite(plan.profitFactor) ? plan.profitFactor.toFixed(2) : '—'} · Hit ${Number.isFinite(plan.historicalHitRate) ? (plan.historicalHitRate * 100).toFixed(1) + '%' : '—'} · Regime ${escapeHtml(plan.regime?.label || '—')}`
    : `Closed-candle model confidence ${signal.confidence}% · Buy strength ${signal.buyStrength}/10 · Sell strength ${signal.sellStrength}/10`;
  els.signalSubtext.innerHTML = `${escapeHtml(executiveDecision.subtext)}<br><span class="muted">Raw signal: ${escapeHtml(signal.label)} · Readiness ${formatNumber(executiveDecision.readinessScore, 0)}/100 · ${proofLine}</span>`;
  els.lastPrice.innerHTML = convertedMoneyHtml(ticker?.last || signal.latest.close, quote);
  els.priceChange.innerHTML = `<span class="${todayChange >= 0 ? 'positive' : 'negative'}">${pct(todayChange)}</span> from Kraken daily open ${conversionNote(quote)}`;
  // V10.4 F-002/F-017/F-018: every displayed volume must show a base unit; add
  // an approximate quote notional whenever a price is available. Use isFinite
  // rather than truthiness so a legitimate zero volume is not treated as missing.
  const base = baseSymbolFromPair(pair);
  const volumeBase = Number.isFinite(ticker?.volume24h) ? ticker.volume24h : Number(last?.volume);
  const latestPrice = Number(ticker?.last || signal?.latest?.close);
  const notionalText = formatQuoteNotional(volumeBase, latestPrice, quote);
  els.volume24h.innerHTML = `${escapeHtml(formatBaseVolume(volumeBase, base))}${notionalText ? `<span class="sub-price">${escapeHtml(notionalText)}</span>` : ''}`;
  const candleTf = els.timeframeSelect.options[els.timeframeSelect.selectedIndex]?.text || `${state.interval} min`;
  const candleVolBase = Number(last?.volume);
  const candleAvgBase = Number(signal?.latest?.volSma);
  els.volumeTrend.textContent = Number.isFinite(candleVolBase)
    ? `Latest ${candleTf} candle: ${formatBaseVolume(candleVolBase, base)} / 20-candle avg: ${formatBaseVolume(candleAvgBase, base)}`
    : 'Candle volume unavailable';
  if (els.volumeChartAxisLabel) {
    els.volumeChartAxisLabel.textContent = `Y-axis: ${base || 'base'} volume per ${candleTf} candle`;
  }
  els.riskText.textContent = signal.risk;
  els.riskSubtext.textContent = signal.riskNote;

  els.indicatorList.innerHTML = [
    row('EMA 9', convertedMoneyHtml(signal.latest.ema9, quote)),
    row('EMA 21', convertedMoneyHtml(signal.latest.ema21, quote)),
    row('EMA 50', convertedMoneyHtml(signal.latest.ema50, quote)),
    row('EMA 200', signal.latest.ema200 ? convertedMoneyHtml(signal.latest.ema200, quote) : 'Need more candles'),
    row('RSI 14', formatNumber(signal.latest.rsiValue, 2), signal.latest.rsiValue > 70 ? 'negative' : signal.latest.rsiValue < 30 ? 'positive' : ''),
    row('MACD histogram', formatNumber(signal.latest.hist, 6), signal.latest.hist >= 0 ? 'positive' : 'negative'),
    row('Range position', Number.isFinite(signal.latest.rangePosition) ? `${Math.round(signal.latest.rangePosition * 100)}%` : '—'),
    row('Recent move', pct(signal.latest.recentMove))
  ].join('');
  applyShowMore(els.indicatorList, 5, 'Show', 'Show fewer indicators');

  els.reasons.innerHTML = signal.reasons.length
    ? [...signal.reasons]
      .sort((a, b) => Math.abs(b.points) - Math.abs(a.points))
      .map((reason) => `<div class="reason-chip"><strong class="${reason.points >= 0 ? 'positive' : 'negative'}">${reason.points > 0 ? '+' : ''}${reason.points} · ${escapeHtml(reason.title)}</strong><span>${escapeHtml(reason.text)}</span></div>`)
      .join('')
    : '<p class="muted">Not enough candle data yet.</p>';
  applyShowMore(els.reasons, 4, 'Show', 'Show fewer reasons');

  els.levels.innerHTML = [
    row('Support area', convertedMoneyHtml(signal.levels.support, quote)),
    row('Resistance area', convertedMoneyHtml(signal.levels.resistance, quote)),
    row('Bollinger upper', convertedMoneyHtml(signal.levels.bbUpper, quote)),
    row('Bollinger middle', convertedMoneyHtml(signal.levels.bbMiddle, quote)),
    row('Bollinger lower', convertedMoneyHtml(signal.levels.bbLower, quote)),
    row('ATR 14', convertedMoneyHtml(signal.levels.atr, quote))
  ].join('');
  applyShowMore(els.levels, 5, 'Show', 'Show fewer levels');

  renderVolumeMarketPressure(signal, quote);
  renderAreaZones(signal, quote);
  renderWhyNotBuy(signal);
  renderTradeChecklist(signal);
  updateCurrentWatchlistSignal(signal);
}

function renderPairs() {
  const search = els.pairSearch.value.trim().toLowerCase();
  const sorted = [...state.pairs].sort((a, b) => {
    const ai = preferredPairs.indexOf(a.displayName);
    const bi = preferredPairs.indexOf(b.displayName);
    if (ai !== -1 || bi !== -1) return (ai === -1 ? 999 : ai) - (bi === -1 ? 999 : bi);
    return a.displayName.localeCompare(b.displayName);
  });
  state.filteredPairs = sorted.filter((pair) => pair.displayName.toLowerCase().includes(search));

  els.pairSelect.innerHTML = state.filteredPairs
    .map((pair) => `<option value="${escapeAttr(pair.id)}">${escapeHtml(pair.displayName)}</option>`)
    .join('');

  if (!state.selectedPair || !state.filteredPairs.some((pair) => pair.id === state.selectedPair.id)) {
    const saved = state.savedPairId ? state.filteredPairs.find((pair) => pair.id === state.savedPairId) : null;
    state.selectedPair = saved || state.filteredPairs[0] || null;
  }

  if (state.selectedPair) els.pairSelect.value = state.selectedPair.id;
  syncCustomSelect(els.pairSelect);
}


async function loadPairs() {
  const quote = els.quoteFilter.value === 'ALL' ? '' : els.quoteFilter.value;
  setStatus('Loading pairs...');
  const data = await api(`/api/pairs${quote ? `?quote=${encodeURIComponent(quote)}` : ''}`);
  state.pairs = data.pairs;
  renderPairs();
  syncCustomSelects();
  renderWatchlist();
  setStatus(`${state.pairs.length} pairs loaded`, 'positive');
}

async function loadMarket(options = {}) {
  if (!state.selectedPair) return;
  setStatus('Updating market...');
  const pair = encodeURIComponent(state.selectedPair.id);
  const quote = state.selectedPair.displayName?.split('/')[1] || '';
  const targetCurrency = els.displayCurrencySelect.value;
  const fxRequest = targetCurrency !== 'NATIVE' && quote && quote !== targetCurrency
    ? api(`/api/fx-rate?from=${encodeURIComponent(quote)}&to=${encodeURIComponent(targetCurrency)}`).catch(() => null)
    : Promise.resolve(null);

  const predictionRequest = api(`/api/prediction?pair=${pair}&interval=${state.interval}&horizon=1&maxSamples=240`).catch(() => null);

  const [ohlcData, tickerData, fxData, depthData, predictionData] = await Promise.all([
    api(`/api/ohlc?pair=${pair}&interval=${state.interval}`),
    api(`/api/ticker?pair=${pair}`),
    fxRequest,
    api(`/api/depth?pair=${pair}&count=25`).catch(() => null),
    predictionRequest
  ]);

  state.candles = (ohlcData.closedCandles && ohlcData.closedCandles.length ? ohlcData.closedCandles : (ohlcData.candles || []).slice(0, -1));
  state.formingCandle = ohlcData.formingCandle || null;
  state.closedCandleStatus = ohlcData.closedCandleStatus || null;
  state.dataAgeSeconds = predictionData?.dataAgeSeconds ?? (state.candles.at(-1)?.time ? Math.max(0, Math.round(Date.now() / 1000 - state.candles.at(-1).time)) : null);
  state.ticker = tickerData.ticker;
  state.fx = fxData && fxData.rate ? fxData : null;
  state.depth = depthData?.depth || null;
  state.prediction = predictionData;
  rememberSetting('selectedPairId', state.selectedPair.id);
  if (state.candles.length < 60) throw new Error('Kraken returned too few candles for reliable indicators.');

  const indicators = calculateIndicators(state.candles);
  const signal = buildSignal(state.candles, indicators, state.prediction);
  const forecast = buildForecast(state.candles, indicators, signal, state.prediction);
  updateCharts(state.candles, indicators, signal, forecast, options.preserveView ? { preserveView: true, focusLatest: false } : { focusLatest: true });
  updateUI(signal, indicators);
  renderForecast(forecast, signal, quote);
  updateWatchlistStats().catch(() => {});
  setStatus(`Updated ${formatStatusTime()}`, 'positive');
}

function renderWatchlist() {
  if (!state.watchlist.length) {
    els.watchlist.innerHTML = '<p class="small muted">Add your favourite pairs here.</p>';
    return;
  }
  els.watchlist.innerHTML = state.watchlist
    .map((item) => {
      const stats = state.watchlistStats[item.id] || {};
      const quote = item.displayName?.split('/')[1] || item.quote || '';
      const priceLine = Number.isFinite(stats.last) ? formatMoney(stats.last, quote) : escapeHtml(quote);
      const signalLine = stats.signal ? ` · ${stats.signal}` : '';
      return `<div class="watch-item ${state.selectedPair?.id === item.id ? 'active' : ''}" data-id="${escapeAttr(item.id)}"><strong>${escapeHtml(item.displayName)}</strong><span>${priceLine}${escapeHtml(signalLine)}</span></div>`;
    })
    .join('');
}

async function updateWatchlistStats() {
  if (!state.watchlist.length) return;
  const entries = await Promise.all(state.watchlist.map(async (item) => {
    try {
      const data = await api(`/api/ticker?pair=${encodeURIComponent(item.id)}`);
      return [item.id, { ...(state.watchlistStats[item.id] || {}), last: data.ticker?.last, quote: item.displayName?.split('/')[1] || item.quote || '' }];
    } catch (_error) {
      return [item.id, state.watchlistStats[item.id] || {}];
    }
  }));
  for (const [id, stats] of entries) state.watchlistStats[id] = stats;
  renderWatchlist();
}

function saveWatchlist() {
  localStorage.setItem('watchlist', JSON.stringify(state.watchlist));
}

function addToWatchlist() {
  if (!state.selectedPair) return;
  if (!state.watchlist.some((item) => item.id === state.selectedPair.id)) {
    state.watchlist.push({ id: state.selectedPair.id, displayName: state.selectedPair.displayName, quote: state.selectedPair.quoteName });
    saveWatchlist();
    state.watchlistStats[state.selectedPair.id] = { last: state.ticker?.last, signal: els.signalText?.textContent, quote: state.selectedPair.displayName?.split('/')[1] || '' };
    renderWatchlist();
    updateWatchlistStats().catch(() => {});
  }
}

function setAutoRefresh() {
  if (state.refreshTimer) clearInterval(state.refreshTimer);
  const intervalMs = Math.max(30_000, Math.min(180_000, state.interval * 20_000));
  state.refreshTimer = setInterval(() => loadMarket({ preserveView: true }).catch(showError), intervalMs);
}

function showError(error) {
  setStatus('Error', 'negative');
  els.reasons.innerHTML = `<div class="error-box">${escapeHtml(error.message)}</div>`;
  console.error(error);
}


function restoreSavedControls() {
  const storedQuote = localStorage.getItem('quoteFilter');
  const storedDisplay = localStorage.getItem('displayCurrency');
  const storedInterval = localStorage.getItem('timeframe');
  const toggles = {
    emaToggle: 'showEma',
    ema9Toggle: 'showEma9',
    markersToggle: 'showMarkers',
    levelsToggle: 'showLevels',
    bollingerToggle: 'showBollinger',
    projectionToggle: 'showProjection'
  };

  if (storedQuote && els.quoteFilter) els.quoteFilter.value = storedQuote;
  if (storedDisplay && els.displayCurrencySelect) els.displayCurrencySelect.value = storedDisplay;
  if (storedInterval && els.timeframeSelect) els.timeframeSelect.value = storedInterval;
  state.interval = Number(els.timeframeSelect?.value || state.interval || 15);
  if (els.timezoneSelect) els.timezoneSelect.value = state.timezone;
  if (els.xAxisStyleSelect) els.xAxisStyleSelect.value = state.xAxisStyle;
  if (els.chartDetailSelect) els.chartDetailSelect.value = state.chartDetail;

  for (const [id, key] of Object.entries(toggles)) {
    const control = els[id];
    const value = localStorage.getItem(key);
    if (control && value !== null) control.checked = value === 'true';
  }
}

async function boot() {
  try {
    restoreSavedControls();
    enhanceSelectControls();
    syncCustomSelects();
    initCharts();
    applyChartTimezone();
    await loadPairs();
    await loadMarket();
    setAutoRefresh();
  } catch (error) {
    showError(error);
  }
}

els.quoteFilter.addEventListener('change', async () => {
  rememberSetting('quoteFilter', els.quoteFilter.value);
  try {
    state.selectedPair = null;
    await loadPairs();
    await loadMarket();
  } catch (error) { showError(error); }
});

els.displayCurrencySelect.addEventListener('change', async () => {
  rememberSetting('displayCurrency', els.displayCurrencySelect.value);
  try {
    await loadMarket({ preserveView: true });
  } catch (error) { showError(error); }
});

els.pairSearch.addEventListener('input', () => {
  renderPairs();
});

els.pairSelect.addEventListener('change', async () => {
  try {
    state.selectedPair = state.pairs.find((pair) => pair.id === els.pairSelect.value);
    if (state.selectedPair) rememberSetting('selectedPairId', state.selectedPair.id);
    await loadMarket();
  } catch (error) { showError(error); }
});

els.timeframeSelect.addEventListener('change', async () => {
  try {
    state.interval = Number(els.timeframeSelect.value);
    rememberSetting('timeframe', state.interval);
    await loadMarket();
    setAutoRefresh();
  } catch (error) { showError(error); }
});


els.timezoneSelect.addEventListener('change', async () => {
  state.timezone = els.timezoneSelect.value;
  localStorage.setItem('chartTimezone', state.timezone);
  applyChartTimezone();
  try {
    const indicators = calculateIndicators(state.candles);
    const signal = buildSignal(state.candles, indicators, state.prediction);
    const forecast = buildForecast(state.candles, indicators, signal);
    const quote = state.selectedPair?.displayName?.split('/')[1] || '';
    updateCharts(state.candles, indicators, signal, forecast, { preserveView: true, focusLatest: false });
    updateUI(signal, indicators);
    renderForecast(forecast, signal, quote);
    setStatus(`Timezone: ${timezoneLabel()}`, 'positive');
  } catch (_error) {
    setStatus(`Timezone: ${timezoneLabel()}`, 'positive');
  }
});

els.xAxisStyleSelect?.addEventListener('change', () => {
  state.xAxisStyle = els.xAxisStyleSelect.value;
  localStorage.setItem('xAxisStyle', state.xAxisStyle);
  applyChartTimezone();
  redrawCurrentMarket();
});

function redrawCurrentMarket() {
  if (!state.candles.length) return;
  const indicators = calculateIndicators(state.candles);
  const signal = buildSignal(state.candles, indicators, state.prediction);
  const forecast = buildForecast(state.candles, indicators, signal);
  const quote = state.selectedPair?.displayName?.split('/')[1] || '';
  updateCharts(state.candles, indicators, signal, forecast, { preserveView: true, focusLatest: false });
  updateUI(signal, indicators);
  renderForecast(forecast, signal, quote);
}

els.chartDetailSelect.addEventListener('change', () => {
  state.chartDetail = els.chartDetailSelect.value;
  localStorage.setItem('chartDetail', state.chartDetail);
  redrawCurrentMarket();
});

const chartToggleSettings = new Map([[els.emaToggle, 'showEma'], [els.ema9Toggle, 'showEma9'], [els.markersToggle, 'showMarkers'], [els.levelsToggle, 'showLevels'], [els.bollingerToggle, 'showBollinger'], [els.projectionToggle, 'showProjection']]);
[els.emaToggle, els.ema9Toggle, els.markersToggle, els.levelsToggle, els.bollingerToggle, els.projectionToggle]
  .filter(Boolean)
  .forEach((control) => control.addEventListener('change', () => {
    const key = chartToggleSettings.get(control);
    if (key) rememberSetting(key, control.checked);
    redrawCurrentMarket();
  }));

els.refreshButton.addEventListener('click', () => loadMarket({ preserveView: true }).catch(showError));
els.addWatchButton.addEventListener('click', addToWatchlist);
els.watchlist.addEventListener('click', async (event) => {
  const item = event.target.closest('.watch-item');
  if (!item) return;
  const id = item.dataset.id;
  const saved = state.watchlist.find((entry) => entry.id === id);
  const savedQuote = saved?.displayName?.split('/')[1];

  try {
    els.pairSearch.value = '';

    // If the watchlist item lives under a different market filter, switch to that market first.
    const quoteOption = savedQuote && [...els.quoteFilter.options].some((option) => option.value === savedQuote);
    if (quoteOption && els.quoteFilter.value !== savedQuote) {
      els.quoteFilter.value = savedQuote;
      syncCustomSelect(els.quoteFilter);
      await loadPairs();
    }

    // Fallback: if Kraken pair is still not in the filtered list, load all pairs and select it there.
    if (!state.pairs.some((p) => p.id === id)) {
      els.quoteFilter.value = 'ALL';
      syncCustomSelect(els.quoteFilter);
      await loadPairs();
    }

    const pair = state.pairs.find((p) => p.id === id || p.displayName === saved?.displayName);
    if (!pair) throw new Error(`Could not find ${saved?.displayName || id} in current Kraken pairs.`);

    state.selectedPair = pair;
    renderPairs();
    els.pairSelect.value = pair.id;
    syncCustomSelect(els.pairSelect);
    await loadMarket();
  } catch (error) {
    showError(error);
  }
});

boot();
