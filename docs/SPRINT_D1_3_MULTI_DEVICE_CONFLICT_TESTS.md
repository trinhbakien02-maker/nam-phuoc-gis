# Sprint D1.3 — Multi-device conflict and interrupted sync tests

## Scope
D1.3 validates client-side conflict handling with two isolated browser contexts and synthetic data, then validates partial progress when a transport is interrupted during a batch.

## Tests
- Two independent browser contexts represent two devices. Each starts from the same synthetic entity baseline and edits from base revision 1. Device A receives accepted acknowledgements; device B receives an explicit remote conflict. The test verifies device B retains its local entity and stores the remote snapshot for human resolution.
- An interrupted three-change batch verifies that an acknowledged change stays synced, the in-flight failure is marked failed, and the not-yet-attempted change remains pending.

## Limits
These tests simulate a server response through an injected in-memory transport. They do not prove real network concurrency control, server transaction isolation, or cross-device delivery. Production must implement atomic revision checks and idempotency enforcement server-side.

## Data safety
All entities, device IDs, and payloads are synthetic. No household survey records, photographs, or GPS data are accessed or uploaded.
