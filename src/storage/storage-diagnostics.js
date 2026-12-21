import { getSnapshot, createMediaIntegrityReport, compareMediaManifests } from './indexeddb-store.js';

/**
 * Read-only diagnostics for browser storage and backup readiness.
 * Never writes, clears, migrates or uploads project data.
 */
export async function inspectStorageReadiness(options = {}) {
  const localStorageKeys = options.localStorageKeys || [
    'np27_gis_v12', 'np27_gis_v12_households', 'np27_gis_v12_folders'
  ];
  const result = {
    generated_at: new Date().toISOString(),
    read_only: true,
    capabilities: {
      indexedDB: typeof indexedDB !== 'undefined',
      localStorage: typeof localStorage !== 'undefined',
      storageEstimate: !!globalThis.navigator?.storage?.estimate,
      persistentStorageApi: !!globalThis.navigator?.storage?.persist,
      webCryptoSha256: !!globalThis.crypto?.subtle,
      secureContext: !!globalThis.isSecureContext
    },
    local_storage: { readable: false, keys: [], estimated_bytes: null, error: null },
    indexed_db: { supported: typeof indexedDB !== 'undefined', openable: false, counts: null, error: null },
    quota: { available: false, usage_bytes: null, quota_bytes: null, usage_percent: null, free_bytes: null, warning: 'unknown' },
    backup: { selected: false, valid: null, sha256_manifest: null },
    warnings: []
  };

  if (typeof localStorage !== 'undefined') {
    try {
      let total = 0;
      for (const key of localStorageKeys) {
        const value = localStorage.getItem(key);
        result.local_storage.keys.push({
          key, present: value !== null,
          characters: value === null ? 0 : value.length,
          estimated_bytes: value === null ? 0 : new Blob([value]).size
        });
        if (value !== null) total += new Blob([value]).size;
      }
      result.local_storage.estimated_bytes = total;
      result.local_storage.readable = true;
    } catch (error) {
      result.local_storage.error = error?.message || 'localStorage read failed';
      result.warnings.push('Không đọc được localStorage; có thể bị chặn quyền hoặc vượt quota.');
    }
  } else result.warnings.push('Trình duyệt không hỗ trợ localStorage.');

  if (typeof indexedDB !== 'undefined') {
    try {
      const snapshot = await getSnapshot();
      result.indexed_db.openable = true;
      result.indexed_db.counts = {
        records: snapshot.records.length,
        households: snapshot.households.length,
        folders: snapshot.folders.length
      };
    } catch (error) {
      result.indexed_db.error = error?.message || 'IndexedDB diagnostic failed';
      result.warnings.push('Không thể mở/đọc IndexedDB.');
    }
  } else result.warnings.push('Trình duyệt không hỗ trợ IndexedDB.');

  try {
    if (globalThis.navigator?.storage?.estimate) {
      const estimate = await navigator.storage.estimate();
      const usage = Number.isFinite(estimate.usage) ? estimate.usage : null;
      const quota = Number.isFinite(estimate.quota) ? estimate.quota : null;
      result.quota = {
        available: usage !== null && quota !== null,
        usage_bytes: usage, quota_bytes: quota,
        usage_percent: usage !== null && quota > 0 ? Math.round(usage / quota * 1000) / 10 : null,
        free_bytes: usage !== null && quota !== null ? Math.max(0, quota - usage) : null,
        warning: usage !== null && quota > 0
          ? (usage / quota >= 0.9 ? 'critical' : usage / quota >= 0.75 ? 'high' : 'normal')
          : 'unknown'
      };
      if (result.quota.warning === 'critical') result.warnings.push('Dung lượng origin đã dùng từ 90% quota ước tính.');
      else if (result.quota.warning === 'high') result.warnings.push('Dung lượng origin đã dùng từ 75% quota ước tính.');
    } else result.warnings.push('Không có Storage Estimate API; không thể ước lượng quota.');
  } catch (error) {
    result.quota.error = error?.message || 'Storage estimate failed';
    result.warnings.push('Không đọc được ước lượng dung lượng trình duyệt.');
  }

  if (!result.capabilities.secureContext) result.warnings.push('Không ở secure context; một số API bảo mật có thể không khả dụng.');
  if (!result.capabilities.webCryptoSha256) result.warnings.push('Web Crypto SHA-256 không khả dụng.');
  result.ready_for_fieldwork = result.indexed_db.openable &&
    result.local_storage.readable && result.quota.warning !== 'critical' &&
    result.capabilities.webCryptoSha256 && result.capabilities.secureContext;
  result.readiness_note = result.ready_for_fieldwork
    ? 'Các kiểm tra kỹ thuật cơ bản đạt; vẫn cần backup đã xác minh và thử phục hồi trước khảo sát.'
    : 'Chưa đủ điều kiện kỹ thuật cơ bản; xử lý cảnh báo và kiểm tra lại trước khi khảo sát.';
  return result;
}

/** Validate a selected portable backup without writing to browser storage. */
export async function inspectPortableBackup(envelope) {
  const report = {
    selected: true, valid: false, sha256_manifest: false,
    project: envelope?.project || null, schema: envelope?.schema || null,
    counts: null, media: null, errors: []
  };
  if (!envelope || envelope.project !== 'NAM PHUOC 2027') report.errors.push('Sai mã dự án.');
  if (!['PHOTO-TO-GIS-1.5', 'PHOTO-TO-GIS-1.4'].includes(envelope?.schema)) report.errors.push('Schema backup không được hỗ trợ.');
  try {
    if (!Array.isArray(envelope.records) || !Array.isArray(envelope.households) || !Array.isArray(envelope.folders)) {
      throw new TypeError('Backup phải có records, households và folders dạng mảng.');
    }
    const media = await createMediaIntegrityReport(envelope);
    report.counts = {
      records: envelope.records.length,
      households: envelope.households.length,
      folders: envelope.folders.length
    };
    report.media = media;
    const manifest = envelope.media_manifest;
    if (!manifest?.supported || !manifest?.ok) report.errors.push('Thiếu manifest SHA-256 hợp lệ trong file backup.');
    else {
      const compared = compareMediaManifests(manifest, media);
      report.sha256_manifest = compared.ok;
      if (!compared.ok) report.errors.push('Ảnh trong backup không khớp manifest SHA-256.');
    }
    if (!media.supported || !media.ok) report.errors.push('Không thể đọc/kiểm tra đầy đủ ảnh trong backup.');
  } catch (error) {
    report.errors.push(error?.message || 'Cấu trúc backup không hợp lệ.');
  }
  report.valid = report.errors.length === 0;
  return report;
}
