import { test, expect } from '@playwright/test';

test('migration console reports local data and exports a portable backup without changing source', async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('np27_gis_v12', JSON.stringify([
      { id: 'console-record-1', lat: 15.8, lon: 108.3, thumb: 'data:image/jpeg;base64,QUJD' }
    ]));
    localStorage.setItem('np27_gis_v12_households', JSON.stringify([
      { household_id: 'console-house-1', household_code: 'NP-01', notes: 'synthetic test note' }
    ]));
    localStorage.setItem('np27_gis_v12_folders', JSON.stringify(['Khảo sát chung']));
  });
  await page.goto('/migration-console.html');
  await expect(page.locator('#status')).toContainText('đạt kiểm tra sơ bộ');
  await expect(page.locator('#records')).toHaveText('1');
  await expect(page.locator('#households')).toHaveText('1');
  await expect(page.locator('#images')).toHaveText('1');
  const before = await page.evaluate(() => [
    localStorage.getItem('np27_gis_v12'),
    localStorage.getItem('np27_gis_v12_households'),
    localStorage.getItem('np27_gis_v12_folders')
  ]);
  const downloadPromise = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Tải bản sao lưu JSON' }).click();
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toMatch(/^nam-phuoc-gis-backup-.*\.json$/);
  const after = await page.evaluate(() => [
    localStorage.getItem('np27_gis_v12'),
    localStorage.getItem('np27_gis_v12_households'),
    localStorage.getItem('np27_gis_v12_folders')
  ]);
  expect(after).toEqual(before);
});

test('migration console locks backup export when duplicate identities are found', async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('np27_gis_v12', JSON.stringify([
      { id: 'duplicate' }, { id: 'duplicate' }
    ]));
    localStorage.setItem('np27_gis_v12_households', JSON.stringify([]));
    localStorage.setItem('np27_gis_v12_folders', JSON.stringify(['Khảo sát chung']));
  });
  await page.goto('/migration-console.html');
  await expect(page.locator('#status')).toContainText('Cần rà soát');
  await expect(page.getByRole('button', { name: 'Tải bản sao lưu JSON' })).toBeDisabled();
});
