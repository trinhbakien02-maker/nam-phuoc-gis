import { test, expect } from '@playwright/test';
test('app shell and pinned UI dependencies remain available after offline reload', async ({ page, context }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { name: /NAM PHƯỚC 2027 · GIS FIELD LAB/i })).toBeVisible();
  await page.waitForFunction(() => 'serviceWorker' in navigator);
  await page.waitForFunction(async () => !!(await navigator.serviceWorker.getRegistration())?.active);
  // First reload gives the active worker control and caches CDN scripts/styles.
  await page.reload();
  await expect(page.locator('#map')).toBeVisible();
  await page.waitForFunction(() => !!window.L);
  await page.waitForFunction(async () => (await caches.keys()).some(key => key.includes('runtime-v1')));
  await context.setOffline(true);
  await page.reload();
  await expect(page.getByRole('heading', { name: /NAM PHƯỚC 2027 · GIS FIELD LAB/i })).toBeVisible();
  await expect(page.locator('#operationsDashboard')).toBeVisible();
  await expect(page.locator('#surveyGroup')).toBeVisible();
  await expect(page.locator('#save')).toBeVisible();
  await page.waitForFunction(() => !!window.L);
  await expect(page.locator('#map')).toBeVisible();
  const state = await page.evaluate(async () => ({controlled:!!navigator.serviceWorker.controller,cacheNames:await caches.keys()}));
  expect(state.controlled).toBe(true);
  expect(state.cacheNames.some(name => name.includes('shell-v1'))).toBe(true);
  await context.setOffline(false);
});
