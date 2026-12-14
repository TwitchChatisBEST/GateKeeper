export const SUPPORTED_INTERVALS = new Set([1, 5, 15, 30, 60, 240, 1440, 10080, 21600]);
export const STRATEGY_VERSION = 'ensemble-v2.0.0-oos-consistency-gated';

export function finiteNumber(value) {
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

export function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

// One-sided Wilson score lower bound for a binomial proportion.
// Used so a hit-rate "edge" must clear its own sampling noise before it can
// help confirm a setup. z = 1.645 is a one-sided 95% bound.
export function wilsonLowerBound(successes, n, z = 1.645) {
  const s = Number(successes);
  const count = Number(n);
  if (!Number.isFinite(s) || !Number.isFinite(count) || count <= 0) return null;
  const p = clamp(s / count, 0, 1);
  const z2 = z * z;
  const denominator = 1 + z2 / count;
  const centre = p + z2 / (2 * count);
  const margin = z * Math.sqrt((p * (1 - p)) / count + z2 / (4 * count * count));
  return clamp((centre - margin) / denominator, 0, 1);
}

export function sma(values, period) {
  const result = Array(values.length).fill(null);
  if (!Number.isInteger(period) || period <= 0) return result;
  let sum = 0;
  for (let index = 0; index < values.length; index += 1) {
    const value = Number(values[index]);
    if (!Number.isFinite(value)) {
      sum = 0;
      continue;
    }
    sum += value;
    if (index >= period) sum -= Number(values[index - period]);
    if (index >= period - 1) result[index] = sum / period;
  }
  return result;
}

export function ema(values, period) {
  const result = Array(values.length).fill(null);
  if (!Number.isInteger(period) || period <= 0 || values.length < period) return result;
  const multiplier = 2 / (period + 1);
  let sum = 0;
  let count = 0;
  let seeded = false;

  for (let index = 0; index < values.length; index += 1) {
    const value = Number(values[index]);
    if (!Number.isFinite(value)) continue;

    if (!seeded) {
      sum += value;
      count += 1;
      if (count === period) {
        result[index] = sum / period;
        seeded = true;
      }
    } else {
      result[index] = (value - result[index - 1]) * multiplier + result[index - 1];
    }
  }
  return result;
}

export function rsi(values, period = 14) {
  const result = Array(values.length).fill(null);
  if (values.length <= period) return result;

  let gain = 0;
  let loss = 0;
  for (let index = 1; index <= period; index += 1) {
    const change = values[index] - values[index - 1];
    if (!Number.isFinite(change)) return result;
    if (change >= 0) gain += change;
    else loss -= change;
  }

  let avgGain = gain / period;
  let avgLoss = loss / period;
  result[period] = avgLoss === 0 ? 100 : 100 - 100 / (1 + avgGain / avgLoss);

  for (let index = period + 1; index < values.length; index += 1) {
    const change = values[index] - values[index - 1];
    if (!Number.isFinite(change)) continue;
    avgGain = (avgGain * (period - 1) + Math.max(change, 0)) / period;
    avgLoss = (avgLoss * (period - 1) + Math.max(-change, 0)) / period;
    result[index] = avgLoss === 0 ? 100 : 100 - 100 / (1 + avgGain / avgLoss);
  }
  return result;
}

function emaFromNullable(values, period) {
  const result = Array(values.length).fill(null);
  const validIndexes = [];
  const validValues = [];
  values.forEach((value, index) => {
    if (Number.isFinite(value)) {
      validIndexes.push(index);
      validValues.push(value);
    }
  });
  const validEma = ema(validValues, period);
  validIndexes.forEach((originalIndex, compactIndex) => {
    result[originalIndex] = validEma[compactIndex];
  });
  return result;
}

export function macd(values, fast = 12, slow = 26, signalPeriod = 9) {
  const fastEma = ema(values, fast);
  const slowEma = ema(values, slow);
  const line = values.map((_, index) => (
    Number.isFinite(fastEma[index]) && Number.isFinite(slowEma[index])
      ? fastEma[index] - slowEma[index]
      : null
  ));
  const signal = emaFromNullable(line, signalPeriod);
  const histogram = line.map((value, index) => (
    Number.isFinite(value) && Number.isFinite(signal[index]) ? value - signal[index] : null
  ));
  return { line, signal, histogram };
}

export function stddev(values) {
  const clean = values.filter(Number.isFinite);
  if (!clean.length) return null;
  const mean = clean.reduce((sum, value) => sum + value, 0) / clean.length;
  return Math.sqrt(clean.reduce((sum, value) => sum + (value - mean) ** 2, 0) / clean.length);
}

export function bollinger(values, period = 20, mult = 2) {
  const middleSeries = sma(values, period);
  return values.map((_, index) => {
    if (index < period - 1 || !Number.isFinite(middleSeries[index])) return { middle: null, upper: null, lower: null, widthPct: null };
    const window = values.slice(index - period + 1, index + 1);
    const deviation = stddev(window);
    const middle = middleSeries[index];
    const upper = middle + deviation * mult;
    const lower = middle - deviation * mult;
    const widthPct = middle ? ((upper - lower) / middle) * 100 : null;
    return { middle, upper, lower, widthPct };
  });
}

export function atr(candles, period = 14) {
  const trueRanges = candles.map((candle, index) => {
    if (!candle) return null;
    if (index === 0) return candle.high - candle.low;
    const prevClose = candles[index - 1]?.close;
    return Math.max(
      candle.high - candle.low,
      Math.abs(candle.high - prevClose),
      Math.abs(candle.low - prevClose)
    );
  });
  return sma(trueRanges, period);
}

export function linearRegression(values) {
  const clean = values.filter(Number.isFinite);
  const n = clean.length;
  if (n < 2) return { slope: 0, intercept: clean[0] || 0, r2: 0 };
  const xMean = (n - 1) / 2;
  const yMean = clean.reduce((sum, value) => sum + value, 0) / n;
  let numerator = 0;
  let denominator = 0;
  let totalSquares = 0;
  for (let index = 0; index < n; index += 1) {
    numerator += (index - xMean) * (clean[index] - yMean);
    denominator += (index - xMean) ** 2;
    totalSquares += (clean[index] - yMean) ** 2;
  }
  const slope = denominator ? numerator / denominator : 0;
  const intercept = yMean - slope * xMean;
  const residualSquares = clean.reduce((sum, value, index) => {
    const estimate = intercept + slope * index;
    return sum + (value - estimate) ** 2;
  }, 0);
  const r2 = totalSquares ? clamp(1 - residualSquares / totalSquares, 0, 1) : 0;
  return { slope, intercept, r2 };
}

export function calculateIndicators(candles) {
  const closes = candles.map((candle) => candle.close);
  const volumes = candles.map((candle) => candle.volume);
  return {
    closes,
    volumes,
    sma20: sma(closes, 20),
    sma50: sma(closes, 50),
    ema9: ema(closes, 9),
    ema21: ema(closes, 21),
    ema50: ema(closes, 50),
    ema200: ema(closes, 200),
    rsi14: rsi(closes, 14),
    macd: macd(closes),
    bollinger20: bollinger(closes, 20, 2),
    atr14: atr(candles, 14),
    volumeSma20: sma(volumes, 20)
  };
}

function recentReturnPct(candles, index, lookback) {
  const current = candles[index];
  const prior = candles[Math.max(0, index - lookback)];
  if (!current || !prior || prior.close <= 0) return 0;
  return ((current.close - prior.close) / prior.close) * 100;
}

function averageReturnPct(candles, index, lookback) {
  const start = Math.max(1, index - lookback + 1);
  let sum = 0;
  let count = 0;
  for (let cursor = start; cursor <= index; cursor += 1) {
    const prev = candles[cursor - 1]?.close;
    const current = candles[cursor]?.close;
    if (prev > 0 && Number.isFinite(current)) {
      sum += ((current - prev) / prev) * 100;
      count += 1;
    }
  }
  return count ? sum / count : 0;
}

function supportResistance(candles, index, lookback = 64) {
  const start = Math.max(0, index - lookback + 1);
  const window = candles.slice(start, index + 1);
  const lows = window.map((candle) => candle.low).filter(Number.isFinite);
  const highs = window.map((candle) => candle.high).filter(Number.isFinite);
  const support = lows.length ? Math.min(...lows) : null;
  const resistance = highs.length ? Math.max(...highs) : null;
  const close = candles[index]?.close;
  const span = Number.isFinite(support) && Number.isFinite(resistance) ? resistance - support : null;
  const rangePosition = span && span > 0 && Number.isFinite(close) ? clamp((close - support) / span, 0, 1) : 0.5;
  return { support, resistance, rangePosition };
}

export function classifyRegime(candles, index, indicators = calculateIndicators(candles)) {
  const candle = candles[index];
  if (!candle || !Number.isFinite(candle.close) || candle.close <= 0) {
    return { id: 'unknown', label: 'Unknown regime', trend: 'UNKNOWN', reason: 'Not enough closed-candle data.' };
  }

  const close = candle.close;
  const ema21 = indicators.ema21[index];
  const ema50 = indicators.ema50[index];
  const ema200 = indicators.ema200[index];
  const atrValue = indicators.atr14[index];
  const atrPct = atrValue && close ? (atrValue / close) * 100 : null;
  const volumeAvg = indicators.volumeSma20[index];
  const volumeRatio = volumeAvg > 0 ? candle.volume / volumeAvg : null;
  const regressionWindow = candles.slice(Math.max(0, index - 47), index + 1).map((item) => item.close);
  const trend = linearRegression(regressionWindow);
  const slopePct = close ? (trend.slope / close) * 100 : 0;
  const range = supportResistance(candles, index, 64);
  const emaSpreadPct = Number.isFinite(ema21) && Number.isFinite(ema50) ? Math.abs((ema21 - ema50) / close) * 100 : null;

  if (Number.isFinite(volumeRatio) && volumeRatio < 0.35) {
    return { id: 'low_volume', label: 'Low volume / dead market', trend: 'CHOP', atrPct, volumeRatio, reason: 'Latest closed-candle volume is far below its 20-candle average.' };
  }
  if (Number.isFinite(atrPct) && atrPct > 4.5) {
    return { id: 'high_volatility', label: 'High volatility / crash risk', trend: slopePct >= 0 ? 'UP' : 'DOWN', atrPct, volumeRatio, reason: 'ATR is unusually large relative to price, so normal signals need extra confirmation.' };
  }
  if (Number.isFinite(ema50) && Number.isFinite(ema200) && ema50 > ema200 && slopePct > 0 && trend.r2 >= 0.18) {
    return { id: 'uptrend', label: 'Uptrend', trend: 'UP', atrPct, volumeRatio, reason: 'EMA 50 is above EMA 200 and the recent regression slope is positive.' };
  }
  if (Number.isFinite(ema50) && Number.isFinite(ema200) && ema50 < ema200 && slopePct < 0 && trend.r2 >= 0.18) {
    return { id: 'downtrend', label: 'Downtrend', trend: 'DOWN', atrPct, volumeRatio, reason: 'EMA 50 is below EMA 200 and the recent regression slope is negative.' };
  }
  if ((Number.isFinite(emaSpreadPct) && emaSpreadPct < Math.max(0.18, (atrPct || 0.8) * 0.35)) || (range.rangePosition > 0.28 && range.rangePosition < 0.72 && trend.r2 < 0.16)) {
    return { id: 'chop', label: 'Sideways / chop', trend: 'CHOP', atrPct, volumeRatio, reason: 'Trend EMAs are compressed or the recent trend has low explanatory power.' };
  }
  return { id: slopePct >= 0 ? 'uptrend' : 'downtrend', label: slopePct >= 0 ? 'Uptrend' : 'Downtrend', trend: slopePct >= 0 ? 'UP' : 'DOWN', atrPct, volumeRatio, reason: 'Fallback regime from recent closed-candle slope.' };
}

export function identifySetupType(index, candles, indicators = calculateIndicators(candles)) {
  const candle = candles[index];
  const prev = candles[index - 1];
  if (!candle || !prev) {
    return { id: 'chop_no_trade', name: 'Chop / No Trade', marker: 'NO TRADE - No edge', side: 'NONE', reason: 'Not enough closed candles for a named setup.' };
  }

  const close = candle.close;
  const ema9 = indicators.ema9[index];
  const ema21 = indicators.ema21[index];
  const ema50 = indicators.ema50[index];
  const ema200 = indicators.ema200[index];
  const hist = indicators.macd.histogram[index];
  const prevHist = indicators.macd.histogram[index - 1];
  const atrValue = indicators.atr14[index];
  const rsiValue = indicators.rsi14[index];
  const volumeAvg = indicators.volumeSma20[index];
  const volumeRatio = volumeAvg > 0 ? candle.volume / volumeAvg : 1;
  const range = supportResistance(candles, index, 64);
  const previousRange = supportResistance(candles, index - 1, 64);
  const nearSupport = Number.isFinite(range.support) && Number.isFinite(atrValue)
    ? (close - range.support) <= Math.max(atrValue, close * 0.005)
    : range.rangePosition <= 0.22;
  const nearResistance = Number.isFinite(range.resistance) && Number.isFinite(atrValue)
    ? (range.resistance - close) <= Math.max(atrValue, close * 0.005)
    : range.rangePosition >= 0.78;
  const green = close > candle.open;
  const red = close < candle.open;
  const momentumImproving = Number.isFinite(hist) && Number.isFinite(prevHist) && hist > prevHist;
  const momentumFalling = Number.isFinite(hist) && Number.isFinite(prevHist) && hist < prevHist;
  const upTrend = Number.isFinite(ema50) && Number.isFinite(ema200) ? ema50 >= ema200 : Number.isFinite(ema21) && close >= ema21;
  const downTrend = Number.isFinite(ema50) && Number.isFinite(ema200) ? ema50 <= ema200 : Number.isFinite(ema21) && close <= ema21;
  const pulledBackToTrend = Number.isFinite(ema21) && prev.low <= ema21 * 1.006 && close >= ema21 && close >= prev.close;
  const brokePriorResistance = Number.isFinite(previousRange.resistance) && close > previousRange.resistance * 0.998 && prev.close <= previousRange.resistance * 1.002;
  const lostTrendSupport = Number.isFinite(ema50) && close < ema50 && prev.close >= ema50 * 0.997;

  if (nearSupport && green && momentumImproving) {
    return { id: 'support_bounce_long', name: 'Support Bounce Long', marker: 'BUY - Support bounce', side: 'LONG', reason: 'Closed candle rejected a nearby support area while momentum improved.' };
  }
  if (brokePriorResistance && momentumImproving && volumeRatio >= 0.85) {
    return { id: 'breakout_retest_long', name: 'Breakout Retest Long', marker: 'BUY - Breakout retest', side: 'LONG', reason: 'Closed candle held near a prior resistance zone after a breakout attempt.' };
  }
  if (upTrend && pulledBackToTrend && momentumImproving) {
    return { id: 'trend_pullback_long', name: 'Trend Pullback Long', marker: 'BUY - Trend pullback', side: 'LONG', reason: 'Higher trend is up and a pullback back toward EMA support is trying to resume.' };
  }
  if (nearResistance && red && momentumFalling) {
    return { id: 'resistance_rejection_sell', name: 'Resistance Rejection Sell', marker: 'SELL - Resistance reject', side: 'SHORT', reason: 'Closed candle rejected a nearby resistance area while momentum weakened.' };
  }
  if ((lostTrendSupport || (downTrend && close < ema9 && red)) && momentumFalling && (!Number.isFinite(rsiValue) || rsiValue > 28)) {
    return { id: 'momentum_breakdown_sell', name: 'Momentum Breakdown Sell', marker: 'SELL - Momentum loss', side: 'SHORT', reason: 'Price lost short-term support with falling momentum.' };
  }
  return { id: 'chop_no_trade', name: 'Chop / No Trade', marker: 'NO TRADE - No edge', side: 'NONE', reason: 'No named closed-candle setup has enough structure yet.' };
}

export function predictAt(index, candles, indicators = calculateIndicators(candles), options = {}) {
  const horizon = clamp(Number.isInteger(options.horizon) ? options.horizon : Number(options.horizon || 1), 1, 24);
  if (index < 60 || index >= candles.length) return null;
  const candle = candles[index];
  const close = candle?.close;
  if (!Number.isFinite(close) || close <= 0) return null;

  const ema9 = indicators.ema9[index];
  const ema21 = indicators.ema21[index];
  const ema50 = indicators.ema50[index];
  const ema200 = indicators.ema200[index];
  const rsiValue = indicators.rsi14[index];
  const macdLine = indicators.macd.line[index];
  const macdSignal = indicators.macd.signal[index];
  const macdHist = indicators.macd.histogram[index];
  const prevMacdHist = indicators.macd.histogram[index - 1];
  const bb = indicators.bollinger20[index] || {};
  const atrValue = indicators.atr14[index];
  const atrPct = atrValue && close ? (atrValue / close) * 100 : 1;
  const volumeAvg = indicators.volumeSma20[index];
  const volumeRatio = volumeAvg > 0 ? candle.volume / volumeAvg : 1;
  const { support, resistance, rangePosition } = supportResistance(candles, index, 64);
  const regressionWindow = candles.slice(Math.max(0, index - 47), index + 1).map((item) => item.close);
  const trend = linearRegression(regressionWindow);
  const slopePct = close ? (trend.slope / close) * 100 : 0;
  const avgReturn = averageReturnPct(candles, index, 12);
  const move3 = recentReturnPct(candles, index, 3);
  const move12 = recentReturnPct(candles, index, 12);
  const regime = classifyRegime(candles, index, indicators);
  const setupType = identifySetupType(index, candles, indicators);

  let score = 0;
  const reasons = [];
  const add = (points, label) => {
    if (Number.isFinite(points) && points !== 0) {
      score += points;
      reasons.push({ points: Number(points.toFixed(3)), label });
    }
  };

  if (Number.isFinite(ema9) && Number.isFinite(ema21)) add(ema9 > ema21 ? 0.8 : -0.8, 'EMA 9 vs EMA 21 trend');
  if (Number.isFinite(ema21) && Number.isFinite(ema50)) add(ema21 > ema50 ? 0.55 : -0.55, 'EMA 21 vs EMA 50 trend');
  if (Number.isFinite(ema50)) add(close > ema50 ? 0.35 : -0.35, 'Price vs EMA 50');
  if (Number.isFinite(ema200)) add(close > ema200 ? 0.25 : -0.25, 'Price vs EMA 200');

  if (Number.isFinite(macdLine) && Number.isFinite(macdSignal)) add(macdLine > macdSignal ? 0.65 : -0.65, 'MACD line vs signal');
  if (Number.isFinite(macdHist) && Number.isFinite(prevMacdHist)) add(macdHist > prevMacdHist ? 0.45 : -0.45, 'MACD histogram momentum');

  if (Number.isFinite(rsiValue)) {
    if (rsiValue >= 55 && rsiValue <= 68) add(0.45, 'RSI bullish but not overheated');
    else if (rsiValue > 72) add(-0.35, 'RSI overbought mean-reversion risk');
    else if (rsiValue <= 45 && rsiValue >= 32) add(-0.45, 'RSI bearish but not washed out');
    else if (rsiValue < 28) add(0.25, 'RSI oversold bounce risk');
  }

  if (Number.isFinite(bb.upper) && Number.isFinite(bb.lower) && bb.upper > bb.lower) {
    const bbPosition = clamp((close - bb.lower) / (bb.upper - bb.lower), 0, 1);
    if (bbPosition < 0.18 && Number.isFinite(rsiValue) && rsiValue < 45) add(0.25, 'Near lower Bollinger band');
    if (bbPosition > 0.82 && Number.isFinite(rsiValue) && rsiValue > 60) add(-0.25, 'Near upper Bollinger band');
  }

  add(clamp((slopePct / Math.max(atrPct, 0.1)) * 1.8, -0.9, 0.9) * Math.max(0.35, trend.r2), 'Least-squares trend slope');
  add(clamp(avgReturn / Math.max(atrPct, 0.1), -0.45, 0.45), 'Average recent return');
  if (volumeRatio > 1.25) add(score >= 0 ? 0.2 : -0.2, 'Above-average volume confirms direction');
  if (rangePosition > 0.82 && score > 0 && move12 > atrPct) add(-0.45, 'Near local resistance after fast move');
  if (rangePosition < 0.18 && score < 0 && move12 < -atrPct) add(0.45, 'Near local support after fast drop');
  if (Math.abs(move3) > Math.max(atrPct * 1.2, 0.8)) add(move3 > 0 ? -0.25 : 0.25, 'Short-term extension mean-reversion check');

  const probabilityUp = 1 / (1 + Math.exp(-score / 2.2));
  const direction = probabilityUp >= 0.5 ? 'UP' : 'DOWN';
  const probability = direction === 'UP' ? probabilityUp : 1 - probabilityUp;
  const confidence = clamp(Math.round(50 + (probability - 0.5) * 100 + Math.min(Math.abs(score) * 3, 16) + Math.min(trend.r2 * 8, 8)), 50, 88);
  const maxForecastMove = Math.max(0.35, Math.min(8, atrPct * Math.sqrt(horizon) * 1.8));
  let predictedReturnPct = (
    score * Math.max(atrPct, 0.12) * 0.18 +
    avgReturn * horizon * 0.35 +
    slopePct * horizon * 5.5
  );
  predictedReturnPct = clamp(predictedReturnPct, -maxForecastMove, maxForecastMove);

  const directionalThreshold = Math.max(0.08, atrPct * 0.12);
  const bias = Math.abs(predictedReturnPct) < directionalThreshold
    ? 'SIDEWAYS'
    : predictedReturnPct > 0 ? 'BULLISH' : 'BEARISH';
  const rawTarget = close * (1 + predictedReturnPct / 100);
  const expectedRange = Math.max(atrValue * Math.sqrt(horizon) * 0.85, close * 0.002);

  const side = setupType.side !== 'NONE' ? setupType.side : (bias === 'BULLISH' ? 'LONG' : bias === 'BEARISH' ? 'SHORT' : 'NONE');
  const target = side === 'LONG'
    ? Math.max(rawTarget, close * (1 + directionalThreshold / 100))
    : side === 'SHORT'
      ? Math.min(rawTarget, close * (1 - directionalThreshold / 100))
      : rawTarget;
  const stopDistance = Math.max(atrValue * 1.15, close * 0.004);
  const targetDistance = Math.abs(target - close);
  const stop = side === 'LONG' ? Math.max(0, close - stopDistance) : side === 'SHORT' ? close + stopDistance : null;
  const rewardRisk = side !== 'NONE' && stopDistance > 0 ? targetDistance / stopDistance : null;
  const setupState = side === 'NONE' || setupType.id === 'chop_no_trade' || Math.abs(predictedReturnPct) < directionalThreshold
    ? 'WAIT'
    : rewardRisk >= 1.25 && confidence >= 60 ? 'SETUP_FORMING' : 'NO_TRADE';
  const entryZoneLow = side === 'LONG' ? Math.max(0, close - atrValue * 0.35) : side === 'SHORT' ? close - atrValue * 0.15 : null;
  const entryZoneHigh = side === 'LONG' ? close + atrValue * 0.15 : side === 'SHORT' ? close + atrValue * 0.35 : null;
  const whyThisCouldFail = [
    regime.trend === 'DOWN' && side === 'LONG' ? 'Higher-timeframe or recent regime may still be bearish.' : null,
    regime.trend === 'UP' && side === 'SHORT' ? 'Higher-timeframe or recent regime may still be bullish.' : null,
    Number.isFinite(volumeRatio) && volumeRatio < 0.8 ? 'Volume is below recent average.' : null,
    rangePosition > 0.72 && side === 'LONG' ? 'Price is close to local resistance.' : null,
    rangePosition < 0.28 && side === 'SHORT' ? 'Price is close to local support.' : null,
    Math.abs(move12) > Math.max(atrPct * 2, 1.2) ? 'The setup may be late after a large move.' : null
  ].filter(Boolean);

  return {
    strategyVersion: STRATEGY_VERSION,
    index,
    time: candle.time,
    close,
    horizon,
    direction,
    bias,
    side,
    probabilityUp: Number(probabilityUp.toFixed(4)),
    confidence,
    confidenceBucket: confidenceBucket(confidence).label,
    score: Number(score.toFixed(4)),
    predictedReturnPct: Number(predictedReturnPct.toFixed(4)),
    target,
    lower: Math.max(0, target - expectedRange),
    upper: target + expectedRange,
    atr: atrValue,
    atrPct,
    support,
    resistance,
    rangePosition,
    regime,
    setupType,
    tradePlan: {
      state: setupState,
      side,
      tradeStateMachine: ['NO_TRADE', 'WAIT', 'SETUP_FORMING', 'CONFIRMED', 'INVALIDATED', 'EXPIRED'],
      setupType: setupType.name,
      setupTypeId: setupType.id,
      markerLabel: setupType.marker,
      qualityLevel: setupState === 'SETUP_FORMING' ? 'Watch - not actionable' : 'Blocked',
      regime,
      entry: close,
      entryZoneLow,
      entryZoneHigh,
      stop,
      target,
      invalidation: side === 'LONG' ? stop : side === 'SHORT' ? stop : null,
      rewardRisk: Number.isFinite(rewardRisk) ? Number(rewardRisk.toFixed(2)) : null,
      expiresAfterCandles: Math.max(2, Math.min(12, horizon * 3)),
      whyThisCouldFail: whyThisCouldFail.length ? whyThisCouldFail : ['Similar closed-candle setups have not yet passed every evidence gate.'],
      gates: [],
      note: 'Strict decision-support from closed candles only. Confirm price, spread, and risk on Kraken before using real money.'
    },
    indicators: { ema9, ema21, ema50, ema200, rsi14: rsiValue, macdLine, macdSignal, macdHist, bollingerUpper: bb.upper, bollingerMiddle: bb.middle, bollingerLower: bb.lower, regressionSlopePct: slopePct, regressionR2: trend.r2, volumeRatio },
    reasons: reasons.sort((a, b) => Math.abs(b.points) - Math.abs(a.points)).slice(0, 8)
  };
}

export function createPredictionSnapshot(candles, options = {}) {
  const clean = candles.filter((candle) => candle && Number.isFinite(candle.close) && candle.close > 0);
  const indicators = calculateIndicators(clean);
  const prediction = predictAt(clean.length - 1, clean, indicators, options);
  return { prediction, indicatorsAvailable: Boolean(prediction), candlesUsed: clean.length };
}


export function confidenceBucket(confidence) {
  const value = Number(confidence);
  if (!Number.isFinite(value)) return { id: 'unknown', label: 'Unknown confidence', min: null, max: null };
  if (value < 58) return { id: 'b50_57', label: '50-57', min: 50, max: 57 };
  if (value < 66) return { id: 'b58_65', label: '58-65', min: 58, max: 65 };
  if (value < 74) return { id: 'b66_73', label: '66-73', min: 66, max: 73 };
  return { id: 'b74_88', label: '74-88', min: 74, max: 88 };
}

function emptyBacktest(horizon, costModel) {
  return {
    strategyVersion: STRATEGY_VERSION,
    samples: 0,
    horizon,
    hitRate: null,
    mae: null,
    rmse: null,
    baselineUpRate: null,
    baselineDownRate: null,
    avgAbsoluteReturnPct: null,
    costModel,
    strategy: null,
    baselines: null,
    calibrationBuckets: [],
    evaluatedFrom: null,
    evaluatedTo: null
  };
}

function summarizeReturns(returns) {
  if (!returns.length) return { trades: 0, winRate: null, avgReturnPct: null, netReturnPct: null, profitFactor: null, maxDrawdownPct: null };
  const wins = returns.filter((value) => value > 0);
  const losses = returns.filter((value) => value < 0);
  const grossProfit = wins.reduce((sum, value) => sum + value, 0);
  const grossLoss = Math.abs(losses.reduce((sum, value) => sum + value, 0));
  let equity = 0;
  let peak = 0;
  let maxDrawdown = 0;
  for (const value of returns) {
    equity += value;
    peak = Math.max(peak, equity);
    maxDrawdown = Math.max(maxDrawdown, peak - equity);
  }
  return {
    trades: returns.length,
    winRate: wins.length / returns.length,
    avgReturnPct: returns.reduce((sum, value) => sum + value, 0) / returns.length,
    netReturnPct: returns.reduce((sum, value) => sum + value, 0),
    profitFactor: grossLoss > 0 ? grossProfit / grossLoss : (grossProfit > 0 ? Infinity : null),
    maxDrawdownPct: maxDrawdown
  };
}

function calibrationSummary(trades) {
  const buckets = new Map();
  for (const trade of trades) {
    const bucket = confidenceBucket(trade.confidence);
    if (!buckets.has(bucket.id)) buckets.set(bucket.id, { ...bucket, samples: 0, correct: 0, totalAbsError: 0 });
    const row = buckets.get(bucket.id);
    row.samples += 1;
    if (trade.directionCorrect) row.correct += 1;
    row.totalAbsError += trade.absError;
  }
  return [...buckets.values()].map((bucket) => ({
    id: bucket.id,
    label: bucket.label,
    min: bucket.min,
    max: bucket.max,
    samples: bucket.samples,
    hitRate: bucket.samples ? bucket.correct / bucket.samples : null,
    mae: bucket.samples ? bucket.totalAbsError / bucket.samples : null
  }));
}

function setupSummary(trades) {
  const groups = new Map();
  for (const trade of trades) {
    const key = trade.setupTypeId || 'unknown';
    if (!groups.has(key)) {
      groups.set(key, {
        id: key,
        name: trade.setupType || 'Unknown setup',
        samples: 0,
        correct: 0,
        returns: [],
        baselineUpCorrect: 0,
        baselineDownCorrect: 0
      });
    }
    const group = groups.get(key);
    group.samples += 1;
    if (trade.directionCorrect) group.correct += 1;
    if (trade.actualDirection === 'UP') group.baselineUpCorrect += 1;
    if (trade.actualDirection === 'DOWN') group.baselineDownCorrect += 1;
    group.returns.push(trade.strategyReturnAfterCostsPct);
  }
  return [...groups.values()].map((group) => {
    const summary = summarizeReturns(group.returns);
    // group.returns is chronological (trades are iterated oldest -> newest),
    // so a simple midpoint split gives an older half and a newer half.
    const midpoint = Math.floor(group.returns.length / 2);
    const firstHalf = summarizeReturns(group.returns.slice(0, midpoint));
    const secondHalf = summarizeReturns(group.returns.slice(midpoint));
    return {
      id: group.id,
      name: group.name,
      samples: group.samples,
      hitRate: group.samples ? group.correct / group.samples : null,
      baselineUpRate: group.samples ? group.baselineUpCorrect / group.samples : null,
      baselineDownRate: group.samples ? group.baselineDownCorrect / group.samples : null,
      avgReturnAfterCostsPct: summary.avgReturnPct,
      profitFactor: summary.profitFactor,
      maxDrawdownPct: summary.maxDrawdownPct,
      splitHalves: {
        first: { trades: firstHalf.trades, avgReturnPct: firstHalf.avgReturnPct, profitFactor: firstHalf.profitFactor },
        second: { trades: secondHalf.trades, avgReturnPct: secondHalf.avgReturnPct, profitFactor: secondHalf.profitFactor }
      }
    };
  }).sort((a, b) => b.samples - a.samples);
}

function outcomeChecks(candles, index, prediction, costModel) {
  const current = candles[index];
  if (!current || current.close <= 0) return [];
  return [3, 6, 12].map((lookahead) => {
    const future = candles[index + lookahead];
    if (!future || !Number.isFinite(future.close)) return { afterCandles: lookahead, result: 'pending', returnAfterCostsPct: null };
    const actualReturnPct = ((future.close - current.close) / current.close) * 100;
    const signedReturn = prediction.direction === 'UP' ? actualReturnPct : -actualReturnPct;
    const returnAfterCostsPct = signedReturn - costModel.roundTripCostPct;
    return {
      afterCandles: lookahead,
      result: returnAfterCostsPct > 0.05 ? 'win' : returnAfterCostsPct < -0.05 ? 'loss' : 'neutral',
      returnAfterCostsPct
    };
  });
}

export function backtestCandles(candles, options = {}) {
  const horizon = clamp(Number.isInteger(options.horizon) ? options.horizon : Number(options.horizon || 1), 1, 24);
  const maxSamples = clamp(Number.isInteger(options.maxSamples) ? options.maxSamples : Number(options.maxSamples || 240), 30, 1000);
  const feePct = Math.max(0, Number(options.feePct ?? 0.26));
  const spreadPct = Math.max(0, Number(options.spreadPct ?? 0));
  const slippagePct = Math.max(0, Number(options.slippagePct ?? 0.05));
  const roundTripCostPct = feePct * 2 + spreadPct + slippagePct;
  const spreadSource = options.spreadSource || (Number(options.spreadPct) > 0 ? 'provided' : 'default_zero');
  const costModel = { feePct, spreadPct, spreadSource, slippagePct, roundTripCostPct, note: 'Approximate round-trip cost deducted from directional close-to-close returns held for the horizon; no stop/limit fill simulation, so these stats measure horizon-holding, not the displayed stop/target plan. Short-side returns assume margin shorting and are not capturable on plain spot.' };
  const clean = candles.filter((candle) => candle && Number.isFinite(candle.close) && candle.close > 0);
  const indicators = calculateIndicators(clean);
  const end = clean.length - 1 - horizon;
  const start = Math.max(60, end - maxSamples + 1);
  const trades = [];

  for (let index = start; index <= end; index += 1) {
    const prediction = predictAt(index, clean, indicators, { horizon });
    const actual = clean[index + horizon];
    const current = clean[index];
    if (!prediction || !actual || current.close <= 0) continue;
    const actualReturnPct = ((actual.close - current.close) / current.close) * 100;
    const actualDirection = actualReturnPct >= 0 ? 'UP' : 'DOWN';
    const predictedDirection = prediction.direction;
    const emaCrossDirection = prediction.indicators?.ema9 >= prediction.indicators?.ema21 ? 'UP' : 'DOWN';
    const randomDirection = index % 2 === 0 ? 'UP' : 'DOWN';
    const grossStrategyReturnPct = predictedDirection === 'UP' ? actualReturnPct : -actualReturnPct;
    const strategyReturnAfterCostsPct = grossStrategyReturnPct - roundTripCostPct;
    const setupType = prediction.setupType || { id: 'unknown', name: 'Unknown setup' };
    trades.push({
      time: current.time,
      close: current.close,
      strategyVersion: STRATEGY_VERSION,
      setupTypeId: setupType.id,
      setupType: setupType.name,
      markerLabel: setupType.marker,
      regime: prediction.regime,
      predictedTarget: prediction.target,
      predictedReturnPct: prediction.predictedReturnPct,
      predictedDirection,
      confidence: prediction.confidence,
      confidenceBucket: prediction.confidenceBucket,
      actualClose: actual.close,
      actualReturnPct,
      actualDirection,
      directionCorrect: predictedDirection === actualDirection,
      strategyReturnAfterCostsPct,
      alwaysUpReturnAfterCostsPct: actualReturnPct - roundTripCostPct,
      alwaysDownReturnAfterCostsPct: -actualReturnPct - roundTripCostPct,
      emaCrossReturnAfterCostsPct: (emaCrossDirection === 'UP' ? actualReturnPct : -actualReturnPct) - roundTripCostPct,
      randomReturnAfterCostsPct: (randomDirection === 'UP' ? actualReturnPct : -actualReturnPct) - roundTripCostPct,
      outcomeChecks: outcomeChecks(clean, index, prediction, costModel),
      absError: Math.abs(prediction.target - actual.close),
      squaredError: (prediction.target - actual.close) ** 2
    });
  }

  const samples = trades.length;
  if (!samples) return emptyBacktest(horizon, costModel);

  const hitRate = trades.filter((trade) => trade.directionCorrect).length / samples;
  const mae = trades.reduce((sum, trade) => sum + trade.absError, 0) / samples;
  const rmse = Math.sqrt(trades.reduce((sum, trade) => sum + trade.squaredError, 0) / samples);
  const baselineUpRate = trades.filter((trade) => trade.actualDirection === 'UP').length / samples;
  const baselineDownRate = 1 - baselineUpRate;
  const avgAbsoluteReturnPct = trades.reduce((sum, trade) => sum + Math.abs(trade.actualReturnPct), 0) / samples;
  const highConfidence = trades.filter((trade) => trade.confidence >= 62);
  const highConfidenceHitRate = highConfidence.length
    ? highConfidence.filter((trade) => trade.directionCorrect).length / highConfidence.length
    : null;
  const strategy = summarizeReturns(trades.map((trade) => trade.strategyReturnAfterCostsPct));
  const alwaysUp = summarizeReturns(trades.map((trade) => trade.alwaysUpReturnAfterCostsPct));
  const alwaysDown = summarizeReturns(trades.map((trade) => trade.alwaysDownReturnAfterCostsPct));
  const emaCross = summarizeReturns(trades.map((trade) => trade.emaCrossReturnAfterCostsPct));
  const random = summarizeReturns(trades.map((trade) => trade.randomReturnAfterCostsPct));
  const buyHoldReturnPct = ((trades.at(-1).actualClose - trades[0].close) / trades[0].close) * 100;

  return {
    strategyVersion: STRATEGY_VERSION,
    samples,
    horizon,
    hitRate,
    mae,
    rmse,
    baselineUpRate,
    baselineDownRate,
    avgAbsoluteReturnPct,
    highConfidenceSamples: highConfidence.length,
    highConfidenceHitRate,
    costModel,
    strategy,
    baselines: { alwaysUp, alwaysDown, buyHoldReturnPct, emaCross, random },
    calibrationBuckets: calibrationSummary(trades),
    setupStats: setupSummary(trades),
    outcomeLog: trades.slice(-80).map((trade) => ({
      time: trade.time,
      marker: trade.markerLabel,
      setupType: trade.setupType,
      regime: trade.regime?.label || null,
      confidenceBucket: trade.confidenceBucket,
      confidence: trade.confidence,
      entryReference: 'Close of signal candle',
      resultChecks: trade.outcomeChecks
    })),
    evaluatedFrom: trades[0].time,
    evaluatedTo: trades[trades.length - 1].time,
    recentExamples: trades.slice(-5)
  };
}
