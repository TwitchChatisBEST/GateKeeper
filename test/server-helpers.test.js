import test from 'node:test';
import assert from 'node:assert/strict';
import {
  app,
  cleanAssetSymbol,
  normalizeOhlcRows,
  ohlcCacheTtl,
  parseIntegerParam,
  parseInterval,
  parseUserDateRange,
  resolveBtcBenchmarkQuote
} from '../server.js';

test('parseIntegerParam falls back on invalid values and clamps valid values', () => {
  assert.equal(parseIntegerParam('abc', 25, 10, 100), 25);
  assert.equal(parseIntegerParam('5', 25, 10, 100), 10);
  assert.equal(parseIntegerParam('250', 25, 10, 100), 100);
  assert.equal(parseIntegerParam('42.9', 25, 10, 100), 42);
});

test('parseInterval accepts only Kraken-supported intervals', () => {
  assert.equal(parseInterval('15'), 15);
  assert.equal(parseInterval('2'), null);
  assert.equal(parseInterval('abc'), 60);
});

test('ohlc cache ttl is bounded for long crypto timeframes', () => {
  assert.equal(ohlcCacheTtl(1), 10_000);
  assert.equal(ohlcCacheTtl(1440), 60_000);
  assert.equal(ohlcCacheTtl(10080), 60_000);
});

test('normalizeOhlcRows filters invalid rows and sorts by time', () => {
  const rows = [
    [3, '101', '103', '100', '102', '101', '7', 3],
    [1, '99', '100', '98', '99.5', '99', '5', 2],
    [2, 'bad', '101', '99', '100', '100', '4', 1],
    [4, '100', '99', '101', '100', '100', '4', 1]
  ];
  const candles = normalizeOhlcRows(rows);
  assert.deepEqual(candles.map((candle) => candle.time), [1, 3]);
});

test('asset symbol cleanup preserves Kraken XBT/BTC display semantics', () => {
  assert.equal(cleanAssetSymbol('XXBT'), 'BTC');
  assert.equal(cleanAssetSymbol('ZUSD'), 'USD');
});

// -----------------------------------------------------------------------------
// V10.4/F-007: BTC benchmark pair resolution
// -----------------------------------------------------------------------------
test('V10.4/F-007: resolveBtcBenchmarkQuote maps quote currency to the right Kraken pair', () => {
  assert.deepEqual(resolveBtcBenchmarkQuote({ vsCurrency: 'usd' }).krakenPair, 'XXBTZUSD');
  assert.deepEqual(resolveBtcBenchmarkQuote({ vsCurrency: 'cad' }).krakenPair, 'XBTCAD');
  assert.deepEqual(resolveBtcBenchmarkQuote({ vsCurrency: 'eur' }).krakenPair, 'XXBTZEUR');
  assert.deepEqual(resolveBtcBenchmarkQuote({ vsCurrency: 'gbp' }).krakenPair, 'XXBTZGBP');
  assert.deepEqual(resolveBtcBenchmarkQuote({ vsCurrency: 'jpy' }).krakenPair, 'XXBTZJPY');
  // Stablecoin quote should proxy to USD.
  assert.equal(resolveBtcBenchmarkQuote({ vsCurrency: 'usd', note: 'proxy for USDT' }).quote, 'USD');
});

// -----------------------------------------------------------------------------
// V10.4/F-015: server-side reversed / invalid date rejection
// -----------------------------------------------------------------------------
test('V10.4/F-015: parseUserDateRange rejects reversed ranges with 400 statusCode', () => {
  const fakeReq = { query: { aStart: '2024-06-01', aEnd: '2024-01-01' } };
  assert.throws(
    () => parseUserDateRange(fakeReq, { fromKey: 'aStart', toKey: 'aEnd', label: 'range A', requireBoth: true }),
    (err) => err.statusCode === 400 && /Reversed/i.test(err.message)
  );
});

test('V10.4/F-015: parseUserDateRange rejects malformed dates with 400 statusCode', () => {
  const fakeReq = { query: { from: '2025-02-31', to: '2025-03-01' } };
  assert.throws(
    () => parseUserDateRange(fakeReq, { fromKey: 'from', toKey: 'to', label: 'history range' }),
    (err) => err.statusCode === 400 && /Invalid start date/i.test(err.message)
  );
});

test('V10.4/F-015: parseUserDateRange accepts a good range and returns ISO strings', () => {
  const fakeReq = { query: { from: '2024-01-01', to: '2024-06-01' } };
  const out = parseUserDateRange(fakeReq, { fromKey: 'from', toKey: 'to', label: 'history range' });
  assert.equal(out.from, '2024-01-01');
  assert.equal(out.to, '2024-06-01');
});

test('V10.4/F-015: parseUserDateRange without params returns nulls when not required', () => {
  const out = parseUserDateRange({ query: {} }, { fromKey: 'from', toKey: 'to' });
  assert.equal(out.from, null);
  assert.equal(out.to, null);
});

// -----------------------------------------------------------------------------
// V10.4/F-025: /api 404 handler returns JSON, not SPA HTML
// -----------------------------------------------------------------------------
function listenOnce() {
  return new Promise((resolve) => {
    const server = app.listen(0, () => resolve(server));
  });
}

async function fetchJson(server, path) {
  const { port } = server.address();
  const res = await fetch(`http://127.0.0.1:${port}${path}`);
  const text = await res.text();
  let body = null;
  try { body = JSON.parse(text); } catch { body = { __raw: text }; }
  return { status: res.status, contentType: res.headers.get('content-type'), body };
}

test('V10.4/F-025: unknown /api route returns 404 JSON, not the SPA HTML shell', async () => {
  const server = await listenOnce();
  try {
    const res = await fetchJson(server, '/api/definitely-not-a-real-route');
    assert.equal(res.status, 404);
    assert.ok(res.contentType && res.contentType.includes('application/json'), 'must return JSON content-type');
    assert.equal(res.body.ok, false);
    assert.equal(res.body.error, 'API route not found.');
    // Extra defense: must not accidentally return the SPA HTML.
    assert.ok(!('__raw' in res.body), 'response must parse as JSON, never HTML');
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

test('V10.4/F-025: nested unknown /api/* route also returns JSON 404', async () => {
  const server = await listenOnce();
  try {
    const res = await fetchJson(server, '/api/foo/bar/baz');
    assert.equal(res.status, 404);
    assert.equal(res.body.ok, false);
    assert.equal(res.body.error, 'API route not found.');
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

test('V10.4/F-015: /api/cycle/compare-ranges rejects reversed dates with 400 JSON', async () => {
  const server = await listenOnce();
  try {
    const qs = new URLSearchParams({
      base: 'BTC',
      quote: 'USD',
      pair: 'XXBTZUSD',
      aStart: '2024-06-01',
      aEnd: '2024-01-01',
      bStart: '2018-01-01',
      bEnd: '2018-06-01'
    });
    const res = await fetchJson(server, `/api/cycle/compare-ranges?${qs.toString()}`);
    assert.equal(res.status, 400);
    assert.equal(res.body.ok, false);
    assert.ok(/Reversed/i.test(res.body.error), `expected reversed-range error, got ${res.body.error}`);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});
