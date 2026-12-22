# Sprint D1.30 — Primary App Storage Integration Bridge

## Objective
Add an explicit, testable bridge between the primary application's legacy LocalStorage adapter and the opt-in IndexedDB snapshot adapter. Preserve LocalStorage as the default. This sprint establishes the boundary and safe parity inspection; it does not switch the active Photo-to-GIS UI or migrate any existing browser data.

## Delivered
- `src/storage/primary-app-storage-bridge.js`
  - `createPrimaryAppStorageBridge()` selects the injected legacy adapter by default.
  - IndexedDB can be selected only by explicitly passing mode `indexeddb`.
  - Reads and writes are delegated to exactly one selected adapter.
  - No implicit fallback, migration, merge, dual-write or source deletion.
  - `inspectPrimaryAppStorageParity()` reads both adapters independently and returns aggregate counts, readability flags and an equality result.
  - The parity report excludes record/household contents, identifiers, notes, GPS and image data.
  - Report flags declare read-only behavior and no migration/write activity.
- `tests/e2e/primary-app-storage-bridge.spec.mjs`
  - default legacy selection;
  - explicit IndexedDB selection;
  - parity inspection with synthetic data and privacy sentinel;
  - unreadable adapter handling without raw error disclosure.

## Important integration boundary
The primary `index.html` Photo-to-GIS workflow remains LocalStorage-first and is not yet wired to this bridge. This is intentional: D1.30 creates a tested seam without changing the active app persistence path. Do not describe the primary UI as IndexedDB-integrated after this sprint.

## Data safety
- Tests use synthetic fixtures only.
- No production browser storage is read or changed by the new module unless an operator explicitly injects adapters and calls it.
- No automatic migration or dual-write.
- No localStorage cleanup or deletion.
- No real household data, photographs or GPS coordinates are uploaded.
- No backend, cloud, server or billing is enabled.
- No merge, production deployment or change to `main`.

## Acceptance
1. Default bridge selects only legacy LocalStorage adapter.
2. IndexedDB adapter is used only when explicitly selected.
3. Parity inspection performs reads only and returns aggregate counts.
4. Entity values and raw adapter errors are not present in the report.
5. Existing regression suite and PostgreSQL/PostGIS schema workflow pass.

## Remaining work
D1.31 must establish synthetic full-workflow parity and decide how to integrate the bridge into the primary UI without changing the default engine. D1.32 must define explicit operator preflight, backup verification and reversible opt-in migration. Real-device acceptance remains a separate gate.
