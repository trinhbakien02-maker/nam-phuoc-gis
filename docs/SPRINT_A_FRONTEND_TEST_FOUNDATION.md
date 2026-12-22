# Sprint A — Frontend Test Foundation

**Target:** `sprint-0/data-safety-v1`  
**Status:** Initial browser smoke/regression suite added.  
**Production:** No changes to `main` or GitHub Pages.

## Included

- Playwright test runner and Chromium configuration.
- Minimal static HTTP server using Node built-ins; no extra runtime web-server dependency.
- Browser smoke test for the map-first app, dashboard, survey capture, GPS, and backup controls.
- Synthetic legacy localStorage fixture test covering record preservation, household metadata initialization and folder preservation.
- JSON export test verifying the exported envelope and original record identity.
- Startup persistence regression for separate EXIF/device GPS evidence, GPS review history, GIS risk review, and APMS-07 draft assessment fields.

## Run locally

```bash
npm install
npx playwright install chromium
npm test
```

CI pins the Playwright runner version, installs Chromium with system dependencies on Ubuntu 24.04, and runs the browser tests. The repository does not yet include a lockfile; dependency-locking is a separate follow-up before production release.

## Data safety

- Fixtures are synthetic and contain no real household data or photographs.
- Tests use a fresh browser context; no field-device storage is accessed.
- No migration, deletion, or rewrite of production data is performed.
- These tests are a first regression baseline, not a substitute for field acceptance on iOS Safari and Android Chrome.

## Known test boundaries

The suite verifies app boot, key controls, synthetic legacy record initialization, JSON export, and preservation of GPS provenance plus household assessment payloads during startup. It does not yet test camera hardware, actual GPS permission prompts, EXIF parsing from real images, offline basemap tiles, import conflict resolution, or multi-device synchronization.
