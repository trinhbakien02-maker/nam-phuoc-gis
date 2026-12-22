import { test, expect } from '@playwright/test';

test('app shell and pinned UI dependencies remain available to the service worker offline', async ({ page, context }) => {
  await page.goto('/', { waitUntil: 'domcontentloaded' });
  await expect(page.getByRole('heading', { name: /NAM PHƯỚC 2027 · GIS FIELD LAB/i })).toBeVisible();
  await page.waitForFunction(() => 'serviceWorker' in navigator);
  await page.waitForFunction(async () => !!(await navigator.serviceWorker.getRegistration())?.active);
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => !!navigator.serviceWorker.controller);
  await expect(page.locator('#map')).toBeVisible();
  await page.waitForFunction(() => !!window.L);
  await page.waitForFunction(async () => {
    const names = await caches.keys();
    return names.some(key => key === 'nam-phuoc-gis-shell-v1');
  });

  await context.setOffline(true);
  const offlineShell = await page.evaluate(async () => {
    const response = await fetch('./index.html');
    return { ok: response.ok, status: response.status, body: await response.text() };
  });
  expect(offlineShell.ok).toBe(true);
  expect(offlineShell.body).toContain('NAM PHƯỚC 2027 · GIS Field Lab');
  await expect(page.getByRole('heading', { name: /NAM PHƯỚC 2027 · GIS FIELD LAB/i })).toBeVisible();
  await expect(page.locator('#operationsDashboard')).toBeVisible();
  await expect(page.locator('#surveyGroup')).toBeVisible();
  await expect(page.locator('#save')).toBeVisible();
  await expect(page.locator('#map')).toBeVisible();
  const state = await page.evaluate(async () => ({
    controlled: !!navigator.serviceWorker.controller,
    cacheNames: await caches.keys(),
    cachedIndex: !!await (await caches.open('nam-phuoc-gis-shell-v1')).match(new URL('./index.html', location.href).href)
  }));
  expect(state.controlled).toBe(true);
  expect(state.cacheNames).toContain('nam-phuoc-gis-shell-v1');
  expect(state.cachedIndex).toBe(true);
  await context.setOffline(false);
});

test('D1.35 keeps remote basemap and GIS data outside the offline app-shell caches', async ({ page }) => {
  await page.goto('/', { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => 'serviceWorker' in navigator);
  await page.waitForFunction(async () => !!(await navigator.serviceWorker.getRegistration())?.active);
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => !!navigator.serviceWorker.controller);
  await page.waitForFunction(() => !!window.L);
  await page.waitForFunction(async () => (await caches.keys()).includes('nam-phuoc-gis-shell-v1'));

  const cacheAudit = await page.evaluate(async () => {
    const names = await caches.keys();
    const entries = [];
    for (const name of names) {
      const cache = await caches.open(name);
      for (const request of await cache.keys()) entries.push({ cache: name, url: request.url });
    }
    return {
      names,
      entries,
      remoteMapOrDataCached: entries.some(item =>
        /tile\.openstreetmap\.org|arcgisonline\.com|basemaps\.cartocdn\.com|\/\/(?:[^/]*\.)?(?:geoserver|mapserver)\//i.test(item.url)
      )
    };
  });

  expect(cacheAudit.names).toContain('nam-phuoc-gis-shell-v1');
  expect(cacheAudit.remoteMapOrDataCached).toBe(false);
  expect(cacheAudit.entries.filter(item => item.cache.includes('runtime-v1')).every(item =>
    /(?:\.js(?:$|\?)|\.css(?:$|\?))/i.test(item.url)
  )).toBe(true);
});
