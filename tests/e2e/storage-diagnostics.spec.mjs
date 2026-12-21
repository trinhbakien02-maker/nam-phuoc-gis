import { test, expect } from '@playwright/test';

test('storage diagnostics are read-only and report browser capabilities, quota and local data', async ({ page }) => {
  await page.goto('/');
  const result = await page.evaluate(async () => {
    localStorage.setItem('np27_gis_v12', JSON.stringify([{ id: 'diag-record' }]));
    localStorage.setItem('np27_gis_v12_households', JSON.stringify([{ household_id: 'diag-house' }]));
    const module = await import('/src/storage/storage-diagnostics.js');
    const before = {
      records: localStorage.getItem('np27_gis_v12'),
      households: localStorage.getItem('np27_gis_v12_households')
    };
    const report = await module.inspectStorageReadiness();
    const after = {
      records: localStorage.getItem('np27_gis_v12'),
      households: localStorage.getItem('np27_gis_v12_households')
    };
    return { report, before, after };
  });
  expect(result.report.read_only).toBe(true);
  expect(result.report.local_storage.readable).toBe(true);
  expect(result.report.local_storage.keys.find(x => x.key === 'np27_gis_v12').present).toBe(true);
  expect(result.report.indexed_db.openable).toBe(true);
  expect(result.before).toEqual(result.after);
});

test('backup diagnostics accept only a matching export-time SHA-256 manifest', async ({ page }) => {
  await page.goto('/');
  const result = await page.evaluate(async () => {
    const module = await import('/src/storage/storage-diagnostics.js');
    const store = await import('/src/storage/indexeddb-store.js');
    const snapshot = {
      records: [{ id: 'diag-photo', thumb: 'data:image/png;base64,QUJD' }],
      households: [], folders: []
    };
    const envelope = {
      project: 'NAM PHUOC 2027', schema: 'PHOTO-TO-GIS-1.5',
      ...snapshot,
      media_manifest: await store.createMediaIntegrityReport(snapshot)
    };
    const valid = await module.inspectPortableBackup(envelope);
    envelope.records[0].thumb = 'data:image/png;base64,WFla';
    const tampered = await module.inspectPortableBackup(envelope);
    return { valid, tampered };
  });
  expect(result.valid.valid).toBe(true);
  expect(result.valid.sha256_manifest).toBe(true);
  expect(result.tampered.valid).toBe(false);
  expect(result.tampered.errors.join(' ')).toContain('SHA-256');
});

test('backup diagnostics reject unsupported project and missing manifest without writing data', async ({ page }) => {
  await page.goto('/');
  const result = await page.evaluate(async () => {
    const module = await import('/src/storage/storage-diagnostics.js');
    const store = await import('/src/storage/indexeddb-store.js');
    const envelope = {
      project: 'OTHER PROJECT', schema: 'PHOTO-TO-GIS-1.5',
      records: [], households: [], folders: []
    };
    const report = await module.inspectPortableBackup(envelope);
    const snapshot = await store.getSnapshot();
    return { report, snapshot };
  });
  expect(result.report.valid).toBe(false);
  expect(result.report.errors.join(' ')).toContain('Sai mã dự án');
  expect(result.snapshot.records).toHaveLength(0);
});
