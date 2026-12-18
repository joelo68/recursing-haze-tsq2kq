import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const { normalizeDraft, normalizePublishedTargets, resolveVerifiedActivityGrants, createActivityPlanAuthorityFunctions } = require("../functions/activityPlanAuthority.js");
const stores = new Set(["台北", "台中"]);
const validDraft = () => ({ name: "春季方案", content: "說明", startDate: "2026-12-01", endDate: "2026-12-31", fixedUnitPrice: 1000, applicableStoreIds: ["台北"], targetGroupsByStoreId: { 台北: 0 }, createRequestId: "request_123456789" });

test("draft contract accepts explicit zero and distinguishes missing target", () => {
  assert.equal(normalizeDraft(validDraft(), stores, { requireCreateId: true }).targetGroupsByStoreId.台北, 0);
  assert.throws(() => normalizeDraft({ ...validDraft(), targetGroupsByStoreId: {} }, stores, { requireCreateId: true }), /每間適用門市/);
  for (const draft of [{ ...validDraft(), fixedUnitPrice: -1 }, { ...validDraft(), fixedUnitPrice: "NaN" }, { ...validDraft(), targetGroupsByStoreId: { 台北: -1 } }, { ...validDraft(), targetGroupsByStoreId: { 台北: 1.5 } }, { ...validDraft(), startDate: "2026-12-31", endDate: "2026-12-01" }]) assert.throws(() => normalizeDraft(draft, stores, { requireCreateId: true }));
  assert.throws(() => normalizeDraft({ ...validDraft(), revision: 99 }, stores, { requireCreateId: true }), /系統欄位/);
  assert.equal(normalizeDraft({ ...validDraft(), content: "" }, stores, { requireCreateId: true }).name, "春季方案");
});

test("backend rejects blank price, invalid calendar dates, unsafe targets and cross-brand stores", () => {
  const make = (changes) => ({ ...validDraft(), ...changes });
  for (const price of ["", "   ", null, undefined, false, [], {}]) {
    assert.throws(() => normalizeDraft(make({ fixedUnitPrice: price }), stores), /統一固定售價/);
  }
  assert.equal(normalizeDraft(make({ fixedUnitPrice: 0 }), stores).fixedUnitPrice, 0);
  assert.equal(normalizeDraft(make({ fixedUnitPrice: "0" }), stores).fixedUnitPrice, 0);
  for (const date of ["2026-02-30", "2026-13-01", "2026-00-12", "2026-11-31", "2026-12-00"]) {
    assert.throws(() => normalizeDraft(make({ startDate: date }), stores), /日期範圍/);
  }
  assert.throws(() => normalizeDraft(make({ targetGroupsByStoreId: { 台北: Number.MAX_SAFE_INTEGER + 1 } }), stores), /非負安全整數/);
  assert.throws(() => normalizeDraft(make({ applicableStoreIds: ["安妞台北店"] }), stores, { brandId: "cyj" }), /品牌不一致/);
  assert.throws(() => normalizeDraft(make({ targetGroupsByStoreId: { "安妞台北店": 0 } }), stores, { brandId: "cyj" }), /品牌不一致/);
  assert.throws(() => normalizeDraft(make({ targetGroupsByStoreId: { 台北: 0, "CYJ台北店": 1 } }), stores, { brandId: "cyj" }), /識別重複/);
});

test("Activity list_drafts requires explicit valid eligibility date", async () => {
  const env = environment();
  const missing = await env.call({ action: "list_drafts" });
  assert.equal(missing.statusCode, 400);
  assert.equal(missing.body.code, "eligibility_date_invalid");
  const valid = await env.call({ action: "list_drafts", startDate: "2026-12-01" });
  assert.equal(valid.statusCode, 200);
  assert.deepEqual(valid.body.eligibleStoreIds, ["台北"]);
});

test("Lifecycle BUILDING and mismatched brand both fail closed before eligible stores", async () => {
  const building = await environment({ lifecycleStatus: "BUILDING" }).call({ action: "list_drafts", startDate: "2026-12-01" });
  assert.equal(building.statusCode, 409);
  assert.equal(building.body.code, "store_scope_unavailable");
  const mismatch = await environment({ lifecycleBrandId: "anniu" }).call({ action: "list_drafts", startDate: "2026-12-01" });
  assert.equal(mismatch.statusCode, 409);
  assert.equal(mismatch.body.code, "store_brand_mismatch");
});

test("Activity entry uses explicit five-role Action grants without a second router or directorLevels fallback", () => {
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
  const app = fs.readFileSync(path.join(root, "src/App.jsx"), "utf8");
  const constants = fs.readFileSync(path.join(root, "src/constants/index.js"), "utf8");
  assert.match(constants, /id: "activity-plans", label: "活動方案"/);
  assert.match(app, /new Set\(\["view", "create", "edit", "publish", "changeTarget", "changeStores", "extend", "terminate", "close", "approveCloseRevision"\]\)/);
  assert.match(app, /<ActivityPlanView \/>/);
  assert.doesNotMatch(app, /activitySalesActionsByRole\?\.directorLevels/);
});

function ref(key, records) { return { key, id: key.split("/").pop(), get: async () => ({ exists: records.has(key), data: () => structuredClone(records.get(key) || {}) }), where: (field, _op, expected) => ({ limit: () => ({ get: async () => { const matches=[...records.entries()].filter(([candidate,value])=>candidate.startsWith(`${key}/`) && !candidate.slice(key.length+1).includes("/") && value[field]===expected); return {empty:matches.length===0,docs:matches.map(([candidate,value])=>({id:candidate.split("/").pop(),data:()=>structuredClone(value)}))}; } }) }), limit: () => ({ get: async () => ({ docs: [...records.entries()].filter(([candidate]) => candidate.startsWith(`${key}/`) && !candidate.slice(key.length + 1).includes("/")).map(([candidate, value]) => ({ id: candidate.split("/").pop(), data: () => structuredClone(value) })) }) }), collection: (name) => ref(`${key}/${name}`, records), doc: (id = `audit-${records.size}`) => ref(`${key}/${id}`, records) }; }
function environment({ grants = ["view", "create", "edit"], roleId = "director", directorLevel = "super_admin", trusted = true, claims = true, active = true, lifecycleBrandId = "cyj", lifecycleStatus = "READY", directorLevelActions = null } = {}) {
  const records = new Map(); const db = {
    collection: (key) => {
      const query = (filters = [], max = 100, after = "") => ({
        where: (field, op, value) => query([...filters, {field, op, value}], max, after),
        orderBy: () => query(filters, max, after),
        limit: (n) => query(filters, n, after),
        startAfter: (row) => query(filters, max, row.id),
        get: async () => {
          const matching = [...records.entries()].filter(([candidate, value]) => candidate.startsWith(`${key}/`) && !candidate.slice(key.length + 1).includes("/") && filters.every(({field,op,value:expected}) => typeof value[field] === "string" && (op === "<=" ? value[field] <= expected : value[field] >= expected))).sort(([a, av], [b, bv]) => String(av.startDate).localeCompare(String(bv.startDate)) || String(av.endDate).localeCompare(String(bv.endDate)) || a.localeCompare(b));
          const offset = after ? matching.findIndex(([candidate]) => candidate.split("/").pop() === after) + 1 : 0;
          return { docs: matching.slice(offset, offset + max).map(([candidate, value]) => ({ id: candidate.split("/").pop(), data: () => structuredClone(value) })) };
        }
      });
      return { doc: (id) => ref(`${key}/${id}`, records), where: (field,op,value) => query([{field,op,value}]) };
    },
    runTransaction: async (work) => { const writes = []; await work({ get: (target) => target.get(), create: (target, value) => writes.push([target.key, structuredClone(value)]), update: (target, value) => writes.push([target.key, { ...(records.get(target.key) || {}), ...structuredClone(value) }]) }); writes.forEach(([key, value]) => records.set(key, value)); },
  };
  const collection = (_db, _brand, name) => name === "store_lifecycle" ? { doc: () => ({ get: async () => ({ exists: true, data: () => ({ brandId: lifecycleBrandId, datasetStatus: lifecycleStatus, stores: { 台北: { storeKey: "台北", firstEligibleMonth: "2026-01", openDate: "2026-01-01", exemptMonths: [] } } }) }) }) } : { doc: () => ref(name, records), where: (...args) => ref(name, records).where(...args) };
  const setting = (_db, _brand, name) => ({ get: async () => ({ exists: true, data: () => name === "org_structure"
    ? { managers: { "director-1": ["台北", "新店"], other: ["台中"] } }
    : { manager: ["activity-plans"], activitySalesActionsByRole: { [roleId]: grants }, directorLevels: directorLevelActions || { operation_admin: ["dashboard", "activity-plans"], finance_admin: ["dashboard"], viewer: ["dashboard"] } } }) });
  const factory = createActivityPlanAuthorityFunctions({ admin: { firestore: { FieldValue: { serverTimestamp: () => "SERVER" } } }, db, onRequest: (_o, handler) => handler, requireFirebaseRequestAuth: async () => ({ ok: true, uid: "uid", decoded: { drcyjIdentity: true, identityVersion: "application-identity-v1", brandId: "cyj", roleId, accountId: "director-1" } }), validateApplicationClaims: () => ({ ok: claims, mode: "application_identity" }), verifyTrustedApplicationActor: async () => ({ ok: trusted && active, actorAccountId: "director-1", actorRole: roleId, actorName: "測試主管", credential: { directorLevel } }), getBrandCollection: collection, getBrandSettingDoc: setting, resolveStores: () => [{ storeKey: "台北" }], clock: () => new Date("2026-12-01T04:00:00Z") });
  const call = async (body) => { const response = { statusCode: 200, body: null, status(code) { this.statusCode = code; return this; }, json(value) { this.body = value; return value; } }; await factory.manageActivityPlan({ method: "POST", body: { brandId: "cyj", actor: { roleId, accountId: "director-1", deviceId: "device", credentialPassword: "test" }, ...body } }, response); return response; };
  return { call, records };
}

test("trusted canonical five-role grants create, idempotently retry, read, edit and reject stale/cross-brand requests", async () => {
  const env = environment(); const created = await env.call({ action: "create_draft", draft: validDraft() });
  assert.equal(created.statusCode, 200); assert.equal(created.body.plan.targetGroupsByStoreId.台北, 0);
  assert.equal((await env.call({ action: "create_draft", draft: validDraft() })).body.idempotent, true);
  assert.equal((await env.call({ action: "create_draft", draft: { ...validDraft(), name: "不同" } })).body.code, "idempotency_conflict");
  const read = await env.call({ action: "read_draft", planId: created.body.plan.id, startDate: validDraft().startDate }); assert.equal(read.statusCode, 200, JSON.stringify(read.body)); assert.equal(read.body.plan.name, "春季方案");
  const edited = await env.call({ action: "edit_draft", planId: created.body.plan.id, expectedRevision: 1, draft: { ...validDraft(), content: "更新" } }); assert.equal(edited.body.plan.revision, 2);
  assert.equal((await env.call({ action: "edit_draft", planId: created.body.plan.id, expectedRevision: 1, draft: validDraft() })).body.code, "revision_conflict");
  assert.equal((await env.call({ action: "read_draft", brandId: "anniu", planId: created.body.plan.id })).statusCode, 403);
});

test("identity, trusted device, and missing role action never grant Activity access", async () => {
  for (const env of [environment({ trusted: false }), environment({ claims: false })]) {
    const result = await env.call({ action: "list_drafts", startDate: "2026-12-01" }); assert.notEqual(result.statusCode, 200);
  }
  const hiddenOnly = environment({ grants: [] }); const denied = await hiddenOnly.call({ action: "create_draft", draft: validDraft() }); assert.equal(denied.body.code, "action_permission_denied");
  const nonDirector = environment({ roleId: "trainer" }); const scopeDenied = await nonDirector.call({ action: "list_drafts", startDate: "2026-12-01" }); assert.equal(scopeDenied.body.code, "action_permission_denied");
});

test("publish is grant-bound, OCC-protected, audited atomically, and makes the draft immutable", async () => {
  const env = environment({ grants: ["view", "create", "edit", "publish"] });
  const created = await env.call({ action: "create_draft", draft: validDraft() });
  const planId = created.body.plan.id;
  assert.equal((await env.call({ action: "publish", planId, expectedRevision: 7 })).body.code, "revision_conflict");
  const published = await env.call({ action: "publish", planId, expectedRevision: 1 });
  assert.equal(published.statusCode, 200); assert.equal(published.body.plan.status, "published"); assert.equal(published.body.plan.revision, 2);
  assert.equal([...env.records.values()].filter((value) => value.action === "publish").length, 1);
  assert.equal((await env.call({ action: "publish", planId, expectedRevision: 2 })).body.code, "plan_not_draft");
  assert.equal((await env.call({ action: "edit_draft", planId, expectedRevision: 2, draft: validDraft() })).body.code, "plan_not_draft");
  assert.equal((await env.call({ action: "publish", planId, expectedRevision: 2, publishedBy: { accountId: "forged" } })).body.code, "client_metadata_not_allowed");
  const noPublish = environment({ grants: ["view", "create", "edit"] });
  assert.equal((await noPublish.call({ action: "publish", planId: "no-plan", expectedRevision: 1 })).body.code, "action_permission_denied");
  const onlyCreate = environment({ grants: ["create"] });
  assert.equal((await onlyCreate.call({ action: "publish", planId: "no-plan", expectedRevision: 1 })).body.code, "action_permission_denied");
  const nonDirector = environment({ grants: ["view", "publish"], roleId: "trainer" });
  assert.equal((await nonDirector.call({ action: "publish", planId, expectedRevision: 1 })).body.code, "action_permission_denied");
});

test("published plans permit audited target-only amendments and archival, not silent deletion", async () => {
  const env = environment({ grants: ["view", "create", "edit", "publish", "changeTarget", "terminate"] });
  const created = await env.call({ action: "create_draft", draft: validDraft() });
  const planId = created.body.plan.id;
  const published = await env.call({ action: "publish", planId, expectedRevision: 1 });
  const amended = await env.call({ action: "amend_published_targets", planId, expectedRevision: published.body.plan.revision, targetGroupsByStoreId: { 台北: 7 } });
  assert.equal(amended.statusCode, 200);
  assert.equal(amended.body.plan.targetGroupsByStoreId.台北, 7);
  assert.equal(amended.body.plan.revision, 3);
  assert.equal([...env.records.values()].filter((value) => value.action === "amend_published_targets").length, 1);
  assert.equal((await env.call({ action: "amend_published_targets", planId, expectedRevision: 3, targetGroupsByStoreId: { 台中: 2 } })).body.code, "target_store_invalid");
  const archived = await env.call({ action: "archive_published", planId, expectedRevision: 3 });
  assert.equal(archived.statusCode, 200);
  assert.equal(archived.body.plan.status, "archived");
  assert.equal([...env.records.values()].filter((value) => value.action === "archive_published").length, 1);
  assert.equal((await env.call({ action: "amend_published_targets", planId, expectedRevision: 4, targetGroupsByStoreId: { 台北: 8 } })).body.code, "plan_not_published");
});

test("published plans without sales may be corrected; the first sales record closes that full-edit path", async () => {
  const grants = ["view", "create", "edit", "publish", "changeTarget", "changeStores", "extend", "terminate"];
  const env = environment({ grants });
  const created = await env.call({ action: "create_draft", draft: validDraft() });
  const planId = created.body.plan.id;
  const published = await env.call({ action: "publish", planId, expectedRevision: 1 });
  const correctedDraft = { ...validDraft(), name: "春季方案修正", fixedUnitPrice: 1200, endDate: "2027-01-05", targetGroupsByStoreId: { 台北: 8 } };
  const corrected = await env.call({ action: "amend_published", planId, expectedRevision: published.body.plan.revision, draft: correctedDraft });
  assert.equal(corrected.statusCode, 200, JSON.stringify(corrected.body));
  assert.equal(corrected.body.plan.name, "春季方案修正");
  assert.equal(corrected.body.plan.hasActivitySales, false);
  assert.equal([...env.records.values()].filter((value) => value.action === "amend_published").length, 1);
  env.records.set(`artifacts/default-app-id/public/data/activity_sales/v1/plans/${planId}/quantities/2026-12-01_台北`, { groups: 1 });
  const read = await env.call({ action: "read_draft", planId, startDate: "2026-12-01" });
  assert.equal(read.body.plan.hasActivitySales, true);
  const denied = await env.call({ action: "amend_published", planId, expectedRevision: corrected.body.plan.revision, draft: { ...correctedDraft, fixedUnitPrice: 1300 } });
  assert.equal(denied.statusCode, 409);
  assert.equal(denied.body.code, "activity_sales_exist");
});

test("published target validator preserves the original store set exactly", () => {
  assert.deepEqual(normalizePublishedTargets({ 台北: 0 }, ["台北"]), { 台北: 0 });
  assert.throws(() => normalizePublishedTargets({ 台北: 1, 台中: 2 }, ["台北"]), /完整且只包含/);
  assert.throws(() => normalizePublishedTargets({ 台北: -1 }, ["台北"]), /非負安全整數/);
});

test("director can change stores while preserving any store with sales", async () => {
  const env = environment({ grants: ["view", "changeStores"] });
  const root = "artifacts/default-app-id/public/data/activity_sales/v1/plans";
  env.records.set(`${root}/mixed`, { ...validDraft(), brandId: "cyj", status: "published", revision: 1,
    applicableStoreIds: ["台北", "台中"], targetGroupsByStoreId: { 台北: 2, 台中: 5 }, participationPeriods: [{ storeId: "台北", startDate: "2026-12-01", endDate: null }, { storeId: "台中", startDate: "2026-12-01", endDate: null }] });
  env.records.set(`${root}/mixed/quantities/sale`, { storeId: "台北", quantity: 0 });
  const request = { action: "amend_published_stores", planId: "mixed", expectedRevision: 1, effectiveDate: "2026-12-02" };
  assert.equal((await env.call({ ...request, applicableStoreIds: ["台中"] })).body.code, "store_sales_exist");
  assert.equal((await env.call({ ...request, applicableStoreIds: ["台北"] })).statusCode, 200);
  assert.deepEqual(env.records.get(`${root}/mixed`).targetGroupsByStoreId, { 台北: 2 });
});

test("manager grants allow only scoped published reads and updates", async () => {
  const env = environment({ roleId: "manager", grants: ["view", "changeTarget", "changeStores", "publish"] });
  const root = "artifacts/default-app-id/public/data/activity_sales/v1/plans";
  const plan = { ...validDraft(), brandId: "cyj", status: "published", revision: 1,
    applicableStoreIds: ["台北", "台中"], targetGroupsByStoreId: { 台北: 2, 台中: 5 } };
  env.records.set(`${root}/mixed`, plan);
  env.records.set(`${root}/other`, { ...plan, applicableStoreIds: ["台中"] });
  env.records.set(`${root}/draft`, { ...plan, status: "draft" });
  const list = await env.call({ action: "list_drafts", startDate: plan.startDate });
  assert.equal(list.statusCode, 200);
  assert.deepEqual(list.body.plans.map((item) => item.id), ["mixed"]);
  assert.deepEqual(list.body.plans[0].targetGroupsByStoreId, { 台北: 2 });
  assert.equal((await env.call({ action: "read_draft", planId: "other" })).statusCode, 404);
  const target = { action: "amend_published_targets", planId: "mixed", expectedRevision: 1 };
  assert.equal((await env.call({ ...target, targetGroupsByStoreId: { 台北: 3 } })).body.code, "store_scope_denied");
  assert.deepEqual(env.records.get(`${root}/mixed`).targetGroupsByStoreId, { 台北: 2, 台中: 5 });
  assert.equal((await env.call({ action: "amend_manager_stores", planId: "mixed", expectedRevision: 1, effectiveDate: "2026-12-02", applicableStoreIds: ["台北"] })).body.code, "store_scope_denied");
  env.records.set(`${root}/historical`, { ...plan, applicableStoreIds: ["台北"], targetGroupsByStoreId: { 台北: 2 }, participationPeriods: [{storeId:"台北", startDate:"2026-12-01", endDate:null}, {storeId:"台中", startDate:"2026-12-01", endDate:"2026-12-01"}] });
  assert.equal((await env.call({ ...target, planId: "historical", targetGroupsByStoreId: { 台北: 3 } })).body.code, "store_scope_denied");
  env.records.set(`${root}/own`, { ...plan, applicableStoreIds: ["台北"], targetGroupsByStoreId: { 台北: 2 } });
  assert.equal((await env.call({ ...target, planId: "own", targetGroupsByStoreId: { 台北: 3 } })).statusCode, 200);
  assert.deepEqual(env.records.get(`${root}/own`).targetGroupsByStoreId, { 台北: 3 });
});

test("verified director role action is the sole Activity Plan authority", async () => {
  const roleActions = ["view", "create", "edit", "publish"];
  const permissions = { activitySalesActionsByRole: { director: roleActions, directorLevels: { operation_admin: [], finance_admin: [], viewer: [] } } };
  const verified = (level) => ({ credential: { directorLevel: level } });
  assert.deepEqual(resolveVerifiedActivityGrants(permissions, "director", verified("super_admin")), roleActions);
  assert.deepEqual(resolveVerifiedActivityGrants(permissions, "director", verified("operation_admin")), roleActions);
  assert.deepEqual(resolveVerifiedActivityGrants(permissions, "director", verified("finance_admin")), roleActions);
  assert.deepEqual(resolveVerifiedActivityGrants(permissions, "director", verified("viewer")), roleActions);
  assert.deepEqual(resolveVerifiedActivityGrants(permissions, "director", { credential: { isMasterCredential: true } }), roleActions);
  assert.throws(() => resolveVerifiedActivityGrants(permissions, "director", {}), /主管層級/);
  assert.throws(() => resolveVerifiedActivityGrants(permissions, "director", verified("invalid")), /主管層級/);
});

test("director page access is verified and cannot be supplied by the client", async () => {
  const viewer = environment({ directorLevel: "viewer", directorLevelActions: { viewer: ["dashboard", "activity-plans"] } });
  const listing = await viewer.call({ action: "list_drafts", startDate: "2026-12-01", directorLevel: "super_admin" });
  assert.equal(listing.statusCode, 200);
  const creating = await viewer.call({ action: "create_draft", draft: validDraft(), directorLevel: "super_admin" });
  assert.equal(creating.statusCode, 200);
  const unknown = environment({ grants: ["view", "create"], directorLevel: "" });
  const denied = await unknown.call({ action: "list_drafts", startDate: "2026-12-01" });
  assert.equal(denied.statusCode, 403);
  assert.equal(denied.body.code, "director_level_unverified");
});

test("operation/finance director levels use the same director role action matrix", async () => {
  const finance = environment({ grants: ["view"], directorLevel: "finance_admin", directorLevelActions: { finance_admin: ["activity-plans"] } });
  assert.equal((await finance.call({ action: "list_drafts", startDate: "2026-12-01" })).statusCode, 200);
  assert.equal((await finance.call({ action: "create_draft", draft: validDraft() })).body.code, "action_permission_denied");
  const operation = environment({ grants: ["view", "create", "publish"], directorLevel: "operation_admin" });
  assert.equal((await operation.call({ action: "create_draft", draft: validDraft() })).statusCode, 200);
  assert.equal((await operation.call({ action: "publish", planId: "no-plan", expectedRevision: 1 })).body.code, "plan_missing");
});


test("activity list includes old and cross-month plans after more than 50 newer records", async () => {
  const env = environment();
  const base = "artifacts/default-app-id/public/data/activity_sales/v1/plans";
  for (let i = 0; i < 120; i++) env.records.set(`${base}/new-${String(i).padStart(3, "0")}`, { ...validDraft(), brandId: "cyj", status: "published", updatedAtText: "2026-12-01T00:00:00Z" });
  env.records.set(`${base}/old`, { ...validDraft(), brandId: "cyj", status: "published", startDate: "2025-12-25", endDate: "2026-01-05" });
  env.records.set(`${base}/wrong-brand`, { ...validDraft(), brandId: "anniu", status: "published" });
  const result = await env.call({ action: "list_drafts", startDate: "2026-01-01" });
  assert.equal(result.statusCode, 200, JSON.stringify(result.body));
  assert.equal(result.body.plans.length, 1);
  assert.ok(result.body.plans.some((plan) => plan.id === "old"));
  assert.ok(!result.body.plans.some((plan) => plan.id === "wrong-brand"));
});

test("three independent months include leap day and cross-month plans without historical cap", async () => {
  const env = environment(); const base = "artifacts/default-app-id/public/data/activity_sales/v1/plans";
  for (let i=0;i<5100;i++) env.records.set(`${base}/history-${String(i).padStart(4,'0')}`, {...validDraft(),brandId:'cyj',status:'published',startDate:'2020-01-01',endDate:'2020-01-31'});
  env.records.set(`${base}/leap`, {...validDraft(),brandId:'cyj',status:'published',startDate:'2024-02-29',endDate:'2024-03-02'});
  env.records.set(`${base}/summer`, {...validDraft(),brandId:'cyj',status:'published',startDate:'2024-07-01',endDate:'2024-07-31'});
  const result=await env.call({action:'list_drafts',startDate:'2026-12-01',months:['2024-02','2024-03','2024-07']});
  assert.equal(result.statusCode,200,JSON.stringify(result.body));
  assert.deepEqual(result.body.plans.map(p=>p.id).sort(),['leap','summer']);
  assert.equal((await env.call({action:'list_drafts',startDate:'2026-12-01',months:['2024-13']})).body.code,'plan_month_invalid');
});
