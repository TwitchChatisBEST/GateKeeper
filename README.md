# Twitch's Trading Tracker v10.10.0

Read-only Kraken crypto tracker focused on strict real-use decision support. It can show confirmed buy/exit setups, entry zones, invalidation, target/reward, blockers, BTC context, and execution rules. It cannot place trades, cannot modify orders, and does not guarantee profit.

## v10.10.0 focus

Visual, interaction, and signal-clarity release. The Cycle Tracker keeps advanced tools and data sources behind expandable controls, buttons and controls have consistent interaction states, the dashboard has more visual depth, and the chart limits repeated signal markers so only the strongest one in each area is shown. Trading scope is unchanged: read-only, no private Kraken endpoints, no trade execution.

## v10.7.0

This pass keeps the v10.5.7 strict statistical gates and adds a conservative cycle-allocation planner for real-money decision support. The tracker still cannot trade, cannot connect to private Kraken endpoints, and cannot guarantee results. The new allocation helper converts signal quality, cycle position, existing holdings, average entry, cash available, max allocation cap, stop-risk budget, and reward/risk into a conservative percentage/amount recommendation.

## What the numbers on screen mean (read this once)

- The confidence number (50-88) is the model's directional-probability score for the next candle(s). It is NOT a profit percentage, NOT a win guarantee, and NOT an expected return. A confidence of 70 does not mean 70% profit; check the calibration table to see how often each confidence bucket was actually right.
- Hit rate is how often direction was right in the recent sample, after which costs still apply. A 60% hit rate with symmetric moves and ~0.6% round-trip costs can still lose money.
- Profit factor and average return are measured on close-to-close holding for the selected horizon in the recent window of this one pair. They are in-sample descriptions of the recent past, not forecasts, and they do not simulate the displayed stop/target plan.
- No setting in this app produces a target return. Sustained 60-95% returns are not something any indicator stack can deliver safely; treat any tool or person promising that as a red flag.

## Real-use guardrails

- Confirmed buy/exit labels require closed candles, a named setup, at least 80 similar samples from that setup's own history, profit factor >= 1.30, hit rate at least 8 percentage points above baseline AND a Wilson 95% lower bound above baseline on overlap-adjusted samples, the edge holding in both the older and newer halves of the samples, reward/risk >= 1.8, acceptable spread/liquidity, safe regime, no higher-timeframe conflict, current price inside the entry zone, and fresh Kraken data (3 candles, minimum 5 minutes, on every timeframe).
- If price leaves the entry zone, the dashboard changes to `WAIT -- PRICE OUTSIDE ENTRY ZONE`.
- If data is stale, the dashboard shows the data freshness blocker and tells you to refresh before acting.
- The panel shows readiness score, confidence, evidence gates, data freshness, entry zone, invalidation, target/reward, blockers, and before-real-money execution rules. The Cycle Tracker also includes a conservative allocation calculator that respects current position, cash, max allocation, stop-risk budget, signal quality, and cycle position.
- BTC comparison stays optional market context, not the center of the tracker.
- The app is still read-only and never asks for private Kraken keys.

## Commands

```bash
npm install
npm test
npm run audit:real-use
npm run audit:noise
npm start
```

Open:

```text
http://localhost:3000
```

## Verification result for this build

- `npm test`: 71 pass, 0 fail.
- `npm run audit:real-use`: 300 / 300 checks passed. Note: these are source-level guardrail checks (they verify the safety logic exists and is wired up); they are not a profitability test.
- `npm run audit:noise`: zero-edge false-positive audit. On fat-tailed volatility-clustered random walks (no real edge by construction), old statistical gates were fooled on 0.3% of series at horizon 1; the current gates reduce that to 0.0% (an earlier build measured ~3.3% → ~0.5% at horizon 6). Scanning many pairs and timeframes multiplies whatever false-positive rate remains, so a confirmation is a filter, never proof.
## How to use it safely

Use the tracker as a decision-support dashboard. Treat `BUY SETUP CONFIRMED` or `SELL / EXIT SETUP CONFIRMED` as a setup that passed the app's strict gates, not as a guarantee. For real-money use, refresh the tracker, confirm Kraken price is still inside the entry zone, confirm spread/order book did not change, place your invalidation before entry, and risk a fixed small fraction per trade (1% of trading capital or less) so a losing streak is survivable — with any realistic hit rate, streaks of 5+ losses are normal. Use the allocation planner as a conservative cap, not a command. SELL/EXIT on plain spot means exit or stand aside; short-side historical returns in the stats assume margin shorting.

## What this build does not claim

It does not guarantee profitable trades. It does not predict the future with certainty. It does not replace checking Kraken directly. It can estimate a conservative allocation only from the risk/cash/position inputs you provide; it cannot know your full financial situation.


## V10.5.6 notes

This build removes duplicated real-trading decision blocks. The main Signal card remains the always-visible summary, while detailed readiness, evidence gates, data freshness, entry zone, invalidation, target/reward, and blockers are inside the Next few hours details area. Cycle Tracker percent modes now use a custom percent formatter to avoid compressed/flat-looking normalized-return charts.


## V10.8.0 Executive Experience

This release keeps the tracker read-only and scoped to market decision support. It improves the visible decision hierarchy, reduces repeated chart-marker labels, and adds themed dropdown/button interactions. Portfolio-awareness and bot-style position management remain intentionally out of scope for this tracker.
