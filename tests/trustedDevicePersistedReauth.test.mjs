import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const app = fs.readFileSync(path.join(root, "src/App.jsx"), "utf8");
const restoreStart = app.indexOf("const restoreAuthority = async () => {");
const restoreEnd = app.indexOf("restoreAuthority();", restoreStart);
const restore = app.slice(restoreStart, restoreEnd);
const loginStart = app.indexOf("const handleLogin");
const loginEnd = app.indexOf("const resumePendingDeviceLogin", loginStart);
const login = app.slice(loginStart, loginEnd);

test("persisted identity restoration never creates an operational shell without a fresh device check", () => {
  assert.ok(restoreStart >= 0 && restoreEnd > restoreStart);
  assert.match(restore, /if \(!stillCurrent\) return;/);
  assert.match(restore, /if \(!authorityReady\)/);
  assert.match(restore, /status: "reverify_required"/);
  assert.match(restore, /需要重新驗證裝置信任，請重新登入。/);
  assert.match(restore, /await handleLogoutRef\.current\("已還原工作階段需重新驗證裝置信任"\)/);
  assert.doesNotMatch(restore, /setUserRole\(roleId\)/);
  assert.doesNotMatch(restore, /status: "trusted"/);
});

test("the existing interactive password and Backend-device verification path remains the only trust promotion", () => {
  assert.match(login, /const deviceSecurity = await registerAccountDevice/);
  assert.match(login, /await activateApplicationIdentitySession/);
  assert.match(login, /const authorityReady = await fetchApplicationSessionAuthority/);
  assert.match(login, /let nextTrustStatus = "trusted"/);
  assert.match(login, /deviceSecurity\?\.deviceStatus === "check_failed"/);
  assert.match(login, /deviceSecurity\?\.deviceTrusted === false/);
});

test("the reauthentication handoff preserves existing epoch invalidation and does not alter Activity grants", () => {
  const logoutStart = app.indexOf("const handleLogout");
  const logoutEnd = app.indexOf("useEffect(() => {\n    const globalVersionRef", logoutStart);
  const logout = app.slice(logoutStart, logoutEnd);
  assert.match(logout, /applicationSessionRestoreRequestRef\.current \+= 1/);
  assert.match(logout, /attemptState\.epoch \+= 1/);
  assert.match(logout, /setApplicationSessionIdentity\(null\)/);
  assert.match(logout, /await signInAnonymously\(auth\)/);
  assert.doesNotMatch(restore, /activitySalesActionsByRole/);
});
