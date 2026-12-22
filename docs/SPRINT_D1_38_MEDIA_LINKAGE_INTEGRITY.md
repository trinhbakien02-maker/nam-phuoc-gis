# D1.38 — Survey image linkage and media integrity audit

## Goal
Audit the relationship between survey records and image Blobs stored in IndexedDB, detect orphan references and checksum/metadata failures, and keep diagnostic output privacy-safe.

## Implementation
- Added `inspectMediaLinkageIntegrity(records)` to `src/storage/media-assets.js`.
- The audit is read-only and accepts the current survey-record snapshot as input; it does not guess or repair links.
- Checks dangling media assets, legacy image thumbnails without a corresponding stored Blob, multiple assets per record, duplicate media IDs, invalid metadata, SHA-256 mismatches, byte-size mismatches and MIME-type mismatches.
- Returns aggregate counts only. No record IDs, media IDs, coordinates, image bytes or payloads are returned.

## Acceptance checks
1. Synthetic orphan media and legacy thumbnail-only record are detected.
2. Altered image bytes are detected by SHA-256.
3. A clean record/media pair passes the audit.
4. The source record and media store remain unchanged by the audit.
5. The diagnostic result contains no identifiers.

## Boundaries
- This is a read-only audit, not a repair or migration workflow.
- Existing `storeMediaAsset` writes remain separate from record/outbox transactions; this sprint does not claim cross-store atomicity.
- Synthetic data only. No live household records or photographs.
- No primary UI cutover, backend, server, cloud, billing, production deployment or main-branch change.
- iOS Safari and Android Chrome field-device acceptance remains NOT RUN.

## Verification
GitHub Actions must pass on the exact sprint commit before this sprint is marked CI-verified.
