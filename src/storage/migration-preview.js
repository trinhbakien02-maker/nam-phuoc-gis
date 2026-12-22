const LEGACY_KEYS = {
  records: 'np27_gis_v12',
  households: 'np27_gis_v12_households',
  folders: 'np27_gis_v12_folders'
};

function parseArray(storage, key, fallback) {
  const raw = storage.getItem(key);
  if (raw === null) return { value: fallback, present: false, bytes: 0 };
  let value;
  try { value = JSON.parse(raw); }
  catch { throw new Error('Dữ liệu localStorage không phải JSON hợp lệ (' + key + ').'); }
  if (!Array.isArray(value)) throw new Error('Dữ liệu localStorage không đúng cấu trúc mảng (' + key + ').');
  return { value, present: true, bytes: new TextEncoder().encode(raw).byteLength };
}

export function readLegacySnapshot(storage = globalThis.localStorage) {
  if (!storage || typeof storage.getItem !== 'function') {
    throw new Error('Không thể truy cập localStorage trên thiết bị này.');
  }
  const records = parseArray(storage, LEGACY_KEYS.records, []);
  const households = parseArray(storage, LEGACY_KEYS.households, []);
  const folders = parseArray(storage, LEGACY_KEYS.folders, ['Khảo sát chung']);
  const invalidRecords = records.value.filter(record => !record || typeof record !== 'object' ||
    Array.isArray(record) || typeof record.id !== 'string' || !record.id.trim()).length;
  const invalidHouseholds = households.value.filter(household => !household ||
    typeof household !== 'object' || Array.isArray(household) ||
    typeof household.household_id !== 'string' || !household.household_id.trim()).length;
  const invalidFolders = folders.value.filter(folder => typeof folder !== 'string' || !folder.trim()).length;
  const duplicateIds = values => values.length - new Set(values).size;
  const duplicateRecordIds = duplicateIds(records.value.filter(r => r && typeof r.id === 'string').map(r => r.id));
  const duplicateHouseholdIds = duplicateIds(households.value.filter(h => h && typeof h.household_id === 'string').map(h => h.household_id));
  const folderNames = folders.value.filter(f => typeof f === 'string').map(f => f.trim().toLocaleLowerCase());
  const duplicateFolders = duplicateIds(folderNames);
  const thumbnailBytesApprox = records.value.reduce((sum, record) => {
    const thumb = record && record.thumb;
    if (typeof thumb !== 'string' || !thumb.startsWith('data:image/')) return sum;
    const comma = thumb.indexOf(',');
    return sum + (comma >= 0 ? Math.floor((thumb.length - comma - 1) * 3 / 4) : 0);
  }, 0);
  return {
    snapshot: { records: records.value, households: households.value, folders: folders.value },
    source: {
      keys: { ...LEGACY_KEYS },
      present: { records: records.present, households: households.present, folders: folders.present },
      bytes: records.bytes + households.bytes + folders.bytes
    },
    validation: {
      missingRecordsSource: records.present ? 0 : 1,
      invalidRecords, invalidHouseholds, invalidFolders,
      duplicateRecordIds, duplicateHouseholdIds, duplicateFolders
    },
    counts: {
      records: records.value.length,
      households: households.value.length,
      folders: folders.value.length,
      recordsWithGps: records.value.filter(r => Number.isFinite(r?.lat) && Number.isFinite(r?.lon)).length,
      recordsWithThumbnail: records.value.filter(r => typeof r?.thumb === 'string' && r.thumb.startsWith('data:image/')).length,
      thumbnailBytesApprox
    }
  };
}

export async function createMigrationPreview(options = {}) {
  const report = readLegacySnapshot(options.storage || globalThis.localStorage);
  let storageEstimate = null;
  const estimate = options.estimate || globalThis.navigator?.storage?.estimate?.bind(globalThis.navigator.storage);
  if (typeof estimate === 'function') {
    try {
      const result = await estimate();
      storageEstimate = {
        usage: Number.isFinite(result.usage) ? result.usage : null,
        quota: Number.isFinite(result.quota) ? result.quota : null
      };
    } catch {
      storageEstimate = { unavailable: true };
    }
  }
  const issues = Object.values(report.validation).reduce((sum, value) => sum + value, 0);
  return {
    preview_only: true,
    writes_performed: false,
    source_untouched: true,
    project: 'NAM PHUOC 2027',
    schema: 'PHOTO-TO-GIS-1.5',
    ready_for_operator_review: issues === 0,
    ...report,
    storageEstimate
  };
}

// A portable backup envelope. This function only returns data; callers decide where to save it.
export function createBackupEnvelope(preview) {
  if (!preview || preview.preview_only !== true || !preview.snapshot) {
    throw new TypeError('Cần bản xem trước hợp lệ trước khi tạo backup.');
  }
  return {
    project: preview.project,
    schema: preview.schema,
    exported_at: new Date().toISOString(),
    folders: preview.snapshot.folders,
    households: preview.snapshot.households,
    records: preview.snapshot.records
  };
}
