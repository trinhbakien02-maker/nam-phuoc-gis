import { assertStorageCapacity, isQuotaExceededError, StorageCapacityError } from './storage-capacity-guard.js';
import { openDatabase } from './indexeddb-store.js';

function requestResult(request) {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error('IndexedDB request failed.'));
  });
}
function transactionDone(tx) {
  return new Promise((resolve, reject) => {
    tx.oncomplete = resolve;
    tx.onabort = () => reject(tx.error || new Error('Media transaction aborted.'));
    tx.onerror = () => reject(tx.error || new Error('Media transaction failed.'));
  });
}
async function sha256(blob) {
  if (!globalThis.crypto?.subtle) throw new Error('Web Crypto SHA-256 is unavailable.');
  const digest = await crypto.subtle.digest('SHA-256', await blob.arrayBuffer());
  return [...new Uint8Array(digest)].map(x => x.toString(16).padStart(2, '0')).join('');
}
function parseDataUrl(dataUrl) {
  if (typeof dataUrl !== 'string' || !/^data:image\/(png|jpeg|jpg|webp|gif);base64,/i.test(dataUrl)) {
    throw new TypeError('Only base64 image data URLs are accepted.');
  }
  return fetch(dataUrl).then(async response => {
    if (!response.ok) throw new Error('Cannot decode image data URL.');
    return response.blob();
  });
}
function validateBlob(blob) {
  if (!(blob instanceof Blob) || !blob.type.startsWith('image/')) {
    throw new TypeError('Media must be an image Blob.');
  }
  if (blob.size === 0) throw new TypeError('Empty image Blob is not allowed.');
  return blob;
}

/** Store an image Blob and its SHA-256 metadata without changing the source survey record. */
export async function storeMediaAsset({ record_id, blob, data_url, media_id, source = 'field_capture' }) {
  if (typeof record_id !== 'string' || !record_id.trim()) throw new TypeError('record_id is required.');
  const image = validateBlob(blob || await parseDataUrl(data_url));
  // Estimate before hashing/writing; this is advisory and does not replace
  // handling a real QuotaExceededError from IndexedDB below.
  const capacity = await assertStorageCapacity({ additionalBytes: image.size });
  const digest = await sha256(image);
  const asset = {
    media_id: media_id || globalThis.crypto.randomUUID(),
    record_id,
    project_id: 'NAM PHUOC 2027',
    mime_type: image.type,
    byte_size: image.size,
    sha256: digest,
    source,
    blob: image,
    created_at: new Date().toISOString(),
    verification_status: 'verified_at_ingest'
  };
  const db = await openDatabase();
  try {
    const tx = db.transaction(['media_assets'], 'readwrite');
    const done = transactionDone(tx);
    tx.objectStore('media_assets').add(asset);
    try {
      await done;
    } catch (error) {
      if (isQuotaExceededError(error)) {
        throw new StorageCapacityError(
          'Trình duyệt đã từ chối ghi ảnh vì hết quota. Ảnh nguồn chưa bị xóa hoặc thay đổi.',
          { actual_quota_error: true, name: error.name, message: error.message }
        );
      }
      throw error;
    }
    return {
      media_id: asset.media_id, record_id, mime_type: asset.mime_type,
      byte_size: asset.byte_size, sha256: digest,
      verification_status: asset.verification_status,
      capacity
    };
  } finally { db.close(); }
}

export async function getMediaAsset(mediaId, options = {}) {
  const db = await openDatabase();
  try {
    const tx = db.transaction(['media_assets'], 'readonly');
    const done = transactionDone(tx);
    const asset = await requestResult(tx.objectStore('media_assets').get(mediaId));
    await done;
    if (!asset) return null;
    if (options.verify === false) return asset;
    const actual = await sha256(asset.blob);
    return {
      ...asset,
      integrity: {
        ok: actual === asset.sha256 && asset.blob.size === asset.byte_size &&
          asset.blob.type === asset.mime_type,
        expected_sha256: asset.sha256,
        actual_sha256: actual
      }
    };
  } finally { db.close(); }
}

export async function listMediaAssets(recordId) {
  const db = await openDatabase();
  try {
    const tx = db.transaction(['media_assets'], 'readonly');
    const done = transactionDone(tx);
    const rows = await requestResult(tx.objectStore('media_assets').index('record_id').getAll(recordId));
    await done;
    return rows.map(({ blob, ...metadata }) => metadata);
  } finally { db.close(); }
}

export async function verifyMediaAssets(recordId) {
  const db = await openDatabase();
  try {
    const tx = db.transaction(['media_assets'], 'readonly');
    const done = transactionDone(tx);
    const rows = await requestResult(tx.objectStore('media_assets').index('record_id').getAll(recordId));
    await done;
    const results = [];
    for (const asset of rows) {
      const actual = await sha256(asset.blob);
      results.push({
        media_id: asset.media_id,
        ok: actual === asset.sha256 && asset.blob.size === asset.byte_size &&
          asset.blob.type === asset.mime_type,
        expected_sha256: asset.sha256,
        actual_sha256: actual,
        byte_size: asset.blob.size
      });
    }
    return { record_id: recordId, count: results.length, ok: results.every(x => x.ok), assets: results };
  } finally { db.close(); }
}

export async function getMediaStorageSummary() {
  const db = await openDatabase();
  try {
    const tx = db.transaction(['media_assets'], 'readonly');
    const done = transactionDone(tx);
    const rows = await requestResult(tx.objectStore('media_assets').getAll());
    await done;
    return {
      count: rows.length,
      total_bytes: rows.reduce((sum, item) => sum + item.byte_size, 0),
      mime_types: rows.reduce((out, item) => {
        out[item.mime_type] = (out[item.mime_type] || 0) + 1;
        return out;
      }, {})
    };
  } finally { db.close(); }
}


function blobToDataUrl(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(reader.error || new Error('Cannot read media Blob.'));
    reader.readAsDataURL(blob);
  });
}
function dataUrlToBlob(dataUrl) {
  if (typeof dataUrl !== 'string' || !/^data:image\/(png|jpeg|jpg|webp|gif);base64,/i.test(dataUrl)) {
    throw new TypeError('Backup contains an unsupported image data URL.');
  }
  return fetch(dataUrl).then(async response => {
    if (!response.ok) throw new Error('Cannot decode media backup item.');
    return response.blob();
  });
}

/** Portable backup: embeds image bytes and a SHA-256 manifest; does not mutate IndexedDB. */
export async function createMediaBackupEnvelope(options = {}) {
  const db = await openDatabase();
  try {
    const tx = db.transaction(['media_assets'], 'readonly');
    const done = transactionDone(tx);
    const assets = await requestResult(tx.objectStore('media_assets').getAll());
    await done;
    const items = [];
    for (const asset of assets) {
      const digest = await sha256(asset.blob);
      if (digest !== asset.sha256 || asset.blob.size !== asset.byte_size || asset.blob.type !== asset.mime_type) {
        throw new Error('Media integrity check failed for ' + asset.media_id);
      }
      items.push({
        media_id: asset.media_id, record_id: asset.record_id, project_id: asset.project_id,
        mime_type: asset.mime_type, byte_size: asset.byte_size, sha256: digest,
        source: asset.source, created_at: asset.created_at,
        data_url: await blobToDataUrl(asset.blob)
      });
    }
    const manifest = items.map(({ data_url, ...metadata }) => metadata);
    return {
      project: options.project || 'NAM PHUOC 2027',
      schema: 'NAM-PHUOC-MEDIA-BACKUP-1.0',
      created_at: new Date().toISOString(),
      media_count: items.length,
      total_bytes: items.reduce((sum, item) => sum + item.byte_size, 0),
      manifest,
      assets: items
    };
  } finally { db.close(); }
}

/** Validate portable media backup bytes and checksums without writing to storage. */
export async function inspectMediaBackupEnvelope(envelope) {
  if (!envelope || envelope.project !== 'NAM PHUOC 2027' ||
      envelope.schema !== 'NAM-PHUOC-MEDIA-BACKUP-1.0' ||
      !Array.isArray(envelope.assets) || !Array.isArray(envelope.manifest)) {
    throw new TypeError('Media backup envelope/project/schema is invalid.');
  }
  if (envelope.assets.length !== envelope.manifest.length ||
      envelope.media_count !== envelope.assets.length) {
    throw new Error('Media manifest count mismatch.');
  }
  const ids = new Set();
  const results = [];
  for (let i = 0; i < envelope.assets.length; i++) {
    const item = envelope.assets[i];
    const manifest = envelope.manifest[i];
    if (!item || typeof item.media_id !== 'string' || !item.media_id ||
        typeof item.record_id !== 'string' || !item.record_id || ids.has(item.media_id)) {
      throw new Error('Invalid or duplicate media_id in backup.');
    }
    ids.add(item.media_id);
    const blob = await dataUrlToBlob(item.data_url);
    const actual = await sha256(blob);
    const ok = actual === manifest.sha256 && actual === item.sha256 &&
      blob.size === manifest.byte_size && blob.size === item.byte_size &&
      blob.type === manifest.mime_type && blob.type === item.mime_type &&
      item.media_id === manifest.media_id && item.record_id === manifest.record_id;
    results.push({ media_id: item.media_id, record_id: item.record_id, ok,
      expected_sha256: manifest.sha256, actual_sha256: actual, byte_size: blob.size });
  }
  return {
    ok: results.every(item => item.ok),
    media_count: results.length,
    total_bytes: results.reduce((sum, item) => sum + item.byte_size, 0),
    assets: results
  };
}

/** Restore only into an empty media store. Existing survey records are never modified. */
export async function restoreMediaBackupToEmptyStore(envelope) {
  const report = await inspectMediaBackupEnvelope(envelope);
  if (!report.ok) throw new Error('Media backup checksum or manifest validation failed.');
  const prepared = [];
  for (const item of envelope.assets) {
    const blob = await dataUrlToBlob(item.data_url);
    prepared.push({
      media_id: item.media_id, record_id: item.record_id, project_id: envelope.project,
      mime_type: blob.type, byte_size: blob.size, sha256: item.sha256,
      source: item.source || 'restored_backup', blob,
      created_at: item.created_at || new Date().toISOString(),
      verification_status: 'verified_on_restore'
    });
  }
  const db = await openDatabase();
  try {
    const tx = db.transaction(['media_assets'], 'readwrite');
    const done = transactionDone(tx);
    const store = tx.objectStore('media_assets');
    const count = await requestResult(store.count());
    if (count !== 0) {
      tx.abort();
      await done.catch(() => {});
      throw new Error('Media restore refused: destination media store is not empty.');
    }
    try { prepared.forEach(asset => store.add(asset)); }
    catch (error) { tx.abort(); await done.catch(() => {}); throw error; }
    await done;
    const verified = await verifyRestoredAssets(prepared.map(item => item.media_id));
    if (!verified.ok) throw new Error('Post-restore media integrity verification failed.');
    return { status: 'restored_and_verified', ...verified };
  } finally { db.close(); }
}

async function verifyRestoredAssets(mediaIds) {
  const db = await openDatabase();
  try {
    const tx = db.transaction(['media_assets'], 'readonly');
    const done = transactionDone(tx);
    const store = tx.objectStore('media_assets');
    const assets = await Promise.all(mediaIds.map(id => requestResult(store.get(id))));
    await done;
    const results = [];
    for (const asset of assets) {
      if (!asset) { results.push({ media_id: null, ok: false }); continue; }
      const digest = await sha256(asset.blob);
      results.push({ media_id: asset.media_id, ok: digest === asset.sha256 &&
        asset.blob.size === asset.byte_size && asset.blob.type === asset.mime_type });
    }
    return { ok: results.every(item => item.ok), media_count: results.length, assets: results };
  } finally { db.close(); }
}


/** Compare media record links with a supplied survey snapshot; never guesses links. */
export async function createMediaLinkageReport(records) {
  if (!Array.isArray(records)) throw new TypeError('records must be an array.');
  const db = await openDatabase();
  try {
    const tx = db.transaction(['media_assets'], 'readonly');
    const done = transactionDone(tx);
    const assets = await requestResult(tx.objectStore('media_assets').getAll());
    await done;
    const recordIds = new Set(records.map(record => record?.id).filter(id => typeof id === 'string'));
    const linkedRecordIds = new Set(assets.map(asset => asset.record_id));
    const danglingAssets = assets.filter(asset => !recordIds.has(asset.record_id))
      .map(asset => ({ media_id: asset.media_id, record_id: asset.record_id }));
    const recordsWithoutMedia = records.filter(record =>
      typeof record?.id === 'string' && !linkedRecordIds.has(record.id) &&
      typeof record.thumb === 'string' && record.thumb.startsWith('data:image/')
    ).map(record => record.id);
    const duplicateMediaIds = assets.map(asset => asset.media_id)
      .filter((id, index, all) => all.indexOf(id) !== index);
    const duplicateRecordLinks = assets.reduce((out, asset) => {
      out[asset.record_id] = (out[asset.record_id] || 0) + 1;
      return out;
    }, {});
    return {
      asset_count: assets.length,
      record_count: records.length,
      dangling_assets: danglingAssets,
      legacy_thumbnails_without_blob: recordsWithoutMedia,
      records_with_multiple_assets: Object.entries(duplicateRecordLinks)
        .filter(([, count]) => count > 1).map(([record_id, count]) => ({ record_id, count })),
      duplicate_media_ids: duplicateMediaIds,
      ok: danglingAssets.length === 0 && duplicateMediaIds.length === 0
    };
  } finally { db.close(); }
}


/**
 * Read-only, privacy-safe audit of survey records against stored image assets.
 * Returns aggregate counts only; identifiers, coordinates and image bytes are never returned.
 */
export async function inspectMediaLinkageIntegrity(records) {
  if (!Array.isArray(records)) throw new TypeError('records must be an array.');
  const db = await openDatabase();
  try {
    const tx = db.transaction(['media_assets'], 'readonly');
    const done = transactionDone(tx);
    const assets = await requestResult(tx.objectStore('media_assets').getAll());
    await done;

    const recordIds = new Set(records.map(record => record?.id)
      .filter(id => typeof id === 'string' && id.length > 0));
    const assetIds = new Set();
    const duplicateMediaIds = new Set();
    const linkedRecordCounts = new Map();
    let danglingAssets = 0;
    let invalidMetadata = 0;
    let checksumFailures = 0;
    let byteSizeFailures = 0;
    let mimeFailures = 0;

    for (const asset of assets) {
      if (!asset || typeof asset.media_id !== 'string' || !asset.media_id ||
          typeof asset.record_id !== 'string' || !asset.record_id) {
        invalidMetadata++;
        continue;
      }
      if (assetIds.has(asset.media_id)) duplicateMediaIds.add(asset.media_id);
      assetIds.add(asset.media_id);
      linkedRecordCounts.set(asset.record_id, (linkedRecordCounts.get(asset.record_id) || 0) + 1);
      if (!recordIds.has(asset.record_id)) danglingAssets++;
      if (!(asset.blob instanceof Blob)) {
        invalidMetadata++;
        continue;
      }
      if (asset.blob.size !== asset.byte_size) byteSizeFailures++;
      if (asset.blob.type !== asset.mime_type) mimeFailures++;
      try {
        if (await sha256(asset.blob) !== asset.sha256) checksumFailures++;
      } catch {
        checksumFailures++;
      }
    }

    const recordsWithLegacyImage = records.filter(record =>
      typeof record?.id === 'string' && typeof record.thumb === 'string' &&
      record.thumb.startsWith('data:image/'));
    const recordIdsWithAssets = new Set(assets.map(asset => asset?.record_id)
      .filter(id => typeof id === 'string'));
    const legacyImagesWithoutAsset = recordsWithLegacyImage.filter(record =>
      !recordIdsWithAssets.has(record.id)).length;
    const recordsWithMultipleAssets = [...linkedRecordCounts.values()]
      .filter(count => count > 1).length;

    const ok = danglingAssets === 0 && duplicateMediaIds.size === 0 &&
      invalidMetadata === 0 && checksumFailures === 0 &&
      byteSizeFailures === 0 && mimeFailures === 0;

    return {
      read_only: true,
      privacy_safe: true,
      ok,
      record_count: records.length,
      asset_count: assets.length,
      dangling_asset_count: danglingAssets,
      legacy_images_without_asset_count: legacyImagesWithoutAsset,
      records_with_multiple_assets_count: recordsWithMultipleAssets,
      duplicate_media_id_count: duplicateMediaIds.size,
      invalid_metadata_count: invalidMetadata,
      checksum_failure_count: checksumFailures,
      byte_size_failure_count: byteSizeFailures,
      mime_type_failure_count: mimeFailures
    };
  } finally { db.close(); }
}


/**
 * Build a non-destructive recovery plan for media lifecycle anomalies.
 * The caller supplies the current survey snapshot; no record or asset is mutated.
 * All output is aggregate-only and intentionally excludes identifiers and image data.
 */
export async function createMediaLifecycleRecoveryPlan(records) {
  if (!Array.isArray(records)) throw new TypeError('records must be an array.');
  const db = await openDatabase();
  try {
    const tx = db.transaction(['media_assets'], 'readonly');
    const done = transactionDone(tx);
    const assets = await requestResult(tx.objectStore('media_assets').getAll());
    await done;

    const recordIds = new Set(records.map(record => record?.id)
      .filter(id => typeof id === 'string' && id.length > 0));
    const assetsByRecord = new Map();
    let healthyAssetCount = 0;
    let integrityFailureCount = 0;
    let invalidAssetCount = 0;
    let orphanAssetCount = 0;

    for (const asset of assets) {
      if (!asset || typeof asset.record_id !== 'string' || !asset.record_id ||
          typeof asset.media_id !== 'string' || !asset.media_id ||
          !(asset.blob instanceof Blob)) {
        invalidAssetCount++;
        continue;
      }
      assetsByRecord.set(asset.record_id, (assetsByRecord.get(asset.record_id) || 0) + 1);
      if (!recordIds.has(asset.record_id)) orphanAssetCount++;
      try {
        const valid = await sha256(asset.blob) === asset.sha256 &&
          asset.blob.size === asset.byte_size && asset.blob.type === asset.mime_type;
        if (valid) healthyAssetCount++;
        else integrityFailureCount++;
      } catch {
        integrityFailureCount++;
      }
    }

    const legacyImageWithoutAssetCount = records.filter(record =>
      typeof record?.id === 'string' && typeof record.thumb === 'string' &&
      record.thumb.startsWith('data:image/') && !assetsByRecord.has(record.id)).length;

    const actions = [];
    if (orphanAssetCount) actions.push({
      code: 'REVIEW_UNLINKED_ASSETS',
      count: orphanAssetCount,
      recommendation: 'Giữ nguyên ảnh; đối chiếu backup và hồ sơ khảo sát trước khi quyết định liên kết lại.'
    });
    if (legacyImageWithoutAssetCount) actions.push({
      code: 'PRESERVE_LEGACY_IMAGE_SOURCE',
      count: legacyImageWithoutAssetCount,
      recommendation: 'Giữ nguyên thumbnail nguồn; xác minh backup rồi mới lập kế hoạch nhập Blob.'
    });
    if (integrityFailureCount || invalidAssetCount) actions.push({
      code: 'VERIFY_MEDIA_FROM_BACKUP',
      count: integrityFailureCount + invalidAssetCount,
      recommendation: 'Không ghi đè hoặc xóa ảnh lỗi; so sánh SHA-256 với bản backup đã xác minh.'
    });

    return {
      read_only: true,
      privacy_safe: true,
      automatic_repair_performed: false,
      deletion_performed: false,
      record_count: records.length,
      asset_count: assets.length,
      healthy_asset_count: healthyAssetCount,
      unlinked_asset_count: orphanAssetCount,
      legacy_image_without_asset_count: legacyImageWithoutAssetCount,
      integrity_failure_count: integrityFailureCount,
      invalid_asset_count: invalidAssetCount,
      recovery_required: actions.length > 0,
      actions
    };
  } finally { db.close(); }
}
