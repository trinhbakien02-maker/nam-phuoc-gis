# Sprint D1.32 — Guarded Migration Release Gate

## Objective
Consolidate the verified migration safeguards into an explicit operator release gate. This sprint is an audit and decision document only. It does not activate IndexedDB for the primary Photo-to-GIS UI, execute migration on field data, or authorize deployment.

## Verified controls already present on the development branch
1. The primary application remains LocalStorage-first. The D1.30 bridge selects the legacy adapter by default; IndexedDB requires explicit selection.
2. The migration console reads the three legacy keys and reports structural issues, duplicate identities, record/GPS/thumbnail counts and approximate storage use.
3. Backup export is disabled when the source preflight reports invalid or duplicate data.
4. Migration requires reselecting a backup file and comparing it with the current source snapshot.
5. The operator must explicitly confirm the selected backup before the copy action is enabled.
6. The migration path revalidates source freshness at the write boundary and refuses when the source changed after preflight.
7. Migration is copy-only: source LocalStorage is not deleted. The destination is verified after writing.
8. Portable restore validates snapshot and media integrity manifests. Restore to IndexedDB is refused when the target is not empty or a restore/migration marker exists.
9. Combined restore preflight verifies snapshot integrity, legacy thumbnails, Blob media checksums and record-to-media links before writes.
10. Existing Playwright coverage exercises invalid/duplicate source data, backup mismatch, operator confirmation, refresh invalidation, source freshness, tampered backup rejection, empty-target restore and combined restore linkage.
11. D1.31 synthetic domain parity passed CI on commit `02eea471f62d60efb84690e890a670a85d426b5d`.

## Release gate — all conditions required before any real-device migration
| Gate | Required evidence | Current status |
|---|---|---|
| Source integrity | No malformed arrays, invalid IDs or duplicate identities on each field device | NOT RUN on real field devices |
| Portable project backup | Exported file reselected and SHA-256 snapshot/media manifests verified | Automated synthetic tests PASS; operator rehearsal NOT RUN |
| Media backup | Separate Blob media backup verified and linked to project records | Automated synthetic tests PASS; real field media rehearsal NOT RUN |
| Source freshness | Revalidation at the actual write boundary | Automated regression PASS |
| Destination safety | IndexedDB empty and no migration/restore marker before write | Automated regression PASS |
| Post-copy verification | Snapshot and media checksums verified after write | Automated regression PASS |
| Recovery rehearsal | Restore both project and media backup on a clean browser profile/device | Synthetic browser-context tests only; physical device NOT RUN |
| Device acceptance | iOS Safari and Android Chrome acceptance protocol completed | NOT RUN |
| Data dictionary | Export compatibility confirmed against real field-device data | NOT RUN |
| Operational approval | Named operator confirms backup custody, device readiness and change window | NOT APPROVED |
| Primary UI integration | Separate reviewed change with explicit opt-in and rollback/recovery plan | NOT ACTIVATED |

## Non-negotiable safety boundaries
- Keep the primary application on LocalStorage until every release gate above is evidenced and separately approved.
- Never run migration against live household records as part of CI or synthetic browser tests.
- Never delete, overwrite or silently clear the LocalStorage source.
- Never merge this draft PR or deploy the development branch to production as a side effect of this sprint.
- No backend, cloud, sync endpoint, server, credentials or billing is required or enabled.
- Do not upload household records, photographs, names, notes or GPS to GitHub or public issue trackers.
- Treat backup files as sensitive personal data; store them only in an approved, access-controlled location.

## Operator procedure when the release gate is eventually approved
1. Stop field editing on the device and record the device/browser/app version in the controlled field log.
2. Run source preflight. Resolve every invalid or duplicate identity before proceeding.
3. Export the project backup and the media backup separately.
4. Reselect both backup files and verify their integrity reports. Keep protected copies outside the browser profile.
5. Confirm the IndexedDB destination is empty and no restore/migration marker exists.
6. Obtain explicit operator approval for that device and that migration window.
7. Run the copy-only migration; do not remove the LocalStorage source.
8. Verify record, household, folder, thumbnail and media counts plus integrity checks.
9. Reopen the app and complete the device acceptance checklist before any field work resumes.
10. If any verification fails, stop. Preserve source and destination, retain both backup files and escalate for manual recovery. Do not attempt ad-hoc cleanup.

## D1.32 acceptance
- The release gate distinguishes automated synthetic evidence from real-device evidence.
- Every incomplete real-world gate is explicitly marked NOT RUN or NOT APPROVED.
- No source data, destination data, primary UI behavior or production environment is changed.
- No migration, restore, merge, deployment or server provisioning is performed.

## Decision
**NO-GO for real-device migration and primary UI cutover.** Continue local-first development. The next safe work item is to close testable gaps in the migration console and prepare a controlled device acceptance rehearsal using synthetic data first. Physical-device acceptance and operational approval remain mandatory before real household data is involved.
