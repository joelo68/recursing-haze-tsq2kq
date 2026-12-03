"use strict";

// Activity Sales V1 Batch 1 is deliberately a policy boundary only. It has no
// Firestore/Admin SDK dependency, no HTTP registration, and no business write.
// A future adapter must obtain every evidence field from existing trusted
// server authorities; request-body role/brand/store claims are never authority.

const ACTIVITY_FOUNDATION_VALIDATE = "activity.foundation.validate";
const ACTIVITY_PLAN_ACTIONS = Object.freeze(["view", "create", "edit", "publish", "changeTarget", "changeStores", "extend", "terminate", "close", "approveCloseRevision"]);
const SUPPORTED_ACTIONS = new Set([ACTIVITY_FOUNDATION_VALIDATE, ...ACTIVITY_PLAN_ACTIONS]);
const BRAND_IDS = new Set(["cyj", "anniu", "yibo"]);

function text(value) {
  return String(value || "").trim();
}

function deny(code) {
  return { ok: false, code };
}

function validBrandId(value) {
  const brandId = text(value).toLowerCase();
  return BRAND_IDS.has(brandId) ? brandId : "";
}

function hasAllowedAction(evidence, action) {
  return Array.isArray(evidence?.allowedActions)
    && evidence.allowedActions.map((item) => text(item)).includes(action);
}

function hasAllowedRole(evidence, roleId) {
  return Array.isArray(evidence?.allowedRoleIds)
    && evidence.allowedRoleIds.map((item) => text(item)).includes(roleId);
}

function hasStoreScope(evidence, storeId) {
  if (!storeId) return true;
  if (evidence?.storeScope?.allStores === true) return true;
  return Array.isArray(evidence?.storeScope?.storeIds)
    && evidence.storeScope.storeIds.map((item) => text(item)).includes(storeId);
}

function validateVerifiedEvidence(evidence) {
  const identity = evidence?.identity || {};
  const trustedDevice = evidence?.trustedDevice || {};
  const account = evidence?.account || {};
  const brandId = validBrandId(identity.brandId);

  if (evidence?.authenticated !== true) return deny("auth_required");
  if (identity.applicationIdentityValid !== true) return deny("application_identity_invalid");
  if (text(identity.identityVersion) !== "application-identity-v1") return deny("identity_version_invalid");
  if (!text(identity.uid) || !text(identity.accountId) || !brandId || !text(identity.roleId)) {
    return deny("identity_evidence_incomplete");
  }
  if (trustedDevice.verified !== true) return deny("trusted_device_required");
  if (account.active !== true) return deny("account_inactive");
  if (!Array.isArray(evidence?.brandScope) || !evidence.brandScope.map(validBrandId).includes(brandId)) {
    return deny("brand_scope_missing");
  }

  return {
    ok: true,
    actor: {
      uid: text(identity.uid),
      accountId: text(identity.accountId),
      brandId,
      roleId: text(identity.roleId),
    },
  };
}

function createActivitySalesAuthorityPolicy({ getVerifiedContext } = {}) {
  if (typeof getVerifiedContext !== "function") {
    throw new Error("missing_getVerifiedContext");
  }

  return {
    async authorize({ request = {}, action, scope = {} } = {}) {
      const normalizedAction = text(action);
      if (!SUPPORTED_ACTIONS.has(normalizedAction)) return deny("unsupported_action");

      let evidence;
      try {
        evidence = await getVerifiedContext({ request, action: normalizedAction });
      } catch {
        return deny("authority_evidence_unavailable");
      }

      const identityCheck = validateVerifiedEvidence(evidence);
      if (!identityCheck.ok) return identityCheck;

      const requestedBrandId = validBrandId(scope.brandId);
      const requestedStoreId = text(scope.storeId);
      if (!requestedBrandId) return deny("brand_scope_invalid");
      if (requestedBrandId !== identityCheck.actor.brandId) return deny("brand_scope_denied");
      if (!evidence.brandScope.map(validBrandId).includes(requestedBrandId)) return deny("brand_scope_denied");
      if (!hasAllowedRole(evidence, identityCheck.actor.roleId)) return deny("role_scope_denied");
      if (!hasStoreScope(evidence, requestedStoreId)) return deny("store_scope_denied");
      if (!hasAllowedAction(evidence, normalizedAction)) return deny("action_permission_denied");

      return {
        ok: true,
        action: normalizedAction,
        actor: identityCheck.actor,
        scope: { brandId: requestedBrandId, ...(requestedStoreId ? { storeId: requestedStoreId } : {}) },
      };
    },
  };
}

module.exports = {
  ACTIVITY_FOUNDATION_VALIDATE,
  ACTIVITY_PLAN_ACTIONS,
  createActivitySalesAuthorityPolicy,
};
