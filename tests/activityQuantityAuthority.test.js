import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { createActivityQuantityAuthorityFunctions } = require("../functions/activityQuantityAuthority.js");

function makeEnv({ scope = { ok: true, brandId: "cyj", storeId: "台北", operationalDate: "2026-11-23", accountId: "manager-1", roleId: "manager" }, plan = {}, records = new Map() } = {}) {
  const planData = { brandId: "cyj", status: "published", revision: 2, publishedAtText: "2026-10-30T08:00:00.000Z", startDate: "2026-11-01", endDate: "2026-11-30", applicableStoreIds: ["台北"], ...plan };
  records.set("artifacts/default-app-id/public/data/activity_sales/v1/plans/plan-1", planData);
  records.set("artifacts/default-app-id/public/data/store_lifecycle/master", {
    brandId: "cyj", datasetStatus: "READY", stores: {
      台北: { storeKey: "台北", openDate: "2026-01-01", firstEligibleMonth: "2026-01", exemptMonths: [] },
    },
  });
  const ref = (key) => ({ key, id: key.split("/").pop(), collection: (name) => ref(`${key}/${name}`), doc: (id) => ref(`${key}/${id}`), get: async () => ({ exists: records.has(key), data: () => structuredClone(records.get(key) || {}) }) });
  const db = {
    collection: (key) => ({ doc: (id) => ref(`${key}/${id}`) }),
    runTransaction: async (work) => {
      const writes = []; const transaction = {
        get: async (target) => ({ exists: records.has(target.key), data: () => structuredClone(records.get(target.key) || {}) }),
        create: (target, value) => writes.push([target.key, structuredClone(value)]),
        set: (target, value, options) => writes.push([target.key, options?.merge ? { ...(records.get(target.key) || {}), ...structuredClone(value) } : structuredClone(value)]),
        update: (target, value) => writes.push([target.key, { ...(records.get(target.key) || {}), ...structuredClone(value) }]),
      }; await work(transaction); writes.forEach(([key, value]) => records.set(key, value));
    },
  };
  const factory = createActivityQuantityAuthorityFunctions({ admin: { firestore: { FieldValue: { serverTimestamp: () => "SERVER" } } }, db, onRequest: (_options, handler) => handler, requireFirebaseRequestAuth: async () => ({ ok: true, decoded: { drcyjIdentity: true } }), resolveStoreScope: async ({ brandId, storeId, operationalDate }) => scope?.ok ? { ...scope, brandId, storeId, operationalDate } : scope, now: () => new Date("2026-11-23T08:00:00.000Z") });
  const call = async (overrides = {}) => { const response = { statusCode: 200, payload: null, status(code) { this.statusCode = code; return this; }, json(value) { this.payload = value; return value; } }; await factory.manageActivityQuantity({ method: "POST", body: { action: "record_quantity", brandId: "cyj", planId: "plan-1", storeId: "台北", operationalDate: "2026-11-23", quantity: 0, reportRequestId: "request_123456", expectedRevision: 0, actor: { accountId: "forged", roleId: "director" }, ...overrides } }, response); return response; };
  return { call, records };
}

test("creates zero quantity once, persists brand/path metadata and atomically audits", async () => {
  const env = makeEnv(); const result = await env.call();
  assert.equal(result.statusCode, 200); assert.equal(result.payload.quantity.quantity, 0); assert.equal(result.payload.idempotent, false);
  const values = [...env.records.values()];
  assert.equal(values.filter((row) => row.action === "create_quantity").length, 1);
  assert.equal(values.find((row) => row.schemaVersion === "activity-quantity-v1").updatedBy.accountId, "manager-1");
});

test("idempotency, OCC and unique plan/store/date record prevent duplicate audit", async () => {
  const env = makeEnv(); await env.call();
  assert.equal((await env.call()).payload.idempotent, true);
  assert.equal((await env.call({ reportRequestId: "request_abcdef", expectedRevision: 0, quantity: 2 })).payload.code, "revision_conflict");
  const update = await env.call({ reportRequestId: "request_abcdef", expectedRevision: 1, quantity: 2 });
  assert.equal(update.payload.quantity.revision, 2); assert.equal(update.payload.quantity.quantity, 2);
  assert.equal([...env.records.values()].filter((row) => /quantity$/.test(row.action || "")).length, 2);
});

test("published-plan, plan date/store/brand and scope are all fail-closed", async () => {
  assert.equal((await makeEnv({ scope: { ok: false, code: "trainer_store_scope_unavailable" } }).call()).payload.code, "trainer_store_scope_unavailable");
  assert.equal((await makeEnv({ plan: { status: "draft" } }).call()).payload.code, "plan_not_published");
  assert.equal((await makeEnv({ plan: { applicableStoreIds: ["台中"] } }).call()).payload.code, "plan_store_ineligible");
  assert.equal((await makeEnv().call({ operationalDate: "2026-12-01" })).payload.code, "plan_date_ineligible");
  const otherBrand = makeEnv();
  otherBrand.records.set("brands/anniu/store_lifecycle/master", { brandId: "anniu", datasetStatus: "READY", stores: {
    台北: { firstEligibleMonth: "2026-01", openDate: "2026-01-01", exemptMonths: [] },
  } });
  assert.equal((await otherBrand.call({ brandId: "anniu" })).payload.code, "plan_missing");
});

test("invalid quantity/client metadata and existing Activity Plan isolation are rejected", async () => {
  assert.equal((await makeEnv().call({ quantity: -1 })).payload.code, "quantity_invalid");
  assert.equal((await makeEnv().call({ quantity: 1.5 })).payload.code, "quantity_invalid");
  assert.equal((await makeEnv().call({ quantityRecord: { revision: 9 } })).payload.code, "client_metadata_not_allowed");
  const fs = await import("node:fs/promises"); const plan = await fs.readFile(new URL("../functions/activityPlanAuthority.js", import.meta.url), "utf8");
  assert.doesNotMatch(plan, /activityQuantityAuthority/);
});


test("missing or blank quantity never becomes valid zero", async () => {
  for (const value of [
    undefined, null, "", "   ", false, true, [], {}
  ]) {
    const env = makeEnv();
    const result = await env.call({ quantity: value });

    assert.equal(
      result.statusCode,
      400,
      JSON.stringify(result.payload)
    );

    assert.equal(
      result.payload.code,
      "quantity_invalid"
    );

    assert.equal(
      [...env.records.values()].filter(
        (row) => row.schemaVersion === "activity-quantity-v1"
      ).length,
      0
    );
  }

  for (const value of [0, "0"]) {
    const result = await makeEnv().call({ quantity: value });

    assert.equal(result.statusCode, 200);
    assert.equal(result.payload.quantity.quantity, 0);
  }
});

test("historical quantity replaces 5 with 3 and keeps exactly one effective record", async () => {
  const env = makeEnv();
  const first = await env.call({ operationalDate: "2026-11-22", quantity: 5, reportRequestId: "backfill_12345" });
  assert.equal(first.statusCode, 200, JSON.stringify(first.payload));
  assert.equal(first.payload.quantity.quantity, 5);
  const second = await env.call({ operationalDate: "2026-11-22", quantity: 3, expectedRevision: 1, reportRequestId: "backfill_67890" });
  assert.equal(second.statusCode, 200, JSON.stringify(second.payload));
  assert.equal(second.payload.quantity.quantity, 3);
  assert.equal(second.payload.quantity.revision, 2);
  const rows = [...env.records.values()].filter((row) => row.schemaVersion === "activity-quantity-v1");
  assert.equal(rows.length, 1);
  assert.equal(rows[0].quantity, 3);
  const audits = [...env.records.values()].filter((row) => /quantity$/.test(row.action || ""));
  assert.equal(audits.length, 2);
  assert.equal(audits[1].before.quantity, 5);
  assert.equal(audits[1].after.quantity, 3);
});

test("activity date range, lifecycle, and closed plan enforce their own contracts", async () => {
  assert.equal((await makeEnv({ plan: { publishedAtText: "2026-11-20T08:00:00.000Z" } }).call({ operationalDate: "2026-11-20" })).statusCode, 200);
  assert.equal((await makeEnv({ plan: { publishedAtText: "" } }).call()).statusCode, 200);
  assert.equal((await makeEnv({ plan: { status: "closed" } }).call()).payload.code, "plan_not_published");
  const env = makeEnv();
  env.records.set("artifacts/default-app-id/public/data/store_lifecycle/master", { brandId: "cyj", datasetStatus: "READY", stores: {
    台北: { storeKey: "台北", firstEligibleMonth: "2026-01", openDate: "2026-01-01", closeDate: "2026-11-20", lastEligibleMonth: "2026-11", exemptMonths: [] },
  } });
  assert.equal((await env.call()).payload.code, "lifecycle_date_ineligible");
});


test("new personal report increases certified source count once; overwrite does not", async () => {
  const { createHash } = await import('node:crypto');
  const env=makeEnv({scope:{ok:true,brandId:'cyj',storeId:'台北',operationalDate:'2026-11-23',accountId:'p',roleId:'therapist'}});
  const key=`artifacts/default-app-id/public/data/activity_sales/v1/plans/plan-1/personal_targets/${createHash('sha256').update('台北').digest('hex')}`;
  env.records.set(key,{brandId:'cyj',planId:'plan-1',storeId:'台北',targets:[],summaryCountVersion:1,summarySourceCount:3});
  assert.equal((await env.call({action:'record_personal_quantity'})).statusCode,200);
  assert.equal(env.records.get(key).summarySourceCount,4);
  assert.equal((await env.call({action:'record_personal_quantity'})).payload.idempotent,true);
  assert.equal(env.records.get(key).summarySourceCount,4);
  assert.equal((await env.call({action:'record_personal_quantity',reportRequestId:'request_update',expectedRevision:1,quantity:2})).statusCode,200);
  assert.equal(env.records.get(key).summarySourceCount,4);
});
