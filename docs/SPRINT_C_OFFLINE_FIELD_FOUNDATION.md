# Sprint C — Offline Field Foundation

## Scope and safety boundary

This sprint adds a local-only IndexedDB outbox foundation. It does not activate server synchronization, upload household records/photos, alter the production app, or delete LocalStorage data. The feature branch and draft PR remain isolated from `main`.

## IndexedDB v2

- Database version advances from 1 to 2.
- Existing object stores (`records`, `households`, `folders`, `meta`) are preserved.
- Upgrade adds an `outbox` object store with a unique idempotency-key index and status/created-time index.
- No existing records are rewritten or cleared during the schema upgrade.

## Offline outbox

`src/storage/offline-outbox.js` supports:
- Enqueue create/update/archive/restore changes for records, households and folders.
- Required idempotency key and duplicate suppression.
- Project scoping fixed to NAM PHUOC 2027.
- Local pending, failed, conflict and synced states.
- Retry count and bounded error note for failed attempts.
- Conflict state cannot be retried until a separate resolution workflow exists.
- Synced changes cannot be reverted through the ordinary state API.

The console displays a read-only summary and list of changes stored on the current browser/device.

## Not implemented yet

- No remote sync endpoint, authentication, membership checks or server authorization.
- No automatic background retry or service worker.
- No multi-device conflict resolution or last-write-wins policy.
- No app-wide capture workflow integration: the existing PHOTO-TO-GIS UI still uses its existing localStorage data path.
- No claim of offline basemap or offline application-shell readiness.

## Acceptance checks

Playwright tests cover:
- idempotent enqueue and local persistence;
- failed attempt bookkeeping and guarded state transitions;
- validation of project, operation and payload;
- real IndexedDB v1-to-v2 upgrade with pre-existing record preservation.

Before production adoption, implement an explicit dual-write/cutover plan, test on real iOS/Android browsers, verify storage quota and backup/restore, and approve a server sync/security design. Keep the original localStorage source untouched until the migration is independently verified.


## Sprint C.2 — Local-first repository (opt-in foundation)

- Added `src/storage/local-first-repository.js`.
- `saveLocalEntity()` writes a record/household, local revision metadata and matching outbox item in one IndexedDB readwrite transaction.
- Uses optimistic revision checking. A stale `expected_revision` returns a conflict and aborts the transaction without changing the entity or adding an outbox item.
- Idempotency-key lookup prevents duplicate queued operations.
- `readLocalEntity()` returns the entity and its local revision.
- This module is deliberately not wired into the production-facing PHOTO-TO-GIS UI. Existing LocalStorage workflows remain the active app path until a separately reviewed dual-write and reconciliation phase is complete.
- Folder persistence, media Blob extraction, service-worker caching, automatic retry, remote sync and cross-device conflict resolution remain out of scope.
- Automated tests cover atomic entity/outbox writes, stale revision refusal and validation.
