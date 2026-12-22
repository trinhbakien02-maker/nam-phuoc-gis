import { test, expect } from '@playwright/test';

test('data acceptance gate separates clean snapshots from records needing human review', async ({ page }) => {
  await page.goto('/migration-console.html', { waitUntil: 'domcontentloaded' });
  const result = await page.evaluate(async () => {
    const { inspectSnapshotAcceptance } = await import('/src/storage/data-acceptance-gate.js');
    const clean = inspectSnapshotAcceptance({
      records: [{ id: 'clean-record', lat: 15.8, lon: 108.2, thumb: 'data:image/jpeg;base64,QUJD' }],
      households: [{ household_id: 'clean-house' }],
      folders: ['Khảo sát chung']
    });
    const review = inspectSnapshotAcceptance({
      records: [{
        id: 'review-record',
        householdId: 'missing-house',
        exif: { lat: 15.8 },
        thumb: 'data:image/jpeg;base64,'
      }],
      households: [],
      folders: ['Khảo sát chung']
    });
    return { clean, review };
  });
  expect(result.clean.status).toBe('ready_for_operator_confirmation');
  expect(result.clean.accepted).toBe(true);
  expect(result.review.status).toBe('review_required');
  expect(result.review.accepted).toBe(false);
  expect(result.review.review_items.map(item => item.code)).toEqual([
    'gps_incomplete', 'thumbnail_payload_review', 'household_link_unresolved'
  ]);
});

test('data acceptance gate blocks duplicate identities and invalid collections without mutating input', async ({ page }) => {
  await page.goto('/migration-console.html', { waitUntil: 'domcontentloaded' });
  const result = await page.evaluate(async () => {
    const { inspectSnapshotAcceptance } = await import('/src/storage/data-acceptance-gate.js');
    const source = {
      records: [{ id: 'duplicate' }, { id: 'duplicate' }],
      households: [{ household_id: 'same-house' }, { household_id: 'same-house' }],
      folders: ['Folder', ' folder ']
    };
    const before = JSON.stringify(source);
    const report = inspectSnapshotAcceptance(source);
    const invalid = inspectSnapshotAcceptance({ records: [], households: null, folders: [] });
    return { report, invalid, unchanged: JSON.stringify(source) === before };
  });
  expect(result.report.status).toBe('blocked');
  expect(result.report.accepted).toBe(false);
  expect(result.report.errors.map(error => error.code)).toContain('record_id_duplicate');
  expect(result.report.errors.map(error => error.code)).toContain('household_id_duplicate');
  expect(result.report.errors.map(error => error.code)).toContain('folder_duplicate');
  expect(result.invalid.status).toBe('blocked');
  expect(result.unchanged).toBe(true);
});
