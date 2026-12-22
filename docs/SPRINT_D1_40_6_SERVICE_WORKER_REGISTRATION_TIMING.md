# D1.40.6 — Service Worker Registration Timing

## CI evidence
Workflow run 424 for commit `8c1be24ef7d94cec4586003a483d3033fafb873e`:
- `postgres-schema`: passed.
- `node-tests`: failed; 156 passed, 1 failed and 1 flaky.
- Both offline-shell tests timed out waiting for `navigator.serviceWorker.controller` after reload. The registration's `active` state had already been observed, but the page remained uncontrolled.

## Root cause found in application startup
The primary HTML registered the service worker only from a `window.load` handler. The same document loads remote Leaflet CSS/JS and EXIF assets. The offline-shell tests had already exposed that waiting for full page load is unreliable when remote CDN resources are delayed or unavailable. Registration was therefore coupled to unrelated external assets.

## Change
Register `./sw.js` immediately from the end-of-document startup script instead of waiting for `window.load`. This removes the unnecessary dependency on remote asset completion. Service Worker install still requires the core same-origin `index.html` to be fetched; optional manifest/icon failures remain non-blocking.

## Boundaries
- No survey or household data is read, changed, migrated, or uploaded.
- No remote basemap/GIS/API/media data is cached.
- No backend, server, cloud, billing, production deployment, or main-branch change.
- CI must pass before offline behavior is considered verified; physical-device acceptance remains NOT RUN.
