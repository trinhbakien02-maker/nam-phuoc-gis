# Sprint D1.31 — Synthetic Domain Parity Across Storage Adapters

## Objective
Verify that the legacy LocalStorage adapter and the opt-in IndexedDB snapshot adapter preserve the same representative NAM PHUOC 2027 domain snapshot. Tests use synthetic values only and do not alter the active primary-app storage engine.

## Coverage
- Write one synthetic snapshot independently through the legacy adapter and IndexedDB adapter.
- Read both snapshots back through the storage bridge.
- Run the read-only aggregate parity inspector and require exact content parity.
- Verify representative fields across:
  - record identity, folder and household association;
  - EXIF GPS and device GPS metadata;
  - coordinate review history and selected coordinates;
  - flood survey depth, water source and road passability;
  - embedded thumbnail data URL;
  - household risk review metadata;
  - APMS-07 draft priority assessment metadata;
  - nested future-schema extension fields;
  - null, false and zero values.
- Deliberately diverge one synthetic field and verify the parity report returns `equal: false`.
- Verify aggregate parity reports do not disclose record IDs, household IDs, notes or GPS values.

## Safety boundary
- All test identifiers, names, notes, coordinates and survey observations are synthetic.
- No live Photo-to-GIS app data is read or migrated.
- No automatic migration, merge, dual-write or localStorage deletion.
- The active primary UI remains LocalStorage-first.
- No backend, cloud, server, sync endpoint or billing is enabled.
- No PR merge or production deployment.

## Acceptance criteria
1. Both adapters round-trip the synthetic snapshot without losing the tested fields.
2. The parity report returns `equal: true` for equivalent snapshots.
3. The parity report returns `equal: false` for a deliberately changed synthetic field.
4. The report remains aggregate-only and read-only.
5. Existing Playwright browser regression suite and PostgreSQL/PostGIS schema workflow pass.

## Limitations
This validates adapter-level snapshot parity. It does not prove that the primary UI has been integrated with IndexedDB, that media Blob storage is active in the primary photo workflow, that storage quotas are unlimited, or that physical-device behavior has been accepted.

## Next gate
Only after parity CI passes should the next sprint design a guarded integration seam for the primary app UI. Keep the legacy adapter as the active default until explicit backup, preflight, rollback and physical-device gates are separately satisfied.
