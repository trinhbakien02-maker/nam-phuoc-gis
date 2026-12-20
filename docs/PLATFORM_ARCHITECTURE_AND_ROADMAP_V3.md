# NAM PHUOC GIS Platform — Architecture & Technical Roadmap V3.0

**Status:** Approved direction / architecture baseline  
**Baseline:** Existing V2.1 application on `main`  
**Scope:** Reusable GIS platform; initial deployment for NAM PHUOC 2027  
**Initial users:** 1–5  
**Delivery strategy:** Incremental, module-based, offline-capable  
**Non-negotiable:** Preserve all existing V2.1 survey records and photos.

---

## 1. Product vision and operating principles

NAM PHUOC GIS is a reusable platform for field surveys, household/site records, geospatial evidence, flood-risk information, design coordination, and construction monitoring. NAM PHUOC 2027 is the first project workspace, not a hard-coded product boundary.

Principles:

1. Map-first, mobile-first, one-column workflow on phones.
2. One household/site = one stable profile and one canonical map pin; many survey events and photos may belong to that profile.
3. Keep raw evidence (original photo and original EXIF) separate from derived thumbnails and interpreted coordinates.
4. Offline-first field capture; synchronize when a connection is available.
5. Every edit is attributable and recoverable; deletion is soft-delete by default.
6. Project and organization boundaries are explicit, even while the first team has only 1–5 users.
7. No migration or destructive schema change without verified backup, validation, and rollback.

## 2. V2.1 baseline discovered in repository

Repository: `trinhbakien02-maker/nam-phuoc-gis`  
Entry point: `index.html`  
Deployment: GitHub Pages via `.github/workflows/pages.yml`  
Current client libraries: Leaflet 1.9.4 and exifr  
Current persistence: browser `localStorage`:
- `np27_gis_v12` — JSON array of survey records
- `np27_gis_v12_folders` — JSON array of photo-folder names

Current JSON export includes:
- `project: "NAM PHUOC 2027"`
- `schema: "PHOTO-TO-GIS-1.3"`
- `folders`
- `records`

Existing record fields observed in the V2.1 code include:
`id`, `surveyGroup`, `kind`, `house`, `houseName`, `folder`, `notes`, `lat`, `lon`, `exif`, `device`, `accuracy`, `delta_m`, `source`, `review`, `created`, `filename`, `thumb`, `matchedByLocation`, plus edit/replacement timestamps where applicable.

The `thumb` field currently stores a data URL generated from the image. Some exports may therefore be large. Treat all existing fields and legacy JSON as source data; do not assume every record has every field.

### Known limitations to resolve

- localStorage is per browser/device and has a limited quota.
- Image thumbnails are embedded in JSON records; original files are not managed as a durable media library.
- There is no shared server database or multi-device synchronization.
- The current app is a single-page HTML application, so platform modules and automated tests need to be introduced carefully.
- GPS, EXIF, and location-based matching need provenance and a human review path; proximity alone must never silently merge two households.

## 3. Target system architecture

### 3.1 Logical layers

**A. Client / PWA**
- Responsive mobile web app; map-first, single-column phone layout.
- Service worker and app manifest for installability and offline shell.
- IndexedDB for offline records, queued changes, and temporary photo blobs.
- Keep a compatibility reader for legacy localStorage keys during migration.
- Modules: Map, Field Survey, Household Profiles, Photo Library, Flood GIS, Design, Construction, Reports, Settings.

**B. Application API**
- Authenticated API for projects, households, survey events, media metadata, GIS features, and audit history.
- Server-side validation of coordinates, project membership, record ownership, and file metadata.
- Idempotent synchronization endpoints using stable client-generated UUIDs and change IDs.
- Do not expose service-role or database-admin credentials in browser code.

**C. Data layer**
- PostgreSQL + PostGIS as the system of record.
- Object storage for original images and generated thumbnails.
- Database stores media metadata and object keys, not large base64 images.
- Scheduled database backups and object-storage versioning/retention.

**D. GIS services**
- Leaflet remains the initial web map renderer.
- PostGIS spatial queries for proximity, bounding boxes, spatial joins, and flood overlays.
- GeoJSON import/export for field layers; later support GeoPackage/QGIS workflows.
- Basemaps are external services; provide attribution and avoid treating basemap tiles as project-owned data.

**E. Delivery / operations**
- GitHub repository remains source control and static frontend deployment.
- GitHub Actions performs lint, tests, build checks, and Pages deployment.
- Backend and database are deployed separately from GitHub Pages.
- Separate development/staging and production environments.

### 3.2 Recommended initial technology choices

| Layer | Recommended baseline | Notes |
|---|---|---|
| Frontend | Existing HTML/CSS/JS, modularized incrementally | Do not rewrite V2.1 wholesale |
| Map | Leaflet | Keep existing map behavior |
| Offline store | IndexedDB (Dexie or native wrapper) | Store records and photo blobs |
| API / Auth | Supabase Auth + PostgREST/Edge Functions, or equivalent managed backend | Choose one after cost/security review |
| Database | PostgreSQL + PostGIS | Canonical structured and spatial data |
| Media | S3-compatible object storage or Supabase Storage | Original photo + thumbnail |
| GIS exchange | GeoJSON first; GeoPackage/QGIS later | Preserve CRS metadata |
| Hosting | GitHub Pages frontend + managed backend | No secrets in static frontend |
| Monitoring | Error logging + sync status dashboard | Avoid collecting unnecessary personal data |

For a small initial team, a managed backend is preferable to operating a custom server. Keep database schema and API contracts portable to reduce vendor lock-in.

## 4. Core data model

Use UUID primary keys and explicit project scoping.

### Main entities

- `organizations`: owning organization or implementing partner.
- `projects`: project workspace; initial record is NAM PHUOC 2027.
- `users`, `project_memberships`: authenticated identities and project roles.
- `households`: canonical household/site profile and canonical map coordinate.
- `survey_events`: one survey activity at a point in time; survey group is General, Detailed, or Design.
- `survey_observations`: structured checklist answers and measured values.
- `media_assets`: original filename, storage key, thumbnail key, MIME type, size, checksum, capture time, EXIF metadata, GPS provenance.
- `folders` / `survey_media`: logical photo folders and many-to-many links between survey events and media.
- `gis_features`: non-household spatial objects such as flood marks, roads, evacuation routes, safe points, water-level observations, and public facilities.
- `flood_observations`: observed water level/depth, units, datum, observation time, method, source, confidence, and linked media.
- `construction_updates`: work stage, progress, inspection, issue, and completion data.
- `audit_logs`: append-only record of create/update/archive actions.
- `sync_changes`: client change IDs, server acknowledgements, and conflict metadata.

### Household identity and pin rules

1. A household has one stable `household_id` and one canonical pin.
2. Survey events and photos attach to the household; they do not create extra household pins.
3. Keep the existing visible household codes (e.g. NP-KS-001, NP-TC-001) as business identifiers, not database primary keys.
4. Enforce uniqueness of household code within a project.
5. A missing code or nearby coordinate is only a suggested match. Require user confirmation before merging.
6. Preserve both the original EXIF coordinate and the chosen operational coordinate, with source, accuracy, timestamp, and review status.

### Survey taxonomy

Top-level groups:
- Khảo sát chung
- Khảo sát chi tiết
- Khảo sát thiết kế

Each event stores its group, category, survey date, enumerator, notes, status, and optional structured observations. Keep the current V2.1 labels as valid legacy values during migration.

### Coordinate reference

- Store longitude/latitude as WGS84 (EPSG:4326) for GPS and web mapping.
- Store any surveyed elevation with explicit vertical datum, unit, method, and source.
- Do not mix VN-2000 projected coordinates with WGS84 fields; transform explicitly and record the source CRS and transformation metadata.

## 5. V2.1 data preservation and migration plan

### Phase 0 — Freeze and safeguard (before any backend migration)

1. Do not clear browser storage or remove legacy code.
2. On every device/browser containing V2.1 records, export JSON using the existing export function.
3. Save each export in at least two separate locations.
4. Record export date, device/browser, file size, record count, folder count, and a checksum where possible.
5. Keep an untouched copy of the original JSON. Never edit this backup.
6. Create a staging copy of the repository and a staging database.

Important: GitHub Pages does not contain the user's localStorage records. A repository backup alone does not back up field data. Each device with local records must be exported separately.

### Phase 1 — Build a compatibility importer

- Accept current `PHOTO-TO-GIS-1.3` exports and legacy array-only JSON.
- Preserve every original record and unknown field in a `legacy_payload` JSON column.
- Map known fields into normalized columns without discarding the original values.
- Preserve record IDs where valid; otherwise create a stable migration mapping table.
- Keep `thumb` data URLs intact in the migration staging area until the media upload and checksum are verified.
- Import folders and retain folder names exactly.
- Make the importer idempotent: importing the same backup twice must not duplicate records.

### Phase 2 — Validate before cutover

Compare source and destination:
- Total record count.
- Unique record IDs and duplicate IDs.
- Folder count and exact folder names.
- Records with and without coordinates.
- GPS source, EXIF values, review flags, and timestamps.
- Image count, image readability, and checksums for uploaded originals.
- Household grouping and canonical pin count.

Require a signed-off migration report and zero unexplained record loss before production cutover.

### Phase 3 — Dual-read / controlled cutover

- Initially read legacy localStorage and the new database in parallel for comparison.
- New writes go to the backend only after authentication, upload, and sync tests pass.
- Keep a read-only legacy export/restore path.
- Do not delete `np27_gis_v12` or `np27_gis_v12_folders` until the user explicitly approves after successful verification.
- Maintain a documented rollback procedure.

### Rollback

If migration validation or production testing fails:
1. Disable new writes/sync.
2. Restore the previous frontend deployment.
3. Re-import the untouched JSON backup if needed.
4. Preserve failed migration logs for diagnosis.
5. Do not attempt destructive reverse transformations.

## 6. Offline-first synchronization

Client states:
- Local draft
- Pending upload
- Syncing
- Synced
- Conflict / needs review
- Failed / retry available

Rules:
- Every local change gets a UUID, client timestamp, device identifier, and monotonically increasing local revision.
- Photo upload is resumable where supported; metadata is committed only after media upload succeeds.
- Retries are idempotent.
- Server records retain created_at, updated_at, created_by, updated_by, and version.
- Never use last-write-wins silently for household identity, coordinates, or survey evidence.
- Conflicts show both versions and ask an authorized user to resolve them.
- Display last successful sync time and unsynced item count clearly.

## 7. Security, privacy, and access control

Initial roles:
- Project Admin: project configuration, membership, restore, export.
- Field Surveyor: create and edit assigned survey records and media.
- Technical Reviewer: verify coordinates, observations, design, and survey quality.
- Construction Monitor: construction updates, inspections, and handover.
- Viewer: read-only access to authorized project data.

Controls:
- Private-by-default project data.
- Row-level security by organization, project, and role.
- Signed, time-limited media URLs; no public household-photo bucket.
- No API secrets in GitHub Pages JavaScript.
- Audit log for edits, replacements, archives, exports, and role changes.
- Soft-delete and retention policy; permanent deletion requires explicit authorization.
- Collect only necessary household personal information and define consent, access, retention, and sharing rules.

## 8. Functional modules and acceptance criteria

### Module A — GIS Map
- Map at the top, full width on mobile.
- One canonical pin per household.
- Toggleable layers and filters by survey group, category, status, and folder.
- Selecting a household opens its profile and photo album.
- “View on map” from a household profile zooms to the canonical pin.
- Map remains usable when side information is collapsed.

### Module B — Field Survey
- General, Detailed, and Design survey groups.
- Configurable category lists and form schemas.
- Camera capture, photo-library upload, EXIF extraction, device GPS.
- GPS mismatch threshold is configurable and creates a review flag, not silent coordinate replacement.
- Multiple survey events and images attach to one household profile.

### Module C — Household Profiles
- Stable code and unique household profile.
- Contact/household data only where necessary and authorized.
- One pin, many survey events, many images.
- Edit history and verification status.

### Module D — Photo Library
- Folders and albums by project, household, survey group, and date.
- Replace photo while preserving an audit reference to the previous asset.
- Soft-delete and restore.
- Original file and generated thumbnail stored separately.
- Search/filter by filename, folder, household code, and capture date.

### Module E — Flood GIS
- Flood marks and water-level observations are separate feature types.
- Store depth/level, unit, datum, observation time, method, evidence photo, and confidence.
- Layer overlays for flood extent, access constraints, safe locations, and evacuation routes.
- Distinguish observed historical data from modeled or interpolated surfaces.

### Module F — Design and Construction
- Design survey, measurements, drawings, revisions, and approval state.
- Construction stages, daily/periodic updates, issue register, inspection, completion, handover.
- Before/during/after photo chronology linked to the same household.

### Module G — Reports
- Household register and survey coverage.
- Maps and GeoJSON export.
- Excel/CSV registers and PDF field reports.
- Flood observation summaries.
- Construction progress and exception reports.

## 9. Detailed technical roadmap

### Sprint 0 — V2.1 baseline and data safety
Deliverables:
- Versioned baseline tag/commit and staging branch.
- Data dictionary for current JSON schema.
- User-side backup instructions and sample anonymized fixture.
- Automated checks for current HTML/JS and deployment.
Acceptance:
- Existing app still deploys.
- JSON export/import round-trip passes.
- Existing records remain readable.

### Sprint 1 — Stabilize V2.2
Deliverables:
- Mobile one-column layout and full-width map.
- Map pin and household profile navigation.
- Consistent household code validation.
- Safe edit/replace/archive flows.
Acceptance:
- Existing V2.1 interactions pass on iPhone Safari.
- One household produces one pin.
- No source data is deleted.

### Sprint 2 — Data model and migration tooling V2.3
Deliverables:
- Versioned JSON schema and migration script.
- Data validation report.
- Duplicate detection report; no automatic destructive merge.
Acceptance:
- Current JSON imports idempotently into staging.
- Unknown fields survive round-trip.
- Record and folder counts reconcile.

### Sprint 3 — Backend foundation V3.0
Deliverables:
- PostgreSQL/PostGIS schema.
- Authentication and project membership.
- API and private media storage.
- Staging environment and database backup.
Acceptance:
- A user can sign in and access only authorized project data.
- Household, survey, and media records persist across devices.

### Sprint 4 — Photo and offline synchronization V3.1
Deliverables:
- IndexedDB local queue.
- Original photo upload and thumbnail pipeline.
- Sync status, retry, conflict review.
Acceptance:
- Capture works offline and syncs after reconnection.
- Repeated retries do not duplicate records or media.
- Failed uploads remain recoverable.

### Sprint 5 — Household and survey workflow V3.2
Deliverables:
- Stable household profiles and canonical pins.
- General, Detailed, Design survey templates.
- Audit history and verification queue.
Acceptance:
- Multiple survey sessions and images attach to one household.
- Coordinate corrections are traceable.

### Sprint 6 — Flood GIS V3.5
Deliverables:
- Flood observation schema and map layers.
- Water-level/depth forms with units and datum.
- Historical observation filters and GeoJSON export.
Acceptance:
- Observed data is distinguishable from modeled data.
- Each mapped observation has provenance and evidence.

### Sprint 7 — Design/construction/reporting V4.0
Deliverables:
- Design records and revision tracking.
- Construction progress, inspections, and handover.
- PDF/Excel reports and project dashboard.
Acceptance:
- Household project lifecycle is visible from survey through handover.
- Reports reconcile with database registers.

### Sprint 8 — Multi-project platform V5.0
Deliverables:
- Organization/project templates.
- Configurable forms, categories, map layers, and permissions.
- Project-level analytics and reusable onboarding.
Acceptance:
- A second project can be created without copying or hard-coding the Nam Phuoc dataset.
- Project data remains isolated.

## 10. Definition of Done for every release

A release is not complete until:
- Mobile and desktop smoke tests pass.
- Existing JSON import/export remains compatible.
- No unexplained data count changes.
- Backup and rollback instructions are current.
- Authorization and media privacy checks pass.
- Map attribution is visible.
- GitHub Actions deployment succeeds.
- Release notes document changes and migration impact.

## 11. Immediate next implementation sequence

1. Preserve and tag the V2.1 baseline.
2. Add a schema/data dictionary and non-destructive JSON validator.
3. Add a staging copy and migration test fixtures.
4. Stabilize V2.2 map-first mobile experience.
5. Select and configure the managed backend.
6. Build migration/import validation before enabling backend writes.

**Do not start by rewriting the app or deleting localStorage. First make the current data portable, verifiable, and recoverable.**
