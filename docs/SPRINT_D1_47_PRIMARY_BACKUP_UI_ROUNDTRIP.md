# D1.47 — Primary App Backup UI Download/Import Verification

## Goal
Verify the actual primary-app backup controls end to end in isolated Playwright browser contexts, using synthetic data only.

## Coverage
- Seed synthetic records, household data, folders, and a tiny synthetic thumbnail in browser localStorage before the app loads.
- Trigger the primary app's **Xuất JSON** control and capture the browser download event.
- Read the downloaded file bytes, parse the JSON envelope, and verify project/schema labels, top-level arrays, SHA-256 manifest, snapshot integrity, and thumbnail integrity.
- Build a manifest-bearing synthetic JSON file and pass it through the primary app's real hidden file input.
- Verify the importer merges previously unseen synthetic record and household IDs while retaining pre-existing synthetic entries.

## Safety boundaries
- The tests use isolated Playwright browser contexts and synthetic identifiers/content only.
- No production browser profile, real household record, real coordinate, or real survey image is read.
- The import test exercises the current merge behavior; it does not prove that the app performs a destructive replace or a full IndexedDB restore.
- The test does not verify operating-system file picker UX on physical iOS Safari or Android Chrome.
- No backend, cloud, server, billing, production deployment, or main-branch change.

## Acceptance
- The export test must capture a real browser download named `nam-phuoc-gis-data.json`.
- The downloaded JSON must contain a SHA-256 export manifest and pass `verifyLegacyBackupEnvelope`.
- The import test must retain the existing synthetic entry and add the imported synthetic record and household.
- CI must pass before this sprint is marked verified.

## Limitations
An embedded manifest detects accidental changes relative to the export-time snapshot, but it is not a digital signature and cannot prove authenticity if an actor can rewrite both data and manifest. Physical-device acceptance remains separate and is not performed by this automated browser test.
