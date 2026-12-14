# v10.7.0

- Added conservative cycle-allocation planning inside Cycle Tracker trade planning. It combines account size, current units, average buy price, available cash, max allocation cap, signal quality, cycle position, reward/risk, and stop-risk budget into a percentage/amount recommendation.
- Real-money wording cleanup: reframed the app around conservative live-use caps, refresh checks, entry-zone checks, spread/order-book checks, invalidation, and fixed risk sizing.
- Added documentation seed files for the final engineering diary and executive review process.
- Kept all strict v10.5.7 gates: setup-specific evidence only, Wilson lower-bound significance, split-half consistency, live spread costs, fresh-data gate, entry-zone gate, and no private Kraken access.

# Changelog

## v10.5.7 — Statistical honesty pass (fixes that make CONFIRMED harder to fool)

- Fixed a gate-input leak: a setup with no history of its own could previously pass the "80 similar samples", hit-rate, profit-factor, and average-return gates using borrowed confidence-bucket calibration and whole-strategy stats. Gates now use the setup's own history only, exactly as their labels claim.
- Added a hit-rate significance gate: the setup's hit-rate edge must clear a one-sided Wilson 95% lower bound above baseline, using an overlap-adjusted effective sample size (samples / horizon), so an 8pp edge inside sampling noise no longer counts as evidence.
- Added a split-half consistency gate: the setup's after-cost edge (positive average return, profit factor >= 1.1, >= 25 trades) must hold in BOTH the older half and the newer half of its samples, not just in one lucky stretch.
- Cost realism: the backtest cost model now defaults its spread to the live measured Kraken order-book spread instead of zero (user-provided spreadPct still overrides). The cost note now discloses that stats measure horizon-holding, not the displayed stop/target plan.
- Freshness fix: "no older than 3 selected candles" is now enforced on minute charts too. The old Math.max(1800, ...) floor silently allowed 30 stale candles on a 1m chart; the new floor is 5 minutes.
- Short-side clarity: SELL/EXIT plans now state that short-side historical returns assume margin shorting and are not capturable on plain spot; on spot, treat them as exit or stand-aside guidance.
- New `npm run audit:noise`: feeds the statistical gates zero-edge synthetic candles (Gaussian and fat-tailed volatility-clustered) where any pass is a false positive by construction. At horizon 6 on crypto-like zero-edge data the old gates confirmed a fake edge on ~3.3% of series; the new gates cut that to ~0.5%.
- Strategy version bumped to ensemble-v2.0.0-oos-consistency-gated because confirmation semantics changed. Expect FEWER confirmations than v10.5.6; that is the intended direction.
- What this pass does NOT do: it does not and cannot make any profit level (including "60-95%") achievable or safe. No gate stack can do that. It only reduces how often luck is mislabeled as evidence.

## V10.5.6 — Clean decision UI and Cycle chart clarity

- Removed the duplicated Real-trading decision support panel from the main dashboard.
- Moved readiness, gates, entry zone, invalidation, target/reward, freshness, and blockers into the Next few hours detail dropdown.
- Kept the Signal card as the single always-visible decision summary.
- Fixed Cycle Tracker percent-format chart modes to use a custom percent formatter instead of relying on the chart library percent scale.
- Added regression smoke tests for the simplified decision UI and normalized return chart formatting.

## v10.5.6 — Fresh-data real-use hardening

- Added a fresh-data server gate: confirmed buy/exit decisions require the latest closed Kraken candle to be no older than 3 selected candles.
- Added visible `Data freshness` to the real-trading decision panel.
- Updated real-money execution rules: refresh first, confirm freshness, confirm entry zone, confirm Kraken price/spread/order book, then size risk.
- Updated the 300-check audit to include fresh-data gating and v10.5.6 documentation checks.
- Test result: 61 pass, 0 fail.
- Audit result: 300 / 300 real-use checks passed.

## v10.5.4 — Stricter real-use guardrails

- Raised real-use confirmation thresholds: at least 80 similar samples, profit factor >= 1.30, hit rate >= baseline + 8pp, and reward/risk >= 1.8.
- Added current-price-inside-entry-zone guard.
- Added visible before-real-money execution rules.
- Added frontend smoke tests and 300-check audit coverage.

## v10.5.3 — Strict real-use decision support

- Hardened the main decision panel so confirmed buy/exit wording only appears when strict server trade-plan gates pass.
- Added explicit watch/wait states for forming setups.
- Added readiness score, entry zone, invalidation, target, reward/risk, profit factor, hit rate, sample count, and blocker list.
- Added `npm run audit:real-use`.

## v10.5.2 — Decision-support panel

- Added real-trading decision support wording and clearer buy/exit/wait labels.
- Added BTC comparison clarity and additional frontend smoke tests.

## v10.5 — Asset-first Cycle Tracker stabilization

- Made Cycle Tracker use available Kraken daily OHLC first.
- Removed fake long-range defaults and kept BTC as optional context.
- Fixed number-formatting crashes and misleading BTC-heavy UI labels.

## v10.8.0 — Executive Experience Pass

- Reframed the top signal card into an executive decision card so the primary action is visible before the chart evidence.
- Reduced chart marker noise by shrinking marker size and replacing repeated long labels with compact BUY/SELL/WATCH/BLOCKED tags outside Full detail mode.
- Added custom themed dropdown controls for the tracker selectors so menus match the dark crimson/purple interface instead of the default browser menu feel.
- Added smooth hover/press/open/close interaction states for buttons, watchlist rows, checkboxes, and dropdown options.
- Kept tracker scope clean: no portfolio-awareness or bot-style position management was added.

## V10.10.0 — Signal Clarity + Premium UI Consistency

- Cleaned the Cycle Tracker information hierarchy by keeping advanced cycle tools, benchmark data, and source details behind expandable controls.
- Applied premium interaction states more broadly across main-page buttons, summaries, toggles, custom selects, watchlist rows, and Cycle Tracker controls.
- Added more shade variation across the main dashboard so the page feels layered instead of one flat purple surface while preserving the purple-to-red background transition.
- Added chart signal-density limiting for signal-history mode: repeated same-type markers are cooled down and only the strongest local marker survives.
- Kept backend trading scope unchanged: no portfolio-awareness, no trading bot logic, no private Kraken endpoints, and no execution features.

Brain decision: V10.10 is a visual/interaction and signal-clarity release, not a new trading-feature release.
