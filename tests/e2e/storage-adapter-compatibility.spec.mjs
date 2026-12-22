import { test, expect } from '@playwright/test';

test('legacy and IndexedDB adapters preserve the same synthetic snapshot in both directions', async ({ page }) => {
  await page.goto('/migration-console.html', { waitUntil: 'domcontentloaded' });
  const result = await page.evaluate(async () => {
    const { createLegacyLocalStorageAdapter } = await import('/src/storage/legacy-localstorage-adapter.js');
    const { createIndexedDbSnapshotAdapter } = await import('/src/storage/indexeddb-snapshot-adapter.js');
    const { compareSnapshots } = await import('/src/storage/indexeddb-store.js');

    const makeStorage = () => {
      const values = new Map();
      return {
        getItem: key => values.has(key) ? values.get(key) : null,
        setItem: (key, value) => values.set(key, String(value)),
        removeItem: key => values.delete(key)
      };
    };

    const source = {
      records: [{
        id: 'compat-record-01',
        householdId: 'compat-house-01',
        exif: { lat: 15.8123, lon: 108.2456, capturedAt: '2026-10-12T08:30:00Z' },
        device: { lat: 15.8124, lon: 108.2457 },
        selectedGps: { lat: 15.8123, lon: 108.2456, source: 'EXIF' },
        coordinateReviewHistory: [{ action: 'KEEP_EXIF', reviewer: 'synthetic-reviewer' }],
        thumb: 'data:image/jpeg;base64,c3ludGhldGljLWltYWdl',
        surveyData: { flood_depth_cm: 42, access_condition: 'limited', notes: 'synthetic only' },
        riskReview: { status: 'reviewed', score: 7 }
      }],
      households: [{
        household_id: 'compat-house-01',
        priority_assessment: { status: 'draft', scores: { C1: 15, C2: 10 } },
        risk_review: { review_status: 'reviewed', water_level: 'high' }
      }],
      folders: ['Khảo sát chung', 'Ưu tiên kỹ thuật']
    };

    const firstLegacy = createLegacyLocalStorageAdapter(makeStorage());
    firstLegacy.writeSnapshot(source);
    const fromLegacy = firstLegacy.readSnapshot();

    const indexedDb = createIndexedDbSnapshotAdapter();
    const idbWrite = await indexedDb.writeSnapshot(fromLegacy);
    const fromIndexedDb = await indexedDb.readSnapshot();

    const secondLegacy = createLegacyLocalStorageAdapter(makeStorage());
    secondLegacy.writeSnapshot(fromIndexedDb);
    const finalSnapshot = secondLegacy.readSnapshot();

    return {
      idbWrite,
      legacyToIdb: compareSnapshots(fromLegacy, fromIndexedDb),
      idbToLegacy: compareSnapshots(fromIndexedDb, finalSnapshot),
      finalSnapshot
    };
  });

  expect(result.idbWrite.status).toBe('saved_verified');
  expect(result.legacyToIdb.ok).toBe(true);
  expect(result.idbToLegacy.ok).toBe(true);
  expect(result.finalSnapshot.records[0].id).toBe('compat-record-01');
  expect(result.finalSnapshot.records[0].selectedGps).toEqual({ lat: 15.8123, lon: 108.2456, source: 'EXIF' });
  expect(result.finalSnapshot.records[0].thumb).toBe('data:image/jpeg;base64,c3ludGhldGljLWltYWdl');
  expect(result.finalSnapshot.records[0].surveyData.flood_depth_cm).toBe(42);
  expect(result.finalSnapshot.households[0].priority_assessment.scores.C1).toBe(15);
  expect(result.finalSnapshot.households[0].risk_review.water_level).toBe('high');
  expect(result.finalSnapshot.folders).toEqual(['Khảo sát chung', 'Ưu tiên kỹ thuật']);
});


test('adapters preserve incomplete GPS, dangling household references and unknown extension fields without silent repair', async ({ page }) => {
  await page.goto('/migration-console.html', { waitUntil: 'domcontentloaded' });
  const result = await page.evaluate(async () => {
    const { createLegacyLocalStorageAdapter } = await import('/src/storage/legacy-localstorage-adapter.js');
    const { createIndexedDbSnapshotAdapter } = await import('/src/storage/indexeddb-snapshot-adapter.js');
    const { compareSnapshots } = await import('/src/storage/indexeddb-store.js');
    const values = new Map();
    const storage = {
      getItem: key => values.has(key) ? values.get(key) : null,
      setItem: (key, value) => values.set(key, String(value)),
      removeItem: key => values.delete(key)
    };
    const source = {
      records: [{
        id: 'edge-record-01',
        householdId: 'household-not-in-snapshot',
        exif: { lat: 15.8 },
        device: null,
        selectedGps: { lat: null, lon: 108.2, review_state: 'needs_review' },
        thumb: 'data:image/jpeg;base64,',
        surveyData: { flood_depth_cm: null, custom_field_v2: { source: 'field-team' } },
        future_extension: { revision: 3, flags: ['alpha', 'beta'] }
      }],
      households: [],
      folders: ['Unclassified']
    };
    const legacy = createLegacyLocalStorageAdapter(storage);
    legacy.writeSnapshot(source);
    const legacySnapshot = legacy.readSnapshot();
    const indexed = createIndexedDbSnapshotAdapter();
    await indexed.writeSnapshot(legacySnapshot);
    const indexedSnapshot = await indexed.readSnapshot();
    const legacyAgain = createLegacyLocalStorageAdapter({
      getItem: key => values.has(key) ? values.get(key) : null,
      setItem: (key, value) => values.set(key, String(value)),
      removeItem: key => values.delete(key)
    });
    legacyAgain.writeSnapshot(indexedSnapshot);
    const finalSnapshot = legacyAgain.readSnapshot();
    return {
      comparison: compareSnapshots(source, finalSnapshot),
      record: finalSnapshot.records[0],
      households: finalSnapshot.households
    };
  });

  expect(result.comparison.ok).toBe(true);
  expect(result.record.householdId).toBe('household-not-in-snapshot');
  expect(result.record.exif).toEqual({ lat: 15.8 });
  expect(result.record.device).toBeNull();
  expect(result.record.selectedGps).toEqual({ lat: null, lon: 108.2, review_state: 'needs_review' });
  expect(result.record.thumb).toBe('data:image/jpeg;base64,');
  expect(result.record.surveyData.custom_field_v2.source).toBe('field-team');
  expect(result.record.future_extension.flags).toEqual(['alpha', 'beta']);
  expect(result.households).toEqual([]);
});
