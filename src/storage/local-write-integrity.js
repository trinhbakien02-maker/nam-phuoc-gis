import { openDatabase } from './indexeddb-store.js';

function transactionDone(tx) {
  return new Promise((resolve, reject) => {
    tx.oncomplete = resolve;
    tx.onabort = () => reject(tx.error || new Error('Integrity audit transaction aborted.'));
    tx.onerror = () => reject(tx.error || new Error('Integrity audit transaction failed.'));
  });
}
function requestResult(request) {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error('IndexedDB request failed.'));
  });
}

/**
 * Read-only consistency audit for local-first commits.
 * Reports aggregate mismatch counts only; never returns entity or change IDs.
 */
export async function inspectLocalWriteIntegrity() {
  const db = await openDatabase();
  try {
    const tx = db.transaction(['records', 'households', 'meta', 'outbox'], 'readonly');
    const done = transactionDone(tx);
    const [records, households, metadata, changes] = await Promise.all([
      requestResult(tx.objectStore('records').getAll()),
      requestResult(tx.objectStore('households').getAll()),
      requestResult(tx.objectStore('meta').getAll()),
      requestResult(tx.objectStore('outbox').getAll())
    ]);
    await done;

    const recordIds = new Set(records.map(item => item.id));
    const householdIds = new Set(households.map(item => item.household_id));
    const changeById = new Map(changes.map(item => [item.change_id, item]));
    const revisions = metadata.filter(item =>
      typeof item.key === 'string' &&
      item.key.startsWith('local-revision:') &&
      typeof item.last_change_id === 'string'
    );

    let missingEntityCount = 0;
    let missingOutboxCount = 0;
    let revisionMismatchCount = 0;
    for (const revision of revisions) {
      const identity = revision.key.slice('local-revision:'.length);
      const separator = identity.indexOf(':');
      const entityType = separator < 0 ? '' : identity.slice(0, separator);
      const entityId = separator < 0 ? '' : identity.slice(separator + 1);
      const exists = entityType === 'record'
        ? recordIds.has(entityId)
        : entityType === 'household' ? householdIds.has(entityId) : false;
      if (!exists) missingEntityCount += 1;
      const change = changeById.get(revision.last_change_id);
      if (!change) {
        missingOutboxCount += 1;
        continue;
      }
      if (change.entity_type !== entityType ||
          change.entity_id !== entityId ||
          change.local_revision !== revision.revision ||
          change.idempotency_key !== revision.idempotency_key) {
        revisionMismatchCount += 1;
      }
    }

    const checkedCount = revisions.length;
    const mismatchCount = missingEntityCount + missingOutboxCount + revisionMismatchCount;
    return {
      checked_count: checkedCount,
      consistent_count: Math.max(0, checkedCount - mismatchCount),
      missing_entity_count: missingEntityCount,
      missing_outbox_count: missingOutboxCount,
      revision_mismatch_count: revisionMismatchCount,
      ok: mismatchCount === 0,
      read_only: true,
      privacy: {
        aggregate_only: true,
        includes_entity_identifiers: false,
        includes_change_identifiers: false,
        includes_payloads: false,
        includes_coordinates: false,
        includes_media: false
      }
    };
  } finally {
    db.close();
  }
}
