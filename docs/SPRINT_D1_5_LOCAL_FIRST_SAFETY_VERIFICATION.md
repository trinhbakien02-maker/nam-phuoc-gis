# Sprint D1.5 — Local-first safety verification matrix

**Status:** audit baseline documented. Automated baseline is green on commit `3df548f879c071f81e5c325fccf61e849fa1e1dc`.
**Scope:** local-first/client-side verification using synthetic data only.
**Non-goals:** no backend, server, cloud provisioning, production deployment, upload of real household data, or approval of the provisional role matrix.

## 1. CI evidence

Both GitHub Actions events for the audited commit completed successfully:

- Push run `51031261604`: `node-tests` 92 passed; `postgres-schema` success.
- Pull-request run `51031271827`: `node-tests` 92 passed; `postgres-schema` success.
- Playwright ran with one CI worker.

This evidence applies to the audited commit only. Subsequent code changes require new CI results.

## 2. Verification matrix

| Domain | Existing automated coverage | Result and boundary |
|---|---|---|
| Offline app shell | `tests/e2e/offline-shell.spec.mjs` verifies app shell and pinned UI dependencies after offline reload | Shell-level coverage only; does not prove offline basemap tiles or full field workflow |
| Browser storage | `tests/e2e/storage-diagnostics.spec.mjs` checks read-only diagnostics and storage capability reporting | Covered; browser quota is an estimate, not a durability guarantee |
| Export integrity | `tests/e2e/migration-console.spec.mjs` checks portable export and SHA-256 snapshot/media manifests | Covered with synthetic records |
| Restore integrity | Migration-console tests reject tampering, require valid manifests and explicit operator confirmation, then verify restored content | Covered for tested restore path |
| Combined project + media restore | Combined restore tests verify two-file preflight, operator confirmation, restored asset integrity and dangling-link rejection | Covered with synthetic data |
| Access policy | `tests/e2e/authorization-policy.spec.mjs` checks missing/expired/mismatched session, revoked membership, role permissions, unknown actions and device-ID non-authentication | Mock client policy only; not production security |
| Per-push permission recheck | `tests/e2e/authorized-transport.spec.mjs` checks revocation before first push and between pushes | Injected local transport only; no server authorization |
| Sync state and retry | `tests/e2e/sync-engine.spec.mjs` checks client sync outcomes | Client state machine only; no real server |
| Multi-device conflict | `tests/e2e/multi-device-sync.spec.mjs` uses isolated browser contexts and synthetic changes | Validates client conflict preservation; does not prove server transaction isolation or race handling |

## 3. Known limitations

1. **Offline is not fully offline GIS.** The app shell may load without connectivity, but map tiles, live services and uncached external assets are not guaranteed offline.
2. **Authorization is not a security boundary yet.** The current role policy and transport guard run in the browser and can be modified by a user controlling that browser. A future server must independently authenticate and authorize every request.
3. **No production sync endpoint exists.** The sync engine accepts an injected transport adapter; current tests use deterministic mocks.
4. **No server-side concurrency guarantee.** Multi-device tests validate local conflict handling only. Server-side compare-and-swap, idempotency enforcement and atomic writes remain future acceptance criteria.
5. **No real-data restore drill has been authorized.** Current restore evidence uses synthetic data. Do not test with household personal data until a controlled, approved procedure and protected test copy exist.
6. **Role matrix is provisional.** The five-role matrix is a test policy, not an approved organizational access-control policy.
7. **Storage estimates are browser-reported.** They do not guarantee future write success or durable retention on every device.

## 4. D1.5 acceptance gate

- [x] Current CI baseline green (92 browser tests plus PostGIS schema job).
- [x] Snapshot and media integrity manifests are tested.
- [x] Tampered backup rejection and explicit restore confirmation are tested.
- [x] Permission recheck before each push is tested with a mock transport.
- [x] Client-side multi-device conflict preservation is tested with isolated contexts.
- [x] Offline app-shell reload is tested.
- [ ] Offline basemap and field capture workflow tested on target devices.
- [ ] Real-device storage eviction/recovery behavior assessed.
- [ ] Role matrix reviewed and explicitly approved by project owner.
- [ ] Server-side authentication, authorization, idempotency and concurrency tests (deferred until backend phase).

## 5. Decision

D1.5 establishes a **green automated local-first safety baseline**, not production or server readiness. Continue with a controlled device-validation pass and a code-level audit of GIS data capture, photo metadata, local persistence and export boundaries. Keep server/backend work deferred until the app is functionally complete and the project owner authorizes that phase.

No real household data was used or uploaded as part of this verification.
