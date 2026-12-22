# Sprint D1.10 — IndexedDB Recovery and Reload Tests

**Status:** synthetic recovery tests added; CI pending. No primary UI integration.

## Coverage
- Seed an existing IndexedDB snapshot, then attempt a replacement containing a function value that cannot be structured-cloned.
- Assert the failed IndexedDB transaction leaves the original records, households, folders and thumbnail unchanged.
- Write a synthetic GIS snapshot, reload the page, reopen IndexedDB and verify GPS, thumbnail, survey, risk-review, priority-assessment and folder values remain intact.\n- Open two same-origin tabs, write in one tab and verify the second tab reads the same IndexedDB snapshot.

## Limits
- A page reload verifies persistence across reloads in the same browser context/profile. It is not a full browser-process restart test or cross-device test.
- Tests use synthetic records only.
- No localStorage migration, production UI wiring, backend, server or cloud service is enabled.
- Browser storage eviction, device loss, private browsing behavior and real-device quota exhaustion are not proven by these tests.
