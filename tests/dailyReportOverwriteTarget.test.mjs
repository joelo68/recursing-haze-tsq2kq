import test from "node:test";
import assert from "node:assert/strict";
import { resolveDailyReportOverwriteTarget as resolve, dailyReportFingerprint } from "../src/utils/dailyReportOverwriteTarget.mjs";

const core = (v = "") => String(v).replace(/^(CYJ|安妞|伊啵)/, "").replace(/店$/, "");
const request = (extra = {}) => ({
  date: "2026-11-20", storeName: "CYJ台北店", brandId: "cyj",
  canonicalId: "2026-11-20_CYJ台北店", rows: [], normalizeStoreName: core,
  ...extra,
});
const record = (id, data = {}) => ({ id, data: {
  date: "2026-11-20", storeName: "CYJ台北店", brandId: "cyj", cash: 100,
  ...data,
} });

test("new report resolves deterministic document id", () => {
  assert.deepEqual(resolve(request()), {
    targetDocId: "2026-11-20_CYJ台北店", existingReportId: null, fingerprint: null,
  });
});
test("legacy ID, same date/store, overwrites legacy document", () => {
  const result = resolve(request({ rows: [record("legacy_A", { storeName: "台北店" })] }));
  assert.equal(result.targetDocId, "legacy_A");
  assert.equal(result.existingReportId, "legacy_A");
});
test("does not match another day or store", () => {
  const result = resolve(request({ rows: [record("other", { date: "2026-11-19" }), record("other_store", { storeName: "台中店" })] }));
  assert.equal(result.existingReportId, null);
});
test("supports slash-formatted historical date", () => {
  const result = resolve(request({ rows: [record("legacy_slash", { date: "2026/11/20" })] }));
  assert.equal(result.targetDocId, "legacy_slash");
});
test("canonical document is recognized even if absent from query", () => {
  const result = resolve(request({ canonicalRecord: record("2026-11-20_CYJ台北店") }));
  assert.equal(result.existingReportId, "2026-11-20_CYJ台北店");
});
test("multiple document IDs for same store/day fail closed", () => {
  assert.throws(() => resolve(request({ rows: [record("legacy_A"), record("legacy_B")] })), /report_duplicate_detected/);
});
test("canonical identity collision fails closed", () => {
  assert.throws(() => resolve(request({ canonicalRecord: record("2026-11-20_CYJ台北店", { date: "2026-11-19" }) })), /report_canonical_collision/);
});
test("cross-brand document in brand collection fails closed", () => {
  assert.throws(() => resolve(request({ rows: [record("legacy_A", { brandId: "anniu" })] })), /report_brand_mismatch/);
});
test("missing store identity fails closed", () => {
  assert.throws(() => resolve(request({ storeName: "" })), /report_target_invalid/);
});
test("revision fingerprint changes when financial values change", () => {
  assert.notEqual(dailyReportFingerprint(record("x").data), dailyReportFingerprint(record("x", { cash: 200 }).data));
});

test("Stage B1 removes Browser broad date query and uses Backend OCC preflight", async () => {
  const { readFileSync } = await import("node:fs");
  const { fileURLToPath } = await import("node:url");
  const { dirname, resolve: resolvePath } = await import("node:path");
  const source = readFileSync(resolvePath(dirname(fileURLToPath(import.meta.url)), "../src/components/InputView.jsx"), "utf8");
  assert.doesNotMatch(source, /rawData\.find\(/);
  assert.doesNotMatch(source, /getDocsFromServer\(/);
  assert.match(source, /parseStoreDailyReportPreflight\(response\)/);
  assert.match(source, /buildStoreDailyReportSubmit\(/);
  assert.match(source, /manageStoreDailyReportAction\(prepared\.request\)/);
  assert.match(source, /validateStoreDailyReportReadback\(/);
});
