import { test, expect } from '@playwright/test';

test('D1.38 audits media links and SHA-256 using aggregate privacy-safe output', async ({ page }) => {
  await page.goto('/');
  const report = await page.evaluate(async () => {
    const media = await import('/src/storage/media-assets.js');
    await media.storeMediaAsset({
      record_id: 'known-record',
      media_id: 'known-media',
      blob: new Blob(['synthetic image'], { type: 'image/png' })
    });
    await media.storeMediaAsset({
      record_id: 'orphan-record',
      media_id: 'orphan-media',
      blob: new Blob(['orphan image'], { type: 'image/jpeg' })
    });
    return media.inspectMediaLinkageIntegrity([
      { id: 'known-record' },
      { id: 'legacy-only-record', thumb: 'data:image/png;base64,QUJD' }
    ]);
  });
  expect(report.read_only).toBe(true);
  expect(report.privacy_safe).toBe(true);
  expect(report.asset_count).toBe(2);
  expect(report.dangling_asset_count).toBe(1);
  expect(report.legacy_images_without_asset_count).toBe(1);
  expect(report.checksum_failure_count).toBe(0);
  expect(report.ok).toBe(false);
  expect(JSON.stringify(report)).not.toContain('known-record');
  expect(JSON.stringify(report)).not.toContain('orphan-media');
});

test('D1.38 detects checksum corruption without exposing media identifiers', async ({ page }) => {
  await page.goto('/');
  const report = await page.evaluate(async () => {
    const media = await import('/src/storage/media-assets.js');
    await media.storeMediaAsset({
      record_id: 'corrupt-record',
      media_id: 'corrupt-media',
      blob: new Blob(['original bytes'], { type: 'image/png' })
    });
    const { openDatabase } = await import('/src/storage/indexeddb-store.js');
    const db = await openDatabase();
    const tx = db.transaction(['media_assets'], 'readwrite');
    const store = tx.objectStore('media_assets');
    const asset = await new Promise((resolve, reject) => {
      const request = store.get('corrupt-media');
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    asset.blob = new Blob(['altered bytes'], { type: 'image/png' });
    store.put(asset);
    await new Promise((resolve, reject) => {
      tx.oncomplete = resolve; tx.onerror = () => reject(tx.error); tx.onabort = () => reject(tx.error);
    });
    db.close();
    return media.inspectMediaLinkageIntegrity([{ id: 'corrupt-record' }]);
  });
  expect(report.checksum_failure_count).toBe(1);
  expect(report.ok).toBe(false);
  expect(JSON.stringify(report)).not.toContain('corrupt-media');
  expect(JSON.stringify(report)).not.toContain('corrupt-record');
});

test('D1.38 reports clean media linkage without mutating IndexedDB or source records', async ({ page }) => {
  await page.goto('/');
  const result = await page.evaluate(async () => {
    const media = await import('/src/storage/media-assets.js');
    const record = { id: 'stable-record', thumb: 'data:image/png;base64,QUJD', gps: { lat: 15.8, lon: 108.2 } };
    await media.storeMediaAsset({
      record_id: record.id, media_id: 'stable-media',
      blob: new Blob(['ABC'], { type: 'image/png' })
    });
    const before = JSON.stringify(record);
    const beforeSummary = await media.getMediaStorageSummary();
    const report = await media.inspectMediaLinkageIntegrity([record]);
    const afterSummary = await media.getMediaStorageSummary();
    return { before, after: JSON.stringify(record), beforeSummary, afterSummary, report };
  });
  expect(result.before).toBe(result.after);
  expect(result.beforeSummary).toEqual(result.afterSummary);
  expect(result.report.ok).toBe(true);
  expect(result.report.read_only).toBe(true);
});
