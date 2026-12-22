import {
  openDatabase, compareSnapshotIntegrityManifests, createMediaIntegrityReport,
  compareMediaManifests, verifySnapshot, getSnapshot
} from './indexeddb-store.js';
import { inspectMediaBackupEnvelope } from './media-assets.js';

function requestResult(request) {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error('IndexedDB request failed.'));
  });
}
function transactionDone(tx) {
  return new Promise((resolve, reject) => {
    tx.oncomplete = resolve;
    tx.onabort = () => reject(tx.error || new Error('Combined restore transaction aborted.'));
    tx.onerror = () => reject(tx.error || new Error('Combined restore transaction failed.'));
  });
}
function dataUrlToBlob(dataUrl) {
  return fetch(dataUrl).then(async response => {
    if (!response.ok) throw new Error('Cannot decode media backup item.');
    return response.blob();
  });
}

/** Validate snapshot, media bytes and explicit record links without writing. */
export async function inspectCombinedRestoreBundle(bundle) {
  const report = {
    valid: false, project: bundle?.project || null,
    snapshot: null, media: null, linkage: null, errors: []
  };
  const projectBackup = bundle?.project_backup;
  const mediaBackup = bundle?.media_backup;
  if (!bundle || bundle.project !== 'NAM PHUOC 2027' ||
      projectBackup?.project !== 'NAM PHUOC 2027' ||
      mediaBackup?.project !== 'NAM PHUOC 2027') {
    report.errors.push('Bundle phải chứa backup hồ sơ và backup ảnh cùng mã dự án.');
    return report;
  }
  try {
    const snapshot = {
      records: projectBackup.records,
      households: projectBackup.households,
      folders: projectBackup.folders
    };
    report.snapshot = await compareSnapshotIntegrityManifests(projectBackup.snapshot_manifest, snapshot);
    if (!report.snapshot.supported || !report.snapshot.ok) {
      report.errors.push('Snapshot hồ sơ không khớp manifest SHA-256.');
    }
    const legacyMedia = await createMediaIntegrityReport(snapshot);
    if (!legacyMedia.supported || !legacyMedia.ok) {
      report.errors.push('Thumbnail legacy trong snapshot không thể xác minh.');
    }
    const projectMediaManifest = projectBackup.media_manifest;
    if (!projectMediaManifest?.supported || !projectMediaManifest?.ok) {
      report.errors.push('Backup hồ sơ thiếu manifest media SHA-256.');
    } else {
      const legacyCheck = compareMediaManifests(projectMediaManifest, legacyMedia);
      if (!legacyCheck.ok) report.errors.push('Thumbnail legacy không khớp manifest.');
    }
    report.media = await inspectMediaBackupEnvelope(mediaBackup);
    if (!report.media.ok) report.errors.push('Backup Blob media không hợp lệ hoặc sai checksum.');
    const recordIds = new Set(snapshot.records.map(record => record.id));
    const assetIds = new Set();
    const dangling = [];
    for (const asset of mediaBackup.assets) {
      if (!recordIds.has(asset.record_id)) dangling.push({ media_id: asset.media_id, record_id: asset.record_id });
      if (assetIds.has(asset.media_id)) report.errors.push('Trùng media_id: ' + asset.media_id);
      assetIds.add(asset.media_id);
    }
    const mediaManifestIds = new Set(mediaBackup.manifest.map(item => item.media_id));
    const manifestMismatch = mediaManifestIds.size !== assetIds.size ||
      [...assetIds].some(id => !mediaManifestIds.has(id));
    report.linkage = {
      record_count: snapshot.records.length,
      media_asset_count: mediaBackup.assets.length,
      linked_assets: mediaBackup.assets.length - dangling.length,
      dangling_assets: dangling,
      manifest_ids_match: !manifestMismatch,
      records_with_legacy_thumbnail: snapshot.records.filter(record =>
        typeof record.thumb === 'string' && record.thumb.startsWith('data:image/')
      ).length
    };
    if (dangling.length) report.errors.push('Có Blob media tham chiếu record không tồn tại.');
    if (manifestMismatch) report.errors.push('Danh sách media_id trong manifest không khớp assets.');
  } catch (error) {
    report.errors.push(error?.message || 'Không thể kiểm tra bundle.');
  }
  report.valid = report.errors.length === 0;
  return report;
}

/**
 * Restore records, households, folders, restore marker and Blob media in one
 * IndexedDB transaction. Preflight validates all bytes before opening writes.
 */
export async function restoreCombinedBackupToEmptyDatabase(bundle) {
  const preflight = await inspectCombinedRestoreBundle(bundle);
  if (!preflight.valid) return { status: 'bundle_invalid', preflight, target_untouched: true };
  const projectBackup = bundle.project_backup;
  const mediaBackup = bundle.media_backup;
  const snapshot = {
    records: projectBackup.records,
    households: projectBackup.households,
    folders: projectBackup.folders
  };
  const preparedAssets = [];
  for (const item of mediaBackup.assets) {
    const blob = await dataUrlToBlob(item.data_url);
    preparedAssets.push({
      media_id: item.media_id, record_id: item.record_id, project_id: bundle.project,
      mime_type: blob.type, byte_size: blob.size, sha256: item.sha256,
      source: item.source || 'combined_backup_restore', blob,
      created_at: item.created_at || new Date().toISOString(),
      verification_status: 'verified_on_restore'
    });
  }
  const db = await openDatabase();
  try {
    const stores = ['records', 'households', 'folders', 'meta', 'media_assets'];
    const check = db.transaction(stores, 'readonly');
    const checkDone = transactionDone(check);
    const counts = await Promise.all(['records', 'households', 'folders', 'media_assets'].map(name =>
      requestResult(check.objectStore(name).count())));
    const markers = await Promise.all(['legacy-localstorage-migration', 'portable-backup-restore'].map(key =>
      requestResult(check.objectStore('meta').get(key))));
    await checkDone;
    if (counts.some(count => count > 0) || markers.some(Boolean)) {
      return { status: 'target_not_empty', counts, target_untouched: true };
    }
    const tx = db.transaction(stores, 'readwrite');
    const done = transactionDone(tx);
    try {
      snapshot.records.forEach(record => tx.objectStore('records').add(record));
      snapshot.households.forEach(household => tx.objectStore('households').add(household));
      snapshot.folders.forEach(name => tx.objectStore('folders').add({ name }));
      preparedAssets.forEach(asset => tx.objectStore('media_assets').add(asset));
      tx.objectStore('meta').add({
        key: 'portable-backup-restore',
        status: 'restored_pending_verification',
        restored_at: new Date().toISOString(),
        record_count: snapshot.records.length,
        household_count: snapshot.households.length,
        folder_count: snapshot.folders.length,
        media_count: preparedAssets.length,
        restore_mode: 'combined-atomic'
      });
    } catch (error) {
      try { tx.abort(); } catch {}
      await done.catch(() => {});
      throw error;
    }
    await done;
  } finally { db.close(); }

  const actual = await getSnapshot();
  const verification = await verifySnapshot(snapshot);
  const targetMedia = await createMediaIntegrityReport(actual);
  const legacyMediaCheck = compareMediaManifests(projectBackup.media_manifest, targetMedia);
  const assetChecks = [];
  for (const item of preparedAssets) {
    const db2 = await openDatabase();
    try {
      const tx = db2.transaction(['media_assets'], 'readonly');
      const done = transactionDone(tx);
      const stored = await requestResult(tx.objectStore('media_assets').get(item.media_id));
      await done;
      if (!stored) assetChecks.push({ media_id: item.media_id, ok: false });
      else {
        const digest = [...new Uint8Array(await crypto.subtle.digest('SHA-256', await stored.blob.arrayBuffer()))]
          .map(value => value.toString(16).padStart(2, '0')).join('');
        assetChecks.push({ media_id: item.media_id, ok: digest === item.sha256 &&
          stored.blob.size === item.byte_size && stored.blob.type === item.mime_type });
      }
    } finally { db2.close(); }
  }
  const assetsOk = assetChecks.every(item => item.ok);
  const ok = verification.ok && legacyMediaCheck.ok && assetsOk;
  const markerDb = await openDatabase();
  try {
    const tx = markerDb.transaction(['meta'], 'readwrite');
    const done = transactionDone(tx);
    tx.objectStore('meta').put({
      key: 'portable-backup-restore',
      status: ok ? 'restored_verified' : 'restored_verification_failed',
      verified_at: new Date().toISOString(),
      expected_fingerprint: verification.expected_fingerprint,
      actual_fingerprint: verification.actual_fingerprint,
      media_sha256_ok: legacyMediaCheck.ok && assetsOk,
      media_asset_count: assetChecks.length
    });
    await done;
  } finally { markerDb.close(); }
  return {
    status: ok ? 'restored_verified' : 'restored_verification_failed',
    preflight, verification, legacy_media_verification: legacyMediaCheck,
    media_assets_verification: { ok: assetsOk, assets: assetChecks },
    target_untouched: false,
    recovery: ok ? null : 'Giữ nguyên dữ liệu đã phục hồi và cả hai file backup để kiểm tra thủ công.'
  };
}
