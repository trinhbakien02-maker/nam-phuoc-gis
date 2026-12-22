import { test, expect } from '@playwright/test';

test('D1.39 builds a non-destructive recovery plan for assets left after record removal', async ({ page }) => {
  await page.goto('/');
  const result = await page.evaluate(async () => {
    const media = await import('/src/storage/media-assets.js');
    await media.storeMediaAsset({
      record_id: 'removed-record', media_id: 'retained-media',
      blob: new Blob(['synthetic retained photo'], { type: 'image/jpeg' })
    });
    const before = await media.getMediaStorageSummary();
    // An empty snapshot models a record no longer present; it does not delete the record or asset.
    const plan = await media.createMediaLifecycleRecoveryPlan([]);
    const after = await media.getMediaStorageSummary();
    const retained = await media.getMediaAsset('retained-media');
    return { before, after, plan, retained: retained.integrity.ok };
  });
  expect(result.plan.unlinked_asset_count).toBe(1);
  expect(result.plan.recovery_required).toBe(true);
  expect(result.plan.automatic_repair_performed).toBe(false);
  expect(result.plan.deletion_performed).toBe(false);
  expect(result.before).toEqual(result.after);
  expect(result.retained).toBe(true);
  expect(JSON.stringify(result.plan)).not.toContain('removed-record');
  expect(JSON.stringify(result.plan)).not.toContain('retained-media');
});

test('D1.39 preserves legacy image source and proposes verification before Blob ingestion', async ({ page }) => {
  await page.goto('/');
  const result = await page.evaluate(async () => {
    const media = await import('/src/storage/media-assets.js');
    const records = [{ id: 'legacy-record', thumb: 'data:image/png;base64,QUJD' }];
    const before = JSON.stringify(records);
    const plan = await media.createMediaLifecycleRecoveryPlan(records);
    return { plan, before, after: JSON.stringify(records), summary: await media.getMediaStorageSummary() };
  });
  expect(result.plan.legacy_image_without_asset_count).toBe(1);
  expect(result.plan.actions.some(item => item.code === 'PRESERVE_LEGACY_IMAGE_SOURCE')).toBe(true);
  expect(result.before).toBe(result.after);
  expect(result.summary.count).toBe(0);
});

test('D1.39 detects interrupted media transaction as an all-or-nothing write', async ({ page }) => {
  await page.goto('/');
  const result = await page.evaluate(async () => {
    const { openDatabase } = await import('/src/storage/indexeddb-store.js');
    const db = await openDatabase();
    const tx = db.transaction(['media_assets'], 'readwrite');
    tx.objectStore('media_assets').add({
      media_id: 'aborted-media', record_id: 'aborted-record',
      project_id: 'NAM PHUOC 2027', mime_type: 'image/png',
      byte_size: 3, sha256: 'synthetic-not-committed',
      source: 'synthetic-test', blob: new Blob(['abc'], { type: 'image/png' }),
      created_at: new Date().toISOString(), verification_status: 'verified_at_ingest'
    });
    tx.abort();
    const aborted = await new Promise(resolve => {
      tx.onabort = () => resolve(true);
      tx.onerror = () => resolve(true);
      tx.oncomplete = () => resolve(false);
    });
    db.close();
    const media = await import('/src/storage/media-assets.js');
    const summary = await media.getMediaStorageSummary();
    const absent = await media.getMediaAsset('aborted-media');
    const plan = await media.createMediaLifecycleRecoveryPlan([]);
    return { aborted, summary, absent, plan };
  });
  expect(result.aborted).toBe(true);
  expect(result.summary.count).toBe(0);
  expect(result.absent).toBeNull();
  expect(result.plan.asset_count).toBe(0);
  expect(result.plan.deletion_performed).toBe(false);
});

test('D1.39 recovery plan identifies checksum failures but never overwrites the asset', async ({ page }) => {
  await page.goto('/');
  const result = await page.evaluate(async () => {
    const media = await import('/src/storage/media-assets.js');
    await media.storeMediaAsset({
      record_id: 'checksum-record', media_id: 'checksum-media',
      blob: new Blob(['original'], { type: 'image/png' })
    });
    const { openDatabase } = await import('/src/storage/indexeddb-store.js');
    const db = await openDatabase();
    const tx = db.transaction(['media_assets'], 'readwrite');
    const store = tx.objectStore('media_assets');
    const asset = await new Promise((resolve, reject) => {
      const req = store.get('checksum-media');
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    asset.blob = new Blob(['changed'], { type: 'image/png' });
    store.put(asset);
    await new Promise((resolve, reject) => {
      tx.oncomplete = resolve; tx.onerror = () => reject(tx.error); tx.onabort = () => reject(tx.error);
    });
    db.close();
    const before = await media.getMediaStorageSummary();
    const plan = await media.createMediaLifecycleRecoveryPlan([{ id: 'checksum-record' }]);
    const after = await media.getMediaStorageSummary();
    return { before, after, plan };
  });
  expect(result.plan.integrity_failure_count).toBe(1);
  expect(result.plan.recovery_required).toBe(true);
  expect(result.plan.actions.some(item => item.code === 'VERIFY_MEDIA_FROM_BACKUP')).toBe(true);
  expect(result.before).toEqual(result.after);
  expect(JSON.stringify(result.plan)).not.toContain('checksum-media');
  expect(JSON.stringify(result.plan)).not.toContain('checksum-record');
});
