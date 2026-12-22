# Sprint D1.22 — Domain Data Preservation Verification

**Status:** synthetic regression test added; CI pending.

## Objective
Verify that the explicit IndexedDB snapshot adapter preserves complete nested project-domain payloads, not merely entity counts or top-level identifiers.

## Synthetic coverage
The new Playwright regression test writes and reads a synthetic snapshot containing:
- EXIF GPS, device GPS and operator-selected GPS with metadata;
- coordinate review history and prior/selected coordinates;
- flood survey depth and history;
- water source and seasonal access attributes;
- road access and flood passability;
- nested custom/future-schema fields;
- embedded thumbnail data URL;
- unknown extension fields and null/zero/false values;
- household risk review and priority assessment;
- APMS extension and approval metadata.

## Acceptance criteria
- Adapter write returns `saved_verified`.
- Full snapshot comparison returns `ok: true`.
- Selected nested values and history lengths remain unchanged after read-back.
- No normalization, enrichment, inferred GPS or schema rewrite is performed by this test.

## Safety boundary
All fixtures are synthetic. This test does not run migration against actual household data, change the primary app storage selector, activate a backend, upload media or provision infrastructure. It verifies adapter behavior only; it does not establish that the main application UI has switched to IndexedDB.
