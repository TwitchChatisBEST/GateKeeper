// Cycle Tracker frontend.
// Standalone module. Reads the selected pair through the window.getTrackerSelectedPair()
// bridge exposed by app.js (V10.4 F-001). Falls back to the pair <select> in the DOM when
// the bridge is unavailable, so a fully-hydrated app is not required to open the overlay.
// Does not modify or replace the existing tracker behavior.

(function () {
  const MARKER_STORAGE_KEY = 'cycleMarkers.v1';
  const SETTINGS_KEY = 'cycleSettings.v1';
  const DAY_MS = 86_400_000;

  const cycleState = {
    open: false,
    loading: false,
    pairInfo: null,
    history: null,
    btcCompare: null,
    halvings: null,
    pivots: [],
    userMarkers: loadUserMarkers(),
    editingMarkerId: null,
    chart: null,
    series: {},
    markerFilter: 'ALL',
    settings: loadSettings()
  };

  function loadUserMarkers() {
    try {
      const raw = JSON.parse(localStorage.getItem(MARKER_STORAGE_KEY) || '[]');
      if (!Array.isArray(raw)) return [];
      return raw.filter((m) => m && m.id && m.date && m.asset);
    } catch (_e) { return []; }
  }

  function saveUserMarkers() {
    try { localStorage.setItem(MARKER_STORAGE_KEY, JSON.stringify(cycleState.userMarkers)); } catch (_e) {}
  }

  function loadSettings() {
    try {
      const raw = JSON.parse(localStorage.getItem(SETTINGS_KEY) || '{}');
      return {
        pivotMinPct: Number(raw.pivotMinPct) || null,
        pivotMinGapDays: Number(raw.pivotMinGapDays) || null,
        preferredQuote: raw.preferredQuote || 'USD'
      };
    } catch (_e) { return { preferredQuote: 'USD' }; }
  }

  function saveSettings() {
    try { localStorage.setItem(SETTINGS_KEY, JSON.stringify(cycleState.settings)); } catch (_e) {}
  }

  // -------- Utility formatting --------

  function fmtPct(v, digits = 2) {
    if (!Number.isFinite(v)) return '—';
    const sign = v > 0 ? '+' : '';
    return `${sign}${v.toFixed(digits)}%`;
  }
  function fmtNum(v, digits = 2) {
    if (!Number.isFinite(v)) return '—';
    const requestedDigits = Number.isFinite(Number(digits)) ? Math.trunc(Number(digits)) : 2;
    const maxDigits = Math.max(0, Math.min(20, requestedDigits));
    const minDigits = v !== 0 && Math.abs(v) < 1 ? Math.min(maxDigits, 6) : 0;
    return v.toLocaleString(undefined, {
      maximumFractionDigits: maxDigits,
      minimumFractionDigits: minDigits
    });
  }
  function fmtPrice(v, quote = '') {
    if (!Number.isFinite(v)) return '—';
    const digits = Math.abs(v) < 1 ? 6 : Math.abs(v) < 10 ? 4 : 2;
    return `${fmtNum(v, digits)} ${quote}`.trim();
  }
  function toDateStr(v) {
    if (!v) return '';
    if (typeof v === 'string') return v.slice(0, 10);
    const d = new Date(v);
    return d.toISOString().slice(0, 10);
  }
  function daysBetween(a, b) {
    if (!a || !b) return null;
    const da = Date.UTC(...a.split('-').map((x, i) => i === 1 ? Number(x) - 1 : Number(x)));
    const db = Date.UTC(...b.split('-').map((x, i) => i === 1 ? Number(x) - 1 : Number(x)));
    return Math.round((db - da) / DAY_MS);
  }
  function esc(str = '') {
    return String(str).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }
  function uid() { return `m_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`; }
  function defaultCycleFromDate() {
    return new Date(Date.now() - 720 * DAY_MS).toISOString().slice(0, 10);
  }
  function isWithinHistory(date) {
    const candles = cycleState.history?.candles || [];
    if (!date || !candles.length) return false;
    return date >= candles[0].date && date <= candles.at(-1).date;
  }
  function cleanWarning(w) {
    const msg = String(w || '');
    if (!msg) return '';
    if (/CoinGecko failed|HTTP 401|allowed time range|exceeds the allowed/i.test(msg)) {
      return 'Long-range public historical data is limited. The tracker is using the available Kraken exchange candles instead.';
    }
    if (/Kraken fallback failed/i.test(msg)) return 'Kraken exchange history was temporarily unavailable.';
    return msg;
  }

  // Strict YYYY-MM-DD validator: rejects 2025-02-31, 2025-13-01, trailing garbage,
  // empty strings, and non-strings. Round-trips through Date.UTC to catch impossible dates.
  function isStrictUtcDate(value) {
    if (typeof value !== 'string') return false;
    const trimmed = value.trim();
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(trimmed);
    if (!m) return false;
    const [, y, mo, d] = m;
    const year = Number(y), month = Number(mo), day = Number(d);
    if (month < 1 || month > 12 || day < 1 || day > 31) return false;
    const dt = new Date(Date.UTC(year, month - 1, day));
    if (Number.isNaN(dt.getTime())) return false;
    return dt.toISOString().slice(0, 10) === trimmed;
  }
  function nowIso() { return new Date().toISOString(); }

  // -------- Elements --------

  const $ = (id) => document.getElementById(id);

  // -------- Public API --------

  // -------- V10.4 F-001: selected-pair resolution --------
  // app.js exposes getTrackerSelectedPair(); we also fall back to reading the DOM <select>
  // so the overlay opens correctly even before app.js has finished hydrating state.
  // We must never assume window.state is exposed.
  function selectedPairFromDomFallback() {
    const select = document.getElementById('pairSelect');
    const value = select?.value || '';
    const text = select?.selectedOptions?.[0]?.textContent?.trim() || '';
    const displayName = text.includes('/') ? text : value;
    const parts = displayName.split('/').map((x) => x.trim().toUpperCase());
    const base = parts[0];
    const quote = parts[1];
    if (!value || !base || !quote) return null;
    return { id: value, displayName: `${base}/${quote}`, base, quoteName: quote };
  }

  function resolveSelectedPair() {
    return (
      window.getTrackerSelectedPair?.() ||
      window.getTrackerContext?.()?.selectedPair ||
      selectedPairFromDomFallback()
    );
  }

  function openTracker() {
    const pair = resolveSelectedPair();
    if (!pair) {
      // Open the panel and show an inline error rather than firing a browser alert (V10.4 F-020).
      $('cycleTracker').setAttribute('aria-hidden', 'false');
      $('cycleTracker').classList.add('open');
      cycleState.open = true;
      $('cycleTitle').textContent = 'Cycle Tracker';
      $('cycleSubtitle').textContent = 'No pair selected.';
      showError('Cycle Tracker could not read the selected pair. Pick a pair in the sidebar and try again.');
      return;
    }
    cycleState.pairInfo = {
      id: pair.id,
      displayName: pair.displayName || `${pair.base}/${pair.quoteName || ''}`,
      base: (pair.base || pair.displayName?.split('/')[0] || '').toUpperCase(),
      quote: (pair.quoteName || pair.displayName?.split('/')[1] || '').toUpperCase()
    };
    $('cycleTracker').setAttribute('aria-hidden', 'false');
    $('cycleTracker').classList.add('open');
    cycleState.open = true;

    // V10.5 default range: use the Kraken-sized history window instead of pretending
    // a free API can analyze every asset back to 2013.
    const today = new Date().toISOString().slice(0, 10);
    if (!$('cycleFrom').value) $('cycleFrom').value = defaultCycleFromDate();
    if (!$('cycleTo').value) $('cycleTo').value = today;

    $('cycleTitle').textContent = `Cycle Tracker · ${cycleState.pairInfo.displayName}`;
    $('cycleSubtitle').textContent = `${cycleState.pairInfo.base} is the main subject. BTC is optional market context, not the center of the analysis.`;

    loadAll().catch((err) => showError(err.message));
  }

  function closeTracker() {
    $('cycleTracker').setAttribute('aria-hidden', 'true');
    $('cycleTracker').classList.remove('open');
    cycleState.open = false;
  }

  // -------- Fetching --------

  // V10.4/F-016: AbortController for the currently-loading batch. Any switch of
  // pair or reload aborts the previous batch so responses can't race and clobber
  // fresher state.
  cycleState.abortController = null;

  // V10.4/F-014: harden apiGet. Read raw text first, JSON.parse defensively, and
  // surface HTTP status when a route returns non-JSON (e.g. HTML 404 or gateway page).
  async function apiGet(path, { signal } = {}) {
    let res;
    try {
      res = await fetch(path, { signal, headers: { 'Accept': 'application/json' } });
    } catch (err) {
      if (err?.name === 'AbortError') throw err;
      throw new Error(`Network error contacting ${path}: ${err.message}`);
    }
    const text = await res.text();
    let json;
    try {
      json = text ? JSON.parse(text) : {};
    } catch {
      throw new Error(`Server returned non-JSON response for ${path} (HTTP ${res.status}).`);
    }
    if (!res.ok || json.ok === false) {
      const msg = json?.error || `HTTP ${res.status} ${res.statusText || ''}`.trim();
      throw new Error(msg);
    }
    return json;
  }

  function pairQuery() {
    const { base, quote, id } = cycleState.pairInfo;
    const from = $('cycleFrom').value || defaultCycleFromDate();
    const to = $('cycleTo').value || new Date().toISOString().slice(0, 10);
    return `base=${encodeURIComponent(base)}&quote=${encodeURIComponent(quote)}&pair=${encodeURIComponent(id)}&from=${from}&to=${to}`;
  }

  async function loadAll() {
    // V10.4/F-016: abort any in-flight batch before starting a new one.
    if (cycleState.abortController) {
      try { cycleState.abortController.abort(); } catch { /* noop */ }
    }
    const ctrl = new AbortController();
    cycleState.abortController = ctrl;
    setLoading(true);
    try {
      const q = pairQuery();
      const requiredHistory = await apiGet(`/api/cycle/stats?${q}`, { signal: ctrl.signal });
      const [btc, halving, pivots] = await Promise.all([
        apiGet(`/api/cycle/btc-comparison?${q}`, { signal: ctrl.signal }).catch((err) => ({ ok: false, error: err.message, comparison: null })),
        apiGet(`/api/cycle/halving-analysis?${q}`, { signal: ctrl.signal }).catch((err) => ({ ok: false, error: err.message, cycles: [] })),
        apiGet(`/api/cycle/pivots?${q}`, { signal: ctrl.signal }).catch((err) => ({ ok: false, error: err.message, pivots: [] }))
      ]);
      if (ctrl.signal.aborted) return; // superseded
      cycleState.history = requiredHistory;
      cycleState.btcCompare = btc;
      cycleState.halvings = halving;
      cycleState.pivots = pivots.pivots || [];
      const optionalErrors = [btc, halving, pivots].filter((x) => x && x.ok === false && x.error).map((x) => x.error);
      cycleState.optionalErrors = optionalErrors;
      renderAll();
    } catch (err) {
      if (err?.name === 'AbortError') return;
      showError(`Failed to load cycle data: ${err.message}`);
    } finally {
      if (cycleState.abortController === ctrl) cycleState.abortController = null;
      setLoading(false);
    }
  }

  function setLoading(v) {
    cycleState.loading = v;
    const el = $('cycleWarnings');
    if (v) el.innerHTML = '<div class="cycle-loading">Loading historical data…</div>';
  }

  function showError(msg) {
    $('cycleWarnings').innerHTML = `<div class="cycle-warning error">${esc(msg)}</div>`;
  }

  function showNotice(msg) {
    $('cycleWarnings').innerHTML = `<div class="cycle-warning">${esc(msg)}</div>`;
  }


  function setCycleModeHelp(title, body) {
    const el = $('cycleModeHelp');
    if (!el) return;
    el.innerHTML = `<div class="cycle-mode-title">${esc(title)}</div><div class="cycle-mode-body">${esc(body)}</div>`;
  }

  function setChartLegend(items = []) {
    const el = $('cycleChartLegend');
    if (!el) return;
    if (!items.length) { el.innerHTML = ''; return; }
    el.innerHTML = items.map((item) => `<span class="legend-item"><i style="background:${esc(item.color)}"></i>${esc(item.label)}</span>`).join('');
  }

  function pricePrecisionForCandles(candles = []) {
    const last = Number(candles.at?.(-1)?.close);
    if (!Number.isFinite(last)) return 2;
    if (Math.abs(last) >= 100) return 2;
    if (Math.abs(last) >= 10) return 3;
    if (Math.abs(last) >= 1) return 4;
    return 6;
  }

  function percentPriceFormat() {
    return {
      type: 'custom',
      minMove: 0.01,
      formatter: (value) => `${fmtNum(Number(value), 1)}%`
    };
  }

  function normalizedReturnData(candles = []) {
    if (!candles.length) return [];
    const base = Number(candles[0].close);
    if (!Number.isFinite(base) || base <= 0) return [];
    return candles
      .filter((c) => Number.isFinite(Number(c.close)))
      .map((c) => ({ time: toTimeSeconds(c.date), value: ((Number(c.close) - base) / base) * 100 }));
  }

  function renderBtcCompareExplanation(assetData, btcData) {
    const base = cycleState.pairInfo?.base || 'Asset';
    const c = cycleState.btcCompare?.comparison;
    const diff = Number(c?.assetStats?.percentChange) - Number(c?.btcStats?.percentChange);
    const diffText = Number.isFinite(diff)
      ? (diff >= 0 ? `${base} outperformed BTC by ${fmtPct(diff)}.` : `${base} underperformed BTC by ${fmtPct(Math.abs(diff))}.`)
      : 'Relative performance unavailable.';
    setCycleModeHelp('Compare with BTC: return since the start date', `Blue = ${base}. Orange = BTC. If blue is below orange, ${base} is weaker than BTC over the selected period. ${diffText} This is comparison only, not a prediction.`);
    setChartLegend([
      { color: '#4f9dff', label: `${base} return since start` },
      { color: '#ffb84f', label: btcData.length ? 'BTC return since start' : 'BTC line unavailable' }
    ]);
  }

  // Inline UI messaging (replaces browser alert() usage per V10.4 F-020).
  function showMarkerError(msg) {
    const el = $('cmError');
    if (el) el.textContent = msg;
  }
  function clearMarkerError() {
    const el = $('cmError');
    if (el) el.textContent = '';
  }
  function showMarkerStatus(msg, kind /* 'ok' | 'error' | '' */) {
    const el = $('cycleMarkerStatus');
    if (!el) return;
    el.className = 'cycle-inline-status' + (kind ? ` ${kind}` : '');
    el.textContent = msg;
    if (msg && kind !== 'error') {
      clearTimeout(el._t);
      el._t = setTimeout(() => { el.textContent = ''; el.className = 'cycle-inline-status'; }, 6000);
    }
  }

  // -------- Rendering --------

  function renderAll() {
    renderWarnings();
    renderSourceInfo();
    renderStats();
    renderBtcCompare();
    renderHalvingTable();
    renderObservations();
    renderMarkerList();
    renderChart();
  }

  function renderWarnings() {
    const h = cycleState.history;
    if (!h) return;
    const raw = [...(h.warnings || []), ...(cycleState.optionalErrors || [])];
    const warns = raw.map(cleanWarning).filter(Boolean);
    if (h.mapping?.confidence === 'low') warns.push(`Asset mapping confidence is low for ${h.mapping.symbol}. Historical data may be missing or ambiguous.`);
    if (h.candles?.length && h.candles.length < 400) warns.push(`${cycleState.pairInfo?.base || 'This asset'} has only ${h.candles.length} daily candles available. Treat long-cycle conclusions as limited.`);
    if (h.quote?.normalizePct) warns.push(h.quote.note);
    if (h.candles?.length) warns.unshift(`Analyzing actual available data: ${h.candles[0].date} → ${h.candles.at(-1).date}.`);
    const unique = [...new Set(warns)];
    if (!unique.length) { $('cycleWarnings').innerHTML = ''; return; }
    $('cycleWarnings').innerHTML = unique.map((w) => `<div class="cycle-warning">${esc(w)}</div>`).join('');
  }

  function renderSourceInfo() {
    const h = cycleState.history;
    if (!h) { $('cycleSourceInfo').innerHTML = ''; return; }
    // V10.4/F-012: label the data granularity honestly. CoinGecko long-range data is
    // sampled daily market data (last-price-of-day close), not exchange OHLC.
    const granularityLabel = {
      sampled_daily_market_data: 'sampled_daily_market_data (last-price-of-day close, not true OHLC)',
      kraken_daily_ohlc: 'kraken_daily_ohlc (real exchange OHLC, ~720 candle limit)',
      unavailable: 'data unavailable'
    }[h.dataGranularity] || (h.dataGranularity || '—');
    const rows = [
      ['Main asset', `${h.mapping?.symbol || cycleState.pairInfo?.base || ''}${h.mapping?.id ? ` → ${h.mapping.id}` : ''}`],
      ['Quote used', h.quote?.vsCurrency?.toUpperCase() || '—'],
      ['Provider', h.source === 'kraken' ? 'Kraken public market data' : (h.source || 'none')],
      ['Data type', granularityLabel],
      ['Candles', h.candles?.length ?? 0],
      ['Available range', `${h.candles?.[0]?.date || '—'} → ${h.candles?.at?.(-1)?.date || '—'}`],
      ['Mapping confidence', h.mapping?.confidence || 'unknown']
    ];
    $('cycleSourceInfo').innerHTML = rows.map(([k, v]) => `<div class="kv"><span class="k">${esc(k)}</span><span class="v">${esc(String(v))}</span></div>`).join('') +
      `<p class="tiny muted">Raw API URLs are hidden in the UI to keep this panel readable. The server still uses public read-only market endpoints.</p>`;
  }

  function renderStats() {
    const h = cycleState.history;
    const s = h?.stats;
    if (!s) { $('cycleStats').innerHTML = '<p class="muted">Not enough historical data available for this asset.</p>'; return; }
    const q = h.quote?.vsCurrency?.toUpperCase() || '';
    const rows = [
      ['Range', `${s.startDate} → ${s.endDate}`],
      ['Days elapsed', fmtNum(s.daysElapsed, 0)],
      ['Start / end price', `${fmtPrice(s.startPrice, q)} → ${fmtPrice(s.endPrice, q)}`],
      ['% change', fmtPct(s.percentChange)],
      ['Max drawdown', `${fmtPct(s.maxDrawdownPct)} (${s.drawdownPeakDate || '—'} → ${s.drawdownTroughDate || '—'})`],
      ['Max run-up', `${fmtPct(s.maxRunupPct)} (${s.runupTroughDate || '—'} → ${s.runupPeakDate || '—'})`],
      ['Realized vol (ann.)', fmtPct(s.realizedVolatilityPct)],
      ['Downside vol (ann.)', fmtPct(s.downsideVolatilityPct)],
      ['Best day', s.bestDay ? `${s.bestDay.date}: ${fmtPct(s.bestDay.returnPct)}` : '—'],
      ['Worst day', s.worstDay ? `${s.worstDay.date}: ${fmtPct(s.worstDay.returnPct)}` : '—']
    ];
    $('cycleStats').innerHTML = rows.map(([k, v]) => `<div class="kv"><span class="k">${esc(k)}</span><span class="v">${esc(String(v))}</span></div>`).join('');
  }

  function renderBtcCompare() {
    const c = cycleState.btcCompare?.comparison;
    if (!c) { $('cycleBtcCompare').innerHTML = '<p class="muted">No BTC comparison available.</p>'; return; }
    const rss = c.relativeStrengthScore || {};
    const rows = [
      ['Shared days', fmtNum(c.sharedDays, 0)],
      ['Correlation vs BTC', fmtNum(c.correlation, 3)],
      ['Beta vs BTC', fmtNum(c.beta, 3)],
      ['Asset return', fmtPct(c.assetStats?.percentChange)],
      ['BTC return', fmtPct(c.btcStats?.percentChange)],
      ['Asset max DD', fmtPct(c.assetStats?.maxDrawdownPct)],
      ['BTC max DD', fmtPct(c.btcStats?.maxDrawdownPct)],
      ['Asset vol', fmtPct(c.assetStats?.realizedVolatilityPct)],
      ['BTC vol', fmtPct(c.btcStats?.realizedVolatilityPct)],
      ['Relative strength', Number.isFinite(rss.score) ? fmtNum(rss.score, 2) : '—'],
      ['Last halving', c.lastHalving ? `${c.lastHalving.date} (${c.sinceLastHalving?.daysSinceHalving ?? '—'} days ago)` : '—'],
      ['Since last BTC halving (asset)', fmtPct(c.sinceLastHalving?.assetReturnPct)],
      ['Since last BTC halving (BTC)', fmtPct(c.sinceLastHalving?.btcReturnPct)]
    ];
    let html = rows.map(([k, v]) => `<div class="kv"><span class="k">${esc(k)}</span><span class="v">${esc(String(v))}</span></div>`).join('');
    if (rss.formula) html += `<div class="cycle-formula"><strong>Optional benchmark formula:</strong> ${esc(rss.formula)}</div>`;
    $('cycleBtcCompare').innerHTML = html;
  }

  function renderHalvingTable() {
    const allCycles = cycleState.halvings?.cycles || [];
    const h = cycleState.history;
    const startDate = h?.candles?.[0]?.date || null;
    const endDate = h?.candles?.at?.(-1)?.date || null;
    const base = cycleState.pairInfo?.base || 'Asset';
    const isBtcAsset = base === 'BTC' || base === 'XBT';

    if (!startDate || !endDate) {
      $('cycleHalvingTable').innerHTML = '<p class="muted">No market-context data available.</p>';
      return;
    }

    const cyclesSorted = [...allCycles].filter((c) => c?.halving?.date).sort((a, b) => a.halving.date.localeCompare(b.halving.date));
    const inRangeCycles = cyclesSorted.filter((c) => c.halving.date >= startDate && c.halving.date <= endDate);
    const mostRecentBeforeRange = [...cyclesSorted].reverse().find((c) => c.halving.date < startDate);

    // Asset-first rule: for ETH/SOL/XRP/etc., do NOT show a big BTC halving table
    // filled with out-of-range rows. If a BTC event is not inside the actual asset
    // history window, keep it as a short context note only.
    if (!isBtcAsset) {
      const rows = [];
      rows.push(['Asset analyzed', `${esc(base)} (${esc(startDate)} → ${esc(endDate)})`]);
      rows.push(['BTC context role', 'Optional background only — not the center of this panel.']);
      if (inRangeCycles.length) {
        rows.push(['BTC context events inside this range', inRangeCycles.map((c) => c.halving.date).join(', ')]);
      } else if (mostRecentBeforeRange) {
        rows.push(['Nearest prior BTC context event', `${mostRecentBeforeRange.halving.date} (before available ${esc(base)} history)`]);
        rows.push(['Why no table is shown', `No BTC context event falls inside the available ${esc(base)} candle range.`]);
      } else {
        rows.push(['BTC context events inside this range', 'None.']);
      }
      $('cycleHalvingTable').innerHTML = '<div class="cycle-context-card">' +
        rows.map(([k, v]) => `<div class="kv"><span class="k">${k}</span><span class="v">${esc(String(v))}</span></div>`).join('') +
        '<p class="tiny muted">Use the right-side benchmark panel when you want BTC comparison. The chart and stats stay focused on the selected asset.</p>' +
        '</div>';
      return;
    }

    if (!cyclesSorted.length) {
      $('cycleHalvingTable').innerHTML = '<p class="muted">No BTC market-context events are available.</p>';
      return;
    }

    const visibleCycles = inRangeCycles.length ? inRangeCycles : (mostRecentBeforeRange ? [{ ...mostRecentBeforeRange, contextOnly: true }] : []);
    if (!visibleCycles.length) {
      $('cycleHalvingTable').innerHTML = '<p class="muted">No BTC market-context markers overlap the available BTC history.</p>';
      return;
    }

    const q = h?.quote?.vsCurrency?.toUpperCase() || '';
    let html = '<table class="cycle-table"><thead><tr><th>BTC context</th><th>BTC data status</th><th>+90d</th><th>+180d</th><th>+365d</th><th>Observed peak</th><th>Observed drawdown</th></tr></thead><tbody>';
    for (const c of visibleCycles) {
      const contextOnly = c.contextOnly || c.halving.date < startDate;
      if (c.note && !contextOnly) {
        html += `<tr><td>${esc(c.halving.date)}</td><td colspan="6" class="muted">${esc(c.note)}</td></tr>`;
        continue;
      }
      const rowByWindow = Object.fromEntries((c.rows || []).map((r) => [r.window, r]));
      const cell = (row) => {
        if (contextOnly) return '<span class="muted">outside range</span>';
        if (!row) return '—';
        const nearest = row.nearestAssetDate && row.nearestAssetDate !== row.targetDate ? `<div class="tiny muted">nearest ${row.nearestAssetDate}</div>` : '';
        return `<div>${fmtPct(row.assetReturnPct)}</div>${nearest}`;
      };
      const assetStatus = contextOnly
        ? `<span class="muted">Event before available BTC range</span><div class="tiny muted">Available: ${esc(startDate)} → ${esc(endDate)}</div>`
        : `${fmtPrice(c.halvingAssetPrice, q)}<div class="tiny muted">nearest ${esc(c.halvingAssetNearestDate || c.halving.date)}</div>`;
      const peak = contextOnly ? '—' : (c.cyclePeak ? `${fmtPct(c.cyclePeak.gainPct)} <div class="tiny muted">${c.cyclePeak.date} (+${c.cyclePeak.daysAfterHalving}d)</div>` : '—');
      const dd = contextOnly ? '—' : (c.maxDrawdownAfterHalving?.drawdownPct ? `${fmtPct(c.maxDrawdownAfterHalving.drawdownPct)} <div class="tiny muted">${c.maxDrawdownAfterHalving.peakDate || ''} → ${c.maxDrawdownAfterHalving.troughDate || ''}</div>` : '—');
      html += `<tr><td>${esc(c.halving.date)}<div class="tiny muted">${esc(c.halving.reward || 'BTC halving')}</div>${contextOnly ? '<div class="tiny muted">context only</div>' : ''}</td>` +
        `<td>${assetStatus}</td>` +
        `<td>${cell(rowByWindow[90])}</td><td>${cell(rowByWindow[180])}</td><td>${cell(rowByWindow[365])}</td>` +
        `<td>${peak}</td><td>${dd}</td></tr>`;
    }
    html += '</tbody></table>';
    html += '<p class="tiny muted">BTC context is historical background only, not a prediction or trade signal.</p>';
    $('cycleHalvingTable').innerHTML = html;
  }

  function renderObservations() {
    const obs = [];
    const c = cycleState.btcCompare?.comparison;
    const h = cycleState.history;
    const s = h?.stats;
    const name = cycleState.pairInfo?.base || 'Asset';

    if (s) {
      obs.push(`${name} changed ${fmtPct(s.percentChange)} over the available range (${s.startDate} → ${s.endDate}).`);
      obs.push(`Largest drawdown in the available data was ${fmtPct(s.maxDrawdownPct)}.`);
      if (Number.isFinite(s.maxRunupPct)) obs.push(`Largest run-up in the available data was ${fmtPct(s.maxRunupPct)}.`);
    }

    if (c) {
      if (Number.isFinite(c.assetStats?.percentChange) && Number.isFinite(c.btcStats?.percentChange)) {
        const diff = c.assetStats.percentChange - c.btcStats.percentChange;
        if (diff > 5) obs.push(`Optional BTC benchmark: ${name} outperformed BTC by ${fmtPct(diff)} over the same available dates.`);
        else if (diff < -5) obs.push(`Optional BTC benchmark: ${name} underperformed BTC by ${fmtPct(Math.abs(diff))} over the same available dates.`);
        else obs.push(`Optional BTC benchmark: ${name} tracked BTC closely over the same available dates.`);
      }
      if (Number.isFinite(c.correlation)) {
        if (c.correlation > 0.7) obs.push(`BTC correlation was high (${fmtNum(c.correlation, 2)}), so BTC market context may matter.`);
        else if (c.correlation < 0.3) obs.push(`BTC correlation was low (${fmtNum(c.correlation, 2)}), so asset-specific review matters more.`);
        else obs.push(`BTC correlation was moderate (${fmtNum(c.correlation, 2)}).`);
      }
      if (Number.isFinite(c.beta)) {
        if (c.beta > 1.2) obs.push(`${name} moved ~${fmtNum(c.beta, 2)}x BTC's daily moves in the overlapping range.`);
        else if (c.beta < 0.7) obs.push(`${name} moved less than BTC on average in the overlapping range.`);
      }
    }

    if (!obs.length) obs.push('Not enough historical data to produce observations for this asset.');
    obs.push('These are objective observations only, not predictions or trade signals.');
    $('cycleObservations').innerHTML = obs.map((o) => `<div class="cycle-observation">${esc(o)}</div>`).join('');
  }


  // -------- Chart --------

  function ensureChart() {
    const container = $('cycleChart');
    if (!container) throw new Error('Cycle chart container is missing.');
    if (cycleState.chart) return cycleState.chart;

    container.innerHTML = '';
    const chart = LightweightCharts.createChart(container, {
      layout: { background: { color: 'transparent' }, textColor: '#c8d0dc' },
      grid: {
        vertLines: { color: 'rgba(255,255,255,0.04)' },
        horzLines: { color: 'rgba(255,255,255,0.04)' }
      },
      timeScale: { timeVisible: false, secondsVisible: false, borderColor: 'rgba(255,255,255,0.1)' },
      rightPriceScale: { borderColor: 'rgba(255,255,255,0.1)' },
      crosshair: { mode: 1 },
      autoSize: true
    });
    cycleState.chart = chart;
    return chart;
  }

  function toTimeSeconds(dateStr) {
    return Math.floor(Date.UTC(...dateStr.split('-').map((x, i) => i === 1 ? Number(x) - 1 : Number(x))) / 1000);
  }

  function renderChart() {
    const h = cycleState.history;
    if (!h || !h.candles?.length) {
      const container = $('cycleChart');
      container.innerHTML = '<div class="cycle-empty">No candles to display. Not enough historical data available for this asset.</div>';
      setCycleModeHelp('No chart data', 'The selected asset did not return enough daily candles for this panel.');
      setChartLegend([]);
      if (cycleState.chart) { cycleState.chart.remove(); cycleState.chart = null; cycleState.series = {}; }
      return;
    }
    const chart = ensureChart();
    // Wipe old series
    for (const s of Object.values(cycleState.series)) { try { chart.removeSeries(s); } catch (_e) {} }
    cycleState.series = {};

    const mode = $('cycleMode').value;
    const candles = h.candles;
    const baseAsset = cycleState.pairInfo?.base || 'Asset';

    let series;
    if (mode === 'price') {
      const precision = pricePrecisionForCandles(candles);
      series = chart.addLineSeries({ color: '#4f9dff', lineWidth: 2, priceFormat: { type: 'price', precision, minMove: Math.pow(10, -precision) } });
      series.setData(candles.map((c) => ({ time: toTimeSeconds(c.date), value: Number(c.close) })));
      cycleState.series.main = series;
      setCycleModeHelp('Price mode', `This shows the actual ${baseAsset} price in ${h.quote?.vsCurrency?.toUpperCase() || cycleState.pairInfo?.quote || 'the selected quote'} over the available Kraken daily candle range.`);
      setChartLegend([{ color: '#4f9dff', label: `${baseAsset} price` }]);
    } else if (mode === 'normalized') {
      series = chart.addLineSeries({ color: '#4f9dff', lineWidth: 2, priceFormat: percentPriceFormat() });
      series.setData(normalizedReturnData(candles));
      cycleState.series.main = series;
      setCycleModeHelp('Normalized return mode', `This shows ${baseAsset}'s percentage return from the first selected candle. If the price range looks visually compressed, use Price mode for shape and Compare with BTC for relative strength.`);
      setChartLegend([{ color: '#4f9dff', label: `${baseAsset} return since start` }]);
    } else if (mode === 'btc') {
      series = chart.addLineSeries({ color: '#4f9dff', lineWidth: 2, priceFormat: percentPriceFormat() });
      const assetData = normalizedReturnData(candles);
      series.setData(assetData);
      cycleState.series.main = series;

      const btcCandles = Array.isArray(cycleState.btcCompare?.benchmarkCandles) ? cycleState.btcCompare.benchmarkCandles : [];
      const btcData = normalizedReturnData(btcCandles);
      if (btcData.length) {
        const btcSeries = chart.addLineSeries({ color: '#ffb84f', lineWidth: 2, lineStyle: 2, priceFormat: percentPriceFormat() });
        btcSeries.setData(btcData);
        cycleState.series.btc = btcSeries;
      }
      renderBtcCompareExplanation(assetData, btcData);
    } else if (mode === 'drawdown') {
      series = chart.addLineSeries({ color: '#ff6b81', lineWidth: 2, priceFormat: percentPriceFormat() });
      let peak = -Infinity;
      const data = candles.map((c) => {
        const close = Number(c.close);
        if (close > peak) peak = close;
        const dd = peak > 0 ? ((close - peak) / peak) * 100 : 0;
        return { time: toTimeSeconds(c.date), value: dd };
      });
      series.setData(data);
      cycleState.series.main = series;
      setCycleModeHelp('Drawdown mode', `This shows how far ${baseAsset} fell from its most recent high. Zero means a new high; negative numbers show decline from the peak.`);
      setChartLegend([{ color: '#ff6b81', label: `${baseAsset} drawdown from peak` }]);
    } else if (mode === 'halving') {
      series = chart.addLineSeries({ color: '#4f9dff', lineWidth: 2, priceFormat: percentPriceFormat() });
      const halvingDates = (cycleState.halvings?.cycles || [])
        .map((c) => c.halving?.date).filter((date) => date && isWithinHistory(date)).sort();
      if (!halvingDates.length) {
        series.setData(normalizedReturnData(candles));
        setCycleModeHelp('Market context mode', `No BTC context marker is inside ${baseAsset}'s available Kraken history window, so this falls back to return since the start date.`);
      } else {
        let currentAnchorIdx = 0;
        const data = candles.map((c) => {
          while (currentAnchorIdx < halvingDates.length && halvingDates[currentAnchorIdx] <= c.date) currentAnchorIdx++;
          const anchorDate = currentAnchorIdx > 0 ? halvingDates[currentAnchorIdx - 1] : null;
          const anchorCandle = anchorDate ? candles.find((cc) => cc.date >= anchorDate) : candles[0];
          const b = Number(anchorCandle?.close ?? candles[0].close);
          return { time: toTimeSeconds(c.date), value: b > 0 ? ((Number(c.close) - b) / b) * 100 : 0 };
        });
        series.setData(data);
        setCycleModeHelp('Market context mode', `This anchors ${baseAsset}'s percentage return at BTC context markers that exist inside the available data range.`);
      }
      cycleState.series.main = series;
      setChartLegend([{ color: '#4f9dff', label: `${baseAsset} return from context anchor` }]);
    } else if (mode === 'fractal') {
      setCycleModeHelp('Fractal compare mode', 'Enter two date ranges on the left and compare their path/return similarity. This is historical pattern study only.');
      setChartLegend([]);
      renderFractalChart(chart);
      renderMarkers();
      return;
    }

    renderMarkers();
    chart.priceScale?.('right')?.applyOptions?.({ autoScale: true, scaleMargins: { top: 0.12, bottom: 0.18 } });
    chart.timeScale().fitContent();
  }

  async function loadBtcOverlay(chart) {
    if (cycleState.pairInfo.base === 'BTC' || cycleState.pairInfo.base === 'XBT') return;
    const { quote } = cycleState.pairInfo;
    const from = $('cycleFrom').value || defaultCycleFromDate();
    const to = $('cycleTo').value || new Date().toISOString().slice(0, 10);
    // V10.4/F-007: let the server pick the right Kraken pair for BTC vs the asset's
    // quote instead of pinning XXBTZUSD (which forced USD prices behind CAD/EUR panels).
    const btcQ = `base=BTC&quote=${encodeURIComponent(quote)}&from=${from}&to=${to}`;
    const btc = await apiGet(`/api/cycle/history?${btcQ}`);
    if (!btc.candles?.length) return;
    const btcSeries = chart.addLineSeries({ color: '#ffb84f', lineWidth: 2, lineStyle: 2 });
    const base = Number(btc.candles[0].close);
    btcSeries.setData(btc.candles.map((c) => ({ time: toTimeSeconds(c.date), value: ((Number(c.close) - base) / base) * 100 })));
    cycleState.series.btc = btcSeries;
  }

  function renderMarkers() {
    if (!cycleState.series.main) return;
    const markers = [];

    if ($('cycleShowHalvings').checked) {
      const halvings = (cycleState.halvings?.cycles || []).map((c) => c.halving).filter(Boolean);
      for (const h of halvings) {
        if (!h?.date || !isWithinHistory(h.date)) continue;
        markers.push({ time: toTimeSeconds(h.date), position: 'aboveBar', color: '#ffb84f', shape: 'circle', text: `CTX ${h.date.slice(0, 4)}` });
      }
    }

    if ($('cycleShowPivots').checked) {
      for (const p of cycleState.pivots || []) {
        markers.push({
          time: toTimeSeconds(p.date),
          position: p.type === 'high' ? 'aboveBar' : 'belowBar',
          color: p.type === 'high' ? '#ff6b81' : '#4bd18a',
          shape: p.type === 'high' ? 'arrowDown' : 'arrowUp',
          text: p.type === 'high' ? 'H' : 'L'
        });
      }
    }

    if ($('cycleShowUserMarkers').checked) {
      // V10.4/F-013: markers are scoped by base asset (a peak on XRP is a peak on XRP
      // whether you're viewing XRP/CAD or XRP/USD). We still tag the display so the
      // user can see which pair the marker was originally recorded against.
      const asset = cycleState.pairInfo.base;
      const pair = cycleState.pairInfo.displayName;
      for (const m of cycleState.userMarkers) {
        if (m.asset !== asset) continue;
        const crossPair = m.pair && m.pair !== pair;
        markers.push({
          time: toTimeSeconds(m.date),
          position: 'aboveBar',
          color: crossPair ? '#a08fff' : '#8b7cff',
          shape: 'square',
          text: `${(m.label || m.type || 'user').slice(0, 12)}${crossPair ? ' *' : ''}`
        });
      }
    }

    markers.sort((a, b) => a.time - b.time);
    cycleState.series.main.setMarkers(markers);
  }

  function renderFractalChart(chart) {
    const a1 = $('cycleAStart').value, a2 = $('cycleAEnd').value;
    const b1 = $('cycleBStart').value, b2 = $('cycleBEnd').value;
    if (!(a1 && a2 && b1 && b2)) {
      $('cycleChart').innerHTML = '<div class="cycle-empty">Enter both date ranges A and B, then click "Compare ranges".</div>';
      if (cycleState.chart) { cycleState.chart.remove(); cycleState.chart = null; cycleState.series = {}; }
      return;
    }
    // The dedicated compare endpoint call is triggered by button, but for chart we can normalize locally.
    const candles = cycleState.history?.candles || [];
    const sliceA = candles.filter((c) => c.date >= a1 && c.date <= a2);
    const sliceB = candles.filter((c) => c.date >= b1 && c.date <= b2);
    if (!sliceA.length || !sliceB.length) {
      $('cycleChart').innerHTML = '<div class="cycle-empty">One of the ranges has no candles.</div>';
      return;
    }
    // Plot both as day-index vs percent return.
    const baseA = Number(sliceA[0].close), baseB = Number(sliceB[0].close);
    const seriesA = chart.addLineSeries({ color: '#4f9dff', lineWidth: 2, title: 'Range A' });
    const seriesB = chart.addLineSeries({ color: '#ffb84f', lineWidth: 2, title: 'Range B' });
    seriesA.setData(sliceA.map((c, i) => ({ time: 1_000_000_000 + i * 86_400, value: ((Number(c.close) - baseA) / baseA) * 100 })));
    seriesB.setData(sliceB.map((c, i) => ({ time: 1_000_000_000 + i * 86_400, value: ((Number(c.close) - baseB) / baseB) * 100 })));
    cycleState.series.main = seriesA;
    cycleState.series.b = seriesB;
    chart.timeScale().fitContent();
  }

  // -------- Marker list & CRUD --------

  const MARKER_TYPES = {
    halving: 'Market context marker', cycle_low: 'Cycle low', cycle_high: 'Cycle high',
    local_low: 'Local low', local_high: 'Local high', breakout: 'Breakout',
    retest: 'Retest', crash: 'Crash', accumulation: 'Accumulation',
    distribution: 'Distribution', catalyst: 'Legal/news catalyst', user: 'User marker'
  };

  function renderMarkerList() {
    const asset = cycleState.pairInfo?.base;
    if (!asset) { $('cycleMarkerList').innerHTML = ''; return; }
    // Combine: verified halvings + calculated pivots + user markers
    const combined = [];
    for (const c of cycleState.halvings?.cycles || []) {
      const h = c.halving;
      if (h?.date && isWithinHistory(h.date)) combined.push({ id: `halving-${h.date}`, date: h.date, label: `Market context marker`, type: 'halving', source: 'verified', sourceConfidence: 'high', immutable: true, notes: h.reward });
    }
    for (const p of cycleState.pivots || []) {
      combined.push({ id: `pivot-${p.date}`, date: p.date, label: p.label || (p.type === 'high' ? 'Local high' : 'Local low'), type: p.type === 'high' ? 'local_high' : 'local_low', source: 'calculated', sourceConfidence: p.sourceConfidence || 'medium', immutable: true, priceAtDate: p.price });
    }
    // V10.4/F-013: marker list is scoped by BASE asset. crossPair flag surfaces markers
    // recorded against a different quote so the user sees the origin pair in the list.
    const currentPair = cycleState.pairInfo?.displayName;
    for (const m of cycleState.userMarkers) {
      if (m.asset !== asset) continue;
      combined.push({ ...m, immutable: false, crossPair: m.pair && m.pair !== currentPair });
    }
    combined.sort((a, b) => a.date.localeCompare(b.date));

    const filter = $('cycleMarkerFilter').value;
    const filtered = filter === 'ALL' ? combined : combined.filter((m) => m.type === filter);
    $('cycleMarkerList').innerHTML = filtered.map((m) => {
      const badge = `<span class="src-badge ${m.source}">${esc(m.source)}</span>`;
      const conf = m.sourceConfidence ? `<span class="conf-badge ${m.sourceConfidence}">${esc(m.sourceConfidence)}</span>` : '';
      const actions = m.immutable ? '' :
        `<button class="ghost-button tiny" data-action="edit" data-id="${esc(m.id)}">Edit</button>
         <button class="ghost-button tiny" data-action="delete" data-id="${esc(m.id)}">Delete</button>`;
      const pairBadge = m.crossPair ? `<span class="pair-badge muted small" title="Recorded against a different pair">${esc(m.pair)}</span>` : '';
      return `<li class="cycle-marker-item">
        <div class="mk-row"><strong>${esc(m.date)}</strong> ${badge} ${conf} ${pairBadge}</div>
        <div class="mk-row"><span>${esc(MARKER_TYPES[m.type] || m.type)}</span></div>
        <div class="mk-row muted small">${esc(m.label || '')}</div>
        ${m.notes ? `<div class="mk-row tiny muted">${esc(m.notes)}</div>` : ''}
        <div class="mk-row mk-actions">${actions}</div>
      </li>`;
    }).join('') || '<li class="muted">No markers.</li>';
  }

  function openMarkerModal(existing = null) {
    cycleState.editingMarkerId = existing?.id || null;
    $('cycleMarkerModalTitle').textContent = existing ? 'Edit marker' : 'Add marker';
    $('cmDate').value = existing?.date || new Date().toISOString().slice(0, 10);
    $('cmLabel').value = existing?.label || '';
    $('cmType').value = existing?.type || 'user';
    $('cmNotes').value = existing?.notes || '';
    clearMarkerError();
    $('cycleMarkerModal').setAttribute('aria-hidden', 'false');
    $('cycleMarkerModal').classList.add('open');
  }
  function closeMarkerModal() {
    $('cycleMarkerModal').setAttribute('aria-hidden', 'true');
    $('cycleMarkerModal').classList.remove('open');
    cycleState.editingMarkerId = null;
  }

  function saveMarkerFromModal() {
    const date = ($('cmDate').value || '').trim();
    clearMarkerError();
    if (!isStrictUtcDate(date)) { showMarkerError('Enter a valid calendar date (YYYY-MM-DD).'); return; }
    const asset = cycleState.pairInfo.base;
    const pair = cycleState.pairInfo.displayName;
    // Nearest-candle price lookup
    const candles = cycleState.history?.candles || [];
    let priceAtDate = null, nearestCandleDate = null;
    if (candles.length) {
      let best = null;
      for (const c of candles) {
        const diff = Math.abs(daysBetween(c.date, date) || 0);
        if (!best || diff < best.diff) best = { candle: c, diff };
      }
      if (best) { priceAtDate = Number(best.candle.close); nearestCandleDate = best.candle.date; }
    }
    const record = {
      id: cycleState.editingMarkerId || uid(),
      asset, pair, date,
      label: $('cmLabel').value.trim(),
      type: $('cmType').value,
      source: 'user',
      sourceConfidence: 'low',
      notes: $('cmNotes').value.trim(),
      priceAtDate, nearestCandleDate,
      createdAt: nowIso(), updatedAt: nowIso()
    };
    if (cycleState.editingMarkerId) {
      const idx = cycleState.userMarkers.findIndex((m) => m.id === cycleState.editingMarkerId);
      if (idx >= 0) {
        record.createdAt = cycleState.userMarkers[idx].createdAt || nowIso();
        cycleState.userMarkers[idx] = record;
      }
    } else {
      cycleState.userMarkers.push(record);
    }
    saveUserMarkers();
    closeMarkerModal();
    renderMarkerList();
    renderMarkers();
  }

  function deleteMarker(id) {
    cycleState.userMarkers = cycleState.userMarkers.filter((m) => m.id !== id);
    saveUserMarkers();
    renderMarkerList();
    renderMarkers();
  }

  function exportMarkers(kind) {
    const asset = cycleState.pairInfo.base;
    const rows = cycleState.userMarkers.filter((m) => m.asset === asset);
    let blob, name;
    if (kind === 'csv') {
      const header = 'id,asset,pair,date,type,label,source,sourceConfidence,priceAtDate,nearestCandleDate,notes,createdAt,updatedAt';
      const csv = [header, ...rows.map((m) => [m.id, m.asset, m.pair, m.date, m.type, m.label, m.source, m.sourceConfidence, m.priceAtDate ?? '', m.nearestCandleDate ?? '', (m.notes || '').replace(/,/g, ';'), m.createdAt, m.updatedAt].map((v) => `"${String(v ?? '').replace(/"/g, '""')}"`).join(','))].join('\n');
      blob = new Blob([csv], { type: 'text/csv' });
      name = `${asset}-cycle-markers-${new Date().toISOString().slice(0, 10)}.csv`;
    } else {
      blob = new Blob([JSON.stringify(rows, null, 2)], { type: 'application/json' });
      name = `${asset}-cycle-markers-${new Date().toISOString().slice(0, 10)}.json`;
    }
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = name; a.click();
    URL.revokeObjectURL(url);
  }

  function importMarkers(file) {
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(reader.result);
        if (!Array.isArray(parsed)) throw new Error('File must contain a JSON array of markers.');
        let added = 0, skipped = 0;
        for (const raw of parsed) {
          if (!raw || !raw.date || !raw.asset) { skipped++; continue; }
          const record = {
            id: raw.id || uid(),
            asset: String(raw.asset).toUpperCase(),
            pair: raw.pair || '',
            date: String(raw.date).slice(0, 10),
            label: raw.label || '',
            type: MARKER_TYPES[raw.type] ? raw.type : 'user',
            source: 'imported',
            sourceConfidence: ['high', 'medium', 'low'].includes(raw.sourceConfidence) ? raw.sourceConfidence : 'low',
            notes: raw.notes || '',
            priceAtDate: Number.isFinite(Number(raw.priceAtDate)) ? Number(raw.priceAtDate) : null,
            nearestCandleDate: raw.nearestCandleDate || null,
            createdAt: raw.createdAt || nowIso(),
            updatedAt: nowIso()
          };
          // Dedupe on (asset, date, type)
          if (cycleState.userMarkers.some((m) => m.asset === record.asset && m.date === record.date && m.type === record.type)) { skipped++; continue; }
          cycleState.userMarkers.push(record);
          added++;
        }
        saveUserMarkers();
        renderMarkerList();
        renderMarkers();
        showMarkerStatus(`Imported ${added} markers. Skipped ${skipped}.`, added > 0 ? 'ok' : '');
      } catch (err) {
        showMarkerStatus(`Import failed: ${err.message}`, 'error');
      }
    };
    reader.readAsText(file);
  }

  // -------- Fractal compare --------

  async function runFractalCompare() {
    const a1 = ($('cycleAStart').value || '').trim();
    const a2 = ($('cycleAEnd').value || '').trim();
    const b1 = ($('cycleBStart').value || '').trim();
    const b2 = ($('cycleBEnd').value || '').trim();
    if (!(a1 && a2 && b1 && b2)) { $('cycleFractalResult').innerHTML = '<p class="muted">Enter both range A and range B.</p>'; return; }
    // V10.4/F-005 + F-015: reject bad ranges client-side before hitting the server.
    const clientErrs = [];
    if (!isStrictUtcDate(a1) || !isStrictUtcDate(a2)) clientErrs.push('Range A dates must be valid YYYY-MM-DD.');
    if (!isStrictUtcDate(b1) || !isStrictUtcDate(b2)) clientErrs.push('Range B dates must be valid YYYY-MM-DD.');
    if (isStrictUtcDate(a1) && isStrictUtcDate(a2) && a1 > a2) clientErrs.push('Range A is reversed (start is after end).');
    if (isStrictUtcDate(b1) && isStrictUtcDate(b2) && b1 > b2) clientErrs.push('Range B is reversed (start is after end).');
    if (clientErrs.length) {
      $('cycleFractalResult').innerHTML = `<div class="cycle-warning error">${clientErrs.map((e) => esc(e)).join('<br>')}</div>`;
      return;
    }
    const q = pairQuery();
    try {
      const res = await apiGet(`/api/cycle/compare-ranges?${q}&aStart=${a1}&aEnd=${a2}&bStart=${b1}&bEnd=${b2}`);
      const c = res.comparison;
      // V10.4/F-009: surface BOTH correlations. Path correlation and return correlation
      // answer different questions; conflating them is what let cherry-picked ranges look
      // "identical" in V10.3.
      const rows = [
        ['Similarity', c.similarity],
        ['Price-path correlation', fmtNum(c.pricePathCorrelation, 3)],
        ['Return correlation (daily)', c.returnCorrelation != null ? fmtNum(c.returnCorrelation, 3) : '—'],
        ['Days A', fmtNum(c.daysA, 0)],
        ['Days B', fmtNum(c.daysB, 0)],
        ['Return A', fmtPct(c.returnA)],
        ['Return B', fmtPct(c.returnB)],
        ['Days compared', fmtNum(c.daysCompared, 0)]
      ];
      let html = rows.map(([k, v]) => `<div class="kv"><span class="k">${esc(k)}</span><span class="v">${esc(String(v))}</span></div>`).join('');
      if (c.warning) html += `<div class="cycle-warning">${esc(c.warning)}</div>`;
      html += `<div class="cycle-formula tiny">${esc(c.disclaimer || res.disclaimer || '')}</div>`;
      $('cycleFractalResult').innerHTML = html;
      if ($('cycleMode').value === 'fractal') { renderChart(); }
    } catch (err) {
      $('cycleFractalResult').innerHTML = `<div class="cycle-warning error">${esc(err.message)}</div>`;
    }
  }

  // -------- Trade planning calculator --------

  // V10.4/F-010: trade planner must reject non-positive or nonsensical inputs
  // instead of computing negative position sizes or infinite R:R.
  function validateTradePlan({ account, riskPct, entry, stop, target, feePct, slipPct, heldUnits, avgPrice, cashAvailable, maxAllocPct }) {
    const errs = [];
    if (!Number.isFinite(account) || account <= 0) errs.push('Account size must be a positive number.');
    if (!Number.isFinite(riskPct) || riskPct <= 0) errs.push('Risk % must be a positive number.');
    if (Number.isFinite(riskPct) && riskPct > 100) errs.push('Risk % cannot exceed 100.');
    if (!Number.isFinite(entry) || entry <= 0) errs.push('Entry price must be a positive number.');
    if (!Number.isFinite(stop) || stop <= 0) errs.push('Stop price must be a positive number.');
    if (Number.isFinite(entry) && Number.isFinite(stop) && entry === stop) errs.push('Entry must differ from stop.');
    if (Number.isFinite(target) && target <= 0) errs.push('Target price must be positive when provided.');
    if (Number.isFinite(feePct) && feePct < 0) errs.push('Fee % cannot be negative.');
    if (Number.isFinite(slipPct) && slipPct < 0) errs.push('Slippage % cannot be negative.');
    if (Number.isFinite(heldUnits) && heldUnits < 0) errs.push('Current units held cannot be negative.');
    if (Number.isFinite(avgPrice) && avgPrice < 0) errs.push('Average buy price cannot be negative.');
    if (Number.isFinite(cashAvailable) && cashAvailable < 0) errs.push('Cash available cannot be negative.');
    if (Number.isFinite(maxAllocPct) && (maxAllocPct < 0 || maxAllocPct > 100)) errs.push('Max portfolio allocation % must be between 0 and 100.');
    return errs;
  }

  function allocationMultiplier(signalQuality, cyclePosition, rr, riskPct) {
    const signalBase = { confirmed: 0.25, watch: 0.10, blocked: 0, exit: 0 }[signalQuality] ?? 0;
    const cycleBase = { early: 1, mid: 0.65, late: 0.30, riskoff: 0 }[cyclePosition] ?? 0.5;
    const rrPenalty = Number.isFinite(rr) ? (rr >= 1.8 ? 1 : rr >= 1.2 ? 0.35 : 0) : 0.5;
    const riskPenalty = Number.isFinite(riskPct) ? (riskPct <= 1 ? 1 : riskPct <= 2 ? 0.5 : 0.25) : 0.5;
    return signalBase * cycleBase * rrPenalty * riskPenalty;
  }

  function computeAllocationRecommendation({ account, riskPct, entry, stop, target, heldUnits, avgPrice, cashAvailable, maxAllocPct, signalQuality, cyclePosition }) {
    const long = entry > stop;
    const riskPerUnit = Math.abs(entry - stop);
    const rewardPerUnit = Number.isFinite(target) ? Math.abs(target - entry) : null;
    const rr = rewardPerUnit != null ? rewardPerUnit / riskPerUnit : null;
    const currentUnits = Number.isFinite(heldUnits) ? heldUnits : 0;
    const cash = Number.isFinite(cashAvailable) ? cashAvailable : 0;
    const maxAllocation = Number.isFinite(maxAllocPct) ? maxAllocPct : 25;
    const currentNotional = currentUnits * entry;
    const costBasis = currentUnits * (Number.isFinite(avgPrice) && avgPrice > 0 ? avgPrice : entry);
    const unrealizedPct = costBasis > 0 ? ((currentNotional - costBasis) / costBasis) * 100 : null;
    const maxPositionNotional = account * maxAllocation / 100;
    const allocationRoom = Math.max(0, maxPositionNotional - currentNotional);
    const riskBudget = account * riskPct / 100;
    const currentStopRisk = currentUnits * riskPerUnit;
    const riskRoomDollars = Math.max(0, riskBudget - currentStopRisk);
    const riskRoomNotional = riskPerUnit > 0 ? (riskRoomDollars / riskPerUnit) * entry : 0;
    const multiplier = allocationMultiplier(signalQuality, cyclePosition, rr, riskPct);
    const grossRecommended = cash * multiplier;
    const recommendedCash = long ? Math.max(0, Math.min(grossRecommended, cash, allocationRoom, riskRoomNotional)) : 0;
    const recommendedPctOfCash = cash > 0 ? recommendedCash / cash * 100 : 0;
    const recommendedPctOfAccount = account > 0 ? recommendedCash / account * 100 : 0;
    const recommendedUnits = entry > 0 ? recommendedCash / entry : 0;
    const totalNotionalAfter = currentNotional + recommendedCash;
    const finalAllocationPct = account > 0 ? totalNotionalAfter / account * 100 : null;
    const reasons = [];
    if (!long) reasons.push('This looks like a short/exit plan; on spot, new buy allocation is forced to 0%.');
    if (signalQuality !== 'confirmed') reasons.push('Signal quality is not confirmed, so deployment is heavily reduced or blocked.');
    if (cyclePosition === 'late') reasons.push('Late-cycle/stretched context cuts deployment size.');
    if (cyclePosition === 'riskoff') reasons.push('Risk-off cycle context blocks new deployment.');
    if (Number.isFinite(rr) && rr < 1.8) reasons.push('Reward/risk is below the strict 1.8:1 confirmation threshold.');
    if (currentStopRisk >= riskBudget) reasons.push('Existing position already uses the selected stop-risk budget.');
    if (currentNotional >= maxPositionNotional) reasons.push('Existing position already meets or exceeds your max allocation cap.');
    if (!cash) reasons.push('No cash available was entered.');
    if (!reasons.length) reasons.push('Conservative add size respects cash, max allocation, stop-risk budget, signal quality, and cycle position.');
    return { recommendedCash, recommendedPctOfCash, recommendedPctOfAccount, recommendedUnits, finalAllocationPct, currentNotional, unrealizedPct, allocationRoom, riskRoomDollars, riskRoomNotional, reasons };
  }

  function computeTradePlan() {
    const account = Number($('tpAccount').value);
    const riskPct = Number($('tpRiskPct').value);
    const entry = Number($('tpEntry').value);
    const stop = Number($('tpStop').value);
    const targetRaw = $('tpTarget').value;
    const target = targetRaw === '' ? null : Number(targetRaw);
    const feePct = Number($('tpFeePct').value) || 0;
    const slipPct = Number($('tpSlipPct').value) || 0;
    const heldUnits = $('tpHeldUnits') ? Number($('tpHeldUnits').value || 0) : 0;
    const avgPriceRaw = $('tpAvgPrice')?.value || '';
    const avgPrice = avgPriceRaw === '' ? null : Number(avgPriceRaw);
    const cashAvailable = $('tpCashAvailable') ? Number($('tpCashAvailable').value || 0) : 0;
    const maxAllocPct = $('tpMaxAllocPct')?.value === '' ? 25 : Number($('tpMaxAllocPct')?.value || 25);
    const signalQuality = $('tpSignalQuality')?.value || 'blocked';
    const cyclePosition = $('tpCyclePosition')?.value || 'mid';
    const errs = validateTradePlan({ account, riskPct, entry, stop, target, feePct, slipPct, heldUnits, avgPrice, cashAvailable, maxAllocPct });
    if (errs.length) {
      $('tpResult').innerHTML = `<div class="cycle-warning error">${errs.map((e) => esc(e)).join('<br>')}</div>`;
      if ($('tpAllocationResult')) $('tpAllocationResult').innerHTML = '';
      return;
    }
    const long = entry > stop;
    const riskPerUnit = Math.abs(entry - stop);
    const rewardPerUnit = Number.isFinite(target) ? Math.abs(target - entry) : null;
    const rr = rewardPerUnit != null ? rewardPerUnit / riskPerUnit : null;
    const riskDollars = account * riskPct / 100;
    const positionSize = riskDollars / riskPerUnit;
    // Fees + slippage applied to both entry and exit legs.
    const costPct = (feePct + slipPct) / 100 * 2;
    const q = cycleState.history?.quote?.vsCurrency?.toUpperCase() || '';
    const breakEven = long ? entry * (1 + costPct) : entry * (1 - costPct);
    const targetProfit = Number.isFinite(target) ? positionSize * (target - entry) * (long ? 1 : -1) : null;
    const maxLoss = positionSize * riskPerUnit;
    const invalidation = stop;
    const html = [
      ['Direction', long ? 'LONG' : 'SHORT'],
      ['Risk / unit', fmtPrice(riskPerUnit, q)],
      ['Reward / unit', rewardPerUnit != null ? fmtPrice(rewardPerUnit, q) : '—'],
      ['R:R ratio', Number.isFinite(rr) ? `${fmtNum(rr, 2)}:1` : '—'],
      ['Position size (units)', fmtNum(positionSize, 6)],
      ['Position notional', fmtPrice(positionSize * entry, q)],
      ['Max loss', fmtPrice(maxLoss, q)],
      ['Target profit', Number.isFinite(targetProfit) ? fmtPrice(targetProfit, q) : '—'],
      ['Break-even (after fees & slippage)', fmtPrice(breakEven, q)],
      ['Invalidation level (stop)', fmtPrice(invalidation, q)],
      ['Required move to target', Number.isFinite(target) ? fmtPct(((target - entry) / entry) * 100 * (long ? 1 : -1)) : '—']
    ].map(([k, v]) => `<div class="kv"><span class="k">${esc(k)}</span><span class="v">${esc(String(v))}</span></div>`).join('');
    $('tpResult').innerHTML = html;

    const allocation = computeAllocationRecommendation({ account, riskPct, entry, stop, target, heldUnits, avgPrice, cashAvailable, maxAllocPct, signalQuality, cyclePosition });
    if ($('tpAllocationResult')) {
      const allocationRows = [
        ['Recommended add', fmtPrice(allocation.recommendedCash, q)],
        ['Use of available cash', `${fmtNum(allocation.recommendedPctOfCash, 1)}%`],
        ['Account deployment now', `${fmtNum(allocation.recommendedPctOfAccount, 2)}%`],
        ['Estimated units to add', fmtNum(allocation.recommendedUnits, 6)],
        ['Final allocation after add', Number.isFinite(allocation.finalAllocationPct) ? `${fmtNum(allocation.finalAllocationPct, 2)}%` : '—'],
        ['Current position notional', fmtPrice(allocation.currentNotional, q)],
        ['Unrealized P/L from avg price', Number.isFinite(allocation.unrealizedPct) ? fmtPct(allocation.unrealizedPct) : '—'],
        ['Remaining allocation room', fmtPrice(allocation.allocationRoom, q)],
        ['Remaining stop-risk room', fmtPrice(allocation.riskRoomDollars, q)]
      ].map(([k, v]) => `<div class="kv"><span class="k">${esc(k)}</span><span class="v">${esc(String(v))}</span></div>`).join('');
      const reasonHtml = allocation.reasons.map((r) => `<li>${esc(r)}</li>`).join('');
      $('tpAllocationResult').innerHTML = `<div class="allocation-title">Conservative cycle allocation recommendation</div>${allocationRows}<ul class="tiny allocation-reasons">${reasonHtml}</ul>`;
    }
  }

  // -------- Wiring --------

  function wire() {
    const openBtn = $('openCycleTracker');
    if (openBtn) openBtn.addEventListener('click', openTracker);
    $('cycleClose')?.addEventListener('click', closeTracker);
    $('cycleReload')?.addEventListener('click', () => loadAll().catch((e) => showError(e.message)));
    ['cycleMode', 'cycleShowHalvings', 'cycleShowPivots', 'cycleShowUserMarkers'].forEach((id) => {
      $(id)?.addEventListener('change', () => renderChart());
    });
    ['cycleFrom', 'cycleTo'].forEach((id) => $(id)?.addEventListener('change', () => loadAll().catch((e) => showError(e.message))));
    $('cycleMarkerFilter')?.addEventListener('change', () => { cycleState.markerFilter = $('cycleMarkerFilter').value; renderMarkerList(); });

    // Marker CRUD
    $('cycleAddMarker')?.addEventListener('click', () => openMarkerModal());
    $('cmCancel')?.addEventListener('click', closeMarkerModal);
    $('cmSave')?.addEventListener('click', saveMarkerFromModal);
    $('cycleMarkerList')?.addEventListener('click', (e) => {
      const btn = e.target.closest('button[data-action]');
      if (!btn) return;
      const id = btn.dataset.id;
      if (btn.dataset.action === 'edit') {
        const marker = cycleState.userMarkers.find((m) => m.id === id);
        if (marker) openMarkerModal(marker);
      } else if (btn.dataset.action === 'delete') {
        if (confirm('Delete this marker?')) deleteMarker(id);
      }
    });
    $('cycleExportMarkers')?.addEventListener('click', () => exportMarkers('json'));
    $('cycleExportCsv')?.addEventListener('click', () => exportMarkers('csv'));
    $('cycleImportMarkers')?.addEventListener('change', (e) => {
      const file = e.target.files?.[0];
      if (file) importMarkers(file);
      e.target.value = '';
    });

    $('cycleRunFractal')?.addEventListener('click', runFractalCompare);
    $('tpCompute')?.addEventListener('click', computeTradePlan);

    // Close on ESC or click outside
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && cycleState.open) closeTracker();
    });
    $('cycleTracker')?.addEventListener('click', (e) => {
      if (e.target.id === 'cycleTracker') closeTracker();
    });
  }

  // Initialize once DOM is ready and app.js has bound.
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', wire);
  } else {
    wire();
  }

  // Expose for debugging
  window.CycleTracker = { open: openTracker, close: closeTracker, state: cycleState };
})();
