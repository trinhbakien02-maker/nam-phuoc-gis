import { test, expect } from '@playwright/test';

test('loads the Vietnamese field app and map-first dashboard', async ({ page }) => {
  await page.goto('/');
  await expect(page).toHaveTitle(/NAM PHƯỚC 2027/);
  await expect(page.getByRole('heading', { name: /NAM PHƯỚC 2027 · GIS FIELD LAB/i })).toBeVisible();
  await expect(page.locator('#map')).toBeVisible();
  await expect(page.locator('#operationsDashboard')).toBeVisible();
  await expect(page.locator('#dashboardMetrics')).not.toBeEmpty();
  await expect(page.locator('#surveyGroup')).toBeVisible();
  await expect(page.locator('#library')).toHaveAttribute('type', 'file');
  await expect(page.locator('#gpsBtn')).toBeVisible();
  await expect(page.locator('#save')).toBeVisible();
  await expect(page.locator('#export')).toBeVisible();
  await expect(page.locator('#importFile')).toHaveAttribute('accept', /json/);
});

test('preserves legacy localStorage keys and initializes household metadata', async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('np27_gis_v12', JSON.stringify([{
      id: 'e2e-household-record-001',
      surveyGroup: 'Khảo sát chung',
      kind: 'Nhà đã xây dựng',
      house: 'E2E-001',
      houseName: 'Hộ kiểm thử',
      folder: 'Khảo sát chung',
      lat: 15.89,
      lon: 108.23,
      source: 'EXIF_GPS',
      review: false,
      created: '2026-01-01T00:00:00.000Z'
    }]));
    localStorage.setItem('np27_gis_v12_folders', JSON.stringify(['Khảo sát chung', 'Kiểm thử']));
  });
  await page.goto('/');
  await expect(page.locator('#n')).toHaveText('1');
  await expect(page.locator('#houseProfiles')).toContainText('E2E-001');
  const stored = await page.evaluate(() => ({
    records: JSON.parse(localStorage.getItem('np27_gis_v12') || '[]'),
    households: JSON.parse(localStorage.getItem('np27_gis_v12_households') || '[]'),
    folders: JSON.parse(localStorage.getItem('np27_gis_v12_folders') || '[]')
  }));
  expect(stored.records).toHaveLength(1);
  expect(stored.records[0].id).toBe('e2e-household-record-001');
  expect(stored.households.length).toBeGreaterThan(0);
  expect(stored.folders).toEqual(['Khảo sát chung', 'Kiểm thử']);
});

test('export action produces a JSON backup without changing the source record', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('np27_gis_v12', JSON.stringify([{
    id: 'e2e-export-record-001', surveyGroup: 'Khảo sát chung', kind: 'Nhà đã xây dựng',
    house: 'E2E-EXPORT', lat: null, lon: null, created: '2026-01-01T00:00:00.000Z'
  }])));
  await page.goto('/');
  const downloadPromise = page.waitForEvent('download');
  await page.locator('#export').click();
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toBe('nam-phuoc-gis-data.json');
  const path = await download.path();
  expect(path).toBeTruthy();
  const fs = await import('node:fs/promises');
  const payload = JSON.parse(await fs.readFile(path, 'utf8'));
  expect(payload.project).toBe('NAM PHUOC 2027');
  expect(payload.records).toHaveLength(1);
  expect(payload.records[0].id).toBe('e2e-export-record-001');
  expect(payload.households).toBeInstanceOf(Array);
});
