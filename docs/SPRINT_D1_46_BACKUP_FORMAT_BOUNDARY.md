# D1.46 — Backup Format Boundary and Restore Preflight

## Objective
Prevent confusion between the primary app's legacy JSON export envelope and the separate combined IndexedDB project-plus-Blob backup bundle.

## Automated checks
- A valid legacy JSON envelope with export-time SHA-256 manifest verifies through `verifyLegacyBackupEnvelope()`.
- The same legacy envelope is not accepted as a combined restore bundle by `inspectCombinedRestoreBundle()`; the combined format requires explicit `project_backup` and `media_backup` members.
- Removing the legacy envelope's manifest yields `manifest_missing`, never a successful integrity claim.
- Modifying a manifest-bearing snapshot yields `verification_failed`.

## Existing restore evidence retained
The existing fresh-browser-context restore suite continues to exercise synthetic combined backups, isolated source/target contexts, preflight rejection of tampered data, verified restore into an empty target, and refusal to restore into a non-empty target. This sprint adds boundary assertions; it does not duplicate or replace that suite.

## Safety
- Tests use synthetic records only.
- No live localStorage or IndexedDB data is read.
- No write, migration, restore, deletion or overwrite is performed by these new boundary tests.
- No backend, server, cloud, billing or production deployment.
- Physical-device acceptance remains NOT RUN.
