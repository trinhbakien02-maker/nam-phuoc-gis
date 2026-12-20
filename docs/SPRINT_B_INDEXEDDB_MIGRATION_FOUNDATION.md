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
- Add `migration-console.html`, a standalone same-origin read-only console for source metrics, validation status, browser quota estimate, and explicit JSON backup download. The console never automatically migrates data; IndexedDB inspection is an explicit user action.
- Add Playwright tests for migration, verification, GPS provenance, thumbnail payload, GIS risk review, APMS-07 draft fields, idempotency, source conflicts, preflight validation and read-only guarantees.

## Safety properties

- No automatic migration runs when the app starts.
- No localStorage key is deleted, renamed, or rewritten by this module.
- No cutover or fallback behavior is enabled.
- EXIF GPS and device GPS remain separate nested values.
- Household records are keyed by stable IDs; no matching by proximity or names.
- A different source snapshot is not silently merged into an already migrated database.
- The prototype stores the current thumbnail data URL as part of the record. A later media-blob design is still needed to reduce duplication and quota pressure.

## Current limitations / release gates

1. Verification now compares canonical full entity content and a compact dual 32-bit fingerprint, including thumbnail data URLs. The fingerprint is for accidental-change detection, not a cryptographic signature. Production migration still needs a cryptographic per-media checksum (for example SHA-256), byte-level media reconciliation, and an operator-readable reconciliation report.
2. Browser quota handling, quota estimation, transaction-abort recovery, schema upgrade tests and large-photo stress tests are not complete. Duplicate-key validation is performed before writes; dedicated browser tests cover content mismatch and canonical property ordering.
3. The first read-only Migration Console is available at `migration-console.html` on the development branch. It supports source preflight and explicit backup download, but no migration confirmation, transaction write, rollback, or production cutover. Backup download must be checked by the operator on the device.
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
