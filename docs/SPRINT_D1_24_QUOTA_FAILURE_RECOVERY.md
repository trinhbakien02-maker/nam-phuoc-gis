# Sprint D1.24 — Recovery After Storage Quota Failure

## Objective
Verify that a failed IndexedDB snapshot replacement caused by a synthetic `QuotaExceededError` does not damage the previously committed snapshot, including after reload and access from another same-origin tab.

## Test coverage
- Seed a known-good synthetic baseline snapshot through the IndexedDB snapshot adapter.
- Inject a synchronous `QuotaExceededError` at the IndexedDB request-queue boundary for a replacement record.
- Confirm the adapter rejects the replacement operation with the original error name.
- Reload the page and read the database from a second same-origin tab.
- Verify that the complete baseline records, household review metadata, embedded thumbnail and folder remain unchanged.

## Safety boundaries
- All test identifiers and payloads are synthetic.
- The test does not fill the browser's real storage quota and does not claim to simulate physical disk exhaustion. It injects the browser error at the object-store API boundary to exercise transaction-abort behavior.
- No automatic retry, data deletion, cache eviction, migration, repair or overwrite is performed.
- No production data is read or changed.
- This test does not establish a guaranteed storage capacity or eliminate browser/device-specific quota behavior.

## Acceptance criteria
1. The injected failure is observed as `QuotaExceededError`.
2. The failed replacement does not leave partial records, households or folders.
3. The previously committed baseline is readable after reload from another tab.
4. Existing storage adapter behavior remains unchanged outside the test.

## Next gate
Run the full CI workflow on this commit and inspect both browser regression and database schema jobs. Keep the application local-first; no server, backend provider, cloud resource or billing activation is part of this sprint.
