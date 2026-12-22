# Sprint D1.11 — IndexedDB Portable Backup Round-Trip

**Status:** test added; CI pending. No production integration.

## Test path
1. Write a synthetic GIS snapshot through the IndexedDB snapshot adapter.
2. Read it back through the same adapter.
3. Build the portable backup envelope and SHA-256 snapshot/media manifests using the existing storage functions.
4. Clear only the synthetic test database stores, including the restore marker.
5. Restore through `restoreBackupToEmptyDatabase`, which requires a valid project/schema, matching snapshot and media manifests, and an empty target.
6. Read through the IndexedDB adapter and verify GPS, thumbnail, survey fields, risk review, priority assessment and folders.\n7. Reject tampered snapshot data, missing media manifest, changed image bytes and a non-empty restore target; verify the target remains untouched in each rejection case.\n8. Force an IndexedDB primary-key collision during restore and verify the transaction leaves no partial records, households, folders or restore marker.

## Safety boundary
- Synthetic test values only.
- Existing restore path remains empty-target-only; no overwrite or merge behavior is introduced.
- No localStorage deletion or migration.
- No primary UI storage adapter switch.
- No backend, cloud, server or billing.
- Automated browser tests do not replace a real-device backup and restore drill.
