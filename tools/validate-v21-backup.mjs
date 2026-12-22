#!/usr/bin/env node
/**
 * Read-only validator for NAM PHUOC GIS PHOTO-TO-GIS-1.3 JSON backups.
 * Usage: node tools/validate-v21-backup.mjs <backup.json> [--json]
 * No dependencies. Never modifies the input file.
 */
import fs from "node:fs";

const args = process.argv.slice(2);
const jsonOutput = args.includes("--json");
const file = args.find((arg) => !arg.startsWith("--"));
if (!file) {
  console.error("Usage: node tools/validate-v21-backup.mjs <backup.json> [--json]");
  process.exit(2);
}

const errors = [];
const warnings = [];
const stats = {
  file,
  project: null,
  schema: null,
  records: 0,
  folders: 0,
  uniqueIds: 0,
  duplicateIds: 0,
  missingIds: 0,
  withCoordinates: 0,
  withoutCoordinates: 0,
  invalidCoordinates: 0,
  coordinatePairErrors: 0,
  withThumbnail: 0,
  withoutThumbnail: 0,
  thumbnailBytesApprox: 0,
  reviewFlagged: 0,
  unknownTopLevelFields: [],
};

const isObject = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
const isNumber = (v) => typeof v === "number" && Number.isFinite(v);

let parsed;
try {
  const raw = fs.readFileSync(file, "utf8");
  parsed = JSON.parse(raw);
} catch (error) {
  console.error(`Cannot read/parse JSON: ${error.message}`);
  process.exit(2);
}

let records;
let folders = [];
if (Array.isArray(parsed)) {
  records = parsed;
  warnings.push("Legacy top-level array detected; no export envelope metadata is available.");
} else if (isObject(parsed) && Array.isArray(parsed.records)) {
  records = parsed.records;
  stats.project = parsed.project ?? null;
  stats.schema = parsed.schema ?? null;
  folders = parsed.folders ?? [];
  const known = new Set(["project", "schema", "folders", "records"]);
  stats.unknownTopLevelFields = Object.keys(parsed).filter((key) => !known.has(key));
  if (stats.unknownTopLevelFields.length) {
    warnings.push("Unknown top-level fields found; preserve them during migration.");
  }
} else {
  errors.push("Unsupported JSON structure: expected an array or an object containing a records array.");
  records = [];
}

if (!Array.isArray(folders)) {
  errors.push("Envelope field 'folders' must be an array of strings.");
  folders = [];
}
folders.forEach((folder, index) => {
  if (typeof folder !== "string") errors.push(`folders[${index}] is not a string.`);
});
stats.folders = folders.length;
stats.records = records.length;

const ids = new Set();
const allowedRecordKeys = new Set([
  "id", "surveyGroup", "kind", "house", "houseName", "folder", "notes",
  "lat", "lon", "exif", "device", "accuracy", "delta_m", "source",
  "review", "created", "filename", "thumb", "matchedByLocation",
  "edited", "replaced",
]);
const unknownRecordKeys = new Set();

records.forEach((record, index) => {
  const label = `records[${index}]`;
  if (!isObject(record)) {
    errors.push(`${label} must be a JSON object.`);
    return;
  }

  Object.keys(record).forEach((key) => {
    if (!allowedRecordKeys.has(key)) unknownRecordKeys.add(key);
  });

  if (typeof record.id !== "string" || record.id.trim() === "") {
    stats.missingIds++;
    warnings.push(`${label} has no non-empty string id.`);
  } else if (ids.has(record.id)) {
    stats.duplicateIds++;
    errors.push(`Duplicate record id '${record.id}'.`);
  } else {
    ids.add(record.id);
  }

  const hasLat = record.lat !== null && record.lat !== undefined && record.lat !== "";
  const hasLon = record.lon !== null && record.lon !== undefined && record.lon !== "";
  if (hasLat !== hasLon) {
    stats.coordinatePairErrors++;
    errors.push(`${label} has only one of lat/lon.`);
  } else if (!hasLat) {
    stats.withoutCoordinates++;
  } else {
    stats.withCoordinates++;
    if (!isNumber(record.lat) || !isNumber(record.lon) ||
        record.lat < -90 || record.lat > 90 ||
        record.lon < -180 || record.lon > 180) {
      stats.invalidCoordinates++;
      errors.push(`${label} has invalid WGS84 lat/lon values.`);
    }
  }

  if (typeof record.thumb === "string" && record.thumb.startsWith("data:image/")) {
    stats.withThumbnail++;
    // Approximate decoded payload size from base64 length; no image bytes are written.
    const comma = record.thumb.indexOf(",");
    if (comma >= 0) stats.thumbnailBytesApprox += Math.floor((record.thumb.length - comma - 1) * 3 / 4);
  } else {
    stats.withoutThumbnail++;
    if (record.thumb != null && typeof record.thumb !== "string") {
      warnings.push(`${label} has a non-string thumb value.`);
    }
  }

  if (record.review === true) stats.reviewFlagged++;
  if (record.folder != null && typeof record.folder !== "string") {
    warnings.push(`${label} has a non-string folder value.`);
  }
  if (record.created != null && typeof record.created !== "string") {
    warnings.push(`${label} has a non-string created timestamp.`);
  }
  if (record.house != null && typeof record.house !== "string") {
    warnings.push(`${label} has a non-string household code.`);
  }
});

stats.uniqueIds = ids.size;
if (unknownRecordKeys.size) {
  warnings.push(`Unknown record fields detected (preserve them): ${[...unknownRecordKeys].sort().join(", ")}.`);
}
if (stats.duplicateIds) errors.push(`${stats.duplicateIds} duplicate record ID(s) found.`);
if (stats.coordinatePairErrors) errors.push(`${stats.coordinatePairErrors} coordinate pair error(s) found.`);
if (stats.invalidCoordinates) errors.push(`${stats.invalidCoordinates} invalid coordinate record(s) found.`);
if (stats.withoutThumbnail) warnings.push(`${stats.withoutThumbnail} record(s) have no thumbnail; records must still be retained.`);
if (stats.missingIds) warnings.push(`${stats.missingIds} record(s) need stable-ID review before migration.`);

const result = { ok: errors.length === 0, stats, errors, warnings };
if (jsonOutput) {
  console.log(JSON.stringify(result, null, 2));
} else {
  console.log("NAM PHUOC GIS — V2.1 BACKUP VALIDATION");
  console.log("-------------------------------------");
  console.log(`File: ${stats.file}`);
  console.log(`Project/schema: ${stats.project ?? "(legacy array)"} / ${stats.schema ?? "(not supplied)"}`);
  console.log(`Records: ${stats.records} | unique IDs: ${stats.uniqueIds} | folders: ${stats.folders}`);
  console.log(`Coordinates: ${stats.withCoordinates} with / ${stats.withoutCoordinates} without`);
  console.log(`Images: ${stats.withThumbnail} with thumbnail / ${stats.withoutThumbnail} without`);
  console.log(`Approx. embedded thumbnail payload: ${(stats.thumbnailBytesApprox / 1024 / 1024).toFixed(2)} MiB`);
  console.log(`Review flagged: ${stats.reviewFlagged}`);
  for (const warning of warnings) console.warn(`WARNING: ${warning}`);
  for (const error of errors) console.error(`ERROR: ${error}`);
  console.log(errors.length ? "RESULT: FAILED — do not migrate until errors are resolved." : "RESULT: STRUCTURE CHECK PASSED — still compare against the original device export.");
}
process.exit(errors.length ? 1 : 0);
