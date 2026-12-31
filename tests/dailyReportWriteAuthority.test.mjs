import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";
import Module from "node:module";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const require = createRequire(import.meta.url);
const normalizeStoreCore = (value) => String(value || "").trim().replace(/^(CYJ|安妞|伊啵|Anew|Yibo)/i, "").replace(/店+$/, "").replace(/^新$/, "新店");
const detectBrand = (value) => /^(CYJ)/i.test(value) ? "cyj" : /^(安妞|Anew)/i.test(value) ? "anniu" : /^(伊啵|Yibo)/i.test(value) ? "yibo" : "";
const prefix = { cyj: "CYJ", anniu: "安妞", yibo: "伊啵" };

function loadAuthority() {
  const originalLoad = Module._load;
  const stubs = {
    "firebase-functions/v2/https": { onRequest: (_options, handler) => handler },
    "./deviceApproval": {
      requireFirebaseRequestAuth: async (req) => req.auth || { ok: true, decoded: { drcyjIdentity: true } },
      getBrandCollection: (db, brandId, collection) => db.collection(brandId === "cyj" ? `artifacts/default-app-id/public/data/${collection}` : `brands/${brandId}/${collection}`),
      getBrandSettingDoc: () => ({ get: async () => ({ exists: false }) }),
    },
    "./managementDelegationAuthority": { normalizeDelegationStoreCore: normalizeStoreCore },
    "./storeLifecycle": { detectStoreBrandFromName: detectBrand, getCanonicalStoreName: (core, brand) => `${prefix[brand]}${normalizeStoreCore(core)}店` },
    "./dailyReportStoreScopeAuthority": { resolveVerifiedDailyReportStoreScope: async (args) => ({ ok: true, brandId: args.brandId, storeId: args.storeId, operationalDate: args.operationalDate, roleId: "manager", accountId: "mgr1", source: "official_assignment" }) },
  };
  try {
    Module._load = function (request, parent, isMain) {
      return Object.hasOwn(stubs, request) ? stubs[request] : originalLoad.call(this, request, parent, isMain);
    };
    return require(path.join(ROOT, "functions/dailyReportWriteAuthority.js"));
  } finally { Module._load = originalLoad; }
}

const authority = loadAuthority();
const normalFields = {
  cash: 2000, accrual: 1200, operationalAccrual: 900, skincareSales: 300,
  skincareRefund: 0, traffic: 0, newCustomers: 0, newCustomerClosings: 0,
  newCustomerSales: 0, refund: 0,
};

function fakeDatabase(initial = {}) {
  const records = new Map(Object.entries(initial));
  const snapshots = (key) => ({
    id: key.split("/").pop(), key, exists: records.has(key),
    data: () => structuredClone(records.get(key) || {}),
  });
  const ref = (key) => ({
    id: key.split("/").pop(), key,
    get: async () => snapshots(key),
    doc: (id) => ref(`${key}/${id}`),
    where: (field, operation, values) => {
      assert.equal(field, "date"); assert.equal(operation, "in");
      return { collectionKey: key, values, limit(max) { this.max = max; return this; },
        async get() { return { docs: [...records.keys()].filter((k) => k.startsWith(`${key}/`) && !k.slice(key.length + 1).includes("/") && values.includes(records.get(k).date)).slice(0, this.max).map(snapshots) }; },
      };
    },
  });
  let transactionTail = Promise.resolve();
  const db = {
    collection: (name) => ref(name),
    runTransaction: (callback) => {
      const work = transactionTail.then(async () => {
      const writes = [];
      const tx = {
        get: async (target) => target.collectionKey ? target.get() : snapshots(target.key),
        set: (target, data) => writes.push([target.key, data, false]),
        create: (target, data) => writes.push([target.key, data, true]),
      };
      const value = await callback(tx);
      for (const [key, data, create] of writes) {
        if (create && records.has(key)) throw new Error("already_exists");
        records.set(key, structuredClone(data));
      }
      return value;
      });
      transactionTail = work.catch(() => {});
      return work;
    },
  };
  return { records, db };
}

function makeEnv({ brandId = "cyj", initial = {}, permission = {}, now = () => new Date("2026-11-26T08:00:00Z") } = {}) {
  const { records, db } = fakeDatabase(initial);
  const serverAdmin = { firestore: { FieldValue: { serverTimestamp: () => "SERVER" } } };
  const functions = authority.createDailyReportWriteAuthorityFunctions({
    admin: serverAdmin, db, now,
    onRequestImpl: (_options, handler) => handler,
    authorizeWriter: async () => true,
    authImpl: async (req) => req.auth || { ok: true, decoded: { drcyjIdentity: true } },
    resolveStoreScope: async (req) => ({
      ok: true, brandId: req.brandId, storeId: req.storeId,
      operationalDate: req.operationalDate, accountId: "mgr1", roleId: "manager",
      source: "official_assignment", ...permission,
    }),
  });
  const base = { brandId, storeId: "台北", storeName: `${prefix[brandId]}台北店`, operationalDate: "2026-11-23" };
  async function call(body = {}, reqAuth = null) {
    const res = { code: 200, body: {}, status(code) { this.code = code; return this; }, json(json) { this.body = json; return json; } };
    await functions.manageStoreDailyReport({ method: "POST", body: { ...base, ...body }, auth: reqAuth }, res);
    return res;
  }
  return { records, db, call, base };
}

async function prepare(env) {
  const response = await env.call({ action: "prepare" });
  assert.equal(response.code, 200, JSON.stringify(response.body));
  return response.body.preflight;
}
async function submit(env, preflight, data = normalFields, requestId = "request_12345678") {
  return env.call({ action: "submit", ...preflight, fields: data, reportRequestId: requestId });
}

test("validates all financial fields, zero is valid, and accrual is not independently forgeable", () => {
  assert.deepEqual(authority.parseFields({ ...normalFields, cash: "0" }).cash, 0);
  assert.throws(() => authority.parseFields({ ...normalFields, cash: "" }), /report_field_invalid/);
  assert.throws(() => authority.parseFields({ ...normalFields, cash: -1 }), /report_field_invalid/);
  assert.throws(() => authority.parseFields({ ...normalFields, cash: 0.3 }), /report_field_invalid/);
  assert.throws(() => authority.parseFields({ ...normalFields, accrual: 1 }), /accrual_mismatch/);
  assert.throws(() => authority.parseFields({ ...normalFields, cash: 2**60 }), /report_field_invalid/);
});

test("rejects dates, store mismatch, and explicit foreign brand prefix", () => {
  assert.throws(() => authority.parseScope({ brandId: "cyj", storeId: "台北", operationalDate: "2026-02-30" }), /invalid_scope/);
  assert.throws(() => authority.parseScope({ brandId: "cyj", storeId: "台北", operationalDate: "2026-11-23", storeName: "安妞台北店" }), /store_identity_mismatch/);
  assert.throws(() => authority.parseScope({ brandId: "cyj", storeId: "台北", operationalDate: "2026-11-23", storeName: "CYJ新店店" }), /store_identity_mismatch/);
});

test("creates a report as complete replacement and a private audit with deduplicated retry", async () => {
  const env = makeEnv();
  const p = await prepare(env);
  assert.deepEqual(p, { reportId: "2026-11-23_CYJ台北店", exists: false, expectedRevision: 0, expectedFingerprint: "" });
  const first = await submit(env, p, { ...normalFields, cash: 0 });
  assert.equal(first.code, 200, JSON.stringify(first.body));
  assert.equal(first.body.revision, 1);
  assert.equal(first.body.idempotent, false);
  const second = await submit(env, p, { ...normalFields, cash: 0 });
  assert.equal(second.code, 200); assert.equal(second.body.idempotent, true);
  assert.equal([...env.records.keys()].filter(k => k.includes("daily_report_write_audits")).length, 1);
  assert.equal(env.records.get("artifacts/default-app-id/public/data/daily_reports/2026-11-23_CYJ台北店").cash, 0);
});

test("history 0→5→3 uses latest state, rejects stale revisions, and audits every change", async () => {
  const env = makeEnv();
  let p = await prepare(env);
  assert.equal((await submit(env, p, { ...normalFields, cash: 0 }, "request_zero_000001")).code, 200);
  p = await prepare(env);
  assert.equal((await submit(env, p, { ...normalFields, cash: 5 }, "request_five_000001")).code, 200);
  const stale = await submit(env, p, { ...normalFields, cash: 9 }, "request_stale_00001");
  assert.equal(stale.code, 409);
  p = await prepare(env);
  const three = await submit(env, p, { ...normalFields, cash: 3 }, "request_three_00001");
  assert.equal(three.code, 200); assert.equal(three.body.revision, 3);
  assert.equal([...env.records.keys()].filter(k => k.includes("daily_report_write_audits")).length, 3);
  assert.equal(env.records.get("artifacts/default-app-id/public/data/daily_reports/2026-11-23_CYJ台北店").cash, 3);
});

test("CYJ/ANNIU/YIBO document roots and audits stay brand scoped", async () => {
  for (const brandId of ["cyj", "anniu", "yibo"]) {
    const env = makeEnv({ brandId });
    const result = await submit(env, await prepare(env));
    assert.equal(result.code, 200, `${brandId} ${JSON.stringify(result.body)}`);
    const root = brandId === "cyj" ? "artifacts/default-app-id/public/data/" : `brands/${brandId}/`;
    assert.equal([...env.records.keys()].every((key) => key.startsWith(root)), true);
  }
});

test("legacy random document id is replaced, not duplicated", async () => {
  const legacy = "artifacts/default-app-id/public/data/daily_reports/legacy-random-id";
  const env = makeEnv({ initial: { [legacy]: { date: "2026/11/23", storeName: "CYJ台北", cash: 700, timestamp: { seconds: 1, nanoseconds: 7 } } } });
  const p = await prepare(env);
  assert.equal(p.reportId, "legacy-random-id");
  const result = await submit(env, p);
  assert.equal(result.code, 200);
  assert.equal(env.records.has("artifacts/default-app-id/public/data/daily_reports/2026-11-23_CYJ台北店"), false);
  assert.equal(env.records.get(legacy).storeName, "CYJ台北");
});

test("duplicate legacy reports fail closed with no writes", async () => {
  const prefix = "artifacts/default-app-id/public/data/daily_reports/";
  const env = makeEnv({ initial: {
    [prefix + "one"]: { date: "2026-11-23", storeName: "CYJ台北店" },
    [prefix + "two"]: { date: "2026-11-23", storeName: "CYJ台北" },
  } });
  assert.equal((await env.call({ action: "prepare" })).code, 409);
  assert.equal([...env.records.keys()].length, 2);
});

test("canonical id collision stops another store from being overwritten", async () => {
  const id = "artifacts/default-app-id/public/data/daily_reports/2026-11-23_CYJ台北店";
  const env = makeEnv({ initial: { [id]: { date: "2026-11-23", storeName: "CYJ其他店" } } });
  assert.equal((await env.call({ action: "prepare" })).code, 409);
});

test("corrupt cross-brand legacy row is rejected", async () => {
  const id = "artifacts/default-app-id/public/data/daily_reports/old-row";
  const env = makeEnv({ initial: { [id]: { date: "2026-11-23", storeName: "CYJ台北店", brandId: "anniu" } } });
  assert.equal((await env.call({ action: "prepare" })).code, 409);
});

test("only manager/store/director with trusted scoped approval may call writer", async () => {
  const blocked = makeEnv({ permission: { ok: false, code: "trusted_device_required" } });
  assert.equal((await blocked.call({ action: "prepare" })).code, 403);
  const therapist = makeEnv({ permission: { roleId: "therapist" } });
  assert.equal((await therapist.call({ action: "prepare" })).code, 403);
  const crossBrand = makeEnv({ permission: { brandId: "anniu" } });
  assert.equal((await crossBrand.call({ action: "prepare" })).code, 403);
  const wrongStore = makeEnv({ permission: { storeId: "other" } });
  assert.equal((await wrongStore.call({ action: "prepare" })).code, 403);
});

test("fails if same request id changes payload and if preflight record changed", async () => {
  const env = makeEnv();
  const p = await prepare(env);
  assert.equal((await submit(env, p)).code, 200);
  assert.equal((await submit(env, p, { ...normalFields, cash: 9 })).code, 409);
  const next = await prepare(env);
  const live = "artifacts/default-app-id/public/data/daily_reports/2026-11-23_CYJ台北店";
  env.records.get(live).cash = 888;
  assert.equal((await submit(env, next, { ...normalFields, cash: 9 }, "another_request_001")).code, 409);
});

test("private-audit Rules keep CYJ legacy and brand paths blocked from client SDK", () => {
  const rules = fs.readFileSync(path.join(ROOT, "firestore.rules"), "utf8");
  assert.match(rules, /match \/brands\/\{brandId\}\/daily_report_write_audits\/\{document=\*\*\}\s*\{\s*allow read, write: if false;/);
  assert.match(rules, /match \/artifacts\/\{appId\}\/public\/data\/daily_report_write_audits\/\{document=\*\*\}\s*\{\s*allow read, write: if false;/);
  assert.equal((rules.match(/collectionName != 'daily_report_write_audits'/g) || []).length, 2);
});

test("no Phase A cutover or change to A/B/C aggregation handlers", () => {
  const index = fs.readFileSync(path.join(ROOT, "functions/index.js"), "utf8");
  assert.match(index, /exports\.manageStoreDailyReport = dailyReportWriteAuthorityFunctions\.manageStoreDailyReport/);
  assert.match(index, /exports\.aggregateLegacyReports = functions\.firestore/);
  assert.match(index, /exports\.aggregateBrandReports = functions\.firestore/);
});


test("serializable competing submissions reject one stale writer", async () => {
  const env = makeEnv();
  const p = await prepare(env);
  const [a, b] = await Promise.all([
    submit(env, p, { ...normalFields, cash: 100 }, "race_request_A_001"),
    submit(env, p, { ...normalFields, cash: 200 }, "race_request_B_001"),
  ]);
  assert.deepEqual([a.code, b.code].sort(), [200, 409]);
  assert.equal([...env.records.keys()].filter((k) => k.includes("daily_report_write_audits")).length, 1);
});

test("rejects invalid token before reaching trusted-store resolver", async () => {
  const env = makeEnv();
  const res = await env.call({ action: "prepare" }, { ok: true, decoded: { drcyjIdentity: false } });
  assert.equal(res.code, 403);
});

test("legacy CYJ 新店 alias resolves one existing document without creating a second", async () => {
  const legacy = "artifacts/default-app-id/public/data/daily_reports/legacy-new-store";
  const env = makeEnv({ initial: { [legacy]: { date: "2026-11-23", storeName: "CYJ新店", brandId: "cyj" } } });
  const response = await env.call({ action: "prepare", storeId: "新店", storeName: "CYJ新店店" });
  assert.equal(response.code, 200, JSON.stringify(response.body));
  assert.equal(response.body.preflight.reportId, "legacy-new-store");
  const submission = await env.call({ action: "submit", storeId: "新店", storeName: "CYJ新店店", ...response.body.preflight, fields: normalFields, reportRequestId: "request_newstore_01" });
  assert.equal(submission.code, 200);
  assert.equal(env.records.has("artifacts/default-app-id/public/data/daily_reports/2026-11-23_CYJ新店店"), false);
  assert.equal(env.records.get(legacy).storeName, "CYJ新店");
});

test("bounded one-day lookup refuses 81 records rather than silently missing a duplicate", async () => {
  const prefix = "artifacts/default-app-id/public/data/daily_reports/";
  const initial = Object.fromEntries(Array.from({ length: 81 }, (_, i) => [prefix + `other-${i}`, { date: "2026-11-23", storeName: `CYJ其他${i}店` }]));
  const env = makeEnv({ initial });
  const response = await env.call({ action: "prepare" });
  assert.equal(response.code, 409);
  assert.equal(response.body.code, "day_report_limit_exceeded");
  assert.equal([...env.records.keys()].length, 81);
});


test("financial writer refuses director viewer even with input navigation permission", async () => {
  const scope = { roleId: "director", directorLevel: "viewer" };
  let reads = 0;
  await assert.rejects(authority.assertDailyReportWritePermission({
    brandId: "cyj", scope, db: {}, brandSetting: () => { reads++; throw Error("should_not_read"); },
  }), /financial_write_permission_denied/);
  assert.equal(reads, 0);
});

test("director super_admin accepts verified backend credential level without a permissions read", async () => {
  assert.equal(await authority.assertDailyReportWritePermission({
    brandId: "cyj", scope: { roleId: "director", directorLevel: "super_admin" },
    db: {}, brandSetting: () => { throw Error("should_not_read"); },
  }), true);
});

test("director levels require explicit current-brand input grant (no fallback)", async () => {
  for (const level of ["operation_admin", "finance_admin"]) {
    const scope = { roleId: "director", directorLevel: level };
    const grant = (views) => ({
      db: {}, brandId: "anniu", scope,
      brandSetting: (_db, brand, id) => {
        assert.equal(brand, "anniu"); assert.equal(id, "permissions");
        return { get: async () => ({ exists: true, data: () => ({ directorLevels: { [level]: views } }) }) };
      },
    });
    assert.equal(await authority.assertDailyReportWritePermission(grant(["dashboard", "input"])), true);
    await assert.rejects(authority.assertDailyReportWritePermission(grant(["dashboard"])), /financial_write_permission_denied/);
    await assert.rejects(authority.assertDailyReportWritePermission(grant(null)), /financial_write_permission_denied/);
  }
});

test("manager/store need brand role input permission; trainer/therapist never get store financial writer", async () => {
  const mk = (roleId, views) => ({ db: {}, brandId: "yibo", scope: { roleId },
    brandSetting: (_db, brand, name) => {
      assert.equal(brand, "yibo"); assert.equal(name, "permissions");
      return { get: async () => ({ exists: true, data: () => ({ [roleId]: views }) }) };
    },
  });
  for (const role of ["manager", "store"]) {
    assert.equal(await authority.assertDailyReportWritePermission(mk(role, ["input"])), true);
    await assert.rejects(authority.assertDailyReportWritePermission(mk(role, ["history"])), /financial_write_permission_denied/);
  }
  for (const role of ["trainer", "therapist", "master"]) {
    await assert.rejects(authority.assertDailyReportWritePermission(mk(role, ["input"])), /financial_write_permission_denied/);
  }
});

test("permission authority is fail-closed for missing snapshot and read failures", async () => {
  const base = { db: {}, brandId: "cyj", scope: { roleId: "manager" } };
  await assert.rejects(authority.assertDailyReportWritePermission({
    ...base, brandSetting: () => ({ get: async () => ({ exists: false }) }),
  }), /financial_write_permission_unavailable/);
  await assert.rejects(authority.assertDailyReportWritePermission({
    ...base, brandSetting: () => ({ get: async () => { throw Error("read_failed"); } }),
  }), /read_failed/);
});

test("writer applies trusted financial permission check on both prepare and submit", async () => {
  const { db } = fakeDatabase();
  const serverAdmin = { firestore: { FieldValue: { serverTimestamp: () => "SERVER" } } };
  const f = authority.createDailyReportWriteAuthorityFunctions({
    admin: serverAdmin, db,
    onRequestImpl: (_options, handler) => handler,
    authImpl: async () => ({ ok: true, decoded: { drcyjIdentity: true } }),
    resolveStoreScope: async (arg) => ({ ok: true, ...arg, roleId: "director", directorLevel: "viewer", accountId: "viewer" }),
    authorizeWriter: authority.assertDailyReportWritePermission,
  });
  for (const action of ["prepare", "submit"]) {
    const res = { code: 0, body: null, status(v) { this.code = v; return this; }, json(v) { this.body = v; return v; } };
    await f.manageStoreDailyReport({ method: "POST", body: { brandId: "cyj", storeId: "台北", operationalDate: "2026-11-23", action } }, res);
    assert.equal(res.code, 403, JSON.stringify(res.body));
    assert.equal(res.body.code, "financial_write_permission_denied");
  }
});

test("a historical date edit occupying the next day identity preserves the old report and safely accepts a backfill", async () => {
  const oldId = "artifacts/default-app-id/public/data/daily_reports/2026-11-23_CYJ台北店";
  const old = { date:"2026-11-22", storeName:"CYJ台北店", brandId:"cyj", cash: 31415 };
  const env = makeEnv({initial:{[oldId]:old}});
  const preflight = await prepare(env);
  assert.equal(preflight.exists,false);
  assert.equal(preflight.reportId,"2026-11-23_CYJ台北店__date_2026-11-23");
  const saved = await submit(env,preflight);
  assert.equal(saved.code,200);
  assert.deepEqual(env.records.get(oldId),old);
  const originalDay = await env.call({action:"prepare", operationalDate:"2026-11-22"});
  assert.equal(originalDay.code,200);
  assert.equal(originalDay.body.preflight.exists,true);
  assert.equal(originalDay.body.preflight.reportId,"2026-11-23_CYJ台北店");
  const again = await prepare(env);
  assert.equal(again.exists,true);
  assert.equal(again.reportId,preflight.reportId);
  const retry = await submit(env,preflight);
  assert.equal(retry.code,200);
  assert.equal(retry.body.idempotent,true);
});

test("an occupied alternate report identity fails closed without changing either record", async () => {
  const root="artifacts/default-app-id/public/data/daily_reports/";
  const env=makeEnv({initial:{
    [root+"2026-11-23_CYJ台北店"]:{date:"2026-11-22",storeName:"CYJ台北店"},
    [root+"2026-11-23_CYJ台北店__date_2026-11-23"]:{date:"2026-11-21",storeName:"CYJ其他店"},
  }});
  const response=await env.call({action:"prepare"});
  assert.equal(response.code,409);
  assert.equal(response.body.code,"canonical_id_collision");
  assert.equal(env.records.size,2);
});

test("a mismatched canonical record from a different brand is never treated as a safe historical edit", async () => {
  const id="artifacts/default-app-id/public/data/daily_reports/2026-11-23_CYJ台北店";
  const env=makeEnv({initial:{[id]:{date:"2026-11-22",storeName:"CYJ台北店",brandId:"anniu"}}});
  const response=await env.call({action:"prepare"});
  assert.equal(response.code,409);
  assert.equal(response.body.code,"canonical_id_collision");
  assert.equal(env.records.size,1);
});
