import { test, expect } from '@playwright/test';

test('D1.46 keeps legacy JSON export and combined IndexedDB restore contracts distinct', async ({ page }) => {
  await page.goto('/migration-console.html', { waitUntil: 'domcontentloaded' });
  const result = await page.evaluate(async () => {
    const { createLegacyBackupEnvelope, verifyLegacyBackupEnvelope } =
      await import('/src/storage/legacy-backup-manifest.js');
    const { inspectCombinedRestoreBundle } =
      await import('/src/storage/combined-backup-restore.js');
    const legacyEnvelope = await createLegacyBackupEnvelope({
      records: [{ id: 'synthetic-d146-record' }],
      households: [],
      folders: ['Synthetic']
    });
    const legacyVerification = await verifyLegacyBackupEnvelope(legacyEnvelope);
    const combinedInspection = await inspectCombinedRestoreBundle(legacyEnvelope);
    return { legacyVerification, combinedInspection };
  });

  expect(result.legacyVerification.status).toBe('verified');
  expect(result.legacyVerification.verified).toBe(true);
  expect(result.combinedInspection.valid).toBe(false);
  expect(result.combinedInspection.errors.length).toBeGreaterThan(0);
  expect(result.combinedInspection.errors.join(' ')).toContain('Bundle');
});

test('D1.46 rejects malformed or manifest-stripped backup without claiming integrity', async ({ page }) => {
  await page.goto('/migration-console.html', { waitUntil: 'domcontentloaded' });
  const result = await page.evaluate(async () => {
    const { createLegacyBackupEnvelope, verifyLegacyBackupEnvelope } =
      await import('/src/storage/legacy-backup-manifest.js');
    const envelope = await createLegacyBackupEnvelope({
      records: [{ id: 'synthetic-d146-strip' }],
      households: [],
      folders: ['Synthetic']
    });
    const stripped = { ...envelope };
    delete stripped.integrity_manifest;
    const strippedResult = await verifyLegacyBackupEnvelope(stripped);
    const tampered = { ...envelope, folders: ['Modified'] };
    const tamperedResult = await verifyLegacyBackupEnvelope(tampered);
    return { strippedResult, tamperedResult };
  });

  expect(result.strippedResult.status).toBe('manifest_missing');
  expect(result.strippedResult.verified).toBe(false);
  expect(result.tamperedResult.status).toBe('verification_failed');
  expect(result.tamperedResult.verified).toBe(false);
});
