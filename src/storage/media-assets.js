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
    await done;
    return {
      media_id: asset.media_id, record_id, mime_type: asset.mime_type,
      byte_size: asset.byte_size, sha256: digest,
      verification_status: asset.verification_status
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
