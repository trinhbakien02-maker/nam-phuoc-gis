# D1.39 — Media lifecycle recovery planning

## Goal
Model interrupted media writes and orphaned media after a survey record is no longer present, then produce a privacy-safe, non-destructive recovery plan.

## Implementation
- Added `createMediaLifecycleRecoveryPlan(records)` in `src/storage/media-assets.js`.
- The function reads the supplied survey snapshot and IndexedDB media store only.
- It classifies unlinked assets, legacy inline image sources without stored Blobs, invalid metadata and checksum/size/MIME integrity failures.
- It recommends retaining and reviewing unlinked media, preserving legacy image sources, and comparing damaged media with a verified backup.
- Output contains aggregate counts and action codes only; no record/media identifiers, coordinates or image bytes.

## Acceptance checks
1. A media asset whose record is absent from the supplied snapshot is reported for review and remains stored.
2. A legacy inline thumbnail without a Blob is reported for preservation and verification before ingestion.
3. An aborted IndexedDB media transaction leaves no partial asset.
4. A checksum mismatch is reported without overwriting or deleting the stored asset.
5. The plan is read-only and privacy-safe.

## Important boundaries
- The report does not determine whether a missing record was deleted, archived, moved, or omitted from the supplied snapshot; it only reports that the record ID is absent from that snapshot.
- It does not automatically relink, restore, overwrite, archive or delete media.
- Current media writes remain a separate transaction from survey-record/outbox writes; cross-store atomicity is not claimed.
- Synthetic data only. No live household data or photographs.
- No primary UI cutover, backend, server, cloud, billing, production deployment or main-branch change.
- Physical-device acceptance on iOS Safari and Android Chrome remains NOT RUN.

## Verification
Pending GitHub Actions for the exact sprint commit.
