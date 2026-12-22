import { test, expect } from '@playwright/test';

test('D1.37 committed local write remains consistent after tab close and reopen', async ({ page, context }) => {
  await page.goto('/');
  const saved = await page.evaluate(async () => {
    const repo = await import('/src/storage/local-first-repository.js');
    return repo.saveLocalEntity({
      entity_type: 'household',
      operation: 'create',
      idempotency_key: 'd1-37-commit-boundary',
      device_id: 'synthetic-device',
      entity: { household_id: 'D1-37-SYN-HH', household_code: 'NP-SYN-137' }
    });
  });
  expect(saved.status).toBe('created');
  expect(saved.revision).toBe(1);
  await page.close();

  const reopened = await context.newPage();
  await reopened.goto('/');
  const result = await reopened.evaluate(async () => {
    const repo = await import('/src/storage/local-first-repository.js');
    const audit = await import('/src/storage/local-write-integrity.js');
    return {
      entity: await repo.readLocalEntity('household', 'D1-37-SYN-HH'),
      report: await audit.inspectLocalWriteIntegrity()
    };
  });
  expect(result.entity.entity.household_code).toBe('NP-SYN-137');
  expect(result.entity.revision).toBe(1);
  expect(result.report.ok).toBe(true);
  expect(result.report.checked_count).toBe(1);
  expect(result.report.consistent_count).toBe(1);
  expect(result.report.read_only).toBe(true);
  expect(JSON.stringify(result.report)).not.toContain('D1-37-SYN-HH');
  await reopened.close();
});

test('D1.37 integrity audit detects a missing outbox row without exposing identifiers', async ({ page }) => {
  await page.goto('/');
  const result = await page.evaluate(async () => {
    const repo = await import('/src/storage/local-first-repository.js');
    const { openDatabase } = await import('/src/storage/indexeddb-store.js');
    const audit = await import('/src/storage/local-write-integrity.js');
    await repo.saveLocalEntity({
      entity_type: 'record',
      operation: 'create',
      idempotency_key: 'd1-37-detect-orphan',
      entity: { id: 'D1-37-SYN-REC', title: 'synthetic only' }
    });
    const db = await openDatabase();
    const tx = db.transaction(['outbox'], 'readwrite');
    const done = new Promise((resolve, reject) => {
      tx.oncomplete = resolve;
      tx.onabort = () => reject(tx.error);
      tx.onerror = () => reject(tx.error);
    });
    const rows = await new Promise((resolve, reject) => {
      const request = tx.objectStore('outbox').getAll();
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    rows.forEach(row => tx.objectStore('outbox').delete(row.change_id));
    await done;
    db.close();
    return audit.inspectLocalWriteIntegrity();
  });
  expect(result.ok).toBe(false);
  expect(result.checked_count).toBe(1);
  expect(result.missing_outbox_count).toBe(1);
  expect(result.missing_entity_count).toBe(0);
  expect(result.revision_mismatch_count).toBe(0);
  expect(JSON.stringify(result)).not.toContain('D1-37-SYN-REC');
});

test('D1.37 interrupted IndexedDB commit leaves no entity, revision or outbox fragment after reopen', async ({ page, context }) => {
  await page.goto('/');
  const aborted = await page.evaluate(async () => {
    const { openDatabase } = await import('/src/storage/indexeddb-store.js');
    const db = await openDatabase();
    const tx = db.transaction(['records', 'meta', 'outbox'], 'readwrite');
    const finished = new Promise(resolve => {
      tx.oncomplete = () => resolve('complete');
      tx.onabort = () => resolve('abort');
      tx.onerror = () => resolve('abort');
    });
    tx.objectStore('records').put({ id: 'D1-37-ABORTED-REC', title: 'must not persist' });
    tx.objectStore('meta').put({
      key: 'local-revision:record:D1-37-ABORTED-REC',
      revision: 1,
      last_change_id: 'D1-37-ABORTED-CHANGE',
      idempotency_key: 'D1-37-aborted-key'
    });
    tx.objectStore('outbox').put({
      change_id: 'D1-37-ABORTED-CHANGE',
      idempotency_key: 'D1-37-aborted-key',
      entity_type: 'record',
      entity_id: 'D1-37-ABORTED-REC',
      local_revision: 1,
      status: 'pending'
    });
    tx.abort();
    const status = await finished;
    db.close();
    return status;
  });
  expect(aborted).toBe('abort');
  await page.close();

  const reopened = await context.newPage();
  await reopened.goto('/');
  const result = await reopened.evaluate(async () => {
    const { openDatabase } = await import('/src/storage/indexeddb-store.js');
    const audit = await import('/src/storage/local-write-integrity.js');
    const db = await openDatabase();
    const tx = db.transaction(['records', 'meta', 'outbox'], 'readonly');
    const done = new Promise((resolve, reject) => {
      tx.oncomplete = resolve;
      tx.onabort = () => reject(tx.error);
      tx.onerror = () => reject(tx.error);
    });
    const counts = await Promise.all(['records', 'meta', 'outbox'].map(name =>
      new Promise((resolve, reject) => {
        const request = tx.objectStore(name).count();
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      })
    ));
    await done;
    db.close();
    return { counts, audit: await audit.inspectLocalWriteIntegrity() };
  });
  expect(result.counts).toEqual([0, 0, 0]);
  expect(result.audit.ok).toBe(true);
  expect(result.audit.checked_count).toBe(0);
  await reopened.close();
});
