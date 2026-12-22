# Sprint D1.2 — Revalidation of project access before sync

## Scope
D1.2 adds a local-only authorization wrapper for the existing injected sync transport. It re-reads the mock session and project membership immediately before each individual push. If membership has been revoked, the wrapper denies that push and the existing sync engine records the item as failed for explicit operator review/requeue.

## Files
- `src/security/authorized-transport.js`: mock adapter; no network calls, token storage, identity provider, or backend.
- `tests/e2e/authorized-transport.spec.mjs`: synthetic-data browser regression tests.

## Verified behavior targeted by tests
1. Active membership permits the first mock push.
2. Membership revocation between two queued changes blocks the second push.
3. Revoked membership before sync blocks all pushes.
4. The sync engine retains failed local outbox rows; no local entity is deleted.

## Security boundary
This wrapper is test scaffolding only. Browser-side checks are not a security boundary: a production server must authenticate the caller and authorize each operation independently. D1 role definitions remain provisional and have not been approved as the project's formal role policy.

## Deferred
- Real identity provider and server-side authorization.
- Remote transport activation, server provisioning, cloud storage, and billing.
- Production account lifecycle and membership administration.
- Two-device server concurrency validation; current local conflict tests only validate the client conflict-handling contract.

## Data safety
All tests use synthetic records and do not read, upload, or modify household survey data, photographs, or GPS records.
