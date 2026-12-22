# Sprint D1.7 — Explicit storage adapter boundary

**Status:** adapter-selection boundary and synthetic tests added; primary UI remains on legacy localStorage.

## Scope and safety

- Adds a side-effect-free selector for two named modes: `legacy-localstorage` and `indexeddb`.
- Defaults selection to the injected legacy adapter.
- Requires the caller to inject a complete adapter implementing `readSnapshot()` and `writeSnapshot()`.
- Does not open IndexedDB, access localStorage, migrate records, move media, or alter the primary UI.
- Explicit IndexedDB selection fails closed if the IndexedDB adapter is absent. It never silently falls back to localStorage.
- The IndexedDB repository currently supports record/household operations, not a complete primary-app snapshot adapter for records, households, folders and media. It is therefore not wired here as a production adapter.

## Files

- `src/storage/storage-adapter.js`
- `tests/e2e/storage-adapter.spec.mjs`

## Verification boundary

Synthetic tests verify default legacy selection, explicit IndexedDB selection, and fail-closed behavior when an adapter is missing. They do not prove parity of the live UI or authorize changing its storage engine.

## Next acceptance gates

1. Implement a legacy adapter around the exact existing localStorage keys and preserve current serialization semantics.
2. Implement a complete IndexedDB snapshot adapter, including folders and media references.
3. Add field-level parity tests for record fields, household assessments, GPS variants, review history, thumbnails and media bytes.
4. Add explicit preflight, backup and rollback before any real-data copy.
5. Keep legacy localStorage as default until device/browser restart, offline, export/restore and rollback tests pass.
