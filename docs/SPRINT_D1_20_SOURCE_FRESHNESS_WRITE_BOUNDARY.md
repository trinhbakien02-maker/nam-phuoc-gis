# Sprint D1.20 — Source Freshness at the Write Boundary

**Status:** implementation and synthetic regression test added; CI pending.

## Finding
The migration console already compared the selected backup with a fresh source preview immediately before calling the migration helper. However, the helper then awaited IndexedDB work before opening its write transaction. A different tab could update localStorage during that interval.

## Change
- `migrateLegacySnapshot(input, { validateSource })` accepts an optional synchronous source validator.
- The validator runs after IndexedDB is opened and again after the destination preflight, immediately before the readwrite transaction is created.
- If the live source no longer matches the preflight snapshot, the helper returns `source_changed` without writing.
- `migrateAndVerifySnapshot` propagates that status.
- Migration Console passes a validator that re-reads the three legacy localStorage keys and compares the complete snapshot with the selected backup source.

## Regression test
The test simulates a source mutation during the migration operation: the first freshness check passes; the second check changes a synthetic source record and detects the mismatch. It asserts:
- migration returns `source_changed`;
- the IndexedDB target remains empty;
- the changed source value remains present and is not overwritten.

## Safety and limits
- The source validator is synchronous and is called at the last application-controlled point before opening the IndexedDB write transaction.
- This does not create a cross-database atomic transaction between localStorage and IndexedDB, nor does it protect against arbitrary code changing storage after the transaction starts.
- No automatic migration is enabled in the primary app; no real household data is used.
