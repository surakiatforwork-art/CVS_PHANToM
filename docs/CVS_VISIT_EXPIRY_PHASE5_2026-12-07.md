# Phase 5 — first production verification (2026-12-07)
Scope: PHANToM CVS / DB_GBKK4 only; no other team or SME data tested or mutated. No manual production sync or fabricated visits.

## Actual production evidence
- Scheduled run 20:00:00.470–20:00:23.267 ICT: done, mode ON, 96 eligible, 5 queued, 5 projected, pilotRemaining=0.
- Before: 120 active, 96 visited. After: 120 active, 91 visited, 29 unvisited. Five expiry audit entries, five expiry outbox rows done; no expiry conflicts/pending.
- Independent source spreadsheet read: CVS_PHANToM, DB_GBKK4 range A2:I150 (120 named stores), 91 visited. Header A1:Z1 confirmed list/visited/lastVisitedDate positions. All five IDs (10,100,101,102,103) have visited=0 and original dates matching D1. D1 current visit version, sheet shadow, audit target and preserved dates all match.
- Scoped version backup comparison: before.json vs after-first-pilot.json in C:/Project_winsurf/_backups/visit-expiry-pilot-20261207. 120 rows both; exactly five 1->0 transitions; zero other visit/version changes, date changes, noted/route/location/master version changes or missing rows. All verification SQL was SELECT-only.
- Previous Dry Run took about 13.46s; first ON run about 22.80s (one sample each; no causal performance conclusion).
## Re-entry regression
- Extended visit-expiry-cycle.mjs: actual Worker API using in-memory SQLite, mock bridge, revisit after reset, repeat idempotency key, normal projection, counters, later sync without duplicate expiry. Passed twice.
- New visit-expiry-revisit-browser.mjs: Chromium fixture of actual list/filter/stats/optimistic visit and SAVE+visit functions with stub persistence/commit; passed twice. No actual mobile test or artificial production visit.
## Gate
- Initial five production resets and direct Sheet readback verified. Keep existing cumulative budget 5, batch size 5 and scope DB_GBKK4 unchanged until subsequent natural scheduled reconciliation is observed. No manual global sync. Next review: check later run for PILOT_BUDGET_REACHED, unchanged five audit records, no stale reversion (allow genuine new visits), no expiry conflicts. Only then consider budget 20. No production settings change or deploy in this phase-5 first verification.
- Still not proven: real user re-entry/Offline cross-day, future production scheduled reconciliation, performance under larger workload. Do not claim broad rollout.
