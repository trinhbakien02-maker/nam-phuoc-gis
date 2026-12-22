import { openDatabase, getSnapshot, compareSnapshots, createMediaIntegrityReport } from './indexeddb-store.js';
import { readLegacySnapshot } from './migration-preview.js';
import { getMediaAsset } from './media-assets.js';

/**
 * Read-only cutover preflight. It never writes, repairs, migrates or deletes data.
 * A green report is a review gate, not permission to switch the live application.
 */
function requestResult(request) {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error('IndexedDB request failed.'));
  });
}
function transactionDone(tx) {
  return new Promise((resolve, reject) => {
    tx.oncomplete = resolve;
    tx.onabort = () => reject(tx.error || new Error('IndexedDB transaction aborted.'));
    tx.onerror = () => reject(tx.error || new Error('IndexedDB transaction failed.'));
  });
}
function revisionKey(type, id) { return 'local-revision:' + type + ':' + id; }

export async function inspectCutoverReadiness(options = {}) {
  const legacy = options.legacySnapshot || readLegacySnapshot(options.storage || globalThis.localStorage).snapshot;
  const report = {
    generated_at: new Date().toISOString(),
    read_only: true,
    writes_performed: false,
    cutover_authorized: false,
    source: { records: legacy.records.length, households: legacy.households.length, folders: legacy.folders.length },
    target: null,
    snapshot_comparison: null,
    revision_coverage: null,
    household_links: null,
    media_linkage: null,
    media_integrity: null,
    outbox: null,
    blockers: [],
    warnings: []
  };
  const db = await openDatabase();
  try {
    const tx = db.transaction(['records', 'households', 'folders', 'meta', 'outbox', 'media_assets'], 'readonly');
    const done = transactionDone(tx);
    const [records, households, folders, meta, outbox, assets] = await Promise.all([
      requestResult(tx.objectStore('records').getAll()),
      requestResult(tx.objectStore('households').getAll()),
      requestResult(tx.objectStore('folders').getAll()),
      requestResult(tx.objectStore('meta').getAll()),
      requestResult(tx.objectStore('outbox').getAll()),
      requestResult(tx.objectStore('media_assets').getAll())
    ]);
    await done;
    const target = { records, households, folders: folders.map(folder => folder.name) };
    report.target = { records: records.length, households: households.length, folders: folders.length, media_assets: assets.length };
    try {
      const comparison = compareSnapshots(legacy, target);
      report.snapshot_comparison = {
        ok: comparison.ok,
        records: comparison.records,
        households: comparison.households,
        folders: comparison.folders,
        expected_fingerprint: comparison.expected_fingerprint,
        actual_fingerprint: comparison.actual_fingerprint
      };
      if (!comparison.ok) report.blockers.push('Dữ liệu IndexedDB không khớp snapshot localStorage hiện tại.');
    } catch (error) {
      report.snapshot_comparison = { ok: false, error: error.message };
      report.blockers.push('Không thể đối chiếu snapshot: ' + error.message);
    }

    const metaKeys = new Set(meta.map(item => item.key));
    const revisionMap = new Map(meta.filter(item => typeof item.key === 'string' && item.key.startsWith('local-revision:'))
      .map(item => [item.key, item.revision]));
    const missingRecordRevisions = records.filter(record => !revisionMap.has(revisionKey('record', record.id))).map(record => record.id);
    const missingHouseholdRevisions = households.filter(household =>
      !revisionMap.has(revisionKey('household', household.household_id))).map(household => household.household_id);
    report.revision_coverage = {
      records_with_revision: records.length - missingRecordRevisions.length,
      records_without_revision: missingRecordRevisions,
      households_with_revision: households.length - missingHouseholdRevisions.length,
      households_without_revision: missingHouseholdRevisions,
      total_revision_entries: revisionMap.size
    };
    if (missingRecordRevisions.length || missingHouseholdRevisions.length) {
      report.warnings.push('Một số entity chưa có local revision; cần kế hoạch khởi tạo revision trước khi bật đồng bộ.');
    }

    const householdIds = new Set(households.map(item => item.household_id));
    const danglingHouseholdLinks = records.filter(record =>
      typeof record.householdId === 'string' && record.householdId && !householdIds.has(record.householdId))
      .map(record => ({ record_id: record.id, household_id: record.householdId }));
    report.household_links = {
      linked_records: records.filter(record => typeof record.householdId === 'string' && householdIds.has(record.householdId)).length,
      dangling: danglingHouseholdLinks
    };
    if (danglingHouseholdLinks.length) report.blockers.push('Có record tham chiếu household không tồn tại.');

    const recordIds = new Set(records.map(record => record.id));
    const mediaRecordIds = new Set(assets.map(asset => asset.record_id));
    const danglingMedia = assets.filter(asset => !recordIds.has(asset.record_id))
      .map(asset => ({ media_id: asset.media_id, record_id: asset.record_id }));
    const legacyThumbnailsWithoutBlob = records.filter(record =>
      typeof record.thumb === 'string' && record.thumb.startsWith('data:image/') && !mediaRecordIds.has(record.id))
      .map(record => record.id);
    report.media_linkage = {
      media_assets: assets.length,
      dangling_assets: danglingMedia,
      legacy_thumbnails_without_blob: legacyThumbnailsWithoutBlob,
      records_with_multiple_assets: Object.entries(assets.reduce((out, asset) => {
        out[asset.record_id] = (out[asset.record_id] || 0) + 1; return out;
      }, {})).filter(([, count]) => count > 1).map(([record_id, count]) => ({ record_id, count }))
    };
    if (danglingMedia.length) report.blockers.push('Có media asset không liên kết được với record hiện tại.');
    if (legacyThumbnailsWithoutBlob.length) report.warnings.push('Còn thumbnail legacy chưa được chuyển thành Blob; không được xóa thumbnail nguồn.');

    const mediaSnapshot = await createMediaIntegrityReport(target);
    report.media_integrity = mediaSnapshot;
    if (!mediaSnapshot.supported || !mediaSnapshot.ok) report.blockers.push('Không thể xác minh toàn bộ thumbnail legacy bằng SHA-256.');
    const blobIntegrity = [];
    for (const asset of assets) {
      const checked = await getMediaAsset(asset.media_id);
      blobIntegrity.push({
        media_id: asset.media_id,
        record_id: asset.record_id,
        ok: !!checked?.integrity?.ok,
        expected_sha256: checked?.integrity?.expected_sha256 || null,
        actual_sha256: checked?.integrity?.actual_sha256 || null
      });
    }
    report.media_assets_integrity = {
      checked: blobIntegrity.length,
      ok: blobIntegrity.every(item => item.ok),
      invalid: blobIntegrity.filter(item => !item.ok)
    };
    if (!report.media_assets_integrity.ok) report.blockers.push('Có Blob media asset không vượt qua kiểm tra SHA-256/metadata.');

    const statuses = outbox.reduce((summary, change) => {
      summary[change.status] = (summary[change.status] || 0) + 1; return summary;
    }, {});
    report.outbox = {
      total: outbox.length,
      by_status: statuses,
      unresolved_conflicts: statuses.conflict || 0,
      failed: statuses.failed || 0,
      pending: statuses.pending || 0
    };
    if (report.outbox.unresolved_conflicts) report.blockers.push('Outbox còn xung đột chưa được người vận hành xử lý.');
    if (report.outbox.failed) report.warnings.push('Outbox còn thay đổi failed cần kiểm tra trước khi đồng bộ.');
    if (!metaKeys.has('legacy-localstorage-migration-verification') &&
        !metaKeys.has('portable-backup-restore')) {
      report.warnings.push('Chưa có marker xác minh migration/restore trong IndexedDB.');
    }
  } finally { db.close(); }
  report.ready_for_operator_review = report.blockers.length === 0;
  report.recommendation = report.ready_for_operator_review
    ? 'Có thể chuyển sang rà soát nghiệm thu thủ công; báo cáo này không tự cho phép cutover.'
    : 'Chưa đủ điều kiện; xử lý blockers và chạy lại preflight. Không tự sửa dữ liệu.';
  return report;
}
