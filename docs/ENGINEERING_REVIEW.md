# Kraken Tracker v10.7.0 Engineering Review

## Mission

Twitch's Trading Tracker is a read-only Kraken decision-support dashboard for real-money, low-risk crypto analysis. It must never place trades, request private Kraken keys, or claim guaranteed outcomes. Its job is to present strict closed-candle setups, evidence gates, freshness, liquidity, entry/invalidation/target context, and conservative allocation guidance.

## Brain workflow used

1. Mission understanding
2. Global system scan
3. Root-cause analysis
4. Design review
5. Implementation
6. Verification/testing
7. Executive review
8. Loop until technically safe enough for CEO/product review

## Root causes addressed in v10.7.0

### 1. Allocation gap

The prior build could calculate position size from a manually entered risk plan, but it did not answer the user's main practical question: "given my current position, available cash, cycle position, and setup quality, what percentage should I deploy?"

Fix: Cycle Tracker trade planning now includes conservative allocation inputs and outputs:

- current units held
- average buy price
- cash available
- max portfolio allocation percentage
- signal quality
- cycle position
- recommended add amount
- percentage of available cash
- account deployment percentage
- estimated units to add
- final allocation after add
- remaining allocation room
- remaining stop-risk room
- reasons/blockers

### 2. Real-money framing conflict

The prior README still contained language that biased the workflow toward rehearsal/testing before real use. That conflicted with the user's project rule: assume real money, low risk tolerance, and strict controls.

Fix: README now frames safety around live-use constraints: refresh, data freshness, entry zone, spread/order book, invalidation, and fixed fractional risk.

### 3. Documentation as first-class memory

The tracker has accumulated many versions. v10.7.0 starts the documentation structure needed for the final engineering diary.

Fix: added this engineering review and the project diary seed.

## Verification

- `npm test`: 69 pass / 0 fail
- `npm run audit:real-use`: 300 / 300 checks passed; npm test: 69 pass / 0 fail
- `npm run audit:noise`: zero-edge synthetic audit showed 0/400 false positives in Gaussian random walks and 0/400 false positives in fat-tailed volatility-clustered walks for the new gates in this run

## Current executive grade

- Backend/API safety: A
- Statistical guardrails: A-
- Frontend decision clarity: A-
- Cycle analysis: A-
- Allocation support: B+ newly added; needs live UX review
- Documentation: B+ now structured; final diary comes after final tracker stabilization
- Overall technical readiness: ~92–94%

## Remaining before 97–99%

1. User/CEO usage pass on the new allocation planner.
2. Visual review of the added allocation result block inside the Cycle Tracker overlay.
3. Optional next loop: make allocation recommendation appear in the main Signal card when a strict server plan is available, not only inside manual Cycle Tracker planning.
4. Optional next loop: persist user risk preferences locally so the planner does not need repeated inputs.

## V10.8 Executive Experience Review

### Mission
Improve the tracker as a read-only decision-support dashboard without adding portfolio/bot responsibilities.

### Scope decisions
- Approved: decision clarity, chart readability, interaction polish.
- Rejected/deferred: portfolio awareness, current-holdings logic, trade execution, bot-style position sizing ownership.

### Implemented
- Top signal card now shows the conservative executive action from the strict decision engine instead of only the raw signal label.
- Chart signal markers are smaller and less repetitive in clean/signal-history modes.
- Native selectors remain present for state compatibility, but the visible controls are now custom themed dropdowns with smooth transitions.
- Buttons and clickable controls now have hover/press motion feedback.

### Verification
- Public JavaScript syntax check passed.
- Full automated test suite passed after changes.

## V10.10 Brain Pass — Signal Clarity + Premium UI Consistency

Scope accepted:
- Clean the Cycle Tracker so it visually matches the main dashboard.
- Apply smooth interaction feedback across all controls, not only the sidebar.
- Add shade layering to the main dashboard while keeping the existing purple-to-red aesthetic.
- Reduce repeated chart signal noise with a cooldown/density limiter.

Scope rejected:
- Portfolio-awareness remains out of the tracker. It belongs to the future Trading Bot / Portfolio Manager department.
- No new execution features, no private account connection, and no unnecessary indicators were added.

Backend review:
- Existing conservative real-use gates remain the source of truth.
- V10.10 changes are frontend clarity and presentation changes, plus visual signal-density limiting. They do not weaken the backend safety model.
