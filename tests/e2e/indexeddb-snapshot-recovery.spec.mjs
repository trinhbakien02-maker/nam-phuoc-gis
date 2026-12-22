import { test, expect } from '@playwright/test';

test('IndexedDB snapshot write is atomic when a value cannot be structured-cloned', async ({ page }) => {
  await page.goto('/migration-console.html', { waitUntil: 'domcontentloaded' });
  const result = await page.evaluate(async () => {
    const { createIndexedDbSnapshotAdapter } = await import('/src/storage/indexeddb-snapshot-adapter.js');
    const adapter = createIndexedDbSnapshotAdapter();
    const baseline = {
      records: [{ id: 'recovery-baseline', thumb: 'data:image/jpeg;base64,QUJD' }],
      households: [{ household_id: 'recovery-household', notes: 'baseline retained' }],
      folders: ['Khảo sát chung']
    };
    await adapter.writeSnapshot(baseline);
    let rejected = false;
    let errorName = '';
    try {
      await adapter.writeSnapshot({
        records: [
          { id: 'new-valid-before-error' },
          { id: 'uncloneable-value', callback() { return 'not cloneable'; } }
        ],
        households: [{ household_id: 'new-household' }],
        folders: ['Replacement folder']
      });
    } catch (error) {
      rejected = true;
      errorName = error.name;
    }
    const after = await adapter.readSnapshot();
    return { rejected, errorName, after };
  });
  expect(result.rejected).toBe(true);
  expect(result.errorName).toBe('DataCloneError');
  expect(result.after.records).toEqual([
    { id: 'recovery-baseline', thumb: 'data:image/jpeg;base64,QUJD' }
  ]);
  expect(result.after.households).toEqual([
    { household_id: 'recovery-household', notes: 'baseline retained' }
  ]);
  expect(result.after.folders).toEqual(['Khảo sát chung']);
});

test('IndexedDB snapshot survives a page reload with GPS, assessment and thumbnail fields intact', async ({ page }) => {
  await page.goto('/migration-console.html', { waitUntil: 'domcontentloaded' });
  const before = await page.evaluate(async () => {
    const { createIndexedDbSnapshotAdapter } = await import('/src/storage/indexeddb-snapshot-adapter.js');
    const adapter = createIndexedDbSnapshotAdapter();
    const snapshot = {
      records: [{
        id: 'reload-record',
        exif: { lat: 15.88, lon: 108.22 },
        selectedGps: { lat: 15.89, lon: 108.23 },
        thumb: 'data:image/png;base64,REVG',
        surveyData: { flood_depth_cm: 45, access_note: 'synthetic access note' }
      }],
      households: [{
        household_id: 'reload-household',
        risk_review: { review_status: 'reviewed' },
        priority_assessment: { status: 'draft', scores: { C1: 12 } }
      }],
      folders: ['Khảo sát thiết kế']
    };
    const write = await adapter.writeSnapshot(snapshot);
    return { write };
  });
  expect(before.write.status).toBe('saved_verified');

  await page.reload({ waitUntil: 'domcontentloaded' });

  const after = await page.evaluate(async () => {
    const { createIndexedDbSnapshotAdapter } = await import('/src/storage/indexeddb-snapshot-adapter.js');
    return createIndexedDbSnapshotAdapter().readSnapshot();
  });
  expect(after.records[0].exif).toEqual({ lat: 15.88, lon: 108.22 });
  expect(after.records[0].selectedGps).toEqual({ lat: 15.89, lon: 108.23 });
  expect(after.records[0].thumb).toBe('data:image/png;base64,REVG');
  expect(after.records[0].surveyData.flood_depth_cm).toBe(45);
  expect(after.households[0].risk_review.review_status).toBe('reviewed');
  expect(after.households[0].priority_assessment.scores.C1).toBe(12);
  expect(after.folders).toEqual(['Khảo sát thiết kế']);
});


test('IndexedDB snapshot is visible across two same-origin tabs', async ({ page, context }) => {
  await page.goto('/migration-console.html', { waitUntil: 'domcontentloaded' });
  const secondTab = await context.newPage();
  await secondTab.goto('/migration-console.html', { waitUntil: 'domcontentloaded' });

  const write = await page.evaluate(async () => {
    const { createIndexedDbSnapshotAdapter } = await import('/src/storage/indexeddb-snapshot-adapter.js');
    return createIndexedDbSnapshotAdapter().writeSnapshot({
      records: [{
        id: 'shared-tab-record',
        selectedGps: { lat: 15.91, lon: 108.24 },
        thumb: 'data:image/jpeg;base64,VEFC'
      }],
      households: [{ household_id: 'shared-tab-household', survey_status: 'synthetic' }],
      folders: ['Kiểm tra nhiều tab']
    });
  });
  expect(write.status).toBe('saved_verified');

  const read = await secondTab.evaluate(async () => {
    const { createIndexedDbSnapshotAdapter } = await import('/src/storage/indexeddb-snapshot-adapter.js');
    return createIndexedDbSnapshotAdapter().readSnapshot();
  });
  expect(read.records).toHaveLength(1);
  expect(read.records[0].id).toBe('shared-tab-record');
  expect(read.records[0].selectedGps).toEqual({ lat: 15.91, lon: 108.24 });
  expect(read.records[0].thumb).toBe('data:image/jpeg;base64,VEFC');
  expect(read.households[0].household_id).toBe('shared-tab-household');
  expect(read.folders).toEqual(['Kiểm tra nhiều tab']);
  await secondTab.close();
});


test('IndexedDB adapter snapshot exports and restores through the verified portable-backup path', async ({ page }) => {
  await page.goto('/migration-console.html', { waitUntil: 'domcontentloaded' });
  const result = await page.evaluate(async () => {
    const store = await import('/src/storage/indexeddb-store.js');
    const { createIndexedDbSnapshotAdapter } = await import('/src/storage/indexeddb-snapshot-adapter.js');
    const adapter = createIndexedDbSnapshotAdapter();
    const source = {
      records: [{
        id: 'd111-portable-record',
        selectedGps: { lat: 15.92, lon: 108.25 },
        thumb: 'data:image/png;base64,QUJD',
        surveyData: { flood_depth_cm: 55, access_note: 'synthetic route' }
      }],
      households: [{
        household_id: 'd111-portable-house',
        risk_review: { review_status: 'reviewed' },
        priority_assessment: { status: 'draft', scores: { C1: 15 } }
      }],
      folders: ['Backup kiểm thử D1.11']
    };
    const saved = await adapter.writeSnapshot(source);
    if (saved.status !== 'saved_verified') throw new Error('Source snapshot did not verify.');
    const exportedSnapshot = await adapter.readSnapshot();
    const envelope = {
      project: 'NAM PHUOC 2027',
      schema: 'PHOTO-TO-GIS-1.5',
      ...exportedSnapshot
    };
    envelope.snapshot_manifest = await store.createSnapshotIntegrityManifest(envelope);
    envelope.media_manifest = await store.createMediaIntegrityReport(envelope);

    const db = await store.openDatabase();
    const tx = db.transaction(['records', 'households', 'folders', 'meta'], 'readwrite');
    for (const name of ['records', 'households', 'folders', 'meta']) tx.objectStore(name).clear();
    await new Promise((resolve, reject) => {
      tx.oncomplete = resolve;
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error || new Error('Clear transaction aborted.'));
    });
    db.close();

    const restored = await store.restoreBackupToEmptyDatabase(envelope);
    const after = await adapter.readSnapshot();
    return { saved, restored, after };
  });
  expect(result.saved.status).toBe('saved_verified');
  expect(result.restored.status).toBe('restored_verified');
  expect(result.after.records[0].id).toBe('d111-portable-record');
  expect(result.after.records[0].selectedGps).toEqual({ lat: 15.92, lon: 108.25 });
  expect(result.after.records[0].surveyData.flood_depth_cm).toBe(55);
  expect(result.after.households[0].risk_review.review_status).toBe('reviewed');
  expect(result.after.households[0].priority_assessment.scores.C1).toBe(15);
  expect(result.after.folders).toEqual(['Backup kiểm thử D1.11']);
});


test('portable restore rejects a tampered snapshot and leaves the target untouched', async ({ page }) => {
  await page.goto('/migration-console.html', { waitUntil: 'domcontentloaded' });
  const result = await page.evaluate(async () => {
    const store = await import('/src/storage/indexeddb-store.js');
    const envelope = {
      project: 'NAM PHUOC 2027', schema: 'PHOTO-TO-GIS-1.5',
      records: [{ id: 'tamper-check-record', surveyData: { flood_depth_cm: 20 } }],
      households: [{ household_id: 'tamper-check-house' }],
      folders: ['Tamper test']
    };
    envelope.snapshot_manifest = await store.createSnapshotIntegrityManifest(envelope);
    envelope.media_manifest = await store.createMediaIntegrityReport(envelope);
    envelope.records[0].surveyData.flood_depth_cm = 99;
    const restore = await store.restoreBackupToEmptyDatabase(envelope);
    const after = await store.getSnapshot();
    return { restore, after };
  });
  expect(result.restore.status).toBe('backup_snapshot_mismatch');
  expect(result.restore.target_untouched).toBe(true);
  expect(result.after.records).toHaveLength(0);
  expect(result.after.households).toHaveLength(0);
});

test('portable restore rejects missing media manifest and leaves the target untouched', async ({ page }) => {
  await page.goto('/migration-console.html', { waitUntil: 'domcontentloaded' });
  const result = await page.evaluate(async () => {
    const store = await import('/src/storage/indexeddb-store.js');
    const envelope = {
      project: 'NAM PHUOC 2027', schema: 'PHOTO-TO-GIS-1.5',
      records: [{ id: 'missing-media-manifest-record' }],
      households: [], folders: []
    };
    envelope.snapshot_manifest = await store.createSnapshotIntegrityManifest(envelope);
    const restore = await store.restoreBackupToEmptyDatabase(envelope);
    return { restore, after: await store.getSnapshot() };
  });
  expect(result.restore.status).toBe('backup_manifest_missing');
  expect(result.restore.target_untouched).toBe(true);
  expect(result.after.records).toHaveLength(0);
});

test('portable restore rejects changed media bytes even when snapshot manifest is refreshed', async ({ page }) => {
  await page.goto('/migration-console.html', { waitUntil: 'domcontentloaded' });
  const result = await page.evaluate(async () => {
    const store = await import('/src/storage/indexeddb-store.js');
    const envelope = {
      project: 'NAM PHUOC 2027', schema: 'PHOTO-TO-GIS-1.5',
      records: [{ id: 'changed-media-record', thumb: 'data:image/png;base64,QUJD' }],
      households: [], folders: []
    };
    envelope.snapshot_manifest = await store.createSnapshotIntegrityManifest(envelope);
    envelope.media_manifest = await store.createMediaIntegrityReport(envelope);
    envelope.records[0].thumb = 'data:image/png;base64,REVG';
    envelope.snapshot_manifest = await store.createSnapshotIntegrityManifest(envelope);
    const restore = await store.restoreBackupToEmptyDatabase(envelope);
    return { restore, after: await store.getSnapshot() };
  });
  expect(result.restore.status).toBe('backup_media_mismatch');
  expect(result.restore.target_untouched).toBe(true);
  expect(result.after.records).toHaveLength(0);
});

test('portable restore refuses a non-empty IndexedDB target without overwriting it', async ({ page }) => {
  await page.goto('/migration-console.html', { waitUntil: 'domcontentloaded' });
  const result = await page.evaluate(async () => {
    const store = await import('/src/storage/indexeddb-store.js');
    const { createIndexedDbSnapshotAdapter } = await import('/src/storage/indexeddb-snapshot-adapter.js');
    const adapter = createIndexedDbSnapshotAdapter();
    await adapter.writeSnapshot({
      records: [{ id: 'existing-target-record', notes: 'must remain' }],
      households: [{ household_id: 'existing-target-house' }],
      folders: ['Existing target']
    });
    const envelope = {
      project: 'NAM PHUOC 2027', schema: 'PHOTO-TO-GIS-1.5',
      records: [{ id: 'incoming-record' }],
      households: [{ household_id: 'incoming-house' }],
      folders: ['Incoming backup']
    };
    envelope.snapshot_manifest = await store.createSnapshotIntegrityManifest(envelope);
    envelope.media_manifest = await store.createMediaIntegrityReport(envelope);
    const restore = await store.restoreBackupToEmptyDatabase(envelope);
    return { restore, after: await adapter.readSnapshot() };
  });
  expect(result.restore.status).toBe('target_not_empty');
  expect(result.restore.target_untouched).toBe(true);
  expect(result.after.records.map(row => row.id)).toEqual(['existing-target-record']);
  expect(result.after.households.map(row => row.household_id)).toEqual(['existing-target-house']);
  expect(result.after.folders).toEqual(['Existing target']);
});


test('IndexedDB snapshot remains consistent through three write-backup-restore cycles', async ({ page }) => {
  await page.goto('/migration-console.html', { waitUntil: 'domcontentloaded' });
  const result = await page.evaluate(async () => {
    const store = await import('/src/storage/indexeddb-store.js');
    const { createIndexedDbSnapshotAdapter } = await import('/src/storage/indexeddb-snapshot-adapter.js');
    const adapter = createIndexedDbSnapshotAdapter();
    const cycles = [];

    for (let cycle = 1; cycle <= 3; cycle += 1) {
      const snapshot = {
        records: [{
          id: 'cycle-record-' + cycle,
          exif: { lat: 15.8 + cycle / 100, lon: 108.2 + cycle / 100 },
          selectedGps: { lat: 15.81 + cycle / 100, lon: 108.21 + cycle / 100 },
          thumb: 'data:image/png;base64,' + ['QUJD', 'REVG', 'R0hJ'][cycle - 1],
          surveyData: { flood_depth_cm: cycle * 10, cycle }
        }],
        households: [{
          household_id: 'cycle-house-' + cycle,
          risk_review: { review_status: 'reviewed', cycle },
          priority_assessment: { status: 'draft', scores: { C1: cycle * 5 } }
        }],
        folders: ['Cycle ' + cycle]
      };

      const saved = await adapter.writeSnapshot(snapshot);
      if (saved.status !== 'saved_verified') throw new Error('Cycle ' + cycle + ' write verification failed.');
      const exported = await adapter.readSnapshot();
      const envelope = {
        project: 'NAM PHUOC 2027',
        schema: 'PHOTO-TO-GIS-1.5',
        ...exported
      };
      envelope.snapshot_manifest = await store.createSnapshotIntegrityManifest(envelope);
      envelope.media_manifest = await store.createMediaIntegrityReport(envelope);

      const db = await store.openDatabase();
      db.close();
      await new Promise((resolve, reject) => {
        const request = indexedDB.deleteDatabase('nam-phuoc-2027-gis');
        request.onsuccess = () => resolve();
        request.onerror = () => reject(request.error);
        request.onblocked = () => reject(new Error('Cycle ' + cycle + ' database deletion was blocked.'));
      });

      const restored = await store.restoreBackupToEmptyDatabase(envelope);
      if (restored.status !== 'restored_verified') {
        throw new Error('Cycle ' + cycle + ' restore verification failed: ' + restored.status);
      }
      const after = await adapter.readSnapshot();
      cycles.push({
        cycle,
        record_id: after.records[0]?.id,
        selectedGps: after.records[0]?.selectedGps,
        thumbnail: after.records[0]?.thumb,
        flood_depth_cm: after.records[0]?.surveyData?.flood_depth_cm,
        household_id: after.households[0]?.household_id,
        risk_review: after.households[0]?.risk_review?.review_status,
        priority_score: after.households[0]?.priority_assessment?.scores?.C1,
        folder: after.folders[0]
      });
    }
    return cycles;
  });

  expect(result).toHaveLength(3);
  for (let index = 0; index < result.length; index += 1) {
    const cycle = index + 1;
    expect(result[index].cycle).toBe(cycle);
    expect(result[index].record_id).toBe('cycle-record-' + cycle);
    expect(result[index].selectedGps).toEqual({ lat: 15.81 + cycle / 100, lon: 108.21 + cycle / 100 });
    expect(result[index].thumbnail).toBe('data:image/png;base64,' + ['QUJD', 'REVG', 'R0hJ'][index]);
    expect(result[index].flood_depth_cm).toBe(cycle * 10);
    expect(result[index].household_id).toBe('cycle-house-' + cycle);
    expect(result[index].risk_review).toBe('reviewed');
    expect(result[index].priority_score).toBe(cycle * 5);
    expect(result[index].folder).toBe('Cycle ' + cycle);
  }
});


test('D1.23 an interrupted IndexedDB replacement transaction rolls back and remains readable after reload in another tab', async ({ page, context }) => {
  await page.goto('/migration-console.html', { waitUntil: 'domcontentloaded' });
  const first = await page.evaluate(async () => {
    const { createIndexedDbSnapshotAdapter } = await import('/src/storage/indexeddb-snapshot-adapter.js');
    const adapter = createIndexedDbSnapshotAdapter();
    const baseline = {
      records: [{ id: 'd123-baseline-record', notes: 'preserve after interruption', selectedGps: { lat: 15.8, lon: 108.2 } }],
      households: [{ household_id: 'd123-baseline-house', risk_review: { status: 'reviewed' } }],
      folders: ['D1.23 baseline']
    };
    const saved = await adapter.writeSnapshot(baseline);
    const db = await new Promise((resolve, reject) => {
      const request = indexedDB.open('nam-phuoc-2027-gis');
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    const tx = db.transaction(['records', 'households', 'folders'], 'readwrite');
    const done = new Promise(resolve => {
      tx.onabort = () => resolve('aborted');
      tx.oncomplete = () => resolve('completed');
      tx.onerror = () => {};
    });
    tx.objectStore('records').clear();
    tx.objectStore('households').clear();
    tx.objectStore('folders').clear();
    tx.objectStore('records').add({ id: 'd123-partial-write-must-not-survive' });
    tx.abort();
    const interruption = await done;
    db.close();
    return { saved, interruption };
  });
  expect(first.saved.status).toBe('saved_verified');
  expect(first.interruption).toBe('aborted');

  const secondPage = await context.newPage();
  await secondPage.goto('/migration-console.html', { waitUntil: 'domcontentloaded' });
  const recovered = await secondPage.evaluate(async () => {
    const { createIndexedDbSnapshotAdapter } = await import('/src/storage/indexeddb-snapshot-adapter.js');
    const adapter = createIndexedDbSnapshotAdapter();
    const snapshot = await adapter.readSnapshot();
    const verification = await adapter.writeSnapshot(snapshot);
    return { snapshot, verification };
  });
  expect(recovered.verification.status).toBe('saved_verified');
  expect(recovered.snapshot.records).toEqual([{
    id: 'd123-baseline-record',
    notes: 'preserve after interruption',
    selectedGps: { lat: 15.8, lon: 108.2 }
  }]);
  expect(recovered.snapshot.households).toEqual([{
    household_id: 'd123-baseline-house',
    risk_review: { status: 'reviewed' }
  }]);
  expect(recovered.snapshot.folders).toEqual(['D1.23 baseline']);
  await secondPage.close();
});


test('D1.24 a synthetic quota failure preserves the previous snapshot across reload and another tab', async ({ page, context }) => {
  await page.goto('/migration-console.html', { waitUntil: 'domcontentloaded' });
  const first = await page.evaluate(async () => {
    const { createIndexedDbSnapshotAdapter } = await import('/src/storage/indexeddb-snapshot-adapter.js');
    const adapter = createIndexedDbSnapshotAdapter();
    const baseline = {
      records: [{ id: 'd124-baseline-record', notes: 'must survive quota failure', thumb: 'data:image/jpeg;base64,REExMjQ=' }],
      households: [{ household_id: 'd124-baseline-house', risk_review: { status: 'reviewed' } }],
      folders: ['D1.24 baseline']
    };
    await adapter.writeSnapshot(baseline);

    const originalAdd = IDBObjectStore.prototype.add;
    let injected = false;
    IDBObjectStore.prototype.add = function(value, ...args) {
      if (!injected && value && value.id === 'd124-quota-fail-record') {
        injected = true;
        throw new DOMException('Synthetic quota exhaustion', 'QuotaExceededError');
      }
      return originalAdd.call(this, value, ...args);
    };

    let errorName = '';
    try {
      await adapter.writeSnapshot({
        records: [{ id: 'd124-partial-record' }, { id: 'd124-quota-fail-record' }],
        households: [{ household_id: 'd124-new-house' }],
        folders: ['D1.24 replacement']
      });
    } catch (error) {
      errorName = error.name;
    } finally {
      IDBObjectStore.prototype.add = originalAdd;
    }
    return { injected, errorName };
  });

  expect(first.injected).toBe(true);
  expect(first.errorName).toBe('QuotaExceededError');

  await page.reload({ waitUntil: 'domcontentloaded' });
  const secondTab = await context.newPage();
  await secondTab.goto('/migration-console.html', { waitUntil: 'domcontentloaded' });
  const recovered = await secondTab.evaluate(async () => {
    const { createIndexedDbSnapshotAdapter } = await import('/src/storage/indexeddb-snapshot-adapter.js');
    return createIndexedDbSnapshotAdapter().readSnapshot();
  });

  expect(recovered.records).toEqual([{
    id: 'd124-baseline-record',
    notes: 'must survive quota failure',
    thumb: 'data:image/jpeg;base64,REExMjQ='
  }]);
  expect(recovered.households).toEqual([{
    household_id: 'd124-baseline-house',
    risk_review: { status: 'reviewed' }
  }]);
  expect(recovered.folders).toEqual(['D1.24 baseline']);
  await secondTab.close();
});
