import { test, expect } from '@playwright/test';

function syntheticSnapshot() {
  return {
    records: [{
      id: 'd131-record-001',
      project_id: 'NAM PHUOC 2027',
      surveyGroup: 'Synthetic flood survey',
      kind: 'Flood observation',
      house: 'SYN-HH-001',
      houseName: 'Synthetic household',
      folder: 'D1.31 Synthetic',
      lat: 15.912345,
      lon: 108.123456,
      exif: { lat: 15.9123, lon: 108.1234, source: 'synthetic-exif' },
      device: { lat: 15.91234, lon: 108.12345, accuracy: 8 },
      coordinateReviewHistory: [{
        action: 'EXIF_GPS',
        previous_lat: 15.91,
        previous_lon: 108.12,
        selected_lat: 15.912345,
        selected_lon: 108.123456,
        reviewed_at: '2026-12-01T08:00:00.000Z'
      }],
      surveyData: {
        flood_depth_cm: 42,
        water_source: 'synthetic-river',
        road_passability: 'passable-with-review',
        zero_value: 0,
        false_value: false,
        null_value: null,
        custom_future_field: { version: 3, tags: ['synthetic', 'preserve'] }
      },
      thumb: 'data:image/jpeg;base64,QUJD',
      created: '2026-12-01T07:00:00.000Z',
      notes: 'SYNTHETIC_ONLY_D131'
    }],
    households: [{
      household_id: 'd131-household-001',
      household_code: 'SYN-HH-001',
      household_name: 'Synthetic household',
      status: 'active',
      risk_review: {
        flood_exposure: 'high',
        access_status: 'limited',
        structure_status: 'needs-review',
        data_confidence: 'medium',
        supporting_record_ids: ['d131-record-001'],
        review_status: 'reviewed',
        assessment_version: 'GIS-RISK-SYNTHETIC'
      },
      priority_assessment: {
        scores: { housing_condition: { score: 4, evidence: 'synthetic evidence' } },
        total_score: 4,
        priority_band: 'synthetic-review',
        eligibility: { synthetic_criterion: true },
        status: 'draft',
        scoring_version: 'APMS-07-SYNTHETIC'
      },
      extension_future_field: { keep: true, rank: 0 }
    }],
    folders: ['D1.31 Synthetic', 'Synthetic Archive']
  };
}

test('D1.31 full domain snapshot survives legacy and IndexedDB adapter round-trip with parity', async ({ page }) => {
  await page.goto('/migration-console.html', { waitUntil: 'domcontentloaded' });
  const result = await page.evaluate(async () => {
    const { createLegacyLocalStorageAdapter } = await import('/src/storage/legacy-localstorage-adapter.js');
    const { createIndexedDbSnapshotAdapter } = await import('/src/storage/indexeddb-snapshot-adapter.js');
    const { createPrimaryAppStorageBridge, inspectPrimaryAppStorageParity } =
      await import('/src/storage/primary-app-storage-bridge.js');

    const snapshot = {
      records: [{
        id: 'd131-record-001', project_id: 'NAM PHUOC 2027',
        surveyGroup: 'Synthetic flood survey', kind: 'Flood observation',
        house: 'SYN-HH-001', houseName: 'Synthetic household',
        folder: 'D1.31 Synthetic', lat: 15.912345, lon: 108.123456,
        exif: { lat: 15.9123, lon: 108.1234, source: 'synthetic-exif' },
        device: { lat: 15.91234, lon: 108.12345, accuracy: 8 },
        coordinateReviewHistory: [{ action: 'EXIF_GPS', previous_lat: 15.91,
          previous_lon: 108.12, selected_lat: 15.912345, selected_lon: 108.123456,
          reviewed_at: '2026-12-01T08:00:00.000Z' }],
        surveyData: { flood_depth_cm: 42, water_source: 'synthetic-river',
          road_passability: 'passable-with-review', zero_value: 0, false_value: false,
          null_value: null, custom_future_field: { version: 3, tags: ['synthetic', 'preserve'] } },
        thumb: 'data:image/jpeg;base64,QUJD',
        created: '2026-12-01T07:00:00.000Z', notes: 'SYNTHETIC_ONLY_D131'
      }],
      households: [{
        household_id: 'd131-household-001', household_code: 'SYN-HH-001',
        household_name: 'Synthetic household', status: 'active',
        risk_review: { flood_exposure: 'high', access_status: 'limited',
          structure_status: 'needs-review', data_confidence: 'medium',
          supporting_record_ids: ['d131-record-001'], review_status: 'reviewed',
          assessment_version: 'GIS-RISK-SYNTHETIC' },
        priority_assessment: { scores: { housing_condition: { score: 4, evidence: 'synthetic evidence' } },
          total_score: 4, priority_band: 'synthetic-review',
          eligibility: { synthetic_criterion: true }, status: 'draft',
          scoring_version: 'APMS-07-SYNTHETIC' },
        extension_future_field: { keep: true, rank: 0 }
      }],
      folders: ['D1.31 Synthetic', 'Synthetic Archive']
    };

    const legacy = createLegacyLocalStorageAdapter(window.localStorage);
    const indexeddb = createIndexedDbSnapshotAdapter();
    const legacyBridge = createPrimaryAppStorageBridge({ legacyAdapter: legacy, indexedDbAdapter: indexeddb });
    const idbBridge = createPrimaryAppStorageBridge({ mode: 'indexeddb', legacyAdapter: legacy, indexedDbAdapter: indexeddb });

    await legacyBridge.writeSnapshot(snapshot);
    await idbBridge.writeSnapshot(snapshot);
    const [legacyRead, idbRead, report] = await Promise.all([
      legacyBridge.readSnapshot(), idbBridge.readSnapshot(),
      inspectPrimaryAppStorageParity({ legacyAdapter: legacy, indexedDbAdapter: indexeddb })
    ]);
    return {
      legacyRead, idbRead, report,
      sourceUnchanged: legacyRead.records[0].notes === 'SYNTHETIC_ONLY_D131',
      domainChecks: {
        gpsHistory: idbRead.records[0].coordinateReviewHistory[0].selected_lat,
        floodDepth: idbRead.records[0].surveyData.flood_depth_cm,
        thumb: idbRead.records[0].thumb,
        riskStatus: idbRead.households[0].risk_review.review_status,
        priorityVersion: idbRead.households[0].priority_assessment.scoring_version,
        futureField: idbRead.households[0].extension_future_field.rank,
        nullValue: idbRead.records[0].surveyData.null_value,
        falseValue: idbRead.records[0].surveyData.false_value,
        zeroValue: idbRead.records[0].surveyData.zero_value
      }
    };
  });

  expect(result.report.read_only).toBe(true);
  expect(result.report.writes_performed).toBe(false);
  expect(result.report.migration_performed).toBe(false);
  expect(result.report.equal).toBe(true);
  expect(result.report.legacy.counts).toEqual({ records: 1, households: 1, folders: 2 });
  expect(result.report.indexeddb.counts).toEqual({ records: 1, households: 1, folders: 2 });
  expect(result.sourceUnchanged).toBe(true);
  expect(result.domainChecks).toEqual({
    gpsHistory: 15.912345, floodDepth: 42, thumb: 'data:image/jpeg;base64,QUJD',
    riskStatus: 'reviewed', priorityVersion: 'APMS-07-SYNTHETIC',
    futureField: 0, nullValue: null, falseValue: false, zeroValue: 0
  });
});

test('D1.31 parity report detects a synthetic divergence without exposing entity values', async ({ page }) => {
  await page.goto('/migration-console.html', { waitUntil: 'domcontentloaded' });
  const result = await page.evaluate(async () => {
    const { createLegacyLocalStorageAdapter } = await import('/src/storage/legacy-localstorage-adapter.js');
    const { createIndexedDbSnapshotAdapter } = await import('/src/storage/indexeddb-snapshot-adapter.js');
    const { inspectPrimaryAppStorageParity } = await import('/src/storage/primary-app-storage-bridge.js');
    const legacy = createLegacyLocalStorageAdapter(window.localStorage);
    const indexeddb = createIndexedDbSnapshotAdapter();
    const base = {
      records: [{ id: 'd131-divergence-record', notes: 'SYNTHETIC_PRIVATE_NOTE', surveyData: { flood_depth_cm: 20 } }],
      households: [{ household_id: 'd131-divergence-household' }],
      folders: ['D1.31 Divergence']
    };
    await legacy.writeSnapshot(base);
    await indexeddb.writeSnapshot({
      ...base,
      records: [{ ...base.records[0], surveyData: { flood_depth_cm: 21 } }]
    });
    const report = await inspectPrimaryAppStorageParity({ legacyAdapter: legacy, indexedDbAdapter: indexeddb });
    return { report, serialized: JSON.stringify(report) };
  });
  expect(result.report.equal).toBe(false);
  expect(result.report.read_only).toBe(true);
  expect(result.report.writes_performed).toBe(false);
  expect(result.serialized).not.toContain('SYNTHETIC_PRIVATE_NOTE');
  expect(result.serialized).not.toContain('d131-divergence-record');
});
