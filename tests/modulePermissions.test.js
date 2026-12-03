import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const {
  ACTIVITY_SALES_ACTION_IDS,
  MODULE_PERMISSIONS_READ_AUTHORITY_SNAPSHOT_ACTION,
  createModulePermissionsFunctions,
  emptyActivitySalesActionsByRole,
  normalizeActivitySalesActionsByRole,
  normalizeModulePermissions,
  parseRequestedActivitySalesActionsByRole,
} = require("../functions/modulePermissions.js");

const ROLES = ["director", "trainer", "manager", "store", "therapist"];
const LEVELS = ["operation_admin", "finance_admin", "viewer"];

function response() {
  return {
    statusCode: 200,
    body: null,
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return body; },
  };
}

function permissions({ activitySalesActionsByRole = undefined, revision = 0 } = {}) {
  return {
    director: ["dashboard", "settings"],
    trainer: ["dashboard"],
    manager: ["dashboard"],
    store: ["dashboard"],
    therapist: ["dashboard"],
    directorLevels: {
      operation_admin: ["dashboard"],
      finance_admin: ["dashboard"],
      viewer: ["dashboard"],
    },
    ...(activitySalesActionsByRole === undefined ? {} : { activitySalesActionsByRole }),
    revision,
  };
}

function activityActions(overrides = {}) {
  return {
    ...emptyActivitySalesActionsByRole(),
    ...overrides,
    directorLevels: {
      ...emptyActivitySalesActionsByRole().directorLevels,
      ...(overrides.directorLevels || {}),
    },
  };
}

function makeRequest({ brandId = "cyj", accountId = "director-1", roleId = "director", permissions: bodyPermissions, expectedRevision = 0, action = undefined } = {}) {
  return {
    method: "POST",
    body: {
      brandId,
      actor: { accountId, roleId, deviceId: "device-1", credentialPassword: "fresh-secret" },
      ...(action === undefined ? {} : { action }),
      ...(action === MODULE_PERMISSIONS_READ_AUTHORITY_SNAPSHOT_ACTION ? {} : {
        expectedRevision,
        permissions: bodyPermissions || permissions(),
      }),
    },
  };
}

function makeEnvironment({
  dataByBrand = {},
  decoded = { drcyjIdentity: true, identityVersion: "application-identity-v1", brandId: "cyj", roleId: "director", accountId: "director-1" },
  actorCheck = { ok: true, actorName: "最高管理者", actorRole: "director", actorAccountId: "director-1" },
  failAudit = false,
} = {}) {
  const records = new Map(Object.entries(structuredClone(dataByBrand)));
  const audits = [];
  let verifyCalls = 0;
  let directPermissionReads = 0;
  const ref = (key) => ({
    key,
    async get() {
      if (key.startsWith("permissions:")) directPermissionReads += 1;
      const recordKey = key.startsWith("permissions:") ? key.slice("permissions:".length) : key;
      const data = records.get(recordKey);
      return { exists: data !== undefined, data: () => structuredClone(data || {}) };
    },
  });
  const db = {
    async runTransaction(callback) {
      const staged = [];
      const transaction = {
        async get(target) {
          const recordKey = target.key.startsWith("permissions:")
            ? target.key.slice("permissions:".length)
            : target.key;
          const data = records.get(recordKey);
          return { exists: data !== undefined, data: () => structuredClone(data || {}) };
        },
        set(target, data) {
          if (target.key.startsWith("audit:") && failAudit) throw new Error("audit_unavailable");
          staged.push({ target, data: structuredClone(data) });
        },
      };
      await callback(transaction);
      staged.forEach(({ target, data }) => {
        if (target.key.startsWith("permissions:")) records.set(target.key.slice("permissions:".length), data);
        else audits.push({ key: target.key, data });
      });
    },
  };
  const factory = createModulePermissionsFunctions({
    admin: { firestore: { FieldValue: { serverTimestamp: () => "SERVER_TIMESTAMP" } } },
    db,
    onRequest: (_options, handler) => handler,
    requireFirebaseRequestAuth: async () => ({ ok: true, decoded }),
    verifySuperAdminActor: async () => { verifyCalls += 1; return actorCheck; },
    // Mirrors the production claim-binding invariants without bypassing them.
    assertAdminApplicationClaims: (requestAuth, brandId, actor, verified = {}) => {
      const claims = requestAuth.decoded || {};
      if (claims.drcyjIdentity !== true
        || claims.identityVersion !== "application-identity-v1"
        || claims.brandId !== brandId
        || claims.roleId !== "director"
        || claims.accountId !== actor.accountId
        || (verified.actorAccountId && verified.actorAccountId !== actor.accountId)) {
        throw new Error("admin_application_identity_mismatch");
      }
    },
    getBrandSettingDoc: (_db, brandId, settingId) => ref(`permissions:${brandId}:${settingId}`),
    getBrandCollection: (_db, brandId, collectionId) => ({ doc: () => ref(`audit:${brandId}:${collectionId}`) }),
  });
  return { handler: factory.manageModulePermissions, records, audits, get verifyCalls() { return verifyCalls; }, get directPermissionReads() { return directPermissionReads; } };
}

test("Batch 2A action schema is explicit, default-deny, and keeps legacy module permissions intact", () => {
  assert.deepEqual(ACTIVITY_SALES_ACTION_IDS, [
    "view", "create", "edit", "submit", "approve", "publish", "changeTarget", "changeStores", "extend", "terminate", "close", "approveCloseRevision",
  ]);
  assert.deepEqual(normalizeActivitySalesActionsByRole(undefined), emptyActivitySalesActionsByRole());
  const legacy = normalizeModulePermissions(permissions());
  assert.deepEqual(legacy.activitySalesActionsByRole, emptyActivitySalesActionsByRole());
  assert.deepEqual(legacy.director, ["dashboard", "settings"]);
  assert.deepEqual(legacy.directorLevels.operation_admin, ["dashboard"]);
});

test("Batch 2A accepts only the twelve canonical actions and keeps director levels separate", () => {
  const parsed = parseRequestedActivitySalesActionsByRole(activityActions({
    manager: ["view", "publish"],
    directorLevels: { operation_admin: ["approve", "close"] },
  }));
  assert.deepEqual(parsed.manager, ["publish", "view"]);
  assert.deepEqual(parsed.director, []);
  assert.deepEqual(parsed.directorLevels.operation_admin, ["approve", "close"]);
  assert.deepEqual(parsed.directorLevels.finance_admin, []);
  assert.throws(() => parseRequestedActivitySalesActionsByRole(activityActions({ manager: ["bypassAuthorization"] })), /不支援/);
  assert.throws(() => parseRequestedActivitySalesActionsByRole({ ...activityActions(), unknownRole: ["view"] }), /不支援/);
  assert.throws(() => parseRequestedActivitySalesActionsByRole(activityActions({ directorLevels: { unknown: ["view"] } })), /不支援/);
});

test("Batch 2A valid canonical super admin update writes all three brands independently with OCC audit", async () => {
  for (const brandId of ["cyj", "anniu", "yibo"]) {
    const env = makeEnvironment({ dataByBrand: { [`${brandId}:permissions`]: permissions() }, decoded: { drcyjIdentity: true, identityVersion: "application-identity-v1", brandId, roleId: "director", accountId: "director-1" } });
    const requested = permissions({ activitySalesActionsByRole: activityActions({ manager: ["view", "submit"], directorLevels: { operation_admin: ["approve"] } }) });
    const res = response();
    await env.handler(makeRequest({ brandId, permissions: requested }), res);
    assert.equal(res.statusCode, 200);
    const saved = env.records.get(`${brandId}:permissions`);
    assert.equal(saved.revision, 1);
    assert.deepEqual(saved.manager, ["dashboard"]);
    assert.deepEqual(saved.activitySalesActionsByRole.manager, ["submit", "view"]);
    assert.deepEqual(saved.activitySalesActionsByRole.directorLevels.operation_admin, ["approve"]);
    assert.equal(env.audits.length, 1);
    assert.deepEqual(env.audits[0].data.activitySalesActionsBefore, emptyActivitySalesActionsByRole());
    assert.deepEqual(env.audits[0].data.activitySalesActionsAfter, saved.activitySalesActionsByRole);
    assert.equal(env.audits[0].data.revisionBefore, 0);
    assert.equal(env.audits[0].data.revisionAfter, 1);
  }
});

test("Batch 2A preserves existing activity grants when legacy SettingsView payload omits the new field", async () => {
  const existingActions = activityActions({ trainer: ["view"] });
  const env = makeEnvironment({ dataByBrand: { "cyj:permissions": permissions({ activitySalesActionsByRole: existingActions, revision: 4 }) } });
  const legacyPayload = permissions({ revision: 4 });
  const res = response();
  await env.handler(makeRequest({ permissions: legacyPayload, expectedRevision: 4 }), res);
  assert.equal(res.statusCode, 200);
  assert.deepEqual(env.records.get("cyj:permissions").activitySalesActionsByRole, existingActions);
});

test("Batch 2A rejects invalid grants and stale revisions without writes", async () => {
  const env = makeEnvironment({ dataByBrand: { "cyj:permissions": permissions({ revision: 3 }) } });
  const invalid = permissions({ activitySalesActionsByRole: activityActions({ store: ["superAdmin"] }) });
  const invalidRes = response();
  await env.handler(makeRequest({ permissions: invalid, expectedRevision: 3 }), invalidRes);
  assert.equal(invalidRes.statusCode, 400);
  assert.equal(invalidRes.body.code, "ACTIVITY_SALES_ACTIONS_INVALID");
  assert.equal(env.audits.length, 0);
  const staleRes = response();
  await env.handler(makeRequest({ permissions: permissions(), expectedRevision: 2 }), staleRes);
  assert.equal(staleRes.statusCode, 409);
  assert.equal(staleRes.body.code, "MODULE_PERMISSIONS_CONFLICT");
  assert.equal(env.records.get("cyj:permissions").revision, 3);
});

test("Batch 2A fails closed before trusted-device verification for forged identity actor, brand, or role", async () => {
  const scenarios = [
    { request: makeRequest({ accountId: "forged" }), decoded: { drcyjIdentity: true, identityVersion: "application-identity-v1", brandId: "cyj", roleId: "director", accountId: "director-1" } },
    { request: makeRequest({ brandId: "anniu" }), decoded: { drcyjIdentity: true, identityVersion: "application-identity-v1", brandId: "cyj", roleId: "director", accountId: "director-1" } },
    { request: makeRequest(), decoded: { drcyjIdentity: true, identityVersion: "application-identity-v1", brandId: "cyj", roleId: "manager", accountId: "director-1" } },
    { request: makeRequest(), decoded: {} },
  ];
  for (const scenario of scenarios) {
    const env = makeEnvironment({ decoded: scenario.decoded });
    const res = response();
    await env.handler(scenario.request, res);
    assert.equal(res.statusCode, 403);
    assert.equal(res.body.code, "admin_application_identity_mismatch");
    assert.equal(env.verifyCalls, 0);
  }
});

test("Batch 2A denies non-super-admin, inactive, untrusted, or stale-credential verification outcomes", async () => {
  for (const actorCheck of [
    { ok: false, reason: "not_super_admin" },
    { ok: false, reason: "inactive_account" },
    { ok: false, reason: "untrusted_device" },
    { ok: false, reason: "invalid_fresh_credential" },
  ]) {
    const env = makeEnvironment({ actorCheck });
    const res = response();
    await env.handler(makeRequest(), res);
    assert.equal(res.statusCode, 403);
    assert.equal(env.records.size, 0);
    assert.equal(env.audits.length, 0);
  }
});

test("Batch 2A treats an audit write failure as an atomic transaction failure", async () => {
  const original = permissions({ revision: 0 });
  const env = makeEnvironment({ dataByBrand: { "cyj:permissions": original }, failAudit: true });
  const res = response();
  await env.handler(makeRequest({ permissions: permissions({ activitySalesActionsByRole: activityActions({ therapist: ["view"] }) }) }), res);
  assert.equal(res.statusCode, 500);
  assert.deepEqual(env.records.get("cyj:permissions"), original);
  assert.equal(env.audits.length, 0);
});

test("Batch 2A never invents grants for unknown roles, levels, or empty arrays", () => {
  const empty = parseRequestedActivitySalesActionsByRole(activityActions({ director: [], directorLevels: { viewer: [] } }));
  ROLES.forEach((role) => assert.deepEqual(empty[role], []));
  LEVELS.forEach((level) => assert.deepEqual(empty.directorLevels[level], []));
});

test("read_authority_snapshot returns only one brand's direct director actions without writes", async () => {
  const original = permissions({
    revision: 7,
    activitySalesActionsByRole: activityActions({ director: ["view", " publish ", "view", "unknown-action"] }),
  });
  const env = makeEnvironment({ dataByBrand: { "cyj:permissions": original } });
  const res = response();
  await env.handler(makeRequest({ action: MODULE_PERMISSIONS_READ_AUTHORITY_SNAPSHOT_ACTION }), res);

  assert.equal(res.statusCode, 200);
  assert.deepEqual(res.body, {
    ok: true,
    authoritySnapshot: {
      brandId: "cyj",
      documentId: "permissions",
      revision: 7,
      rawDirectorActionIds: ["view", " publish ", "view", "unknown-action"],
      normalizedDirectorActionIds: ["publish", "view"],
    },
  });
  assert.equal(env.directPermissionReads, 1);
  assert.equal(env.audits.length, 0);
  assert.deepEqual(env.records.get("cyj:permissions"), original);
});

test("read_authority_snapshot preserves valid zero-grant state and reports a missing document", async () => {
  const noGrant = makeEnvironment({ dataByBrand: { "cyj:permissions": permissions({ revision: 2, activitySalesActionsByRole: activityActions() }) } });
  const noGrantRes = response();
  await noGrant.handler(makeRequest({ action: MODULE_PERMISSIONS_READ_AUTHORITY_SNAPSHOT_ACTION }), noGrantRes);
  assert.equal(noGrantRes.statusCode, 200);
  assert.deepEqual(noGrantRes.body.authoritySnapshot.rawDirectorActionIds, []);
  assert.deepEqual(noGrantRes.body.authoritySnapshot.normalizedDirectorActionIds, []);
  assert.equal(noGrant.audits.length, 0);

  const missing = makeEnvironment();
  const missingRes = response();
  await missing.handler(makeRequest({ action: MODULE_PERMISSIONS_READ_AUTHORITY_SNAPSHOT_ACTION }), missingRes);
  assert.equal(missingRes.statusCode, 404);
  assert.equal(missingRes.body.code, "MODULE_PERMISSIONS_NOT_FOUND");
  assert.equal(missing.directPermissionReads, 1);
  assert.equal(missing.audits.length, 0);
});

test("read_authority_snapshot fails closed for identity, trusted-device, and cross-brand attempts before a read", async () => {
  const scenarios = [
    { decoded: { drcyjIdentity: true, identityVersion: "application-identity-v1", brandId: "cyj", roleId: "director", accountId: "other" }, actorCheck: { ok: true }, request: makeRequest({ action: MODULE_PERMISSIONS_READ_AUTHORITY_SNAPSHOT_ACTION }) },
    { decoded: { drcyjIdentity: true, identityVersion: "application-identity-v1", brandId: "anniu", roleId: "director", accountId: "director-1" }, actorCheck: { ok: true }, request: makeRequest({ action: MODULE_PERMISSIONS_READ_AUTHORITY_SNAPSHOT_ACTION }) },
    { decoded: { drcyjIdentity: true, identityVersion: "application-identity-v1", brandId: "cyj", roleId: "director", accountId: "director-1" }, actorCheck: { ok: false, reason: "untrusted_device" }, request: makeRequest({ action: MODULE_PERMISSIONS_READ_AUTHORITY_SNAPSHOT_ACTION }) },
  ];
  for (const scenario of scenarios) {
    const env = makeEnvironment({ dataByBrand: { "cyj:permissions": permissions() }, decoded: scenario.decoded, actorCheck: scenario.actorCheck });
    const res = response();
    await env.handler(scenario.request, res);
    assert.equal(res.statusCode, 403);
    assert.equal(env.directPermissionReads, 0);
    assert.equal(env.audits.length, 0);
  }
});

test("read_authority_snapshot rejects unsupported actions and keeps the legacy update writer contract", async () => {
  const env = makeEnvironment({ dataByBrand: { "cyj:permissions": permissions({ revision: 3 }) } });
  const invalidRes = response();
  await env.handler(makeRequest({ action: "read_everything" }), invalidRes);
  assert.equal(invalidRes.statusCode, 400);
  assert.equal(invalidRes.body.code, "MODULE_PERMISSIONS_ACTION_INVALID");
  assert.equal(env.directPermissionReads, 0);

  const writeRes = response();
  await env.handler(makeRequest({ expectedRevision: 3, permissions: permissions({ revision: 3, activitySalesActionsByRole: activityActions({ director: ["view"] }) }) }), writeRes);
  assert.equal(writeRes.statusCode, 200);
  assert.equal(writeRes.body.permissions.revision, 4);
  assert.deepEqual(writeRes.body.permissions.activitySalesActionsByRole.director, ["view"]);
  assert.equal(env.audits.length, 1);
});
