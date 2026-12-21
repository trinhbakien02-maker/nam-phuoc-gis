import { listOfflineChanges, updateOfflineChangeState } from './offline-outbox.js';
import { recordRemoteConflict } from './conflict-resolution.js';

const PROJECT_ID = 'NAM PHUOC 2027';
function validateTransport(transport) {
  if (!transport || typeof transport.pushChange !== 'function') {
    throw new TypeError('A pushChange transport adapter is required.');
  }
}
function validateAck(result, change) {
  if (!result || typeof result !== 'object') throw new TypeError('Transport returned an invalid response.');
  if (result.status === 'conflict') {
    if (!result.remote || result.remote.entity_type !== change.entity_type ||
        !Number.isInteger(result.remote.server_revision) || !result.remote.entity) {
      throw new TypeError('Conflict response must include a valid remote snapshot.');
    }
    return result;
  }
  if (result.status !== 'accepted' || !Number.isInteger(result.server_revision) ||
      result.server_revision < 0) {
    throw new TypeError('Server acknowledgement must include accepted status and server_revision.');
  }
  return result;
}

/**
 * Push a bounded batch through an injected, trusted transport adapter.
 * This module performs no network request and does not provide authentication.
 */
export async function syncPendingChanges({ transport, limit = 20, device_id = 'unassigned-device',
  onProgress = null } = {}) {
  validateTransport(transport);
  if (!Number.isInteger(limit) || limit < 1 || limit > 100) throw new RangeError('limit must be 1..100.');
  const rows = await listOfflineChanges();
  const pending = rows.filter(row => row.project_id === PROJECT_ID && row.status === 'pending')
    .slice(0, limit);
  const report = { selected: pending.length, synced: 0, conflicts: 0, failed: 0, results: [] };
  for (const change of pending) {
    try {
      const response = validateAck(await transport.pushChange({
        project_id: PROJECT_ID,
        change_id: change.change_id,
        idempotency_key: change.idempotency_key,
        device_id: change.device_id || device_id,
        entity_type: change.entity_type,
        entity_id: change.entity_id,
        operation: change.operation,
        base_revision: change.base_revision,
        local_revision: change.local_revision,
        payload: change.payload
      }), change);
      if (response.status === 'conflict') {
        const conflict = await recordRemoteConflict(change.change_id, {
          project_id: PROJECT_ID,
          entity_type: change.entity_type,
          server_revision: response.remote.server_revision,
          entity: response.remote.entity
        });
        report.conflicts++;
        report.results.push({ change_id: change.change_id, status: conflict.status });
      } else {
        const updated = await updateOfflineChangeState(change.change_id, 'synced', {
          server_revision: response.server_revision
        });
        report.synced++;
        report.results.push({ change_id: change.change_id, status: updated.status,
          server_revision: response.server_revision });
      }
    } catch (error) {
      try {
        await updateOfflineChangeState(change.change_id, 'failed', { error: error.message || String(error) });
      } catch (stateError) {
        report.results.push({ change_id: change.change_id, status: 'state_error',
          error: stateError.message || String(stateError) });
        report.failed++;
        if (typeof onProgress === 'function') onProgress({ ...report });
        continue;
      }
      report.failed++;
      report.results.push({ change_id: change.change_id, status: 'failed',
        error: error.message || String(error) });
    }
    if (typeof onProgress === 'function') onProgress({ ...report });
  }
  return report;
}

export async function getSyncReadiness() {
  const rows = await listOfflineChanges();
  return {
    project_id: PROJECT_ID,
    pending: rows.filter(row => row.status === 'pending').length,
    failed: rows.filter(row => row.status === 'failed').length,
    conflict: rows.filter(row => row.status === 'conflict').length,
    synced: rows.filter(row => row.status === 'synced').length,
    resolved: rows.filter(row => row.status === 'resolved').length,
    transport_connected: false,
    note: 'No server transport is configured by this local-only foundation.'
  };
}


/** Explicitly re-queue failed changes; conflicts and synced/resolved items are never retried. */
export async function requeueFailedChanges({ limit = 20 } = {}) {
  if (!Number.isInteger(limit) || limit < 1 || limit > 100) throw new RangeError('limit must be 1..100.');
  const failed = (await listOfflineChanges()).filter(row =>
    row.project_id === PROJECT_ID && row.status === 'failed').slice(0, limit);
  const results = [];
  for (const change of failed) {
    const updated = await updateOfflineChangeState(change.change_id, 'pending');
    results.push({ change_id: change.change_id, status: updated.status,
      idempotency_key: updated.idempotency_key });
  }
  return { selected: failed.length, requeued: results.length, results };
}
