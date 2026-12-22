import { test, expect } from '@playwright/test';

test('D1.30 bridge defaults to legacy storage and delegates only to the selected adapter', async ({ page }) => {
  await page.goto('/migration-console.html', { waitUntil: 'domcontentloaded' });
  const result = await page.evaluate(async () => {
    const { createPrimaryAppStorageBridge } = await import('/src/storage/primary-app-storage-bridge.js');
    const calls = { legacyRead: 0, legacyWrite: 0, indexedRead: 0, indexedWrite: 0 };
    const snapshot = { records: [{ id: 'synthetic-record', thumb: 'data:image/jpeg;base64,QQ==' }], households: [], folders: ['Synthetic'] };
    const legacyAdapter = {
      mode: 'legacy-localstorage',
      readSnapshot: async () => { calls.legacyRead++; return snapshot; },
      writeSnapshot: async () => { calls.legacyWrite++; return { status: 'legacy_saved' }; }
    };
    const indexedDbAdapter = {
      mode: 'indexeddb',
      readSnapshot: async () => { calls.indexedRead++; return snapshot; },
      writeSnapshot: async () => { calls.indexedWrite++; return { status: 'idb_saved' }; }
    };
    const bridge = createPrimaryAppStorageBridge({ legacyAdapter, indexedDbAdapter });
    const read = await bridge.readSnapshot();
    const write = await bridge.writeSnapshot(snapshot);
    return { mode: bridge.mode, readCount: read.records.length, write, calls };
  });
  expect(result).toEqual({
    mode: 'legacy-localstorage',
    readCount: 1,
    write: { status: 'legacy_saved' },
    calls: { legacyRead: 1, legacyWrite: 1, indexedRead: 0, indexedWrite: 0 }
  });
});

test('D1.30 IndexedDB adapter is used only after explicit mode selection', async ({ page }) => {
  await page.goto('/migration-console.html', { waitUntil: 'domcontentloaded' });
  const result = await page.evaluate(async () => {
    const { createPrimaryAppStorageBridge } = await import('/src/storage/primary-app-storage-bridge.js');
    const calls = { legacy: 0, indexeddb: 0 };
    const adapters = {
      legacyAdapter: {
        readSnapshot: async () => { calls.legacy++; return { records: [], households: [], folders: [] }; },
        writeSnapshot: async () => { calls.legacy++; return { status: 'legacy' }; }
      },
      indexedDbAdapter: {
        readSnapshot: async () => { calls.indexeddb++; return { records: [], households: [], folders: [] }; },
        writeSnapshot: async () => { calls.indexeddb++; return { status: 'indexeddb' }; }
      }
    };
    const bridge = createPrimaryAppStorageBridge({ ...adapters, mode: 'indexeddb' });
    const result = await bridge.writeSnapshot({ records: [], households: [], folders: [] });
    return { mode: bridge.mode, result, calls };
  });
  expect(result).toEqual({
    mode: 'indexeddb',
    result: { status: 'indexeddb' },
    calls: { legacy: 0, indexeddb: 1 }
  });
});

test('D1.30 parity inspection is read-only and excludes synthetic entity contents', async ({ page }) => {
  await page.goto('/migration-console.html', { waitUntil: 'domcontentloaded' });
  const result = await page.evaluate(async () => {
    const { inspectPrimaryAppStorageParity } = await import('/src/storage/primary-app-storage-bridge.js');
    const secret = 'SYNTHETIC_PRIVATE_SENTINEL_DO_NOT_EXPORT';
    let writes = 0;
    const snapshot = {
      records: [{ id: secret, notes: secret, lat: 15.9, lon: 108.2 }],
      households: [{ household_id: 'synthetic-household' }],
      folders: ['Synthetic folder']
    };
    const adapter = {
      readSnapshot: async () => snapshot,
      writeSnapshot: async () => { writes++; return { status: 'written' }; }
    };
    const report = await inspectPrimaryAppStorageParity({ legacyAdapter: adapter, indexedDbAdapter: adapter });
    return { report, writes, serialized: JSON.stringify(report), secret };
  });
  expect(result.report.read_only).toBe(true);
  expect(result.report.writes_performed).toBe(false);
  expect(result.report.migration_performed).toBe(false);
  expect(result.report.equal).toBe(true);
  expect(result.report.legacy.counts).toEqual({ records: 1, households: 1, folders: 1 });
  expect(result.writes).toBe(0);
  expect(result.serialized).not.toContain(result.secret);
});

test('D1.30 parity inspection reports unreadable adapters without exposing raw errors', async ({ page }) => {
  await page.goto('/migration-console.html', { waitUntil: 'domcontentloaded' });
  const result = await page.evaluate(async () => {
    const { inspectPrimaryAppStorageParity } = await import('/src/storage/primary-app-storage-bridge.js');
    const legacyAdapter = { readSnapshot: async () => { throw new Error('SYNTHETIC_PRIVATE_ERROR'); } };
    const indexedDbAdapter = { readSnapshot: async () => ({ records: [], households: [], folders: [] }) };
    return inspectPrimaryAppStorageParity({ legacyAdapter, indexedDbAdapter });
  });
  expect(result.legacy.readable).toBe(false);
  expect(result.indexeddb.readable).toBe(true);
  expect(JSON.stringify(result)).not.toContain('SYNTHETIC_PRIVATE_ERROR');
});
