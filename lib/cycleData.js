// Cycle Tracker data service.
// Fetches long-range daily OHLC. Primary: CoinGecko public market_chart/range (no API key).
// Fallback: Kraken interval=1440 (daily) OHLC for whatever candles it can provide.
// Every returned series carries { source, sourceUrl, note } so the UI can be honest about origin.

import { KRAKEN_TO_COINGECKO, resolveCoingeckoId, resolveQuoteCurrency } from './assetMappings.js';
import { parseUtcDate, toIsoDate } from './cycleMath.js';

const COINGECKO_BASE = 'https://api.coingecko.com/api/v3';
const KRAKEN_BASE = 'https://api.kraken.com/0/public';
// Historical cache lives for 6h - daily candles for closed history rarely change.
const HISTORY_CACHE_TTL_MS = 6 * 60 * 60 * 1000;
const historyCache = new Map();
// V10.4/F-006: dedupe concurrent identical fetches. Without this, opening the Cycle
// Tracker for a fresh pair fires ~4 upstream requests in parallel (history, stats,
// halving, btc-comparison), one per endpoint. We collapse them onto the same Promise.
const inFlightHistory = new Map();

function cacheKey(parts) {
  return parts.map((v) => String(v ?? '')).join('|');
}

function getCached(key) {
  const entry = historyCache.get(key);
  if (!entry) return null;
  if (Date.now() - entry.timestamp > HISTORY_CACHE_TTL_MS) {
    historyCache.delete(key);
    return null;
  }
  return entry.data;
}

function setCached(key, data) {
  if (historyCache.size > 200) {
    const first = historyCache.keys().next().value;
    if (first) historyCache.delete(first);
  }
  historyCache.set(key, { timestamp: Date.now(), data });
}

function rangeDays(fromDate, toDate) {
  const from = parseUtcDate(fromDate);
  const to = parseUtcDate(toDate);
  if (!from || !to) return null;
  return Math.round((to.getTime() - from.getTime()) / 86_400_000);
}

function friendlyUpstreamNote(source, err) {
  const msg = String(err?.message || err || '');
  if (/401|allowed time range|exceeds/i.test(msg)) {
    return `${source} could not provide that much free historical data, so the tracker used Kraken exchange candles instead.`;
  }
  if (/429|rate/i.test(msg)) {
    return `${source} rate-limited the request, so the tracker used Kraken exchange candles instead.`;
  }
  return `${source} was unavailable, so the tracker used Kraken exchange candles instead.`;
}

/**
 * Aggregate a series of [timestampMs, price] points into daily UTC candles.
 * CoinGecko returns one point per day at 00:00 UTC when range > 90 days.
 * For shorter ranges (hourly), we bucket into daily close = last price of that UTC day.
 */
function pointsToDailyCandles(points, volumePoints = []) {
  if (!Array.isArray(points) || !points.length) return [];
  const byDate = new Map();
  for (const [ts, price] of points) {
    if (!Number.isFinite(ts) || !Number.isFinite(price) || price <= 0) continue;
    const date = toIsoDate(ts);
    if (!date) continue;
    const existing = byDate.get(date);
    if (!existing) {
      byDate.set(date, { date, open: price, high: price, low: price, close: price, volume: 0, ts });
    } else {
      existing.high = Math.max(existing.high, price);
      existing.low = Math.min(existing.low, price);
      existing.close = price; // last observed = daily close
      existing.ts = ts;
    }
  }
  const volumeByDate = new Map();
  for (const [ts, vol] of volumePoints || []) {
    if (!Number.isFinite(ts) || !Number.isFinite(vol)) continue;
    const date = toIsoDate(ts);
    if (!date) continue;
    volumeByDate.set(date, vol);
  }
  for (const [date, candle] of byDate) {
    if (volumeByDate.has(date)) candle.volume = volumeByDate.get(date);
  }
  return [...byDate.values()].sort((a, b) => a.date.localeCompare(b.date));
}

async function fetchJson(url, { timeoutMs = 15_000, headers = {} } = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      headers: { 'User-Agent': 'twitchs-trading-tracker/cycle-tracker read-only', 'Accept': 'application/json', ...headers }
    });
    if (!res.ok) {
      const body = await res.text().catch(() => '');
      throw new Error(`HTTP ${res.status} ${res.statusText}${body ? `: ${body.slice(0, 200)}` : ''}`);
    }
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Fetch long-range daily candles from CoinGecko.
 * fromDate / toDate: YYYY-MM-DD strings (UTC).
 */
async function fetchCoingeckoRange(coinId, vsCurrency, fromDate, toDate) {
  const from = Math.floor(parseUtcDate(fromDate).getTime() / 1000);
  const to = Math.floor(parseUtcDate(toDate).getTime() / 1000);
  const url = `${COINGECKO_BASE}/coins/${encodeURIComponent(coinId)}/market_chart/range?vs_currency=${encodeURIComponent(vsCurrency)}&from=${from}&to=${to}&precision=full`;
  const json = await fetchJson(url);
  return {
    candles: pointsToDailyCandles(json.prices || [], json.total_volumes || []),
    source: 'coingecko',
    sourceUrl: url
  };
}

/**
 * Fetch Kraken daily OHLC (limited window - Kraken returns ~720 candles).
 * Used as a fallback when CoinGecko is unavailable or the asset has no CoinGecko mapping.
 */
async function fetchKrakenDaily(krakenPair, sinceDate) {
  const params = new URLSearchParams({ pair: krakenPair, interval: '1440' });
  if (sinceDate) {
    const since = Math.floor(parseUtcDate(sinceDate).getTime() / 1000);
    params.set('since', String(since));
  }
  const url = `${KRAKEN_BASE}/OHLC?${params.toString()}`;
  const json = await fetchJson(url);
  if (Array.isArray(json.error) && json.error.length) {
    throw new Error(`Kraken error: ${json.error.join(', ')}`);
  }
  const result = json.result || {};
  const dataKey = Object.keys(result).find((k) => k !== 'last');
  const rows = dataKey ? result[dataKey] : [];
  const candles = rows
    .map((r) => ({
      date: toIsoDate(Number(r[0]) * 1000),
      open: Number(r[1]),
      high: Number(r[2]),
      low: Number(r[3]),
      close: Number(r[4]),
      volume: Number(r[6]),
      ts: Number(r[0]) * 1000
    }))
    .filter((c) => c.date && Number.isFinite(c.close) && c.close > 0)
    .sort((a, b) => a.date.localeCompare(b.date));
  return { candles, source: 'kraken', sourceUrl: url };
}

/**
 * Main historical fetch. Returns:
 *   { candles, source, sourceUrl, mapping, quote, warnings }
 * If no data available, candles is empty and warnings explains why.
 */
export async function getDailyHistory({ krakenBase, krakenQuote, krakenPair, fromDate, toDate } = {}) {
  const warnings = [];
  const mapping = resolveCoingeckoId(krakenBase);
  const quote = resolveQuoteCurrency(krakenQuote);
  if (quote.note) warnings.push(quote.note);

  // V10.4/F-021/F-022: cache key MUST include krakenPair, because two different
  // pairs can map to the same coin id + vs_currency (e.g. XBTCAD vs XXBTZCAD)
  // and callers rely on the pair for the Kraken fallback branch.
  const key = cacheKey(['history', mapping.id || krakenBase, quote.vsCurrency, krakenPair || '', fromDate, toDate]);
  const cached = getCached(key);
  if (cached) return cached;

  // V10.4/F-006: collapse concurrent identical requests onto one Promise.
  const inFlight = inFlightHistory.get(key);
  if (inFlight) return inFlight;

  const promise = (async () => {
    const spanDays = rangeDays(fromDate, toDate);
    const baseSymbol = String(krakenBase || '').toUpperCase();

    // V10.5: for a Kraken trading tracker, prefer Kraken's real exchange OHLC
    // whenever a Kraken pair is available. This avoids pretending that a free
    // long-range CoinGecko request can power multi-cycle exchange analysis.
    if (krakenPair) {
      try {
        const k = await fetchKrakenDaily(krakenPair, fromDate);
        if (k.candles.length) {
          const filtered = k.candles.filter((c) => (!fromDate || c.date >= fromDate) && (!toDate || c.date <= toDate));
          const dataStart = filtered[0]?.date || k.candles[0]?.date || null;
          const dataEnd = filtered.at?.(-1)?.date || k.candles.at?.(-1)?.date || null;
          const friendlyWarnings = [...warnings];
          if (dataStart && fromDate && dataStart > fromDate) {
            friendlyWarnings.push(`Available Kraken history starts on ${dataStart}; analysis uses the available range instead of fabricating older ${baseSymbol} data.`);
          }
          if (filtered.length && filtered.length < 900) {
            friendlyWarnings.push(`Using Kraken daily OHLC (${filtered.length} candles). This is real exchange data, but it is not enough for full multi-cycle analysis.`);
          }
          const payload = {
            candles: filtered,
            source: k.source,
            sourceUrl: k.sourceUrl,
            dataGranularity: 'kraken_daily_ohlc',
            mapping: { ...mapping, symbol: baseSymbol },
            quote: { ...quote, normalizePct: quote.normalizePct },
            krakenPair,
            fromDate,
            toDate,
            availableFrom: dataStart,
            availableTo: dataEnd,
            warnings: friendlyWarnings
          };
          setCached(key, payload);
          return payload;
        }
        warnings.push('Kraken returned no daily candles for the requested range.');
      } catch (err) {
        warnings.push(`Kraken fallback failed: ${err.message}`);
      }
    }

    // If Kraken cannot supply the pair, try CoinGecko only for sane public-API windows.
    // Large windows on the public API often return 401 "allowed range" errors, which were
    // previously leaked into the UI. We avoid that call and explain the limitation instead.
    if (mapping.id && (!Number.isFinite(spanDays) || spanDays <= 365)) {
      try {
        const cg = await fetchCoingeckoRange(mapping.id, quote.vsCurrency, fromDate, toDate);
        if (cg.candles.length) {
          const payload = {
            candles: cg.candles,
            source: cg.source,
            sourceUrl: cg.sourceUrl,
            dataGranularity: 'sampled_daily_market_data',
            mapping: { ...mapping, symbol: baseSymbol },
            quote,
            krakenPair: krakenPair || null,
            fromDate,
            toDate,
            availableFrom: cg.candles[0]?.date || null,
            availableTo: cg.candles.at?.(-1)?.date || null,
            warnings: [...warnings, 'Using CoinGecko sampled daily market data. This is not true Kraken OHLC.']
          };
          setCached(key, payload);
          return payload;
        }
        warnings.push('CoinGecko returned no candles for the requested range.');
      } catch (err) {
        warnings.push(friendlyUpstreamNote('CoinGecko', err));
      }
    } else if (mapping.id && Number.isFinite(spanDays) && spanDays > 365) {
      warnings.push('Long-range free CoinGecko history is not requested automatically. Use the available Kraken range or add a dedicated historical data source later.');
    } else {
      warnings.push(`No verified CoinGecko mapping for ${baseSymbol}; using exchange data only.`);
    }

    return {
      candles: [],
      source: 'none',
      sourceUrl: null,
      dataGranularity: 'unavailable',
      mapping: { ...mapping, symbol: String(krakenBase || '').toUpperCase() },
      quote,
      krakenPair: krakenPair || null,
      fromDate,
      toDate,
      warnings: warnings.length ? warnings : ['Not enough historical data available for this asset.']
    };
  })();

  inFlightHistory.set(key, promise);
  try {
    return await promise;
  } finally {
    inFlightHistory.delete(key);
  }
}

export function clearCycleCache() {
  historyCache.clear();
  inFlightHistory.clear();
}

// Internal helper for tests (F-006).
export function __inFlightSize() { return inFlightHistory.size; }

export function cycleCacheStats() {
  return { entries: historyCache.size, inFlight: inFlightHistory.size };
}

// Re-exports for tests/consumers.
export { KRAKEN_TO_COINGECKO, resolveCoingeckoId, resolveQuoteCurrency };
