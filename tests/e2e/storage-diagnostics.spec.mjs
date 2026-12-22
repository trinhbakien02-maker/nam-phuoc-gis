import { test, expect } from '@playwright/test';

test('storage diagnostics are read-only and report browser capabilities, quota and local data', async ({ page }) => {
  await page.goto('/', { waitUntil: 'domcontentloaded' });
  const result = await page.evaluate(async () => {
    localStorage.setItem('np27_gis_v12', JSON.stringify([{ id: 'diag-record' }]));
    localStorage.setItem('np27_gis_v12_households', JSON.stringify([{ household_id: 'diag-house' }]));
    const module = await import('/src/storage/storage-diagnostics.js');
    const before = {
      records: localStorage.getItem('np27_gis_v12'),
      households: localStorage.getItem('np27_gis_v12_households')
    };
    const report = await module.inspectStorageReadiness();
    const after = {
      records: localStorage.getItem('np27_gis_v12'),
      households: localStorage.getItem('np27_gis_v12_households')
    };
    return { report, before, after };
  });
  expect(result.report.read_only).toBe(true);
  expect(result.report.local_storage.readable).toBe(true);
  expect(result.report.local_storage.keys.find(x => x.key === 'np27_gis_v12').present).toBe(true);
  expect(result.report.indexed_db.openable).toBe(true);
  expect(result.before).toEqual(result.after);
});

test('backup diagnostics accept only a matching export-time SHA-256 manifest', async ({ page }) => {
  await page.goto('/', { waitUntil: 'domcontentloaded' });
  const result = await page.evaluate(async () => {
    const module = await import('/src/storage/storage-diagnostics.js');
    const store = await import('/src/storage/indexeddb-store.js');
    const snapshot = {
      records: [{ id: 'diag-photo', thumb: 'data:image/png;base64,QUJD' }],
      households: [], folders: []
    };
    const envelope = {
      project: 'NAM PHUOC 2027', schema: 'PHOTO-TO-GIS-1.5',
      ...snapshot,
      media_manifest: await store.createMediaIntegrityReport(snapshot)
    };
    const valid = await module.inspectPortableBackup(envelope);
    envelope.records[0].thumb = 'data:image/png;base64,WFla';
    const tampered = await module.inspectPortableBackup(envelope);
    return { valid, tampered };
  });
  expect(result.valid.valid).toBe(true);
  expect(result.valid.sha256_manifest).toBe(true);
  expect(result.tampered.valid).toBe(false);
  expect(result.tampered.errors.join(' ')).toContain('SHA-256');
});

test('backup diagnostics reject unsupported project and missing manifest without writing data', async ({ page }) => {
  await page.goto('/', { waitUntil: 'domcontentloaded' });
  const result = await page.evaluate(async () => {
    const module = await import('/src/storage/storage-diagnostics.js');
    const store = await import('/src/storage/indexeddb-store.js');
    const envelope = {
      project: 'OTHER PROJECT', schema: 'PHOTO-TO-GIS-1.5',
      records: [], households: [], folders: []
    };
    const report = await module.inspectPortableBackup(envelope);
    const snapshot = await store.getSnapshot();
    return { report, snapshot };
  });
  expect(result.report.valid).toBe(false);
  expect(result.report.errors.join(' ')).toContain('Sai mã dự án');
  expect(result.snapshot.records).toHaveLength(0);
});


test('legacy localStorage inventory is read-only and reports counts without exposing record contents', async ({ page }) => {
  await page.goto('/', { waitUntil: 'domcontentloaded' });
  const result = await page.evaluate(async () => {
    const source = {
      records: JSON.stringify([
        { id: 'legacy-a', thumb: 'data:image/jpeg;base64,QUJD', notes: 'synthetic-only' },
        { id: 'legacy-b', notes: 'synthetic-only' }
      ]),
      households: JSON.stringify([{ household_id: 'legacy-house' }]),
      folders: JSON.stringify(['Khảo sát chung'])
    };
    localStorage.setItem('np27_gis_v12', source.records);
    localStorage.setItem('np27_gis_v12_households', source.households);
    localStorage.setItem('np27_gis_v12_folders', source.folders);
    const module = await import('/src/storage/storage-diagnostics.js');
    const before = Object.fromEntries(Object.keys(source).map(k => [
      k, localStorage.getItem({
        records: 'np27_gis_v12',
        households: 'np27_gis_v12_households',
        folders: 'np27_gis_v12_folders'
      }[k])
    ]));
    const report = module.inspectLegacyLocalStorageInventory();
    const after = Object.fromEntries(Object.keys(source).map(k => [
      k, localStorage.getItem({
        records: 'np27_gis_v12',
        households: 'np27_gis_v12_households',
        folders: 'np27_gis_v12_folders'
      }[k])
    ]));
    return { report, before, after };
  });
  expect(result.report.read_only).toBe(true);
  expect(result.report.valid).toBe(true);
  expect(result.report.totals.records).toBe(2);
  expect(result.report.totals.households).toBe(1);
  expect(result.report.totals.folders).toBe(1);
  expect(result.report.totals.records_with_thumbnail).toBe(1);
  expect(result.report.before).toBeUndefined();
  expect(JSON.stringify(result.report)).not.toContain('synthetic-only');
  expect(result.before).toEqual(result.after);
});

test('legacy localStorage inventory flags malformed JSON without modifying the source', async ({ page }) => {
  await page.goto('/', { waitUntil: 'domcontentloaded' });
  const result = await page.evaluate(async () => {
    localStorage.setItem('np27_gis_v12', '{malformed');
    localStorage.setItem('np27_gis_v12_households', '[]');
    localStorage.setItem('np27_gis_v12_folders', '[]');
    const module = await import('/src/storage/storage-diagnostics.js');
    const before = localStorage.getItem('np27_gis_v12');
    const report = module.inspectLegacyLocalStorageInventory();
    const after = localStorage.getItem('np27_gis_v12');
    return { report, before, after };
  });
  expect(result.report.valid).toBe(false);
  expect(result.report.entries.records.valid_json).toBe(false);
  expect(result.report.errors.join(' ')).toContain('np27_gis_v12');
  expect(result.before).toBe(result.after);
});


test('D1.25 operator recovery report is privacy-safe, read-only and classifies malformed legacy data', async ({ page }) => {
  await page.goto('/migration-console.html', { waitUntil: 'domcontentloaded' });
  const result = await page.evaluate(async () => {
    const sentinel = 'PRIVATE_SENTINEL_DO_NOT_EXPORT';
    localStorage.setItem('np27_gis_v12', JSON.stringify([{ id: sentinel, notes: sentinel }]));
    localStorage.setItem('np27_gis_v12_households', '{malformed-private-payload');
    localStorage.setItem('np27_gis_v12_folders', JSON.stringify(['Synthetic folder']));
    const before = {
      records: localStorage.getItem('np27_gis_v12'),
      households: localStorage.getItem('np27_gis_v12_households'),
      folders: localStorage.getItem('np27_gis_v12_folders')
    };
    const module = await import('/src/storage/storage-diagnostics.js');
    const report = await module.createOperatorRecoveryReport();
    const after = {
      records: localStorage.getItem('np27_gis_v12'),
      households: localStorage.getItem('np27_gis_v12_households'),
      folders: localStorage.getItem('np27_gis_v12_folders')
    };
    return { report, before, after, serialized: JSON.stringify(report), sentinel };
  });

  expect(result.report.read_only).toBe(true);
  expect(result.report.status).toBe('blocked');
  expect(result.report.issues.some(issue => issue.code === 'LEGACY_SNAPSHOT_INVALID' && issue.severity === 'blocked')).toBe(true);
  expect(result.report.privacy.contains_record_ids).toBe(false);
  expect(result.report.privacy.contains_household_ids).toBe(false);
  expect(result.report.privacy.contains_names_or_notes).toBe(false);
  expect(result.report.privacy.contains_coordinates).toBe(false);
  expect(result.report.privacy.contains_image_payloads).toBe(false);
  expect(result.report.privacy.contains_raw_error_messages).toBe(false);
  expect(result.serialized).not.toContain(result.sentinel);
  expect(result.before).toEqual(result.after);
  expect(result.report.operator_notice).toContain('Không tự sửa, xóa');
});

test('D1.25 operator recovery report provides aggregate counts without exporting entity details', async ({ page }) => {
  await page.goto('/migration-console.html', { waitUntil: 'domcontentloaded' });
  const result = await page.evaluate(async () => {
    localStorage.setItem('np27_gis_v12', JSON.stringify([
      { id: 'aggregate-record-a', notes: 'private note a', thumb: 'data:image/jpeg;base64,QUJD' },
      { id: 'aggregate-record-b', notes: 'private note b' }
    ]));
    localStorage.setItem('np27_gis_v12_households', JSON.stringify([
      { household_id: 'aggregate-house-a', name: 'Private household name' }
    ]));
    localStorage.setItem('np27_gis_v12_folders', JSON.stringify(['Aggregate folder']));
    const module = await import('/src/storage/storage-diagnostics.js');
    const report = await module.createOperatorRecoveryReport();
    return { report, serialized: JSON.stringify(report) };
  });
  expect(result.report.read_only).toBe(true);
  expect(result.report.inventory.legacy_records).toBe(2);
  expect(result.report.inventory.legacy_households).toBe(1);
  expect(result.report.inventory.legacy_folders).toBe(1);
  expect(result.report.inventory.records_with_thumbnail).toBe(1);
  expect(result.serialized).not.toContain('aggregate-record-a');
  expect(result.serialized).not.toContain('aggregate-house-a');
  expect(result.serialized).not.toContain('Private household name');
  expect(result.serialized).not.toContain('private note a');
});


test('D1.26 exported JSON and text summaries contain only privacy-safe aggregate diagnostics', async ({ page }) => {
  await page.goto('/migration-console.html', { waitUntil: 'domcontentloaded' });
  const result = await page.evaluate(async () => {
    localStorage.setItem('np27_gis_v12', JSON.stringify([
      { id: 'D1_26_PRIVATE_RECORD_ID', notes: 'D1_26_PRIVATE_NOTE', thumb: 'data:image/jpeg;base64,QUJD' }
    ]));
    localStorage.setItem('np27_gis_v12_households', JSON.stringify([
      { household_id: 'D1_26_PRIVATE_HOUSE_ID', name: 'D1_26_PRIVATE_NAME' }
    ]));
    localStorage.setItem('np27_gis_v12_folders', JSON.stringify(['Synthetic folder']));
    const module = await import('/src/storage/storage-diagnostics.js');
    const report = await module.createOperatorRecoveryReport();
    const json = module.serializeOperatorRecoveryReport(report);
    const summary = module.formatOperatorRecoverySummary(report);
    return { report, json, summary };
  });
  const combined = result.json + result.summary;
  for (const secret of ['D1_26_PRIVATE_RECORD_ID', 'D1_26_PRIVATE_NOTE', 'D1_26_PRIVATE_HOUSE_ID', 'D1_26_PRIVATE_NAME']) {
    expect(combined).not.toContain(secret);
  }
  expect(JSON.parse(result.json).privacy.contains_record_ids).toBe(false);
  expect(JSON.parse(result.json).read_only).toBe(true);
  expect(result.summary).toContain('BÁO CÁO CHẨN ĐOÁN VẬN HÀNH');
  expect(result.summary).toContain('TỔNG QUAN DỮ LIỆU');
  expect(result.summary).toContain('KHUYẾN NGHỊ');
});

test('D1.26 export serializers reject malformed or untrusted report objects', async ({ page }) => {
  await page.goto('/migration-console.html', { waitUntil: 'domcontentloaded' });
  const result = await page.evaluate(async () => {
    const module = await import('/src/storage/storage-diagnostics.js');
    const attempts = [];
    for (const fn of [module.serializeOperatorRecoveryReport, module.formatOperatorRecoverySummary]) {
      try { fn({ report_type: 'OTHER', read_only: true, issues: [], inventory: {}, recommendations: [] }); attempts.push(false); }
      catch { attempts.push(true); }
    }
    return attempts;
  });
  expect(result).toEqual([true, true]);
});
