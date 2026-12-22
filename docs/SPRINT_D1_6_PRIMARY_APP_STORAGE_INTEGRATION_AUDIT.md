# Sprint D1.6 — Primary app storage integration audit

**Audit ref:** branch `sprint-0/data-safety-v1`, after D1.5 documentation commit `4e261dd349d868d7c3959e66387965131a79545d`.
**Purpose:** verify that the primary field-survey UI actually uses the storage and safety modules introduced in the D sprints.
**Data policy:** source inspection only; no real household data loaded, migrated, or uploaded.

## 1. Critical finding

The primary user interface in `index.html` remains **localStorage-first** and is not wired to the newer IndexedDB storage/outbox modules.

Evidence from the inspected primary app source:

- The inline app script defines `KEY='np27_gis_v12'`.
- `persist()` serializes `records`, `households` and `folders` to localStorage keys.
- App startup reads those same localStorage keys and calls `persist()`.
- Photo thumbnails are generated as JPEG data URLs and stored in each record's `thumb` property.
- Export/import buttons operate on a JSON envelope containing `records`, `households` and `folders`.
- The UI's network status explicitly describes survey data as saved on the current device; the service worker comment also says it does not change the localStorage-first persistence model.

The IndexedDB implementation is present in `src/storage/indexeddb-store.js`, with stores for records, households, folders, metadata, outbox and media assets. However, the inspected `index.html` does not import or call these modules. The inspected `src/storage/offline-outbox.js` and `src/security/authorized-transport.js` likewise provide separate primitives and are not demonstrated as active UI workflows by the primary app.

## 2. Consequence

The existence of IndexedDB, media storage and an offline outbox does **not** mean the live field-survey UI currently persists its working data through those systems. D1.5 proves a set of isolated local-first primitives and tests; it does not prove end-to-end integration of those primitives into the main UI.

This is a release-readiness blocker for claiming that the primary app has completed its IndexedDB/media-storage transition. It is not evidence that current localStorage data is lost or corrupted.

## 3. Additional observations

- The app-shell Service Worker caches the shell and selected script/style dependencies, but intentionally does not cache basemap tiles or GIS data requests.
- The current map initialization uses external Leaflet and OpenStreetMap/Esri tile endpoints. A complete offline map experience is therefore not established.
- The existing portable JSON export path and the newer IndexedDB backup/restore path are separate code paths. A future transition must preserve compatibility with existing `np27_gis_v12` localStorage data.
- The existing photo workflow retains thumbnails as data URLs in localStorage records. Moving media to IndexedDB Blob records requires explicit mapping, checksums, referential integrity and rollback-safe migration.
- The five-role authorization matrix remains provisional. Browser-side guards are not production access control.

## 4. Safe implementation sequence (D1.6)

1. Add an explicit storage adapter boundary for the primary UI; do not change the active persistence path yet.
2. Build a read-only inventory of legacy localStorage records, households, folders and thumbnail sizes/counts.
3. Implement a copy-only migration from the current UI snapshot into IndexedDB. Never delete or rewrite localStorage during the first migration.
4. Verify record/household/folder counts, IDs, field-level content, EXIF GPS, device GPS, selected coordinates, review history and media checksums.
5. Add a feature-flagged IndexedDB read path and compare results against the legacy snapshot without changing the default.
6. Only after parity tests pass, enable IndexedDB writes for synthetic test sessions; retain a documented rollback path.
7. Run browser tests and device tests before considering IndexedDB the default.
8. Keep cloud sync and backend disabled; no real household data is sent anywhere.

## 5. Acceptance criteria before changing the default storage engine

- [ ] Main UI has a tested storage adapter and explicit storage-engine indicator.
- [ ] Legacy localStorage inventory is read-only and reports malformed/oversized entries without mutating them.
- [ ] Copy-only migration is idempotent and refuses to overwrite a non-empty IndexedDB target.
- [ ] Parity verification covers all records, households, folders and photo/media bytes.
- [ ] Failed migration leaves the legacy localStorage source untouched.
- [ ] Feature-flagged read path passes all existing UI workflows using synthetic fixtures.
- [ ] Browser restart and offline reload tests prove data remains available.
- [ ] Export/restore compatibility is tested across the legacy and IndexedDB formats.
- [ ] No server, backend, cloud or billing resource is provisioned.

## 6. Decision

**Do not declare the application fully IndexedDB-backed yet.** The next implementation task is a non-destructive storage integration bridge for the primary UI. Preserve the current localStorage behavior as the fallback until data parity and rollback tests pass. No automatic migration should run against real user data without a clear operator-visible preflight and explicit confirmation.
