import { test, expect } from '@playwright/test';

test('stores image Blob with SHA-256 metadata and verifies bytes on read', async ({ page }) => {
  await page.goto('/');
  const result = await page.evaluate(async () => {
    const media = await import('/src/storage/media-assets.js');
    const blob = new Blob(['NAM PHUOC MEDIA TEST'], { type: 'image/png' });
    const saved = await media.storeMediaAsset({
      record_id: 'media-record-1', blob, media_id: 'media-asset-1'
    });
    const read = await media.getMediaAsset('media-asset-1');
    return { saved, read: {
      id: read.media_id, record: read.record_id, type: read.mime_type,
      size: read.byte_size, integrity: read.integrity
    }, summary: await media.getMediaStorageSummary() };
  });
  expect(result.saved.sha256).toMatch(/^[a-f0-9]{64}$/);
  expect(result.read.integrity.ok).toBe(true);
  expect(result.read.size).toBe(20);
  expect(result.summary.count).toBe(1);
});

test('ingests legacy image data URL as Blob without mutating source record', async ({ page }) => {
  await page.goto('/');
  const result = await page.evaluate(async () => {
    const original = {
      id: 'legacy-photo-record',
      thumb: 'data:image/png;base64,QUJD',
      exif: { lat: 15.9, lon: 108.2 }
    };
    const before = JSON.stringify(original);
    const media = await import('/src/storage/media-assets.js');
    const saved = await media.storeMediaAsset({
      record_id: original.id, data_url: original.thumb, media_id: 'legacy-asset'
    });
    const after = JSON.stringify(original);
    const asset = await media.getMediaAsset(saved.media_id);
    return { before, after, size: asset.byte_size, type: asset.mime_type, ok: asset.integrity.ok };
  });
  expect(result.before).toBe(result.after);
  expect(result.size).toBe(3);
  expect(result.type).toBe('image/png');
  expect(result.ok).toBe(true);
});

test('rejects invalid media and duplicate media IDs without corrupting existing asset', async ({ page }) => {
  await page.goto('/');
  const result = await page.evaluate(async () => {
    const media = await import('/src/storage/media-assets.js');
    const first = await media.storeMediaAsset({
      record_id: 'record-x', blob: new Blob(['abc'], { type: 'image/jpeg' }), media_id: 'unique-media'
    });
    let badType = false, duplicate = false, empty = false;
    try { await media.storeMediaAsset({ record_id: 'x', blob: new Blob(['x'], { type: 'text/plain' }) }); }
    catch { badType = true; }
    try { await media.storeMediaAsset({ record_id: 'x', blob: new Blob(['def'], { type: 'image/jpeg' }), media_id: 'unique-media' }); }
    catch { duplicate = true; }
    try { await media.storeMediaAsset({ record_id: 'x', blob: new Blob([], { type: 'image/jpeg' }) }); }
    catch { empty = true; }
    const check = await media.getMediaAsset('unique-media');
    return { first, badType, duplicate, empty, integrity: check.integrity.ok, summary: await media.getMediaStorageSummary() };
  });
  expect(result.badType).toBe(true);
  expect(result.duplicate).toBe(true);
  expect(result.empty).toBe(true);
  expect(result.integrity).toBe(true);
  expect(result.summary.count).toBe(1);
});

test('IndexedDB v2 outbox and existing records survive upgrade to media-assets v3', async ({ page }) => {
  await page.goto('/');
  const result = await page.evaluate(async () => {
    const legacy = await new Promise((resolve, reject) => {
      const request = indexedDB.open('nam-phuoc-2027-gis', 2);
      request.onupgradeneeded = () => {
        const db = request.result;
        db.createObjectStore('records', { keyPath: 'id' });
        db.createObjectStore('households', { keyPath: 'household_id' });
        db.createObjectStore('folders', { keyPath: 'name' });
        db.createObjectStore('meta', { keyPath: 'key' });
        const outbox = db.createObjectStore('outbox', { keyPath: 'change_id' });
        outbox.createIndex('idempotency_key', 'idempotency_key', { unique: true });
        outbox.createIndex('status_created_at', ['status', 'created_at']);
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    const tx = legacy.transaction(['records', 'outbox'], 'readwrite');
    tx.objectStore('records').put({ id: 'v2-record', preserved: true });
    tx.objectStore('outbox').put({ change_id: 'v2-change', idempotency_key: 'v2-idem', status: 'pending' });
    await new Promise((resolve, reject) => {
      tx.oncomplete = resolve; tx.onerror = () => reject(tx.error); tx.onabort = () => reject(tx.error);
    });
    legacy.close();
    const media = await import('/src/storage/media-assets.js');
    await media.storeMediaAsset({
      record_id: 'new-record', blob: new Blob(['image'], { type: 'image/png' }), media_id: 'v3-media'
    });
    const { openDatabase } = await import('/src/storage/indexeddb-store.js');
    const db = await openDatabase();
    const read = db.transaction(['records', 'outbox', 'media_assets'], 'readonly');
    const [record, change, count] = await Promise.all([
      new Promise((resolve, reject) => { const q=read.objectStore('records').get('v2-record'); q.onsuccess=()=>resolve(q.result); q.onerror=()=>reject(q.error); }),
      new Promise((resolve, reject) => { const q=read.objectStore('outbox').get('v2-change'); q.onsuccess=()=>resolve(q.result); q.onerror=()=>reject(q.error); }),
      new Promise((resolve, reject) => { const q=read.objectStore('media_assets').count(); q.onsuccess=()=>resolve(q.result); q.onerror=()=>reject(q.error); })
    ]);
    db.close();
    return { record, change, count };
  });
  expect(result.record.preserved).toBe(true);
  expect(result.change.idempotency_key).toBe('v2-idem');
  expect(result.count).toBe(1);
});


test('portable media manifest validates SHA-256 and restores only into an empty store', async ({ page }) => {
  await page.goto('/');
  const result = await page.evaluate(async () => {
    const media = await import('/src/storage/media-assets.js');
    await media.storeMediaAsset({
      record_id: 'backup-record', blob: new Blob(['backup image bytes'], { type: 'image/webp' }),
      media_id: 'backup-media'
    });
    const envelope = await media.createMediaBackupEnvelope();
    const inspected = await media.inspectMediaBackupEnvelope(envelope);
    const tampered = structuredClone(envelope);
    tampered.assets[0].data_url = 'data:image/webp;base64,VEFNRVJFRA==';
    const tamperedReport = await media.inspectMediaBackupEnvelope(tampered);
    const db = await new Promise((resolve, reject) => {
      const req = indexedDB.open('nam-phuoc-2027-gis');
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    db.close();
    await new Promise((resolve, reject) => {
      const req = indexedDB.deleteDatabase('nam-phuoc-2027-gis');
      req.onsuccess = resolve; req.onerror = () => reject(req.error);
      req.onblocked = () => reject(new Error('delete blocked'));
    });
    let tamperedRestoreRefused = false;
    try { await media.restoreMediaBackupToEmptyStore(tampered); }
    catch { tamperedRestoreRefused = true; }
    const emptyAfterTamperedAttempt = await media.getMediaStorageSummary();
    const restored = await media.restoreMediaBackupToEmptyStore(envelope);
    let refused = false;
    try { await media.restoreMediaBackupToEmptyStore(envelope); } catch { refused = true; }
    const asset = await media.getMediaAsset('backup-media');
    return { inspected, tamperedReport, tamperedRestoreRefused, emptyAfterTamperedAttempt,
      restored, refused, integrity: asset.integrity.ok };
  });
  expect(result.inspected.ok).toBe(true);
  expect(result.tamperedReport.ok).toBe(false);
  expect(result.tamperedRestoreRefused).toBe(true);
  expect(result.emptyAfterTamperedAttempt.count).toBe(0);
  expect(result.restored.status).toBe('restored_and_verified');
  expect(result.refused).toBe(true);
  expect(result.integrity).toBe(true);
});

test('media linkage audit reports dangling assets and legacy thumbnails not yet copied', async ({ page }) => {
  await page.goto('/');
  const report = await page.evaluate(async () => {
    const media = await import('/src/storage/media-assets.js');
    await media.storeMediaAsset({
      record_id: 'orphan-record', blob: new Blob(['orphan'], { type: 'image/png' }), media_id: 'orphan-media'
    });
    await media.storeMediaAsset({
      record_id: 'record-with-blob', blob: new Blob(['present'], { type: 'image/png' }), media_id: 'present-media'
    });
    return media.createMediaLinkageReport([
      { id: 'record-with-blob' },
      { id: 'legacy-only', thumb: 'data:image/png;base64,QUJD' }
    ]);
  });
  expect(report.dangling_assets).toEqual([{ media_id: 'orphan-media', record_id: 'orphan-record' }]);
  expect(report.legacy_thumbnails_without_blob).toEqual(['legacy-only']);
  expect(report.ok).toBe(false);
});
