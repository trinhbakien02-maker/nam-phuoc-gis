import { test, expect } from '@playwright/test';

test('D1.42 verifies a legacy JSON backup read-only using synthetic data', async ({ page }) => {
  await page.goto('/migration-console.html', { waitUntil: 'domcontentloaded' });
  const report = await page.evaluate(async () => {
    const { createLegacyBackupVerificationReport } = await import('/src/storage/legacy-backup-verifier.js');
    const { createLegacyLocalStorageAdapter, LEGACY_STORAGE_KEYS } =
      await import('/src/storage/legacy-localstorage-adapter.js');
    const image = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/XioAAAAASUVORK5CYII=';
    const values = new Map([
      [LEGACY_STORAGE_KEYS.records, JSON.stringify([{
        id: 'synthetic-record-1', householdId: 'synthetic-household-1',
        exif: { lat: 15.8, lon: 108.2 }, device: { lat: 15.81, lon: 108.21 },
        lat: 15.8, lon: 108.2, thumb: image, coordinateReviewHistory: [{ status: 'reviewed' }]
      }])],
      [LEGACY_STORAGE_KEYS.households, JSON.stringify([{ household_id: 'synthetic-household-1', risk_review: { status: 'reviewed' } }])],
      [LEGACY_STORAGE_KEYS.folders, JSON.stringify(['Khảo sát tổng hợp'])]
    ]);
    let writes = 0;
    const storage = {
      getItem: key => values.has(key) ? values.get(key) : null,
      setItem: () => { writes++; },
      removeItem: () => { writes++; }
    };
    const adapter = createLegacyLocalStorageAdapter(storage);
    const backupEnvelope = {
      project: 'NAM PHUOC 2027', schema: 'PHOTO-TO-GIS-1.5',
      records: JSON.parse(values.get(LEGACY_STORAGE_KEYS.records)),
      households: JSON.parse(values.get(LEGACY_STORAGE_KEYS.households)),
      folders: JSON.parse(values.get(LEGACY_STORAGE_KEYS.folders))
    };
    const result = await createLegacyBackupVerificationReport({ legacyAdapter: adapter, backupEnvelope });
    return { result, writes };
  });

  expect(report.result.status).toBe('verified_at_check_time');
  expect(report.result.read_only).toBe(true);
  expect(report.result.source_written).toBe(false);
  expect(report.result.source_deleted).toBe(false);
  expect(report.result.migration_performed).toBe(false);
  expect(report.result.checks.snapshot_equal).toBe(true);
  expect(report.result.checks.snapshot_sha256_match).toBe(true);
  expect(report.result.checks.media_equal).toBe(true);
  expect(report.result.summary).toMatchObject({
    records: 1, households: 1, folders: 1,
    records_with_exif_gps: 1, records_with_device_gps: 1,
    records_with_selected_gps: 1, records_with_thumbnail: 1
  });
  expect(report.result.source_media.image_count).toBe(1);
  expect(report.writes).toBe(0);
  const serialized = JSON.stringify(report.result);
  expect(serialized).not.toContain('synthetic-record-1');
  expect(serialized).not.toContain('synthetic-household-1');
  expect(serialized).not.toContain('data:image');
  expect(serialized).not.toContain('15.8');
});

test('D1.42 reports a changed backup without modifying the legacy source', async ({ page }) => {
  await page.goto('/migration-console.html', { waitUntil: 'domcontentloaded' });
  const result = await page.evaluate(async () => {
    const { createLegacyBackupVerificationReport } = await import('/src/storage/legacy-backup-verifier.js');
    const { createLegacyLocalStorageAdapter, LEGACY_STORAGE_KEYS } =
      await import('/src/storage/legacy-localstorage-adapter.js');
    const values = new Map([
      [LEGACY_STORAGE_KEYS.records, JSON.stringify([{ id: 'source-record', note: 'source-only' }])],
      [LEGACY_STORAGE_KEYS.households, JSON.stringify([])],
      [LEGACY_STORAGE_KEYS.folders, JSON.stringify(['Khảo sát chung'])]
    ]);
    let writes = 0;
    const adapter = createLegacyLocalStorageAdapter({
      getItem: key => values.has(key) ? values.get(key) : null,
      setItem: () => { writes++; },
      removeItem: () => { writes++; }
    });
    const backupEnvelope = {
      project: 'NAM PHUOC 2027', schema: 'PHOTO-TO-GIS-1.5',
      records: [{ id: 'source-record', note: 'changed-in-backup' }],
      households: [], folders: ['Khảo sát chung']
    };
    const report = await createLegacyBackupVerificationReport({ legacyAdapter: adapter, backupEnvelope });
    return { report, writes };
  });
  expect(result.report.status).toBe('review_required');
  expect(result.report.checks.snapshot_equal).toBe(false);
  expect(result.report.checks.snapshot_sha256_match).toBe(false);
  expect(result.report.read_only).toBe(true);
  expect(result.writes).toBe(0);
});
