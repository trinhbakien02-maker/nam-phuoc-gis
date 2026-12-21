# Sprint C.7 — Field Resilience Test Scenarios

## Purpose

Exercise the local-first storage foundation against practical field conditions before any PHOTO-TO-GIS UI cutover. Tests use synthetic records only. No household dataset, real photographs, or personal data are committed.

## Automated scenarios

- **Reload recovery:** save a synthetic survey record, reload the page, and verify the record, photo data URL, GPS EXIF/device evidence, review flag, and water observation fields remain intact.
- **Duplicate submission:** replay the same idempotency key after reload; the repository must return `duplicate`, preserve the original entity, and keep one outbox item.
- **Offline operation:** disable browser network access and verify local IndexedDB save/outbox enqueue still succeeds. This does not claim that remote sync or offline basemaps work.
- **Two-tab stale edit:** two same-origin pages share IndexedDB. A write from one tab advances the revision; the second tab's stale expected revision must be rejected without overwriting the newer household entity or creating another outbox item.
- **Read-only diagnostics:** inspect storage readiness and verify the legacy LocalStorage photo and separate EXIF/device GPS evidence are unchanged.

## Boundaries and limitations

- These are browser E2E tests against the local static app server; they do not simulate device power loss, browser eviction, iOS process termination, damaged storage, or a physical device switch.
- Same-browser reload and multi-tab tests do not establish cross-device synchronization. IndexedDB is scoped to the browser origin and device profile.
- Quota exhaustion is not deterministically forced by this suite. Real quota limits vary by browser, operating system, free disk space and storage policy. A real-device test must measure storage diagnostics and attempt a controlled backup/restore with disposable synthetic data.
- The current app's photo capture/edit workflow still uses its existing LocalStorage path. The local-first repository and Blob media store remain opt-in foundations, not a production UI cutover.
- No remote server, authentication, background sync, service worker, offline map tile cache or server-side conflict handling is activated.

## Acceptance

The CI pipeline must pass both `node-tests` and `postgres-schema` for the feature-branch commit. Before field deployment, additionally test on the actual iOS/Android devices and browsers used by survey teams, verify backup restore on a separate device, and obtain approval for data protection, access control and hosting arrangements.
