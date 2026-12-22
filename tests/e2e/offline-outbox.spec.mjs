import { test, expect } from '@playwright/test';

test('offline outbox persists locally and deduplicates idempotency keys', async ({ page }) => {
  // These tests import local storage modules only; do not wait for remote CDN scripts.
  await page.goto('/', { waitUntil: 'domcontentloaded' });
  const result = await page.evaluate(async () => {
    const outbox = await import('/src/storage/offline-outbox.js');
    const input = {
      idempotency_key: 'idem-001',
      entity_type: 'record',
      entity_id: 'survey-001',
      operation: 'create',
      device_id: 'field-device-a',
      payload: { id: 'survey-001', thumb: 'data:image/jpeg;base64,c3ludGhldGlj' }
    };
    const first = await outbox.enqueueOfflineChange(input);
    const duplicate = await outbox.enqueueOfflineChange(input);
    const rows = await outbox.listOfflineChanges();
    return { first, duplicate, rows, summary: await outbox.getOfflineQueueSummary() };
  });
  expect(result.first.status).toBe('queued');
  expect(result.duplicate.status).toBe('duplicate');
  expect(result.rows).toHaveLength(1);
  expect(result.rows[0].payload.thumb).toContain('data:image/jpeg');
  expect(result.summary.pending).toBe(1);
});

test('outbox records failed attempts and only permits safe state transitions', async ({ page }) => {
  await page.goto('/', { waitUntil: 'domcontentloaded' });
  const result = await page.evaluate(async () => {
    const outbox = await import('/src/storage/offline-outbox.js');
    const queued = await outbox.enqueueOfflineChange({
      idempotency_key: 'idem-002', entity_type: 'household',
      entity_id: 'hh-001', operation: 'update', payload: { notes: 'field note' }
    });
    const failed = await outbox.updateOfflineChangeState(queued.change.change_id, 'failed', { error: 'Network unavailable' });
    const retry = await outbox.updateOfflineChangeState(queued.change.change_id, 'pending');
    const conflict = await outbox.updateOfflineChangeState(queued.change.change_id, 'conflict');
    let conflictRetryRejected = false;
    try { await outbox.updateOfflineChangeState(queued.change.change_id, 'pending'); }
    catch { conflictRetryRejected = true; }
    return { failed, retry, conflict, conflictRetryRejected };
  });
  expect(result.failed.attempts).toBe(1);
  expect(result.failed.last_error).toBe('Network unavailable');
  expect(result.retry.status).toBe('pending');
  expect(result.conflict.status).toBe('conflict');
  expect(result.conflictRetryRejected).toBe(true);
});

test('outbox rejects invalid project, operation and malformed payload', async ({ page }) => {
  await page.goto('/', { waitUntil: 'domcontentloaded' });
  const result = await page.evaluate(async () => {
    const outbox = await import('/src/storage/offline-outbox.js');
    const cases = [
      { project_id: 'OTHER', idempotency_key: 'a', entity_type: 'record', entity_id: '1', operation: 'create', payload: {} },
      { idempotency_key: 'b', entity_type: 'record', entity_id: '1', operation: 'delete', payload: {} },
      { idempotency_key: 'c', entity_type: 'record', entity_id: '1', operation: 'create', payload: [] }
    ];
    const rejected = [];
    for (const item of cases) {
      try { await outbox.enqueueOfflineChange(item); rejected.push(false); }
      catch { rejected.push(true); }
    }
    return { rejected, rows: await outbox.listOfflineChanges() };
  });
  expect(result.rejected).toEqual([true, true, true]);
  expect(result.rows).toHaveLength(0);
});

test('IndexedDB v1 data survives non-destructive upgrade to offline outbox v2', async ({ page }) => {
  await page.goto('/', { waitUntil: 'domcontentloaded' });
  const result = await page.evaluate(async () => {
    const legacy = await new Promise((resolve, reject) => {
      const request = indexedDB.open('nam-phuoc-2027-gis', 1);
      request.onupgradeneeded = () => {
        const db = request.result;
        db.createObjectStore('records', { keyPath: 'id' });
        db.createObjectStore('households', { keyPath: 'household_id' });
        db.createObjectStore('folders', { keyPath: 'name' });
        db.createObjectStore('meta', { keyPath: 'key' });
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    const tx = legacy.transaction(['records'], 'readwrite');
    tx.objectStore('records').put({ id: 'legacy-v1-record', value: 'preserve-me' });
    await new Promise((resolve, reject) => {
      tx.oncomplete = resolve; tx.onerror = () => reject(tx.error); tx.onabort = () => reject(tx.error);
    });
    legacy.close();
    const [{ openDatabase }, outbox] = await Promise.all([
      import('/src/storage/indexeddb-store.js'),
      import('/src/storage/offline-outbox.js')
    ]);
    await outbox.enqueueOfflineChange({
      idempotency_key: 'upgrade-check', entity_type: 'record',
      entity_id: 'new-record', operation: 'update', payload: { value: 'new' }
    });
    const upgraded = await openDatabase();
    const read = upgraded.transaction(['records', 'outbox'], 'readonly');
    const record = await new Promise((resolve, reject) => {
      const req = read.objectStore('records').get('legacy-v1-record');
      req.onsuccess = () => resolve(req.result); req.onerror = () => reject(req.error);
    });
    const count = await new Promise((resolve, reject) => {
      const req = read.objectStore('outbox').count();
      req.onsuccess = () => resolve(req.result); req.onerror = () => reject(req.error);
    });
    upgraded.close();
    return { record, count };
  });
  expect(result.record.value).toBe('preserve-me');
  expect(result.count).toBe(1);
});
