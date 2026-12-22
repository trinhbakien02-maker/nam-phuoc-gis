# Sprint D0 — Backend Integration Contract & Security Readiness

**Status:** Design/test foundation only; no backend provisioning authorized.
**Project:** NAM PHƯỚC 2027 GIS
**Branch:** sprint-0/data-safety-v1
**Production impact:** None.

## 1. Purpose

Prepare the next backend-facing work without introducing recurring hosting costs or moving household data off field devices. Define stable contracts for authentication, project membership, role authorization, synchronization, conflict handling and private media. Keep the application local-first until the project owner approves a provider, budget, data-location review and staging environment.

## 2. Non-negotiable boundaries

- Do not create a Supabase, Firebase, cloud, VPS or other hosted project.
- Do not create billing subscriptions, credentials, API keys, service-role keys or deployment secrets.
- Do not upload household records, names, phone numbers, exact home coordinates, field notes or photographs.
- Do not connect a remote transport to the current application UI.
- Do not change `main`, production GitHub Pages or the live field workflow.
- Continue to use IndexedDB/local storage and local JSON backup/restore.
- Any future backend rehearsal must use synthetic fixtures in a separately approved staging environment.

## 3. Identity and project membership contract

The client must treat the identity-provider subject as an opaque string. It must not infer identity from email, phone number, household code or device ID.

A future authenticated session adapter should expose:
- `getSession() -> { subject, expires_at }`
- `signIn()` and `signOut()`
- `refreshSession()`
- `onSessionChange(callback)`

The client must fail closed when no valid session exists for any remote operation. Local capture and local backup remain available without signing in.

Project membership is a separate authorization check. A valid account does not automatically grant access to every project.

## 4. Proposed project role matrix

| Capability | Project admin | Field surveyor | Technical reviewer | Construction monitor | Viewer |
|---|---:|---:|---:|---:|---:|
| View project records | Yes | Yes | Yes | Yes | Yes |
| Create field survey | Yes | Yes | No | Limited to assigned construction updates | No |
| Edit own draft survey | Yes | Yes | No | Assigned updates only | No |
| Review/return survey | Yes | No | Yes | No | No |
| Verify household identity | Yes | No | Yes | No | No |
| Edit GIS risk evidence | Yes | Submit evidence | Review | Submit assigned evidence | No |
| Change APMS priority decision | Yes | No | Review recommendation only | No | No |
| Manage project members/roles | Yes | No | No | No | No |
| Export identifiable data | Explicit permission | No by default | Explicit permission | No by default | No |
| Delete/archive project data | Restricted admin workflow with audit | No | No | No | No |

All permissions are project-scoped and deny-by-default. The matrix is a proposal for owner review, not an active access-control system. Final role names and separation of duties require project-owner approval.

## 5. Sync transport contract

The existing local outbox and sync engine remain disconnected from any network transport. A future adapter may implement only an authenticated, project-scoped operation equivalent to:

`pushChange({ project_id, change_id, idempotency_key, device_id, entity_type, entity_id, operation, base_revision, local_revision, payload })`

The server response must be one of:
- `accepted` with a non-negative `server_revision`;
- `conflict` with the remote entity snapshot and `server_revision`;
- a typed authorization/validation/retryable failure.

Required invariants:
- Idempotency key is unique within project scope; repeated delivery cannot create duplicate changes.
- Every entity and media object is checked against the authenticated project membership.
- No silent last-write-wins for household identity, selected coordinates, survey evidence, priority decisions or reviewed records.
- Conflict resolution is explicit and auditable; the local copy is retained until a deliberate resolution.
- A failed request never marks an outbox item as synced.
- Device ID is a diagnostic identifier, not an authentication factor or authorization grant.

## 6. Media security contract

- Original photographs and derived media must use private storage only.
- Store object key, project/entity linkage, MIME type, byte size, SHA-256, capture provenance and creation time.
- Validate file signatures and size on the trusted server, not only from browser-provided MIME metadata.
- Use short-lived signed URLs after project authorization.
- Deny cross-project reads, writes, deletes and signed URL creation.
- Database backup and media-object backup are separate recovery domains; reconcile them by manifest and checksum.
- Never put a service-role key or storage secret in browser code or Git history.

## 7. Required security and synchronization tests before staging

Use synthetic users, projects, records and media only:
1. Unauthenticated request is denied.
2. Authenticated user without project membership is denied.
3. Field surveyor cannot grant roles or alter another project's records.
4. Viewer cannot create, update, archive, export identifiable data or upload media.
5. Reviewer cannot change project membership or bypass review audit.
6. Cross-project foreign-key and object-key access is rejected.
7. Duplicate idempotency key is accepted at most once.
8. Stale base revision returns a conflict and preserves both versions.
9. Revoked membership blocks subsequent requests and signed URL creation.
10. Private media URLs expire and cannot be reused after expiry.
11. Database and media restore rehearsal validates counts, links and SHA-256.
12. No credential or personal data appears in client bundles, logs or repository history.

## 8. Sprint D execution gates

### D0 — Contract and threat model
- Document identity, project membership, roles, sync and media contracts.
- Review role matrix and data-flow boundaries with project owner.
- Keep remote transport disabled.

### D1 — Local adapter and deterministic tests
- Implement mock auth and mock transport adapters for automated tests only.
- Exercise role denial, idempotency, stale revisions, conflict preservation and retry behavior with synthetic data.
- Confirm local capture and backup still work with no network and no session.

### D2 — Provider and staging decision (approval required)
Before provisioning, owner must explicitly approve provider, region, monthly budget ceiling, data residency/privacy review and responsible administrator. No approval is implied by this document.

### D3 — Empty staging only (approval required)
- Provision an isolated empty environment only after D2 approval.
- Apply portable PostgreSQL/PostGIS schema.
- Configure authentication, project-scoped RLS, private media storage and audit controls.
- Run security tests with synthetic data only.

### D4 — Multi-device rehearsal (separate approval required)
- Use synthetic records and test accounts.
- Verify idempotent sync, offline queue, conflict workflow, revocation and database/media restore.
- Do not import live household data until the project owner signs off on security, privacy, backup and recovery evidence.

## 9. Acceptance criteria for D0

- [x] No cloud project, server or paid resource is created.
- [x] No real household data or photographs are uploaded.
- [x] Authentication and project membership are separate concepts.
- [x] Roles are project-scoped and deny-by-default.
- [x] Sync contract requires idempotency and explicit conflict responses.
- [x] Media contract requires private storage and checksum reconciliation.
- [ ] Project owner reviews and approves the role matrix.
- [ ] Provider, region, privacy review and budget remain undecided.

## 10. Current implementation boundary

The current `sync-engine.js` accepts an injected transport adapter but does not make network requests or provide authentication. `local-first-repository.js` is opt-in and is not wired into the legacy survey UI. These are intentional safety boundaries, not evidence of live multi-device synchronization.
