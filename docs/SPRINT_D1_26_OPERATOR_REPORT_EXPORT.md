# Sprint D1.26 — Operator Recovery Report Export

## Objective
Provide a safe, human-readable and machine-readable export of the D1.25 operator recovery report. This is a local-only diagnostic artifact, not a backup of project records.

## Delivered
- JSON serializer with an explicit allowlist of aggregate diagnostic fields.
- Vietnamese plain-text summary for field coordinators and technical operators.
- Migration Console controls to generate a report and export JSON/TXT.
- Export buttons remain disabled until a fresh report has been generated.
- Downloaded artifacts are created locally in the browser; no network upload or server is involved.

## Privacy boundary
Exports contain only issue codes, severity labels, aggregate counts, storage readiness indicators, quota indicators and general recommendations. They do not contain record IDs, household IDs, names, notes, GPS coordinates, image payloads or raw browser error messages.

## Safety boundary
- Report generation and serialization are read-only.
- No localStorage or IndexedDB writes, migration, synchronization, deletion, restore or automatic cleanup.
- A generated diagnostic report is not a project-data backup.
- A status without blockers is not a fieldwork authorization and does not prove a successful restore.
- No backend, cloud provider, server or billing is enabled.

## Acceptance tests
1. JSON parses and preserves the explicit privacy flags.
2. TXT summary contains the Vietnamese headings and operator recommendations.
3. Sentinel record/household identifiers and private notes never appear in either export.
4. Invalid/untrusted report objects are rejected.
5. Existing browser regression suite and PostgreSQL/PostGIS schema workflow pass.

## Operator use
Open Migration Console → section “Operator Recovery Report” → “Tạo báo cáo”. Review the status and recommendations, then export JSON or TXT. If source data integrity is blocked, stop and preserve the original device data; do not use this report as permission to migrate or restore.
