import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { resolveVerifiedDailyReportStoreScope } = require("../functions/dailyReportStoreScopeAuthority.js");

const NOW = new Date("2026-11-23T08:00:00.000Z");
const clone = (value) => structuredClone(value);
const snap = (id, value) => ({ id, exists: value !== undefined, data: () => clone(value || {}) });

function environment({ roleId = "manager", accountId = "manager-1", verified = true, claimValid = true, records = {} } = {}) {
  const base = {
    "settings/org_structure": { managers: { "manager-1": ["台北"], "manager-2": ["台中"] } },
    "settings/store_account_data": { accounts: [{ id: "store-1", name: "店長一", stores: ["台北"] }, { id: "store-2", name: "店長二", stores: ["台中"] }] },
    "therapists/therapist-1": { id: "therapist-1", name: "治療師一", store: "台北", stores: ["台北"], onboardDate: "2026-01-01", isActive: true, status: "在職" },
    "management_delegations": [],
    ...records,
  };
  const db = {};
  const brandSetting = (_db, _brand, name) => ({ get: async () => snap(`settings/${name}`, base[`settings/${name}`]) });
  const brandCollection = (_db, _brand, name) => ({
    doc: (id) => ({ get: async () => snap(`${name}/${id}`, base[`${name}/${id}`]) }),
    where: () => ({ get: async () => ({ docs: (base[name] || []).map((row) => snap(row.id, row)) }) }),
  });
  const requestAuth = { ok: true, decoded: { drcyjIdentity: true, identityVersion: "application-identity-v1", brandId: "cyj", roleId, accountId } };
  const resolve = (overrides = {}) => resolveVerifiedDailyReportStoreScope({
    db, requestAuth: overrides.requestAuth || requestAuth,
    actor: { deviceId: "device-1", credentialPassword: "test", ...(overrides.actor || {}) },
    brandId: "cyj", storeId: "台北", operationalDate: "2026-11-23", now: NOW,
    validateClaims: () => ({ ok: claimValid, mode: "application_identity" }),
    verifyTrusted: async ({ actor }) => verified ? { ok: true, actorRole: actor.roleId, actorAccountId: actor.accountId, actorName: actor.accountId } : { ok: false },
    brandCollection, brandSetting, ...overrides,
  });
  return { resolve };
}

test("director, manager, and store resolve only authoritative current store scope", async () => {
  assert.equal((await environment({ roleId: "director", accountId: "director-1" }).resolve()).ok, true);
  assert.equal((await environment().resolve()).source, "official_assignment");
  assert.equal((await environment({ roleId: "store", accountId: "store-1" }).resolve()).ok, true);
  assert.equal((await environment().resolve({ storeId: "台中" })).code, "daily_report_store_scope_denied");
  assert.equal((await environment({ roleId: "store", accountId: "store-1" }).resolve({ storeId: "台中" })).code, "daily_report_store_scope_denied");
});

test("therapist requires active master, canonical identity, assigned store and current operational date", async () => {
  const allowed = await environment({ roleId: "therapist", accountId: "therapist-1" }).resolve();
  assert.equal(allowed.ok, true);
  assert.equal((await environment({ roleId: "therapist", accountId: "therapist-1" }).resolve({ storeId: "台中" })).code, "therapist_store_assignment_denied");
  assert.equal((await environment({ roleId: "therapist", accountId: "missing" }).resolve()).code, "therapist_master_missing");
  assert.equal((await environment({ roleId: "therapist", accountId: "therapist-1", records: { "therapists/therapist-1": { id: "therapist-1", store: "台北", onboardDate: "2026-01-01", isActive: false } } }).resolve()).code, "therapist_daily_report_ineligible");
  assert.equal((await environment({ roleId: "therapist", accountId: "therapist-1" }).resolve({ operationalDate: "2026-11-22" })).code, "historical_assignment_unverifiable");
});

test("active backend delegation is accepted; expired, cross-role and missing editReports are denied", async () => {
  const delegation = { id: "d1", status: "active", type: "regional_manager", principalRole: "manager", principalId: "manager-1", principalName: "manager-1", delegateRole: "manager", delegateId: "manager-2", delegateName: "manager-2", scopeMode: "selected_stores", storeNames: ["台北"], startDate: "2026-11-01", endDate: "2026-11-30", permissions: { editReports: true } };
  assert.equal((await environment({ accountId: "manager-2", records: { "management_delegations": [delegation] } }).resolve()).source, "delegation");
  assert.equal((await environment({ accountId: "manager-2", records: { "management_delegations": [{ ...delegation, endDate: "2026-11-22" }] } }).resolve()).code, "daily_report_store_scope_denied");
  assert.equal((await environment({ accountId: "manager-2", records: { "management_delegations": [{ ...delegation, permissions: { editReports: false } }] } }).resolve()).code, "daily_report_store_scope_denied");
});

test("identity, device, brand, date, trainer, missing source and forged client fields fail closed", async () => {
  assert.equal((await environment({ verified: false }).resolve()).code, "trusted_device_required");
  assert.equal((await environment({ claimValid: false }).resolve()).code, "identity_invalid");
  assert.equal((await environment({ roleId: "trainer", accountId: "trainer-1" }).resolve()).code, "trainer_store_scope_unavailable");
  assert.equal((await environment().resolve({ brandId: "anniu" })).code, "brand_scope_denied");
  assert.equal((await environment().resolve({ operationalDate: "not-a-date" })).code, "invalid_operational_date");
  assert.equal((await environment().resolve({ operationalDate: "2026-11-24" })).code, "future_operational_date");
  assert.equal((await environment({ records: { "settings/org_structure": undefined } }).resolve()).code, "store_authority_unavailable");
  assert.equal((await environment().resolve({ actor: { roleId: "director", accountId: "director-1", accessibleStores: ["台中"] }, storeId: "台中" })).code, "daily_report_store_scope_denied");
});

test("resolver preserves Activity Plan authorization isolation", async () => {
  const fs = await import("node:fs/promises");
  const plan = await fs.readFile(new URL("../functions/activityPlanAuthority.js", import.meta.url), "utf8");
  assert.match(plan, /activitySalesActionsByRole/);
  assert.match(plan, /const \{ taipeiReportDate \} = require\("\.\/dailyReportStoreScopeAuthority"\)/);
  assert.doesNotMatch(plan, /resolveVerifiedDailyReportStoreScope/);
});

test("historical Activity reporting uses verified current store scope and fails closed across stores", async () => {
  const history = await environment().resolve({ operationalDate: "2026-11-22", allowHistorical: true });
  assert.equal(history.ok, true);
  assert.equal(history.isHistorical, true);
  assert.equal(history.authorizationDate, "2026-11-23");
  assert.equal((await environment().resolve({ operationalDate: "2026-11-22", allowHistorical: true, storeId: "台中" })).code, "daily_report_store_scope_denied");
  assert.equal((await environment({ verified: false }).resolve({ operationalDate: "2026-11-22", allowHistorical: true })).code, "trusted_device_required");
  assert.equal((await environment().resolve({ operationalDate: "2026-11-24", allowHistorical: true })).code, "future_operational_date");
});

test("historical delegation must be currently valid, not merely valid on old report date", async () => {
  const delegation = { id: "d2", status: "active", type: "regional_manager", principalRole: "manager", principalId: "manager-1", principalName: "manager-1", delegateRole: "manager", delegateId: "manager-2", delegateName: "manager-2", scopeMode: "selected_stores", storeNames: ["台北"], startDate: "2026-11-01", endDate: "2026-11-22", permissions: { editReports: true } };
  const env = environment({ accountId: "manager-2", records: { management_delegations: [delegation] } });
  const result = await env.resolve({ operationalDate: "2026-11-21", allowHistorical: true });
  assert.equal(result.code, "daily_report_store_scope_denied");
});

test("Activity write cutoff matches Daily Input 15:00 Taipei while read remains available", async () => {
  const now = new Date("2026-11-23T06:59:00.000Z"); // 14:59 Taipei
  const env = environment();
  assert.equal((await env.resolve({ now, enforceWriteCutoff: true, allowHistorical: true })).code, "same_day_before_cutoff");
  assert.equal((await env.resolve({ now, enforceWriteCutoff: false, allowHistorical: true })).ok, true);
  const after = new Date("2026-11-23T07:00:00.000Z");
  assert.equal((await env.resolve({ now: after, enforceWriteCutoff: true, allowHistorical: true })).ok, true);
});


test("verified director credential supplies server-owned directorLevel, not caller input", async () => {
  const env = environment({ roleId: "director", accountId: "director-1" });
  const trusted = await env.resolve({
    actor: { directorLevel: "super_admin" },
    verifyTrusted: async ({ actor }) => ({
      ok: true, actorRole: actor.roleId, actorAccountId: actor.accountId,
      actorName: "主管", credential: { directorLevel: "viewer" },
    }),
  });
  assert.equal(trusted.ok, true);
  assert.equal(trusted.directorLevel, "viewer");
  const missing = await env.resolve({
    verifyTrusted: async ({ actor }) => ({
      ok: true, actorRole: actor.roleId, actorAccountId: actor.accountId,
      actorName: "主管", credential: {},
    }),
  });
  assert.equal(missing.directorLevel, "");
});

test("delegated write scope includes its verified delegationId without cross-store elevation", async () => {
  const delegation = { id: "d-2026-001", status: "active", type: "regional_manager", principalRole: "manager",
    principalId: "manager-1", principalName: "manager-1", delegateRole: "manager", delegateId: "manager-2",
    delegateName: "manager-2", scopeMode: "selected_stores", storeNames: ["台北"],
    startDate: "2026-11-01", endDate: "2026-11-30", permissions: { editReports: true } };
  const env = environment({ accountId: "manager-2", records: { management_delegations: [delegation] } });
  const allowed = await env.resolve();
  assert.equal(allowed.ok, true);
  assert.equal(allowed.delegationId, "d-2026-001");
  assert.equal(allowed.officialManager, "manager-1");
  assert.equal((await env.resolve({ storeId: "其他店" })).ok, false);
});
