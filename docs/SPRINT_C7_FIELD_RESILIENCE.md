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


### C.7.2 — Media restore preflight safety

- Extended the media backup E2E scenario to attempt restoring a tampered image payload into an empty media store.
- The restore must reject the backup before any write occurs; the media store must remain empty.
- The valid backup is then restored and verified, and a second restore into the now non-empty media store must be refused.
- This test uses generated synthetic image bytes only. It does not test physical storage failure or cross-device hardware compatibility.


### C.7.3 — Full project snapshot integrity

- Portable project backup export now creates a SHA-256 manifest over the canonicalized complete snapshot: survey records (including embedded legacy photo data URLs), household entities, and folder names.
- Restore recalculates the manifest before opening a write transaction. Missing, unsupported, altered, or count-mismatched snapshot manifests are rejected with the target database untouched.
- The media-specific SHA-256 manifest remains separate and continues to verify decoded image bytes and MIME/size metadata. The two manifests protect different layers.
- Canonicalization sorts object keys and entity collections by stable IDs; array order and values inside each entity remain significant.
- E2E tests cover key-order stability, changed household and survey fields, and rejection before any target writes. Synthetic test data only.
- SHA-256 detects accidental or post-export tampering relative to the manifest; it is not a digital signature or proof of who created the backup. An attacker able to replace both payload and manifest can recompute it. Signed backups and key management remain future security work.


### C.7.4 — Restore-console preflight

- The restore console now verifies both the complete snapshot SHA-256 manifest and the independent media SHA-256 manifest before enabling operator confirmation.
- Unsupported legacy portable envelopes without the new full-snapshot manifest are not accepted by this restore path; they must be re-exported using the updated console or handled through a separately reviewed legacy recovery procedure.
- Browser tests cover a valid synthetic backup and a backup whose household data was changed after export. The tampered file is rejected before the operator can confirm restore.
- The actual restore routine still repeats integrity verification and refuses to overwrite a non-empty IndexedDB target.


### C.10 — Browser interruption and storage resilience

- **Interrupted transaction rollback:** the browser test queues synthetic record, outbox and revision writes, aborts the transaction, and confirms that none of the three writes remain after reopening the database. A full page reload then confirms that no partial record became visible.
- **Large media round-trip:** stores a generated 3 MiB image Blob, reads it back, and checks byte size and SHA-256 integrity. This validates a representative larger payload, not the maximum supported camera image size or all mobile-device memory limits.
- **Quota warning thresholds:** injects deterministic Storage Estimate API readings to verify the existing 75% high-warning and 90% critical-warning classifications. Critical quota estimate makes fieldwork readiness false. This is a classification test only; it does not force the browser to exhaust physical storage.
- All scenarios use synthetic bytes and isolated browser storage. No real household data or photographs are involved.

#### Operational limits

- IndexedDB transaction abort is a deterministic proxy for an interrupted write; it is not equivalent to a phone losing power or the browser process being killed at every possible instruction boundary.
- The browser controls actual quota and eviction policy. An estimate is advisory and may change; writes must still handle QuotaExceededError at the operation boundary. A real-device quota exhaustion test remains required before field deployment.
- Large media ingestion currently computes SHA-256 over the full Blob in memory. Very large photos or video files may require chunked processing and explicit size limits in a future capture workflow.
- No automatic deletion, compression, downscaling, or fallback to lower-quality media is introduced by this sprint. Original survey evidence must not be silently altered.


### C.11 — Storage capacity guard

- Added an advisory pre-write estimate for Blob media ingestion. The estimate includes the incoming Blob and a configurable reserve (default 5 MiB); projected usage that would cross the reserve is rejected before hashing or writing.
- When Storage Estimate API is unavailable or returns unusable values, the guard does not falsely claim the write is safe or unsafe; it reports `estimated: false` and allows the attempt to proceed.
- IndexedDB can still reject a write after a favorable estimate. Actual `QuotaExceededError` is classified separately and surfaced as `StorageCapacityError`; the source image is not deleted, compressed, or silently replaced.
- E2E tests cover insufficient estimated quota, API-unavailable behavior, and quota-error classification. Synthetic image bytes only.

#### Capacity guard limits

- `navigator.storage.estimate()` is advisory and may include other origin data; it is not a reservation and cannot guarantee a later write.
- The current guard is applied to the Blob media ingestion entry point. Other write paths must still handle storage failures independently until they are routed through a shared repository boundary.
- No automatic storage eviction, persistence permission prompt, image downscaling, or cleanup is performed. Operators must back up and deliberately free space before retrying.


### C.12 — Combined project and media restore

- Added a combined backup inspection workflow that validates the project snapshot SHA-256 manifest, legacy thumbnail manifest, independent Blob-media backup manifest, and every media asset's explicit `record_id` link before any write.
- Added `restoreCombinedBackupToEmptyDatabase()`: survey records, household profiles, folders, restore marker and Blob media are written in one IndexedDB readwrite transaction. The target must have no records, households, folders, media assets, or prior migration/restore marker.
- After commit, the routine re-reads the project snapshot and each restored Blob, verifies SHA-256/size/MIME and record linkage, then records the final verification status.
- A bundle with missing records, dangling media links, tampered media bytes or invalid manifests is rejected before the target is opened for writing. A non-empty target is refused without overwrite.
- E2E tests cover successful combined restore, dangling media rejection and non-empty media target protection. Synthetic data only.

#### Restore boundaries

- The combined restore is an opt-in storage API; the Migration Console UI has not yet been changed to offer this combined workflow.
- Existing independent project-only and media-only restore APIs remain available for their previous narrow use cases. For a complete project recovery involving both record and Blob stores, use the combined API and both matching backup files.
- Backup files contain household information and potentially photographs. Store and transfer them only through an approved protected channel. No backup is uploaded to GitHub by these tests.
- The final verification marker is written after the atomic data transaction. If post-commit verification itself fails, data remains in place and the marker records verification failure; no automatic deletion or rollback is attempted.


### C.13 – Combined Restore Console Workflow
- Migration Console có panel riêng để chọn đồng thời backup hồ sơ và backup Blob media.
- Preflight chạy read-only qua `inspectCombinedRestoreBundle`; chỉ mở xác nhận người vận hành khi cả hai manifest SHA-256 và liên kết record/media hợp lệ.
- Nút phục hồi chỉ hoạt động sau xác nhận thủ công; gọi `restoreCombinedBackupToEmptyDatabase`, hiển thị báo cáo và trạng thái cuối.
- Thay đổi file sau preflight sẽ vô hiệu hóa xác nhận và yêu cầu chạy lại preflight.
- File được đọc trực tiếp trong trình duyệt; không upload lên máy chủ/GitHub, không ghi khi chọn file hoặc chạy preflight, không ghi đè IndexedDB có dữ liệu.
- Sửa test C.12 để backup đầu vào không chứa ảnh mồ côi; ảnh target có sẵn chỉ được tạo sau khi backup hợp lệ đã đóng gói.
