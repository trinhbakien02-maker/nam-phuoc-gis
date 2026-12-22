# Sprint D1.21 — Privacy-Safe Migration Acceptance Report

**Status:** report redaction and synthetic regression test added; CI pending.

## Existing verification
The migration acceptance report compares the expected and actual records, households and folders, and summarizes GPS, thumbnail, household linkage, risk review, priority assessment and coordinate-review history.

## Change
The report no longer emits arrays of missing, unexpected or changed entity IDs. It emits only:
- per-collection pass/fail;
- counts of missing, unexpected and changed entities;
- aggregate expected/actual counts;
- aggregate preservation metrics;
- non-reversible diagnostic fingerprints.

No household IDs, record IDs, names, notes, coordinates, image payloads or folder labels are included in the acceptance report.

## Regression test
A synthetic fixture contains sentinel values for record IDs, household IDs, household names, survey notes, risk-review notes and folder labels. The test introduces one changed survey field and verifies:
- report correctly fails;
- mismatch count is one;
- no sentinel value appears in the serialized report.

## Limits
The report remains an integrity summary, not a complete audit log. Detailed record-level investigation must happen locally in a separately authorized workflow; this summary intentionally does not expose those values.
