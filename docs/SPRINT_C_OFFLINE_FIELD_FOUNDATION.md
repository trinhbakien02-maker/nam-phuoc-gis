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


## Sprint C.3 — Blob Media Assets (IndexedDB v3)

- IndexedDB advances from version 2 to 3 and adds `media_assets` with indexes by record ID and SHA-256. Existing records, households, folders, metadata and outbox stores are preserved.
- Added `src/storage/media-assets.js` to store image Blobs with project ID, record ID, MIME type, byte size, SHA-256, source and verification metadata.
- Supports controlled ingestion from supported base64 image data URLs, without mutating the source survey record or removing its original thumbnail.
- Read operations can recompute SHA-256 and compare byte size/MIME metadata. A per-record verification report is available.
- Migration Console includes read-only media count/size and integrity checks.
- Tests cover Blob storage, SHA-256 verification, legacy data URL ingestion without source mutation, invalid/duplicate media rejection, and v2-to-v3 upgrade preserving existing record and outbox entries.
- This is not yet a full migration of existing thumbnails, and the PHOTO-TO-GIS capture/edit UI still follows its legacy storage path. No image bytes are uploaded to GitHub or a server.
- Next acceptance phase must add an export/restore media manifest for Blob assets, compare record-to-media references, test quota failure/transaction abort and real mobile browsers before any UI cutover.


### Sprint C.4 — Media backup manifest, restore and linkage audit

- Added `createMediaBackupEnvelope()`: exports Blob bytes into a portable JSON envelope with ordered SHA-256 manifest, MIME, byte size, record/media IDs and project/schema metadata. Export refuses assets whose stored checksum or metadata no longer matches their bytes.
- Added `inspectMediaBackupEnvelope()`: validates project/schema, item counts, unique media IDs, data URL decoding, MIME, byte size, identity and SHA-256 without writing to IndexedDB.
- Added `restoreMediaBackupToEmptyStore()`: validates the entire envelope before writing; refuses a non-empty media store; writes all assets in one IndexedDB transaction; reopens and verifies the restored bytes. Survey records are never modified.
- Added `createMediaLinkageReport(records)`: reports orphan media assets, legacy thumbnail records not yet represented in Blob storage, multiple media assets per record and duplicate media IDs. It does not infer links from GPS, proximity or filenames.
- Migration Console now supports creating a portable media backup, inspecting a selected backup, guarded restore into an empty media store, per-record SHA-256 verification and record-to-media linkage audit.
- Added E2E tests for valid backup, tamper detection, restore, refusal when destination is non-empty, orphan assets and legacy thumbnails without Blob copies.
- Backup JSON embeds image bytes and can be large/sensitive. Store it only in an access-controlled location. No remote upload is performed.
- Limitations: this media-only backup does not replace the full project backup; it does not yet include household/record/folder snapshots, cross-check orphan household records, or coordinate an atomic restore across the full database. Existing thumbnail Base64 remains untouched. No UI cutover or server sync.


### Sprint C.5 — Explicit offline conflict review

- Added `src/storage/conflict-resolution.js`.
- `recordRemoteConflict()` records both local and remote payloads, local base/revision and server revision in IndexedDB metadata, and marks the outbox item as conflict. It never overwrites the local entity.
- `resolveRemoteConflict()` requires an explicit operator strategy:
  - `keep_local`: retain local payload and create a new pending change based on the latest server revision.
  - `accept_remote`: replace local entity with the remote snapshot and set local revision to the server revision; no outgoing change is created.
  - `manual_merge`: require a complete operator-supplied entity with unchanged identity and create a new pending change.
- Original conflict snapshots and resolution decisions remain in metadata and outbox audit fields. Resolved items leave the unresolved conflict queue.
- Migration Console has an operator review panel showing both snapshots and revisions; it does not resolve automatically.
- E2E tests cover conflict recording without overwrite, keep-local, accept-remote, manual merge identity guard and outbox state.
- Scope is local IndexedDB only. No server API, authentication, cross-device transport, automatic conflict detection or background sync is connected. A remote server adapter must call `recordRemoteConflict()` only after a trusted server response and must validate project membership/authorization before returning remote payloads.


### Sprint C.6 — Bounded sync orchestration contract

- Added `src/storage/sync-engine.js` as a transport-injected orchestration layer; it makes no network requests and contains no credentials.
- `syncPendingChanges()` selects a bounded batch of pending changes, sends a stable envelope with project/entity identity, idempotency key, device ID, operation, base/local revisions and payload.
- Accepted acknowledgements require an explicit non-negative server revision and mark the outbox entry synced.
- Conflict responses require a remote entity snapshot and server revision; they are passed to the human-reviewed conflict workflow. The local entity is not overwritten.
- Transport failures and malformed acknowledgements become failed/retryable outbox entries with a bounded error message.
- `requeueFailedChanges()` explicitly requeues a bounded number of failed entries while preserving their idempotency keys. Conflict, synced and resolved entries are not retried.
- `getSyncReadiness()` reports local queue counts and explicitly states that no transport is connected.
- Tests cover batch limits, accepted acknowledgements, conflict handling, transport failure and retry with stable idempotency.
- Not implemented: real server transport, authentication/session management, TLS endpoint, server-side idempotency store, server authorization, pull/download of remote changes, cursor pagination, cross-device polling, background sync or conflict-free merge.
- No sync endpoint is configured and no household data is sent anywhere by this code.

### Sprint C.8 — Local-first entity operation guards

- `saveLocalEntity()` now enforces operation/existence semantics inside the same IndexedDB readwrite transaction:
  - `create` refuses to replace an entity that already exists.
  - `update`, `archive` and `restore` refuse to create a missing entity.
  - Rejected operations abort before entity, revision metadata or outbox writes.
- Explicit `project_id` on either record or household payload must match `NAM PHUOC 2027`; otherwise the call is rejected.
- Idempotency lookup remains first, so a replay with the same key returns the original change rather than being treated as a second create.
- Added E2E coverage proving duplicate create and missing update do not mutate records or enqueue changes, and cross-project payloads are rejected.
- This remains an opt-in repository module; the main PHOTO-TO-GIS app is not switched to this storage path.