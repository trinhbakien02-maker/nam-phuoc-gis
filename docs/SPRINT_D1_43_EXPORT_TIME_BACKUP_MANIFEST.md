# D1.43 — Export-Time Legacy Backup Integrity Manifest

## Objective
Address the D1.42 limitation by providing a reusable helper that generates SHA-256 manifests when a legacy JSON backup envelope is created, and verifies the envelope against those stored manifests later.

## Implementation
- `src/storage/legacy-backup-manifest.js`
  - `createLegacyBackupEnvelope(snapshot)` returns the existing project/schema/records/households/folders fields plus an optional `integrity_manifest` object.
  - The manifest records version, generation time, SHA-256 snapshot digest and SHA-256 thumbnail Data URL manifest.
  - `verifyLegacyBackupEnvelope(envelope)` checks snapshot and media against the embedded export-time manifests.
  - The verification report contains aggregate results only; no entity IDs, coordinates, notes, raw Data URLs or per-image digest entries.
- Existing schema labels remain `PHOTO-TO-GIS-1.5`; the legacy importer's existing fields are preserved. Older exports without a manifest are explicitly reported as `manifest_missing`.
- Automated tests use synthetic records and a synthetic image only.

## Security limitation
The embedded manifest detects accidental or later changes to data when the manifest itself remains unchanged. It is not a digital signature. An actor able to rewrite both the backup and its embedded manifest can recompute the hashes. Strong provenance requires signing the manifest or storing a trusted copy independently.

## Scope and boundaries
- This sprint adds a helper and tests only; it does not change the current `index.html` export button or import flow.
- No primary UI integration, localStorage write, migration, IndexedDB restore, deletion, overwrite, backend, server, cloud, billing or production deployment.
- Legacy JPEG thumbnail Data URLs are verified separately from IndexedDB Blob media assets.
- D1.42 remains the read-only verifier for comparing a current legacy source with a supplied backup.
- Physical iOS Safari and Android Chrome acceptance remain NOT RUN.
