import { test, expect } from '@playwright/test';

test('field readiness inspection is passive and does not request permissions', async ({ page }) => {
  await page.goto('/');
  const report = await page.evaluate(async () => {
    const module = await import('/src/field/device-readiness.js');
    return await module.inspectFieldDeviceReadiness();
  });
  expect(report.passive_only).toBe(true);
  expect(report.camera.tested).toBe(false);
  expect(report.geolocation.tested).toBe(false);
  expect(report.camera).toHaveProperty('permission');
  expect(report.geolocation).toHaveProperty('permission');
  expect(report.exif).toHaveProperty('parser_loaded');
  expect(report.network).toHaveProperty('online');
});

test('field storage estimate includes configurable reserve and validates inputs', async ({ page }) => {
  await page.goto('/');
  const result = await page.evaluate(async () => {
    const { estimateFieldStorage } = await import('/src/field/device-readiness.js');
    const estimate = estimateFieldStorage({
      photosPerDay: 80, averagePhotoBytes: 3 * 1024 * 1024,
      surveyDays: 5, reserveRatio: 0.3
    });
    let rejected = false;
    try { estimateFieldStorage({ photosPerDay: -1, averagePhotoBytes: 100 }); }
    catch { rejected = true; }
    return { estimate, rejected };
  });
  expect(result.estimate.estimated_image_bytes).toBe(80 * 3 * 1024 * 1024 * 5);
  expect(result.estimate.recommended_bytes).toBe(Math.ceil(80 * 3 * 1024 * 1024 * 5 * 1.3));
  expect(result.rejected).toBe(true);
});
