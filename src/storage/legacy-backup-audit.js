import { compareSnapshots, createMigrationAcceptanceReport } from './indexeddb-store.js';
import { verifyLegacyBackupEnvelope } from './legacy-backup-manifest.js';

/**
 * Read-only audit of the current legacy localStorage snapshot against a
 * user-supplied portable backup envelope. The adapter is injected so callers
 * control the storage source; this function never calls writeSnapshot().
 *
 * The report contains aggregate counts and booleans only. It never returns
 * record/household IDs, coordinates, notes, thumbnail data or entity payloads.
 */
export async function auditLegacyBackup({ legacyAdapter, backupEnvelope } = {}) {
  if (!legacyAdapter || typeof legacyAdapter.readSnapshot !== 'function') {
    throw new TypeError('Cần legacy adapter có readSnapshot().');
  }

  // Read once. No subsequent source reads or writes occur during this audit.
  const current = legacyAdapter.readSnapshot();
  const backupVerification = await verifyLegacyBackupEnvelope(backupEnvelope);

  const backupShapeValid = !!backupEnvelope &&
    Array.isArray(backupEnvelope.records) &&
    Array.isArray(backupEnvelope.households) &&
    Array.isArray(backupEnvelope.folders);

  if (!backupShapeValid) {
    return {
      status: 'backup_invalid',
      verified: false,
      read_only: true,
      source_unchanged: true,
      backup_verification: {
        status: 'invalid_envelope',
        verified: false,
        manifest_present: false
      },
      source_counts: {
        records: current.records.length,
        households: current.households.length,
        folders: current.folders.length
      },
      backup_counts: null,
      snapshot_match: false,
      media_match: false
    };
  }

  const backup = {
    records: backupEnvelope.records,
    households: backupEnvelope.households,
    folders: backupEnvelope.folders
  };
  const snapshotComparison = compareSnapshots(current, backup);
  const backupCounts = {
    records: backup.records.length,
    households: backup.households.length,
    folders: backup.folders.length
  };
  const media = backupVerification.media || null;
  const mediaMatch = backupVerification.verified === true &&
    media?.supported === true && media?.ok === true;
  const snapshotMatch = snapshotComparison.ok === true;
  const verified = backupVerification.verified === true && snapshotMatch && mediaMatch;

  return {
    status: verified ? 'verified' :
      backupVerification.status === 'manifest_missing' ? 'manifest_missing' :
        backupVerification.status === 'verification_failed' ? 'backup_integrity_failed' :
          snapshotMatch ? 'backup_not_verified' : 'source_backup_mismatch',
    verified,
    read_only: true,
    source_unchanged: true,
    backup_verification: {
      status: backupVerification.status,
      verified: backupVerification.verified,
      manifest_present: backupVerification.manifest_present
    },
    source_counts: {
      records: current.records.length,
      households: current.households.length,
      folders: current.folders.length
    },
    backup_counts: backupCounts,
    snapshot_match: snapshotMatch,
    media_match: mediaMatch,
    media_counts: media ? {
      expected_images: media.expected_image_count,
      actual_images: media.actual_image_count,
      missing: media.missing_count,
      unexpected: media.unexpected_count,
      changed: media.changed_count,
      invalid: media.invalid_count
    } : null,
    limitation: 'Đối chiếu chỉ xác nhận dữ liệu localStorage hiện tại trùng với snapshot trong file backup tại thời điểm kiểm tra. SHA-256 manifest phát hiện thay đổi so với lúc xuất nhưng không phải chữ ký số và không tự xác thực danh tính người tạo file.'
  };
}
