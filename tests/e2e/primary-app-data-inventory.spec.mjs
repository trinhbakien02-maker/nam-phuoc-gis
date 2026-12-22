import { test, expect } from '@playwright/test';

test('D1.41 documents the primary app storage boundary without reading browser data', async ({ page, request }) => {
  await page.goto('/migration-console.html', { waitUntil: 'domcontentloaded' });
  const [appResponse, adapterResponse, backupResponse, storeResponse] = await Promise.all([
    request.get('/index.html'),
    request.get('/src/storage/legacy-localstorage-adapter.js'),
    request.get('/src/storage/combined-backup-restore.js'),
    request.get('/src/storage/indexeddb-store.js')
  ]);
  for (const response of [appResponse, adapterResponse, backupResponse, storeResponse]) {
    expect(response.ok()).toBeTruthy();
  }
  const [app, adapter, backup, store] = await Promise.all([
    appResponse.text(), adapterResponse.text(), backupResponse.text(), storeResponse.text()
  ]);

  // Static source inspection only: no real localStorage values or IndexedDB records are read.
  expect(app).toContain("KEY='np27_gis_v12'");
  expect(app).toContain("localStorage.setItem(KEY,JSON.stringify(records))");
  expect(app).toContain("localStorage.setItem(KEY+'_households',JSON.stringify(households))");
  expect(app).toContain("localStorage.setItem(KEY+'_folders',JSON.stringify(folders))");
  expect(app).toContain("pending.push({name:f.name,exif:g,thumb:t})");
  expect(app).toContain("thumb:p.thumb");
  // Match the actual current JSON export envelope, including its project/schema labels.
  expect(app).toContain("createLegacyBackupEnvelope({folders,households,records})");
  expect(app).toContain("manifestCreated=true");
  expect(app).toContain("Đã xuất backup định dạng tương thích cũ");
  // Import remains backward-compatible: it reads records/households and ignores optional manifest metadata.
  expect(app).toContain("const x=JSON.parse(await e.target.files[0].text()),arr=x.records||x");
  expect(adapter).toContain("records: 'np27_gis_v12'");
  expect(adapter).toContain("households: 'np27_gis_v12_households'");
  expect(adapter).toContain("folders: 'np27_gis_v12_folders'");
  expect(backup).toContain("['records', 'households', 'folders', 'meta', 'media_assets']");
  expect(store).toContain("db.createObjectStore('outbox'");
  expect(store).toContain("db.createObjectStore('media_assets'");
  expect(app).not.toContain("from './storage/primary-app-storage-bridge.js'");
});
