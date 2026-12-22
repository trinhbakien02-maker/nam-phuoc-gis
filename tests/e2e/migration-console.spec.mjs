import { test, expect } from '@playwright/test';
import fs from 'node:fs/promises';

test('migration console reports local data and exports a portable backup without changing source', async ({ page }) => {
  const pageErrors = [];
  page.on('pageerror', error => pageErrors.push(error.message));
  page.on('console', message => { if (message.type() === 'error') pageErrors.push(message.text()); });
  await page.addInitScript(() => {
    localStorage.setItem('np27_gis_v12', JSON.stringify([
      { id: 'console-record-1', lat: 15.8, lon: 108.3, thumb: 'data:image/jpeg;base64,QUJD' }
    ]));
    localStorage.setItem('np27_gis_v12_households', JSON.stringify([
      { household_id: 'console-house-1', household_code: 'NP-01', notes: 'synthetic test note' }
    ]));
    localStorage.setItem('np27_gis_v12_folders', JSON.stringify(['Khảo sát chung']));
  });
  await page.goto('/migration-console.html');
  await expect.poll(() => pageErrors).toEqual([]);
  await expect(page.locator('#status')).toContainText('đạt kiểm tra sơ bộ');
  await expect(page.locator('#records')).toHaveText('1');
  await expect(page.locator('#households')).toHaveText('1');
  await expect(page.locator('#images')).toHaveText('1');
  const before = await page.evaluate(() => [
    localStorage.getItem('np27_gis_v12'),
    localStorage.getItem('np27_gis_v12_households'),
    localStorage.getItem('np27_gis_v12_folders')
  ]);
  const downloadPromise = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Tải bản sao lưu JSON' }).click();
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toMatch(/^nam-phuoc-gis-backup-.*\.json$/);
  const backupPath = await download.path();
  const exported = JSON.parse(await fs.readFile(backupPath, 'utf8'));
  expect(exported.snapshot_manifest.algorithm).toBe('SHA-256');
  expect(exported.snapshot_manifest.ok).toBe(true);
  expect(exported.snapshot_manifest.counts).toEqual({ records: 1, households: 1, folders: 1 });
  expect(exported.media_manifest.algorithm).toBe('SHA-256');
  expect(exported.media_manifest.ok).toBe(true);
  const after = await page.evaluate(() => [
    localStorage.getItem('np27_gis_v12'),
    localStorage.getItem('np27_gis_v12_households'),
    localStorage.getItem('np27_gis_v12_folders')
  ]);
  expect(after).toEqual(before);
});

test('migration console locks backup export when duplicate identities are found', async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('np27_gis_v12', JSON.stringify([
      { id: 'duplicate' }, { id: 'duplicate' }
    ]));
    localStorage.setItem('np27_gis_v12_households', JSON.stringify([]));
    localStorage.setItem('np27_gis_v12_folders', JSON.stringify(['Khảo sát chung']));
  });
  await page.goto('/migration-console.html');
  await expect(page.locator('#status')).toContainText('Cần rà soát');
  await expect(page.getByRole('button', { name: 'Tải bản sao lưu JSON' })).toBeDisabled();
});


test('migration console requires a matching reselected backup and explicit operator confirmation', async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('np27_gis_v12', JSON.stringify([{ id: 'gate-record' }]));
    localStorage.setItem('np27_gis_v12_households', JSON.stringify([]));
    localStorage.setItem('np27_gis_v12_folders', JSON.stringify(['Khảo sát chung']));
  });
  await page.goto('/migration-console.html');
  const migrate = page.getByRole('button', { name: 'Sao chép sang IndexedDB và đối chiếu' });
  await expect(migrate).toBeDisabled();
  const backup = {
    project: 'NAM PHUOC 2027', schema: 'PHOTO-TO-GIS-1.5',
    records: [{ id: 'gate-record' }], households: [], folders: ['Khảo sát chung']
  };
  await page.locator('#backup-file').setInputFiles({
    name: 'verified-backup.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(backup))
  });
  await expect(page.locator('#backup-check')).toContainText('khớp toàn bộ');
  await expect(migrate).toBeDisabled();
  await page.locator('#operator-confirm').check();
  await expect(migrate).toBeEnabled();
  await migrate.click();
  await expect(page.locator('#migration-result')).toContainText('ĐÃ ĐỐI CHIẾU');
  const source = await page.evaluate(() => localStorage.getItem('np27_gis_v12'));
  expect(JSON.parse(source)[0].id).toBe('gate-record');
});

test('refresh invalidates previously verified backup and operator confirmation', async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('np27_gis_v12', JSON.stringify([{ id: 'refresh-gate-record' }]));
    localStorage.setItem('np27_gis_v12_households', JSON.stringify([]));
    localStorage.setItem('np27_gis_v12_folders', JSON.stringify(['Khảo sát chung']));
  });
  await page.goto('/migration-console.html');
  await page.locator('#backup-file').setInputFiles({
    name: 'refresh-backup.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify({
      project: 'NAM PHUOC 2027', schema: 'PHOTO-TO-GIS-1.5',
      records: [{ id: 'refresh-gate-record' }], households: [], folders: ['Khảo sát chung']
    }))
  });
  await expect(page.locator('#backup-check')).toContainText('khớp toàn bộ');
  await page.locator('#operator-confirm').check();
  await expect(page.getByRole('button', { name: 'Sao chép sang IndexedDB và đối chiếu' })).toBeEnabled();

  await page.getByRole('button', { name: 'Kiểm tra lại dữ liệu' }).click();
  await expect(page.locator('#backup-file')).toHaveValue('');
  await expect(page.locator('#operator-confirm')).not.toBeChecked();
  await expect(page.locator('#operator-confirm')).toBeDisabled();
  await expect(page.getByRole('button', { name: 'Sao chép sang IndexedDB và đối chiếu' })).toBeDisabled();
  await expect(page.locator('#backup-check')).toContainText('Cần chọn lại file backup');
});

test('migration console blocks backup when opened on an origin without legacy records key', async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('np27_gis_v12_households', JSON.stringify([]));
    localStorage.setItem('np27_gis_v12_folders', JSON.stringify(['Khảo sát chung']));
  });
  await page.goto('/migration-console.html');
  await expect(page.locator('#status')).toContainText('Cần rà soát');
  await expect(page.locator('#invalid')).toHaveText('1');
  await expect(page.getByRole('button', { name: 'Tải bản sao lưu JSON' })).toBeDisabled();
});

test('migration refuses a source changed after backup selection', async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('np27_gis_v12', JSON.stringify([{ id: 'freshness-record' }]));
    localStorage.setItem('np27_gis_v12_households', JSON.stringify([]));
    localStorage.setItem('np27_gis_v12_folders', JSON.stringify(['Khảo sát chung']));
  });
  await page.goto('/migration-console.html');
  await page.locator('#backup-file').setInputFiles({
    name: 'freshness-backup.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify({
      project: 'NAM PHUOC 2027', schema: 'PHOTO-TO-GIS-1.5',
      records: [{ id: 'freshness-record' }], households: [], folders: ['Khảo sát chung']
    }))
  });
  await expect(page.locator('#backup-check')).toContainText('khớp toàn bộ');
  await page.locator('#operator-confirm').check();
  await page.evaluate(() => {
    localStorage.setItem('np27_gis_v12', JSON.stringify([{ id: 'freshness-record', changed: true }]));
  });
  await page.getByRole('button', { name: 'Sao chép sang IndexedDB và đối chiếu' }).click();
  await expect(page.locator('#migration-result')).toContainText('nguồn thay đổi');
  await expect(page.locator('#backup-check')).toContainText('Nguồn đã thay đổi');
  const target = await page.evaluate(async () => {
    const store = await import('/src/storage/indexeddb-store.js');
    return store.getSnapshot();
  });
  expect(target.records).toHaveLength(0);
});


test('restore file preflight rejects a backup whose household data changed after export', async ({ page }) => {
  await page.goto('/migration-console.html');
  const backup = await page.evaluate(async () => {
    const store = await import('/src/storage/indexeddb-store.js');
    const value = {
      project: 'NAM PHUOC 2027', schema: 'PHOTO-TO-GIS-1.5',
      records: [{ id: 'ui-integrity-record', surveyData: { flood_depth_cm: 25 } }],
      households: [{ household_id: 'ui-integrity-house', name: 'Synthetic household' }],
      folders: ['Khảo sát chung']
    };
    value.snapshot_manifest = await store.createSnapshotIntegrityManifest(value);
    value.media_manifest = await store.createMediaIntegrityReport(value);
    value.households[0].name = 'Tampered household';
    return value;
  });
  await page.locator('#restore-file').setInputFiles({
    name: 'tampered-backup.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(backup))
  });
  await expect(page.locator('#restore-status')).toContainText('Manifest SHA-256 toàn snapshot không hợp lệ');
  await expect(page.locator('#restore-confirm')).toBeDisabled();
  await expect(page.locator('#restore-start')).toBeDisabled();
});

test('restore file preflight accepts a valid backup only after both manifests verify', async ({ page }) => {
  await page.goto('/migration-console.html');
  const backup = await page.evaluate(async () => {
    const store = await import('/src/storage/indexeddb-store.js');
    const value = {
      project: 'NAM PHUOC 2027', schema: 'PHOTO-TO-GIS-1.5',
      records: [{ id: 'ui-valid-record', thumb: 'data:image/png;base64,QUJD' }],
      households: [{ household_id: 'ui-valid-house', name: 'Synthetic household' }],
      folders: ['Khảo sát chung']
    };
    value.snapshot_manifest = await store.createSnapshotIntegrityManifest(value);
    value.media_manifest = await store.createMediaIntegrityReport(value);
    return value;
  });
  await page.locator('#restore-file').setInputFiles({
    name: 'valid-backup.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(backup))
  });
  await expect(page.locator('#restore-status')).toContainText('Đã kiểm tra SHA-256 dữ liệu và ảnh');
  await expect(page.locator('#restore-confirm')).toBeEnabled();
  await expect(page.locator('#restore-start')).toBeDisabled();
});


test('operator-confirmed restore writes a valid portable snapshot and verifies its contents', async ({ page }) => {
  await page.goto('/migration-console.html');
  await page.evaluate(async () => {
    await new Promise((resolve, reject) => {
      const request = indexedDB.deleteDatabase('nam-phuoc-2027-gis');
      request.onsuccess = () => resolve();
      request.onerror = () => reject(request.error);
      request.onblocked = () => reject(new Error('Database deletion blocked'));
    });
  });
  const backup = await page.evaluate(async () => {
    const store = await import('/src/storage/indexeddb-store.js');
    const value = {
      project: 'NAM PHUOC 2027', schema: 'PHOTO-TO-GIS-1.5',
      records: [{
        id: 'console-restore-record',
        householdId: 'console-restore-house',
        surveyData: { flood_depth_cm: 35, water_level_m: 1.2, water_level_datum: 'road_surface' }
      }],
      households: [{
        household_id: 'console-restore-house',
        household_code: 'NP-RESTORE-01',
        display_name: 'Synthetic restore household'
      }],
      folders: ['Khảo sát chung']
    };
    value.snapshot_manifest = await store.createSnapshotIntegrityManifest(value);
    value.media_manifest = await store.createMediaIntegrityReport(value);
    return value;
  });
  await page.locator('#restore-file').setInputFiles({
    name: 'verified-restore.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(backup))
  });
  await expect(page.locator('#restore-status')).toContainText('Đã kiểm tra SHA-256 dữ liệu và ảnh');
  await page.locator('#restore-confirm').check();
  await expect(page.locator('#restore-start')).toBeEnabled();
  await page.locator('#restore-start').click();
  await expect(page.locator('#restore-status')).toContainText('restored_verified');
  const snapshot = await page.evaluate(async () => {
    const store = await import('/src/storage/indexeddb-store.js');
    return store.getSnapshot();
  });
  expect(snapshot.records).toHaveLength(1);
  expect(snapshot.records[0].surveyData.flood_depth_cm).toBe(35);
  expect(snapshot.households).toHaveLength(1);
  expect(snapshot.households[0].household_code).toBe('NP-RESTORE-01');
  expect(snapshot.folders).toContain('Khảo sát chung');
});


test('combined restore console requires two valid backups and explicit operator confirmation', async ({ page }) => {
  await page.goto('/migration-console.html');
  const backups = await page.evaluate(async () => {
    const store = await import('/src/storage/indexeddb-store.js');
    const media = await import('/src/storage/media-assets.js');
    await media.storeMediaAsset({
      record_id: 'combined-ui-record', media_id: 'combined-ui-media',
      blob: new Blob(['combined-ui-image'], { type: 'image/png' })
    });
    const project = {
      project: 'NAM PHUOC 2027', schema: 'PHOTO-TO-GIS-1.5',
      records: [{ id: 'combined-ui-record', thumb: 'data:image/png;base64,QUJD' }],
      households: [{ household_id: 'combined-ui-house', status: 'provisional' }],
      folders: ['Khảo sát chung']
    };
    project.snapshot_manifest = await store.createSnapshotIntegrityManifest(project);
    project.media_manifest = await store.createMediaIntegrityReport(project);
    const mediaBackup = await media.createMediaBackupEnvelope();
    const db = await store.openDatabase();
    const names = Array.from(db.objectStoreNames);
    const tx = db.transaction(names, 'readwrite');
    for (const name of names) tx.objectStore(name).clear();
    await new Promise((resolve, reject) => {
      tx.oncomplete = resolve;
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error);
    });
    db.close();
    return { project: JSON.stringify(project), media: JSON.stringify(mediaBackup) };
  });
  const projectFile = { name: 'project-backup.json', mimeType: 'application/json', buffer: Buffer.from(backups.project) };
  const mediaFile = { name: 'media-backup.json', mimeType: 'application/json', buffer: Buffer.from(backups.media) };
  await page.locator('#combined-project-file').setInputFiles(projectFile);
  await page.locator('#combined-media-file').setInputFiles(mediaFile);
  const preflight = page.getByRole('button', { name: 'Kiểm tra cả hai backup' });
  await expect(preflight).toBeEnabled();
  await preflight.click();
  const preflightStatus = page.locator('#combined-status');
  const preflightReport = page.locator('#combined-report');
  await expect(preflightReport).toBeVisible();
  const diagnostic = await preflightReport.textContent();
  await expect(preflightStatus, 'Combined restore preflight diagnostic: ' + diagnostic).toContainText('PREFLIGHT ĐẠT');
  await expect(page.locator('#combined-confirm')).toBeEnabled();
  const restore = page.getByRole('button', { name: 'Phục hồi kết hợp hồ sơ + ảnh' });
  await expect(restore).toBeDisabled();
  await page.locator('#combined-confirm').check();
  await expect(restore).toBeEnabled();
  await restore.click();
  await expect(page.locator('#combined-status')).toContainText('PHỤC HỒI THÀNH CÔNG');
  const restored = await page.evaluate(async () => {
    const store = await import('/src/storage/indexeddb-store.js');
    const media = await import('/src/storage/media-assets.js');
    return { snapshot: await store.getSnapshot(), asset: await media.getMediaAsset('combined-ui-media') };
  });
  expect(restored.snapshot.records[0].id).toBe('combined-ui-record');
  expect(restored.snapshot.households[0].household_id).toBe('combined-ui-house');
  expect(restored.asset.integrity.ok).toBe(true);
});

test('combined restore console blocks a bundle with dangling media record links', async ({ page }) => {
  await page.goto('/migration-console.html');
  const backups = await page.evaluate(async () => {
    const store = await import('/src/storage/indexeddb-store.js');
    const media = await import('/src/storage/media-assets.js');
    await media.storeMediaAsset({
      record_id: 'missing-record', media_id: 'dangling-ui-media',
      blob: new Blob(['orphan-ui-image'], { type: 'image/png' })
    });
    const project = {
      project: 'NAM PHUOC 2027', schema: 'PHOTO-TO-GIS-1.5',
      records: [{ id: 'actual-record' }], households: [], folders: []
    };
    project.snapshot_manifest = await store.createSnapshotIntegrityManifest(project);
    project.media_manifest = await store.createMediaIntegrityReport(project);
    const mediaBackup = await media.createMediaBackupEnvelope();
    return { project: JSON.stringify(project), media: JSON.stringify(mediaBackup) };
  });
  await page.locator('#combined-project-file').setInputFiles({
    name: 'project.json', mimeType: 'application/json', buffer: Buffer.from(backups.project)
  });
  await page.locator('#combined-media-file').setInputFiles({
    name: 'media.json', mimeType: 'application/json', buffer: Buffer.from(backups.media)
  });
  await page.getByRole('button', { name: 'Kiểm tra cả hai backup' }).click();
  await expect(page.locator('#combined-status')).toContainText('PREFLIGHT KHÔNG ĐẠT');
  await expect(page.locator('#combined-confirm')).toBeDisabled();
  await expect(page.getByRole('button', { name: 'Phục hồi kết hợp hồ sơ + ảnh' })).toBeDisabled();
  const target = await page.evaluate(async () => {
    const store = await import('/src/storage/indexeddb-store.js');
    return store.getSnapshot();
  });
  expect(target.records).toHaveLength(0);
});


test('migration revalidates the live source at the write boundary and stops if it changes after preflight', async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('np27_gis_v12', JSON.stringify([{ id: 'boundary-record' }]));
    localStorage.setItem('np27_gis_v12_households', JSON.stringify([]));
    localStorage.setItem('np27_gis_v12_folders', JSON.stringify(['Boundary folder']));
  });
  await page.goto('/migration-console.html', { waitUntil: 'domcontentloaded' });
  const result = await page.evaluate(async () => {
    const { readLegacySnapshot } = await import('/src/storage/migration-preview.js');
    const { migrateAndVerifySnapshot, getSnapshot, compareSnapshots } = await import('/src/storage/indexeddb-store.js');
    const initial = readLegacySnapshot().snapshot;
    const backup = {
      project: 'NAM PHUOC 2027',
      schema: 'PHOTO-TO-GIS-1.5',
      records: initial.records,
      households: initial.households,
      folders: initial.folders
    };
    let checks = 0;
    const outcome = await migrateAndVerifySnapshot(initial, backup, {
      validateSource: () => {
        checks += 1;
        if (checks === 2) {
          localStorage.setItem('np27_gis_v12', JSON.stringify([
            { id: 'boundary-record', changed_after_preflight: true }
          ]));
        }
        try {
          return compareSnapshots(initial, readLegacySnapshot().snapshot).ok;
        } catch {
          return false;
        }
      }
    });
    return {
      outcome,
      checks,
      target: await getSnapshot(),
      currentSource: readLegacySnapshot().snapshot
    };
  });

  expect(result.checks).toBe(2);
  expect(result.outcome.status).toBe('source_changed');
  expect(result.target.records).toHaveLength(0);
  expect(result.currentSource.records[0].changed_after_preflight).toBe(true);
});
