import { STORAGE_MODES, selectStorageAdapter } from './storage-adapter.js';

function canonicalValue(value) {
  if (Array.isArray(value)) return value.map(canonicalValue);
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.keys(value).sort().map(key => [key, canonicalValue(value[key])]));
  }
  return value;
}

function canonicalSnapshot(snapshot) {
  if (!snapshot || !Array.isArray(snapshot.records) ||
      !Array.isArray(snapshot.households) || !Array.isArray(snapshot.folders)) {
    throw new TypeError('Snapshot phải có records, households và folders dạng mảng.');
  }
  const records = snapshot.records.map(canonicalValue).sort((a, b) => String(a.id).localeCompare(String(b.id)));
  const households = snapshot.households.map(canonicalValue)
    .sort((a, b) => String(a.household_id).localeCompare(String(b.household_id)));
  const folders = snapshot.folders.map(canonicalValue).sort((a, b) => String(a).localeCompare(String(b)));
  return JSON.stringify({ records, households, folders });
}

function counts(snapshot) {
  return {
    records: snapshot.records.length,
    households: snapshot.households.length,
    folders: snapshot.folders.length
  };
}

/**
 * Primary-app storage bridge.
 * Default mode remains legacy localStorage. IndexedDB must be explicitly selected.
 * The bridge never copies, merges, dual-writes or deletes between storage engines.
 */
export function createPrimaryAppStorageBridge({
  mode = STORAGE_MODES.LEGACY,
  legacyAdapter,
  indexedDbAdapter
} = {}) {
  const selected = selectStorageAdapter({ mode, legacyAdapter, indexedDbAdapter });
  return Object.freeze({
    mode: selected.mode || mode,
    readSnapshot: () => selected.readSnapshot(),
    writeSnapshot: snapshot => selected.writeSnapshot(snapshot)
  });
}

/**
 * Read-only parity inspection. Reads each adapter independently and returns
 * aggregate counts and an equality flag; it never includes entity contents.
 */
export async function inspectPrimaryAppStorageParity({ legacyAdapter, indexedDbAdapter } = {}) {
  if (!legacyAdapter || !indexedDbAdapter) {
    throw new TypeError('Cần cung cấp cả legacyAdapter và indexedDbAdapter để đối chiếu.');
  }
  const [legacyResult, indexedDbResult] = await Promise.allSettled([
    legacyAdapter.readSnapshot(),
    indexedDbAdapter.readSnapshot()
  ]);
  const report = {
    read_only: true,
    writes_performed: false,
    migration_performed: false,
    legacy: { readable: legacyResult.status === 'fulfilled', counts: null },
    indexeddb: { readable: indexedDbResult.status === 'fulfilled', counts: null },
    equal: null
  };
  if (legacyResult.status === 'fulfilled') {
    report.legacy.counts = counts(legacyResult.value);
  }
  if (indexedDbResult.status === 'fulfilled') {
    report.indexeddb.counts = counts(indexedDbResult.value);
  }
  if (legacyResult.status === 'fulfilled' && indexedDbResult.status === 'fulfilled') {
    report.equal = canonicalSnapshot(legacyResult.value) === canonicalSnapshot(indexedDbResult.value);
  }
  return report;
}
