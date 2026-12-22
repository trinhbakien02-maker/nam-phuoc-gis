import { test, expect } from '@playwright/test';

test('copies a legacy snapshot to IndexedDB and verifies all entity IDs', async ({ page }) => {
  await page.goto('/');
  const result = await page.evaluate(async () => {
    const store = await import('/src/storage/indexeddb-store.js');
    const snapshot = {
      records: [{
        id: 'idb-record-001',
        householdId: 'HH-IDB-001',
        exif: { lat: 15.891, lon: 108.231 },
        device: { lat: 15.89, lon: 108.23, accuracy: 9 },
        coordinateReviewHistory: [{ action: 'DEVICE_GPS' }],
        thumb: 'data:image/jpeg;base64,c3ludGhldGlj'
      }],
      households: [{
        household_id: 'HH-IDB-001',
        household_code: 'IDB-001',
        risk_review: { review_status: 'needs_followup' },
        priority_assessment: { status: 'draft' }
      }],
      folders: ['Khảo sát chung', 'Khảo sát thiết kế']
    };
    const migration = await store.migrateLegacySnapshot(snapshot);
    const verification = await store.verifySnapshot(snapshot);
    const saved = await store.getSnapshot();
    return { migration, verification, saved };
  });
  expect(result.migration.status).toBe('copied');
  expect(result.verification.ok).toBe(true);
  expect(result.saved.records[0].exif.lat).toBe(15.891);
  expect(result.saved.records[0].device.accuracy).toBe(9);
  expect(result.saved.records[0].coordinateReviewHistory[0].action).toBe('DEVICE_GPS');
  expect(result.saved.records[0].thumb).toBe('data:image/jpeg;base64,c3ludGhldGlj');
  expect(result.saved.households[0].risk_review.review_status).toBe('needs_followup');
  expect(result.saved.households[0].priority_assessment.status).toBe('draft');
  expect(result.saved.folders.sort()).toEqual(['Khảo sát chung', 'Khảo sát thiết kế'].sort());
});

test('migration preserves exact folder labels while detecting normalized duplicates', async ({ page }) => {
  await page.goto('/');
  const result = await page.evaluate(async () => {
    const store = await import('/src/storage/indexeddb-store.js');
    const source = { records: [], households: [], folders: [' Khảo sát chung '] };
    const copied = await store.migrateLegacySnapshot(source);
    const saved = await store.getSnapshot();
    let duplicateRejected = false;
    try {
      await store.migrateLegacySnapshot({
        records: [], households: [], folders: ['Khảo sát chung', ' khảo sát chung ']
      });
    } catch (error) {
      duplicateRejected = /trùng nhau sau chuẩn hóa/.test(error.message);
    }
    return { copied, saved, duplicateRejected };
  });
  expect(result.copied.status).toBe('copied');
  expect(result.saved.folders).toEqual([' Khảo sát chung ']);
  expect(result.duplicateRejected).toBe(true);
});

test('IndexedDB migration is idempotent and refuses a different source snapshot', async ({ page }) => {
  await page.goto('/');
  const result = await page.evaluate(async () => {
    const store = await import('/src/storage/indexeddb-store.js');
    const original = { records: [{ id: 'same-id' }], households: [], folders: ['Khảo sát chung'] };
    const changed = { records: [{ id: 'different-id' }], households: [], folders: ['Khảo sát chung'] };
    const first = await store.migrateLegacySnapshot(original);
    const repeat = await store.migrateLegacySnapshot(original);
    const conflict = await store.migrateLegacySnapshot(changed);
    const after = await store.getSnapshot();
    return { first, repeat, conflict, after };
  });
  expect(result.first.status).toBe('copied');
  expect(result.repeat.status).toBe('already_migrated');
  expect(result.conflict.status).toBe('conflict');
  expect(result.after.records.map(r => r.id)).toEqual(['same-id']);
});

test('migration aborts all queued writes when a record cannot be cloned', async ({ page }) => {
  await page.goto('/');
  const result = await page.evaluate(async () => {
    const store = await import('/src/storage/indexeddb-store.js');
    const source = {
      records: [
        { id: 'queued-valid-record' },
        { id: 'uncloneable-record', invalid: () => 'not structured-cloneable' }
      ],
      households: [{ household_id: 'queued-household' }],
      folders: ['Queued folder']
    };
    let rejected = false;
    let message = '';
    try { await store.migrateLegacySnapshot(source); }
    catch (error) { rejected = true; message = error.name; }
    const saved = await store.getSnapshot();
    return { rejected, message, saved };
  });
  expect(result.rejected).toBe(true);
  expect(result.message).toBe('DataCloneError');
  expect(result.saved.records).toHaveLength(0);
  expect(result.saved.households).toHaveLength(0);
  expect(result.saved.folders).toHaveLength(0);
});

test('IndexedDB migration rejects malformed legacy data before writing', async ({ page }) => {
  await page.goto('/');
  const result = await page.evaluate(async () => {
    const store = await import('/src/storage/indexeddb-store.js');
    try {
      await store.migrateLegacySnapshot({ records: [{ id: '' }], households: [], folders: [] });
      return { rejected: false, snapshot: await store.getSnapshot() };
    } catch (error) {
      return { rejected: true, message: error.message, snapshot: await store.getSnapshot() };
    }
  });
  expect(result.rejected).toBe(true);
  expect(result.snapshot.records).toHaveLength(0);
});


test('content verification detects changed thumbnail and preserves useful mismatch IDs', async ({ page }) => {
  await page.goto('/');
  const result = await page.evaluate(async () => {
    const store = await import('/src/storage/indexeddb-store.js');
    const snapshot = {
      records: [{ id: 'content-record', thumb: 'data:image/jpeg;base64,AAAA', exif: { lat: 15.8, lon: 108.3 } }],
      households: [{ household_id: 'content-household', notes: 'field note' }],
      folders: ['Khảo sát chung']
    };
    await store.migrateLegacySnapshot(snapshot);
    const db = await store.openDatabase();
    const tx = db.transaction(['records'], 'readwrite');
    tx.objectStore('records').put({ ...snapshot.records[0], thumb: 'data:image/jpeg;base64,BBBB' });
    await new Promise((resolve, reject) => {
      tx.oncomplete = resolve;
      tx.onabort = () => reject(tx.error);
      tx.onerror = () => reject(tx.error);
    });
    db.close();
    return store.verifySnapshot(snapshot);
  });
  expect(result.ok).toBe(false);
  expect(result.records.changed).toEqual(['content-record']);
  expect(result.households.changed).toEqual([]);
});

test('canonical migration fingerprint ignores object property order and rejects duplicate IDs', async ({ page }) => {
  await page.goto('/');
  const result = await page.evaluate(async () => {
    const store = await import('/src/storage/indexeddb-store.js');
    const original = {
      records: [{ id: 'stable-record', exif: { lat: 15.8, lon: 108.3 }, thumb: 'data:image/jpeg;base64,AAAA' }],
      households: [{ household_id: 'stable-household', household_code: 'NP-01' }],
      folders: ['Khảo sát chung']
    };
    const reordered = {
      folders: ['Khảo sát chung'],
      households: [{ household_code: 'NP-01', household_id: 'stable-household' }],
      records: [{ thumb: 'data:image/jpeg;base64,AAAA', exif: { lon: 108.3, lat: 15.8 }, id: 'stable-record' }]
    };
    const first = await store.migrateLegacySnapshot(original);
    const repeat = await store.migrateLegacySnapshot(reordered);
    let duplicateRejected = false;
    try {
      await store.migrateLegacySnapshot({
        records: [{ id: 'duplicate' }, { id: 'duplicate' }],
        households: [],
        folders: []
      });
    } catch (error) {
      duplicateRejected = /trùng khóa/.test(error.message);
    }
    return { first, repeat, duplicateRejected, snapshot: await store.getSnapshot() };
  });
  expect(result.first.status).toBe('copied');
  expect(result.repeat.status).toBe('already_migrated');
  expect(result.duplicateRejected).toBe(true);
  expect(result.snapshot.records).toHaveLength(1);
});


test('migration preflight is read-only and reports source integrity, image size and quota', async ({ page }) => {
  await page.goto('/');
  const result = await page.evaluate(async () => {
    const { createMigrationPreview, createBackupEnvelope } = await import('/src/storage/migration-preview.js');
    const values = new Map([
      ['np27_gis_v12', JSON.stringify([
        { id: 'preview-1', lat: 15.8, lon: 108.3, thumb: 'data:image/jpeg;base64,QUJDRA==' },
        { id: 'preview-2', lat: 15.9, lon: 108.4 }
      ])],
      ['np27_gis_v12_households', JSON.stringify([{ household_id: 'house-1', notes: 'private note' }])],
      ['np27_gis_v12_folders', JSON.stringify(['Khảo sát chung'])]
    ]);
    const storage = {
      getItem(key) { return values.has(key) ? values.get(key) : null; },
      setItem() { throw new Error('write attempted'); },
      removeItem() { throw new Error('delete attempted'); }
    };
    const before = [...values.entries()];
    const preview = await createMigrationPreview({
      storage,
      estimate: async () => ({ usage: 1200, quota: 9000 })
    });
    const backup = createBackupEnvelope(preview);
    return {
      preview,
      backup,
      unchanged: JSON.stringify(before) === JSON.stringify([...values.entries()])
    };
  });
  expect(result.preview.preview_only).toBe(true);
  expect(result.preview.writes_performed).toBe(false);
  expect(result.preview.ready_for_operator_review).toBe(true);
  expect(result.preview.counts.records).toBe(2);
  expect(result.preview.counts.recordsWithGps).toBe(2);
  expect(result.preview.counts.recordsWithThumbnail).toBe(1);
  expect(result.preview.storageEstimate).toEqual({ usage: 1200, quota: 9000 });
  expect(result.backup.records[0].thumb).toContain('base64');
  expect(result.backup.households[0].notes).toBe('private note');
  expect(result.unchanged).toBe(true);
});

test('migration preflight blocks a missing legacy records source but accepts an explicitly empty source', async ({ page }) => {
  await page.goto('/');
  const result = await page.evaluate(async () => {
    const { createMigrationPreview } = await import('/src/storage/migration-preview.js');
    const missing = await createMigrationPreview({
      storage: { getItem: () => null },
      estimate: async () => ({})
    });
    const empty = await createMigrationPreview({
      storage: { getItem: key => key === 'np27_gis_v12' ? '[]' : null },
      estimate: async () => ({})
    });
    return { missing, empty };
  });
  expect(result.missing.ready_for_operator_review).toBe(false);
  expect(result.missing.validation.missingRecordsSource).toBe(1);
  expect(result.empty.ready_for_operator_review).toBe(true);
  expect(result.empty.validation.missingRecordsSource).toBe(0);
});

test('migration preflight blocks malformed data and duplicate identities', async ({ page }) => {
  await page.goto('/');
  const result = await page.evaluate(async () => {
    const { createMigrationPreview } = await import('/src/storage/migration-preview.js');
    const storage = {
      getItem(key) {
        if (key === 'np27_gis_v12') return JSON.stringify([{ id: 'duplicate' }, { id: 'duplicate' }]);
        if (key === 'np27_gis_v12_households') return JSON.stringify([{ household_id: 'h1' }, { household_id: 'h1' }]);
        if (key === 'np27_gis_v12_folders') return JSON.stringify(['Khảo sát chung', ' khảo sát chung ']);
        return null;
      }
    };
    const report = await createMigrationPreview({ storage, estimate: async () => ({}) });
    let malformedRejected = false;
    try {
      await createMigrationPreview({ storage: { getItem: () => '{bad json' }, estimate: async () => ({}) });
    } catch (error) { malformedRejected = /JSON hợp lệ/.test(error.message); }
    return { report, malformedRejected };
  });
  expect(result.report.ready_for_operator_review).toBe(false);
  expect(result.report.validation.duplicateRecordIds).toBe(1);
  expect(result.report.validation.duplicateHouseholdIds).toBe(1);
  expect(result.report.validation.duplicateFolders).toBe(1);
  expect(result.malformedRejected).toBe(true);
});


test('migration acceptance report compares field evidence and assessment counts', async ({ page }) => {
  await page.goto('/');
  const result = await page.evaluate(async () => {
    const store = await import('/src/storage/indexeddb-store.js');
    const snapshot = {
      records: [
        { id: 'report-1', householdId: 'report-house-1',
          exif: { lat: 15.8, lon: 108.3 }, device: { lat: 15.81, lon: 108.31 },
          lat: 15.8, lon: 108.3, thumb: 'data:image/jpeg;base64,AAAA',
          coordinateReviewHistory: [{ action: 'KEEP_EXIF' }] },
        { id: 'report-2', householdId: 'missing-household', thumb: 'data:image/jpeg;base64,BBBB' }
      ],
      households: [
        { household_id: 'report-house-1', risk_review: { review_status: 'reviewed' },
          priority_assessment: { status: 'draft' } }
      ],
      folders: ['Khảo sát chung']
    };
    return store.createMigrationAcceptanceReport(snapshot, snapshot);
  });
  expect(result.passed).toBe(true);
  expect(result.expected.records).toBe(2);
  expect(result.expected.recordsWithExifGps).toBe(1);
  expect(result.expected.recordsWithDeviceGps).toBe(1);
  expect(result.expected.recordsWithThumbnail).toBe(2);
  expect(result.expected.recordsLinkedToHousehold).toBe(1);
  expect(result.expected.recordsWithDanglingHousehold).toBe(1);
  expect(result.expected.householdsWithRiskReview).toBe(1);
  expect(result.expected.householdsWithPriorityDraft).toBe(1);
  expect(result.expected.coordinateReviewHistoryEntries).toBe(1);
});

test('backup-gated migration verifies copy and records verification status without touching source', async ({ page }) => {
  await page.goto('/');
  const result = await page.evaluate(async () => {
    const store = await import('/src/storage/indexeddb-store.js');
    const source = { records: [{ id: 'gated-1', thumb: 'data:image/jpeg;base64,AAAA' }], households: [{ household_id: 'gated-h1' }], folders: ['Khảo sát chung'] };
    const backup = { project: 'NAM PHUOC 2027', schema: 'PHOTO-TO-GIS-1.5', ...source };
    const localSource = JSON.stringify(source);
    const outcome = await store.migrateAndVerifySnapshot(source, backup);
    const db = await store.openDatabase();
    const tx = db.transaction(['meta'], 'readonly');
    const marker = await new Promise((resolve, reject) => {
      const request = tx.objectStore('meta').get('legacy-localstorage-migration-verification');
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    db.close();
    return { outcome, marker, localSourceAfter: JSON.stringify(source) };
  });
  expect(result.outcome.status).toBe('verified');
  expect(result.outcome.source_untouched).toBe(true);
  expect(result.outcome.verification.ok).toBe(true);
  expect(result.marker.status).toBe('verified');
  expect(result.localSourceAfter).toContain('gated-1');
});

test('backup-gated migration rejects a backup mismatch before creating IndexedDB records', async ({ page }) => {
  await page.goto('/');
  const result = await page.evaluate(async () => {
    const store = await import('/src/storage/indexeddb-store.js');
    const source = { records: [{ id: 'source-id' }], households: [], folders: ['Khảo sát chung'] };
    const backup = { project: 'NAM PHUOC 2027', schema: 'PHOTO-TO-GIS-1.5', records: [{ id: 'other-id' }], households: [], folders: ['Khảo sát chung'] };
    const outcome = await store.migrateAndVerifySnapshot(source, backup);
    return { outcome, snapshot: await store.getSnapshot() };
  });
  expect(result.outcome.status).toBe('backup_mismatch');
  expect(result.snapshot.records).toHaveLength(0);
});

test('backup-gated migration re-verifies an already migrated matching snapshot', async ({ page }) => {
  await page.goto('/');
  const result = await page.evaluate(async () => {
    const store = await import('/src/storage/indexeddb-store.js');
    const source = { records: [{ id: 'repeat-verified' }], households: [], folders: ['Khảo sát chung'] };
    const backup = { project: 'NAM PHUOC 2027', schema: 'PHOTO-TO-GIS-1.5', ...source };
    const first = await store.migrateAndVerifySnapshot(source, backup);
    const second = await store.migrateAndVerifySnapshot(source, backup);
    return { first, second };
  });
  expect(result.first.status).toBe('verified');
  expect(result.second.status).toBe('verified');
  expect(result.second.migration.status).toBe('already_migrated');
});


test('media integrity manifest verifies image bytes with SHA-256', async ({ page }) => {
  await page.goto('/');
  const result = await page.evaluate(async () => {
    const store = await import('/src/storage/indexeddb-store.js');
    const source = { records: [
      { id: 'media-a', thumb: 'data:image/png;base64,QUJD' },
      { id: 'media-b', thumb: 'data:image/jpeg;base64,REVG' },
      { id: 'no-image' }
    ], households: [], folders: [] };
    const identical = await store.createMediaIntegrityReport(source);
    const changed = await store.createMediaIntegrityReport({
      ...source,
      records: source.records.map(record => record.id === 'media-a'
        ? { ...record, thumb: 'data:image/png;base64,WFla' } : record)
    });
    return {
      identical,
      changed,
      comparison: store.compareMediaManifests(identical, changed)
    };
  });
  expect(result.identical.supported).toBe(true);
  expect(result.identical.ok).toBe(true);
  expect(result.identical.image_count).toBe(2);
  expect(result.identical.manifest[0].byte_size).toBe(3);
  expect(result.identical.manifest[0].sha256).toBe('b5d4045c3f466fa91fe2cc6abe79232a1a57cdf104f7a26e716e0a1e2789df78');
  expect(result.comparison.ok).toBe(false);
  expect(result.comparison.changed).toContain('media-a');
});

test('backup-gated migration includes SHA-256 media verification', async ({ page }) => {
  await page.goto('/');
  const result = await page.evaluate(async () => {
    const store = await import('/src/storage/indexeddb-store.js');
    const source = {
      records: [{ id: 'media-migrate', thumb: 'data:image/png;base64,QUJD' }],
      households: [], folders: []
    };
    const backup = { project: 'NAM PHUOC 2027', schema: 'PHOTO-TO-GIS-1.5', ...source };
    return store.migrateAndVerifySnapshot(source, backup);
  });
  expect(result.status).toBe('verified');
  expect(result.media_verification.algorithm).toBe('SHA-256');
  expect(result.media_verification.ok).toBe(true);
  expect(result.media_manifest.source.manifest[0].sha256)
    .toBe(result.media_manifest.target.manifest[0].sha256);
});


test('portable backup restores into empty IndexedDB and verifies all records and media bytes', async ({ page }) => {
  await page.goto('/');
  const result = await page.evaluate(async () => {
    const store = await import('/src/storage/indexeddb-store.js');
    const source = {
      records: [{
        id: 'restore-record-1', householdId: 'restore-house-1',
        exif: { lat: 15.8, lon: 108.3 }, device: { lat: 15.81, lon: 108.31 },
        lat: 15.8, lon: 108.3, thumb: 'data:image/png;base64,QUJD',
        coordinateReviewHistory: [{ action: 'KEEP_EXIF' }],
        surveyData: { flood_depth_cm: 35, water_level_m: 1.2 }
      }],
      households: [{
        household_id: 'restore-house-1',
        risk_review: { review_status: 'reviewed', evidence_note: 'Synthetic test evidence' },
        priority_assessment: { status: 'draft', scores: { C1: 10 } }
      }],
      folders: ['Khảo sát chung', 'Khảo sát thiết kế']
    };
    const backup = {
      project: 'NAM PHUOC 2027', schema: 'PHOTO-TO-GIS-1.5',
      exported_at: '2026-12-01T00:00:00.000Z', ...source
    };
    backup.snapshot_manifest = await store.createSnapshotIntegrityManifest(backup);
    backup.media_manifest = await store.createMediaIntegrityReport(backup);
    const outcome = await store.restoreBackupToEmptyDatabase(backup);
    const restored = await store.getSnapshot();
    return { outcome, restored };
  });
  expect(result.outcome.status).toBe('restored_verified');
  expect(result.outcome.verification.ok).toBe(true);
  expect(result.outcome.media_verification.ok).toBe(true);
  expect(result.restored.records[0].coordinateReviewHistory[0].action).toBe('KEEP_EXIF');
  expect(result.restored.records[0].exif.lat).toBe(15.8);
  expect(result.restored.records[0].device.lat).toBe(15.81);
  expect(result.restored.records[0].surveyData.flood_depth_cm).toBe(35);
  expect(result.restored.households[0].risk_review.review_status).toBe('reviewed');
  expect(result.restored.households[0].priority_assessment.status).toBe('draft');
  expect(result.restored.folders).toEqual(['Khảo sát chung', 'Khảo sát thiết kế']);
});

test('portable backup restore refuses a non-empty IndexedDB target without overwriting it', async ({ page }) => {
  await page.goto('/');
  const result = await page.evaluate(async () => {
    const store = await import('/src/storage/indexeddb-store.js');
    const existing = { records: [{ id: 'existing-record' }], households: [], folders: [] };
    await store.migrateLegacySnapshot(existing);
    const backup = {
      project: 'NAM PHUOC 2027', schema: 'PHOTO-TO-GIS-1.5',
      records: [{ id: 'restore-new-record' }], households: [], folders: []
    };
    backup.snapshot_manifest = await store.createSnapshotIntegrityManifest(backup);
    backup.media_manifest = await store.createMediaIntegrityReport(backup);
    const outcome = await store.restoreBackupToEmptyDatabase(backup);
    return { outcome, after: await store.getSnapshot() };
  });
  expect(result.outcome.status).toBe('target_not_empty');
  expect(result.outcome.target_untouched).toBe(true);
  expect(result.after.records.map(record => record.id)).toEqual(['existing-record']);
});

test('portable backup restore rejects unsupported project schema before touching IndexedDB', async ({ page }) => {
  await page.goto('/');
  const result = await page.evaluate(async () => {
    const store = await import('/src/storage/indexeddb-store.js');
    let rejected = false;
    try {
      await store.restoreBackupToEmptyDatabase({
        project: 'OTHER PROJECT', schema: 'PHOTO-TO-GIS-1.5',
        records: [], households: [], folders: []
      });
    } catch (error) { rejected = /không đúng dự án/.test(error.message); }
    return { rejected, snapshot: await store.getSnapshot() };
  });
  expect(result.rejected).toBe(true);
  expect(result.snapshot.records).toHaveLength(0);
  expect(result.snapshot.households).toHaveLength(0);
});


test('portable backup restore detects changed photo bytes against its export-time manifest', async ({ page }) => {
  await page.goto('/');
  const result = await page.evaluate(async () => {
    const store = await import('/src/storage/indexeddb-store.js');
    const original = {
      records: [{ id: 'tamper-photo', thumb: 'data:image/png;base64,QUJD' }],
      households: [], folders: []
    };
    const backup = {
      project: 'NAM PHUOC 2027', schema: 'PHOTO-TO-GIS-1.5', ...original,
      media_manifest: await store.createMediaIntegrityReport(original)
    };
    backup.snapshot_manifest = await store.createSnapshotIntegrityManifest(backup);
    backup.records[0].thumb = 'data:image/png;base64,WFla';
    const outcome = await store.restoreBackupToEmptyDatabase(backup);
    return { outcome, target: await store.getSnapshot() };
  });
  expect(result.outcome.status).toBe('backup_snapshot_mismatch');
  expect(result.outcome.target_untouched).toBe(true);
  expect(result.target.records).toHaveLength(0);
});

test('portable backup restore requires export-time SHA-256 manifest', async ({ page }) => {
  await page.goto('/');
  const result = await page.evaluate(async () => {
    const store = await import('/src/storage/indexeddb-store.js');
    const backup = {
      project: 'NAM PHUOC 2027', schema: 'PHOTO-TO-GIS-1.5',
      records: [{ id: 'no-manifest' }], households: [], folders: []
    };
    backup.snapshot_manifest = await store.createSnapshotIntegrityManifest(backup);
    const outcome = await store.restoreBackupToEmptyDatabase(backup);
    return { outcome, target: await store.getSnapshot() };
  });
  expect(result.outcome.status).toBe('backup_manifest_missing');
  expect(result.outcome.target_untouched).toBe(true);
  expect(result.target.records).toHaveLength(0);
});


test('portable backup restore verifies a multi-megabyte image payload', async ({ page }) => {
  await page.goto('/');
  const result = await page.evaluate(async () => {
    const store = await import('/src/storage/indexeddb-store.js');
    const bytes = new Uint8Array(4 * 1024 * 1024);
    for (let i = 0; i < bytes.length; i++) bytes[i] = i % 251;
    let binary = '';
    const chunk = 0x8000;
    for (let i = 0; i < bytes.length; i += chunk) {
      binary += String.fromCharCode(...bytes.subarray(i, Math.min(i + chunk, bytes.length)));
    }
    const encoded = btoa(binary);
    const source = {
      records: [{ id: 'large-photo', thumb: 'data:image/jpeg;base64,' + encoded }],
      households: [], folders: []
    };
    const backup = {
      project: 'NAM PHUOC 2027', schema: 'PHOTO-TO-GIS-1.5', ...source,
      media_manifest: await store.createMediaIntegrityReport(source)
    };
    backup.snapshot_manifest = await store.createSnapshotIntegrityManifest(backup);
    const outcome = await store.restoreBackupToEmptyDatabase(backup);
    return {
      status: outcome.status,
      media: outcome.media_verification,
      storedLength: (await store.getSnapshot()).records[0]?.thumb?.length
    };
  });
  expect(result.status).toBe('restored_verified');
  expect(result.media.ok).toBe(true);
  expect(result.media.expected_total_bytes).toBe(4 * 1024 * 1024);
  expect(result.storedLength).toBeGreaterThan(5 * 1024 * 1024);
});

test('restore transaction abort leaves no partial records or restore marker', async ({ page }) => {
  await page.goto('/');
  const result = await page.evaluate(async () => {
    const store = await import('/src/storage/indexeddb-store.js');
    const backup = {
      project: 'NAM PHUOC 2027', schema: 'PHOTO-TO-GIS-1.5',
      records: [{ id: 'would-be-partial' }, { id: 'clone-error', unsupported: () => 'not cloneable' }],
      households: [{ household_id: 'would-be-household' }], folders: ['Khảo sát chung']
    };
    backup.snapshot_manifest = await store.createSnapshotIntegrityManifest(backup);
    backup.media_manifest = await store.createMediaIntegrityReport(backup);
    let rejected = false;
    try { await store.restoreBackupToEmptyDatabase(backup); }
    catch (error) { rejected = error.name === 'DataCloneError'; }
    const snapshot = await store.getSnapshot();
    const db = await store.openDatabase();
    const tx = db.transaction(['meta'], 'readonly');
    const marker = await new Promise((resolve, reject) => {
      const request = tx.objectStore('meta').get('portable-backup-restore');
      request.onsuccess = () => resolve(request.result || null);
      request.onerror = () => reject(request.error);
    });
    db.close();
    return { rejected, snapshot, marker };
  });
  expect(result.rejected).toBe(true);
  expect(result.snapshot.records).toHaveLength(0);
  expect(result.snapshot.households).toHaveLength(0);
  expect(result.snapshot.folders).toHaveLength(0);
  expect(result.marker).toBeNull();
});


test('portable project backup rejects altered household and survey fields before restore', async ({ page }) => {
  await page.goto('/');
  const result = await page.evaluate(async () => {
    const store = await import('/src/storage/indexeddb-store.js');
    const original = {
      records: [{ id: 'integrity-record', surveyData: { flood_depth_cm: 20 } }],
      households: [{ household_id: 'integrity-house', name: 'Synthetic household', status: 'provisional' }],
      folders: ['Khảo sát chung']
    };
    const backup = {
      project: 'NAM PHUOC 2027', schema: 'PHOTO-TO-GIS-1.5', ...original,
      snapshot_manifest: await store.createSnapshotIntegrityManifest(original),
      media_manifest: await store.createMediaIntegrityReport(original)
    };
    backup.households[0].name = 'Altered synthetic household';
    backup.records[0].surveyData.flood_depth_cm = 99;
    const outcome = await store.restoreBackupToEmptyDatabase(backup);
    return { outcome, snapshot: await store.getSnapshot() };
  });
  expect(result.outcome.status).toBe('backup_snapshot_mismatch');
  expect(result.outcome.target_untouched).toBe(true);
  expect(result.outcome.snapshot_verification.ok).toBe(false);
  expect(result.snapshot.records).toHaveLength(0);
  expect(result.snapshot.households).toHaveLength(0);
});

test('snapshot SHA-256 manifest is stable across object key ordering and detects content edits', async ({ page }) => {
  await page.goto('/');
  const result = await page.evaluate(async () => {
    const store = await import('/src/storage/indexeddb-store.js');
    const first = { records: [{ id: 'stable', a: 1, b: 2 }], households: [{ household_id: 'h1', status: 'draft' }], folders: ['Khảo sát chung'] };
    const reordered = { folders: ['Khảo sát chung'], households: [{ status: 'draft', household_id: 'h1' }], records: [{ b: 2, id: 'stable', a: 1 }] };
    const manifest = await store.createSnapshotIntegrityManifest(first);
    const same = await store.compareSnapshotIntegrityManifests(manifest, reordered);
    const changed = await store.compareSnapshotIntegrityManifests(manifest, {
      ...first, households: [{ household_id: 'h1', status: 'verified' }]
    });
    return { manifest, same, changed };
  });
  expect(result.manifest.supported).toBe(true);
  expect(result.same.ok).toBe(true);
  expect(result.changed.ok).toBe(false);
});



test('combined project and media backup restores atomically with explicit record linkage', async ({ page }) => {
  await page.goto('/');
  const result = await page.evaluate(async () => {
    const store = await import('/src/storage/indexeddb-store.js');
    const media = await import('/src/storage/media-assets.js');
    const combined = await import('/src/storage/combined-backup-restore.js');
    const record = { id: 'combined-record-1', thumb: 'data:image/png;base64,QUJD', surveyData: { flood_depth_cm: 40 } };
    await media.storeMediaAsset({
      record_id: record.id, media_id: 'combined-media-1',
      blob: new Blob(['image-evidence'], { type: 'image/png' })
    });
    const projectBackup = {
      project: 'NAM PHUOC 2027', schema: 'PHOTO-TO-GIS-1.5',
      records: [record], households: [{ household_id: 'combined-house-1', status: 'provisional' }],
      folders: ['Khảo sát chung']
    };
    projectBackup.snapshot_manifest = await store.createSnapshotIntegrityManifest(projectBackup);
    projectBackup.media_manifest = await store.createMediaIntegrityReport(projectBackup);
    const mediaBackup = await media.createMediaBackupEnvelope();
    const db = await store.openDatabase();
    const tx = db.transaction(['records', 'households', 'folders', 'meta', 'media_assets'], 'readwrite');
    for (const name of ['records', 'households', 'folders', 'meta', 'media_assets']) tx.objectStore(name).clear();
    await new Promise((resolve, reject) => {
      tx.oncomplete = resolve; tx.onerror = () => reject(tx.error); tx.onabort = () => reject(tx.error);
    });
    db.close();
    const bundle = { project: 'NAM PHUOC 2027', project_backup: projectBackup, media_backup: mediaBackup };
    const preflight = await combined.inspectCombinedRestoreBundle(bundle);
    const restored = await combined.restoreCombinedBackupToEmptyDatabase(bundle);
    const snapshot = await store.getSnapshot();
    const asset = await media.getMediaAsset('combined-media-1');
    return { preflight, restored, snapshot, asset };
  });
  expect(result.preflight.valid).toBe(true);
  expect(result.preflight.linkage.linked_assets).toBe(1);
  expect(result.restored.status).toBe('restored_verified');
  expect(result.restored.media_assets_verification.ok).toBe(true);
  expect(result.snapshot.records[0].surveyData.flood_depth_cm).toBe(40);
  expect(result.snapshot.households[0].household_id).toBe('combined-house-1');
  expect(result.asset.integrity.ok).toBe(true);
});

test('combined restore rejects dangling media references before touching target', async ({ page }) => {
  await page.goto('/');
  const result = await page.evaluate(async () => {
    const store = await import('/src/storage/indexeddb-store.js');
    const media = await import('/src/storage/media-assets.js');
    const combined = await import('/src/storage/combined-backup-restore.js');
    await media.storeMediaAsset({
      record_id: 'record-not-in-snapshot', media_id: 'dangling-combined-media',
      blob: new Blob(['orphan'], { type: 'image/png' })
    });
    const projectBackup = {
      project: 'NAM PHUOC 2027', schema: 'PHOTO-TO-GIS-1.5',
      records: [{ id: 'valid-record' }], households: [], folders: []
    };
    projectBackup.snapshot_manifest = await store.createSnapshotIntegrityManifest(projectBackup);
    projectBackup.media_manifest = await store.createMediaIntegrityReport(projectBackup);
    const mediaBackup = await media.createMediaBackupEnvelope();
    const db = await store.openDatabase();
    const tx = db.transaction(['media_assets'], 'readwrite');
    tx.objectStore('media_assets').clear();
    await new Promise((resolve, reject) => {
      tx.oncomplete = resolve; tx.onerror = () => reject(tx.error); tx.onabort = () => reject(tx.error);
    });
    db.close();
    const outcome = await combined.restoreCombinedBackupToEmptyDatabase({
      project: 'NAM PHUOC 2027', project_backup: projectBackup, media_backup: mediaBackup
    });
    return { outcome, snapshot: await store.getSnapshot(), media: await media.getMediaStorageSummary() };
  });
  expect(result.outcome.status).toBe('bundle_invalid');
  expect(result.outcome.target_untouched).toBe(true);
  expect(result.outcome.preflight.linkage.dangling_assets).toHaveLength(1);
  expect(result.snapshot.records).toHaveLength(0);
  expect(result.media.count).toBe(0);
});

test('combined restore refuses target when any media asset already exists', async ({ page }) => {
  await page.goto('/');
  const result = await page.evaluate(async () => {
    const store = await import('/src/storage/indexeddb-store.js');
    const media = await import('/src/storage/media-assets.js');
    const combined = await import('/src/storage/combined-backup-restore.js');
    const projectBackup = {
      project: 'NAM PHUOC 2027', schema: 'PHOTO-TO-GIS-1.5',
      records: [{ id: 'incoming-record' }], households: [], folders: []
    };
    projectBackup.snapshot_manifest = await store.createSnapshotIntegrityManifest(projectBackup);
    projectBackup.media_manifest = await store.createMediaIntegrityReport(projectBackup);
    const mediaBackup = await media.createMediaBackupEnvelope();
    const db = await store.openDatabase();
    const tx = db.transaction(['media_assets'], 'readwrite');
    tx.objectStore('media_assets').clear();
    await new Promise((resolve, reject) => {
      tx.oncomplete = resolve; tx.onerror = () => reject(tx.error); tx.onabort = () => reject(tx.error);
    });
    db.close();
    await media.storeMediaAsset({
      record_id: 'unrelated-target-record', media_id: 'unrelated-target-media',
      blob: new Blob(['keep'], { type: 'image/png' })
    });
    const outcome = await combined.restoreCombinedBackupToEmptyDatabase({
      project: 'NAM PHUOC 2027', project_backup: projectBackup, media_backup: mediaBackup
    });
    return { outcome, snapshot: await store.getSnapshot(), media: await media.getMediaStorageSummary() };
  });
  expect(result.outcome.status).toBe('target_not_empty');
  expect(result.outcome.target_untouched).toBe(true);
  expect(result.snapshot.records).toHaveLength(0);
  expect(result.media.count).toBe(1);
});


test('copy-only migration leaves the legacy localStorage source byte-for-byte unchanged', async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('np27_gis_v12', JSON.stringify([{ id: 'preserve-source-record', thumb: 'data:image/jpeg;base64,c291cmNl' }]));
    localStorage.setItem('np27_gis_v12_households', JSON.stringify([{ household_id: 'preserve-source-house' }]));
    localStorage.setItem('np27_gis_v12_folders', JSON.stringify([' Khảo sát chung ']));
  });
  await page.goto('/migration-console.html', { waitUntil: 'domcontentloaded' });
  const result = await page.evaluate(async () => {
    const keys = ['np27_gis_v12', 'np27_gis_v12_households', 'np27_gis_v12_folders'];
    const before = Object.fromEntries(keys.map(key => [key, localStorage.getItem(key)]));
    const source = {
      records: JSON.parse(before.np27_gis_v12),
      households: JSON.parse(before.np27_gis_v12_households),
      folders: JSON.parse(before.np27_gis_v12_folders)
    };
    const store = await import('/src/storage/indexeddb-store.js');
    const migration = await store.migrateLegacySnapshot(source);
    const after = Object.fromEntries(keys.map(key => [key, localStorage.getItem(key)]));
    return { migration, before, after, snapshot: await store.getSnapshot() };
  });
  expect(result.migration.status).toBe('copied');
  expect(result.after).toEqual(result.before);
  expect(result.snapshot.records[0].id).toBe('preserve-source-record');
  expect(result.snapshot.households[0].household_id).toBe('preserve-source-house');
  expect(result.snapshot.folders).toEqual([' Khảo sát chung ']);
});


test('migration remains safe across a browser reload and repeated operator retry', async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('np27_gis_v12', JSON.stringify([
      { id: 'reload-safe-record', selectedGps: { lat: 15.8, lon: 108.2 }, thumb: 'data:image/jpeg;base64,UkVMT0FE' }
    ]));
    localStorage.setItem('np27_gis_v12_households', JSON.stringify([
      { household_id: 'reload-safe-house', risk_review: { status: 'pending' } }
    ]));
    localStorage.setItem('np27_gis_v12_folders', JSON.stringify(['Khảo sát chung']));
  });
  await page.goto('/migration-console.html', { waitUntil: 'domcontentloaded' });
  const first = await page.evaluate(async () => {
    const store = await import('/src/storage/indexeddb-store.js');
    const source = {
      records: JSON.parse(localStorage.getItem('np27_gis_v12')),
      households: JSON.parse(localStorage.getItem('np27_gis_v12_households')),
      folders: JSON.parse(localStorage.getItem('np27_gis_v12_folders'))
    };
    const outcome = await store.migrateLegacySnapshot(source);
    return { outcome, source };
  });
  expect(first.outcome.status).toBe('copied');

  await page.reload({ waitUntil: 'domcontentloaded' });
  const afterReload = await page.evaluate(async () => {
    const store = await import('/src/storage/indexeddb-store.js');
    const source = {
      records: JSON.parse(localStorage.getItem('np27_gis_v12')),
      households: JSON.parse(localStorage.getItem('np27_gis_v12_households')),
      folders: JSON.parse(localStorage.getItem('np27_gis_v12_folders'))
    };
    const retry = await store.migrateLegacySnapshot(source);
    const snapshot = await store.getSnapshot();
    const verification = await store.verifySnapshot(source);
    return { retry, snapshot, verification, source };
  });
  expect(afterReload.retry.status).toBe('already_migrated');
  expect(afterReload.verification.ok).toBe(true);
  expect(afterReload.snapshot.records).toHaveLength(1);
  expect(afterReload.snapshot.households).toHaveLength(1);
  expect(afterReload.snapshot.folders).toEqual(['Khảo sát chung']);
  expect(afterReload.source).toEqual(first.source);
});


test('simultaneous copy-only migration requests are idempotent and never duplicate the snapshot', async ({ page }) => {
  await page.goto('/migration-console.html', { waitUntil: 'domcontentloaded' });
  const result = await page.evaluate(async () => {
    const store = await import('/src/storage/indexeddb-store.js');
    const source = {
      records: [{ id: 'parallel-record', notes: 'synthetic' }],
      households: [{ household_id: 'parallel-house' }],
      folders: ['Parallel folder']
    };
    const outcomes = await Promise.all([
      store.migrateLegacySnapshot(source),
      store.migrateLegacySnapshot(source)
    ]);
    const snapshot = await store.getSnapshot();
    return { outcomes, snapshot };
  });
  expect(result.outcomes.map(item => item.status).sort()).toEqual(['already_migrated', 'copied']);
  expect(result.snapshot.records).toHaveLength(1);
  expect(result.snapshot.records[0].id).toBe('parallel-record');
  expect(result.snapshot.households).toHaveLength(1);
  expect(result.snapshot.folders).toEqual(['Parallel folder']);
});

test('simultaneous migrations from different sources preserve one source and report a conflict', async ({ page }) => {
  await page.goto('/migration-console.html', { waitUntil: 'domcontentloaded' });
  const result = await page.evaluate(async () => {
    const store = await import('/src/storage/indexeddb-store.js');
    const first = { records: [{ id: 'parallel-source-a' }], households: [], folders: ['Source A'] };
    const second = { records: [{ id: 'parallel-source-b' }], households: [], folders: ['Source B'] };
    const outcomes = await Promise.all([
      store.migrateLegacySnapshot(first),
      store.migrateLegacySnapshot(second)
    ]);
    const snapshot = await store.getSnapshot();
    return { outcomes, snapshot };
  });
  expect(result.outcomes.map(item => item.status).sort()).toEqual(['conflict', 'copied']);
  expect(result.snapshot.records).toHaveLength(1);
  expect(['parallel-source-a', 'parallel-source-b']).toContain(result.snapshot.records[0].id);
  expect(result.snapshot.folders).toHaveLength(1);
});


test('migration acceptance report summarizes mismatches without exposing household identifiers or private fields', async ({ page }) => {
  await page.goto('/migration-console.html', { waitUntil: 'domcontentloaded' });
  const result = await page.evaluate(async () => {
    const { createMigrationAcceptanceReport } = await import('/src/storage/indexeddb-store.js');
    const expected = {
      records: [{
        id: 'PRIVATE_RECORD_IDENTIFIER_001',
        householdId: 'PRIVATE_HOUSEHOLD_IDENTIFIER_001',
        lat: 15.8,
        lon: 108.2,
        notes: 'PRIVATE_SURVEY_NOTE_SENTINEL'
      }],
      households: [{
        household_id: 'PRIVATE_HOUSEHOLD_IDENTIFIER_001',
        name: 'PRIVATE_HOUSEHOLD_NAME_SENTINEL',
        risk_review: { status: 'pending', detail: 'PRIVATE_RISK_NOTE_SENTINEL' }
      }],
      folders: ['Private folder label']
    };
    const actual = {
      records: [{
        id: 'PRIVATE_RECORD_IDENTIFIER_001',
        householdId: 'PRIVATE_HOUSEHOLD_IDENTIFIER_001',
        lat: 15.8,
        lon: 108.2,
        notes: 'CHANGED_SURVEY_NOTE_SENTINEL'
      }],
      households: [{
        household_id: 'PRIVATE_HOUSEHOLD_IDENTIFIER_001',
        name: 'PRIVATE_HOUSEHOLD_NAME_SENTINEL',
        risk_review: { status: 'pending', detail: 'PRIVATE_RISK_NOTE_SENTINEL' }
      }],
      folders: ['Private folder label']
    };
    const report = createMigrationAcceptanceReport(expected, actual);
    const serialized = JSON.stringify(report);
    return {
      report,
      leaks: [
        'PRIVATE_RECORD_IDENTIFIER_001',
        'PRIVATE_HOUSEHOLD_IDENTIFIER_001',
        'PRIVATE_SURVEY_NOTE_SENTINEL',
        'CHANGED_SURVEY_NOTE_SENTINEL',
        'PRIVATE_HOUSEHOLD_NAME_SENTINEL',
        'PRIVATE_RISK_NOTE_SENTINEL',
        'Private folder label'
      ].filter(value => serialized.includes(value))
    };
  });
  expect(result.report.passed).toBe(false);
  expect(result.report.entity_comparison.records.changed_count).toBe(1);
  expect(result.report.entity_comparison.households.missing_count).toBe(0);
  expect(result.leaks).toEqual([]);
});
