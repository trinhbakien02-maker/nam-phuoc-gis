# D1.40.5 — Offline Shell Install Resilience

## Purpose
Stabilize the offline app-shell installation without broadening the cache boundary or changing the primary app's localStorage-first data model.

## Finding
The prior install handler used `cache.addAll(SHELL_URLS)`. That operation is all-or-nothing: a failure to fetch any optional URL can reject the service-worker install event and prevent the shell cache from being committed. The offline regression tests then observed no active shell cache and a failed offline fetch.

## Change
- The HTML entry point (`index.html`) is now the only install-critical resource.
- The install handler fetches and stores that entry point explicitly; failure remains a hard install failure.
- Manifest and app icon are optional and cached independently. Their network failures no longer abort installation.
- The offline browser test waits for the active controller and the exact shell cache, then verifies the cached HTML entry point while offline.
- The cache-boundary test continues to reject remote basemap/GIS/API data in Cache Storage.

## Data and privacy boundaries
- No survey records, household profiles, coordinates, photos, thumbnails, or media are added to the service-worker cache.
- No localStorage or IndexedDB migration/write is performed.
- No real field data is used.
- No backend, server, cloud, billing, deployment, or production change.
- The app remains localStorage-first; offline basemap tiles and remote GIS data remain unavailable unless separately designed and approved.

## Verification
CI is required before this change is considered verified. Physical iOS Safari and Android Chrome acceptance remains NOT RUN.
