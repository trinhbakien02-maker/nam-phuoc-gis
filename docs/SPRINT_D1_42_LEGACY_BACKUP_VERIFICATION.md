# D1.42 — Legacy Data Backup Verification

## Objective
Provide a read-only verification report for the primary app's existing JSON export format against the current legacy localStorage snapshot.

## Source contract
The primary app export envelope is:
- `project: NAM PHUOC 2027`
- `schema: PHOTO-TO-GIS-1.5` (the verifier also accepts the existing supported 1.4 envelope)
- `folders`, `households`, and `records` arrays

The source snapshot is read only through `createLegacyLocalStorageAdapter(...).readSnapshot()`. No `writeSnapshot()`, IndexedDB migration, restore, or data mutation is called.

## Verification
The verifier:
1. Validates project/schema and the three expected arrays.
2. Compares the full source and backup snapshots.
3. Computes SHA-256 manifests for both snapshots at verification time.
4. Computes SHA-256 for legacy JPEG thumbnail Data URLs and compares image count, MIME, byte size and digest.
5. Reports aggregate counts for records, households, folders, EXIF GPS presence, device GPS presence, selected GPS presence, thumbnails, household links and coordinate review history.
6. Redacts entity IDs, coordinates, notes, raw Data URLs, image bytes and manifest entries from the returned report.

## Important integrity limitation
The current export envelope does not include a signed or export-time SHA-256 manifest. The verifier computes digests for both supplied inputs during the current verification session. A match demonstrates equality at that time; it does not prove when the backup was created or whether it was modified before this check. Future export-time authenticity requires a separately designed manifest/signature workflow.

## Media boundary
The primary app stores JPEG thumbnail Data URLs inside legacy localStorage records. This sprint verifies those Data URLs only. It does not treat them as IndexedDB `media_assets` Blob objects and does not verify the separate IndexedDB media backup envelope.

## Safety boundaries
- Read-only legacy source access.
- No write, deletion, overwrite, migration, restore, or automatic repair.
- Synthetic data only in automated tests; no real household records or photographs are uploaded.
- No backend, server, cloud, billing, production deployment, or `main` branch change.
- This is a verification prototype, not proof of an independently stored backup. Operators must still preserve an external copy of the export.
