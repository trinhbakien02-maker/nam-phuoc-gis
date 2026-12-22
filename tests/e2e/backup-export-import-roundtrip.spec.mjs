import { test, expect } from '@playwright/test';

test('D1.45 preserves export manifest through JSON download-style round trip', async ({ page }) => {
  await page.goto('/migration-console.html', { waitUntil: 'domcontentloaded' });
  const result = await page.evaluate(async () => {
    const { createLegacyBackupEnvelope, verifyLegacyBackupEnvelope } =
      await import('/src/storage/legacy-backup-manifest.js');
    const original = await createLegacyBackupEnvelope({
      records: [{
        id: 'synthetic-roundtrip-record',
        householdId: 'synthetic-roundtrip-household',
        exif: { lat: 15.8, lon: 108.2 },
        device: { lat: 15.81, lon: 108.21 },
        thumb: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/XioAAAAASUVORK5CYII='
      }],
      households: [{ household_id: 'synthetic-roundtrip-household' }],
      folders: ['Synthetic round trip']
    });
    // JSON stringify/parse models the downloaded file being read back for import.
    const downloadedFileContents = JSON.stringify(original);
    const importedEnvelope = JSON.parse(downloadedFileContents);
    const verification = await verifyLegacyBackupEnvelope(importedEnvelope);
    return { original, importedEnvelope, verification, downloadedFileContents };
  });

  expect(result.importedEnvelope.project).toBe(result.original.project);
  expect(result.importedEnvelope.schema).toBe(result.original.schema);
  expect(result.importedEnvelope.integrity_manifest).toEqual(result.original.integrity_manifest);
  expect(result.verification.status).toBe('verified');
  expect(result.verification.verified).toBe(true);
  expect(result.verification.snapshot.ok).toBe(true);
  expect(result.verification.media.ok).toBe(true);
  expect(result.downloadedFileContents).not.toContain('undefined');
});

test('D1.45 legacy importer contract remains compatible with manifest-bearing exports', async ({ request }) => {
  const response = await request.get('/index.html');
  expect(response.ok()).toBeTruthy();
  const source = await response.text();
  expect(source).toContain("const x=JSON.parse(await e.target.files[0].text()),arr=x.records||x");
  expect(source).toContain("if(Array.isArray(x.households))");
  expect(source).toContain("createLegacyBackupEnvelope({folders,households,records})");
  // The importer consumes the original top-level arrays and safely ignores the optional manifest.
  expect(source).not.toContain('integrity_manifest', { });
});
