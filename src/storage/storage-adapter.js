/**
 * Explicit storage-engine boundary for the primary app.
 *
 * This module does not open IndexedDB, read browser storage, migrate data,
 * or silently fall back between engines. The caller must inject adapters.
 * The legacy localStorage adapter remains the default until parity gates pass.
 */
export const STORAGE_MODES = Object.freeze({
  LEGACY: 'legacy-localstorage',
  INDEXEDDB: 'indexeddb'
});

function assertAdapter(adapter, mode) {
  if (!adapter || typeof adapter.readSnapshot !== 'function' ||
      typeof adapter.writeSnapshot !== 'function') {
    throw new TypeError('Storage adapter for "' + mode + '" must implement readSnapshot() and writeSnapshot().');
  }
  return adapter;
}

/**
 * Select an already-constructed adapter. Selection is intentionally side-effect free.
 * No implicit fallback is performed if the requested adapter is missing.
 */
export function selectStorageAdapter({ mode = STORAGE_MODES.LEGACY, legacyAdapter, indexedDbAdapter } = {}) {
  if (mode === STORAGE_MODES.LEGACY) return assertAdapter(legacyAdapter, mode);
  if (mode === STORAGE_MODES.INDEXEDDB) return assertAdapter(indexedDbAdapter, mode);
  throw new TypeError('Unsupported storage mode: ' + mode);
}
