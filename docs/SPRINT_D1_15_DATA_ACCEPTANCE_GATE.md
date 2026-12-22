# Sprint D1.15 — Read-only Data Acceptance Gate

**Status:** implementation and synthetic tests added; CI pending.

## Classification
- **blocked:** invalid collection shape, missing identity, duplicate record/household IDs, or invalid/duplicate folder identity.
- **review_required:** incomplete GPS, unresolved household reference, or thumbnail format/payload requiring manual review.
- **ready_for_operator_confirmation:** no structural errors or review items. This is not an automatic migration approval.

## Safety behavior
- Read-only inspection; no storage writes, cleanup, GPS inference, household creation or field normalization.
- Unknown extension fields remain untouched.
- The report separates structural errors from records that need human review.
- The gate is not wired to the primary UI and does not initiate a migration.
- A clean result still requires explicit operator confirmation and verified backup before any future migration.

## Tests
- Clean synthetic snapshot classified for operator confirmation.
- Incomplete GPS, unresolved household reference and empty thumbnail payload classified for review.
- Duplicate record IDs, household IDs and normalized folder names blocked.
- Invalid collection shape blocked.
- Input object remains unchanged.
