# Sprint D1.25 — Privacy-Safe Operator Recovery Report

## Objective
Combine the existing read-only LocalStorage, IndexedDB and browser quota diagnostics into one operator-facing recovery report. This sprint adds classification and recommendations; it does not add automated recovery.

## Implementation
- `createOperatorRecoveryReport(options)` composes the existing `inspectStorageReadiness` and `inspectLegacyLocalStorageInventory` functions.
- Classifies the report as:
  - `blocked`: a critical storage/readability or legacy data integrity issue was detected.
  - `review_required`: a quota, secure-context, cryptographic API or legacy storage consideration needs operator review.
  - `ready_for_operator_review`: no diagnostic blocker was detected; this is not a fieldwork approval.
- Returns issue codes, aggregate inventory counts, quota indicators and operator recommendations.
- Declares privacy exclusions for record IDs, household IDs, names/notes, coordinates, image payloads and raw error messages.

## Tests
- Malformed synthetic legacy household JSON is classified as blocked.
- A sentinel private value in a synthetic record is not emitted in the report.
- Aggregate counts and thumbnail counts are reported without entity identifiers.
- LocalStorage values are compared before and after to prove the report is read-only.

## Safety boundaries
- All test content is synthetic.
- No record content, household identity, GPS coordinate or image payload is included in the operator report.
- No writes, repairs, deletes, migrations, sync attempts, cache eviction or restore operations occur.
- Browser quota values are estimates and may be unavailable or vary by browser/device.
- A `ready_for_operator_review` status does not mean data has been backed up or successfully restored.
- No server, backend provider, cloud service or billing is enabled.

## Acceptance criteria
1. Existing diagnostics remain the source of technical observations.
2. The operator report contains aggregate counts and issue codes only.
3. Malformed legacy data produces a blocked status.
4. The report leaves source storage unchanged.
5. The report never claims automatic recovery or guaranteed storage capacity.

## Next gate
Run CI for the complete branch and inspect failures before advancing. Keep the local-first storage architecture and preserve all existing data safety gates.
