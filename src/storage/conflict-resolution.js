import { openDatabase } from './indexeddb-store.js';

function req(request) {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error('IndexedDB request failed.'));
  });
}
function completed(tx) {
  return new Promise((resolve, reject) => {
    tx.oncomplete = resolve;
    tx.onabort = () => reject(tx.error || new Error('Conflict transaction aborted.'));
    tx.onerror = () => reject(tx.error || new Error('Conflict transaction failed.'));
  });
}
const keyFor = (type, id) => 'local-revision:' + type + ':' + id;
const storeFor = type => type === 'record' ? 'records' : type === 'household' ? 'households' : null;
function validateRemote(remote) {
  if (!remote || !['record', 'household'].includes(remote.entity_type) ||
      !Number.isInteger(remote.server_revision) || remote.server_revision < 0 ||
      !remote.entity || typeof remote.entity !== 'object' || Array.isArray(remote.entity)) {
    throw new TypeError('Remote snapshot must include entity_type, entity and integer server_revision.');
  }
  const id = remote.entity_type === 'record' ? remote.entity.id : remote.entity.household_id;
  if (typeof id !== 'string' || !id.trim()) throw new TypeError('Remote entity identifier is required.');
  if (remote.project_id && remote.project_id !== 'NAM PHUOC 2027') throw new TypeError('Remote project mismatch.');
  return id;
}

/** Preserve both versions and mark an outbox item as conflicted; never overwrite local entity. */
export async function recordRemoteConflict(changeId, remote) {
  const entityId = validateRemote(remote);
  const storeName = storeFor(remote.entity_type);
  const db = await openDatabase();
  try {
    const tx = db.transaction(['outbox', 'meta'], 'readwrite');
    const done = completed(tx);
    const outbox = tx.objectStore('outbox');
    const change = await req(outbox.get(changeId));
    if (!change) { tx.abort(); await done.catch(() => {}); throw new Error('Outbox change not found.'); }
    if (change.entity_type !== remote.entity_type || change.entity_id !== entityId) {
      tx.abort(); await done.catch(() => {}); throw new Error('Remote entity does not match outbox change.');
    }
    if (change.status === 'synced') {
      tx.abort(); await done.catch(() => {}); throw new Error('Synced change cannot become a conflict.');
    }
    const conflictKey = 'conflict:' + changeId;
    const conflict = {
      key: conflictKey,
      change_id: changeId,
      project_id: 'NAM PHUOC 2027',
      entity_type: change.entity_type,
      entity_id: change.entity_id,
      base_revision: change.base_revision,
      local_revision: change.local_revision,
      server_revision: remote.server_revision,
      local_payload: change.payload,
      remote_payload: remote.entity,
      detected_at: new Date().toISOString(),
      status: 'awaiting_human_resolution'
    };
    tx.objectStore('meta').put(conflict);
    change.status = 'conflict';
    change.remote_revision = remote.server_revision;
    change.updated_at = conflict.detected_at;
    change.last_error = 'Server revision differs from local base; human resolution required.';
    outbox.put(change);
    await done;
    return { status: 'conflict_recorded', conflict };
  } finally { db.close(); }
}

/** Resolve only by explicit operator choice. Both snapshots remain in conflict history. */
export async function resolveRemoteConflict({ change_id, strategy, merged_entity = null,
  idempotency_key = null, device_id = 'unassigned-device' }) {
  if (!['keep_local', 'accept_remote', 'manual_merge'].includes(strategy)) {
    throw new TypeError('Resolution strategy must be keep_local, accept_remote or manual_merge.');
  }
  if (strategy === 'manual_merge' && (!merged_entity || typeof merged_entity !== 'object' || Array.isArray(merged_entity))) {
    throw new TypeError('Manual merge requires a complete entity object.');
  }
  if (strategy !== 'manual_merge' && merged_entity !== null) {
    throw new TypeError('merged_entity is only valid for manual_merge.');
  }
  if (strategy !== 'accept_remote' && (typeof idempotency_key !== 'string' || !idempotency_key.trim())) {
    throw new TypeError('A new idempotency_key is required for an outgoing local resolution.');
  }
  const db = await openDatabase();
  try {
    const tx = db.transaction(['records', 'households', 'meta', 'outbox'], 'readwrite');
    const done = completed(tx);
    const meta = tx.objectStore('meta');
    const outbox = tx.objectStore('outbox');
    const change = await req(outbox.get(change_id));
    const conflictKey = 'conflict:' + change_id;
    const conflict = await req(meta.get(conflictKey));
    if (!change || change.status !== 'conflict' || !conflict ||
        conflict.status !== 'awaiting_human_resolution') {
      tx.abort(); await done.catch(() => {}); throw new Error('No unresolved conflict found.');
    }
    const type = conflict.entity_type;
    const id = conflict.entity_id;
    const storeName = storeFor(type);
    const entityStore = tx.objectStore(storeName);
    const chosen = strategy === 'accept_remote' ? conflict.remote_payload :
      strategy === 'keep_local' ? conflict.local_payload : merged_entity;
    const chosenId = type === 'record' ? chosen?.id : chosen?.household_id;
    if (chosenId !== id) {
      tx.abort(); await done.catch(() => {}); throw new Error('Resolved entity identifier cannot change.');
    }
    if (strategy === 'manual_merge' && type === 'household' &&
        chosen.project_id && chosen.project_id !== 'NAM PHUOC 2027') {
      tx.abort(); await done.catch(() => {}); throw new Error('Manual merge project mismatch.');
    }
    const now = new Date().toISOString();
    const resolution = {
      ...conflict,
      status: 'resolved',
      resolution: strategy,
      resolved_at: now,
      resolved_payload: chosen
    };
    meta.put(resolution);
    if (strategy === 'accept_remote') {
      entityStore.put(chosen);
      meta.put({ key: keyFor(type, id), revision: conflict.server_revision, updated_at: now });
      change.status = 'resolved';
      change.resolution = strategy;
      change.resolved_at = now;
      change.updated_at = now;
      outbox.put(change);
      await done;
      return { status: 'resolved_remote', entity: chosen, revision: conflict.server_revision };
    }
    const newRevision = conflict.server_revision + 1;
    const nextId = globalThis.crypto.randomUUID();
    const nextKey = idempotency_key;
    const duplicate = await req(outbox.index('idempotency_key').get(nextKey));
    if (duplicate) {
      tx.abort(); await done.catch(() => {}); throw new Error('Resolution idempotency key already exists.');
    }
    entityStore.put(chosen);
    meta.put({ key: keyFor(type, id), revision: newRevision, updated_at: now });
    change.status = 'resolved';
    change.resolution = strategy;
    change.resolved_at = now;
    change.updated_at = now;
    outbox.put(change);
    const nextChange = {
      change_id: nextId, idempotency_key: nextKey, project_id: 'NAM PHUOC 2027',
      entity_type: type, entity_id: id, operation: 'update',
      payload: chosen, base_revision: conflict.server_revision,
      local_revision: newRevision, device_id, status: 'pending', attempts: 0,
      created_at: now, updated_at: now, last_error: null,
      resolves_change_id: change_id
    };
    outbox.add(nextChange);
    await done;
    return { status: 'resolved_with_new_change', entity: chosen, revision: newRevision, change: nextChange };
  } finally { db.close(); }
}

export async function listUnresolvedConflicts() {
  const db = await openDatabase();
  try {
    const tx = db.transaction(['meta'], 'readonly');
    const done = completed(tx);
    const rows = await req(tx.objectStore('meta').getAll());
    await done;
    return rows.filter(item => typeof item.key === 'string' &&
      item.key.startsWith('conflict:') && item.status === 'awaiting_human_resolution');
  } finally { db.close(); }
}
