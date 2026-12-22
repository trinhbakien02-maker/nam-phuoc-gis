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


/**
 * Read-only inventory of the legacy primary-app localStorage snapshot.
 * Reports shape/counts/size only; never returns record values or mutates keys.
 */
export function inspectLegacyLocalStorageInventory(options = {}) {
  const keys = {
    records: options.recordsKey || 'np27_gis_v12',
    households: options.householdsKey || 'np27_gis_v12_households',
    folders: options.foldersKey || 'np27_gis_v12_folders'
  };
  const report = {
    read_only: true,
    source: 'localStorage',
    project: 'NAM PHUOC 2027',
    generated_at: new Date().toISOString(),
    available: typeof localStorage !== 'undefined',
    entries: {},
    totals: {
      records: 0, households: 0, folders: 0,
      records_with_thumbnail: 0, thumbnail_data_url_characters: 0,
      estimated_bytes: 0
    },
    errors: [],
    warnings: []
  };
  if (!report.available) {
    report.errors.push('Trình duyệt không hỗ trợ localStorage.');
    return report;
  }

  for (const [kind, key] of Object.entries(keys)) {
    try {
      const raw = localStorage.getItem(key);
      const entry = {
        key, present: raw !== null,
        characters: raw === null ? 0 : raw.length,
        estimated_bytes: raw === null ? 0 : new Blob([raw]).size,
        valid_json: null, item_count: 0, error: null
      };
      report.totals.estimated_bytes += entry.estimated_bytes;
      if (raw !== null) {
        try {
          const parsed = JSON.parse(raw);
          entry.valid_json = true;
          if (kind === 'records') {
            if (!Array.isArray(parsed)) throw new TypeError('records phải là một mảng.');
            entry.item_count = parsed.length;
            for (const record of parsed) {
              if (!record || typeof record !== 'object' || Array.isArray(record) ||
                  typeof record.id !== 'string' || !record.id) {
                entry.error = 'Có bản ghi thiếu ID hợp lệ.';
                break;
              }
              if (typeof record.thumb === 'string' && record.thumb.startsWith('data:')) {
                report.totals.records_with_thumbnail += 1;
                report.totals.thumbnail_data_url_characters += record.thumb.length;
              }
            }
          } else if (kind === 'households') {
            if (!Array.isArray(parsed)) throw new TypeError('households phải là một mảng.');
            entry.item_count = parsed.length;
          } else {
            if (!Array.isArray(parsed)) throw new TypeError('folders phải là một mảng.');
            entry.item_count = parsed.length;
          }
        } catch (error) {
          entry.valid_json = false;
          entry.error = error?.message || 'JSON không hợp lệ.';
          report.errors.push(key + ': ' + entry.error);
        }
      }
      report.totals[kind] = entry.item_count;
      report.entries[kind] = entry;
    } catch (error) {
      report.entries[kind] = {
        key, present: null, characters: null, estimated_bytes: null,
        valid_json: null, item_count: null,
        error: error?.message || 'Không thể đọc khóa localStorage.'
      };
      report.errors.push(key + ': không thể đọc khóa localStorage.');
    }
  }

  if (report.totals.records_with_thumbnail > 0) {
    report.warnings.push('Ảnh thu nhỏ đang được lưu dưới dạng data URL bên trong bản ghi localStorage.');
  }
  if (report.totals.estimated_bytes > 4 * 1024 * 1024) {
    report.warnings.push('Dữ liệu localStorage vượt 4 MiB; cần đánh giá dung lượng trước khi di chuyển.');
  }
  report.valid = report.errors.length === 0;
  return report;
}


/**
 * Build a privacy-safe operator report from existing read-only diagnostics.
 * The report contains issue codes and aggregate counts only; it deliberately
 * excludes raw storage values, record/household identifiers and error messages.
 */
export async function createOperatorRecoveryReport(options = {}) {
  const readiness = await inspectStorageReadiness(options);
  const legacy = inspectLegacyLocalStorageInventory(options);
  const issues = [];
  const recommendations = [];

  if (!readiness.local_storage.readable) {
    issues.push({ code: 'LOCAL_STORAGE_UNREADABLE', severity: 'blocked' });
    recommendations.push('Không tiếp tục nhập liệu trên thiết bị này; kiểm tra quyền truy cập và trạng thái trình duyệt.');
  }
  if (!legacy.valid) {
    issues.push({ code: 'LEGACY_SNAPSHOT_INVALID', severity: 'blocked' });
    recommendations.push('Giữ nguyên dữ liệu nguồn; tạo bản sao lưu khả dụng nếu có thể và yêu cầu kỹ thuật viên kiểm tra trước mọi thao tác phục hồi.');
  }
  if (!readiness.indexed_db.openable) {
    issues.push({ code: 'INDEXEDDB_UNAVAILABLE', severity: 'blocked' });
    recommendations.push('Kiểm tra hỗ trợ IndexedDB, chế độ riêng tư và quyền lưu trữ của trình duyệt.');
  }
  if (readiness.quota.warning === 'critical') {
    issues.push({ code: 'ORIGIN_QUOTA_CRITICAL', severity: 'blocked' });
    recommendations.push('Dừng tạo thêm ảnh/dữ liệu lớn; xuất và xác minh backup trước khi cân nhắc giải phóng dung lượng thủ công.');
  } else if (readiness.quota.warning === 'high') {
    issues.push({ code: 'ORIGIN_QUOTA_HIGH', severity: 'review' });
    recommendations.push('Theo dõi dung lượng và thực hiện backup đã xác minh trước đợt khảo sát tiếp theo.');
  } else if (readiness.quota.warning === 'unknown') {
    issues.push({ code: 'ORIGIN_QUOTA_UNKNOWN', severity: 'review' });
    recommendations.push('Quota không đo được; không suy luận rằng thiết bị còn đủ dung lượng. Kiểm tra backup và khả năng phục hồi.');
  }
  if (!readiness.capabilities.secureContext || !readiness.capabilities.webCryptoSha256) {
    issues.push({ code: 'SECURITY_API_LIMITATION', severity: 'review' });
    recommendations.push('Mở ứng dụng trong secure context được hỗ trợ để sử dụng đầy đủ các API bảo mật.');
  }
  if (legacy.totals.records_with_thumbnail > 0) {
    issues.push({ code: 'EMBEDDED_THUMBNAILS_IN_LEGACY_STORE', severity: 'review' });
    recommendations.push('Lưu ý thumbnail đang nằm trong dữ liệu LocalStorage; không di chuyển hoặc xóa nguồn trước khi backup được xác minh.');
  }
  if (legacy.totals.estimated_bytes > 4 * 1024 * 1024) {
    issues.push({ code: 'LEGACY_LOCAL_STORAGE_LARGE', severity: 'review' });
  }

  if (issues.length === 0) {
    issues.push({ code: 'NO_DIAGNOSTIC_BLOCKERS', severity: 'info' });
    recommendations.push('Tiếp tục theo quy trình vận hành; vẫn cần backup đã xác minh và thử phục hồi trước khảo sát.');
  }

  const severityRank = { blocked: 3, review: 2, info: 1 };
  const highest = issues.reduce((current, issue) =>
    severityRank[issue.severity] > severityRank[current] ? issue.severity : current, 'info');
  const status = highest === 'blocked' ? 'blocked' : highest === 'review' ? 'review_required' : 'ready_for_operator_review';

  return {
    report_type: 'NAM_PHUOC_GIS_OPERATOR_RECOVERY',
    report_version: '1.0',
    generated_at: new Date().toISOString(),
    read_only: true,
    privacy: {
      contains_record_ids: false,
      contains_household_ids: false,
      contains_names_or_notes: false,
      contains_coordinates: false,
      contains_image_payloads: false,
      contains_raw_error_messages: false
    },
    status,
    issue_count: issues.length,
    issues,
    inventory: {
      legacy_records: legacy.totals.records,
      legacy_households: legacy.totals.households,
      legacy_folders: legacy.totals.folders,
      records_with_thumbnail: legacy.totals.records_with_thumbnail,
      legacy_estimated_bytes: legacy.totals.estimated_bytes,
      indexeddb_openable: readiness.indexed_db.openable,
      indexeddb_counts: readiness.indexed_db.counts,
      quota_warning: readiness.quota.warning,
      quota_usage_percent: readiness.quota.usage_percent
    },
    recommendations: [...new Set(recommendations)],
    operator_notice: 'Báo cáo chỉ chẩn đoán. Không tự sửa, xóa, di chuyển, đồng bộ hoặc khôi phục dữ liệu.'
  };
}


/** Return a stable, privacy-safe JSON string for operator export. */
export function serializeOperatorRecoveryReport(report) {
  if (!report || report.report_type !== 'NAM_PHUOC_GIS_OPERATOR_RECOVERY' ||
      report.read_only !== true || !Array.isArray(report.issues) ||
      !report.inventory || !Array.isArray(report.recommendations)) {
    throw new TypeError('Báo cáo chẩn đoán không đúng định dạng.');
  }
  const safe = {
    report_type: report.report_type,
    report_version: report.report_version,
    generated_at: report.generated_at,
    read_only: true,
    status: report.status,
    issue_count: report.issue_count,
    issues: report.issues.map(({ code, severity }) => ({ code, severity })),
    inventory: {
      legacy_records: report.inventory.legacy_records,
      legacy_households: report.inventory.legacy_households,
      legacy_folders: report.inventory.legacy_folders,
      records_with_thumbnail: report.inventory.records_with_thumbnail,
      legacy_estimated_bytes: report.inventory.legacy_estimated_bytes,
      indexeddb_openable: report.inventory.indexeddb_openable,
      indexeddb_counts: report.inventory.indexeddb_counts,
      quota_warning: report.inventory.quota_warning,
      quota_usage_percent: report.inventory.quota_usage_percent
    },
    recommendations: report.recommendations.slice(),
    privacy: {
      contains_record_ids: false,
      contains_household_ids: false,
      contains_names_or_notes: false,
      contains_coordinates: false,
      contains_image_payloads: false,
      contains_raw_error_messages: false
    },
    operator_notice: report.operator_notice
  };
  return JSON.stringify(safe, null, 2) + '\n';
}

/** Produce a concise Vietnamese text summary without entity-level data. */
export function formatOperatorRecoverySummary(report) {
  if (!report || report.report_type !== 'NAM_PHUOC_GIS_OPERATOR_RECOVERY') {
    throw new TypeError('Báo cáo chẩn đoán không đúng định dạng.');
  }
  const statusLabels = {
    blocked: 'BỊ CHẶN — cần xử lý trước khi tiếp tục',
    review_required: 'CẦN RÀ SOÁT — chưa xác nhận sẵn sàng',
    ready_for_operator_review: 'KHÔNG CÓ LỖI CHẶN — chờ người vận hành đánh giá'
  };
  const i = report.inventory || {};
  const lines = [
    'NAM PHƯỚC 2027 GIS — BÁO CÁO CHẨN ĐOÁN VẬN HÀNH',
    'Thời điểm: ' + report.generated_at,
    'Trạng thái: ' + (statusLabels[report.status] || 'KHÔNG XÁC ĐỊNH'),
    'Số vấn đề: ' + report.issue_count,
    '',
    'TỔNG QUAN DỮ LIỆU',
    'Bản ghi khảo sát: ' + i.legacy_records,
    'Hồ sơ hộ dân: ' + i.legacy_households,
    'Thư mục: ' + i.legacy_folders,
    'Bản ghi có thumbnail: ' + i.records_with_thumbnail,
    'Dung lượng LocalStorage ước tính (byte): ' + i.legacy_estimated_bytes,
    'IndexedDB truy cập được: ' + (i.indexeddb_openable ? 'Có' : 'Không'),
    'Quota: ' + i.quota_warning,
    'Mức sử dụng quota (%): ' + (i.quota_usage_percent ?? 'Không rõ'),
    '',
    'MÃ VẤN ĐỀ'
  ];
  for (const issue of report.issues || []) lines.push('- ' + issue.code + ' [' + issue.severity + ']');
  lines.push('', 'KHUYẾN NGHỊ');
  for (const recommendation of report.recommendations || []) lines.push('- ' + recommendation);
  lines.push('', report.operator_notice || 'Báo cáo chỉ chẩn đoán; không thay đổi dữ liệu.');
  lines.push('Quyền riêng tư: không bao gồm ID, tên, ghi chú, tọa độ hoặc nội dung ảnh.');
  return lines.join('\n') + '\n';
}
