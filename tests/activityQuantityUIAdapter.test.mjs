import test from "node:test";
import assert from "node:assert/strict";
import {
  activityQuantityAmount,
  applyActivityQuantitySave,
  buildActivityQuantitySaveRequest,
  makeActivityQuantityContextKey,
  mergeActivityQuantityContext,
  normalizeActivityQuantityInput,
} from "../src/utils/activityQuantityUI.js";

const activity = (id, extra = {}) => ({ activityPlanId: id, activityName: id, fixedPrice: 1200, recordExists: false, quantity: null, revision: null, ...extra });
const context = { brandId: "cyj", storeId: "台北", operationalDate: "2026-11-23" };

test("save acknowledgement preserves a newer draft and updates its server revision", () => {
  const current = { draft: "7", dirty: true, revision: 2, requestId: "old", saveState: "saving" };
  const next = applyActivityQuantitySave(current, { quantity: 4, revision: 3 }, "4");
  assert.deepEqual([next.draft, next.revision, next.dirty, next.requestId, next.saveState], ["7", 3, true, "", "idle"]);
  const prepared = buildActivityQuantitySaveRequest({ row: { ...next, activityPlanId: "plan" }, context });
  assert.equal(prepared.request.quantity, 7);
  assert.equal(prepared.request.expectedRevision, 3);
  assert.notEqual(prepared.requestId, "old");
  const unchanged = applyActivityQuantitySave({ ...current, draft: "4" }, { quantity: 4, revision: 3 }, "4");
  assert.deepEqual([unchanged.draft, unchanged.dirty, unchanged.saveState], ["4", false, "saved"]);
});

test("context identity binds brand, store and operational date", () => {
  assert.notEqual(makeActivityQuantityContextKey(context), makeActivityQuantityContextKey({ ...context, storeId: "台中" }));
  assert.notEqual(makeActivityQuantityContextKey(context), makeActivityQuantityContextKey({ ...context, operationalDate: "2026-11-24" }));
});

test("stored zero is preserved, blank remains unsubmitted, and amount is local-only", () => {
  const rows = mergeActivityQuantityContext([activity("zero", { recordExists: true, quantity: 0, revision: 4 }), activity("empty")]);
  assert.deepEqual([rows.zero.draft, rows.zero.revision, rows.empty.draft, rows.empty.revision], ["0", 4, "", 0]);
  assert.equal(activityQuantityAmount(rows.zero.draft, rows.zero.fixedPrice), 0);
  assert.equal(activityQuantityAmount(rows.empty.draft, rows.empty.fixedPrice), null);
  assert.equal(activityQuantityAmount("3", 1200), 3600);
});

test("only non-negative integer input is accepted", () => {
  assert.equal(normalizeActivityQuantityInput("0"), "0");
  assert.equal(normalizeActivityQuantityInput("12"), "12");
  assert.equal(normalizeActivityQuantityInput(""), "");
  assert.equal(normalizeActivityQuantityInput("1.5"), null);
  assert.equal(normalizeActivityQuantityInput("-1"), null);
});

test("same-context refresh preserves dirty drafts and their idempotency key", () => {
  const previous = { plan: { ...mergeActivityQuantityContext([activity("plan")]).plan, draft: "7", revision: 2, requestId: "aq_retry_key_123", dirty: true, saveState: "error", saveError: "network" } };
  const merged = mergeActivityQuantityContext([activity("plan", { recordExists: true, quantity: 1, revision: 3 })], previous);
  assert.deepEqual([merged.plan.draft, merged.plan.revision, merged.plan.requestId, merged.plan.dirty], ["7", 2, "aq_retry_key_123", true]);
  const replaced = mergeActivityQuantityContext([activity("plan", { recordExists: true, quantity: 1, revision: 3 })], previous, { replaceDrafts: true });
  assert.deepEqual([replaced.plan.draft, replaced.plan.revision, replaced.plan.requestId, replaced.plan.dirty], ["1", 3, "", false]);
});

test("save request preserves revision and retry identity without turning blank into zero", () => {
  const row = { ...mergeActivityQuantityContext([activity("plan", { recordExists: true, quantity: 0, revision: 5 })]).plan, draft: "4", requestId: "aq_stable_retry_123" };
  const prepared = buildActivityQuantitySaveRequest({ row, context });
  assert.deepEqual(prepared.request, { action: "record_quantity", planId: "plan", storeId: "台北", operationalDate: "2026-11-23", quantity: 4, expectedRevision: 5, reportRequestId: "aq_stable_retry_123" });
  assert.equal(buildActivityQuantitySaveRequest({ row: { ...row, draft: "" }, context }), null);
});

test("the activity adapter stays outside the existing financial daily-report writer", async () => {
  const source = await (await import("node:fs/promises")).readFile(new URL("../src/components/InputView.jsx", import.meta.url), "utf8");
  const financialWriter = source.slice(source.indexOf("const handleFinalSubmit"), source.indexOf("const renderField"));
  assert.match(source, /manageActivityQuantityAction/);
  assert.match(source, /活動銷售回報/);
  assert.doesNotMatch(financialWriter, /activityQuantity|record_quantity|read_quantity_context/);
});

test('unreported activities submit explicit zero while existing unchanged records are skipped', async () => {
  const {activityQuantitySubmissionRows,applyActivityQuantitySave}=await import('../src/utils/activityQuantityUI.js');
  const rows={new:{activityPlanId:'new',draft:'',recordExists:false,dirty:false},existing:{activityPlanId:'existing',draft:'0',recordExists:true,dirty:false},changed:{activityPlanId:'changed',draft:'3',recordExists:true,dirty:true}};
  assert.deepEqual(activityQuantitySubmissionRows(rows).map(r=>[r.activityPlanId,r.draft]),[['new','0'],['changed','3']]);
  const saved=applyActivityQuantitySave(rows.new,{quantity:0,revision:1},'');
  assert.equal(saved.recordExists,true);assert.equal(saved.draft,'0');assert.deepEqual(activityQuantitySubmissionRows({saved}).map(r=>[r.activityPlanId,r.draft]),[['new','0']]);
});
