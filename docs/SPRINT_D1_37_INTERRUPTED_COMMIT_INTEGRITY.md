# D1.37 — Interrupted commit boundary and local write integrity

## Goal
Confirm the IndexedDB commit boundary for a local-first write and detect incomplete entity/revision/outbox relationships after reopening the application.

## Changes
- Local revision metadata now stores the last committed outbox change ID and idempotency key in the same IndexedDB transaction as the entity, revision, and outbox row.
- `src/storage/local-write-integrity.js` adds a read-only aggregate audit for these linked local-first writes.
- The audit checks entity existence, outbox existence, entity type/identity consistency, local revision, and idempotency metadata.
- Audit output contains counts only; it does not expose entity IDs, change IDs, payloads, coordinates, or media.

## Acceptance checks
1. A successful synthetic household write survives tab closure/reopening and passes the integrity audit.
2. Removing its outbox row in a controlled synthetic test is detected as a missing outbox relationship.
3. An explicitly aborted IndexedDB transaction leaves no entity, revision, or outbox fragment after reopening.
4. Integrity audit is read-only and privacy-safe.

## Compatibility and safety
- Existing revision metadata without the new linkage fields is not counted as a D1.37 linked write; it is not rewritten or migrated by this audit.
- This is not a repair tool and does not recreate, delete, or retry data.
- The audit is opt-in and not connected to the primary UI.
- Synthetic data only. No live household data or photographs.
- No backend, server, cloud, billing, production migration, deployment, or main-branch change.
- Physical-device acceptance on iOS Safari and Android Chrome remains separate.

## Verification
Pending GitHub Actions for the commit containing this sprint.
