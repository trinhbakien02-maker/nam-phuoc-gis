import { test, expect } from '@playwright/test';

test('D1.40 reports unknown backup as review required without mutating local data', async ({ page }) => {
  await page.goto('/', { waitUntil: 'domcontentloaded' });
  const report = await page.evaluate(async () => {
    const { createRecoveryReadinessReport } = await import('/src/storage/recovery-readiness.js');
    const { getOfflineQueueSummary } = await import('/src/storage/offline-outbox.js');
    const before = await getOfflineQueueSummary();
    const readiness = await createRecoveryReadinessReport({ records: [] });
    const after = await getOfflineQueueSummary();
    return { readiness, before, after };
  });

  expect(report.readiness.read_only).toBe(true);
  expect(report.readiness.automatic_repair_performed).toBe(false);
  expect(report.readiness.deletion_performed).toBe(false);
  expect(report.readiness.scope).toBe('indexeddb_prototype_only');
  expect(report.readiness.primary_app_storage_cutover).toBe(false);
  expect(report.readiness.backup_verified).toBe(false);
  expect(report.readiness.checks.backup.evidence_available).toBe(false);
  expect(report.readiness.status).toBe('review_required');
  expect(report.readiness.watch.map(item => item.code)).toContain('BACKUP_NOT_VERIFIED');
  expect(report.before).toEqual(report.after);
  expect(JSON.stringify(report.readiness)).not.toMatch(/household_id|record_id|media_id|coordinates|payload/i);
});

test('D1.40 surfaces pending outbox work as a watch item using aggregate counts', async ({ page }) => {
  await page.goto('/', { waitUntil: 'domcontentloaded' });
  const report = await page.evaluate(async () => {
    const { enqueueOfflineChange } = await import('/src/storage/offline-outbox.js');
    const { createRecoveryReadinessReport } = await import('/src/storage/recovery-readiness.js');
    await enqueueOfflineChange({
      entity_type: 'record', operation: 'create',
      idempotency_key: 'd140-synthetic-pending',
      entity_id: 'synthetic-record',
      payload: { id: 'synthetic-record', title: 'Synthetic only' }
    });
    return createRecoveryReadinessReport({ records: [] });
  });

  expect(report.checks.outbox.pending).toBe(1);
  expect(report.watch.map(item => item.code)).toContain('OUTBOX_PENDING');
  expect(report.backup_verified).toBe(false);
  expect(report.read_only).toBe(true);
});
