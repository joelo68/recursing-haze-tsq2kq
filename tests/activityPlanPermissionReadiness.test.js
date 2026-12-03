import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { resolveActivityPlanEffectiveActions } from "../src/utils/activitySalesEffectiveActions.mjs";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const appPath = path.join(root, "src/App.jsx");
const app = fs.readFileSync(appPath, "utf8");
const pageStart = app.indexOf("export function evaluateActivityPageEntryAccess");
const pageEnd = app.indexOf("\n\n// A new module evaluation gets a new epoch", pageStart);
const start = app.indexOf("export function evaluateActivityPermissionAccess");
const end = app.indexOf("\n\nconst activityPermissionPrincipalKey", start);
assert.ok(pageStart >= 0 && pageEnd > pageStart && start >= 0 && end > start, "App must expose Activity entry and readiness evaluators");
const sandbox = { Set, Number, String, Boolean, Array, resolveActivityPlanEffectiveActions };
vm.runInNewContext(`${app.slice(pageStart, pageEnd).replaceAll("export function", "function")}\n${app.slice(start, end).replaceAll("export function", "function")}\nthis.evaluate = evaluateActivityPermissionAccess; this.pageEntry = evaluateActivityPageEntryAccess; this.inspectGate = inspectActivityPermissionGate; this.isDiagnosticEnabled = isLocalActivityPermissionDiagnosticEnabled;`, sandbox);
const evaluate = sandbox.evaluate;
const pageEntry = sandbox.pageEntry;
const inspectGate = sandbox.inspectGate;
const isDiagnosticEnabled = sandbox.isDiagnosticEnabled;

const identity = ({ brandId = "cyj", roleId = "director", accountId = "director-1", uid = "uid-1" } = {}) => ({ brandId, roleId, accountId, uid, ...(roleId === "director" ? { directorLevel: "operation_admin" } : {}) });
const key = (value) => `${value.uid}:${value.brandId}:${value.roleId}:${value.accountId}`;
const ready = (value, status = "ready", runtimeEpoch = "current-runtime") => ({ status, brandId: value.brandId, roleId: value.roleId, principalKey: key(value), runtimeEpoch });
const permissions = (roleId = "director", actions = ["view", "create", "edit"], extra = {}) => ({ [roleId]: ["activity-plans"], directorLevels: { operation_admin: ["activity-plans"] }, activitySalesActionsByRole: { [roleId]: actions, ...extra } });
const access = ({ action = "view", currentBrandId, userRole, sessionIdentity, permissionState, readiness, runtimeEpoch = "current-runtime" } = {}) => evaluate({
  action, currentBrandId, userRole, sessionIdentity, permissions: permissionState, readiness, runtimeEpoch,
});
const shell = ({ currentBrandId, userRole = "director", sessionIdentity } = {}) => pageEntry({ currentBrandId, userRole, sessionIdentity });

test("behavior: default deny covers undefined, legacy, empty, unknown role/action, and unready sources", () => {
  const director = identity();
  const source = ready(director);
  assert.equal(access({ currentBrandId: "cyj", userRole: "director", sessionIdentity: director }), false);
  assert.equal(access({ currentBrandId: "cyj", userRole: "director", sessionIdentity: director, permissionState: {} , readiness: source }), false);
  assert.equal(access({ currentBrandId: "cyj", userRole: "director", sessionIdentity: director, permissionState: permissions("director", []), readiness: source }), false);
  assert.equal(access({ currentBrandId: "cyj", userRole: "unknown", sessionIdentity: identity({ roleId: "unknown" }), permissionState: permissions("unknown", ["view"]), readiness: ready(identity({ roleId: "unknown" })) }), false);
  assert.equal(access({ action: "publish", currentBrandId: "cyj", userRole: "director", sessionIdentity: director, permissionState: permissions("director", ["view", "create", "edit"]), readiness: source }), false, "publish needs its own grant");
  assert.equal(access({ action: "publish", currentBrandId: "cyj", userRole: "director", sessionIdentity: director, permissionState: permissions("director", ["view", "publish"]), readiness: source }), true);
  assert.equal(access({ currentBrandId: "cyj", userRole: "director", sessionIdentity: director, permissionState: permissions(), readiness: ready(director, "loading") }), false);
});

test("behavior: only a verified current-session master credential or super_admin can enter the no-grant page shell", () => {
  const superAdmin = { ...identity(), directorLevel: "super_admin" };
  const master = { ...identity(), isMasterCredential: true };
  assert.equal(shell({ currentBrandId: "cyj", sessionIdentity: superAdmin }), true);
  assert.equal(shell({ currentBrandId: "cyj", sessionIdentity: master }), true);
  assert.equal(access({ currentBrandId: "cyj", userRole: "director", sessionIdentity: superAdmin, permissionState: permissions("director", []), readiness: ready(superAdmin) }), true, "verified super admin receives view after authority readiness");
  assert.equal(shell({ currentBrandId: "anniu", sessionIdentity: superAdmin }), false, "brand mismatch");
  assert.equal(shell({ currentBrandId: "cyj", sessionIdentity: { ...identity(), directorLevel: "operation_admin" } }), false, "ordinary director");
  assert.equal(shell({ currentBrandId: "cyj", userRole: "trainer", sessionIdentity: superAdmin }), false, "role mismatch");
  assert.equal(shell({ currentBrandId: "cyj", sessionIdentity: { ...identity(), isSuperAdmin: true } }), false, "client-only isSuperAdmin is ignored");
  assert.equal(shell({ currentBrandId: "cyj", sessionIdentity: { ...identity(), userName: "Joe" } }), false, "name fallback is ignored");
  assert.equal(shell({ currentBrandId: "cyj", sessionIdentity: null }), false, "logout");
});

test("behavior: brand-bound readiness denies the old grant in the same render and accepts only the matching loaded brand", () => {
  const cyj = identity({ brandId: "cyj" });
  const anniu = identity({ brandId: "anniu" });
  const yibo = identity({ brandId: "yibo" });
  assert.equal(access({ currentBrandId: "anniu", userRole: "director", sessionIdentity: anniu, permissionState: permissions(), readiness: ready(cyj) }), false, "CYJ cannot authorize ANNIU");
  assert.equal(access({ currentBrandId: "anniu", userRole: "director", sessionIdentity: anniu, permissionState: permissions(), readiness: ready(anniu) }), true, "ANNIU succeeds only after its source is ready");
  assert.equal(access({ currentBrandId: "yibo", userRole: "director", sessionIdentity: yibo, permissionState: permissions(), readiness: ready(anniu) }), false, "ANNIU cannot authorize YIBO");
  assert.equal(access({ currentBrandId: "cyj", userRole: "director", sessionIdentity: cyj, permissionState: permissions(), readiness: ready(yibo) }), false, "YIBO cannot authorize CYJ");
});

test("behavior: identity, account, role, session, and directorLevels cannot revive a grant", () => {
  const director = identity();
  const source = ready(director);
  assert.equal(access({ currentBrandId: "cyj", userRole: "director", sessionIdentity: null, permissionState: permissions(), readiness: source }), false, "logout");
  assert.equal(access({ currentBrandId: "cyj", userRole: "director", sessionIdentity: identity({ accountId: "director-2" }), permissionState: permissions(), readiness: source }), false, "account switch");
  assert.equal(access({ currentBrandId: "cyj", userRole: "trainer", sessionIdentity: identity({ roleId: "trainer" }), permissionState: permissions("trainer", ["view"]), readiness: source }), false, "role switch");
  assert.equal(access({ currentBrandId: "cyj", userRole: "director", sessionIdentity: identity({ uid: "new-session" }), permissionState: permissions(), readiness: source }), false, "session switch");
  assert.equal(access({ currentBrandId: "cyj", userRole: "director", sessionIdentity: director, permissionState: { activitySalesActionsByRole: { director: [], directorLevels: { operation_admin: ["view"] } } }, readiness: source }), false, "directorLevels ignored");
});

test("behavior: failed refresh, revocation, and stale responses remain denied until the exact current source is ready", () => {
  const brandA = identity({ brandId: "cyj" });
  const brandB = identity({ brandId: "anniu" });
  const active = permissions();
  assert.equal(access({ currentBrandId: "cyj", userRole: "director", sessionIdentity: brandA, permissionState: active, readiness: ready(brandA, "invalid") }), false, "failed refresh");
  assert.equal(access({ currentBrandId: "cyj", userRole: "director", sessionIdentity: brandA, permissionState: active, readiness: ready(brandA, "ready", "older-runtime") }), false, "Fast Refresh epoch mismatch");
  assert.equal(access({ currentBrandId: "anniu", userRole: "director", sessionIdentity: brandB, permissionState: active, readiness: ready(brandA) }), false, "late A response cannot revive B");
  assert.equal(access({ currentBrandId: "anniu", userRole: "director", sessionIdentity: brandB, permissionState: permissions("director", []), readiness: ready(brandB) }), false, "view revocation hides navigation and renderer");
  assert.equal(access({ currentBrandId: "anniu", userRole: "director", sessionIdentity: brandB, permissionState: active, readiness: ready(brandB) }), true, "successful current refresh restores access");
});

test("diagnostic: local display is triple-gated and explains the existing fail-closed decision without changing it", () => {
  assert.equal(isDiagnosticEnabled({ isDev: true, hostname: "localhost", diagnosticSwitch: "1" }), true);
  assert.equal(isDiagnosticEnabled({ isDev: true, hostname: "127.0.0.1", sessionDiagnosticSwitch: "1" }), true, "session-only switch supports the existing Vite session");
  assert.equal(isDiagnosticEnabled({ isDev: false, hostname: "localhost", diagnosticSwitch: "1" }), false, "production build is excluded");
  assert.equal(isDiagnosticEnabled({ isDev: true, hostname: "example.test", diagnosticSwitch: "1" }), false, "non-loopback hostname is excluded");
  assert.equal(isDiagnosticEnabled({ isDev: true, hostname: "127.0.0.1", diagnosticSwitch: "", sessionDiagnosticSwitch: "" }), false, "explicit switch is required");

  const director = identity();
  const diagnostic = (overrides = {}) => inspectGate({
    currentBrandId: "cyj",
    userRole: "director",
    sessionIdentity: director,
    permissions: permissions(),
    readiness: ready(director),
    permissionContext: { revision: 7 },
    runtimeEpoch: "current-runtime",
    ...overrides,
  });
  assert.equal(diagnostic().failClosedReason, "VIEW_ALLOWED");
  assert.equal(diagnostic().canUseActivityView, true);
  assert.equal(diagnostic().permissionRevision, 7);
  assert.equal(diagnostic().rawDirectorActionIds, "RAW_UNAVAILABLE");
  assert.equal(diagnostic().normalizedDirectorActionIds.join(","), "create,edit,view");
  assert.equal(diagnostic({ readiness: ready(director, "loading") }).failClosedReason, "READINESS_NOT_READY");
  assert.equal(diagnostic({ readiness: { ...ready(director, "loading"), brandId: "anniu" } }).failClosedReason, "READINESS_NOT_READY", "matches the evaluator's readiness-first short circuit");
  assert.equal(diagnostic({ readiness: { ...ready(director), brandId: "anniu" } }).failClosedReason, "BRAND_MISMATCH");
  assert.equal(diagnostic({ readiness: { ...ready(director), roleId: "trainer" } }).failClosedReason, "ROLE_MISMATCH");
  assert.equal(diagnostic({ readiness: { ...ready(director), principalKey: "different" } }).failClosedReason, "PRINCIPAL_MISMATCH");
  assert.equal(diagnostic({ readiness: { ...ready(director), runtimeEpoch: "old" } }).failClosedReason, "EPOCH_MISMATCH");
  assert.equal(diagnostic({ permissions: permissions("director", []) }).failClosedReason, "VIEW_NOT_AUTHORIZED");
  assert.equal(diagnostic({ sessionIdentity: null }).failClosedReason, "UNKNOWN");
});

test("integration: App uses the same readiness gate for navigation and the active view while other modules retain their existing path", () => {
  assert.match(app, /if \(viewId === "activity-plans"\) return canUseActivityPageEntry\(\) \|\| canUseActivityAction\("view"\);/);
  assert.match(app, /permissions=\{navigationPermissions\}[\s\S]*canAccessView=\{canDirectorAccessView\}/);
  assert.match(app, /activeView === "activity-plans" && canDirectorAccessView\("activity-plans"\) && <ActivityPlanView \/>/);
  assert.match(app, /activeView === "activity-plans" && !canDirectorAccessView\(activeView\)/);
  assert.match(app, /permissions: activeView === "activity-plans" \? activityPageContextPermissions : permissions/);
  assert.match(app, /\[userRole\]: activityPlanActionGrants,/, "the view receives only readiness-checked effective actions");
  assert.match(app, /permissionRequestId === activityPermissionRequestRef\.current/, "stale authority responses are discarded");
  assert.match(app, /liveIdentity\?\.accountId/, "stale account changes are discarded");
  assert.match(app, /if \(userRole !== "director"\) return;/, "existing non-Activity module behavior remains in the director branch");
  assert.match(app, /VITE_DRCYJ_ACTIVITY_PERMISSION_DIAGNOSTIC/, "local diagnostic needs an explicit Vite switch");
  assert.match(app, /activityPermissionDiagnostic/, "ActivityPlanView receives only the derived diagnostic snapshot");
});

test('unchecked view cannot open Activity for assigned roles; restoring it requires current readiness', () => {
  for (const roleId of ['trainer', 'manager', 'store', 'therapist']) {
    const sessionIdentity = identity({ roleId, accountId: `${roleId}-1` });
    const permissionState = permissions(roleId, []);
    assert.equal(pageEntry({ currentBrandId: 'cyj', userRole: roleId, sessionIdentity, permissions: permissionState }), false);
    assert.equal(access({ currentBrandId:'cyj', userRole:roleId, sessionIdentity, permissionState, readiness:ready(sessionIdentity) }), false);
    const granted = permissions(roleId, ['view']);
    assert.equal(access({ currentBrandId:'cyj', userRole:roleId, sessionIdentity, permissionState:granted, readiness:ready(sessionIdentity) }), true);
    assert.equal(access({ currentBrandId:'cyj', userRole:roleId, sessionIdentity, permissionState:granted, readiness:ready(sessionIdentity,'loading') }), false);
  }
});
