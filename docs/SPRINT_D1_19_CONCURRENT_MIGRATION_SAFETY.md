# Sprint D1.19 — Concurrent Migration Safety

**Status:** implementation and synthetic concurrency tests added; CI pending.

## Finding
The copy-only migration performed an empty-target read before opening its write transaction. Two tabs could both observe an empty destination and then race to add the same migration marker. The database primary key prevents two markers, but the losing caller previously surfaced a low-level transaction error instead of a meaningful idempotent result or source conflict.

## Change
After a failed migration write transaction, the migration now re-reads the marker:
- matching fingerprint → `already_migrated`;
- different fingerprint → `conflict`;
- no marker → rethrow the original error (for example quota or clone failure).

The original transaction remains atomic; no source localStorage key is deleted or modified.

## Tests
- Two simultaneous requests with the same synthetic source: one `copied`, one `already_migrated`, exactly one destination snapshot.
- Two simultaneous requests with different synthetic sources: one `copied`, one `conflict`, exactly one source snapshot retained.

## Limits
These tests exercise two concurrent calls in one browser runtime against IndexedDB. They do not prove cross-device synchronization or server-side concurrency behavior. The migration remains unconnected to the primary UI and no real household data is used.
