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
