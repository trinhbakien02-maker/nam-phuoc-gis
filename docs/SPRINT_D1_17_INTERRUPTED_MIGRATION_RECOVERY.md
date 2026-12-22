# Sprint D1.17 — Interrupted Migration Recovery

**Status:** recovery test added; CI pending.

## Scope
Verify the copy-only legacy-to-IndexedDB migration boundary under a browser reload and operator retry, using synthetic data only.

## Scenario
1. Seed the three legacy localStorage keys with synthetic record, household and folder data.
2. Run the copy-only migration and confirm it reports `copied`.
3. Reload the browser page to discard the current JavaScript runtime.
4. Re-read the same localStorage source and retry migration.
5. Confirm the migration marker returns `already_migrated`, the destination still contains exactly one copy of each entity, and read-back verification passes.
6. Confirm the source values are unchanged across the reload and retry.

## Safety boundary
- No automatic migration is wired into the primary application UI.
- No legacy key is deleted or rewritten.
- No real household data is used.
- This test covers a reload after a completed transaction and an idempotent retry. It does not simulate power loss during the browser's internal IndexedDB commit or guarantee hardware-level durability.
