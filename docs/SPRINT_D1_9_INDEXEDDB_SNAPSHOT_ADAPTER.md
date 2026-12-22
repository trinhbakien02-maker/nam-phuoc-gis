# Sprint D1.9 — IndexedDB Snapshot Adapter

**Status:** isolated adapter implemented; not wired into the primary UI.

## Contract
- Implements the existing `readSnapshot()` / `writeSnapshot()` storage adapter boundary.
- Reads and writes the existing `records`, `households`, and `folders` stores.
- Keeps thumbnail data URLs embedded in each record unchanged; nested GPS, survey, risk-review, priority-assessment and coordinate-review fields are preserved through IndexedDB structured cloning.
- Performs the three-store replacement in one IndexedDB read-write transaction. Validation happens before opening the write transaction; failed validation leaves existing data unchanged.
- Reads back and compares entity identities and canonical content before reporting `saved_verified`; it does not depend on IndexedDB `getAll()` ordering.

## Explicit boundaries
- Does not touch `meta`, `outbox`, or `media_assets`.
- The current app's image contract is the record-level `thumb` data URL. The separate `media_assets` store is not integrated into this snapshot contract; no Blob migration or media-asset mapping is inferred.
- Does not migrate localStorage, select an engine in the app, or alter `index.html`.
- Replacing the three snapshot stores is a destructive write operation; keep this adapter isolated until backup, operator confirmation, rollback/recovery, device and restart tests are approved.

## Tests
Synthetic Playwright coverage exercises explicit adapter selection, round-trip preservation of record/household/folder fields and thumbnails, and validation failure without changing the prior snapshot.
