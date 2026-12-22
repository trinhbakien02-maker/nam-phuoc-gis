import { compareSnapshots, getSnapshot, openDatabase } from './indexeddb-store.js';

function validateSnapshot(snapshot) {
  if (!snapshot || !Array.isArray(snapshot.records) ||
      !Array.isArray(snapshot.households) || !Array.isArray(snapshot.folders)) {
    throw new TypeError('Snapshot phải có records, households và folders dạng mảng.');
  }
  if (snapshot.records.some(row => !row || typeof row !== 'object' ||
      Array.isArray(row) || typeof row.id !== 'string' || !row.id)) {
    throw new TypeError('Bản ghi khảo sát thiếu id hợp lệ.');
  }
  if (snapshot.households.some(row => !row || typeof row !== 'object' ||
      Array.isArray(row) || typeof row.household_id !== 'string' || !row.household_id)) {
    throw new TypeError('Hồ sơ hộ dân thiếu household_id hợp lệ.');
  }
  if (snapshot.folders.some(name => typeof name !== 'string' || !name.trim())) {
    throw new TypeError('Tên folder không hợp lệ.');
  }
  const unique = (values, key, label) => {
    const ids = values.map(value => value[key]);
    if (new Set(ids).size !== ids.length) throw new TypeError(label + ' bị trùng khóa.');
  };
  unique(snapshot.records, 'id', 'ID bản ghi');
  unique(snapshot.households, 'household_id', 'ID hồ sơ hộ');
  if (new Set(snapshot.folders.map(name => name.trim().toLocaleLowerCase())).size !== snapshot.folders.length) {
    throw new TypeError('Danh sách folder có tên trùng nhau sau chuẩn hóa.');
  }
  return snapshot;
}

function transactionDone(tx) {
  return new Promise((resolve, reject) => {
    tx.oncomplete = resolve;
    tx.onabort = () => reject(tx.error || new Error('IndexedDB transaction aborted.'));
    tx.onerror = () => reject(tx.error || new Error('IndexedDB transaction failed.'));
  });
}

/**
 * IndexedDB snapshot adapter for the existing primary entity stores.
 * Thumbnail data URLs remain embedded in records exactly as supplied.
 * media_assets and outbox are intentionally not read, cleared or rewritten.
 */
export function createIndexedDbSnapshotAdapter() {
  return Object.freeze({
    mode: 'indexeddb',
    async readSnapshot() {
      return getSnapshot();
    },
    async writeSnapshot(input) {
      const snapshot = validateSnapshot(input);
      // Preflight the complete payload before opening a write transaction.
      // IndexedDB uses the structured-clone algorithm; validating the full
      // snapshot first prevents a later DataCloneError from following queued clears.
      try {
        if (typeof structuredClone === 'function') structuredClone(snapshot);
        else {
          snapshot.records.forEach(record => {
            if (record && Object.values(record).some(value => typeof value === 'function')) {
              throw new DOMException('Snapshot contains a non-cloneable value.', 'DataCloneError');
            }
          });
          snapshot.households.forEach(household => {
            if (household && Object.values(household).some(value => typeof value === 'function')) {
              throw new DOMException('Snapshot contains a non-cloneable value.', 'DataCloneError');
            }
          });
        }
      } catch (error) {
        throw error;
      }
      const db = await openDatabase();
      try {
        const tx = db.transaction(['records', 'households', 'folders'], 'readwrite');
        const done = transactionDone(tx);
        const records = tx.objectStore('records');
        const households = tx.objectStore('households');
        const folders = tx.objectStore('folders');
        try {
          records.clear();
          households.clear();
          folders.clear();
          snapshot.records.forEach(record => records.add(record));
          snapshot.households.forEach(household => households.add(household));
          snapshot.folders.forEach(name => folders.add({ name }));
        } catch (error) {
          // A synchronous request error (for example DataCloneError) does not
          // guarantee that the transaction is aborted. Abort explicitly so
          // queued clears/adds roll back as one atomic snapshot replacement.
          try { tx.abort(); } catch {}
          await done.catch(() => {});
          throw error;
        }
        await done;
      } finally {
        db.close();
      }
      const actual = await getSnapshot();
      // IndexedDB getAll() is ordered by primary key, not by the caller's array order.
      // Compare canonical entity identities and content, not incidental array ordering.
      const verification = compareSnapshots(snapshot, actual);
      if (!verification.ok) {
        return { status: 'verification_failed', counts: {
          records: actual.records.length, households: actual.households.length, folders: actual.folders.length
        }};
      }
      return { status: 'saved_verified', counts: {
        records: actual.records.length, households: actual.households.length, folders: actual.folders.length
      }};
    }
  });
}
