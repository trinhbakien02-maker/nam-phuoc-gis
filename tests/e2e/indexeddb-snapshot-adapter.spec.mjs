import { test, expect } from '@playwright/test';

test('IndexedDB snapshot adapter round-trips records, households, folders and embedded thumbnails', async ({ page }) => {
  await page.goto('/migration-console.html', { waitUntil: 'domcontentloaded' });
  const result = await page.evaluate(async () => {
    const { createIndexedDbSnapshotAdapter } = await import('/src/storage/indexeddb-snapshot-adapter.js');
    const { selectStorageAdapter, STORAGE_MODES } = await import('/src/storage/storage-adapter.js');
    const adapter = createIndexedDbSnapshotAdapter();
    const selected = selectStorageAdapter({
      mode: STORAGE_MODES.INDEXEDDB,
      legacyAdapter: { readSnapshot() {}, writeSnapshot() {} },
      indexedDbAdapter: adapter
    });
    const input = {
      records: [{
        id: 'z-record-99', householdId: 'd19-house-01',
        exif: { lat: 15.8, lon: 108.2 }, device: { lat: 15.81, lon: 108.21 },
        coordinateReviewHistory: [{ action: 'KEEP_EXIF' }],
        thumb: 'data:image/jpeg;base64,c3ludGhldGlj',
        surveyData: { flood_depth_cm: 35 }
      }, { id: 'a-record-01', notes: 'second synthetic record' }],
      households: [{
        household_id: 'd19-house-01', risk_review: { review_status: 'reviewed' },
        priority_assessment: { status: 'draft', scores: { C1: 10 } }
      }],
      folders: ['Khảo sát chung', 'Khảo sát thiết kế']
    };
    const write = await selected.writeSnapshot(input);
    const read = await selected.readSnapshot();
    return { write, read };
  });
  expect(result.write.status).toBe('saved_verified');
  expect(result.write.counts).toEqual({ records: 2, households: 1, folders: 2 });
  expect(result.read.records.find(row => row.id === 'z-record-99').thumb).toBe('data:image/jpeg;base64,c3ludGhldGlj');
  expect(result.read.records.find(row => row.id === 'z-record-99').exif.lat).toBe(15.8);
  expect(result.read.records.find(row => row.id === 'z-record-99').surveyData.flood_depth_cm).toBe(35);
  expect(result.read.households[0].risk_review.review_status).toBe('reviewed');
  expect(result.read.households[0].priority_assessment.scores.C1).toBe(10);
  expect(result.read.folders).toEqual(['Khảo sát chung', 'Khảo sát thiết kế']);
});

test('IndexedDB snapshot adapter rejects invalid snapshots before changing existing data', async ({ page }) => {
  await page.goto('/migration-console.html', { waitUntil: 'domcontentloaded' });
  const result = await page.evaluate(async () => {
    const { createIndexedDbSnapshotAdapter } = await import('/src/storage/indexeddb-snapshot-adapter.js');
    const adapter = createIndexedDbSnapshotAdapter();
    const original = { records: [{ id: 'keep-record' }], households: [], folders: ['Khảo sát chung'] };
    await adapter.writeSnapshot(original);
    let rejected = false;
    try {
      await adapter.writeSnapshot({ records: [{ id: '' }], households: [], folders: [] });
    } catch (error) { rejected = /id hợp lệ/.test(error.message); }
    return { rejected, after: await adapter.readSnapshot() };
  });
  expect(result.rejected).toBe(true);
  expect(result.after.records.map(row => row.id)).toEqual(['keep-record']);
});


test('IndexedDB snapshot write rolls back atomically when the browser reports quota exhaustion', async ({ page }) => {
  await page.goto('/migration-console.html', { waitUntil: 'domcontentloaded' });
  const result = await page.evaluate(async () => {
    const { createIndexedDbSnapshotAdapter } = await import('/src/storage/indexeddb-snapshot-adapter.js');
    const adapter = createIndexedDbSnapshotAdapter();
    const baseline = {
      records: [{ id: 'quota-baseline-record', notes: 'preserve baseline' }],
      households: [{ household_id: 'quota-baseline-house' }],
      folders: ['Baseline folder']
    };
    await adapter.writeSnapshot(baseline);

    const originalAdd = IDBObjectStore.prototype.add;
    let injected = false;
    IDBObjectStore.prototype.add = function(value, ...args) {
      if (!injected && value && value.id === 'quota-fail-record') {
        injected = true;
        throw new DOMException('Synthetic quota exhaustion', 'QuotaExceededError');
      }
      return originalAdd.call(this, value, ...args);
    };

    let rejected = false;
    let errorName = '';
    try {
      await adapter.writeSnapshot({
        records: [
          { id: 'quota-queued-record' },
          { id: 'quota-fail-record' }
        ],
        households: [{ household_id: 'quota-new-house' }],
        folders: ['New folder']
      });
    } catch (error) {
      rejected = true;
      errorName = error.name;
    } finally {
      IDBObjectStore.prototype.add = originalAdd;
    }

    return { rejected, errorName, injected, after: await adapter.readSnapshot() };
  });

  expect(result.injected).toBe(true);
  expect(result.rejected).toBe(true);
  expect(result.errorName).toBe('QuotaExceededError');
  expect(result.after.records).toEqual([{ id: 'quota-baseline-record', notes: 'preserve baseline' }]);
  expect(result.after.households).toEqual([{ household_id: 'quota-baseline-house' }]);
  expect(result.after.folders).toEqual(['Baseline folder']);
});


test('D1.22 IndexedDB adapter preserves complete nested survey, GIS, risk and extension payloads', async ({ page }) => {
  await page.goto('/migration-console.html', { waitUntil: 'domcontentloaded' });
  const result = await page.evaluate(async () => {
    const { createIndexedDbSnapshotAdapter } = await import('/src/storage/indexeddb-snapshot-adapter.js');
    const { compareSnapshots } = await import('/src/storage/indexeddb-store.js');
    const adapter = createIndexedDbSnapshotAdapter();
    const input = {
      records: [{
        id: 'd122-synthetic-record',
        householdId: 'd122-synthetic-house',
        exif: { lat: 15.8123, lon: 108.2211, altitude: 12.4, timestamp: '2026-11-18T08:30:00Z', source: 'EXIF' },
        device: { lat: 15.8124, lon: 108.2212, accuracy: 4.5, provider: 'GNSS' },
        selectedGps: { lat: 15.8125, lon: 108.2213, source: 'operator-selected', reviewed: true },
        coordinateReviewHistory: [
          { action: 'KEEP_EXIF', previous: { lat: 15.8123, lon: 108.2211 }, actor: 'synthetic-reviewer', at: '2026-11-18T09:00:00Z' },
          { action: 'SELECT_DEVICE', previous: { lat: 15.8123, lon: 108.2211 }, selected: { lat: 15.8124, lon: 108.2212 }, reason: 'synthetic accuracy review' }
        ],
        surveyData: {
          flood_depth_cm: 42,
          flood_history: [{ year: 2025, depth_cm: 38, duration_hours: 5 }],
          water_access: { source: 'well', seasonal: true, notes: null },
          access: { road_type: 'concrete', passable_during_flood: false },
          custom_fields: { local_code: 'SYN-001', future_schema: { revision: 3, tags: ['pilot', 'review'] } }
        },
        thumb: 'data:image/jpeg;base64,RFExMjI=',
        unknown_extension: { preserve: true, values: [null, 0, false, 'extension'] }
      }],
      households: [{
        household_id: 'd122-synthetic-house',
        risk_review: { status: 'reviewed', hazard: 'flood', factors: ['depth', 'access'], reviewer_note: 'synthetic note' },
        priority_assessment: { status: 'draft', scores: { C1: 10, C2: 7 }, total: 17, rationale: ['synthetic factor'] },
        apms_extension: { survey_round: 'pilot-02', approvals: [{ role: 'technical_reviewer', status: 'pending' }] },
        nullable_field: null
      }],
      folders: ['D1.22 synthetic preservation']
    };
    const write = await adapter.writeSnapshot(input);
    const actual = await adapter.readSnapshot();
    const comparison = compareSnapshots(input, actual);
    return { write, comparison, actual };
  });
  expect(result.write.status).toBe('saved_verified');
  expect(result.comparison.ok).toBe(true);
  expect(result.actual.records[0].coordinateReviewHistory).toHaveLength(2);
  expect(result.actual.records[0].surveyData.flood_history[0].depth_cm).toBe(38);
  expect(result.actual.records[0].surveyData.custom_fields.future_schema.revision).toBe(3);
  expect(result.actual.records[0].unknown_extension.values).toEqual([null, 0, false, 'extension']);
  expect(result.actual.households[0].risk_review.factors).toEqual(['depth', 'access']);
  expect(result.actual.households[0].priority_assessment.scores.C2).toBe(7);
  expect(result.actual.households[0].apms_extension.approvals[0].status).toBe('pending');
});
