import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const app = fs.readFileSync(path.join(root, "src/App.jsx"), "utf8");
const settings = fs.readFileSync(path.join(root, "src/components/SettingsView.jsx"), "utf8");

const section = (startNeedle, endNeedle) => {
  const start = app.indexOf(startNeedle);
  const end = app.indexOf(endNeedle, start);
  assert.ok(start >= 0 && end > start, `expected App section: ${startNeedle}`);
  return app.slice(start, end);
};

const activate = section("const activateApplicationIdentitySession", "const stageRestoredApplicationIdentity");
const restore = section("const stageRestoredApplicationIdentity", "useEffect(() => {\n    if (!userRole");
const observer = section("const unsubscribe = onAuthStateChanged", "const initialToken =");
const login = section("const handleLogin = useCallback", "const resumePendingDeviceLogin");
const userTransitionReset = section("useEffect(() => {\n    if (!user) return;", "useEffect(() => {\n    if (!user) return undefined;");
const scopeKey = (user, identity, permissionContext) => {
  const principalKey = user?.uid && identity?.brandId && identity?.roleId && identity?.accountId
    ? `${user.uid}:${identity.brandId}:${identity.roleId}:${identity.accountId}`
    : "";
  return permissionContext?.status === "ready" && permissionContext.brandId === identity?.brandId && permissionContext.principalKey === principalKey
    ? principalKey
    : "";
};

test("anonymous bootstrap remains anonymous and cannot form an Activity permission principal", () => {
  assert.match(observer, /if \(firebaseUser\.isAnonymous\) \{[\s\S]*setUser\(\(previous\) => previous \|\| firebaseUser\)/);
  const identity = { uid: "verified-uid", brandId: "cyj", roleId: "director", accountId: "director-1" };
  const ready = { status: "ready", brandId: "cyj", principalKey: "verified-uid:cyj:director:director-1" };
  assert.equal(scopeKey({ uid: "anonymous-uid" }, identity, ready), "");
  assert.match(settings, /permissionContext\?\.status !== "ready"/);
});

test("interactive Custom Token user is published only after claims, attempt, and Authority validation", () => {
  const verifiedAt = activate.indexOf("applicationSessionIdentityRef.current = verifiedSessionIdentity;");
  assert.ok(verifiedAt >= 0);
  assert.doesNotMatch(activate, /setUser\(userCredential\.user\)/, "activation must not publish the Custom Token user while Authority is in flight");
  assert.match(activate, /claims\?\.drcyjIdentity === true/);
  assert.match(activate, /String\(userCredential\.user\?\.uid \|\| ""\) === String\(identity\?\.uid \|\| ""\)/);
  assert.match(activate, /!loginAttempt \|\|[\s\S]*loginAttempt\.accountId !== expectedAccountId/);
  const authorityAt = login.indexOf("const authorityReady = await fetchApplicationSessionAuthority(activatedIdentity);");
  const publishAt = login.indexOf("setUser(verifiedFirebaseUser);");
  assert.ok(authorityAt >= 0 && publishAt > authorityAt, "user publication must wait for Authority completion");
  assert.match(login, /String\(verifiedFirebaseUser\.uid \|\| ""\) !== String\(activatedIdentity\.uid \|\| ""\)/);
  const interactiveObserver = observer.slice(observer.indexOf("if (isCurrentInteractiveAuth)"), observer.indexOf("if (attemptState.retiredUids"));
  assert.doesNotMatch(interactiveObserver, /setUser\(/, "observer must not publish an unverified Custom Token callback");
});

test("publishing a matching verified user does not retire the completed Authority context", () => {
  assert.match(userTransitionReset, /const userMatchesVerifiedApplicationIdentity = Boolean\([\s\S]*String\(user\.uid \|\| ""\) === String\(verifiedIdentity\.uid \|\| ""\)/);
  const preserveStart = userTransitionReset.indexOf("if (userMatchesVerifiedApplicationIdentity) {");
  const preserveAt = userTransitionReset.indexOf("return;", preserveStart);
  const retireAt = userTransitionReset.indexOf("activityPermissionRequestRef.current += 1;");
  assert.ok(preserveStart >= 0 && preserveAt > preserveStart && retireAt > preserveAt, "only a real transition may invalidate permission authority");
  assert.match(userTransitionReset, /setPermissions\(DEFAULT_PERMISSIONS\);/);
});

test("persisted user is published only after refreshed claims, request, and current Auth UID validation", () => {
  const validationAt = restore.indexOf("claims?.drcyjIdentity !== true");
  const publishAt = restore.indexOf("setUser(firebaseUser);");
  assert.ok(validationAt >= 0 && publishAt > validationAt);
  assert.match(restore, /restoreRequestId !== applicationSessionRestoreRequestRef\.current/);
  assert.match(restore, /auth\.currentUser\?\.uid !== uid/);
  assert.match(restore, /setApplicationSessionIdentity\(restoredIdentity\);[\s\S]*setUser\(firebaseUser\);/);
});

test("retired restores cannot restart authority reads during an interactive session", () => {
  const effect = section("const pending = pendingApplicationSessionRestore;", "// B1C2E-2");
  const guardAt = effect.indexOf("pending.restoreRequestId !== applicationSessionRestoreRequestRef.current");
  const fetchAt = effect.indexOf("await fetchApplicationSessionAuthority(identity)");
  assert.ok(guardAt >= 0 && fetchAt > guardAt);
  assert.match(login, /applicationSessionRestoreRequestRef\.current \+= 1;\s*setPendingApplicationSessionRestore\(null\);/);
  const logout = section("const handleLogout = useCallback", "useEffect(() => {\n    const globalVersionRef");
  assert.match(logout, /applicationSessionRestoreRequestRef\.current \+= 1;\s*setPendingApplicationSessionRestore\(null\);/);
  assert.match(effect, /await handleLogoutRef\.current\(/);
  assert.doesNotMatch(effect, /\[pendingApplicationSessionRestore, currentBrandId, fetchApplicationSessionAuthority, handleLogout\]/);
});

test("verified UID forms the same ready principal consumed by SettingsView", () => {
  const identity = { uid: "verified-uid", brandId: "cyj", roleId: "director", accountId: "director-1" };
  const ready = { status: "ready", brandId: "cyj", principalKey: "verified-uid:cyj:director:director-1" };
  assert.equal(scopeKey({ uid: "verified-uid" }, identity, ready), ready.principalKey);
  assert.match(settings, /const principalKey = uid && brandId && roleId && accountId \? `\$\{uid\}:\$\{brandId\}:\$\{roleId\}:\$\{accountId\}` : ""/);
});

test("stale, logout, brand-switch, and trust protections remain fail-closed", () => {
  assert.match(observer, /if \(attemptState\.retiredUids\.delete\(firebaseUid\)\)/);
  assert.match(observer, /restoreRequestId !== applicationSessionRestoreRequestRef\.current/);
  assert.match(app, /attemptState\.epoch \+= 1/);
  assert.match(app, /applicationSessionRestoreRequestRef\.current \+= 1/);
  assert.match(app, /status: "reverify_required"/);
  assert.doesNotMatch(restore, /status: "trusted"/);
  assert.match(app, /activityPermissionReadiness[\s\S]*status: "invalid"/);
});
