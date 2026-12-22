import { getOfflineQueueSummary, listOfflineChanges } from './offline-outbox.js';

const ACTIONABLE_STATES = new Set(['failed', 'conflict']);

function validNow(value) {
  const date = value instanceof Date ? value : new Date(value);
  if (!Number.isFinite(date.getTime())) throw new TypeError('now must be a valid date.');
  return date;
}

/**
 * Return aggregate recovery information without exposing entity IDs, payloads,
 * coordinates, photographs, notes, or error strings.
 */
export async function getOfflineRecoveryStatus(options = {}) {
  const now = validNow(options.now ?? new Date());
  const [summary, rows] = await Promise.all([
    getOfflineQueueSummary(),
    listOfflineChanges()
  ]);
  const actionableCount = summary.failed + summary.conflict;
  const pendingRows = rows.filter(row => row.status === 'pending');
  const oldestPendingAt = pendingRows.length
    ? pendingRows.reduce((oldest, row) =>
      row.created_at < oldest ? row.created_at : oldest, pendingRows[0].created_at)
    : null;
  const oldestPendingAgeMs = oldestPendingAt
    ? Math.max(0, now.getTime() - validNow(oldestPendingAt).getTime())
    : null;
  const lastUpdatedAt = rows.reduce((latest, row) =>
    !latest || row.updated_at > latest ? row.updated_at : latest, null);

  return {
    generated_at: now.toISOString(),
    state: actionableCount ? 'attention_required' : summary.pending ? 'waiting' : 'clear',
    attention_required: actionableCount > 0,
    summary,
    actionable_count: actionableCount,
    oldest_pending_at: oldestPendingAt,
    oldest_pending_age_ms: oldestPendingAgeMs,
    last_updated_at: lastUpdatedAt,
    privacy: {
      aggregate_only: true,
      includes_entity_identifiers: false,
      includes_payloads: false,
      includes_coordinates: false,
      includes_media: false,
      includes_error_details: false
    }
  };
}
