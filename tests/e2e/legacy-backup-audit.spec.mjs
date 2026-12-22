import { test, expect } from '@playwright/test';

test('D1.42 verifies a synthetic current legacy snapshot against an export-time backup manifest', async ({ page }) => {
  await page.goto('/migration-console.html', { waitUntil: 'domcontentloaded' });
  const result = await page.evaluate(async () => {
    const { createLegacyLocalStorageAdapter, LEGACY_STORAGE_KEYS } =
      await import('/src/storage/legacy-localstorage-adapter.js');
    const { createLegacyBackupEnvelope } = await import('/src/storage/legacy-backup-manifest.js');
    const { auditLegacyBackup } = await import('/src/storage/legacy-backup-audit.js');
    const values = new Map([
      [LEGACY_STORAGE_KEYS.records, JSON.stringify([{
        id: 'synthetic-d142-record',
        householdId: 'synthetic-d142-household',
        lat: 15.8, lon: 108.2,
        exif: { lat: 15.8, lon: 108.2 },
        thumb: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/XioAAAAASUVORK5CYII='
      }])],
      [LEGACY_STORAGE_KEYS.households, JSON.stringify([{ household_id: 'synthetic-d142-household' }])],
      [LEGACY_STORAGE_KEYS.folders, JSON.stringify(['Synthetic D1.42'])]
    ]);
    const writes = [];
    const storage = {
      getItem: key => values.has(key) ? values.get(key) : null,
      setItem: (key, value) => { writes.push('set'); values.set(key, value); },
      removeItem: key => { writes.push('remove'); values.delete(key); }
    };
    const adapter = createLegacyLocalStorageAdapter(storage);
    const snapshot = adapter.readSnapshot();
    const backupEnvelope = await createLegacyBackupEnvelope(snapshot);
    const report = await auditLegacyBackup({ legacyAdapter: adapter, backupEnvelope });
    return { report, writes };
  });

  expect(result.report.status).toBe('verified');
  expect(result.report.verified).toBe(true);
  expect(result.report.read_only).toBe(true);
  expect(result.report.source_unchanged).toBe(true);
  expect(result.report.snapshot_match).toBe(true);
  expect(result.report.media_match).toBe(true);
  expect(result.report.source_counts).toEqual({ records: 1, households: 1, folders: 1 });
  expect(result.writes).toEqual([]);
  expect(JSON.stringify(result.report)).not.toContain('synthetic-d142-record');
  expect(JSON.stringify(result.report)).not.toContain('15.8');
});

test('D1.42 detects a backup that does not match the current local snapshot', async ({ page }) => {
  await page.goto('/migration-console.html', { waitUntil: 'domcontentloaded' });
  const result = await page.evaluate(async () => {
    const { createLegacyLocalStorageAdapter, LEGACY_STORAGE_KEYS } =
      await import('/src/storage/legacy-localstorage-adapter.js');
    const { createLegacyBackupEnvelope } = await import('/src/storage/legacy-backup-manifest.js');
    const { auditLegacyBackup } = await import('/src/storage/legacy-backup-audit.js');
    const values = new Map([
      [LEGACY_STORAGE_KEYS.records, JSON.stringify([{ id: 'synthetic-current' }])],
      [LEGACY_STORAGE_KEYS.households, '[]'],
      [LEGACY_STORAGE_KEYS.folders, '["Synthetic"]']
    ]);
    const storage = {
      getItem: key => values.has(key) ? values.get(key) : null,
      setItem: () => { throw new Error('write must not be called'); },
      removeItem: () => { throw new Error('remove must not be called'); }
    };
    const adapter = createLegacyLocalStorageAdapter(storage);
    const backupEnvelope = await createLegacyBackupEnvelope({
      records: [{ id: 'synthetic-backup' }], households: [], folders: ['Synthetic']
    });
    return auditLegacyBackup({ legacyAdapter: adapter, backupEnvelope });
  });

  expect(result.status).toBe('source_backup_mismatch');
  expect(result.verified).toBe(false);
  expect(result.read_only).toBe(true);
  expect(result.snapshot_match).toBe(false);
});

test('D1.42 refuses to label a legacy backup without an export-time manifest as verified', async ({ page }) => {
  await page.goto('/migration-console.html', { waitUntil: 'domcontentloaded' });
  const result = await page.evaluate(async () => {
    const { createLegacyLocalStorageAdapter, LEGACY_STORAGE_KEYS } =
      await import('/src/storage/legacy-localstorage-adapter.js');
    const { auditLegacyBackup } = await import('/src/storage/legacy-backup-audit.js');
    const values = new Map([
      [LEGACY_STORAGE_KEYS.records, '[]'],
      [LEGACY_STORAGE_KEYS.households, '[]'],
      [LEGACY_STORAGE_KEYS.folders, '["Khảo sát chung"]']
    ]);
    const storage = {
      getItem: key => values.has(key) ? values.get(key) : null,
      setItem: () => { throw new Error('write must not be called'); },
      removeItem: () => { throw new Error('remove must not be called'); }
    };
    const adapter = createLegacyLocalStorageAdapter(storage);
    return auditLegacyBackup({
      legacyAdapter: adapter,
      backupEnvelope: {
        project: 'NAM PHUOC 2027', schema: 'PHOTO-TO-GIS-1.5',
        records: [], households: [], folders: ['Khảo sát chung']
      }
    });
  });

  expect(result.status).toBe('manifest_missing');
  expect(result.verified).toBe(false);
  expect(result.backup_verification.manifest_present).toBe(false);
  expect(result.read_only).toBe(true);
});
