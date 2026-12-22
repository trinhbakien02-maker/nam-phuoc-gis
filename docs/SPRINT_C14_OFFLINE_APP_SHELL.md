# Sprint C.14 — Offline application shell

## Included
- Added a web app manifest with Vietnamese metadata, standalone display mode and a vector app icon.
- Added a service worker that caches the same-origin application shell and manifest.
- Added runtime caching for successful external JavaScript and CSS dependencies used by the interface.
- Added network-first navigation with a cached app-shell fallback.
- Added a Playwright regression test that warms the service worker, disables network access and reloads the app.

## Explicit boundaries
- The existing PHOTO-TO-GIS app remains localStorage-first; this sprint does not switch persistence to IndexedDB.
- OpenStreetMap/Esri basemap tiles are not cached. Offline availability of the application shell does not mean offline map tiles are available.
- No survey records, household profiles, photographs, GPS coordinates, API responses or form submissions are cached by the service worker.
- No background sync, remote endpoint, server, authentication or multi-device synchronization is activated.
- The service worker is scoped to the static app path and does not change production main or GitHub Pages.

## Acceptance
- Confirm service-worker registration and activation on HTTPS or localhost.
- Confirm the app shell and cached Leaflet/exifr dependencies load after an offline reload.
- Confirm map tiles may be absent while the form, local records and app shell remain available.
- Repeat on real iOS Safari and Android Chrome before claiming field-device offline acceptance.
