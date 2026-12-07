# Visit expiry — Phase 1 (PHANToM only)
Scope: DB_GBKK4 exclusively. No store mutation, no Bridge changes, no schema migration, no new cron or endpoint, no SME deployment.
- Existing hourly runSyncCycle: after successful inbound, before existing outbox; scheduled only. The observation is isolated from normal sync failure handling. It performs one SELECT and adds aggregate visitExpiry to the existing sync_runs summary; no store IDs or personal data in summary.
- Explicit mode DRY_RUN and team DB_GBKK4 required. OFF, ON, unknown modes or any other team fail closed. 3 calendar days (Bangkok), provisional; 1–30 valid. Unvisited/inactive rows excluded; invalid/future dates, unresolved visit/reset outbox, unequal or missing visit versions skipped. No reset code exists.
- Production readonly test 2026-12-07 18:55 ICT: 120 active, 96 visited. At both 3 and 4 days, 96 eligible, 0 blocked/invalid/future/version mismatch. Query 10.09ms, rows_read 2138, rows_written 0, changed_db false. Snapshot, not a forecast. First activation of real mutation would require explicit batch cap and approval.
- Prior Worker version e3c71857-7c52-404d-b4e5-396747f29991, source checkpoint ae7f1dc, tag before-visit-cycle-20261207. To disable observation set VISIT_EXPIRY_MODE OFF, or rollback to prior Worker version. No store data restoration is needed for Phase 1.
- Tests: node test/visit-expiry.mjs; node test/sync-cycle-integration.mjs; all workers/cvs-phantom-api-dev/test/*.mjs; wrangler deploy --dry-run. No manual production sync, no other sheet test.
- Phase 2 is not implemented: conditional per-store mutation and batch projection, concurrency, offline visit timestamps, sheet reconciliation, rollback ledger, initial batch cap require a separate approved implementation.

## Deployment verification
- Source 9e3a7cd deployed 2026-12-07 18:58 ICT; active Worker version 6dbffa01-a940-4dc7-9c8a-9d4b3b190fbb (100%). All 9 original plain vars and D1 binding matched before deployment; cron unchanged. New variables confirmed DRY_RUN / DB_GBKK4 / 3.
- Final suite: all 9 Worker test files passed twice, including failed inbound and manual bypass. Second remote SELECT at 18:59 ICT: same 96 eligible; rows_written 0, changed_db false; 8.02ms. No production reset, no manual Sync.
