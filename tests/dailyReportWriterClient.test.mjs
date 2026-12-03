import test from "node:test";
import assert from "node:assert/strict";
import {
  STORE_DAILY_REPORT_FIELDS,
  parseStoreDailyReportPreflight,
  buildStoreDailyReportSubmit,
  validateStoreDailyReportReadback,
} from "../src/utils/dailyReportWriterClient.mjs";

const f = () => ({
  cash: "1,000", accrual: "200", operationalAccrual: "150", skincareSales: "50",
  skincareRefund: "", traffic: "0", newCustomers: "3", newCustomerClosings: "1", newCustomerSales: "0", refund: "",
});
const parseNumber = (value) => Number(String(value || "0").replace(/,/g, ""));
const preflight = { reportId: "old_legacy_id", exists: true, expectedRevision: 2, expectedFingerprint: "a".repeat(64) };
const info = { preflight, brandId: "cyj", storeName: "CYJ台北店", operationalDate: "2026-11-23", formData: f(), parseNumber };
const norm = (v) => String(v || "").replace(/^CYJ/, "").replace(/店$/, "");

test("preflight contract recognizes original legacy ID, revision and fingerprint", () => {
  assert.deepEqual(parseStoreDailyReportPreflight({ ok: true, preflight }), preflight);
  assert.deepEqual(parseStoreDailyReportPreflight({ ok: true, preflight: {
    reportId: "2026-11-23_CYJ台北店", exists: false, expectedRevision: 0, expectedFingerprint: "",
  }}).expectedRevision, 0);
});

test("preflight rejects malformed ID, revision, brand-agnostic malformed state and missing fingerprint", () => {
  for (const value of [
    { ...preflight, reportId: "bad/path" },
    { ...preflight, expectedRevision: -1 },
    { ...preflight, expectedRevision: 1.5 },
    { ...preflight, expectedFingerprint: "abc" },
    { ...preflight, exists: false },
  ]) {
    assert.throws(() => parseStoreDailyReportPreflight({ ok: true, preflight: value }), /report_preflight_invalid/);
  }
  assert.throws(() => parseStoreDailyReportPreflight({ ok: false, preflight }), /report_preflight_invalid/);
});

test("financial 10-field schema stays intact and blank/zero are effective numeric zero", () => {
  const result = buildStoreDailyReportSubmit(info);
  assert.deepEqual(Object.keys(result.fields), STORE_DAILY_REPORT_FIELDS);
  assert.equal(result.fields.cash, 1000);
  assert.equal(result.fields.refund, 0);
  assert.equal(result.fields.traffic, 0);
  assert.equal(result.fields.accrual, 200);
  assert.equal(result.request.reportId, "old_legacy_id");
  assert.equal(result.request.expectedRevision, 2);
  assert.ok(/^report_[A-Za-z0-9_-]{6,}$/.test(result.requestId));
});

test("ambiguous network response retries use SAME requestId and EXACT same fields", () => {
  const first = buildStoreDailyReportSubmit(info);
  const second = buildStoreDailyReportSubmit({ ...info, pending: first });
  assert.equal(first.requestId, second.requestId);
  assert.deepEqual(first.request, second.request);
});

test("changed form gets a different requestId so old idempotency key cannot validate a new payload", () => {
  const first = buildStoreDailyReportSubmit(info);
  const changed = buildStoreDailyReportSubmit({ ...info, formData: { ...f(), cash: "2,000" }, pending: first });
  assert.notEqual(first.requestId, changed.requestId);
  assert.notEqual(first.signature, changed.signature);
});

test("invalid financial fields and mismatched accrual fail before calling Backend", () => {
  assert.throws(() => buildStoreDailyReportSubmit({ ...info, formData: { ...f(), accrual: "999" } }), /accrual_mismatch/);
  assert.throws(() => buildStoreDailyReportSubmit({ ...info, formData: { ...f(), cash: "-1" } }), /report_field_invalid/);
  assert.throws(() => buildStoreDailyReportSubmit({ ...info, formData: { ...f(), cash: "1.1" } }), /report_field_invalid/);
});

test("readback requires identity, revision, requestId and all 10 financial fields", () => {
  const built = buildStoreDailyReportSubmit(info);
  const result = { ok: true, reportId: preflight.reportId, revision: 3, reportRequestId: built.requestId };
  const verified = {
    ...built.fields, brandId: "cyj", date: "2026-11-23", storeName: "CYJ台北店",
    revision: 3, lastReportRequestId: built.requestId,
  };
  const args = { result, verified, expectedFields: built.fields, brandId: "cyj", storeName: "台北店", operationalDate: "2026-11-23", normalizeStore: norm };
  assert.equal(validateStoreDailyReportReadback(args), true);
  for (const patch of [
    { brandId: "anniu" }, { revision: 4 }, { cash: 900 }, { date: "2026-11-24" },
    { storeName: "CYJ台中店" }, { lastReportRequestId: "other_report_request" },
  ]) assert.equal(validateStoreDailyReportReadback({ ...args, verified: { ...verified, ...patch } }), false);
});
