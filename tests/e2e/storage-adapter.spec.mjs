import { test, expect } from '@playwright/test';

test('storage adapter defaults to the injected legacy adapter without touching IndexedDB', async ({ page }) => {
  await page.goto('/migration-console.html', { waitUntil: 'domcontentloaded' });
  const result = await page.evaluate(async () => {
    const { selectStorageAdapter, STORAGE_MODES } = await import('/src/storage/storage-adapter.js');
    let indexedDbTouched = false;
    const legacy = {
      readSnapshot: async () => ({ records: [], households: [], folders: [] }),
      writeSnapshot: async () => ({ status: 'legacy-written' })
    };
    const indexedDb = {
      readSnapshot: async () => { indexedDbTouched = true; return {}; },
      writeSnapshot: async () => { indexedDbTouched = true; return {}; }
    };
    const selected = selectStorageAdapter({ legacyAdapter: legacy, indexedDbAdapter: indexedDb });
    const read = await selected.readSnapshot();
    const write = await selected.writeSnapshot({});
    return { mode: STORAGE_MODES.LEGACY, read, write, indexedDbTouched };
  });
  expect(result.mode).toBe('legacy-localstorage');
  expect(result.read).toEqual({ records: [], households: [], folders: [] });
  expect(result.write.status).toBe('legacy-written');
  expect(result.indexedDbTouched).toBe(false);
});

test('storage adapter selects IndexedDB only when explicitly requested', async ({ page }) => {
  await page.goto('/migration-console.html', { waitUntil: 'domcontentloaded' });
  const result = await page.evaluate(async () => {
    const { selectStorageAdapter, STORAGE_MODES } = await import('/src/storage/storage-adapter.js');
    const legacy = { readSnapshot: async () => 'legacy', writeSnapshot: async () => 'legacy' };
    const indexedDb = { readSnapshot: async () => 'indexeddb', writeSnapshot: async () => 'indexeddb' };
    const selected = selectStorageAdapter({
      mode: STORAGE_MODES.INDEXEDDB, legacyAdapter: legacy, indexedDbAdapter: indexedDb
    });
    return { read: await selected.readSnapshot(), write: await selected.writeSnapshot({}) };
  });
  expect(result).toEqual({ read: 'indexeddb', write: 'indexeddb' });
});

test('storage adapter refuses missing adapters and never silently falls back', async ({ page }) => {
  await page.goto('/migration-console.html', { waitUntil: 'domcontentloaded' });
  const result = await page.evaluate(async () => {
    const { selectStorageAdapter, STORAGE_MODES } = await import('/src/storage/storage-adapter.js');
    const legacy = { readSnapshot: async () => 'legacy', writeSnapshot: async () => 'legacy' };
    const outcomes = [];
    try { selectStorageAdapter({ mode: STORAGE_MODES.INDEXEDDB, legacyAdapter: legacy }); }
    catch (error) { outcomes.push(error instanceof TypeError); }
    try { selectStorageAdapter({ mode: 'unknown', legacyAdapter: legacy }); }
    catch (error) { outcomes.push(error instanceof TypeError); }
    return outcomes;
  });
  expect(result).toEqual([true, true]);
});
