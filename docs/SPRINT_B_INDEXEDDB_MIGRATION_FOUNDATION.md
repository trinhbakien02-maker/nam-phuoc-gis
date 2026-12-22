# Sprint B — IndexedDB migration foundation

**Status:** Copy-only migration prototype and browser regression tests added.  
**App storage mode:** The production-facing app still reads and writes localStorage. IndexedDB is not activated for field capture.  
**Production:** No changes to `main` or GitHub Pages.

## Scope of this increment

- Add `src/storage/indexeddb-store.js` with versioned IndexedDB stores for records, households, folders, and migration metadata.
- Add a copy-only migration operation from an explicitly supplied legacy snapshot.
- Refuse to overwrite a non-empty target database.
- Record a canonical source fingerprint (stable object-key ordering; arrays retain order) and make repeated migration of the same content idempotent.
- Verify full record/household/folder content, including embedded thumbnail data URLs, and report missing, unexpected, or changed entity IDs.
- Reject duplicate record IDs, household IDs, and normalized folder names before opening a write transaction.
- Reject malformed records/household identities before opening a write transaction.
- Add `src/storage/migration-preview.js` to read the exact V2.1/V2.2+ localStorage keys and produce a read-only preflight report, including record/household/folder counts, GPS/image counts, approximate thumbnail bytes, duplicate/invalid identity checks, and browser storage quota estimate where supported.
- Add a portable backup-envelope builder that returns the original records, households and folders without writing or deleting browser data.
- Add `migration-console.html`, a same-origin console for source metrics, validation, JSON backup download, backup-file re-selection and exact content comparison before migration. Migration requires a separate explicit operator confirmation.
- Add Playwright tests for migration, verification, GPS provenance, thumbnail payload, GIS risk review, APMS-07 draft fields, idempotency, source conflicts, preflight validation and read-only guarantees.

## Safety properties

- No automatic migration runs when the app starts. Migration is only initiated from the console after a valid backup file is reselected, matched against the current source, and explicitly confirmed.
- No localStorage key is deleted, renamed, or rewritten by this module. The migration console does not clear or rewrite source keys.
- No cutover or fallback behavior is enabled.
- EXIF GPS and device GPS remain separate nested values.
- Household records are keyed by stable IDs; no matching by proximity or names.
- A different source snapshot is not silently merged into an already migrated database.
- The prototype stores the current thumbnail data URL as part of the record. A later media-blob design is still needed to reduce duplication and quota pressure.

## Current limitations / release gates

1. Verification now compares canonical full entity content and a compact dual 32-bit fingerprint, including thumbnail data URLs. The fingerprint is for accidental-change detection, not a cryptographic signature. Production migration still needs a cryptographic per-media checksum (for example SHA-256), byte-level media reconciliation, and an operator-readable reconciliation report.
2. Browser quota handling, quota estimation, transaction-abort recovery, schema upgrade tests and large-photo stress tests are not complete. Duplicate-key validation is performed before writes; dedicated browser tests cover content mismatch and canonical property ordering.
3. Sprint B.4 adds an explicit backup-gated copy flow: operator reselects the downloaded JSON, the console compares all source entities and values, then requires a separate confirmation before starting the IndexedDB transaction. A post-copy full-content verification writes a separate verification marker. A mismatch is reported as `verification_failed`; neither localStorage nor IndexedDB is automatically deleted or rolled back. The operator must retain both copies for manual diagnosis.
4. No automatic dual-write or IndexedDB-first reads exist. The preflight report can estimate browser storage usage, but quota values are advisory and browser-dependent.
5. The app remains localStorage-first until a separate cutover plan is reviewed and accepted.
6. Real household data and photos must remain on authorized field devices and must not be used as GitHub fixtures.

## Test

```bash
npm install
npx playwright install chromium
npm test
```

All test fixtures are synthetic.


## Sprint B.4 — backup-gated migration and verification

- The console accepts only a backup envelope for project `NAM PHUOC 2027` with supported PHOTO-TO-GIS schema versions.
- The operator must reselect the saved backup file; its records, households and folders are compared with the current localStorage snapshot before the migration control can be enabled.
- A separate explicit checkbox acknowledges the backup and authorizes the copy operation.
- `migrateAndVerifySnapshot()` refuses a mismatched backup before writing, performs the existing atomic IndexedDB copy transaction, then reads the destination back and compares complete content.
- Verification status is recorded separately in IndexedDB metadata as `verified` or `verification_failed`. An already-migrated snapshot is verified again rather than trusted solely from its original marker.
- On conflict or verification failure, no automatic destructive rollback is attempted. Both source and destination remain available for investigation.
- This remains a development-branch operator tool. It is not a production cutover, dual-write, cross-device sync, or substitute for device-level recovery testing.


## SHA-256 media integrity gate

Sprint B.5 adds byte-level image verification to the backup-gated migration path.

- `createMediaIntegrityReport(snapshot)` processes each `data:image/*` thumbnail sequentially, decodes the data URL in-browser, and calculates SHA-256 with Web Crypto.
- The manifest contains only record ID, MIME type, byte size and SHA-256 digest; image bytes are not copied into the report.
- `compareMediaManifests(source, target)` reports missing, unexpected, changed and invalid image entries.
- Migration status is `verified` only when both the existing record/household/folder comparison and the SHA-256 media comparison pass.
- If Web Crypto or data URL decoding is unavailable, the media gate fails closed; no success is reported.
- The Migration Console displays the media result in its acceptance report. SHA-256 is an integrity checksum, not encryption, authentication or proof that the original photo is genuine.
- This manifest currently covers image thumbnails stored in record `thumb` data URLs. It does not cover future external object-storage assets or arbitrary media fields.

Automated browser tests cover known SHA-256 bytes, changed image content, and the backup-gated migration result. Source localStorage remains untouched.


## Sprint B.6 — independent backup restore drill

- `restoreBackupToEmptyDatabase(envelope)` accepts only the NAM PHUOC 2027 project and supported PHOTO-TO-GIS-1.4/1.5 envelopes.
- The restore operation is strictly empty-target only. Any existing records, households, folders, migration marker or restore marker blocks the operation without clearing or overwriting data.
- Before writing, the restore path validates the backup structure and computes the SHA-256 image manifest. Invalid or unsupported media integrity blocks restoration.
- Records, household entities and folders are copied in one IndexedDB readwrite transaction. A synchronous write failure aborts the transaction.
- After writing, the destination is read back and checked for full entity equality plus per-thumbnail SHA-256 equality. Restore metadata records `restored_verified` or `restored_verification_failed`.
- The Migration Console has a separate operator-confirmed restore panel. It does not depend on the presence of the original localStorage source. The operator must select a backup file and explicitly confirm before restore starts.
- Automated tests use synthetic records containing separate EXIF/device coordinates, GPS review history, flood observations, risk-review fields and a priority-assessment draft. They also verify refusal on non-empty targets and unsupported project/schema.
- This is a browser-level recovery drill in CI, not yet a real-device, large-photo, browser-profile-loss or cross-browser restore certification. Keep the original backup file and do not treat this as approval to cut over production.


## Sprint B.7 — backup authenticity-by-integrity and stress tests

- Newly exported portable backups now embed an export-time `media_manifest` containing SHA-256 digest, byte size and MIME type for each thumbnail, keyed by record ID.
- Restore requires this embedded manifest and recalculates the manifest from the selected backup file before touching IndexedDB. A missing manifest or any changed/missing/unexpected image is rejected with the target untouched.
- The restore panel creates this manifest during backup export. Existing older backup files without an export-time manifest remain readable as JSON but are not accepted by the strict restore operation; re-export a fresh backup from the source device.
- Browser tests include a 4 MiB image payload, a tampered image after manifest creation, missing manifest, and a synchronous structured-clone failure. The failure test confirms that the IndexedDB transaction leaves no partial records, households, folders or restore marker.
- Quota exhaustion and abrupt browser/process termination cannot be reliably simulated as deterministic cross-browser CI tests with the current static Playwright setup. These remain mandatory manual device drills. The application must preserve the backup file and must not automatically delete the original source.


## Sprint B.8 — Storage Diagnostics & Recovery Readiness

- Added `src/storage/storage-diagnostics.js` with read-only checks for localStorage readability and estimated serialized size, IndexedDB open/read/count, Storage Estimate API quota/usage/free bytes, secure-context and Web Crypto capability.
- The readiness report distinguishes an approximate browser-origin quota estimate from exact available disk space. It does not claim that quota estimates guarantee a future write will succeed.
- Advisory thresholds: 75% used = high warning; 90% = critical. Missing Storage Estimate API is reported as unknown, not as zero free space.
- `inspectPortableBackup()` validates project/schema, normalized entity structure, media readability and export-time SHA-256 manifest without writing to IndexedDB.
- Migration Console now presents a device diagnostics panel and a separate portable-backup check panel. Both are read-only; the existing explicit migration and restore actions remain separate.
- Automated browser tests verify read-only behavior, IndexedDB access, matching SHA-256 manifest acceptance, tampered-image rejection and unsupported-project rejection.
- A “ready” result is only a technical preflight, not fieldwork certification. Operators must still export a backup, verify the saved file, perform a restore drill on an empty test profile/device, and confirm the original source remains intact.


## Sprint B.9 — Field Device Readiness

- Added `src/field/device-readiness.js` for passive checks of secure context, camera API, geolocation API, permission state where exposed, EXIF parser availability, network state and IndexedDB support.
- Passive inspection does not request camera or location permission and does not capture/store coordinates.
- Explicit camera test requests video-only access, reports success and immediately stops all acquired tracks.
- Explicit GPS test requests a fresh high-accuracy position and reports accuracy/timestamp only; it does not persist latitude/longitude or attach it to a household.
- Added photo-storage planning from operator-supplied photos/day, average photo bytes, survey days and reserve percentage. This is a planning estimate, not a guarantee of available device capacity.
- Migration Console has separate controls for passive inspection, camera test, GPS test and photo storage estimate.
- Offline warning states that remote basemap/CDN assets may be unavailable. The application shell and full map workflow are not yet certified for offline operation; this check does not claim offline capability.
- Automated tests cover passive permission behavior and estimate arithmetic/validation. Real device camera/GPS acceptance still requires manual testing on the target iOS/Android devices, browsers and HTTPS origin.
\n## Sprint C.9 — Read-only Storage Cutover Readiness\n\n- Added `src/storage/cutover-readiness.js` as a read-only preflight; it does not migrate, repair, rewrite, delete or authorize cutover.\n- Compares current legacy localStorage records/households/folders with IndexedDB by entity identity and full content.\n- Reports local revision coverage, dangling household references, media assets linked to missing records, legacy thumbnails without Blob copies, and outbox states.\n- Calculates SHA-256 integrity for legacy embedded thumbnails and independently reads/re-hashes every IndexedDB Blob media asset, checking its stored digest, byte size and MIME metadata.\n- Separates blockers from warnings. Missing local revisions and legacy thumbnails are reported as warnings because existing copy-only migration does not seed revisions or move thumbnails into Blob storage.\n- `ready_for_operator_review` means only that this preflight found no listed blockers. `cutover_authorized` is always false; human review, device acceptance and explicit release approval remain mandatory.\n- E2E tests cover a matching source/target snapshot with no mutation, and mismatched source plus dangling household/media references.\n