# Sprint D1.28 — Real-Device Acceptance Protocol

## Objective
Define a controlled, repeatable field protocol for later validating the local-first application on physical iOS and Android devices. This sprint defines the procedure only; it does not claim that any physical-device test has been performed.

## Preconditions
- Use a dedicated test build from the feature branch, served from a trusted HTTPS test origin when validating service-worker behavior.
- Use synthetic household records, synthetic names/IDs, synthetic coordinates and generated test images only.
- Record device model, OS version, browser version, build commit, test date and network condition in the test log.
- Confirm that a portable backup exists before destructive restore scenarios.
- Do not use production household records, field photographs, identifiable notes or real GPS locations.
- Do not enable a backend, cloud storage, paid service or server provisioning for this protocol.

## Test matrix

| ID | Platform / condition | Procedure | Expected result |
|---|---|---|---|
| RD-01 | iOS Safari, online | Open app, create one synthetic record, reload | Record remains available on the same device |
| RD-02 | Android Chrome, online | Repeat RD-01 with a different synthetic record | Record remains available on the same device |
| RD-03 | Both platforms, offline after first load | Load app shell online, switch to airplane mode, reload | Cached app shell opens; UI clearly indicates offline state |
| RD-04 | Both platforms, offline data boundary | Inspect map and record workflows while offline | No claim that basemap tiles or remote assets are cached; unavailable network-dependent features are clearly identified |
| RD-05 | Both platforms, export | Export a synthetic project backup and verify the downloaded file exists and is non-empty | Export completes locally without network upload |
| RD-06 | Clean browser profile, restore | Import the valid synthetic backup into an empty profile using the explicit restore flow | Restore completes with integrity verification and preserved synthetic fields |
| RD-07 | Populated target profile | Attempt the same restore again | Restore is refused as non-empty; existing target data remains unchanged |
| RD-08 | Tampered backup | Modify a synthetic field after export, then attempt restore | Preflight rejects the bundle before target writes |
| RD-09 | Storage pressure simulation | Use browser test fixtures or controlled test tooling; do not fill a personal device with real data | Failed write is reported; existing verified data remains intact |
| RD-10 | Permission denial | Deny camera/location permissions and repeat relevant workflows | App remains usable where possible and explains unavailable metadata; no fabricated GPS is added |

## Evidence to capture
For each test, record:
- Test ID and pass/fail/blocked status.
- Device/OS/browser and tested commit SHA.
- Network state and permission settings.
- Synthetic fixture identifier only.
- Short operator observation and, if useful, a screenshot with no real personal or household information.

Do not place real household identifiers, resident names, addresses, photographs, coordinates, access tokens or raw browser storage dumps in the evidence log.

## Acceptance gates
1. RD-01 and RD-02 pass before claiming basic physical-device persistence compatibility.
2. RD-03 passes before claiming app-shell offline launch on that tested platform/browser combination.
3. RD-06 through RD-08 pass before claiming physical-device backup/restore acceptance.
4. Any failure involving data loss, silent overwrite, integrity mismatch or privacy exposure blocks acceptance and requires investigation.
5. A blocked test is not a pass. Record unsupported browser behavior separately from an application defect.
6. Results apply only to the exact device, OS, browser and commit tested; do not generalize to all iOS/Android devices.

## Current status
- Protocol authored; physical-device execution: **NOT RUN**.
- D1.27 browser-context restore drill: automated CI passed, but is not a substitute for RD-06 through RD-08.
- No production data was used.
- No backend, cloud service, server or billing was enabled.

## Next gate
Schedule a supervised physical-device session only when a suitable iOS and Android device are available. Run the matrix with synthetic fixtures, record evidence, and resolve all data-integrity or privacy blockers before any field deployment decision.
