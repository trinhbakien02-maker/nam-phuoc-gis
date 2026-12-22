#!/usr/bin/env node
/**
 * Non-destructive PHOTO-TO-GIS-1.3 migration preview.
 * Usage: node tools/preview-v21-migration.mjs backup.json [--out preview.json]
 * Never writes to a database and never modifies the source backup.
 */
import fs from "node:fs";
import crypto from "node:crypto";

const args = process.argv.slice(2);
const input = args.find((x) => !x.startsWith("--"));
const outAt = args.indexOf("--out");
const output = outAt >= 0 ? args[outAt + 1] : null;
if (!input) {
  console.error("Usage: node tools/preview-v21-migration.mjs backup.json [--out preview.json]");
  process.exit(2);
}
const fail = (message) => { console.error(message); process.exit(2); };
let source;
try { source = JSON.parse(fs.readFileSync(input, "utf8")); }
catch (e) { fail(`Cannot parse source JSON: ${e.message}`); }

const envelope = Array.isArray(source)
  ? { project: "NAM PHUOC 2027", schema: "legacy-array", folders: [], records: source }
  : source;
if (!envelope || !Array.isArray(envelope.records)) fail("Expected legacy array or export envelope with records[].");

const projectId = crypto.createHash("sha256").update(String(envelope.project || "NAM PHUOC 2027")).digest("hex").slice(0, 32);
const stableId = (namespace, value) => {
  const hex = crypto.createHash("sha256").update(namespace + ":" + value).digest("hex").slice(0, 32);
  return [hex.slice(0,8),hex.slice(8,12), "5"+hex.slice(13,16), "a"+hex.slice(17,20), hex.slice(20,32)].join("-");
};
const isHouse = (kind = "") => /nhà đã xây dựng|nhà đang thi công/i.test(kind);
const isFlood = (kind = "") => /ngập|mực nước/i.test(kind);
const hasGps = (r) => Number.isFinite(r.lat) && Number.isFinite(r.lon);
const households = new Map();
const surveys = [];
const media = [];
const warnings = [];
const seenRecordIds = new Set();

for (let index = 0; index < envelope.records.length; index++) {
  const r = envelope.records[index];
  if (!r || typeof r !== "object" || Array.isArray(r)) {
    warnings.push({ index, code: "INVALID_RECORD", message: "Record is not an object; retained only in source backup." });
    continue;
  }
  const legacyId = typeof r.id === "string" && r.id.trim() ? r.id : `missing-id-${index + 1}`;
  if (seenRecordIds.has(legacyId)) warnings.push({ index, code: "DUPLICATE_LEGACY_ID", legacyId });
  seenRecordIds.add(legacyId);

  let householdId = null;
  let identityStatus = "not-a-household";
  if (isHouse(r.kind)) {
    if (typeof r.house === "string" && r.house.trim()) {
      const code = r.house.trim();
      householdId = stableId("household:" + projectId, code);
      identityStatus = "coded-household-candidate";
      if (!households.has(householdId)) households.set(householdId, {
        household_id: householdId, legacy_code: code, identity_status: identityStatus,
        canonical_location_status: "requires-review", source_record_ids: []
      });
    } else {
      householdId = stableId("provisional-household:" + projectId, legacyId);
      identityStatus = "provisional-uncoded-record";
      if (!households.has(householdId)) households.set(householdId, {
        household_id: householdId, legacy_code: null, identity_status: identityStatus,
        canonical_location_status: "requires-review", source_record_ids: []
      });
    }
  }

  if (householdId) households.get(householdId).source_record_ids.push(legacyId);

  const coordinateStatus = !hasGps(r) ? "missing" :
    r.review === true || r.source === "EXIF_AND_DEVICE_CONFLICT" ? "conflict-review" : "source-recorded-review";
  const surveyId = stableId("survey:" + projectId, legacyId + ":" + index);
  surveys.push({
    survey_event_id: surveyId,
    household_id: householdId,
    legacy_record_id: legacyId,
    survey_group: r.surveyGroup ?? null,
    category: r.kind ?? null,
    notes: r.notes ?? null,
    captured_at: r.created ?? null,
    coordinate: hasGps(r) ? { latitude: r.lat, longitude: r.lon, crs: "EPSG:4326" } : null,
    coordinate_status: coordinateStatus,
    coordinate_evidence: {
      selected_source: r.source ?? null,
      exif: r.exif ?? null,
      device: r.device ?? null,
      accuracy_m: r.accuracy ?? null,
      delta_m: r.delta_m ?? null,
      review: r.review ?? null
    },
    legacy_payload: r
  });
  media.push({
    media_asset_id: stableId("media:" + projectId, legacyId + ":" + index),
    survey_event_id: surveyId,
    household_id: householdId,
    original_filename: r.filename ?? null,
    has_embedded_thumbnail: typeof r.thumb === "string" && r.thumb.startsWith("data:image/"),
    folder: r.folder ?? "Khảo sát chung",
    migration_status: "not-uploaded"
  });
  if (coordinateStatus === "conflict-review") warnings.push({
    index, code: "GPS_CONFLICT", legacyId, delta_m: r.delta_m ?? null,
    message: "Retain EXIF and device GPS separately; do not auto-select or overwrite."
  });
  if (isFlood(r.kind)) warnings.push({
    index, code: "FLOOD_FEATURE_SEPARATION",
    message: "Map as a flood observation/feature, not as a household pin."
  });
  if (isHouse(r.kind) && !r.house) warnings.push({
    index, code: "HOUSEHOLD_IDENTITY_UNCONFIRMED",
    legacyId, message: "Create a provisional household candidate; do not merge by proximity."
  });
  if (!r.surveyGroup) warnings.push({
    index, code: "MISSING_SURVEY_GROUP", legacyId,
    message: "Preserve null; request classification during data review, do not infer silently."
  });
}

const report = {
  preview_only: true,
  database_written: false,
  source_file: input,
  project: envelope.project ?? "NAM PHUOC 2027",
  source_schema: envelope.schema ?? "legacy-array",
  source_record_count: envelope.records.length,
  households: [...households.values()],
  surveys,
  media,
  folders: Array.isArray(envelope.folders) ? envelope.folders : [],
  summary: {
    household_candidates: households.size,
    coded_household_candidates: [...households.values()].filter(x => x.legacy_code).length,
    provisional_uncoded_households: [...households.values()].filter(x => !x.legacy_code && x.identity_status === "provisional-uncoded-record").length,
    non_household_records: surveys.filter(x => !x.household_id).length,
    records_with_gps: surveys.filter(x => x.coordinate).length,
    gps_conflicts: surveys.filter(x => x.coordinate_status === "conflict-review").length,
    media_assets: media.length,
    assets_with_thumbnail: media.filter(x => x.has_embedded_thumbnail).length,
    records_missing_survey_group: surveys.filter(x => !x.survey_group).length,
    warnings: warnings.length
  },
  warnings
};
const json = JSON.stringify(report, null, 2);
if (output) fs.writeFileSync(output, json + "\n", { flag: "wx" });
else process.stdout.write(json + "\n");
console.error(`Preview generated: ${report.summary.household_candidates} household candidates, ${report.summary.gps_conflicts} GPS conflicts. No database writes performed.`);
