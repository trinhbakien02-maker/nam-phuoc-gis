/**
 * Field-device checks. Passive inspection never prompts for permissions.
 * Permission requests are separate functions and must be called from an explicit
 * operator click; acquired camera tracks are immediately stopped.
 */
async function permissionState(name) {
  try {
    if (!navigator.permissions?.query) return 'unknown';
    const result = await navigator.permissions.query({ name });
    return result.state;
  } catch {
    return 'unknown';
  }
}

export async function inspectFieldDeviceReadiness() {
  const secure = !!globalThis.isSecureContext;
  const cameraSupported = !!navigator.mediaDevices?.getUserMedia;
  const locationSupported = !!navigator.geolocation?.getCurrentPosition;
  const cameraPermission = cameraSupported ? await permissionState('camera') : 'unsupported';
  const locationPermission = locationSupported ? await permissionState('geolocation') : 'unsupported';
  const online = navigator.onLine === true;
  const report = {
    generated_at: new Date().toISOString(),
    passive_only: true,
    secure_context: secure,
    network: { online, offline_capable_shell: false },
    camera: { supported: cameraSupported, permission: cameraPermission, tested: false },
    geolocation: { supported: locationSupported, permission: locationPermission, tested: false },
    exif: {
      parser_loaded: typeof globalThis.exifr?.parse === 'function',
      gps_extraction_available: typeof globalThis.exifr?.parse === 'function'
    },
    storage: {
      indexed_db_supported: typeof indexedDB !== 'undefined',
      estimate_api_supported: !!navigator.storage?.estimate
    },
    checks: [],
    warnings: []
  };
  report.checks.push({ key: 'secure_context', status: secure ? 'pass' : 'fail' });
  report.checks.push({ key: 'camera_api', status: cameraSupported ? 'pass' : 'fail' });
  report.checks.push({ key: 'location_api', status: locationSupported ? 'pass' : 'fail' });
  report.checks.push({ key: 'exif_parser', status: report.exif.parser_loaded ? 'pass' : 'warn' });
  report.checks.push({ key: 'network', status: online ? 'pass' : 'warn' });
  if (!secure) report.warnings.push('Cần HTTPS hoặc localhost để sử dụng đầy đủ camera, định vị và Web Crypto.');
  if (cameraPermission === 'denied') report.warnings.push('Quyền camera đang bị từ chối trong trình duyệt.');
  if (locationPermission === 'denied') report.warnings.push('Quyền định vị đang bị từ chối trong trình duyệt.');
  if (!online) report.warnings.push('Thiết bị đang offline; bản đồ nền và thư viện CDN có thể không hoạt động.');
  if (!report.exif.parser_loaded) report.warnings.push('Không phát hiện thư viện EXIF; cần kiểm tra tải thư viện trước khi xử lý ảnh.');
  report.passive_ready = secure && cameraSupported && locationSupported &&
    report.exif.parser_loaded && typeof indexedDB !== 'undefined';
  report.readiness_label = report.passive_ready
    ? 'Đạt kiểm tra API thụ động; cần thử camera và GPS bằng thao tác có chủ đích.'
    : 'Chưa đạt kiểm tra API cơ bản; xử lý cảnh báo trước khi ra hiện trường.';
  return report;
}

export async function requestCameraReadinessTest() {
  if (!navigator.mediaDevices?.getUserMedia) throw new Error('Thiết bị/trình duyệt không hỗ trợ camera.');
  const stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: false });
  try {
    return { status: 'granted', track_count: stream.getVideoTracks().length };
  } finally {
    for (const track of stream.getTracks()) track.stop();
  }
}

export function requestLocationReadinessTest(options = {}) {
  return new Promise((resolve, reject) => {
    if (!navigator.geolocation?.getCurrentPosition) {
      reject(new Error('Thiết bị/trình duyệt không hỗ trợ định vị.'));
      return;
    }
    navigator.geolocation.getCurrentPosition(
      position => resolve({
        status: 'granted',
        accuracy_m: Number.isFinite(position.coords.accuracy) ? position.coords.accuracy : null,
        captured_at: new Date(position.timestamp).toISOString()
      }),
      error => reject(new Error(
        error.code === 1 ? 'Quyền định vị bị từ chối.' :
        error.code === 2 ? 'Không xác định được vị trí.' :
        error.code === 3 ? 'Hết thời gian chờ GPS.' : 'Không thể lấy vị trí.'
      )),
      { enableHighAccuracy: true, timeout: options.timeout || 15000, maximumAge: 0 }
    );
  });
}

export function estimateFieldStorage({ photosPerDay, averagePhotoBytes, surveyDays = 1, reserveRatio = 0.3 } = {}) {
  const valid = [photosPerDay, averagePhotoBytes, surveyDays].every(Number.isFinite) &&
    photosPerDay >= 0 && averagePhotoBytes >= 0 && surveyDays >= 0 &&
    reserveRatio >= 0 && reserveRatio < 1;
  if (!valid) throw new TypeError('Thông số ước tính dung lượng không hợp lệ.');
  const imageBytes = photosPerDay * averagePhotoBytes * surveyDays;
  return {
    photos_per_day: photosPerDay,
    average_photo_bytes: averagePhotoBytes,
    survey_days: surveyDays,
    estimated_image_bytes: imageBytes,
    reserve_bytes: Math.ceil(imageBytes * reserveRatio),
    recommended_bytes: Math.ceil(imageBytes * (1 + reserveRatio)),
    reserve_ratio: reserveRatio,
    note: 'Ước tính chỉ tính ảnh theo dung lượng trung bình người vận hành cung cấp; chưa gồm bản sao, thumbnail, cache và dữ liệu hệ thống.'
  };
}
