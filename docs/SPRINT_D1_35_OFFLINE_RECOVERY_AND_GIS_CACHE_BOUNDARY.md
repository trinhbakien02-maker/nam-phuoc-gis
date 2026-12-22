# Sprint D1.35 — Offline Recovery and GIS Cache Boundary

## Objective
Document and test the boundary between local-first data operations and remote GIS resources when the browser loses network connectivity.

## Existing evidence reviewed
- `tests/e2e/field-resilience.spec.mjs` already verifies that local-first writes can be created while Playwright browser networking is offline, that the outbox entry remains pending, and that aborted IndexedDB transactions roll back entity, outbox and revision writes together.
- `tests/e2e/offline-shell.spec.mjs` already verifies that the application shell and pinned UI dependencies remain available after an offline reload.
- `sw.js` caches same-origin app-shell resources and selected cross-origin script/style dependencies. It deliberately does not cache cross-origin map tiles, API calls or GIS data requests.

## D1.35 addition
A Playwright cache audit was added to `tests/e2e/offline-shell.spec.mjs`. It enumerates Cache Storage after the app shell and runtime dependencies have been warmed, confirms the shell cache exists, verifies that runtime cache entries are script/style assets, and rejects known remote basemap/GIS service URL patterns from the cache.

## Expected operational behavior
- Previously stored local records and queued local changes remain available through the local-first storage layer while offline, subject to browser storage availability.
- The application shell and already cached UI dependencies may load offline.
- Remote basemap tiles, external GIS services and remote data are not guaranteed offline and must not be represented as cached.
- A visible map container or loaded map library does not prove that basemap tiles are available offline.

## Safety boundaries
- Browser automation only; synthetic data only.
- No live household records, personal data, field photos or real GPS coordinates.
- No storage clearing, migration, production cutover, remote sync, backend, server, cloud or billing activation.
- No changes to the primary app storage default.

## Acceptance and evidence limits
- D1.35 cache audit must pass in CI before being marked verified.
- Existing offline-write and interrupted-transaction tests remain separate evidence; they are not replaced by the cache audit.
- Chromium CI does not establish physical iOS Safari or Android Chrome behavior.
- D1.28 physical-device matrix remains NOT RUN until executed on real devices with supervised synthetic fixtures.

## Decision
This sprint clarifies the offline boundary and adds a cache-safety regression test. It does not claim complete offline GIS capability or field-device acceptance.
