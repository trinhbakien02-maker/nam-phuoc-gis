import {
  compareSnapshots,
  createMigrationAcceptanceReport,
  createMediaIntegrityReport,
  createSnapshotIntegrityManifest,
  compareMediaManifests
} from './indexeddb-store.js';

/**
 * Read-only verifier for the primary app's portable JSON export.
 * The export envelope contains JPEG thumbnail Data URLs in legacy records;
 * these are not IndexedDB Blob media assets.
 *
 * Digests are calculated now for both supplied inputs. Without an export-time
 * signed manifest, this cannot prove when the backup was created or whether it
 * was altered before this verification session.
 */
export async function createLegacyBackupVerificationReport({
  legacyAdapter,
  backupEnvelope
} = {}) {
  if (!legacyAdapter || typeof legacyAdapter.readSnapshot !== 'function') {
    throw new TypeError('Cần legacyAdapter có readSnapshot() để đọc nguồn localStorage.');
  }
  if (!backupEnvelope || backupEnvelope.project !== 'NAM PHUOC 2027' ||
      !['PHOTO-TO-GIS-1.5', 'PHOTO-TO-GIS-1.4'].includes(backupEnvelope.schema)) {
    throw new TypeError('File backup không đúng dự án hoặc schema được hỗ trợ.');
  }

  const source = legacyAdapter.readSnapshot();
  const backup = {
    records: backupEnvelope.records,
    households: backupEnvelope.households,
    folders: backupEnvelope.folders
  };

  const snapshotComparison = compareSnapshots(source, backup);
  const acceptance = createMigrationAcceptanceReport(source, backup);
  const [sourceSnapshotDigest, backupSnapshotDigest, sourceMedia, backupMedia] = await Promise.all([
    createSnapshotIntegrityManifest(source),
    createSnapshotIntegrityManifest(backup),
    createMediaIntegrityReport(source),
    createMediaIntegrityReport(backup)
  ]);
  const mediaComparison = compareMediaManifests(sourceMedia, backupMedia);
  const snapshotDigestMatch = sourceSnapshotDigest.supported && backupSnapshotDigest.supported &&
    sourceSnapshotDigest.sha256 === backupSnapshotDigest.sha256 &&
    ['records', 'households', 'folders'].every(key =>
      sourceSnapshotDigest.counts?.[key] === backupSnapshotDigest.counts?.[key]);

  const summarizeMedia = report => ({
    supported: !!report.supported,
    valid: !!report.ok,
    image_count: Number(report.image_count || 0),
    total_bytes: Number(report.total_bytes || 0),
    invalid_count: Array.isArray(report.invalid) ? report.invalid.length : 0
  });

  const summary = {
    records: source.records.length,
    households: source.households.length,
    folders: source.folders.length,
    records_with_exif_gps: acceptance.expected.recordsWithExifGps,
    records_with_device_gps: acceptance.expected.recordsWithDeviceGps,
    records_with_selected_gps: acceptance.expected.recordsWithSelectedGps,
    records_with_thumbnail: acceptance.expected.recordsWithThumbnail,
    records_linked_to_household: acceptance.expected.recordsLinkedToHousehold,
    records_with_dangling_household: acceptance.expected.recordsWithDanglingHousehold,
    coordinate_review_history_entries: acceptance.expected.coordinateReviewHistoryEntries
  };

  const checks = {
    snapshot_equal: snapshotComparison.ok,
    snapshot_sha256_match: snapshotDigestMatch,
    source_media_valid: sourceMedia.supported && sourceMedia.ok,
    backup_media_valid: backupMedia.supported && backupMedia.ok,
    media_equal: mediaComparison.supported && mediaComparison.ok
  };

  return {
    status: Object.values(checks).every(Boolean) ? 'verified_at_check_time' : 'review_required',
    generated_at: new Date().toISOString(),
    project: backupEnvelope.project,
    schema: backupEnvelope.schema,
    read_only: true,
    source_written: false,
    source_deleted: false,
    migration_performed: false,
    backend_or_network_used: false,
    media_scope: 'legacy_localstorage_jpeg_data_urls',
    checks,
    summary,
    backup_summary: {
      records: backup.records.length,
      households: backup.households.length,
      folders: backup.folders.length,
      media: summarizeMedia(backupMedia)
    },
    source_media: summarizeMedia(sourceMedia),
    media_comparison: {
      supported: !!mediaComparison.supported,
      ok: !!mediaComparison.ok,
      missing_count: mediaComparison.missing?.length || 0,
      unexpected_count: mediaComparison.unexpected?.length || 0,
      changed_count: mediaComparison.changed?.length || 0,
      invalid_count: mediaComparison.invalid?.length || 0
    },
    snapshot_digest: {
      algorithm: 'SHA-256',
      supported: !!(sourceSnapshotDigest.supported && backupSnapshotDigest.supported),
      match: snapshotDigestMatch,
      source_canonical_bytes: sourceSnapshotDigest.canonical_bytes ?? null,
      backup_canonical_bytes: backupSnapshotDigest.canonical_bytes ?? null
    },
    integrity_limitation: 'SHA-256 được tính trên cả nguồn và file backup tại thời điểm kiểm tra. Nếu file backup không có manifest được ký hoặc lưu từ lúc xuất, kết quả không chứng minh thời điểm tạo hoặc lịch sử bất biến của file trước lần kiểm tra này.',
    storage_boundary: 'Thumbnail Data URL trong localStorage được kiểm tra riêng; kết quả không xác minh Blob trong IndexedDB media_assets.'
  };
}
