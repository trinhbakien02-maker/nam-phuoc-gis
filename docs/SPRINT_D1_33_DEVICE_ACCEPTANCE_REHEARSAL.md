# Sprint D1.33 — Device Acceptance Rehearsal (Synthetic Data)

## Objective
Prepare a repeatable, evidence-led rehearsal for iOS Safari and Android Chrome using synthetic records and generated test media. This sprint separates browser automation evidence from physical-device evidence. It does not claim that a real iPhone or Android device has been tested.

## Baseline reviewed
- D1.28 defines the physical-device matrix RD-01 through RD-10.
- D1.27 runs a synthetic combined-backup restore in two separate Playwright browser contexts, verifies project fields and Blob media bytes, rejects a second restore into a populated target, and rejects a tampered project backup before target writes.
- D1.32 establishes NO-GO for real-device migration until device, backup, restore, data-dictionary and operator-approval gates are evidenced.
- The current GitHub Actions workflow installs Chromium. A passing Chromium Playwright run is not evidence of iOS Safari or Android Chrome behavior.

## Rehearsal scope
The rehearsal uses only:
- Synthetic household identifiers and names.
- Synthetic coordinates clearly marked as test coordinates.
- Synthetic flood/access values.
- Generated test image bytes and non-identifying thumbnails.
- A dedicated non-production test origin and the exact feature-branch commit under test.

Never use live household records, resident names, addresses, field photographs, personal notes, real GPS readings or production browser profiles.

## Browser automation rehearsal (repeatable CI evidence)
| ID | Test | Required result | Evidence type |
|---|---|---|---|
| AR-01 | Build synthetic project + media backup in source context | Both backup manifests are valid | Playwright browser automation |
| AR-02 | Restore into a separate fresh context | Snapshot and Blob media verify; representative fields survive | Playwright browser automation |
| AR-03 | Repeat restore into the populated target | Restore refuses with target-not-empty; existing target unchanged | Playwright browser automation |
| AR-04 | Tamper with project data after export | Preflight rejects before target writes | Playwright browser automation |
| AR-05 | Verify source context and target context are isolated | Source data is not implicitly reused by the target | Playwright browser automation |

The existing D1.27 test file covers AR-01 through AR-04. D1.33 adds AR-05 in `tests/e2e/fresh-device-restore.spec.mjs`: it verifies the source and target contexts both begin empty, restores only into the target, and confirms the source remains unchanged.

## Physical-device execution matrix
Execute D1.28 RD-01 through RD-10 separately on:
- iOS Safari on a physical iPhone/iPad.
- Android Chrome on a physical Android phone/tablet.

At minimum, record these fields for every test:
- Test ID.
- Result: PASS / FAIL / BLOCKED / NOT RUN.
- Device model and OS version.
- Browser name and version.
- App commit SHA and test-origin identifier (do not include secrets or tokens).
- Network condition.
- Permission state where applicable.
- Synthetic fixture label.
- Operator observation and defect reference, if any.

A test marked BLOCKED or NOT RUN is not a pass. Evidence applies only to the exact device, OS, browser and commit tested.

## Backup and recovery rehearsal
1. Create a synthetic project snapshot and synthetic media asset.
2. Export the project backup and media backup separately.
3. Verify both manifests and record the synthetic fixture label.
4. Open a clean browser profile/device and confirm the IndexedDB target is empty.
5. Restore the combined backup only through the explicit operator flow.
6. Verify record, household, folder, thumbnail and media integrity.
7. Attempt a second restore and confirm refusal without changing the restored target.
8. Tamper with a separate copy of the backup and confirm preflight rejection.
9. Preserve the source profile and both backup files until the test report is reviewed.

Do not use destructive browser-storage clearing on a profile that may contain field data.

## Acceptance criteria
- CI: AR-01 through AR-04 are covered by D1.27; AR-05 has been added in D1.33 and awaits CI verification.
- Physical device: D1.28 RD-01 through RD-10 are individually recorded for each platform; unsupported cases are marked BLOCKED with reason.
- Recovery: clean-profile restore, second-restore refusal and tampered-backup rejection pass on each platform being accepted.
- No silent overwrite, source deletion, data loss, integrity mismatch or privacy exposure.
- Any data-integrity or privacy failure results in NO-GO and a documented defect.
- The report distinguishes Chromium CI results from physical Safari/Chrome results.

## Current execution status
- D1.27 synthetic fresh-context restore: automated CI evidence exists.
- D1.28 physical-device protocol: authored, execution NOT RUN.
- D1.33 physical-device rehearsal: NOT RUN.
- D1.33 AR-05 source/target isolation test: committed; CI verification pending.
- iOS Safari acceptance: NOT RUN.
- Android Chrome acceptance: NOT RUN.
- Production household data involved: NO.
- Primary app storage cutover: NOT AUTHORIZED.
- Backend/server/cloud/billing: NOT enabled.

## Decision
**NO-GO for field deployment and real-data migration.** D1.33 prepares the rehearsal procedure only. The next implementation task is to add explicit source/target isolation coverage (AR-05) and then run the physical matrix with supervised synthetic fixtures when devices are available.
