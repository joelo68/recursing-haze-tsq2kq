import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const {
  ACTIVITY_FOUNDATION_VALIDATE,
  createActivitySalesAuthorityPolicy,
} = require("../functions/activitySalesAuthority");

function validEvidence(overrides = {}) {
  return {
    authenticated: true,
    identity: {
      applicationIdentityValid: true,
      identityVersion: "application-identity-v1",
      uid: "identity:anniu:director:director-1",
      accountId: "director-1",
      brandId: "anniu",
      roleId: "director",
    },
    trustedDevice: { verified: true },
    account: { active: true },
    brandScope: ["anniu"],
    storeScope: { storeIds: ["anniu-store-1"] },
    allowedRoleIds: ["director"],
    allowedActions: [ACTIVITY_FOUNDATION_VALIDATE],
    ...overrides,
  };
}

function policyFor(evidence) {
  return createActivitySalesAuthorityPolicy({
    getVerifiedContext: async () => evidence,
  });
}

async function authorize(policy, overrides = {}) {
  return policy.authorize({
    request: {
      // These deliberately forged fields must not grant authority: the policy
      // uses only the injected verified evidence.
      body: { roleId: "director", directorLevel: "super_admin", isTrustedDevice: true },
    },
    action: ACTIVITY_FOUNDATION_VALIDATE,
    scope: { brandId: "anniu", storeId: "anniu-store-1" },
    ...overrides,
  });
}

test("Activity authority accepts only verified policy evidence and has no side effect", async () => {
  const result = await authorize(policyFor(validEvidence()));
  assert.equal(result.ok, true);
  assert.equal(result.action, ACTIVITY_FOUNDATION_VALIDATE);
  assert.deepEqual(result.scope, { brandId: "anniu", storeId: "anniu-store-1" });
  assert.equal(result.actor.accountId, "director-1");
});

for (const [name, evidence, expectedCode] of [
  ["missing auth", validEvidence({ authenticated: false }), "auth_required"],
  ["invalid application identity", validEvidence({ identity: { ...validEvidence().identity, applicationIdentityValid: false } }), "application_identity_invalid"],
  ["inactive account", validEvidence({ account: { active: false } }), "account_inactive"],
  ["untrusted device", validEvidence({ trustedDevice: { verified: false } }), "trusted_device_required"],
  ["missing permission evidence", validEvidence({ allowedActions: [] }), "action_permission_denied"],
]) {
  test(`Activity authority denies ${name}`, async () => {
    const result = await authorize(policyFor(evidence));
    assert.deepEqual(result, { ok: false, code: expectedCode });
  });
}

test("Activity authority denies wrong brand and wrong store", async () => {
  const policy = policyFor(validEvidence());
  assert.deepEqual(
    await authorize(policy, { scope: { brandId: "yibo", storeId: "anniu-store-1" } }),
    { ok: false, code: "brand_scope_denied" }
  );
  assert.deepEqual(
    await authorize(policy, { scope: { brandId: "anniu", storeId: "anniu-store-2" } }),
    { ok: false, code: "store_scope_denied" }
  );
});

test("Activity authority denies client-forged role and super-admin fields", async () => {
  const policy = policyFor(validEvidence({ identity: { ...validEvidence().identity, roleId: "store" } }));
  const result = await authorize(policy, {
    request: { body: { roleId: "director", directorLevel: "super_admin", isSuperAdmin: true, brandId: "anniu" } },
  });
  assert.deepEqual(result, { ok: false, code: "role_scope_denied" });
});

test("Activity authority denies unknown action, malformed claims, and resolver failure", async () => {
  const policy = policyFor(validEvidence());
  assert.deepEqual(
    await authorize(policy, { action: "activity.campaign.publish" }),
    { ok: false, code: "unsupported_action" }
  );
  assert.deepEqual(
    await authorize(policyFor(validEvidence({ identity: { ...validEvidence().identity, accountId: "" } }))),
    { ok: false, code: "identity_evidence_incomplete" }
  );
  const failing = createActivitySalesAuthorityPolicy({ getVerifiedContext: async () => { throw new Error("unexpected"); } });
  assert.deepEqual(await authorize(failing), { ok: false, code: "authority_evidence_unavailable" });
});
