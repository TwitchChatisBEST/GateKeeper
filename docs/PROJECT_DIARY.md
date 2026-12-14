# Twitch's Trading Tracker Engineering Diary

This file is the seed for the final project diary. The final diary should be written when the tracker is considered complete enough for long-term use and should document the project from day one through final stabilization.

## Diary format for the final version

For each major version:

- Version name
- Mission at that stage
- What changed
- What broke or felt wrong
- Root cause
- Fixes made
- Tests/checks added
- Lessons learned
- Whether the feature survived into the final architecture

## Current known milestone chain

### Early tracker

Purpose: basic Kraken read-only dashboard with chart, pair selection, and indicator-based buy/sell ideas.

Core lesson: simple indicator labels can create false confidence if they are not separated from risk and evidence.

### Signal and UI hardening

Purpose: reduce confusing repeated blocks, make the chart cleaner, add better signal wording, and expose support/resistance and projection context.

Core lesson: more information is not automatically better. Decision cards need hierarchy.

### Cycle Tracker

Purpose: add historical cycle/fractal analysis and BTC context while keeping the selected asset primary.

Core lesson: BTC can be useful context, but the tracker must not treat every asset as a BTC clone.

### v10.5.x strict gate era

Purpose: make `CONFIRMED` harder to fool. Added setup-specific evidence, Wilson lower-bound significance, split-half consistency, live-spread costs, fresh-data gates, entry-zone gates, and zero-edge audits.

Core lesson: a confirmation label is dangerous unless it survives strict evidence and data-quality gates.

### v10.7.0 allocation pass

Purpose: convert the tracker from signal-only support into conservative percentage allocation support.

Changes:

- Added current holdings, average entry, cash available, max allocation cap, signal quality, and cycle-position inputs.
- Added conservative recommended add amount and percentages.
- Removed conflicting live-use wording from README.
- Added engineering review and diary structure.

Core lesson: real-money support is not just "buy/sell." It needs position context, cash context, cycle context, and risk-budget context.

## Final diary still needed

When the tracker is final, write a polished version covering every major version from V1 onward, including screenshots if available, final architecture, final limitations, and what this project proves for portfolio/employment use.

### V10.8.0 — Executive Experience Pass

V10.8 shifted the tracker from “technically correct dashboard” toward “decision-support product.” The backend remained stable, so the work focused on reducing visual noise, making the first decision clearer, and improving the feel of dropdowns/buttons without adding unnecessary features. Portfolio-awareness was explicitly rejected for this tracker and reserved for the future trading-bot/portfolio departments.

### V10.10.0 — Signal Clarity + Premium UI Consistency

The project workflow became more efficient after adopting the Brain/CEO model. Instead of chasing separate complaints one at a time, V10.10 grouped related observations into one release mission: clean visual hierarchy, premium interaction feel, Cycle Tracker consistency, and chart signal clarity.

Key lesson: a passing backend is not the same as a finished product. Once the backend is stable, the major work becomes communication: showing the user fewer things, at the right time, with enough trust and polish.
