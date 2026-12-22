# Sprint D1.12 — Repeated Backup and Restore Cycles

**Status:** synthetic three-cycle test added; CI pending.

## Coverage
- Run three sequential cycles against a disposable browser IndexedDB database.
- Each cycle writes a distinct synthetic GIS snapshot through the IndexedDB adapter.
- Export the snapshot and calculate SHA-256 snapshot and image manifests.
- Delete the disposable database, restore through the empty-target-only portable restore path, and verify the restored snapshot.
- Verify selected GPS, thumbnail bytes, survey fields, household risk review, priority score and folder identity after each cycle.

## Limits
- Uses synthetic data and a browser test profile only.
- Does not prove physical-device durability, browser-process restart, storage eviction resistance or recovery from hardware failure.
- Does not change the primary app storage mode or migrate real localStorage data.
- No backend, cloud, server or paid service is involved.
