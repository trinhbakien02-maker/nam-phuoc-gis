import { test, expect } from '@playwright/test';

async function buildSyntheticCombinedBundle(page) {
  return page.evaluate(async () => {
    const store = await import('/src/storage/indexeddb-store.js');
    const media = await import('/src/storage/media-assets.js');
    const records = [{
      id: 'd127-synthetic-record',
      householdId: 'd127-synthetic-household',
      lat: 15.8,
      lon: 108.3,
      surveyData: {
        flood_depth_cm: 42,
        water_source: 'synthetic_test_value',
        access_passability: 'review_required'
      },
      thumb: 'data:image/png;base64,QUJD'
    }];
    const households = [{
      household_id: 'd127-synthetic-household',
      household_code: 'NP-D127-TEST',
      status: 'provisional',
      custom_fields: { preservation_probe: 'keep-this-value' }
    }];
    const folders = ['D1.27 synthetic field test'];
    await media.storeMediaAsset({
      record_id: records[0].id,
      media_id: 'd127-synthetic-media',
      blob: new Blob(['synthetic-image-bytes'], { type: 'image/png' })
    });
    const projectBackup = {
      project: 'NAM PHUOC 2027',
      schema: 'PHOTO-TO-GIS-1.5',
      exported_at: new Date().toISOString(),
      records,
      households,
      folders
    };
    projectBackup.snapshot_manifest = await store.createSnapshotIntegrityManifest(projectBackup);
    projectBackup.media_manifest = await store.createMediaIntegrityReport(projectBackup);
    const mediaBackup = await media.createMediaBackupEnvelope();
    const db = await store.openDatabase();
    try {
      const names = Array.from(db.objectStoreNames);
      const tx = db.transaction(names, 'readwrite');
      for (const name of names) tx.objectStore(name).clear();
      await new Promise((resolve, reject) => {
        tx.oncomplete = resolve;
        tx.onerror = () => reject(tx.error);
        tx.onabort = () => reject(tx.error || new Error('Synthetic source cleanup aborted.'));
      });
    } finally {
      db.close();
    }
    return {
      project: 'NAM PHUOC 2027',
      project_backup: projectBackup,
      media_backup: mediaBackup
    };
  });
}

test('D1.27 restores a synthetic combined backup into a separate fresh browser context', async ({ browser }) => {
  const sourceContext = await browser.newContext();
  const targetContext = await browser.newContext();
  try {
    const sourcePage = await sourceContext.newPage();
    await sourcePage.goto('/migration-console.html', { waitUntil: 'domcontentloaded' });
    const bundle = await buildSyntheticCombinedBundle(sourcePage);

    const targetPage = await targetContext.newPage();
    await targetPage.goto('/migration-console.html', { waitUntil: 'domcontentloaded' });
    const restored = await targetPage.evaluate(async bundleInput => {
      const restore = await import('/src/storage/combined-backup-restore.js');
      const store = await import('/src/storage/indexeddb-store.js');
      const media = await import('/src/storage/media-assets.js');
      const outcome = await restore.restoreCombinedBackupToEmptyDatabase(bundleInput);
      const snapshot = await store.getSnapshot();
      const asset = await media.getMediaAsset('d127-synthetic-media');
      return {
        outcome,
        snapshot,
        asset: asset ? {
          record_id: asset.record_id,
          mime_type: asset.mime_type,
          byte_size: asset.byte_size,
          sha256: asset.sha256,
          bytes: Array.from(new Uint8Array(await asset.blob.arrayBuffer()))
        } : null
      };
    }, bundle);

    expect(restored.outcome.status).toBe('restored_verified');
    expect(restored.outcome.preflight.valid).toBe(true);
    expect(restored.outcome.verification.ok).toBe(true);
    expect(restored.outcome.media_assets_verification.ok).toBe(true);
    expect(restored.snapshot.records[0].surveyData.flood_depth_cm).toBe(42);
    expect(restored.snapshot.households[0].custom_fields.preservation_probe).toBe('keep-this-value');
    expect(restored.snapshot.folders).toContain('D1.27 synthetic field test');
    expect(restored.asset.record_id).toBe('d127-synthetic-record');
    expect(restored.asset.mime_type).toBe('image/png');
    expect(restored.asset.bytes).toEqual(Array.from(new TextEncoder().encode('synthetic-image-bytes')));

    const secondRestore = await targetPage.evaluate(async bundleInput => {
      const restore = await import('/src/storage/combined-backup-restore.js');
      return restore.restoreCombinedBackupToEmptyDatabase(bundleInput);
    }, bundle);
    expect(secondRestore.status).toBe('target_not_empty');
    expect(secondRestore.target_untouched).toBe(true);
  } finally {
    await sourceContext.close();
    await targetContext.close();
  }
});

test('D1.27 rejects a tampered project backup before writing to a fresh browser context', async ({ browser }) => {
  const sourceContext = await browser.newContext();
  const targetContext = await browser.newContext();
  try {
    const sourcePage = await sourceContext.newPage();
    await sourcePage.goto('/migration-console.html', { waitUntil: 'domcontentloaded' });
    const bundle = await buildSyntheticCombinedBundle(sourcePage);
    bundle.project_backup.households[0].status = 'tampered_after_export';

    const targetPage = await targetContext.newPage();
    await targetPage.goto('/migration-console.html', { waitUntil: 'domcontentloaded' });
    const result = await targetPage.evaluate(async bundleInput => {
      const restore = await import('/src/storage/combined-backup-restore.js');
      const store = await import('/src/storage/indexeddb-store.js');
      const outcome = await restore.restoreCombinedBackupToEmptyDatabase(bundleInput);
      return { outcome, snapshot: await store.getSnapshot() };
    }, bundle);

    expect(result.outcome.status).toBe('bundle_invalid');
    expect(result.outcome.target_untouched).toBe(true);
    expect(result.outcome.preflight.valid).toBe(false);
    expect(result.snapshot.records).toHaveLength(0);
    expect(result.snapshot.households).toHaveLength(0);
    expect(result.snapshot.folders).toHaveLength(0);
  } finally {
    await sourceContext.close();
    await targetContext.close();
  }
});

test('D1.33 confirms source and target browser contexts remain isolated during restore', async ({ browser }) => {
  const sourceContext = await browser.newContext();
  const targetContext = await browser.newContext();
  try {
    const sourcePage = await sourceContext.newPage();
    await sourcePage.goto('/migration-console.html', { waitUntil: 'domcontentloaded' });
    const bundle = await buildSyntheticCombinedBundle(sourcePage);

    const sourceBefore = await sourcePage.evaluate(async () => {
      const store = await import('/src/storage/indexeddb-store.js');
      const media = await import('/src/storage/media-assets.js');
      const snapshot = await store.getSnapshot();
      return {
        records: snapshot.records.length,
        households: snapshot.households.length,
        folders: snapshot.folders.length,
        mediaAssetExists: Boolean(await media.getMediaAsset('d127-synthetic-media'))
      };
    });
    expect(sourceBefore).toEqual({
      records: 0,
      households: 0,
      folders: 0,
      mediaAssetExists: false
    });

    const targetPage = await targetContext.newPage();
    await targetPage.goto('/migration-console.html', { waitUntil: 'domcontentloaded' });
    const targetBefore = await targetPage.evaluate(async () => {
      const store = await import('/src/storage/indexeddb-store.js');
      const media = await import('/src/storage/media-assets.js');
      const snapshot = await store.getSnapshot();
      return {
        records: snapshot.records.length,
        households: snapshot.households.length,
        folders: snapshot.folders.length,
        mediaAssetExists: Boolean(await media.getMediaAsset('d127-synthetic-media'))
      };
    });
    expect(targetBefore).toEqual(sourceBefore);

    const restored = await targetPage.evaluate(async bundleInput => {
      const restore = await import('/src/storage/combined-backup-restore.js');
      const store = await import('/src/storage/indexeddb-store.js');
      const outcome = await restore.restoreCombinedBackupToEmptyDatabase(bundleInput);
      const snapshot = await store.getSnapshot();
      return {
        status: outcome.status,
        recordId: snapshot.records[0]?.id,
        householdId: snapshot.households[0]?.household_id
      };
    }, bundle);
    expect(restored).toEqual({
      status: 'restored_verified',
      recordId: 'd127-synthetic-record',
      householdId: 'd127-synthetic-household'
    });

    const sourceAfter = await sourcePage.evaluate(async () => {
      const store = await import('/src/storage/indexeddb-store.js');
      const media = await import('/src/storage/media-assets.js');
      const snapshot = await store.getSnapshot();
      return {
        records: snapshot.records.length,
        households: snapshot.households.length,
        folders: snapshot.folders.length,
        mediaAssetExists: Boolean(await media.getMediaAsset('d127-synthetic-media'))
      };
    });
    expect(sourceAfter).toEqual(sourceBefore);
  } finally {
    await sourceContext.close();
    await targetContext.close();
  }
});

test('D1.34 preserves synthetic IndexedDB records and media after page reload and tab recreation', async ({ browser }) => {
  const context = await browser.newContext();
  try {
    let page = await context.newPage();
    await page.goto('/migration-console.html', { waitUntil: 'domcontentloaded' });
    const seeded = await page.evaluate(async () => {
      const store = await import('/src/storage/indexeddb-store.js');
      const media = await import('/src/storage/media-assets.js');
      const db = await store.openDatabase();
      try {
        const tx = db.transaction(['records', 'households', 'folders'], 'readwrite');
        tx.objectStore('records').add({
          id: 'd134-reload-record',
          householdId: 'd134-reload-household',
          lat: 15.8,
          lon: 108.3,
          surveyData: { flood_depth_cm: 37, access_passability: 'synthetic_review' },
          coordinateReviewHistory: [{ decision: 'synthetic_confirmed' }]
        });
        tx.objectStore('households').add({
          household_id: 'd134-reload-household',
          household_code: 'NP-D134-TEST',
          priority_assessment: { status: 'draft', score: 0 }
        });
        tx.objectStore('folders').add({ name: 'D1.34 reload recovery' });
        await new Promise((resolve, reject) => {
          tx.oncomplete = resolve;
          tx.onerror = () => reject(tx.error);
          tx.onabort = () => reject(tx.error || new Error('Synthetic seed transaction aborted.'));
        });
      } finally { db.close(); }
      await media.storeMediaAsset({
        record_id: 'd134-reload-record',
        media_id: 'd134-reload-media',
        blob: new Blob(['d134-synthetic-media-bytes'], { type: 'image/png' })
      });
      return { status: 'seeded' };
    });
    expect(seeded.status).toBe('seeded');

    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.close();
    page = await context.newPage();
    await page.goto('/migration-console.html', { waitUntil: 'domcontentloaded' });

    const recovered = await page.evaluate(async () => {
      const store = await import('/src/storage/indexeddb-store.js');
      const media = await import('/src/storage/media-assets.js');
      const snapshot = await store.getSnapshot();
      const asset = await media.getMediaAsset('d134-reload-media');
      return {
        record: snapshot.records.find(item => item.id === 'd134-reload-record') || null,
        household: snapshot.households.find(item => item.household_id === 'd134-reload-household') || null,
        folders: snapshot.folders,
        media: asset ? {
          record_id: asset.record_id,
          mime_type: asset.mime_type,
          byte_size: asset.byte_size,
          integrity_ok: asset.integrity?.ok,
          bytes: Array.from(new Uint8Array(await asset.blob.arrayBuffer()))
        } : null
      };
    });

    expect(recovered.record.surveyData.flood_depth_cm).toBe(37);
    expect(recovered.record.coordinateReviewHistory[0].decision).toBe('synthetic_confirmed');
    expect(recovered.household.priority_assessment).toEqual({ status: 'draft', score: 0 });
    expect(recovered.folders).toContain('D1.34 reload recovery');
    expect(recovered.media.record_id).toBe('d134-reload-record');
    expect(recovered.media.mime_type).toBe('image/png');
    expect(recovered.media.integrity_ok).toBe(true);
    expect(recovered.media.bytes).toEqual(Array.from(new TextEncoder().encode('d134-synthetic-media-bytes')));
  } finally {
    await context.close();
  }
});
