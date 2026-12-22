# D1.36 — Abrupt-close recovery and privacy-safe outbox status

## Goal
Verify that locally committed work remains recoverable after a field tab is closed abruptly, and provide an aggregate-only status report that distinguishes queued work from work needing operator attention.

## Implementation
- `src/storage/offline-recovery-status.js` derives a read-only status from the existing IndexedDB outbox.
- States: `clear` (no outstanding work), `waiting` (pending changes only), and `attention_required` (failed or conflict changes exist).
- The report includes aggregate counts, oldest pending timestamp/age, and latest update time.
- The report deliberately excludes entity identifiers, payloads, coordinates, media, and error details.
- E2E tests use synthetic household and record values only.

## Acceptance checks
1. Save a synthetic household and its outbox item atomically.
2. Close the tab, open a new tab in the same browser context, and verify the household and pending outbox item remain available.
3. Verify the aggregate report identifies the queue as waiting.
4. Verify pending, failed, and conflict states are counted distinctly and require attention only for failed/conflict items.
5. Verify serialized diagnostics contain no synthetic entity identifiers, notes, payloads, or error strings.

## Boundaries
- This is a read-only reporting helper; it does not retry, sync, delete, resolve, or mutate queued changes.
- It does not connect the helper to the primary application UI.
- No real household data, photographs, or personal information are used.
- No backend, server, cloud, billing, production migration, deployment, or main-branch change.
- iOS Safari and Android Chrome physical-device acceptance remains a separate required gate.

## Verification status
Pending GitHub Actions for the commit containing this sprint. Do not treat this test suite as physical-device acceptance.
