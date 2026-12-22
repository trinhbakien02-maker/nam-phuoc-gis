import { test, expect } from '@playwright/test';

test('cutover readiness is read-only and compares current localStorage with IndexedDB', async ({ page }) => {
  await page.goto('/');
  const result = await page.evaluate(async () => {
    localStorage.setItem('np27_gis_v12', JSON.stringify([
      { id: 'cutover-record', householdId: 'cutover-house', thumb: 'data:image/png;base64,QUJD' }
    ]));
    localStorage.setItem('np27_gis_v12_households', JSON.stringify([
      { household_id: 'cutover-house', household_code: 'NP-CUTOVER-01' }
    ]));
    localStorage.setItem('np27_gis_v12_folders', JSON.stringify(['Khảo sát chung']));
    const preview = await import('/src/storage/migration-preview.js');
    const store = await import('/src/storage/indexeddb-store.js');
    const module = await import('/src/storage/cutover-readiness.js');
    const source = preview.readLegacySnapshot().snapshot;
    await store.migrateLegacySnapshot(source);
    const before = [
      localStorage.getItem('np27_gis_v12'),
      localStorage.getItem('np27_gis_v12_households'),
      localStorage.getItem('np27_gis_v12_folders')
    ];
    const report = await module.inspectCutoverReadiness();
    const after = [
      localStorage.getItem('np27_gis_v12'),
      localStorage.getItem('np27_gis_v12_households'),
      localStorage.getItem('np27_gis_v12_folders')
    ];
    return { report, before, after };
  });
  expect(result.report.read_only).toBe(true);
  expect(result.report.writes_performed).toBe(false);
  expect(result.report.snapshot_comparison.ok).toBe(true);
  expect(result.report.household_links.dangling).toHaveLength(0);
  expect(result.report.media_linkage.legacy_thumbnails_without_blob).toEqual(['cutover-record']);
  expect(result.report.revision_coverage.records_without_revision).toEqual(['cutover-record']);
  expect(result.report.ready_for_operator_review).toBe(true);
  expect(result.report.cutover_authorized).toBe(false);
  expect(result.before).toEqual(result.after);
});

test('cutover readiness blocks mismatched snapshots and dangling household/media references', async ({ page }) => {
  await page.goto('/');
  const report = await page.evaluate(async () => {
    const store = await import('/src/storage/indexeddb-store.js');
    const module = await import('/src/storage/cutover-readiness.js');
    const source = {
      records: [{ id: 'source-record', householdId: 'missing-house', thumb: 'data:image/png;base64,QUJD' }],
      households: [], folders: []
    };
    await store.migrateLegacySnapshot(source);
    const db = await store.openDatabase();
    try {
      const tx = db.transaction(['media_assets'], 'readwrite');
      tx.objectStore('media_assets').add({
        media_id: 'orphan-media', record_id: 'not-in-records', project_id: 'NAM PHUOC 2027',
        mime_type: 'image/png', byte_size: 3, sha256: 'abc',
        blob: new Blob(['abc'], { type: 'image/png' })
      });
      await new Promise((resolve, reject) => {
        tx.oncomplete = resolve; tx.onerror = () => reject(tx.error); tx.onabort = () => reject(tx.error);
      });
    } finally { db.close(); }
    localStorage.setItem('np27_gis_v12', JSON.stringify([{ id: 'different-source' }]));
    localStorage.setItem('np27_gis_v12_households', JSON.stringify([]));
    localStorage.setItem('np27_gis_v12_folders', JSON.stringify([]));
    return module.inspectCutoverReadiness();
  });
  expect(report.ready_for_operator_review).toBe(false);
  expect(report.blockers.join(' ')).toContain('không khớp');
  expect(report.household_links.dangling).toHaveLength(1);
  expect(report.media_linkage.dangling_assets).toHaveLength(1);
  expect(report.media_integrity.ok).toBe(true);
  expect(report.media_assets_integrity.ok).toBe(false);
  expect(report.blockers.join(' ')).toContain('Blob media asset');
});
