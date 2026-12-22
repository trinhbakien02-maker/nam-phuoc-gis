import { test, expect } from '@playwright/test';

test('D1.2 re-checks membership before every push and stops after revocation', async ({ page }) => {
  await page.goto('/');
  const report = await page.evaluate(async () => {
    const repo = await import('/src/storage/local-first-repository.js');
    const sync = await import('/src/storage/sync-engine.js');
    const outbox = await import('/src/storage/offline-outbox.js');
    const { createAuthorizedTransport } = await import('/src/security/authorized-transport.js');

    for (let i = 0; i < 2; i++) {
      await repo.saveLocalEntity({ entity_type: 'record', operation: 'create',
        idempotency_key: 'd12-revoke-' + i, device_id: 'synthetic-device-' + i,
        entity: { id: 'd12-revoke-record-' + i } });
    }
    const session = { subject: 'synthetic-user', expires_at: new Date(Date.now()+60000).toISOString() };
    let active = true;
    const sent = [];
    const transport = createAuthorizedTransport({
      sessionProvider: async () => session,
      membershipProvider: async () => ({ subject: session.subject,
        project_id: 'NAM PHUOC 2027', role: 'field_surveyor',
        status: active ? 'active' : 'revoked' }),
      transport: { async pushChange(change) {
        sent.push(change.change_id);
        active = false;
        return { status: 'accepted', server_revision: 1 };
      }}
    });
    const result = await sync.syncPendingChanges({ limit: 2, transport });
    const rows = await outbox.listOfflineChanges();
    return { result, sent, rows: rows.filter(x => x.idempotency_key.startsWith('d12-revoke-')) };
  });
  expect(report.result.selected).toBe(2);
  expect(report.sent).toHaveLength(1);
  expect(report.result.synced).toBe(1);
  expect(report.result.failed).toBe(1);
  expect(report.rows.filter(x => x.status === 'synced')).toHaveLength(1);
  expect(report.rows.filter(x => x.status === 'failed')[0].last_error).toContain('project_membership_required');
});

test('D1.2 refuses sync when permission was revoked before the first push', async ({ page }) => {
  await page.goto('/');
  const report = await page.evaluate(async () => {
    const repo = await import('/src/storage/local-first-repository.js');
    const sync = await import('/src/storage/sync-engine.js');
    const outbox = await import('/src/storage/offline-outbox.js');
    const { createAuthorizedTransport } = await import('/src/security/authorized-transport.js');
    await repo.saveLocalEntity({ entity_type: 'record', operation: 'create',
      idempotency_key: 'd12-already-revoked', entity: { id: 'd12-already-revoked' } });
    const session = { subject: 'synthetic-user', expires_at: new Date(Date.now()+60000).toISOString() };
    let pushes = 0;
    const transport = createAuthorizedTransport({
      sessionProvider: async () => session,
      membershipProvider: async () => ({ subject: session.subject,
        project_id: 'NAM PHUOC 2027', role: 'field_surveyor', status: 'revoked' }),
      transport: { async pushChange() { pushes++; return { status:'accepted', server_revision:1 }; } }
    });
    const result = await sync.syncPendingChanges({ transport });
    return { result, pushes, row: (await outbox.listOfflineChanges())[0] };
  });
  expect(report.pushes).toBe(0);
  expect(report.result.failed).toBe(1);
  expect(report.row.status).toBe('failed');
  expect(report.row.last_error).toContain('project_membership_required');
});
