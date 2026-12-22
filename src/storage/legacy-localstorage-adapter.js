/**
 * Adapter for the three legacy primary-app localStorage keys.
 * Storage is injected for testability. No module-level browser access or migration.
 * Writes serialize/validate everything first and attempt rollback if a setItem fails.
 */
export const LEGACY_STORAGE_KEYS = Object.freeze({
  records: 'np27_gis_v12',
  households: 'np27_gis_v12_households',
  folders: 'np27_gis_v12_folders'
});

function parseArray(storage, key, label, fallback) {
  const raw = storage.getItem(key);
  if (raw === null) return fallback;
  let value;
  try { value = JSON.parse(raw); }
  catch { throw new Error('Dữ liệu ' + label + ' không phải JSON hợp lệ; không ghi đè nguồn.'); }
  if (!Array.isArray(value)) throw new TypeError('Dữ liệu ' + label + ' phải là một mảng; không ghi đè nguồn.');
  return value;
}

function validateSnapshot(snapshot) {
  if (!snapshot || !Array.isArray(snapshot.records) ||
      !Array.isArray(snapshot.households) || !Array.isArray(snapshot.folders)) {
    throw new TypeError('Snapshot phải có records, households và folders dạng mảng.');
  }
  for (const record of snapshot.records) {
    if (!record || typeof record !== 'object' || Array.isArray(record) ||
        typeof record.id !== 'string' || !record.id) {
      throw new TypeError('Bản ghi khảo sát thiếu id hợp lệ.');
    }
  }
  for (const household of snapshot.households) {
    if (!household || typeof household !== 'object' || Array.isArray(household) ||
        typeof household.household_id !== 'string' || !household.household_id) {
      throw new TypeError('Hồ sơ hộ dân thiếu household_id hợp lệ.');
    }
  }
  if (snapshot.folders.some(folder => typeof folder !== 'string' || !folder.trim())) {
    throw new TypeError('Tên folder không hợp lệ.');
  }
  const assertUnique = (values, key, label) => {
    const ids = values.map(value => value[key]);
    if (new Set(ids).size !== ids.length) throw new TypeError(label + ' bị trùng khóa.');
  };
  assertUnique(snapshot.records, 'id', 'ID bản ghi');
  assertUnique(snapshot.households, 'household_id', 'ID hồ sơ hộ');
  if (new Set(snapshot.folders.map(folder => folder.trim().toLocaleLowerCase())).size !== snapshot.folders.length) {
    throw new TypeError('Danh sách folder có tên trùng nhau sau chuẩn hóa.');
  }
  return {
    records: snapshot.records,
    households: snapshot.households,
    folders: snapshot.folders
  };
}

export function createLegacyLocalStorageAdapter(storage) {
  if (!storage || typeof storage.getItem !== 'function' ||
      typeof storage.setItem !== 'function' || typeof storage.removeItem !== 'function') {
    throw new TypeError('Cần cung cấp Storage-compatible object.');
  }

  return Object.freeze({
    mode: 'legacy-localstorage',
    readSnapshot() {
      return validateSnapshot({
        records: parseArray(storage, LEGACY_STORAGE_KEYS.records, 'records', []),
        households: parseArray(storage, LEGACY_STORAGE_KEYS.households, 'households', []),
        folders: parseArray(storage, LEGACY_STORAGE_KEYS.folders, 'folders', ['Khảo sát chung'])
      });
    },
    writeSnapshot(input) {
      const snapshot = validateSnapshot(input);
      // Complete serialization before the first write.
      const next = {
        [LEGACY_STORAGE_KEYS.records]: JSON.stringify(snapshot.records),
        [LEGACY_STORAGE_KEYS.households]: JSON.stringify(snapshot.households),
        [LEGACY_STORAGE_KEYS.folders]: JSON.stringify(snapshot.folders)
      };
      const previous = {};
      for (const key of Object.keys(next)) previous[key] = storage.getItem(key);
      const written = [];
      try {
        for (const [key, value] of Object.entries(next)) {
          storage.setItem(key, value);
          written.push(key);
        }
      } catch (error) {
        let rollbackError = null;
        for (const key of written.reverse()) {
          try {
            if (previous[key] === null) storage.removeItem(key);
            else storage.setItem(key, previous[key]);
          } catch (rollbackFailure) { rollbackError = rollbackFailure; }
        }
        if (rollbackError) {
          const failure = new Error('Ghi localStorage thất bại và rollback không hoàn tất; cần kiểm tra backup.');
          failure.cause = error;
          failure.rollbackError = rollbackError;
          throw failure;
        }
        throw error;
      }
      return { status: 'saved', counts: {
        records: snapshot.records.length,
        households: snapshot.households.length,
        folders: snapshot.folders.length
      }};
    }
  });
}
