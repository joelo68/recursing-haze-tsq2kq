import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { activityPerformanceContextKey, buildPerformanceRequest, displayAchievementRate, displayReportedAmount, displayReportedQuantity, monthRange } from "../src/utils/activityPerformanceUI.js";

const published = { id: "plan-1", brandId: "cyj", status: "published", revision: 2, startDate: "2026-11-26", endDate: "2026-12-03" };

test("only a same-brand published plan creates a bounded performance request", () => {
  assert.deepEqual(buildPerformanceRequest({ plan: published, brandId: "cyj", month: "2026-11" }), { action: "read_plan_performance", planId: "plan-1", startDate: "2026-11-26", endDate: "2026-11-30" });
  assert.deepEqual(buildPerformanceRequest({ plan: published, brandId: "cyj", month: "2026-12" }), { action: "read_plan_performance", planId: "plan-1", startDate: "2026-12-01", endDate: "2026-12-03" });
  assert.equal(buildPerformanceRequest({ plan: published, brandId: "cyj", month: "2027-01" }), null);
  assert.equal(buildPerformanceRequest({ plan: { ...published, status: "draft" }, brandId: "cyj", month: "2026-11" }), null);
  assert.equal(buildPerformanceRequest({ plan: published, brandId: "anniu", month: "2026-11" }), null);
  assert.deepEqual(monthRange("2026-02"), { startDate: "2026-02-01", endDate: "2026-02-28" });
});

test("valid zero remains visible while amounts carry currency and null stays unreported", () => {
  assert.equal(displayReportedQuantity(0), "0"); assert.equal(displayReportedAmount(0), "$0");
  assert.equal(displayReportedQuantity(null), "尚未回報"); assert.equal(displayReportedAmount(null), "—");
  assert.equal(displayAchievementRate(0.125), "12.5%"); assert.equal(displayAchievementRate(null), "—");
});

test("context key changes for brand, plan revision, plan, or month", () => {
  const base = activityPerformanceContextKey({ brandId: "cyj", planId: "a", planRevision: 1, month: "2026-11" });
  for (const input of [{ brandId: "anniu", planId: "a", planRevision: 1, month: "2026-11" }, { brandId: "cyj", planId: "a", planRevision: 2, month: "2026-11" }, { brandId: "cyj", planId: "b", planRevision: 1, month: "2026-11" }, { brandId: "cyj", planId: "a", planRevision: 1, month: "2026-10" }]) assert.notEqual(activityPerformanceContextKey(input), base);
});

test("adapter is explicit user-action API transport without Firestore listener or write", () => {
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
  const component = fs.readFileSync(path.join(root, "src/components/ActivityPerformancePanel.jsx"), "utf8");
  const utility = fs.readFileSync(path.join(root, "src/utils/activityPerformanceUI.js"), "utf8");
  const app = fs.readFileSync(path.join(root, "src/App.jsx"), "utf8");
  assert.match(utility, /read_plan_performance/); assert.match(component, /活動銷售金額（試算）/); assert.match(component, /匯出 CSV/);
  assert.doesNotMatch(component, /onSnapshot|addDoc|setDoc|updateDoc|deleteDoc|setInterval/);
  assert.match(app, /manageActivityPerformanceAction/); assert.match(app, /ACTIVITY_PERFORMANCE_ENDPOINT/);
});
