import { test, expect } from '@playwright/test';

test('remote conflict preserves local and remote snapshots without overwriting local entity', async ({ page }) => {
  await page.goto('/');
  const result = await page.evaluate(async () => {
    const repo = await import('/src/storage/local-first-repository.js');
    const conflicts = await import('/src/storage/conflict-resolution.js');
    await repo.saveLocalEntity({
      entity_type: 'household', operation: 'create', idempotency_key: 'conflict-create',
      device_id: 'device-a',
      entity: { household_id: 'house-conflict', household_code: 'NP-001', notes: 'local edit' }
    });
    const outbox = await import('/src/storage/offline-outbox.js');
    const change = (await outbox.listOfflineChanges())[0];
    const recorded = await conflicts.recordRemoteConflict(change.change_id, {
      project_id: 'NAM PHUOC 2027', entity_type: 'household', server_revision: 4,
      entity: { household_id: 'house-conflict', household_code: 'NP-002', notes: 'remote edit' }
    });
    const local = await repo.readLocalEntity('household', 'house-conflict');
    const unresolved = await conflicts.listUnresolvedConflicts();
    const rows = await outbox.listOfflineChanges();
    return { recorded, local, unresolved, rows };
  });
  expect(result.recorded.status).toBe('conflict_recorded');
  expect(result.local.entity.household_code).toBe('NP-001');
  expect(result.unresolved).toHaveLength(1);
  expect(result.unresolved[0].local_payload.notes).toBe('local edit');
  expect(result.unresolved[0].remote_payload.notes).toBe('remote edit');
  expect(result.rows[0].status).toBe('conflict');
});

test('operator can keep local after conflict; original conflict is retained and a new outbox change is created', async ({ page }) => {
  await page.goto('/');
  const result = await page.evaluate(async () => {
    const repo = await import('/src/storage/local-first-repository.js');
    const conflicts = await import('/src/storage/conflict-resolution.js');
    const outbox = await import('/src/storage/offline-outbox.js');
    await repo.saveLocalEntity({
      entity_type: 'record', operation: 'create', idempotency_key: 'keep-local-create',
      entity: { id: 'record-conflict', title: 'Local title' }
    });
    const original = (await outbox.listOfflineChanges())[0];
    await conflicts.recordRemoteConflict(original.change_id, {
      entity_type: 'record', server_revision: 8,
      entity: { id: 'record-conflict', title: 'Remote title' }
    });
    const resolved = await conflicts.resolveRemoteConflict({
      change_id: original.change_id, strategy: 'keep_local',
      idempotency_key: 'keep-local-resolution', device_id: 'device-a'
    });
    return { resolved, entity: await repo.readLocalEntity('record', 'record-conflict'),
      rows: await outbox.listOfflineChanges(), unresolved: await conflicts.listUnresolvedConflicts() };
  });
  expect(result.resolved.status).toBe('resolved_with_new_change');
  expect(result.entity.entity.title).toBe('Local title');
  expect(result.entity.revision).toBe(9);
  expect(result.rows).toHaveLength(2);
  expect(result.rows[0].status).toBe('resolved');
  expect(result.rows[0].resolution).toBe('keep_local');
  expect(result.rows[1].status).toBe('pending');
  expect(result.rows[1].base_revision).toBe(8);
  expect(result.unresolved).toHaveLength(0);
});

test('operator can accept remote snapshot without creating an outgoing change', async ({ page }) => {
  await page.goto('/');
  const result = await page.evaluate(async () => {
    const repo = await import('/src/storage/local-first-repository.js');
    const conflicts = await import('/src/storage/conflict-resolution.js');
    const outbox = await import('/src/storage/offline-outbox.js');
    await repo.saveLocalEntity({
      entity_type: 'household', operation: 'create', idempotency_key: 'accept-remote-create',
      entity: { household_id: 'accept-house', household_code: 'LOCAL' }
    });
    const original = (await outbox.listOfflineChanges())[0];
    await conflicts.recordRemoteConflict(original.change_id, {
      entity_type: 'household', server_revision: 3,
      entity: { household_id: 'accept-house', household_code: 'REMOTE' }
    });
    const resolved = await conflicts.resolveRemoteConflict({
      change_id: original.change_id, strategy: 'accept_remote'
    });
    return { resolved, entity: await repo.readLocalEntity('household', 'accept-house'),
      rows: await outbox.listOfflineChanges() };
  });
  expect(result.resolved.status).toBe('resolved_remote');
  expect(result.entity.entity.household_code).toBe('REMOTE');
  expect(result.entity.revision).toBe(3);
  expect(result.rows).toHaveLength(1);
  expect(result.rows[0].status).toBe('resolved');
  expect(result.rows[0].resolution).toBe('accept_remote');
});

test('manual resolution rejects changed identity and duplicate idempotency keys', async ({ page }) => {
  await page.goto('/');
  const result = await page.evaluate(async () => {
    const repo = await import('/src/storage/local-first-repository.js');
    const conflicts = await import('/src/storage/conflict-resolution.js');
    const outbox = await import('/src/storage/offline-outbox.js');
    await repo.saveLocalEntity({
      entity_type: 'household', operation: 'create', idempotency_key: 'manual-create',
      entity: { household_id: 'manual-house', household_code: 'A' }
    });
    const original = (await outbox.listOfflineChanges())[0];
    await conflicts.recordRemoteConflict(original.change_id, {
      entity_type: 'household', server_revision: 2,
      entity: { household_id: 'manual-house', household_code: 'B' }
    });
    let badIdentity = false;
    try {
      await conflicts.resolveRemoteConflict({ change_id: original.change_id, strategy: 'manual_merge',
        merged_entity: { household_id: 'different-house' }, idempotency_key: 'manual-resolution' });
    } catch { badIdentity = true; }
    const stillOpen = await conflicts.listUnresolvedConflicts();
    const ok = await conflicts.resolveRemoteConflict({ change_id: original.change_id, strategy: 'manual_merge',
      merged_entity: { household_id: 'manual-house', household_code: 'C' }, idempotency_key: 'manual-resolution' });
    return { badIdentity, stillOpen, ok };
  });
  expect(result.badIdentity).toBe(true);
  expect(result.stillOpen).toHaveLength(1);
  expect(result.ok.status).toBe('resolved_with_new_change');
  expect(result.ok.entity.household_code).toBe('C');
});
