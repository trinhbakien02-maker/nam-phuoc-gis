import { test, expect } from '@playwright/test';

test('local-first repository atomically saves entity and outbox change', async ({ page }) => {
  await page.goto('/');
  const result = await page.evaluate(async () => {
    const repo = await import('/src/storage/local-first-repository.js');
    const saved = await repo.saveLocalEntity({
      entity_type: 'record', operation: 'create', idempotency_key: 'repo-record-1',
      device_id: 'device-a', entity: { id: 'repo-record-1', thumb: 'data:image/jpeg;base64,c3ludGhldGlj' }
    });
    const read = await repo.readLocalEntity('record', 'repo-record-1');
    const outbox = await import('/src/storage/offline-outbox.js');
    const rows = await outbox.listOfflineChanges();
    return { saved, read, rows };
  });
  expect(result.saved.status).toBe('created');
  expect(result.saved.revision).toBe(1);
  expect(result.read.entity.id).toBe('repo-record-1');
  expect(result.read.revision).toBe(1);
  expect(result.rows).toHaveLength(1);
  expect(result.rows[0].entity_id).toBe('repo-record-1');
});

test('local-first repository detects stale base revision without changing entity or outbox', async ({ page }) => {
  await page.goto('/');
  const result = await page.evaluate(async () => {
    const repo = await import('/src/storage/local-first-repository.js');
    const first = await repo.saveLocalEntity({
      entity_type: 'household', operation: 'create', idempotency_key: 'repo-house-1',
      entity: { household_id: 'repo-house-1', household_code: 'NP-001' }
    });
    const conflict = await repo.saveLocalEntity({
      entity_type: 'household', operation: 'update', idempotency_key: 'repo-house-2',
      expected_revision: 0,
      entity: { household_id: 'repo-house-1', household_code: 'NP-999' }
    });
    const after = await repo.readLocalEntity('household', 'repo-house-1');
    const outbox = await import('/src/storage/offline-outbox.js');
    return { first, conflict, after, rows: await outbox.listOfflineChanges() };
  });
  expect(result.first.revision).toBe(1);
  expect(result.conflict.status).toBe('conflict');
  expect(result.after.entity.household_code).toBe('NP-001');
  expect(result.after.revision).toBe(1);
  expect(result.rows).toHaveLength(1);
});

test('local-first repository rejects unsupported entity types and missing idempotency keys', async ({ page }) => {
  await page.goto('/');
  const result = await page.evaluate(async () => {
    const repo = await import('/src/storage/local-first-repository.js');
    const cases = [
      { entity_type: 'folder', entity: { name: 'folder' }, idempotency_key: 'x' },
      { entity_type: 'record', entity: { id: 'record' } }
    ];
    const rejected = [];
    for (const input of cases) {
      try { await repo.saveLocalEntity(input); rejected.push(false); }
      catch { rejected.push(true); }
    }
    return rejected;
  });
  expect(result).toEqual([true, true]);
});
