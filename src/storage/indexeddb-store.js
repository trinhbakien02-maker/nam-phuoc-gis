const DB_NAME = 'nam-phuoc-2027-gis';
const DB_VERSION = 1;
const STORE_NAMES = ['records', 'households', 'folders', 'meta'];

function requestResult(request) {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error('IndexedDB request failed'));
  });
}

function transactionDone(transaction) {
  return new Promise((resolve, reject) => {
    transaction.oncomplete = () => resolve();
    transaction.onabort = () => reject(transaction.error || new Error('IndexedDB transaction aborted'));
    transaction.onerror = () => reject(transaction.error || new Error('IndexedDB transaction failed'));
  });
}

export function openDatabase() {
  return new Promise((resolve, reject) => {
    if (!globalThis.indexedDB) {
      reject(new Error('Trình duyệt không hỗ trợ IndexedDB.'));
      return;
    }
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains('records')) db.createObjectStore('records', { keyPath: 'id' });
      if (!db.objectStoreNames.contains('households')) db.createObjectStore('households', { keyPath: 'household_id' });
      if (!db.objectStoreNames.contains('folders')) db.createObjectStore('folders', { keyPath: 'name' });
      if (!db.objectStoreNames.contains('meta')) db.createObjectStore('meta', { keyPath: 'key' });
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error('Không thể mở cơ sở dữ liệu.'));
    request.onblocked = () => reject(new Error('Cập nhật IndexedDB đang bị chặn bởi tab khác.'));
  });
}

function normalizeSnapshot(snapshot) {
  if (!snapshot || !Array.isArray(snapshot.records) || !Array.isArray(snapshot.households) || !Array.isArray(snapshot.folders)) {
    throw new TypeError('Snapshot phải có records, households và folders dạng mảng.');
  }
  if (snapshot.records.some(r => !r || typeof r.id !== 'string' || !r.id)) {
    throw new TypeError('Bản ghi khảo sát thiếu id hợp lệ.');
  }
  if (snapshot.households.some(h => !h || typeof h.household_id !== 'string' || !h.household_id)) {
    throw new TypeError('Hồ sơ hộ dân thiếu household_id hợp lệ.');
  }
  if (snapshot.folders.some(f => typeof f !== 'string' || !f.trim())) {
    throw new TypeError('Tên folder không hợp lệ.');
  }
  const assertUnique = (values, key, label) => {
    const seen = new Set();
    for (const value of values) {
      if (seen.has(value[key])) throw new TypeError(label + ' bị trùng khóa: ' + value[key]);
      seen.add(value[key]);
    }
  };
  assertUnique(snapshot.records, 'id', 'ID bản ghi');
  assertUnique(snapshot.households, 'household_id', 'ID hồ sơ hộ');
  const folders = snapshot.folders.map(f => f.trim());
  if (new Set(folders).size !== folders.length) throw new TypeError('Danh sách folder có tên trùng nhau sau chuẩn hóa.');
  return { records: snapshot.records, households: snapshot.households, folders };
}

// Canonical JSON makes object-property order irrelevant while preserving array order and values.
function canonicalize(value) {
  if (Array.isArray(value)) return value.map(canonicalize);
  if (value && typeof value === 'object') {
    return Object.keys(value).sort().reduce((out, key) => {
      out[key] = canonicalize(value[key]);
      return out;
    }, {});
  }
  return value;
}

function canonicalSnapshot(snapshot) {
  return JSON.stringify(canonicalize({
    records: [...snapshot.records].sort((a, b) => a.id.localeCompare(b.id)),
    households: [...snapshot.households].sort((a, b) => a.household_id.localeCompare(b.household_id)),
    folders: [...snapshot.folders].sort()
  }));
}

// Two independent 32-bit FNV-1a streams provide a compact integrity fingerprint.
// This detects accidental content changes; it is not a cryptographic signature.
function fingerprint(snapshot) {
  const source = canonicalSnapshot(snapshot);
  let a = 2166136261;
  let b = 2246822519;
  for (let i = 0; i < source.length; i++) {
    const code = source.charCodeAt(i);
    a = Math.imul(a ^ code, 16777619);
    b = Math.imul(b ^ code, 3266489917);
  }
  return (a >>> 0).toString(16).padStart(8, '0') + (b >>> 0).toString(16).padStart(8, '0');
}

export async function getSnapshot() {
  const db = await openDatabase();
  try {
    const tx = db.transaction(STORE_NAMES, 'readonly');
    const done = transactionDone(tx);
    const [records, households, folders] = await Promise.all([
      requestResult(tx.objectStore('records').getAll()),
      requestResult(tx.objectStore('households').getAll()),
      requestResult(tx.objectStore('folders').getAll())
    ]);
    await done;
    return { records, households, folders: folders.map(f => f.name) };
  } finally {
    db.close();
  }
}

export async function migrateLegacySnapshot(input) {
  const snapshot = normalizeSnapshot(input);
  const sourceFingerprint = fingerprint(snapshot);
  const db = await openDatabase();
  try {
    const check = db.transaction(STORE_NAMES, 'readonly');
    const checkDone = transactionDone(check);
    const [recordCount, householdCount, folderCount, marker] = await Promise.all([
      requestResult(check.objectStore('records').count()),
      requestResult(check.objectStore('households').count()),
      requestResult(check.objectStore('folders').count()),
      requestResult(check.objectStore('meta').get('legacy-localstorage-migration'))
    ]);
    await checkDone;

    if (marker) {
      return marker.fingerprint === sourceFingerprint
        ? { status: 'already_migrated', fingerprint: sourceFingerprint }
        : { status: 'conflict', reason: 'Nguồn dữ liệu khác với lần chuyển đổi đã ghi nhận.' };
    }
    if (recordCount + householdCount + folderCount > 0) {
      return { status: 'conflict', reason: 'IndexedDB đích đã có dữ liệu; không ghi đè.' };
    }

    const tx = db.transaction(STORE_NAMES, 'readwrite');
    const writeDone = transactionDone(tx);
    const recordsStore = tx.objectStore('records');
    const householdsStore = tx.objectStore('households');
    const foldersStore = tx.objectStore('folders');
    snapshot.records.forEach(record => recordsStore.add(record));
    snapshot.households.forEach(household => householdsStore.add(household));
    snapshot.folders.forEach(name => foldersStore.add({ name }));
    tx.objectStore('meta').add({
      key: 'legacy-localstorage-migration',
      fingerprint: sourceFingerprint,
      migrated_at: new Date().toISOString(),
      record_count: snapshot.records.length,
      household_count: snapshot.households.length,
      folder_count: snapshot.folders.length,
      mode: 'copy-only'
    });
    await writeDone;
    return { status: 'copied', fingerprint: sourceFingerprint };
  } finally {
    db.close();
  }
}

function keyed(values, key) {
  return new Map(values.map(value => [value[key], value]));
}

function compareEntities(expected, actual, key) {
  const left = keyed(expected, key);
  const right = keyed(actual, key);
  const missing = [...left.keys()].filter(id => !right.has(id));
  const unexpected = [...right.keys()].filter(id => !left.has(id));
  const changed = [...left.keys()].filter(id => right.has(id) &&
    JSON.stringify(canonicalize(left.get(id))) !== JSON.stringify(canonicalize(right.get(id))));
  return { ok: !missing.length && !unexpected.length && !changed.length, missing, unexpected, changed };
}

export async function verifySnapshot(input) {
  const expected = normalizeSnapshot(input);
  const actual = await getSnapshot();
  const records = compareEntities(expected.records, actual.records, 'id');
  const households = compareEntities(expected.households, actual.households, 'household_id');
  const folders = compareEntities(
    expected.folders.map(name => ({ name })),
    actual.folders.map(name => ({ name })),
    'name'
  );
  const expectedFingerprint = fingerprint(expected);
  const actualFingerprint = fingerprint(actual);
  return {
    ok: records.ok && households.ok && folders.ok && expectedFingerprint === actualFingerprint,
    records,
    households,
    folders,
    expected_fingerprint: expectedFingerprint,
    actual_fingerprint: actualFingerprint,
    record_count_expected: expected.records.length,
    record_count_actual: actual.records.length,
    household_count_expected: expected.households.length,
    household_count_actual: actual.households.length,
    folder_count_expected: expected.folders.length,
    folder_count_actual: actual.folders.length
  };
}
