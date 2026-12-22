import { openDatabase } from './indexeddb-store.js';

function done(tx) {
  return new Promise((resolve, reject) => {
    tx.oncomplete = resolve;
    tx.onabort = () => reject(tx.error || new Error('Local-first transaction aborted.'));
    tx.onerror = () => reject(tx.error || new Error('Local-first transaction failed.'));
  });
}
function request(request) {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error('IndexedDB request failed.'));
  });
}
function validEntity(type, entity) {
  if (!entity || typeof entity !== 'object' || Array.isArray(entity)) throw new TypeError('Entity must be an object.');
  const id = type === 'record' ? entity.id : entity.household_id;
  if (typeof id !== 'string' || !id.trim()) throw new TypeError('Entity identifier is required.');
  if (entity.project_id && entity.project_id !== 'NAM PHUOC 2027') {
    throw new TypeError('Entity belongs to another project.');
  }
  return id;
}

/**
 * Atomically persist an entity and its local outbox change.
 * This module is deliberately opt-in and is not wired into the legacy app UI yet.
 */
export async function saveLocalEntity({ entity_type, entity, operation = 'update',
  idempotency_key, device_id = 'unassigned-device', expected_revision = null }) {
  if (!['record', 'household'].includes(entity_type)) throw new TypeError('Unsupported local entity type.');
  if (!['create', 'update', 'archive', 'restore'].includes(operation)) throw new TypeError('Unsupported operation.');
  if (typeof idempotency_key !== 'string' || !idempotency_key.trim()) throw new TypeError('idempotency_key is required.');
  const entityId = validEntity(entity_type, entity);
  const storeName = entity_type === 'record' ? 'records' : 'households';
  const keyName = entity_type === 'record' ? 'id' : 'household_id';
  const revisionKey = 'local-revision:' + entity_type + ':' + entityId;
  const changeId = globalThis.crypto.randomUUID();
  const now = new Date().toISOString();
  const db = await openDatabase();
  try {
    const tx = db.transaction([storeName, 'meta', 'outbox'], 'readwrite');
    const completion = done(tx);
    const entities = tx.objectStore(storeName);
    const meta = tx.objectStore('meta');
    const outbox = tx.objectStore('outbox');
    const existingIdempotency = await request(outbox.index('idempotency_key').get(idempotency_key));
    if (existingIdempotency) {
      await completion;
      return { status: 'duplicate', change: existingIdempotency };
    }
    const [existing, revisionMeta] = await Promise.all([
      request(entities.get(entityId)),
      request(meta.get(revisionKey))
    ]);
    const currentRevision = revisionMeta?.revision || 0;
    if (operation === 'create' && existing) {
      tx.abort();
      await completion.catch(() => {});
      return { status: 'already_exists', entity_id: entityId, current_revision: currentRevision };
    }
    if (operation !== 'create' && !existing) {
      tx.abort();
      await completion.catch(() => {});
      return { status: 'not_found', entity_id: entityId, current_revision: currentRevision };
    }
    if (expected_revision !== null && expected_revision !== currentRevision) {
      tx.abort();
      await completion.catch(() => {});
      return { status: 'conflict', current_revision: currentRevision, expected_revision };
    }
    const nextRevision = currentRevision + 1;
    const savedEntity = { ...entity };
    entities.put(savedEntity);
    meta.put({ key: revisionKey, revision: nextRevision, updated_at: now, last_change_id: changeId, idempotency_key });
    const change = {
      change_id: changeId,
      idempotency_key,
      project_id: 'NAM PHUOC 2027',
      entity_type,
      entity_id: entityId,
      operation,
      payload: savedEntity,
      base_revision: currentRevision,
      local_revision: nextRevision,
      device_id,
      status: 'pending',
      attempts: 0,
      created_at: now,
      updated_at: now,
      last_error: null
    };
    outbox.add(change);
    await completion;
    return { status: existing ? 'updated' : 'created', entity: savedEntity, revision: nextRevision, change };
  } catch (error) {
    try { db.close(); } catch {}
    throw error;
  } finally { db.close(); }
}

export async function readLocalEntity(entity_type, entity_id) {
  if (!['record', 'household'].includes(entity_type)) throw new TypeError('Unsupported local entity type.');
  const storeName = entity_type === 'record' ? 'records' : 'households';
  const revisionKey = 'local-revision:' + entity_type + ':' + entity_id;
  const db = await openDatabase();
  try {
    const tx = db.transaction([storeName, 'meta'], 'readonly');
    const completion = done(tx);
    const [entity, revisionMeta] = await Promise.all([
      request(tx.objectStore(storeName).get(entity_id)),
      request(tx.objectStore('meta').get(revisionKey))
    ]);
    await completion;
    return entity ? { entity, revision: revisionMeta?.revision || 0 } : null;
  } finally { db.close(); }
}
