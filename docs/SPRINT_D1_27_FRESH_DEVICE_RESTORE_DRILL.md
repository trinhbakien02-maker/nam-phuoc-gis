# Sprint D1.27 — Synthetic Fresh-Device Restore Drill

## Objective
Exercise a portable combined project + Blob-media backup across two isolated browser contexts, representing a separate clean browser profile/device without using real household data.

## Coverage
- Build a synthetic project snapshot and Blob-media backup in a source browser context.
- Transfer the serialized bundle through the Playwright test boundary into a separate target browser context on the same test origin.
- Restore into the target context's empty IndexedDB using the existing combined restore workflow.
- Verify snapshot contents, household extension-field preservation, folder data, Blob metadata and image bytes.
- Repeat restore against the now-populated target and verify it is refused as non-empty without overwriting.
- Tamper with a project household field after export and verify preflight rejects the bundle before any target write.

## Safety boundaries
- All identifiers, survey values, household fields and image bytes are synthetic fixtures.
- The test uses isolated browser contexts and the local static test server.
- No localStorage production records, real photos, real GPS points, network backend, cloud service or server provisioning are involved.
- This is an automated browser-context drill, not a field-device acceptance test and not proof of iOS Safari/Android Chrome behavior.
- It does not merge PR #1 or deploy the application.

## Acceptance criteria
1. Valid bundle returns `restored_verified` and verifies both snapshot and media assets.
2. Restored synthetic domain values and exact media bytes match the source fixture.
3. A second restore returns `target_not_empty` and leaves the first restored copy intact.
4. A tampered project backup returns `bundle_invalid`, marks `target_untouched: true`, and leaves the fresh target empty.

## Next gate
Run the full Playwright and PostgreSQL/PostGIS CI workflow. Fix any failures before beginning the next sprint. Real-device acceptance remains a separate later gate.
