# Sprint D1.13 — Storage Adapter Compatibility

**Status:** implementation and synthetic compatibility tests added; CI pending.

## Findings
- Both adapters preserve the three-snapshot shape: records, households and folders.
- Both preserve nested record and household values, including GPS structures, embedded thumbnail data URLs, survey fields, risk review and priority assessment.
- IndexedDB enforces unique record IDs, household IDs and normalized folder names.
- The legacy adapter previously did not enforce those same uniqueness rules. It now rejects duplicate identities and case/whitespace-normalized duplicate folder names before writing, matching the IndexedDB adapter's validation policy.

## Tests
- Cross-adapter round trip: legacy localStorage adapter → IndexedDB adapter → legacy localStorage adapter.
- Compare canonical snapshot content and entity identities in both directions.
- Verify GPS, thumbnail, survey, risk-review, priority-assessment and folder values.
- Verify duplicate record IDs, household IDs and normalized folder names are rejected by the legacy adapter.

## Safety boundary
- Tests use in-memory localStorage-compatible objects and synthetic IndexedDB data in an isolated browser test profile.
- No real browser localStorage is read or rewritten by these tests.
- No primary UI storage-mode switch, live migration, backend, server, cloud or paid service is activated.
- The adapters cover the three snapshot stores only; IndexedDB `outbox` and `media_assets` are outside this compatibility contract.
