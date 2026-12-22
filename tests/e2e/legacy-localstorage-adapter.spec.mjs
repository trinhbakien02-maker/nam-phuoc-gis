import { test, expect } from '@playwright/test';

test('legacy adapter reads the exact three legacy keys and preserves nested values', async ({ page }) => {
  await page.goto('/migration-console.html', { waitUntil: 'domcontentloaded' });
  const result = await page.evaluate(async () => {
    const { createLegacyLocalStorageAdapter, LEGACY_STORAGE_KEYS } =
      await import('/src/storage/legacy-localstorage-adapter.js');
    const values = new Map([
      [LEGACY_STORAGE_KEYS.records, JSON.stringify([{ id: 'synthetic-1', lat: 15.9, lon: 108.2, thumb: 'data:image/jpeg;base64,c2FtcGxl' }])],
      [LEGACY_STORAGE_KEYS.households, JSON.stringify([{ household_id: 'synthetic-house-1', priority_assessment: { status: 'draft' } }])],
      [LEGACY_STORAGE_KEYS.folders, JSON.stringify(['Khảo sát chung', 'Folder 01'])]
    ]);
    const storage = {
      getItem: key => values.has(key) ? values.get(key) : null,
      setItem: (key, value) => values.set(key, String(value)),
      removeItem: key => values.delete(key)
    };
    return createLegacyLocalStorageAdapter(storage).readSnapshot();
  });
  expect(result.records[0]).toMatchObject({ id: 'synthetic-1', lat: 15.9, lon: 108.2 });
  expect(result.records[0].thumb).toContain('data:image/jpeg');
  expect(result.households[0].priority_assessment.status).toBe('draft');
  expect(result.folders).toEqual(['Khảo sát chung', 'Folder 01']);
});

test('legacy adapter writes all three keys and returns item counts', async ({ page }) => {
  await page.goto('/migration-console.html', { waitUntil: 'domcontentloaded' });
  const result = await page.evaluate(async () => {
    const { createLegacyLocalStorageAdapter, LEGACY_STORAGE_KEYS } =
      await import('/src/storage/legacy-localstorage-adapter.js');
    const values = new Map();
    const storage = {
      getItem: key => values.has(key) ? values.get(key) : null,
      setItem: (key, value) => values.set(key, String(value)),
      removeItem: key => values.delete(key)
    };
    const adapter = createLegacyLocalStorageAdapter(storage);
    const saved = adapter.writeSnapshot({
      records: [{ id: 'r1', thumb: 'data:image/png;base64,AA==' }],
      households: [{ household_id: 'h1' }],
      folders: ['A']
    });
    return { saved, records: JSON.parse(values.get(LEGACY_STORAGE_KEYS.records)),
      households: JSON.parse(values.get(LEGACY_STORAGE_KEYS.households)),
      folders: JSON.parse(values.get(LEGACY_STORAGE_KEYS.folders)) };
  });
  expect(result.saved).toEqual({ status: 'saved', counts: { records: 1, households: 1, folders: 1 } });
  expect(result.records[0].id).toBe('r1');
  expect(result.records[0].thumb).toContain('data:image/png');
  expect(result.households[0].household_id).toBe('h1');
  expect(result.folders).toEqual(['A']);
});

test('legacy adapter refuses malformed source and invalid snapshots without changing keys', async ({ page }) => {
  await page.goto('/migration-console.html', { waitUntil: 'domcontentloaded' });
  const result = await page.evaluate(async () => {
    const { createLegacyLocalStorageAdapter, LEGACY_STORAGE_KEYS } =
      await import('/src/storage/legacy-localstorage-adapter.js');
    const values = new Map([[LEGACY_STORAGE_KEYS.records, '{broken']]);
    const storage = {
      getItem: key => values.has(key) ? values.get(key) : null,
      setItem: (key, value) => values.set(key, String(value)),
      removeItem: key => values.delete(key)
    };
    const adapter = createLegacyLocalStorageAdapter(storage);
    let readRejected = false, writeRejected = false;
    try { adapter.readSnapshot(); } catch { readRejected = true; }
    try { adapter.writeSnapshot({ records: [{ notes: 'missing id' }], households: [], folders: [] }); }
    catch { writeRejected = true; }
    return { readRejected, writeRejected, original: values.get(LEGACY_STORAGE_KEYS.records) };
  });
  expect(result).toEqual({ readRejected: true, writeRejected: true, original: '{broken' });
});

test('legacy adapter rolls back previously written keys when a later write fails', async ({ page }) => {
  await page.goto('/migration-console.html', { waitUntil: 'domcontentloaded' });
  const result = await page.evaluate(async () => {
    const { createLegacyLocalStorageAdapter, LEGACY_STORAGE_KEYS } =
      await import('/src/storage/legacy-localstorage-adapter.js');
    const values = new Map([
      [LEGACY_STORAGE_KEYS.records, '[{"id":"old"}]'],
      [LEGACY_STORAGE_KEYS.households, '[{"household_id":"old-house"}]'],
      [LEGACY_STORAGE_KEYS.folders, '["old-folder"]']
    ]);
    let fail = true;
    const storage = {
      getItem: key => values.has(key) ? values.get(key) : null,
      setItem: (key, value) => {
        if (key === LEGACY_STORAGE_KEYS.households && fail) { fail = false; throw new Error('synthetic quota failure'); }
        values.set(key, String(value));
      },
      removeItem: key => values.delete(key)
    };
    let rejected = false;
    try {
      createLegacyLocalStorageAdapter(storage).writeSnapshot({
        records: [{ id: 'new' }], households: [{ household_id: 'new-house' }], folders: ['new-folder']
      });
    } catch { rejected = true; }
    return { rejected, records: values.get(LEGACY_STORAGE_KEYS.records),
      households: values.get(LEGACY_STORAGE_KEYS.households), folders: values.get(LEGACY_STORAGE_KEYS.folders) };
  });
  expect(result.rejected).toBe(true);
  expect(result.records).toBe('[{"id":"old"}]');
  expect(result.households).toBe('[{"household_id":"old-house"}]');
  expect(result.folders).toBe('["old-folder"]');
});


test('legacy adapter rejects duplicate identities using the IndexedDB adapter rules', async ({ page }) => {
  await page.goto('/migration-console.html', { waitUntil: 'domcontentloaded' });
  const result = await page.evaluate(async () => {
    const { createLegacyLocalStorageAdapter } = await import('/src/storage/legacy-localstorage-adapter.js');
    const storage = { getItem: () => null, setItem() {}, removeItem() {} };
    const adapter = createLegacyLocalStorageAdapter(storage);
    const cases = [
      { records: [{ id: 'same' }, { id: 'same' }], households: [], folders: [] },
      { records: [], households: [{ household_id: 'same' }, { household_id: 'same' }], folders: [] },
      { records: [], households: [], folders: ['Khảo sát chung', ' khảo sát chung '] }
    ];
    return cases.map(snapshot => {
      try { adapter.writeSnapshot(snapshot); return false; }
      catch { return true; }
    });
  });
  expect(result).toEqual([true, true, true]);
});
