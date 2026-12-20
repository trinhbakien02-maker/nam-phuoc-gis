import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

test("preview preserves records, flags GPS conflicts, and does not merge uncoded homes by proximity", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "np-gis-"));
  const source = path.join(dir, "source.json");
  const fixture = {
    project: "NAM PHUOC 2027",
    schema: "PHOTO-TO-GIS-1.3",
    folders: ["Khảo sát chung"],
    records: [
      { id: "a", kind: "Nhà đã xây dựng", house: "", lat: 15.8, lon: 108.3, source: "EXIF_AND_DEVICE_CONFLICT", review: true, delta_m: 26879, exif: { lat: 15.8, lon: 108.3 }, device: { lat: 16.0, lon: 108.2 }, thumb: "data:image/jpeg;base64,AA==" },
      { id: "b", kind: "Nhà đã xây dựng", house: "", lat: 15.80001, lon: 108.30001, source: "EXIF_GPS", review: false },
      { id: "c", kind: "Dấu vết ngập lụt", house: "FLOOD-01", lat: 15.81, lon: 108.31 }
    ]
  };
  fs.writeFileSync(source, JSON.stringify(fixture));
  const result = spawnSync(process.execPath, ["tools/preview-v21-migration.mjs", source], { encoding: "utf8" });
  assert.equal(result.status, 0, result.stderr);
  const preview = JSON.parse(result.stdout);
  assert.equal(preview.database_written, false);
  assert.equal(preview.source_record_count, 3);
  assert.equal(preview.summary.provisional_uncoded_households, 2);
  assert.equal(preview.summary.gps_conflicts, 1);
  assert.equal(preview.summary.media_assets, 3);
  assert.equal(preview.surveys[0].coordinate_evidence.device.lat, 16.0);
  assert.equal(preview.surveys[0].coordinate_evidence.exif.lat, 15.8);
  assert.equal(preview.surveys[2].household_id, null);
  fs.rmSync(dir, { recursive: true, force: true });
});
