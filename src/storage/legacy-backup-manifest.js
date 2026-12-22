import {
  compareMediaManifests,
  compareSnapshotIntegrityManifests,
  createMediaIntegrityReport,
  createSnapshotIntegrityManifest
} from './indexeddb-store.js';

const PROJECT = 'NAM PHUOC 2027';
const SCHEMA = 'PHOTO-TO-GIS-1.5';

/**
 * Create an export envelope with integrity manifests generated at export time.
 * The legacy project/schema fields remain compatible with the existing importer;
 * new readers can verify the optional integrity_manifest field.
 */
export async function createLegacyBackupEnvelope(snapshotInput) {
  if (!snapshotInput || !Array.isArray(snapshotInput.records) ||
      !Array.isArray(snapshotInput.households) || !Array.isArray(snapshotInput.folders)) {
    throw new TypeError('Snapshot phải có records, households và folders dạng mảng.');
  }
  const snapshot = {
    records: snapshotInput.records,
    households: snapshotInput.households,
    folders: snapshotInput.folders
  };
  const [snapshotManifest, mediaManifest] = await Promise.all([
    createSnapshotIntegrityManifest(snapshot),
    createMediaIntegrityReport(snapshot)
  ]);
  if (!snapshotManifest.supported || !snapshotManifest.ok) {
    throw new Error('Không thể tạo manifest SHA-256 cho snapshot.');
  }
  if (!mediaManifest.supported || !mediaManifest.ok) {
    throw new Error('Không thể tạo manifest SHA-256 cho thumbnail legacy.');
  }
  return {
    project: PROJECT,
    schema: SCHEMA,
    ...snapshot,
    integrity_manifest: {
      version: 1,
      generated_at: new Date().toISOString(),
      algorithm: 'SHA-256',
      snapshot: snapshotManifest,
      media: mediaManifest
    }
  };
}

/**
 * Verify an exported envelope using its export-time manifests.
 * The report deliberately exposes only aggregate mismatch counts, not IDs,
 * coordinates, notes, raw image data or per-image digest entries.
 */
export async function verifyLegacyBackupEnvelope(envelope) {
  if (!envelope || envelope.project !== PROJECT ||
      ![SCHEMA, 'PHOTO-TO-GIS-1.4'].includes(envelope.schema)) {
    throw new TypeError('File backup không đúng dự án hoặc schema được hỗ trợ.');
  }
  const snapshot = {
    records: envelope.records,
    households: envelope.households,
    folders: envelope.folders
  };
  const manifest = envelope.integrity_manifest;
  if (!manifest || manifest.version !== 1 || manifest.algorithm !== 'SHA-256') {
    return {
      status: 'manifest_missing',
      verified: false,
      manifest_present: false,
      reason: 'Backup không có manifest SHA-256 được tạo lúc xuất file.'
    };
  }

  const [snapshotCheck, actualMedia] = await Promise.all([
    compareSnapshotIntegrityManifests(manifest.snapshot, snapshot),
    createMediaIntegrityReport(snapshot)
  ]);
  const mediaCheck = compareMediaManifests(manifest.media, actualMedia);
  const verified = snapshotCheck.supported && snapshotCheck.ok &&
    actualMedia.supported && actualMedia.ok && mediaCheck.supported && mediaCheck.ok;

  return {
    status: verified ? 'verified' : 'verification_failed',
    verified,
    manifest_present: true,
    manifest_version: manifest.version,
    generated_at: manifest.generated_at || null,
    algorithm: 'SHA-256',
    snapshot: {
      supported: !!snapshotCheck.supported,
      ok: !!snapshotCheck.ok,
      counts_match: snapshotCheck.counts_match ?? false
    },
    media: {
      supported: !!mediaCheck.supported,
      ok: !!mediaCheck.ok,
      expected_image_count: mediaCheck.expected_image_count ?? null,
      actual_image_count: mediaCheck.actual_image_count ?? null,
      missing_count: mediaCheck.missing?.length || 0,
      unexpected_count: mediaCheck.unexpected?.length || 0,
      changed_count: mediaCheck.changed?.length || 0,
      invalid_count: mediaCheck.invalid?.length || 0
    },
    limitation: 'Manifest trong cùng file phát hiện thay đổi so với lúc tạo manifest; không phải chữ ký số. Nếu người khác có thể thay cả dữ liệu và manifest thì cần chữ ký số hoặc lưu manifest độc lập để xác thực nguồn gốc.'
  };
}
