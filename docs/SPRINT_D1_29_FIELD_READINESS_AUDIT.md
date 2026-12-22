# Sprint D1.29 — Field Readiness Audit

## Purpose
Assess whether the current feature-branch application can be described as ready for controlled field use. This is a source-based audit, not a deployment approval or a physical-device test.

## Audit basis
Inspected on branch `sprint-0/data-safety-v1`:
- `index.html`
- `sw.js`
- `src/storage/storage-adapter.js`
- `src/storage/media-assets.js`
- `src/storage/offline-outbox.js`
- `tests/e2e/offline-shell.spec.mjs`
- `docs/SPRINT_C_OFFLINE_FIELD_FOUNDATION.md`
- `docs/SPRINT_C14_OFFLINE_APP_SHELL.md`
- `docs/SPRINT_D1_6_PRIMARY_APP_STORAGE_INTEGRATION_AUDIT.md`
- `docs/SPRINT_D1_28_REAL_DEVICE_ACCEPTANCE_PROTOCOL.md`

No production data was opened, changed, exported or uploaded.

## Findings

### F-01 — Primary application persistence is still localStorage-first
**Status: BLOCKER for claiming IndexedDB-integrated field readiness.**

The main `index.html` reads and writes the record, household and folder collections through localStorage keys based on `np27_gis_v12`. Its `persist()` function serializes these collections to localStorage. Startup reads the same keys and calls `persist()`. The primary app does not import the storage adapter, IndexedDB snapshot adapter or local-first repository.

The IndexedDB modules and adapters exist, but the explicit storage selector defaults to the legacy localStorage adapter. Their existence is not evidence that the main survey UI uses them.

**Implication:** do not claim that the active Photo-to-GIS workflow is fully IndexedDB-backed or that the media migration is complete. Preserve the current localStorage path until a separately tested and operator-confirmed cutover exists.

### F-02 — Photo thumbnails remain embedded as data URLs in localStorage records
**Status: BLOCKER for claiming scalable media-storage transition.**

The primary app generates JPEG data URLs in `makeThumb()`, assigns them to each record's `thumb` property, and persists the records collection through localStorage. The separate IndexedDB media-assets module accepts image Blobs and calculates SHA-256 integrity data, but the inspected main app does not call it.

**Implication:** browser localStorage capacity remains a practical constraint for image-heavy fieldwork. Do not promise unlimited photo capture or imply that Blob media storage is active in the primary UI.

### F-03 — Offline app shell exists; offline GIS basemap does not
**Status: PARTIAL capability; limitation must be explicit.**

The service worker caches the app shell and selected script/style dependencies. The main map initializes external OpenStreetMap and Esri tile layers. The service worker explicitly excludes basemap tiles, GIS data and API requests from caching. The offline-shell test verifies that the interface and map container load, not that map tiles are available offline.

**Implication:** app-shell launch and local records may remain available after a prior online load, while basemap imagery/tiles may be blank or unavailable. Never describe this as a complete offline GIS map.

### F-04 — Offline outbox and authorization transport are foundations, not live sync
**Status: NOT IMPLEMENTED as a production sync workflow.**

The offline outbox is a local IndexedDB primitive. Existing project documentation states that no remote endpoint, authentication, membership checks, server authorization or multi-device conflict resolution is activated. The primary UI is not demonstrated to enqueue its survey actions into the outbox.

**Implication:** no cross-device synchronization or server-side access control claim is permitted. No backend should be provisioned as part of this audit.

### F-05 — Backup/restore safety has automated synthetic coverage, but physical-device acceptance is pending
**Status: PARTIAL capability.**

The project has local backup/restore tooling, operator recovery reports, and a D1.27 synthetic fresh-browser-context restore drill. D1.28 defines a physical-device test protocol, but that protocol is marked NOT RUN.

**Implication:** automated browser-context tests are not proof of iOS Safari/Android Chrome restore compatibility. Physical-device acceptance remains outstanding.

### F-06 — External map and library dependencies require connectivity for uncached resources
**Status: KNOWN LIMITATION.**

The map tile layers use external endpoints. The service worker caches selected CDN JavaScript/CSS dependencies, but excludes map tiles and data. A successful app-shell offline reload does not prove that all third-party dependencies, map layers, geolocation APIs or device camera workflows are available offline.

**Implication:** field instructions must distinguish app-shell availability from map and external-service availability.

## Readiness matrix

| Capability | Current evidence | Assessment |
|---|---|---|
| Local survey persistence | Main UI uses localStorage | Available with browser storage limits |
| IndexedDB primary UI integration | Adapter and repository modules exist but are not wired into main UI | BLOCKED |
| Photo Blob storage in primary UI | Separate media module exists; main UI embeds thumbnail data URLs | BLOCKED |
| App-shell offline launch | Service worker and Playwright test | Automated browser coverage; physical device pending |
| Offline basemap tiles | Explicitly excluded from service-worker cache | NOT AVAILABLE as an established capability |
| Offline outbox | Local primitive exists, no active UI-to-server sync | Foundation only |
| Multi-device sync | No production endpoint/auth/conflict workflow | NOT IMPLEMENTED |
| Backup/restore | Local tooling and synthetic browser-context drill | Automated coverage; physical device pending |
| Operator recovery report | Read-only aggregate report and local JSON/TXT export | Available as local diagnostic tooling |
| Physical-device acceptance | D1.28 protocol authored, execution not recorded | NOT RUN |
| Production security / roles | Browser mock policy only; roles provisional | NOT APPROVED for production |

## Release decision

**Decision: NOT READY for an unrestricted field deployment or any claim of complete offline GIS.**

A limited, supervised pilot may only be considered after:
1. A tested device/browser combination is selected.
2. Synthetic-device acceptance and backup/restore checks are completed.
3. Operators receive explicit localStorage capacity, export/backup and offline-basemap limitations.
4. A verified backup exists before any destructive operation.
5. The team has a documented recovery procedure and a way to stop field data entry if integrity checks fail.

This audit does not authorize loading real household data. Any controlled pilot involving real resident information requires a separate privacy, access, retention and operational approval.

## Recommended next engineering sequence
1. D1.30 — design a non-destructive primary-app storage integration bridge. Keep localStorage as the active source and fallback; do not auto-migrate or dual-write real data.
2. D1.31 — synthetic parity tests for the full primary survey workflow across legacy and IndexedDB adapters, including records, households, folders, GPS review history and thumbnails.
3. D1.32 — explicit operator preflight, backup verification, opt-in migration and rollback/recovery workflow.
4. Repeat physical-device acceptance after the app integration is ready.

## Safety constraints retained
- No real household data in tests.
- No automatic migration, deletion or localStorage cleanup.
- No production/main branch changes, PR merge or deployment.
- No server, backend, cloud storage, paid service or billing activation.
