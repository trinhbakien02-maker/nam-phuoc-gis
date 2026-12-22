/**
 * Read-only data acceptance gate for snapshot adapter transfers.
 * It classifies structural issues; it never mutates, repairs or migrates data.
 */
const isObject = value => !!value && typeof value === 'object' && !Array.isArray(value);
const hasPair = value => isObject(value) && Number.isFinite(value.lat) && Number.isFinite(value.lon);

export function inspectSnapshotAcceptance(snapshot) {
  const report = {
    read_only: true,
    accepted: false,
    status: 'blocked',
    counts: { records: 0, households: 0, folders: 0 },
    errors: [],
    warnings: [],
    review_items: [],
    preservation_notes: [
      'Không tự sửa hoặc điền tọa độ GPS.',
      'Không tự tạo hoặc xóa hồ sơ hộ dân để khớp liên kết.',
      'Không loại bỏ trường mở rộng chưa được nhận diện.'
    ]
  };

  if (!isObject(snapshot)) {
    report.errors.push({ code: 'snapshot_missing', message: 'Snapshot không phải object hợp lệ.' });
    return report;
  }
  for (const key of ['records', 'households', 'folders']) {
    if (!Array.isArray(snapshot[key])) {
      report.errors.push({ code: 'collection_invalid', field: key, message: key + ' phải là một mảng.' });
    } else {
      report.counts[key] = snapshot[key].length;
    }
  }
  if (report.errors.length) return report;

  const recordIds = new Set();
  snapshot.records.forEach((record, index) => {
    if (!isObject(record) || typeof record.id !== 'string' || !record.id.trim()) {
      report.errors.push({ code: 'record_id_missing', index, message: 'Bản ghi thiếu ID hợp lệ.' });
      return;
    }
    if (recordIds.has(record.id)) report.errors.push({ code: 'record_id_duplicate', id: record.id, message: 'ID bản ghi bị trùng.' });
    recordIds.add(record.id);

    const gpsCandidates = [record.selectedGps, record.selected_gps, record.exif, record.device];
    const completeGps = (Number.isFinite(record.lat) && Number.isFinite(record.lon)) ||
      gpsCandidates.some(hasPair);
    if (!completeGps) report.review_items.push({
      code: 'gps_incomplete', record_id: record.id,
      message: 'Thiếu cặp tọa độ GPS đầy đủ; cần người vận hành xem xét.'
    });

    if (typeof record.householdId === 'string' && record.householdId.trim()) {
      // Household links are checked after all household IDs have been collected.
    }
    if (record.thumb !== undefined && record.thumb !== null &&
        (typeof record.thumb !== 'string' || !record.thumb.startsWith('data:image/'))) {
      report.review_items.push({
        code: 'thumbnail_format_review', record_id: record.id,
        message: 'Trường thumbnail không có định dạng data:image; cần kiểm tra thủ công.'
      });
    } else if (typeof record.thumb === 'string' && record.thumb.startsWith('data:image/') &&
        !/^data:image\/[a-zA-Z0-9.+-]+;base64,[A-Za-z0-9+/]+={0,2}$/.test(record.thumb)) {
      report.review_items.push({
        code: 'thumbnail_payload_review', record_id: record.id,
        message: 'Thumbnail có thể thiếu hoặc sai payload; cần xác minh ảnh.'
      });
    }
  });

  const householdIds = new Set();
  snapshot.households.forEach((household, index) => {
    if (!isObject(household) || typeof household.household_id !== 'string' || !household.household_id.trim()) {
      report.errors.push({ code: 'household_id_missing', index, message: 'Hồ sơ hộ dân thiếu household_id hợp lệ.' });
      return;
    }
    if (householdIds.has(household.household_id)) {
      report.errors.push({ code: 'household_id_duplicate', id: household.household_id, message: 'household_id bị trùng.' });
    }
    householdIds.add(household.household_id);
  });

  snapshot.records.forEach(record => {
    if (isObject(record) && typeof record.householdId === 'string' && record.householdId.trim() &&
        !householdIds.has(record.householdId)) {
      report.review_items.push({
        code: 'household_link_unresolved', record_id: record.id,
        household_id: record.householdId,
        message: 'Bản ghi tham chiếu hộ dân chưa có trong snapshot; không tự tạo liên kết.'
      });
    }
  });

  const folderKeys = new Set();
  snapshot.folders.forEach((folder, index) => {
    if (typeof folder !== 'string' || !folder.trim()) {
      report.errors.push({ code: 'folder_invalid', index, message: 'Tên folder không hợp lệ.' });
      return;
    }
    const key = folder.trim().toLocaleLowerCase();
    if (folderKeys.has(key)) report.errors.push({
      code: 'folder_duplicate', index, message: 'Tên folder trùng sau chuẩn hóa.'
    });
    folderKeys.add(key);
  });

  if (report.errors.length) {
    report.status = 'blocked';
    report.accepted = false;
  } else if (report.review_items.length) {
    report.status = 'review_required';
    report.accepted = false;
  } else {
    report.status = 'ready_for_operator_confirmation';
    report.accepted = true;
  }
  report.summary = {
    error_count: report.errors.length,
    review_count: report.review_items.length,
    warning_count: report.warnings.length
  };
  return report;
}
