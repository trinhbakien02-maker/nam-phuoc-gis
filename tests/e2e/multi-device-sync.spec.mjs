import { test, expect } from '@playwright/test';

test('D1.3 two isolated devices with the same base revision produce an explicit conflict', async ({ browser }) => {
  // Two independent browser contexts plus IndexedDB setup need a wider CI budget.
  test.setTimeout(60_000);
  const contextA = await browser.newContext();
  const contextB = await browser.newContext();
  const pageA = await contextA.newPage();
  const pageB = await contextB.newPage();
  try {
    await Promise.all([
      pageA.goto('/', { waitUntil:'domcontentloaded' }),
      pageB.goto('/', { waitUntil:'domcontentloaded' })
    ]);
    const seed = async (page, deviceId, title) => page.evaluate(async ({ deviceId, title }) => {
      const repo = await import('/src/storage/local-first-repository.js');
      const outbox = await import('/src/storage/offline-outbox.js');
      await repo.saveLocalEntity({ entity_type:'record', operation:'create',
        idempotency_key: deviceId + '-create', device_id:deviceId,
        entity:{ id:'d13-shared-record', title:'Shared baseline' } });
      await repo.saveLocalEntity({ entity_type:'record', operation:'update',
        idempotency_key: deviceId + '-update', device_id:deviceId, expected_revision:1,
        entity:{ id:'d13-shared-record', title } });
      return (await outbox.listOfflineChanges()).find(x=>x.idempotency_key===deviceId+'-update');
    }, { deviceId, title });

    const [changeA, changeB] = await Promise.all([
      seed(pageA, 'synthetic-device-A', 'Edit from device A'),
      seed(pageB, 'synthetic-device-B', 'Edit from device B')
    ]);
    const resultA = await pageA.evaluate(async () => {
      const sync = await import('/src/storage/sync-engine.js');
      return sync.syncPendingChanges({ limit:2, transport:{ async pushChange(change) {
        if (change.operation === 'create') return { status:'accepted', server_revision:1 };
        return { status:'accepted', server_revision:2 };
      }}});
    });
    const resultB = await pageB.evaluate(async () => {
      const sync = await import('/src/storage/sync-engine.js');
      return sync.syncPendingChanges({ limit:2, transport:{ async pushChange(change) {
        if (change.operation === 'create') return { status:'accepted', server_revision:1 };
        return { status:'conflict', remote:{ entity_type:'record', server_revision:2,
          entity:{ id:'d13-shared-record', title:'Edit accepted from device A' } } };
      }}});
    });
    const stateB = await pageB.evaluate(async () => {
      const repo = await import('/src/storage/local-first-repository.js');
      const outbox = await import('/src/storage/offline-outbox.js');
      const conflicts = await import('/src/storage/conflict-resolution.js');
      return { entity:await repo.readLocalEntity('record','d13-shared-record'),
        rows:await outbox.listOfflineChanges(), conflicts:await conflicts.listUnresolvedConflicts() };
    });
    expect(changeA.base_revision).toBe(1);
    expect(changeB.base_revision).toBe(1);
    expect(changeA.device_id).not.toBe(changeB.device_id);
    expect(resultA.synced).toBe(2);
    expect(resultB.synced).toBe(1);
    expect(resultB.conflicts).toBe(1);
    expect(stateB.entity.entity.title).toBe('Edit from device B');
    expect(stateB.rows.find(x=>x.idempotency_key==='synthetic-device-B-update').status).toBe('conflict');
    expect(stateB.conflicts).toHaveLength(1);
    expect(stateB.conflicts[0].remote_payload.title).toBe('Edit accepted from device A');
  } finally {
    await Promise.allSettled([contextA.close(), contextB.close()]);
  }
});


test('D1.3 batch continues after a per-change transport failure and preserves each outcome', async ({ page }) => {
  // This test imports local modules only; do not wait for remote Leaflet/EXIF scripts.
  await page.goto('/', { waitUntil:'domcontentloaded' });
  const report = await page.evaluate(async () => {
    const repo = await import('/src/storage/local-first-repository.js');
    const sync = await import('/src/storage/sync-engine.js');
    const outbox = await import('/src/storage/offline-outbox.js');
    for (let i=0;i<3;i++) {
      await repo.saveLocalEntity({ entity_type:'record', operation:'create',
        idempotency_key:'d13-interrupt-'+i, device_id:'synthetic-device',
        entity:{ id:'d13-interrupt-'+i, title:'Synthetic '+i } });
    }
    let attempts=0;
    const result=await sync.syncPendingChanges({limit:3,transport:{async pushChange(){
      attempts++;
      if(attempts===1) return {status:'accepted',server_revision:1};
      throw new Error('simulated connection interruption');
    }}});
    const rows=(await outbox.listOfflineChanges()).filter(x=>x.idempotency_key.startsWith('d13-interrupt-'));
    return {result,attempts,rows};
  });
  expect(report.attempts).toBe(3);
  expect(report.result.selected).toBe(3);
  expect(report.result.synced).toBe(1);
  expect(report.result.failed).toBe(2);
  expect(report.rows.filter(x=>x.status==='synced')).toHaveLength(1);
  expect(report.rows.filter(x=>x.status==='failed')).toHaveLength(2);
  expect(report.rows.filter(x=>x.status==='pending')).toHaveLength(0);
});
