# D1.44 — Primary Export Manifest Integration

## Change
The primary app's existing Export button now dynamically imports `createLegacyBackupEnvelope()` and attempts to attach an export-time SHA-256 snapshot and legacy-thumbnail manifest.

## Backward compatibility
- Project and schema labels remain unchanged: `NAM PHUOC 2027` and `PHOTO-TO-GIS-1.5`.
- The existing `records`, `households`, and `folders` fields remain at the top level.
- The existing importer continues reading `records` and `households`; it ignores optional `integrity_manifest` metadata.
- If Web Crypto, thumbnail decoding, or manifest creation is unavailable, the export falls back to the previous JSON envelope and displays an explicit warning that no export-time manifest was added. Export is not silently blocked.

## Safety
- Export reads current in-memory app data and creates a download; it does not rewrite localStorage or IndexedDB.
- No upload, cloud, backend, server, billing, automatic migration, restore, deletion, or overwrite.
- SHA-256 embedded in the same file is an integrity check, not a digital signature or provenance proof against an actor who can rewrite both data and manifest.
- Automated regression checks confirm the export helper call, explicit legacy fallback warning, and unchanged importer field contract.
- Physical iOS Safari and Android Chrome acceptance remain NOT RUN.
