# Sprint D1.23 — Interrupted Write and Cross-Tab Recovery

**Status:** synthetic regression test added; CI pending.

## Objective
Verify that an interrupted IndexedDB replacement transaction does not leave a partially cleared or partially written snapshot, and that the committed snapshot remains readable from another tab.

## Test sequence
1. Write a baseline synthetic snapshot through the IndexedDB adapter and require `saved_verified`.
2. Open a read-write transaction over records, households and folders.
3. Queue clears and a partial replacement record, then explicitly abort the transaction to simulate interruption before commit.
4. Open a second browser tab on the same origin.
5. Read the database through the adapter, verify the original baseline is intact, and perform a read-back-verified write of the recovered snapshot.

## Acceptance criteria
- The interrupted transaction reports `aborted`.
- No partial replacement record survives.
- Baseline records, household risk metadata and folder labels remain unchanged.
- The second tab can read the committed baseline and the adapter verifies it after rewrite.

## Boundaries
All records are synthetic. This test exercises browser IndexedDB transaction rollback and same-origin cross-tab visibility. It does not simulate physical disk failure, browser process termination at every instruction boundary, multi-user server concurrency or backend synchronization. The primary UI storage mode remains unchanged.
