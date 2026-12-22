# D1.45 — Backup Export/Import Round-Trip Verification

## Objective
Verify that an export envelope carrying the D1.43 integrity manifest survives JSON serialization and parsing, and remains verifiable after the download-style round trip.

## Automated coverage
- Create a synthetic backup envelope with snapshot and thumbnail SHA-256 manifests.
- Serialize it to JSON and parse it as if read back from a downloaded file.
- Verify snapshot and thumbnail manifests after parsing.
- Assert project/schema labels and optional manifest remain unchanged.
- Assert the primary app importer still consumes the original top-level records and households arrays, and the Export button uses the manifest helper.

## Scope
This is a browser regression test of the envelope serialization contract. It does not automate a real operating-system file picker/download, nor does it constitute iOS Safari or Android Chrome physical-device acceptance.

## Safety
Synthetic records and a synthetic thumbnail only. No actual household data is read, uploaded, rewritten, migrated, restored, deleted or overwritten. No backend, server, cloud, billing or production deployment.
