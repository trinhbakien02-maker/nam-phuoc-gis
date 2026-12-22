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
