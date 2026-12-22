# Sprint D1.14 — Edge-Case Data Preservation

**Status:** synthetic preservation test added; CI pending.

## Purpose
Check that storage adapters preserve unusual but structurally valid field values rather than silently repairing, dropping or normalizing them during a snapshot round trip.

## Synthetic edge cases
- Partial EXIF and selected-GPS objects.
- Null device GPS and null survey values.
- A record whose household reference is not present in the snapshot.
- Empty image data URL string and unknown future extension fields.
- Nested custom survey values and extension flags.

## Expected behavior
- Preserve the exact source snapshot through legacy localStorage → IndexedDB → legacy localStorage.
- Do not invent missing GPS coordinates.
- Do not create a household to satisfy a dangling reference.
- Do not discard unknown extension fields.
- Do not interpret this preservation test as approval of the source data; data-quality review remains a separate step.

## Scope and limitations
- Synthetic browser test only; no real household data is read or changed.
- This test does not declare incomplete GPS, dangling household references or empty image payloads acceptable for fieldwork. It only verifies lossless storage behavior pending explicit validation rules.
- No primary UI storage-mode change, real-data migration, backend, server or cloud provisioning.
