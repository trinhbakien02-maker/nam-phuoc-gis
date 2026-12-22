import { test, expect } from '@playwright/test';

const KEY = 'np27_gis_v12';
const SYNTHETIC_THUMB =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/XioAAAAASUVORK5CYII=';

test('D1.47 exports a real JSON download from the primary app with a verifiable manifest', async ({ page }) => {
  await page.addInitScript(({ key, thumb }) => {
    localStorage.setItem(key, JSON.stringify([{
      id: 'synthetic-d147-export-record',
      householdId: 'synthetic-d147-export-household',
      folder: 'Synthetic D1.47',
      thumb
    }]));
    localStorage.setItem(key + '_households', JSON.stringify([{
      household_id: 'synthetic-d147-export-household'
    }]));
    localStorage.setItem(key + '_folders', JSON.stringify(['Synthetic D1.47']));
  }, { key: KEY, thumb: SYNTHETIC_THUMB });

  await page.goto('/', { waitUntil: 'domcontentloaded' });
  const downloadPromise = page.waitForEvent('download');
  page.once('dialog', dialog => dialog.accept());
  await page.locator('#export').click();
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toBe('nam-phuoc-gis-data.json');

  const filePath = await download.path();
  expect(filePath).toBeTruthy();
  const { readFile } = await import('node:fs/promises');
  const raw = await readFile(filePath, 'utf8');
  const envelope = JSON.parse(raw);
  expect(envelope.project).toBe('NAM PHUOC 2027');
  expect(envelope.schema).toBe('PHOTO-TO-GIS-1.5');
  expect(envelope.records).toHaveLength(1);
  expect(envelope.households).toHaveLength(1);
  expect(envelope.integrity_manifest.algorithm).toBe('SHA-256');

  const verification = await page.evaluate(async backup => {
    const { verifyLegacyBackupEnvelope } =
      await import('/src/storage/legacy-backup-manifest.js');
    return verifyLegacyBackupEnvelope(backup);
  }, envelope);
  expect(verification.status).toBe('verified');
  expect(verification.verified).toBe(true);
  expect(verification.snapshot.ok).toBe(true);
  expect(verification.media.ok).toBe(true);
});

test('D1.47 imports a manifest-bearing downloaded JSON through the primary app file input', async ({ page }) => {
  await page.addInitScript(key => {
    localStorage.setItem(key, JSON.stringify([{ id: 'synthetic-d147-existing-record' }]));
    localStorage.setItem(key + '_households', JSON.stringify([
      { household_id: 'synthetic-d147-existing-household' }
    ]));
    localStorage.setItem(key + '_folders', JSON.stringify(['Synthetic existing']));
  }, KEY);

  await page.goto('/', { waitUntil: 'domcontentloaded' });
  const envelope = await page.evaluate(async thumb => {
    const { createLegacyBackupEnvelope } =
      await import('/src/storage/legacy-backup-manifest.js');
    return createLegacyBackupEnvelope({
      records: [{
        id: 'synthetic-d147-import-record',
        householdId: 'synthetic-d147-import-household',
        folder: 'Synthetic imported',
        thumb
      }],
      households: [{ household_id: 'synthetic-d147-import-household' }],
      folders: ['Synthetic imported']
    });
  }, SYNTHETIC_THUMB);

  page.once('dialog', dialog => dialog.accept());
  await page.locator('#importFile').setInputFiles({
    name: 'nam-phuoc-gis-data.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(envelope))
  });

  await expect.poll(async () => page.evaluate(key => ({
    records: JSON.parse(localStorage.getItem(key) || '[]'),
    households: JSON.parse(localStorage.getItem(key + '_households') || '[]')
  }), KEY)).toMatchObject({
    records: [
      { id: 'synthetic-d147-existing-record' },
      { id: 'synthetic-d147-import-record' }
    ]
  });
  const importedHousehold = await page.evaluate(key =>
    JSON.parse(localStorage.getItem(key + '_households') || '[]')
      .some(h => h.household_id === 'synthetic-d147-import-household'), KEY);
  expect(importedHousehold).toBe(true);
});
