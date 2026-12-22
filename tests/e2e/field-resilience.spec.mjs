import { test, expect } from '@playwright/test';

test('local-first data and idempotency survive a full page reload', async ({ page }) => {
  await page.goto('/');
  const first = await page.evaluate(async () => {
    const repo = await import('/src/storage/local-first-repository.js');
    return repo.saveLocalEntity({
      entity_type: 'record', operation: 'create',
      idempotency_key: 'reload-stable-key', device_id: 'field-device-a',
      entity: {
        id: 'reload-record-001',
        gps: { exif: { lat: 15.8, lng: 108.2 }, device: { lat: 15.9, lng: 108.3 }, selected_source: 'exif', review: true },
        surveyData: { flood_depth_cm: 45, water_level_m: 1.25, water_level_datum: 'house_floor' },
        thumb: 'data:image/jpeg;base64,c3ludGhldGlj'
      }
    });
  });
  expect(first.status).toBe('created');
  await page.reload();
  const afterReload = await page.evaluate(async () => {
    const repo = await import('/src/storage/local-first-repository.js');
    const outbox = await import('/src/storage/offline-outbox.js');
    const duplicate = await repo.saveLocalEntity({
      entity_type: 'record', operation: 'create',
      idempotency_key: 'reload-stable-key', device_id: 'field-device-a',
      entity: { id: 'reload-record-001', title: 'duplicate submission must not replace original' }
    });
    return {
      read: await repo.readLocalEntity('record', 'reload-record-001'),
      duplicate,
      rows: await outbox.listOfflineChanges()
    };
  });
  expect(afterReload.read.entity.gps.exif.lat).toBe(15.8);
  expect(afterReload.read.entity.gps.device.lat).toBe(15.9);
  expect(afterReload.read.entity.gps.review).toBe(true);
  expect(afterReload.read.entity.surveyData.water_level_m).toBe(1.25);
  expect(afterReload.read.entity.thumb).toContain('data:image/jpeg');
  expect(afterReload.duplicate.status).toBe('duplicate');
  expect(afterReload.rows).toHaveLength(1);
});

test('local-first writes remain available while browser network is offline', async ({ page, context }) => {
  await page.goto('/');
  // Load application modules while online; offline mode should test local storage,
  // not prevent the browser from downloading JavaScript modules for the first time.
  await page.evaluate(async () => {
    await import('/src/storage/local-first-repository.js');
    await import('/src/storage/offline-outbox.js');
  });
  await context.setOffline(true);
  const result = await page.evaluate(async () => {
    const repo = await import('/src/storage/local-first-repository.js');
    const outbox = await import('/src/storage/offline-outbox.js');
    const saved = await repo.saveLocalEntity({
      entity_type: 'record', operation: 'create', idempotency_key: 'offline-save-001',
      entity: { id: 'offline-record-001', title: 'saved without network' }
    });
    return { saved, rows: await outbox.listOfflineChanges() };
  });
  expect(result.saved.status).toBe('created');
  expect(result.rows).toHaveLength(1);
  expect(result.rows[0].status).toBe('pending');
  await context.setOffline(false);
});

test('two tabs sharing IndexedDB reject a stale household edit', async ({ page, context }) => {
  await page.goto('/');
  const second = await context.newPage();
  await second.goto('/');
  const initial = await page.evaluate(async () => {
    const repo = await import('/src/storage/local-first-repository.js');
    return repo.saveLocalEntity({
      entity_type: 'household', operation: 'create', idempotency_key: 'multi-tab-create',
      entity: { household_id: 'multi-tab-house', household_code: 'NP-001' }
    });
  });
  expect(initial.revision).toBe(1);
  const firstTabUpdate = await page.evaluate(async () => {
    const repo = await import('/src/storage/local-first-repository.js');
    return repo.saveLocalEntity({
      entity_type: 'household', operation: 'update', idempotency_key: 'multi-tab-update-a',
      expected_revision: 1,
      entity: { household_id: 'multi-tab-house', household_code: 'NP-002' }
    });
  });
  expect(firstTabUpdate.revision).toBe(2);
  const staleTab = await second.evaluate(async () => {
    const repo = await import('/src/storage/local-first-repository.js');
    return repo.saveLocalEntity({
      entity_type: 'household', operation: 'update', idempotency_key: 'multi-tab-update-b',
      expected_revision: 1,
      entity: { household_id: 'multi-tab-house', household_code: 'NP-999' }
    });
  });
  expect(staleTab.status).toBe('conflict');
  const finalState = await second.evaluate(async () => {
    const repo = await import('/src/storage/local-first-repository.js');
    const outbox = await import('/src/storage/offline-outbox.js');
    return { entity: await repo.readLocalEntity('household', 'multi-tab-house'), rows: await outbox.listOfflineChanges() };
  });
  expect(finalState.entity.entity.household_code).toBe('NP-002');
  expect(finalState.entity.revision).toBe(2);
  expect(finalState.rows).toHaveLength(2);
  await second.close();
});

test('read-only storage diagnostics preserve legacy photo and GPS source evidence', async ({ page }) => {
  await page.goto('/');
  const result = await page.evaluate(async () => {
    const legacy = [{
      id: 'legacy-gps-evidence',
      thumb: 'data:image/jpeg;base64,c3ludGhldGlj',
      gps: {
        exif: { lat: 15.8, lng: 108.2 },
        device: { lat: 15.9, lng: 108.3 },
        selected_source: 'exif',
        review: true
      }
    }];
    localStorage.setItem('np27_gis_v12', JSON.stringify(legacy));
    const before = localStorage.getItem('np27_gis_v12');
    const diagnostics = await import('/src/storage/storage-diagnostics.js');
    const report = await diagnostics.inspectStorageReadiness();
    const after = localStorage.getItem('np27_gis_v12');
    return { before, after, report };
  });
  expect(result.report.read_only).toBe(true);
  expect(result.before).toBe(result.after);
  const parsed = JSON.parse(result.after);
  expect(parsed[0].gps.exif.lat).toBe(15.8);
  expect(parsed[0].gps.device.lat).toBe(15.9);
  expect(parsed[0].gps.review).toBe(true);
  expect(parsed[0].thumb).toContain('data:image/jpeg');
});


test('aborted IndexedDB transaction never leaves an entity without its outbox change', async ({ page }) => {
  await page.goto('/');
  const result = await page.evaluate(async () => {
    const repo = await import('/src/storage/local-first-repository.js');
    const outbox = await import('/src/storage/offline-outbox.js');
    let rejected = false;
    try {
      await repo.saveLocalEntity({
        entity_type: 'record', operation: 'create',
        idempotency_key: 'atomic-abort-key',
        entity: {
          id: 'atomic-abort-record',
          // Functions cannot be structured-cloned by IndexedDB. This forces
          // the entity put to fail and the encompassing readwrite transaction to abort.
          invalidForIndexedDB: () => 'not cloneable'
        }
      });
    } catch { rejected = true; }
    const stored = await repo.readLocalEntity('record', 'atomic-abort-record');
    const rows = await outbox.listOfflineChanges();
    const db = await (await import('/src/storage/indexeddb-store.js')).openDatabase();
    const tx = db.transaction(['meta'], 'readonly');
    const revision = await new Promise((resolve, reject) => {
      const request = tx.objectStore('meta').get('local-revision:record:atomic-abort-record');
      request.onsuccess = () => resolve(request.result || null);
      request.onerror = () => reject(request.error);
    });
    await new Promise((resolve, reject) => {
      tx.oncomplete = resolve; tx.onerror = () => reject(tx.error); tx.onabort = () => reject(tx.error);
    });
    db.close();
    return { rejected, stored, rows, revision };
  });
  expect(result.rejected).toBe(true);
  expect(result.stored).toBeNull();
  expect(result.rows).toHaveLength(0);
  expect(result.revision).toBeNull();
});


test('interrupted readwrite transaction rolls back every queued write', async ({ page }) => {
  await page.goto('/');
  const result = await page.evaluate(async () => {
    const { openDatabase } = await import('/src/storage/indexeddb-store.js');
    const db = await openDatabase();
    const tx = db.transaction(['records', 'outbox', 'meta'], 'readwrite');
    tx.objectStore('records').put({ id: 'interrupted-write-record', title: 'must roll back' });
    tx.objectStore('outbox').put({
      change_id: 'interrupted-write-change', idempotency_key: 'interrupted-write-key',
      project_id: 'NAM PHUOC 2027', entity_type: 'record', entity_id: 'interrupted-write-record',
      operation: 'create', payload: { id: 'interrupted-write-record' }, status: 'pending',
      attempts: 0, created_at: new Date().toISOString()
    });
    tx.objectStore('meta').put({ key: 'local-revision:record:interrupted-write-record', revision: 1 });
    tx.abort();
    const aborted = await new Promise(resolve => {
      tx.onabort = () => resolve(true);
      tx.onerror = () => resolve(true);
      tx.oncomplete = () => resolve(false);
    });
    db.close();
    const verifyDb = await openDatabase();
    const verify = verifyDb.transaction(['records', 'outbox', 'meta'], 'readonly');
    const completed = new Promise((resolve, reject) => {
      verify.oncomplete = resolve; verify.onerror = () => reject(verify.error);
      verify.onabort = () => reject(verify.error);
    });
    const counts = await Promise.all(['records', 'outbox', 'meta'].map(name =>
      new Promise((resolve, reject) => {
        const request = verify.objectStore(name).count();
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      })
    ));
    await completed;
    verifyDb.close();
    return { aborted, counts };
  });
  expect(result.aborted).toBe(true);
  expect(result.counts).toEqual([0, 0, 0]);
  await page.reload();
  const afterReload = await page.evaluate(async () => {
    const repo = await import('/src/storage/local-first-repository.js');
    return repo.readLocalEntity('record', 'interrupted-write-record');
  });
  expect(afterReload).toBeNull();
});

test('large synthetic image Blob is stored and SHA-256 verified without data loss', async ({ page }) => {
  await page.goto('/');
  const result = await page.evaluate(async () => {
    const media = await import('/src/storage/media-assets.js');
    const bytes = new Uint8Array(3 * 1024 * 1024);
    for (let i = 0; i < bytes.length; i++) bytes[i] = i % 251;
    const blob = new Blob([bytes], { type: 'image/jpeg' });
    const saved = await media.storeMediaAsset({
      record_id: 'large-media-record', media_id: 'large-media-asset', blob,
      source: 'synthetic-resilience-test'
    });
    const loaded = await media.getMediaAsset('large-media-asset');
    const summary = await media.getMediaStorageSummary();
    return {
      saved, integrity: loaded.integrity, loadedSize: loaded.blob.size,
      summary
    };
  });
  expect(result.saved.byte_size).toBe(3 * 1024 * 1024);
  expect(result.integrity.ok).toBe(true);
  expect(result.loadedSize).toBe(3 * 1024 * 1024);
  expect(result.summary.total_bytes).toBe(3 * 1024 * 1024);
});

test('storage diagnostics flags high and critical quota estimates without writing project data', async ({ page }) => {
  await page.goto('/');
  const result = await page.evaluate(async () => {
    const original = Object.getOwnPropertyDescriptor(navigator, 'storage');
    Object.defineProperty(navigator, 'storage', {
      configurable: true,
      value: { estimate: async () => ({ usage: 920, quota: 1000 }) }
    });
    const diagnostics = await import('/src/storage/storage-diagnostics.js');
    const critical = await diagnostics.inspectStorageReadiness();
    Object.defineProperty(navigator, 'storage', {
      configurable: true,
      value: { estimate: async () => ({ usage: 800, quota: 1000 }) }
    });
    const high = await diagnostics.inspectStorageReadiness();
    if (original) Object.defineProperty(navigator, 'storage', original);
    return {
      critical: { warning: critical.quota.warning, ready: critical.ready_for_fieldwork },
      high: { warning: high.quota.warning, ready: high.ready_for_fieldwork }
    };
  });
  expect(result.critical).toEqual({ warning: 'critical', ready: false });
  expect(result.high.warning).toBe('high');
});


test('capacity guard refuses an image before writing when projected quota is insufficient', async ({ page }) => {
  await page.goto('/');
  const result = await page.evaluate(async () => {
    const original = Object.getOwnPropertyDescriptor(navigator, 'storage');
    Object.defineProperty(navigator, 'storage', {
      configurable: true,
      value: { estimate: async () => ({ usage: 950, quota: 1000 }) }
    });
    const guard = await import('/src/storage/storage-capacity-guard.js');
    const media = await import('/src/storage/media-assets.js');
    const report = await guard.inspectProjectedStorage({ additionalBytes: 40, reserveBytes: 20 });
    let error = null;
    try {
      await media.storeMediaAsset({
        record_id: 'quota-blocked-record',
        media_id: 'quota-blocked-media',
        blob: new Blob([new Uint8Array(40)], { type: 'image/jpeg' })
      });
    } catch (caught) {
      error = { name: caught.name, code: caught.code, details: caught.details };
    }
    const assets = await media.getMediaStorageSummary();
    if (original) Object.defineProperty(navigator, 'storage', original);
    else delete navigator.storage;
    return { report, error, assets };
  });
  expect(result.report.allowed).toBe(false);
  expect(result.report.warning).toBe('critical');
  expect(result.error.code).toBe('STORAGE_CAPACITY_INSUFFICIENT');
  expect(result.assets.count).toBe(0);
});

test('capacity guard treats estimates as advisory when Storage Estimate API is unavailable', async ({ page }) => {
  await page.goto('/');
  const result = await page.evaluate(async () => {
    const original = Object.getOwnPropertyDescriptor(navigator, 'storage');
    Object.defineProperty(navigator, 'storage', { configurable: true, value: undefined });
    const guard = await import('/src/storage/storage-capacity-guard.js');
    const report = await guard.inspectProjectedStorage({ additionalBytes: 1024 });
    if (original) Object.defineProperty(navigator, 'storage', original);
    else delete navigator.storage;
    return report;
  });
  expect(result.supported).toBe(false);
  expect(result.allowed).toBe(true);
  expect(result.estimated).toBe(false);
  expect(result.warning).toBe('unknown');
});

test('quota error classifier distinguishes browser quota exhaustion', async ({ page }) => {
  await page.goto('/');
  const result = await page.evaluate(async () => {
    const guard = await import('/src/storage/storage-capacity-guard.js');
    return {
      quota: guard.isQuotaExceededError(new DOMException('Storage full', 'QuotaExceededError')),
      ordinary: guard.isQuotaExceededError(new Error('Network unavailable'))
    };
  });
  expect(result).toEqual({ quota: true, ordinary: false });
});
