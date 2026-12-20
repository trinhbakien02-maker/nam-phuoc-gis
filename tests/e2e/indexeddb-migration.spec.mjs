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
