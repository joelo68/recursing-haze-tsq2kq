import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { createActivityPerformanceAuthorityFunctions } = require("../functions/activityPerformanceAuthority.js");

const planPath = (brandId, planId) => brandId === "cyj"
  ? `artifacts/default-app-id/public/data/activity_sales/v1/plans/${planId}`
  : `brands/${brandId}/activity_sales/v1/plans/${planId}`;

function environment({ brandId = "cyj", roleId = "director", grants = ["view"], trusted = true, claims = true, plan = {}, quantities = [], managerPage = false } = {}) {
  const planId = "plan-1";
  const records = new Map([[planPath(brandId, planId), {
    brandId, status: "published", revision: 3, name: "春季活動", fixedUnitPrice: 100, startDate: "2026-11-01", endDate: "2026-11-30",
    applicableStoreIds: ["台北", "台中"], targetGroupsByStoreId: { 台北: 0, 台中: 10 }, ...plan,
  }]]);
  quantities.forEach((value, index) => records.set(`${planPath(brandId, planId)}/quantities/q${index + 1}`, structuredClone(value)));
  const planRef = (key) => ({
    key,
    id: key.split("/").pop(),
    get: async () => ({ exists: records.has(key), data: () => structuredClone(records.get(key) || {}) }),
    collection: (name) => {
      const prefix = `${key}/${name}/`;
      const docs = () => [...records.entries()].filter(([entry]) => entry.startsWith(prefix) && !entry.slice(prefix.length).includes("/"))
        .map(([entry, value]) => ({ id: entry.slice(prefix.length), data: () => structuredClone(value) }));
      const query = { where: () => query, orderBy: () => query, limit: () => query, get: async () => ({ docs: docs() }) };
      return query;
    },
  });
  const db = {
    collection: (key) => ({
      doc: (id) => {
        if (key === "brands") return { collection: (name) => ({ doc: (value) => ({ collection: (child) => ({ doc: (childId) => planRef(`brands/${id}/${name}/${value}/${child}/${childId}`) }) }) }) };
        return planRef(`${key}/${id}`);
      },
    }),
  };
  const factory = createActivityPerformanceAuthorityFunctions({
    admin: {}, db, onRequest: (_options, handler) => handler,
    requireFirebaseRequestAuth: async () => ({ ok: true, decoded: { drcyjIdentity: true, brandId, roleId, accountId: "director-1" } }),
    validateApplicationClaims: () => ({ ok: claims, mode: "application_identity" }),
    verifyTrustedApplicationActor: async () => ({ ok: trusted, actorAccountId: "director-1", actorRole: roleId, credential: { directorLevel: "super_admin" } }),
    getBrandCollection: () => ({ where: () => ({ limit: () => ({ get: async () => ({ docs: [] }) }) }) }),
    getBrandSettingDoc: (_db, _brand, name) => ({ get: async () => ({ exists: true, data: () => name === "org_structure" ? { managers: { "director-1": ["台北"], other: ["台中"] } } : { manager: managerPage ? ["activity-plans"] : [], activitySalesActionsByRole: { [roleId]: grants } } }) }),
  });
  const call = async (body = {}) => {
    const response = { statusCode: 200, payload: null, status(code) { this.statusCode = code; return this; }, json(value) { this.payload = value; return value; } };
    await factory.manageActivityPerformance({ method: "POST", body: { action: "read_plan_performance", brandId, planId, startDate: "2026-11-01", endDate: "2026-11-30", actor: { deviceId: "device" }, ...body } }, response);
    return response;
  };
  return { call, records };
}

test("published plan returns reported quantities, distinguishes valid zero from missing, and does not write", async () => {
  const env = environment({ quantities: [
    { brandId: "cyj", planId: "plan-1", storeId: "台北", operationalDate: "2026-11-02", quantity: 0, revision: 1 },
    { brandId: "cyj", planId: "plan-1", storeId: "台北", operationalDate: "2026-11-03", quantity: 3, revision: 2 },
  ] });
  const before = structuredClone([...env.records.entries()]);
  const result = await env.call();
  assert.equal(result.statusCode, 200); assert.equal(result.payload.performance.source, "reported_activity_quantity");
  const taipei = result.payload.performance.stores.find((row) => row.storeId === "台北");
  const taichung = result.payload.performance.stores.find((row) => row.storeId === "台中");
  assert.deepEqual({ quantity: taipei.reportedQuantity, amount: taipei.reportedAmount, target: taipei.targetAmount, revision: taipei.quantityRevisionMax }, { quantity: 3, amount: 300, target: 0, revision: 2 });
  assert.deepEqual({ quantity: taichung.reportedQuantity, amount: taichung.reportedAmount }, { quantity: null, amount: null });
  assert.equal(result.payload.performance.totals.reportedQuantity, 3);
  assert.equal(result.payload.performance.totals.targetQuantity, 10);
  assert.equal(taipei.rank, null);
  assert.deepEqual([...env.records.entries()], before);
});

test("performance returns target achievement and competition ranks without ranking unreported or zero-target stores", async () => {
  const env = environment({ plan: { targetGroupsByStoreId: { 台北: 4, 台中: 10 } }, quantities: [
    { brandId: "cyj", planId: "plan-1", storeId: "台北", operationalDate: "2026-11-02", quantity: 4, revision: 1 },
    { brandId: "cyj", planId: "plan-1", storeId: "台中", operationalDate: "2026-11-02", quantity: 5, revision: 1 },
  ] });
  const result = await env.call();
  const taipei = result.payload.performance.stores.find((row) => row.storeId === "台北");
  const taichung = result.payload.performance.stores.find((row) => row.storeId === "台中");
  assert.deepEqual({ rate: taipei.achievementRate, rank: taipei.rank }, { rate: 1, rank: 1 });
  assert.deepEqual({ rate: taichung.achievementRate, rank: taichung.rank }, { rate: 0.5, rank: 2 });
  assert.equal(result.payload.performance.totals.achievementRate, 0.6428571428571429);
});

test("rejects non-published plans and invalid or over-broad ranges", async () => {
  assert.equal((await environment({ plan: { status: "draft" } }).call()).payload.code, "plan_not_published");
  assert.equal((await environment().call({ startDate: "2026-10-31", endDate: "2026-11-01" })).payload.code, "performance_range_invalid");
  assert.equal((await environment().call({ startDate: "2026-11-01", endDate: "2026-12-01" })).payload.code, "performance_range_invalid");
  assert.equal((await environment({ plan: { startDate: "2026-11-02" } }).call()).payload.code, "performance_range_ineligible");
});

test("uses each brand path without cross-brand leakage", async () => {
  for (const brandId of ["cyj", "anniu", "yibo"]) {
    const result = await environment({ brandId, quantities: [{ brandId, planId: "plan-1", storeId: "台中", operationalDate: "2026-11-04", quantity: 2, revision: 1 }] }).call();
    assert.equal(result.statusCode, 200); assert.equal(result.payload.performance.plan.brandId, brandId);
  }
  assert.equal((await environment().call({ brandId: "anniu" })).payload.code, "auth_required");
});

test("identity, trusted device, Action grant and unverified non-director scope fail closed", async () => {
  assert.equal((await environment({ trusted: false }).call()).payload.code, "trusted_device_required");
  assert.equal((await environment({ claims: false }).call()).payload.code, "identity_invalid");
  assert.equal((await environment({ grants: [] }).call()).statusCode, 200);
  assert.equal((await environment({ roleId: "manager" }).call()).payload.code, "action_permission_denied");
});

test("manager performance contains only assigned stores and scoped totals", async () => {
  const quantities = ["台北", "台中"].map((storeId) => ({ brandId: "cyj", planId: "plan-1", storeId, operationalDate: "2026-11-02", quantity: 2, revision: 1 }));
  const result = await environment({ roleId: "manager", managerPage: true, quantities }).call();
  assert.equal(result.statusCode, 200);
  assert.deepEqual(result.payload.performance.stores.map((row) => row.storeId), ["台北"]);
  assert.equal(result.payload.performance.totals.reportedQuantity, 2);
  const denied = await environment({ roleId: "manager", managerPage: true, plan: { applicableStoreIds: ["台中"] }, quantities }).call();
  assert.equal(denied.statusCode, 404);
});

test("corrupt quantity metadata is rejected instead of being aggregated", async () => {
  const result = await environment({ quantities: [{ brandId: "anniu", planId: "plan-1", storeId: "台北", operationalDate: "2026-11-02", quantity: 1, revision: 1 }] }).call();
  assert.equal(result.statusCode, 409); assert.equal(result.payload.code, "quantity_record_invalid");
});
