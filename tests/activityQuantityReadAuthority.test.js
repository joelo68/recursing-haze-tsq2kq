import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { createActivityQuantityAuthorityFunctions, quantityRecordId } = require("../functions/activityQuantityAuthority.js");

function makeEnv({ scope = { ok: true, brandId: "cyj", storeId: "台北", operationalDate: "2026-11-23", accountId: "manager-1", roleId: "manager" }, plans = [], records = new Map(), failQuery = false } = {}) {
  records.set("artifacts/default-app-id/public/data/store_lifecycle/master", {
    brandId: "cyj", datasetStatus: "READY", stores: {
      台北: { storeKey: "台北", openDate: "2026-01-01", firstEligibleMonth: "2026-01", exemptMonths: [] },
    },
  });
  const ref = (key) => ({ key, id: key.split("/").pop(), collection: (name) => ref(`${key}/${name}`), doc: (id) => ref(`${key}/${id}`), get: async () => ({ exists: records.has(key), data: () => structuredClone(records.get(key) || {}) }) });
  const queryCalls = [];
  const documentsRead = [];
  const makeQuery = (key, filters = [], max = Infinity, after = "") => ({
    where(field, operator, value) {
      return makeQuery(key, [...filters, { field, operator, value }], max, after);
    },
    orderBy() { return makeQuery(key, filters, max, after); },
    limit(value) { return makeQuery(key, filters, value, after); },
    startAfter(doc) { return makeQuery(key, filters, max, doc.id); },
        get: async () => {
          if (failQuery) throw new Error("read_failed");
          queryCalls.push(filters);
          const matching = plans.filter(({ data, id }) => id > after && filters.every(({ field, operator, value }) => {
            const actual = data[field];
            if (operator === "==") return actual === value;
            if (operator === "array-contains") return Array.isArray(actual) && actual.includes(value);
            if (operator === "<=") return actual <= value;
            if (operator === ">=") return actual >= value;
            throw new Error(`unexpected_query_operator:${operator}`);
          })).sort((a, b) => a.id.localeCompare(b.id));
          documentsRead.push(matching.slice(0, max).length);
          return {
            docs: matching.slice(0, max).map(({ id, data }) => ({
              id,
              ref: ref(`${key}/${id}`),
              data: () => structuredClone(data),
            })),
          };
        },
  });
  const db = {
    collection: (key) => ({
      doc: (id) => ref(`${key}/${id}`),
      where: (field, operator, value) =>
        makeQuery(key, [{ field, operator, value }]),
    }),
    runTransaction: async () => {},
  };
  const factory = createActivityQuantityAuthorityFunctions({ admin: { firestore: { FieldValue: { serverTimestamp: () => "SERVER" } } }, db, onRequest: (_o, handler) => handler, requireFirebaseRequestAuth: async () => ({ ok: true, decoded: { drcyjIdentity: true } }), resolveStoreScope: async ({ brandId, storeId, operationalDate }) => scope?.ok ? { ...scope, brandId, storeId, operationalDate } : scope });
  const call = async (overrides = {}) => { const response = { statusCode: 200, body: null, status(code) { this.statusCode = code; return this; }, json(value) { this.body = value; return value; } }; await factory.manageActivityQuantity({ method: "POST", body: { action: "read_quantity_context", brandId: "cyj", storeId: "台北", operationalDate: "2026-11-23", actor: { roleId: "forged", accessibleStores: ["台中"] }, ...overrides } }, response); return response; };
  return { call, records, queryCalls, documentsRead };
}

const published = (id, extra = {}) => ({ id, data: { brandId: "cyj", status: "published", name: id, fixedUnitPrice: 1000, publishedAtText: "2026-11-19T00:00:00.000Z", startDate: "2026-11-20", endDate: "2026-11-25", applicableStoreIds: ["台北"], ...extra } });

test("returns only eligible published plans and distinguishes absent record from stored zero", async () => {
  const plans = [published("plan-a", { startDate: "2026-11-23" }), published("plan-zero", { endDate: "2026-11-23" }), published("draft", { status: "draft" }), published("before", { endDate: "2026-11-22" }), published("after", { startDate: "2026-11-24" }), published("other-store", { applicableStoreIds: ["台中"] })];
  const env = makeEnv({ plans }); const zeroId = quantityRecordId({ planId: "plan-zero", storeId: "台北", operationalDate: "2026-11-23" });
  env.records.set(`artifacts/default-app-id/public/data/activity_sales/v1/plans/plan-zero/quantities/${zeroId}`, { brandId: "cyj", planId: "plan-zero", storeId: "台北", operationalDate: "2026-11-23", quantity: 0, revision: 3 });
  const result = await env.call();
  assert.equal(result.statusCode, 200); assert.equal(result.body.activities.length, 2);
  assert.deepEqual(result.body.activities.find((row) => row.activityPlanId === "plan-a").recordExists, false);
  const zero = result.body.activities.find((row) => row.activityPlanId === "plan-zero"); assert.deepEqual([zero.recordExists, zero.quantity, zero.revision], [true, 0, 3]);
});

test("scope, malformed records, cross-brand records and authority read failure fail closed", async () => {
  assert.equal((await makeEnv({ scope: { ok: false, code: "trainer_store_scope_unavailable" }, plans: [published("plan-a")] }).call()).body.code, "trainer_store_scope_unavailable");
  const corrupt = makeEnv({ plans: [published("plan-a")] }); const id = quantityRecordId({ planId: "plan-a", storeId: "台北", operationalDate: "2026-11-23" });
  corrupt.records.set(`artifacts/default-app-id/public/data/activity_sales/v1/plans/plan-a/quantities/${id}`, { brandId: "anniu", planId: "plan-a", storeId: "台北", operationalDate: "2026-11-23", quantity: 0, revision: 1 });
  assert.equal((await corrupt.call()).body.code, "quantity_record_corrupt");
  assert.equal((await makeEnv({ plans: [published("plan-a")], failQuery: true }).call()).body.code, "activity_quantity_failed");
});

test("read command is presentation-only and does not write financial report fields", async () => {
  const source = await (await import("node:fs/promises")).readFile(new URL("../functions/activityQuantityAuthority.js", import.meta.url), "utf8");
  assert.match(source, /read_quantity_context/); assert.doesNotMatch(source, /daily_reports|formalNetCash|operationalAccrual/);
});

test("database filters by report date while store eligibility remains enforced", async () => {
  const otherStores = Array.from({ length: 60 }, (_, i) => published(`other-${i}`, { applicableStoreIds: ["台中"] }));
  const env = makeEnv({ plans: [...otherStores, published("target")] });
  const result = await env.call({ storeId: "DR.台北店" });
  assert.equal(result.statusCode, 200);
  assert.deepEqual(result.body.activities.map((row) => row.activityPlanId), ["target"]);
  assert.deepEqual(env.queryCalls[0], [
    { field: "startDate", operator: "<=", value: "2026-11-23" },
    { field: "endDate", operator: ">=", value: "2026-11-23" },
  ]);
});

test("historical activities do not consume the current date limit across pages", async () => {
  const history = Array.from({ length: 120 }, (_, i) => published(`old-${String(i).padStart(3, "0")}`, {startDate:"2025-01-01",endDate:"2025-01-31"}));
  const env = makeEnv({ plans: [...history, published("current")] });
  const result = await env.call();
  assert.equal(result.statusCode, 200);
  assert.deepEqual(result.body.activities.map((row) => row.activityPlanId), ["current"]);
  assert.equal(env.queryCalls.length, 1);
  assert.deepEqual(env.documentsRead, [1]);
});

test("database query still rejects more than 50 activities for one store", async () => {
  const plans = Array.from({ length: 51 }, (_, i) => published(`target-${i}`));
  const result = await makeEnv({ plans }).call();

  assert.equal(result.statusCode, 409);
  assert.equal(result.body.code, "eligible_plan_query_too_broad");
});

test("read context follows activity dates and expired lifecycle scope", async () => {
  const futurePublished = published("delayed", { publishedAtText: "2026-11-23T01:00:00.000Z" });
  const expected = published("eligible");
  const env = makeEnv({ plans: [futurePublished, expected] });
  const result = await env.call();
  assert.equal(result.statusCode, 200);
  assert.deepEqual(result.body.activities.map((row) => row.activityPlanId), ["delayed", "eligible"]);
  env.records.set("artifacts/default-app-id/public/data/store_lifecycle/master", { brandId: "cyj", datasetStatus: "READY", stores: { 台北: { firstEligibleMonth: "2026-01", openDate: "2026-01-01", lastEligibleMonth: "2026-11", closeDate: "2026-11-20", exemptMonths: [] } } });
  const denied = await env.call();
  assert.equal(denied.statusCode, 403);
  assert.equal(denied.body.code, "lifecycle_date_ineligible");
});


test("cross-month plans and historical store participation respect the selected date", async () => {
  const plans = [
    published("cross", {startDate:"2026-10-29",endDate:"2026-12-05", applicableStoreIds:["台中"], participationStoreIds:["台北","台中"], participationPeriods:[{storeId:"台北",startDate:"2026-11-02",endDate:"2026-11-24"},{storeId:"台中",startDate:"2026-10-29",endDate:null}]}),
    published("not-yet", {participationPeriods:[{storeId:"台北",startDate:"2026-11-24",endDate:null}]}),
    published("removed", {participationPeriods:[{storeId:"台北",startDate:"2026-11-20",endDate:"2026-11-22"}]}),
  ];
  const result = await makeEnv({plans}).call();
  assert.equal(result.statusCode, 200);
  assert.deepEqual(result.body.activities.map(x=>x.activityPlanId), ["cross"]);
});

test("date query paginates without letting other stores consume the eligible limit", async () => {
  const other = Array.from({length:150}, (_,i) => published(`other-${String(i).padStart(3,'0')}`, { applicableStoreIds:['台中'] }));
  const env=makeEnv({plans:[...other,published('target')]});
  const result=await env.call();
  assert.equal(result.statusCode,200);
  assert.deepEqual(result.body.activities.map(row=>row.activityPlanId),['target']);
  assert.equal(env.queryCalls.length,2);
  assert.deepEqual(env.documentsRead,[100,51]);
});

test("unrelated store malformed history does not break the authorized store", async () => {
  const env=makeEnv({plans:[published('other',{applicableStoreIds:['台中'],participationStoreIds:['台中'],participationPeriods:[{storeId:'台中',startDate:'bad',endDate:null}]}),published('target')]});
  const result=await env.call();
  assert.equal(result.statusCode,200);
  assert.deepEqual(result.body.activities.map(row=>row.activityPlanId),['target']);
});
