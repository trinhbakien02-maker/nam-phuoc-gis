# D1.41 — Primary App Data Inventory & Backup Coverage Gap

## Purpose
Record a source-level, non-destructive inventory of the primary Photo-to-GIS persistence path and compare it with the opt-in IndexedDB backup/restore foundation. This is not a live-device data audit.

## Evidence inspected
- `index.html`: primary field-survey UI and its persistence/export/import handlers.
- `src/storage/legacy-localstorage-adapter.js`: adapter contract for the legacy keys.
- `src/storage/indexeddb-store.js`: IndexedDB stores and snapshot scope.
- `src/storage/combined-backup-restore.js`: combined project + media backup restore scope.
- Existing D1.6 and D1.30 audit/bridge documents.

## Primary application inventory

The primary UI declares `KEY='np27_gis_v12'` and persists three LocalStorage values:
- `np27_gis_v12`: survey records.
- `np27_gis_v12_households`: household entities.
- `np27_gis_v12_folders`: folder names.

The record objects can contain nested survey fields, household linkage, GPS evidence, coordinate review history, risk/access observations and image thumbnails. The photo workflow creates JPEG thumbnails as Data URLs in each record's `thumb` property. The UI also extracts EXIF GPS and separately captures device GPS; the record may retain both evidence sources and a selected/reviewed coordinate.

The existing JSON export handler serializes `project`, `schema`, `folders`, `households` and `records`. The import handler accepts a records array or an envelope with records, merges unseen record IDs, and then persists through the existing LocalStorage path.

## IndexedDB and backup coverage

The IndexedDB database (version 3) defines stores:
- `records`, `households`, `folders`, `meta`
- `outbox` for pending local changes
- `media_assets` for Blob media and linkage/integrity metadata

The combined backup restore path validates a project snapshot plus a separate media backup envelope, then restores records, households, folders, metadata and media assets into an empty IndexedDB database. This is a separate path from the primary UI's legacy JSON export/import.

## Confirmed coverage gaps and limits

1. **No automatic bridge in the primary UI:** the inspected `index.html` persists through LocalStorage and does not import the primary-app storage bridge or IndexedDB modules.
2. **Different backup formats:** the UI JSON export includes the three legacy arrays and inline thumbnail data URLs. The combined IndexedDB restore expects a project backup and media backup envelope with integrity manifests; it is not automatically produced by the primary UI.
3. **No automatic media conversion:** thumbnail Data URLs in LocalStorage records are not automatically copied into IndexedDB `media_assets` by the current primary UI.
4. **No verified backup receipt source:** the inspected code does not establish that an export was downloaded, stored independently, or successfully restored. A generated export is not proof of a verified backup.
5. **No live-device inventory performed:** source inspection cannot establish actual browser key presence, record counts, storage usage, backup freshness or restore success on a field device.

## D1.41 guardrails
- Read-only source inspection and synthetic browser tests only.
- Do not enumerate or print real LocalStorage values, household identifiers, GPS coordinates, notes or image data.
- Do not migrate, delete, rewrite or upload field data.
- Do not change the primary UI persistence engine or enable IndexedDB cutover.
- Do not activate backend, cloud, server, sync or billing.
- Keep PR #1 draft and unmerged; do not modify `main` or deploy production.

## Verification
The D1.41 browser regression test fetches application and storage source files and asserts the documented storage boundary. It does not read the browser's real LocalStorage or IndexedDB contents. CI results must be checked before declaring this sprint verified.

## Decision
The next safe step is a separately designed, operator-controlled, copy-only inventory/export and verification workflow for the legacy LocalStorage snapshot and its image thumbnails. It must preserve the original source unchanged and must not be conflated with the existing IndexedDB backup restore path.
