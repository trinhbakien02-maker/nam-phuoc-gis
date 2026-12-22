import { getOfflineQueueSummary } from './offline-outbox.js';
import { inspectLocalWriteIntegrity } from './local-write-integrity.js';
import { createMediaLifecycleRecoveryPlan } from './media-assets.js';
import { inspectProjectedStorage } from './storage-capacity-guard.js';

/**
 * Read-only recovery readiness snapshot for the opt-in IndexedDB prototype.
 * The caller must pass the survey snapshot it wants compared with stored media.
 * No backup is considered verified unless a future, explicit backup-verification
 * workflow supplies evidence; browser quota estimates are not backup evidence.
 */
export async function createRecoveryReadinessReport({ records = [] } = {}) {
  if (!Array.isArray(records)) throw new TypeError('records must be an array.');

  const checks = await Promise.allSettled([
    getOfflineQueueSummary(),
    inspectLocalWriteIntegrity(),
    createMediaLifecycleRecoveryPlan(records),
    inspectProjectedStorage()
  ]);

  const [queueResult, writeResult, mediaResult, storageResult] = checks;
  const queue = queueResult.status === 'fulfilled' ? queueResult.value : null;
  const writes = writeResult.status === 'fulfilled' ? writeResult.value : null;
  const media = mediaResult.status === 'fulfilled' ? mediaResult.value : null;
  const storage = storageResult.status === 'fulfilled' ? storageResult.value : null;

  const unavailable = checks.filter(result => result.status === 'rejected').length;
  const blockers = [];
  const watch = [];

  if (unavailable) blockers.push({
    code: 'AUDIT_COMPONENT_UNAVAILABLE',
    count: unavailable,
    message: 'Một hoặc nhiều phép kiểm tra không chạy được; không thể xác nhận mức sẵn sàng.'
  });
  if (writes && !writes.ok) blockers.push({
    code: 'LOCAL_WRITE_INTEGRITY_FAILURE',
    count: writes.missing_entity_count + writes.missing_outbox_count + writes.revision_mismatch_count,
    message: 'Có sai lệch liên kết giữa entity, revision và outbox; cần rà soát trước khôi phục.'
  });
  if (media?.recovery_required) blockers.push({
    code: 'MEDIA_RECOVERY_REVIEW_REQUIRED',
    count: media.actions.reduce((sum, action) => sum + action.count, 0),
    message: 'Có ảnh cần đối chiếu hoặc xác minh; giữ nguyên dữ liệu nguồn.'
  });
  if (queue && (queue.failed || queue.conflict)) blockers.push({
    code: 'OUTBOX_REQUIRES_ATTENTION',
    count: queue.failed + queue.conflict,
    message: 'Có thay đổi lỗi hoặc xung đột chưa xử lý.'
  });
  if (queue?.pending) watch.push({
    code: 'OUTBOX_PENDING',
    count: queue.pending,
    message: 'Có thay đổi đang chờ; chưa có bằng chứng đồng bộ máy chủ.'
  });
  if (storage?.warning === 'critical') blockers.push({
    code: 'LOCAL_STORAGE_CAPACITY_CRITICAL',
    count: 1,
    message: 'Ước tính dung lượng trình duyệt ở ngưỡng rủi ro hoặc không đủ phần dự trữ.'
  });
  else if (!storage?.estimated || storage.warning === 'high') watch.push({
    code: 'LOCAL_STORAGE_CAPACITY_UNCERTAIN',
    count: 1,
    message: 'Ước tính dung lượng chưa đủ tin cậy hoặc đang ở mức cao.'
  });

  // No connected backup registry or verified backup receipt exists in this
  // prototype. Never infer backup readiness from local data or quota estimates.
  watch.push({
    code: 'BACKUP_NOT_VERIFIED',
    count: 1,
    message: 'Chưa có bằng chứng backup độc lập được xác minh trong ứng dụng.'
  });

  const status = unavailable || blockers.length ? 'attention_required'
    : watch.length ? 'review_required' : 'ready_for_review';

  return {
    generated_at: new Date().toISOString(),
    status,
    read_only: true,
    privacy_safe: true,
    automatic_repair_performed: false,
    deletion_performed: false,
    scope: 'indexeddb_prototype_only',
    primary_app_storage_cutover: false,
    backup_verified: false,
    summary: {
      blocker_count: blockers.length,
      watch_count: watch.length,
      audit_component_failure_count: unavailable
    },
    checks: {
      outbox: queue,
      local_write_integrity: writes ? {
        ok: writes.ok,
        checked_count: writes.checked_count,
        consistent_count: writes.consistent_count,
        missing_entity_count: writes.missing_entity_count,
        missing_outbox_count: writes.missing_outbox_count,
        revision_mismatch_count: writes.revision_mismatch_count
      } : { available: false },
      media_recovery: media ? {
        recovery_required: media.recovery_required,
        record_count: media.record_count,
        asset_count: media.asset_count,
        healthy_asset_count: media.healthy_asset_count,
        unlinked_asset_count: media.unlinked_asset_count,
        legacy_image_without_asset_count: media.legacy_image_without_asset_count,
        integrity_failure_count: media.integrity_failure_count,
        invalid_asset_count: media.invalid_asset_count
      } : { available: false },
      browser_storage_estimate: storage ? {
        supported: storage.supported,
        estimated: storage.estimated,
        warning: storage.warning,
        usage_bytes: storage.usage_bytes,
        quota_bytes: storage.quota_bytes,
        reserve_bytes: storage.reserve_bytes
      } : { available: false },
      backup: { verified: false, evidence_available: false }
    },
    blockers,
    watch
  };
}
