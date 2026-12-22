# Sprint D1.34 — Reload and Tab-Recreation Recovery (Synthetic Data)

## Objective
Verify that explicitly stored IndexedDB project records and media remain readable after a document reload and after closing and recreating a tab in the same browser context.

## Test
- Seed one synthetic survey record, household, folder and generated image Blob.
- Include representative flood/access data, coordinate-review history and a draft priority-assessment object.
- Reload the page, close the tab, then open a new tab in the same browser context.
- Read the IndexedDB snapshot and media asset again.
- Verify representative nested fields, zero-valued score, folder label, media bytes and SHA-256 integrity.

## Safety boundaries
- Synthetic identifiers, coordinates and media bytes only.
- The test targets the explicit IndexedDB storage modules and migration console.
- It does not activate IndexedDB in the primary app UI, change the localStorage-first default, migrate or delete localStorage data, or test real household data.
- No backend, sync endpoint, server, cloud, billing or production deployment is enabled.

## Evidence and limits
- A passing Playwright Chromium test demonstrates persistence across reload and tab recreation in the CI browser context only.
- It does not establish iOS Safari or Android Chrome physical-device acceptance.
- It does not establish offline basemap availability; map tiles and remote GIS services remain outside the offline app-shell cache.
- Physical-device matrix D1.28 RD-01 through RD-10 remains NOT RUN until separately executed with supervised synthetic fixtures.

## Acceptance criteria
- Synthetic record, household, folder and media survive reload and tab recreation.
- Nested survey fields, coordinate review history and APMS-07 draft values remain unchanged.
- Media Blob bytes and SHA-256 integrity remain valid.
- No live data, migration, source deletion, production cutover or remote service activation.

## Decision
This is a browser-automation recovery check only. It must not be described as real-device acceptance or complete offline GIS capability.
