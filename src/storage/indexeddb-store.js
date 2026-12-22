const DB_NAME = 'nam-phuoc-2027-gis';
const DB_VERSION = 3;
const STORE_NAMES = ['records', 'households', 'folders', 'meta'];

function requestResult(request) {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error('IndexedDB request failed'));
  });
}

function transactionDone(transaction) {
  return new Promise((resolve, reject) => {
    transaction.oncomplete = () => resolve();
    transaction.onabort = () => reject(transaction.error || new Error('IndexedDB transaction aborted'));
    transaction.onerror = () => reject(transaction.error || new Error('IndexedDB transaction failed'));
  });
}

export function openDatabase() {
  return new Promise((resolve, reject) => {
    if (!globalThis.indexedDB) {
      reject(new Error('Trình duyệt không hỗ trợ IndexedDB.'));
      return;
    }
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains('records')) db.createObjectStore('records', { keyPath: 'id' });
      if (!db.objectStoreNames.contains('households')) db.createObjectStore('households', { keyPath: 'household_id' });
      if (!db.objectStoreNames.contains('folders')) db.createObjectStore('folders', { keyPath: 'name' });
      if (!db.objectStoreNames.contains('meta')) db.createObjectStore('meta', { keyPath: 'key' });
      if (!db.objectStoreNames.contains('outbox')) {
        const outbox = db.createObjectStore('outbox', { keyPath: 'change_id' });
        outbox.createIndex('idempotency_key', 'idempotency_key', { unique: true });
        outbox.createIndex('status_created_at', ['status', 'created_at']);
      }
      if (!db.objectStoreNames.contains('media_assets')) {
        const media = db.createObjectStore('media_assets', { keyPath: 'media_id' });
        media.createIndex('record_id', 'record_id', { unique: false });
        media.createIndex('sha256', 'sha256', { unique: false });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error('Không thể mở cơ sở dữ liệu.'));
    request.onblocked = () => reject(new Error('Cập nhật IndexedDB đang bị chặn bởi tab khác.'));
  });
}

function normalizeSnapshot(snapshot) {
  if (!snapshot || !Array.isArray(snapshot.records) || !Array.isArray(snapshot.households) || !Array.isArray(snapshot.folders)) {
    throw new TypeError('Snapshot phải có records, households và folders dạng mảng.');
  }
  if (snapshot.records.some(r => !r || typeof r.id !== 'string' || !r.id)) {
    throw new TypeError('Bản ghi khảo sát thiếu id hợp lệ.');
  }
  if (snapshot.households.some(h => !h || typeof h.household_id !== 'string' || !h.household_id)) {
    throw new TypeError('Hồ sơ hộ dân thiếu household_id hợp lệ.');
  }
  if (snapshot.folders.some(f => typeof f !== 'string' || !f.trim())) {
    throw new TypeError('Tên folder không hợp lệ.');
  }
  const assertUnique = (values, key, label) => {
    const seen = new Set();
    for (const value of values) {
      if (seen.has(value[key])) throw new TypeError(label + ' bị trùng khóa: ' + value[key]);
      seen.add(value[key]);
    }
  };
  assertUnique(snapshot.records, 'id', 'ID bản ghi');
  assertUnique(snapshot.households, 'household_id', 'ID hồ sơ hộ');
  // Validate folder identity on a normalized comparison key, but preserve the exact
  // source label in storage so migration never silently trims or rewrites user data.
  const normalizedFolders = snapshot.folders.map(f => f.trim().toLocaleLowerCase());
  if (new Set(normalizedFolders).size !== normalizedFolders.length) {
    throw new TypeError('Danh sách folder có tên trùng nhau sau chuẩn hóa.');
  }
  return { records: snapshot.records, households: snapshot.households, folders: [...snapshot.folders] };
}

// Canonical JSON makes object-property order irrelevant while preserving array order and values.
function canonicalize(value) {
  if (Array.isArray(value)) return value.map(canonicalize);
  if (value && typeof value === 'object') {
    return Object.keys(value).sort().reduce((out, key) => {
      out[key] = canonicalize(value[key]);
      return out;
    }, {});
  }
  return value;
}

function canonicalSnapshot(snapshot) {
  return JSON.stringify(canonicalize({
    records: [...snapshot.records].sort((a, b) => a.id.localeCompare(b.id)),
    households: [...snapshot.households].sort((a, b) => a.household_id.localeCompare(b.household_id)),
    folders: [...snapshot.folders].sort()
  }));
}

// Two independent 32-bit FNV-1a streams provide a compact integrity fingerprint.
// This detects accidental content changes; it is not a cryptographic signature.
function fingerprint(snapshot) {
  const source = canonicalSnapshot(snapshot);
  let a = 2166136261;
  let b = 2246822519;
  for (let i = 0; i < source.length; i++) {
    const code = source.charCodeAt(i);
    a = Math.imul(a ^ code, 16777619);
    b = Math.imul(b ^ code, 3266489917);
  }
  return (a >>> 0).toString(16).padStart(8, '0') + (b >>> 0).toString(16).padStart(8, '0');
}

export async function getSnapshot() {
  const db = await openDatabase();
  try {
    const tx = db.transaction(STORE_NAMES, 'readonly');
    const done = transactionDone(tx);
    const [records, households, folders] = await Promise.all([
      requestResult(tx.objectStore('records').getAll()),
      requestResult(tx.objectStore('households').getAll()),
      requestResult(tx.objectStore('folders').getAll())
    ]);
    await done;
    return { records, households, folders: folders.map(f => f.name) };
  } finally {
    db.close();
  }
}

export async function migrateLegacySnapshot(input, options = {}) {
  const snapshot = normalizeSnapshot(input);
  const validateSource = typeof options.validateSource === 'function' ? options.validateSource : null;
  const sourceFingerprint = fingerprint(snapshot);
  const db = await openDatabase();
  try {
    if (validateSource && validateSource() !== true) {
      return { status: 'source_changed', reason: 'Nguồn localStorage đã thay đổi trước khi bắt đầu transaction.' };
    }
    const check = db.transaction(STORE_NAMES, 'readonly');
    const checkDone = transactionDone(check);
    const [recordCount, householdCount, folderCount, marker] = await Promise.all([
      requestResult(check.objectStore('records').count()),
      requestResult(check.objectStore('households').count()),
      requestResult(check.objectStore('folders').count()),
      requestResult(check.objectStore('meta').get('legacy-localstorage-migration'))
    ]);
    await checkDone;

    if (marker) {
      return marker.fingerprint === sourceFingerprint
        ? { status: 'already_migrated', fingerprint: sourceFingerprint }
        : { status: 'conflict', reason: 'Nguồn dữ liệu khác với lần chuyển đổi đã ghi nhận.' };
    }
    if (recordCount + householdCount + folderCount > 0) {
      return { status: 'conflict', reason: 'IndexedDB đích đã có dữ liệu; không ghi đè.' };
    }

    if (validateSource && validateSource() !== true) {
      return { status: 'source_changed', reason: 'Nguồn localStorage đã thay đổi ngay trước khi ghi IndexedDB.' };
    }
    const tx = db.transaction(STORE_NAMES, 'readwrite');
    const writeDone = transactionDone(tx);
    const recordsStore = tx.objectStore('records');
    const householdsStore = tx.objectStore('households');
    const foldersStore = tx.objectStore('folders');
    try {
      snapshot.records.forEach(record => recordsStore.add(record));
      snapshot.households.forEach(household => householdsStore.add(household));
      snapshot.folders.forEach(name => foldersStore.add({ name }));
      tx.objectStore('meta').add({
        key: 'legacy-localstorage-migration',
        fingerprint: sourceFingerprint,
        migrated_at: new Date().toISOString(),
        record_count: snapshot.records.length,
        household_count: snapshot.households.length,
        folder_count: snapshot.folders.length,
        mode: 'copy-only'
      });
    } catch (error) {
      // A synchronous DataCloneError (or other request-queueing failure) must
      // abort the whole write transaction, including any earlier queued adds.
      try { tx.abort(); } catch { /* transaction may already be inactive */ }
      await writeDone.catch(() => {});
      throw error;
    }
    try {
      await writeDone;
    } catch (error) {
      // Another tab may have completed a competing copy-only migration after
      // our initial empty-target check. Re-read the marker before deciding
      // whether this is an idempotent retry or a genuine source conflict.
      const recovery = db.transaction(['meta'], 'readonly');
      const recoveryDone = transactionDone(recovery);
      const markerAfterFailure = await requestResult(
        recovery.objectStore('meta').get('legacy-localstorage-migration')
      );
      await recoveryDone;
      if (markerAfterFailure) {
        return markerAfterFailure.fingerprint === sourceFingerprint
          ? { status: 'already_migrated', fingerprint: sourceFingerprint }
          : { status: 'conflict', reason: 'Một nguồn dữ liệu khác đã được chuyển đổi đồng thời.' };
      }
      throw error;
    }
    return { status: 'copied', fingerprint: sourceFingerprint };
  } finally {
    db.close();
  }
}

function keyed(values, key) {
  return new Map(values.map(value => [value[key], value]));
}

function compareEntities(expected, actual, key) {
  const left = keyed(expected, key);
  const right = keyed(actual, key);
  const missing = [...left.keys()].filter(id => !right.has(id));
  const unexpected = [...right.keys()].filter(id => !left.has(id));
  const changed = [...left.keys()].filter(id => right.has(id) &&
    JSON.stringify(canonicalize(left.get(id))) !== JSON.stringify(canonicalize(right.get(id))));
  return { ok: !missing.length && !unexpected.length && !changed.length, missing, unexpected, changed };
}


export function compareSnapshots(expectedInput, actualInput) {
  const expected = normalizeSnapshot(expectedInput);
  const actual = normalizeSnapshot(actualInput);
  const records = compareEntities(expected.records, actual.records, 'id');
  const households = compareEntities(expected.households, actual.households, 'household_id');
  const folders = compareEntities(
    expected.folders.map(name => ({ name })),
    actual.folders.map(name => ({ name })),
    'name'
  );
  return {
    ok: records.ok && households.ok && folders.ok && fingerprint(expected) === fingerprint(actual),
    records, households, folders,
    expected_fingerprint: fingerprint(expected),
    actual_fingerprint: fingerprint(actual),
    record_count_expected: expected.records.length,
    record_count_actual: actual.records.length,
    household_count_expected: expected.households.length,
    household_count_actual: actual.households.length,
    folder_count_expected: expected.folders.length,
    folder_count_actual: actual.folders.length
  };
}

function hasGpsPair(value) {
  return value && Number.isFinite(value.lat) && Number.isFinite(value.lon);
}

export function createMigrationAcceptanceReport(expectedInput, actualInput) {
  const expected = normalizeSnapshot(expectedInput);
  const actual = normalizeSnapshot(actualInput);
  const comparison = compareSnapshots(expected, actual);
  const summarize = snapshot => {
    const householdIds = new Set(snapshot.households.map(h => h.household_id));
    const recordsWithExifGps = snapshot.records.filter(r => hasGpsPair(r.exif)).length;
    const recordsWithDeviceGps = snapshot.records.filter(r => hasGpsPair(r.device)).length;
    const recordsWithSelectedGps = snapshot.records.filter(r =>
      (Number.isFinite(r.lat) && Number.isFinite(r.lon)) ||
      hasGpsPair(r.selectedGps) || hasGpsPair(r.selected_gps)
    ).length;
    const recordsWithThumbnail = snapshot.records.filter(r =>
      typeof r.thumb === 'string' && r.thumb.startsWith('data:image/')
    ).length;
    const recordsLinkedToHousehold = snapshot.records.filter(r =>
      typeof r.householdId === 'string' && householdIds.has(r.householdId)
    ).length;
    const recordsWithDanglingHousehold = snapshot.records.filter(r =>
      typeof r.householdId === 'string' && r.householdId && !householdIds.has(r.householdId)
    ).length;
    return {
      records: snapshot.records.length,
      households: snapshot.households.length,
      folders: snapshot.folders.length,
      recordsWithExifGps,
      recordsWithDeviceGps,
      recordsWithSelectedGps,
      recordsWithThumbnail,
      recordsLinkedToHousehold,
      recordsWithDanglingHousehold,
      householdsWithRiskReview: snapshot.households.filter(h => !!h.risk_review).length,
      householdsWithPriorityAssessment: snapshot.households.filter(h => !!h.priority_assessment).length,
      householdsWithPriorityDraft: snapshot.households.filter(h =>
        h.priority_assessment?.status === 'draft'
      ).length,
      coordinateReviewHistoryEntries: snapshot.records.reduce((sum, r) =>
        sum + (Array.isArray(r.coordinateReviewHistory) ? r.coordinateReviewHistory.length : 0), 0)
    };
  };
  const expectedSummary = summarize(expected);
  const actualSummary = summarize(actual);
  const categories = ['records','households','folders','recordsWithExifGps','recordsWithDeviceGps',
    'recordsWithSelectedGps','recordsWithThumbnail','recordsLinkedToHousehold',
    'recordsWithDanglingHousehold','householdsWithRiskReview','householdsWithPriorityAssessment',
    'householdsWithPriorityDraft','coordinateReviewHistoryEntries'];
  const summaryDifferences = categories.filter(key => expectedSummary[key] !== actualSummary[key])
    .map(key => ({ field: key, expected: expectedSummary[key], actual: actualSummary[key] }));
  return {
    passed: comparison.ok && summaryDifferences.length === 0,
    generated_at: new Date().toISOString(),
    expected: expectedSummary,
    actual: actualSummary,
    summary_differences: summaryDifferences,
    // Privacy-safe diagnostics: expose mismatch counts, never household IDs,
    // record IDs, notes, coordinates, image payloads or other entity contents.
    entity_comparison: {
      records: {
        ok: comparison.records.ok,
        missing_count: comparison.records.missing.length,
        unexpected_count: comparison.records.unexpected.length,
        changed_count: comparison.records.changed.length
      },
      households: {
        ok: comparison.households.ok,
        missing_count: comparison.households.missing.length,
        unexpected_count: comparison.households.unexpected.length,
        changed_count: comparison.households.changed.length
      },
      folders: {
        ok: comparison.folders.ok,
        missing_count: comparison.folders.missing.length,
        unexpected_count: comparison.folders.unexpected.length,
        changed_count: comparison.folders.changed.length
      }
    },
    fingerprints: {
      expected: comparison.expected_fingerprint,
      actual: comparison.actual_fingerprint,
      algorithm: 'dual-32-bit-FNV-1a',
      note: 'Fingerprint phát hiện thay đổi ngoài ý muốn; không phải chữ ký mật mã hoặc checksum SHA-256.'
    }
  };
}


export async function createSnapshotIntegrityManifest(input) {
  const snapshot = normalizeSnapshot(input);
  if (!globalThis.crypto?.subtle) {
    return { supported: false, ok: false, algorithm: 'SHA-256', error: 'Web Crypto SHA-256 không khả dụng.' };
  }
  const canonical = canonicalSnapshot(snapshot);
  const digest = await globalThis.crypto.subtle.digest('SHA-256', new TextEncoder().encode(canonical));
  const sha256 = [...new Uint8Array(digest)].map(value => value.toString(16).padStart(2, '0')).join('');
  return {
    supported: true, ok: true, algorithm: 'SHA-256', sha256,
    counts: { records: snapshot.records.length, households: snapshot.households.length, folders: snapshot.folders.length },
    canonical_bytes: new TextEncoder().encode(canonical).byteLength
  };
}

export async function compareSnapshotIntegrityManifests(expected, snapshotInput) {
  if (!expected?.supported || !expected?.ok || expected.algorithm !== 'SHA-256') {
    return { supported: false, ok: false, reason: 'Backup thiếu manifest SHA-256 hợp lệ cho toàn bộ snapshot.' };
  }
  const actual = await createSnapshotIntegrityManifest(snapshotInput);
  if (!actual.supported || !actual.ok) return actual;
  const countsMatch = ['records', 'households', 'folders'].every(key =>
    expected.counts?.[key] === actual.counts[key]);
  return {
    supported: true, ok: expected.sha256 === actual.sha256 && countsMatch,
    algorithm: 'SHA-256', expected_sha256: expected.sha256, actual_sha256: actual.sha256,
    expected_counts: expected.counts || null, actual_counts: actual.counts,
    counts_match: countsMatch
  };
}

export async function createMediaIntegrityReport(input) {
  const snapshot = normalizeSnapshot(input);
  if (!globalThis.crypto?.subtle || typeof fetch !== 'function') {
    return { supported: false, ok: false, algorithm: 'SHA-256', error: 'Trình duyệt không hỗ trợ Web Crypto SHA-256 hoặc giải mã data URL.' };
  }
  const manifest = [];
  const invalid = [];
  for (const record of [...snapshot.records].sort((a, b) => a.id.localeCompare(b.id))) {
    const dataUrl = record.thumb;
    if (typeof dataUrl !== 'string' || !dataUrl.startsWith('data:image/')) continue;
    try {
      const response = await fetch(dataUrl);
      if (!response.ok) throw new Error('Không giải mã được data URL.');
      const bytes = await response.arrayBuffer();
      const digest = await globalThis.crypto.subtle.digest('SHA-256', bytes);
      const sha256 = [...new Uint8Array(digest)].map(value => value.toString(16).padStart(2, '0')).join('');
      const mime = dataUrl.slice(5, dataUrl.indexOf(';') > -1 ? dataUrl.indexOf(';') : dataUrl.indexOf(','));
      manifest.push({ record_id: record.id, mime_type: mime, byte_size: bytes.byteLength, sha256 });
    } catch (error) {
      invalid.push({ record_id: record.id, error: error?.message || 'Không thể tạo checksum.' });
    }
  }
  return {
    supported: true,
    ok: invalid.length === 0,
    algorithm: 'SHA-256',
    image_count: manifest.length,
    total_bytes: manifest.reduce((sum, item) => sum + item.byte_size, 0),
    invalid,
    manifest
  };
}

export function compareMediaManifests(expected, actual) {
  if (!expected?.supported || !actual?.supported) {
    return { supported: false, ok: false, reason: 'Không thể xác minh SHA-256 ở một trong hai phía.' };
  }
  const left = new Map(expected.manifest.map(item => [item.record_id, item]));
  const right = new Map(actual.manifest.map(item => [item.record_id, item]));
  const missing = [...left.keys()].filter(id => !right.has(id));
  const unexpected = [...right.keys()].filter(id => !left.has(id));
  const changed = [...left.keys()].filter(id => right.has(id) &&
    (left.get(id).sha256 !== right.get(id).sha256 ||
     left.get(id).byte_size !== right.get(id).byte_size ||
     left.get(id).mime_type !== right.get(id).mime_type));
  const invalid = [...(expected.invalid || []), ...(actual.invalid || [])];
  return {
    supported: true,
    ok: !missing.length && !unexpected.length && !changed.length && !invalid.length,
    algorithm: 'SHA-256',
    expected_image_count: expected.image_count,
    actual_image_count: actual.image_count,
    expected_total_bytes: expected.total_bytes,
    actual_total_bytes: actual.total_bytes,
    missing, unexpected, changed, invalid
  };
}

export async function writeMigrationVerification(status) {
  const db = await openDatabase();
  try {
    const tx = db.transaction(['meta'], 'readwrite');
    const done = transactionDone(tx);
    tx.objectStore('meta').put({
      key: 'legacy-localstorage-migration-verification',
      status: status.ok ? 'verified' : 'verification_failed',
      verified_at: new Date().toISOString(),
      expected_fingerprint: status.expected_fingerprint,
      actual_fingerprint: status.actual_fingerprint
    });
    await done;
  } finally { db.close(); }
}

export async function migrateAndVerifySnapshot(sourceInput, backupEnvelope, options = {}) {
  const source = normalizeSnapshot(sourceInput);
  if (!backupEnvelope || backupEnvelope.project !== 'NAM PHUOC 2027' ||
      !['PHOTO-TO-GIS-1.5', 'PHOTO-TO-GIS-1.4'].includes(backupEnvelope.schema)) {
    throw new TypeError('File backup không đúng dự án hoặc schema được hỗ trợ.');
  }
  const backup = normalizeSnapshot(backupEnvelope);
  const backupCheck = compareSnapshots(source, backup);
  if (!backupCheck.ok) {
    return { status: 'backup_mismatch', backup_verification: backupCheck, source_untouched: true };
  }
  const migration = await migrateLegacySnapshot(source, options);
  if (migration.status === 'source_changed') {
    return { status: 'source_changed', migration, source_untouched: true };
  }
  if (migration.status === 'conflict') {
    // A prior successful copy may already occupy the destination. Trust the
    // actual full snapshot comparison, not the marker alone, before deciding
    // whether this is a safe idempotent re-verification.
    const existing = await getSnapshot();
    if (!compareSnapshots(source, existing).ok) {
      return { status: 'conflict', migration, source_untouched: true };
    }
  }
  const verification = await verifySnapshot(source);
  const sourceMedia = await createMediaIntegrityReport(source);
  const targetSnapshot = await getSnapshot();
  const targetMedia = await createMediaIntegrityReport(targetSnapshot);
  const mediaVerification = compareMediaManifests(sourceMedia, targetMedia);
  verification.media = mediaVerification;
  verification.ok = verification.ok && mediaVerification.ok;
  await writeMigrationVerification(verification);
  return {
    status: verification.ok ? 'verified' : 'verification_failed',
    migration, verification, media_verification: mediaVerification,
    media_manifest: { source: sourceMedia, target: targetMedia },
    source_untouched: true,
    recovery: verification.ok ? null : 'Giữ nguyên localStorage và IndexedDB để kiểm tra thủ công; không tự động xóa hoặc rollback.'
  };
}


/**
 * Restore a portable project backup into an empty IndexedDB database only.
 * Never clears, overwrites, or merges an existing target.
 */
export async function restoreBackupToEmptyDatabase(backupEnvelope) {
  if (!backupEnvelope || backupEnvelope.project !== 'NAM PHUOC 2027' ||
      !['PHOTO-TO-GIS-1.5', 'PHOTO-TO-GIS-1.4'].includes(backupEnvelope.schema)) {
    throw new TypeError('File backup không đúng dự án hoặc schema được hỗ trợ.');
  }
  const snapshot = normalizeSnapshot(backupEnvelope);
  const snapshotCheck = await compareSnapshotIntegrityManifests(backupEnvelope.snapshot_manifest, snapshot);
  if (!snapshotCheck.supported || !snapshotCheck.ok) {
    return { status: 'backup_snapshot_mismatch', snapshot_verification: snapshotCheck, target_untouched: true };
  }
  const sourceMedia = await createMediaIntegrityReport(snapshot);
  if (!sourceMedia.supported || !sourceMedia.ok) {
    return { status: 'backup_media_invalid', media_verification: sourceMedia, target_untouched: true };
  }
  if (!backupEnvelope.media_manifest?.supported || !backupEnvelope.media_manifest?.ok) {
    return { status: 'backup_manifest_missing', target_untouched: true,
      reason: 'Backup thiếu manifest SHA-256 được tạo lúc xuất; không thể xác nhận ảnh có bị thay đổi trước phục hồi.' };
  }
  const backupMediaCheck = compareMediaManifests(backupEnvelope.media_manifest, sourceMedia);
  if (!backupMediaCheck.ok) {
    return { status: 'backup_media_mismatch', media_verification: backupMediaCheck, target_untouched: true };
  }
  const db = await openDatabase();
  try {
    const check = db.transaction(STORE_NAMES, 'readonly');
    const checkDone = transactionDone(check);
    const [recordCount, householdCount, folderCount, migrationMarker, restoreMarker] = await Promise.all([
      requestResult(check.objectStore('records').count()),
      requestResult(check.objectStore('households').count()),
      requestResult(check.objectStore('folders').count()),
      requestResult(check.objectStore('meta').get('legacy-localstorage-migration')),
      requestResult(check.objectStore('meta').get('portable-backup-restore'))
    ]);
    await checkDone;
    if (recordCount + householdCount + folderCount > 0 || migrationMarker || restoreMarker) {
      return {
        status: 'target_not_empty',
        counts: { records: recordCount, households: householdCount, folders: folderCount },
        target_untouched: true
      };
    }

    const tx = db.transaction(STORE_NAMES, 'readwrite');
    const done = transactionDone(tx);
    try {
      snapshot.records.forEach(record => tx.objectStore('records').add(record));
      snapshot.households.forEach(household => tx.objectStore('households').add(household));
      snapshot.folders.forEach(name => tx.objectStore('folders').add({ name }));
      tx.objectStore('meta').add({
        key: 'portable-backup-restore',
        status: 'restore_started',
        restored_at: new Date().toISOString(),
        record_count: snapshot.records.length,
        household_count: snapshot.households.length,
        folder_count: snapshot.folders.length,
        source_exported_at: backupEnvelope.exported_at || null,
        source_schema: backupEnvelope.schema
      });
    } catch (error) {
      try { tx.abort(); } catch { /* transaction may already be inactive */ }
      await done.catch(() => {});
      throw error;
    }
    await done;
  } finally {
    db.close();
  }

  const verification = await verifySnapshot(snapshot);
  const targetMedia = await createMediaIntegrityReport(await getSnapshot());
  const mediaVerification = compareMediaManifests(sourceMedia, targetMedia);
  verification.media = mediaVerification;
  verification.ok = verification.ok && mediaVerification.ok;
  const verifyDb = await openDatabase();
  try {
    const tx = verifyDb.transaction(['meta'], 'readwrite');
    const done = transactionDone(tx);
    tx.objectStore('meta').put({
      key: 'portable-backup-restore',
      status: verification.ok ? 'restored_verified' : 'restored_verification_failed',
      verified_at: new Date().toISOString(),
      expected_fingerprint: verification.expected_fingerprint,
      actual_fingerprint: verification.actual_fingerprint,
      media_sha256_ok: mediaVerification.ok
    });
    await done;
  } finally {
    verifyDb.close();
  }
  return {
    status: verification.ok ? 'restored_verified' : 'restored_verification_failed',
    verification,
    media_verification: mediaVerification,
    target_untouched: false,
    recovery: verification.ok ? null : 'Không xóa IndexedDB hoặc backup. Giữ nguyên hai bản và điều tra sai khác.'
  };
}

export async function verifySnapshot(input) {
  const expected = normalizeSnapshot(input);
  const actual = await getSnapshot();
  const records = compareEntities(expected.records, actual.records, 'id');
  const households = compareEntities(expected.households, actual.households, 'household_id');
  const folders = compareEntities(
    expected.folders.map(name => ({ name })),
    actual.folders.map(name => ({ name })),
    'name'
  );
  const expectedFingerprint = fingerprint(expected);
  const actualFingerprint = fingerprint(actual);
  return {
    ok: records.ok && households.ok && folders.ok && expectedFingerprint === actualFingerprint,
    records,
    households,
    folders,
    expected_fingerprint: expectedFingerprint,
    actual_fingerprint: actualFingerprint,
    record_count_expected: expected.records.length,
    record_count_actual: actual.records.length,
    household_count_expected: expected.households.length,
    household_count_actual: actual.households.length,
    folder_count_expected: expected.folders.length,
    folder_count_actual: actual.folders.length
  };
}
