# Sprint D1.18 — IndexedDB Quota Failure Recovery

**Status:** synthetic quota-failure rollback test added; CI pending.

## Scenario
- Seed IndexedDB with an existing synthetic baseline snapshot.
- Inject a deterministic `QuotaExceededError` at the IndexedDB object-store write boundary.
- Attempt to replace the baseline with a new synthetic snapshot after one earlier write has been queued.
- Verify the adapter rejects the write and the entire previous snapshot remains unchanged.

## Acceptance
- The injected quota error is observed as `QuotaExceededError`.
- The adapter rejects the attempted replacement.
- No partial records, households or folders are committed.
- Existing baseline records, household and folder remain intact.

## Limits
- This is a deterministic browser API fault-injection test, not a measurement of a device's real storage quota.
- It does not claim that all browsers expose quota exhaustion identically.
- The test does not alter production storage or use real household data.
- The IndexedDB adapter remains separate from the primary application UI; no migration is activated.
