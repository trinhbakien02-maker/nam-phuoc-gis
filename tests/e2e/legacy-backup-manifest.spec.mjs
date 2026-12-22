import { test, expect } from '@playwright/test';

test('D1.43 creates export-time SHA-256 manifests and verifies an unchanged backup', async ({ page }) => {
  await page.goto('/migration-console.html', { waitUntil: 'domcontentloaded' });
  const result = await page.evaluate(async () => {
    const { createLegacyBackupEnvelope, verifyLegacyBackupEnvelope } =
      await import('/src/storage/legacy-backup-manifest.js');
    const snapshot = {
      records: [{
        id: 'synthetic-record-143', householdId: 'synthetic-household-143',
        exif: { lat: 15.8, lon: 108.2 },
        thumb: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/XioAAAAASUVORK5CYII='
      }],
      households: [{ household_id: 'synthetic-household-143' }],
      folders: ['Synthetic verification']
    };
    const envelope = await createLegacyBackupEnvelope(snapshot);
    const verification = await verifyLegacyBackupEnvelope(envelope);
    return { envelope, verification };
  });

  expect(result.envelope.project).toBe('NAM PHUOC 2027');
  expect(result.envelope.schema).toBe('PHOTO-TO-GIS-1.5');
  expect(result.envelope.integrity_manifest.version).toBe(1);
  expect(result.envelope.integrity_manifest.algorithm).toBe('SHA-256');
  expect(result.envelope.integrity_manifest.snapshot.sha256).toMatch(/^[a-f0-9]{64}$/);
  expect(result.envelope.integrity_manifest.media.manifest).toHaveLength(1);
  expect(result.verification.status).toBe('verified');
  expect(result.verification.verified).toBe(true);
});

test('D1.43 detects a modified record or thumbnail after export', async ({ page }) => {
  await page.goto('/migration-console.html', { waitUntil: 'domcontentloaded' });
  const result = await page.evaluate(async () => {
    const { createLegacyBackupEnvelope, verifyLegacyBackupEnvelope } =
      await import('/src/storage/legacy-backup-manifest.js');
    const envelope = await createLegacyBackupEnvelope({
      records: [{
        id: 'synthetic-record-tamper',
        thumb: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/XioAAAAASUVORK5CYII='
      }],
      households: [],
      folders: ['Synthetic']
    });
    envelope.records[0].id = 'synthetic-record-modified';
    const verification = await verifyLegacyBackupEnvelope(envelope);
    return verification;
  });
  expect(result.status).toBe('verification_failed');
  expect(result.verified).toBe(false);
  expect(result.snapshot.ok).toBe(false);
});

test('D1.43 refuses to claim verification for an older export without a manifest', async ({ page }) => {
  await page.goto('/migration-console.html', { waitUntil: 'domcontentloaded' });
  const result = await page.evaluate(async () => {
    const { verifyLegacyBackupEnvelope } = await import('/src/storage/legacy-backup-manifest.js');
    return verifyLegacyBackupEnvelope({
      project: 'NAM PHUOC 2027', schema: 'PHOTO-TO-GIS-1.5',
      records: [], households: [], folders: ['Khảo sát chung']
    });
  });
  expect(result.status).toBe('manifest_missing');
  expect(result.verified).toBe(false);
  expect(result.manifest_present).toBe(false);
});
