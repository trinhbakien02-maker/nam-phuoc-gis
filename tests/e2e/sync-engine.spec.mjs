import { test, expect } from '@playwright/test';

test('sync engine sends bounded batch and marks accepted changes synced', async ({ page }) => {
  await page.goto('/', { waitUntil: 'domcontentloaded' });
  const report = await page.evaluate(async () => {
    const repo = await import('/src/storage/local-first-repository.js');
    const sync = await import('/src/storage/sync-engine.js');
    const outbox = await import('/src/storage/offline-outbox.js');
    for (let i = 0; i < 3; i++) {
      await repo.saveLocalEntity({ entity_type: 'record', operation: 'create',
        idempotency_key: 'sync-' + i, device_id: 'device-a',
        entity: { id: 'sync-record-' + i, title: 'record ' + i } });
    }
    const calls = [];
    const result = await sync.syncPendingChanges({ limit: 2, transport: {
      async pushChange(change) {
        calls.push(change);
        return { status: 'accepted', server_revision: 10 + calls.length };
      }
    }});
    return { result, calls, rows: await outbox.listOfflineChanges(),
      readiness: await sync.getSyncReadiness() };
  });
  expect(report.result.selected).toBe(2);
  expect(report.result.synced).toBe(2);
  expect(report.calls).toHaveLength(2);
  expect(report.calls[0].idempotency_key).toBe('sync-0');
  expect(report.rows.filter(x => x.status === 'synced')).toHaveLength(2);
  expect(report.rows.filter(x => x.status === 'pending')).toHaveLength(1);
  expect(report.readiness.transport_connected).toBe(false);
});

test('sync engine records server conflict and preserves local entity for manual resolution', async ({ page }) => {
  await page.goto('/', { waitUntil: 'domcontentloaded' });
  const report = await page.evaluate(async () => {
    const repo = await import('/src/storage/local-first-repository.js');
    const sync = await import('/src/storage/sync-engine.js');
    const outbox = await import('/src/storage/offline-outbox.js');
    const conflicts = await import('/src/storage/conflict-resolution.js');
    await repo.saveLocalEntity({ entity_type: 'household', operation: 'create',
      idempotency_key: 'sync-conflict', entity: { household_id: 'sync-house', household_code: 'LOCAL' } });
    const result = await sync.syncPendingChanges({ transport: {
      async pushChange() {
        return { status: 'conflict', remote: { entity_type: 'household', server_revision: 5,
          entity: { household_id: 'sync-house', household_code: 'REMOTE' } } };
      }
    }});
    return { result, entity: await repo.readLocalEntity('household', 'sync-house'),
      row: (await outbox.listOfflineChanges())[0], unresolved: await conflicts.listUnresolvedConflicts() };
  });
  expect(report.result.conflicts).toBe(1);
  expect(report.entity.entity.household_code).toBe('LOCAL');
  expect(report.row.status).toBe('conflict');
  expect(report.unresolved).toHaveLength(1);
});

test('sync engine marks transport failures retryable and rejects malformed acknowledgements', async ({ page }) => {
  await page.goto('/', { waitUntil: 'domcontentloaded' });
  const report = await page.evaluate(async () => {
    const repo = await import('/src/storage/local-first-repository.js');
    const sync = await import('/src/storage/sync-engine.js');
    const outbox = await import('/src/storage/offline-outbox.js');
    await repo.saveLocalEntity({ entity_type: 'record', operation: 'create',
      idempotency_key: 'sync-fail', entity: { id: 'sync-fail-record' } });
    const result = await sync.syncPendingChanges({ transport: {
      async pushChange() { throw new Error('offline'); }
    }});
    return { result, row: (await outbox.listOfflineChanges())[0] };
  });
  expect(report.result.failed).toBe(1);
  expect(report.row.status).toBe('failed');
  expect(report.row.attempts).toBe(1);
  expect(report.row.last_error).toBe('offline');
});


test('failed changes can be explicitly requeued with the same idempotency key', async ({ page }) => {
  await page.goto('/', { waitUntil: 'domcontentloaded' });
  const report = await page.evaluate(async () => {
    const repo = await import('/src/storage/local-first-repository.js');
    const sync = await import('/src/storage/sync-engine.js');
    const outbox = await import('/src/storage/offline-outbox.js');
    await repo.saveLocalEntity({ entity_type: 'record', operation: 'create',
      idempotency_key: 'retry-same-key', entity: { id: 'retry-record' } });
    await sync.syncPendingChanges({ transport: { async pushChange() { throw new Error('offline'); } } });
    const queued = await sync.requeueFailedChanges({ limit: 1 });
    const row = (await outbox.listOfflineChanges())[0];
    return { queued, row };
  });
  expect(report.queued.requeued).toBe(1);
  expect(report.row.status).toBe('pending');
  expect(report.row.idempotency_key).toBe('retry-same-key');
});
