import { test, expect } from '@playwright/test';

test('D1.36 recovers pending local changes after abrupt tab closure without exposing household data', async ({ page, context }) => {
  // This storage recovery test does not depend on remote CDN assets reaching the load event.
  await page.goto('/', { waitUntil: 'domcontentloaded' });
  const saved = await page.evaluate(async () => {
    const repo = await import('/src/storage/local-first-repository.js');
    return repo.saveLocalEntity({
      entity_type: 'household',
      operation: 'create',
      idempotency_key: 'd1-36-crash-recovery-key',
      device_id: 'synthetic-device',
      entity: {
        household_id: 'SYNTHETIC-HOUSEHOLD-136',
        household_code: 'NP-SYN-136',
        notes: 'synthetic private note must not appear in diagnostics',
        gps: { lat: 15.8, lon: 108.2 }
      }
    });
  });
  expect(saved.status).toBe('created');
  await page.close();

  const reopened = await context.newPage();
  await reopened.goto('/', { waitUntil: 'domcontentloaded' });
  const recovered = await reopened.evaluate(async () => {
    const repo = await import('/src/storage/local-first-repository.js');
    const status = await import('/src/storage/offline-recovery-status.js');
    return {
      entity: await repo.readLocalEntity('household', 'SYNTHETIC-HOUSEHOLD-136'),
      report: await status.getOfflineRecoveryStatus()
    };
  });

  expect(recovered.entity.entity.household_code).toBe('NP-SYN-136');
  expect(recovered.report.state).toBe('waiting');
  expect(recovered.report.summary).toMatchObject({ total: 1, pending: 1, failed: 0, conflict: 0 });
  expect(recovered.report.oldest_pending_at).toBeTruthy();
  expect(recovered.report.privacy).toEqual({
    aggregate_only: true,
    includes_entity_identifiers: false,
    includes_payloads: false,
    includes_coordinates: false,
    includes_media: false,
    includes_error_details: false
  });
  expect(JSON.stringify(recovered.report)).not.toContain('SYNTHETIC-HOUSEHOLD-136');
  expect(JSON.stringify(recovered.report)).not.toContain('synthetic private note');
  await reopened.close();
});

test('D1.36 distinguishes pending, failed and conflict work in aggregate recovery status', async ({ page }) => {
  await page.goto('/', { waitUntil: 'domcontentloaded' });
  const result = await page.evaluate(async () => {
    const outbox = await import('/src/storage/offline-outbox.js');
    const status = await import('/src/storage/offline-recovery-status.js');
    const pending = await outbox.enqueueOfflineChange({
      entity_type: 'record', operation: 'create',
      idempotency_key: 'd1-36-pending', entity_id: 'SYN-REC-P',
      payload: { title: 'synthetic pending' }
    });
    const failed = await outbox.enqueueOfflineChange({
      entity_type: 'record', operation: 'update',
      idempotency_key: 'd1-36-failed', entity_id: 'SYN-REC-F',
      payload: { title: 'synthetic failed' }
    });
    const conflict = await outbox.enqueueOfflineChange({
      entity_type: 'household', operation: 'update',
      idempotency_key: 'd1-36-conflict', entity_id: 'SYN-HH-C',
      payload: { household_code: 'SYN-C' }
    });
    await outbox.updateOfflineChangeState(failed.change.change_id, 'failed', { error: 'synthetic transport failure' });
    await outbox.updateOfflineChangeState(conflict.change.change_id, 'conflict');
    return status.getOfflineRecoveryStatus({ now: '2026-12-22T12:00:00.000Z' });
  });

  expect(result.state).toBe('attention_required');
  expect(result.attention_required).toBe(true);
  expect(result.summary).toMatchObject({ total: 3, pending: 1, failed: 1, conflict: 1 });
  expect(result.actionable_count).toBe(2);
  expect(result.oldest_pending_age_ms).toBeGreaterThanOrEqual(0);
  expect(result.privacy.includes_error_details).toBe(false);
  expect(JSON.stringify(result)).not.toContain('SYN-REC');
  expect(JSON.stringify(result)).not.toContain('synthetic transport failure');
});
