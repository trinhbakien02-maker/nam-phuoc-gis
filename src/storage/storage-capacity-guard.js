/**
 * Advisory storage-capacity guard. Estimates are browser-controlled and never
 * guarantee that a subsequent IndexedDB write will succeed.
 */
export class StorageCapacityError extends Error {
  constructor(message, details = {}) {
    super(message);
    this.name = 'StorageCapacityError';
    this.code = 'STORAGE_CAPACITY_INSUFFICIENT';
    this.details = details;
  }
}

export function isQuotaExceededError(error) {
  return error?.name === 'QuotaExceededError' || error?.code === 22 ||
    error?.code === 1014 || /quota.*exceed|storage.*full/i.test(error?.message || '');
}

export async function inspectProjectedStorage({ additionalBytes = 0, reserveBytes = 5 * 1024 * 1024 } = {}) {
  if (!Number.isSafeInteger(additionalBytes) || additionalBytes < 0 ||
      !Number.isSafeInteger(reserveBytes) || reserveBytes < 0) {
    throw new TypeError('Storage byte estimates must be non-negative safe integers.');
  }
  if (!globalThis.navigator?.storage?.estimate) {
    return {
      supported: false, estimated: false, allowed: true, warning: 'unknown',
      usage_bytes: null, quota_bytes: null, projected_bytes: null,
      additional_bytes: additionalBytes, reserve_bytes: reserveBytes,
      reason: 'Storage Estimate API is unavailable; write may still fail.'
    };
  }
  const estimate = await navigator.storage.estimate();
  const usage = Number.isFinite(estimate.usage) ? estimate.usage : null;
  const quota = Number.isFinite(estimate.quota) ? estimate.quota : null;
  if (usage === null || quota === null || quota <= 0) {
    return {
      supported: true, estimated: false, allowed: true, warning: 'unknown',
      usage_bytes: usage, quota_bytes: quota, projected_bytes: null,
      additional_bytes: additionalBytes, reserve_bytes: reserveBytes,
      reason: 'Browser did not provide a usable quota estimate.'
    };
  }
  const projected = usage + additionalBytes;
  const allowed = projected + reserveBytes <= quota;
  const ratio = projected / quota;
  return {
    supported: true, estimated: true, allowed,
    warning: !allowed || ratio >= 0.9 ? 'critical' : ratio >= 0.75 ? 'high' : 'normal',
    usage_bytes: usage, quota_bytes: quota, projected_bytes: projected,
    additional_bytes: additionalBytes, reserve_bytes: reserveBytes,
    reason: allowed ? null : 'Projected usage would exceed the available quota reserve.'
  };
}

export async function assertStorageCapacity(options = {}) {
  const report = await inspectProjectedStorage(options);
  if (!report.allowed) {
    throw new StorageCapacityError(
      'Không đủ dung lượng ước tính để lưu ảnh an toàn. Hãy sao lưu dữ liệu và giải phóng dung lượng có kiểm soát trước khi thử lại.',
      report
    );
  }
  return report;
}
