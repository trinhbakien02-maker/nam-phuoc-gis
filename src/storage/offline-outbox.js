import { openDatabase } from './indexeddb-store.js';

const ALLOWED_ENTITY_TYPES = new Set(['record', 'household', 'folder']);
const ALLOWED_OPERATIONS = new Set(['create', 'update', 'archive', 'restore']);
const ALLOWED_STATES = new Set(['pending', 'failed', 'conflict', 'synced', 'resolved']);

function transactionDone(tx) {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onabort = () => reject(tx.error || new Error('Offline outbox transaction aborted.'));
    tx.onerror = () => reject(tx.error || new Error('Offline outbox transaction failed.'));
  });
}
function requestResult(request) {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error('IndexedDB request failed.'));
  });
}
function validateChange(input) {
  if (!input || typeof input !== 'object') throw new TypeError('Change payload is required.');
  if (!ALLOWED_ENTITY_TYPES.has(input.entity_type)) throw new TypeError('Unsupported entity_type.');
  if (!ALLOWED_OPERATIONS.has(input.operation)) throw new TypeError('Unsupported operation.');
  for (const key of ['idempotency_key', 'entity_id']) {
    if (typeof input[key] !== 'string' || !input[key].trim()) throw new TypeError(key + ' is required.');
  }
  if (!input.payload || typeof input.payload !== 'object' || Array.isArray(input.payload)) {
    throw new TypeError('payload must be an object.');
  }
  if (input.project_id && input.project_id !== 'NAM PHUOC 2027') {
    throw new TypeError('Change belongs to an unsupported project.');
  }
}

export async function enqueueOfflineChange(input) {
  validateChange(input);
  const change = {
    change_id: input.change_id || globalThis.crypto.randomUUID(),
    idempotency_key: input.idempotency_key,
    project_id: 'NAM PHUOC 2027',
    entity_type: input.entity_type,
    entity_id: input.entity_id,
    operation: input.operation,
    payload: input.payload,
    base_revision: input.base_revision ?? null,
    device_id: input.device_id || 'unassigned-device',
    status: 'pending',
    attempts: 0,
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
    last_error: null
  };
  const db = await openDatabase();
  try {
    const tx = db.transaction(['outbox'], 'readwrite');
    const done = transactionDone(tx);
    const store = tx.objectStore('outbox');
    const existing = await requestResult(store.index('idempotency_key').get(change.idempotency_key));
    if (existing) {
      await done;
      return { status: 'duplicate', change: existing };
    }
    store.add(change);
    await done;
    return { status: 'queued', change };
  } finally { db.close(); }
}

export async function listOfflineChanges(options = {}) {
  const db = await openDatabase();
  try {
    const tx = db.transaction(['outbox'], 'readonly');
    const done = transactionDone(tx);
    const rows = await requestResult(tx.objectStore('outbox').getAll());
    await done;
    const filtered = options.status ? rows.filter(row => row.status === options.status) : rows;
    return filtered.sort((a, b) => a.created_at.localeCompare(b.created_at));
  } finally { db.close(); }
}

export async function updateOfflineChangeState(changeId, nextState, details = {}) {
  if (!ALLOWED_STATES.has(nextState)) throw new TypeError('Unsupported outbox state.');
  const db = await openDatabase();
  try {
    const tx = db.transaction(['outbox'], 'readwrite');
    const done = transactionDone(tx);
    const store = tx.objectStore('outbox');
    const current = await requestResult(store.get(changeId));
    if (!current) {
      tx.abort();
      await done.catch(() => {});
      throw new Error('Offline change not found.');
    }
    if (['synced', 'resolved'].includes(current.status) && nextState !== current.status) {
      tx.abort();
      await done.catch(() => {});
      throw new Error('A synced or resolved change is immutable.');
    }
    if (current.status === 'conflict' && nextState === 'pending') {
      tx.abort();
      await done.catch(() => {});
      throw new Error('Resolve the conflict before retrying this change.');
    }
    current.status = nextState;
    current.updated_at = new Date().toISOString();
    if (nextState === 'failed') {
      current.attempts += 1;
      current.last_error = typeof details.error === 'string' ? details.error.slice(0, 1000) : 'Unknown error';
    }
    if (nextState === 'synced') {
      current.synced_at = current.updated_at;
      current.server_revision = details.server_revision ?? null;
      current.last_error = null;
    }
    if (nextState === 'pending') current.last_error = null;
    store.put(current);
    await done;
    return current;
  } finally { db.close(); }
}

export async function getOfflineQueueSummary() {
  const rows = await listOfflineChanges();
  const summary = { total: rows.length, pending: 0, failed: 0, conflict: 0, synced: 0, resolved: 0 };
  for (const row of rows) summary[row.status] = (summary[row.status] || 0) + 1;
  return summary;
}
