import { CURRENT_APP_VERSION_SOURCE_PATTERN } from "./helpers/appVersionContract.js";
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const root = path.resolve(__dirname, "..");
const read = (relativePath) => fs.readFileSync(path.join(root, relativePath), "utf8");

const app = read("src/App.jsx");
const login = read("src/components/LoginView.jsx");
const backend = read("functions/deviceApproval.js");
const rules = read("firestore.rules");

test("B1B1 credential verification remains mandatory under the B1B2 session cutover", () => {
  assert.match(app, /ok:\s*false,[\s\S]{0,120}allowed:\s*false,[\s\S]{0,120}credentialVerified:\s*false/);
  assert.match(app, /result\?\.credentialVerified !== true/);
  assert.match(app, /const credentialVerified = error\?\.result\?\.credentialVerified === true/);
  assert.match(app, /requestApplicationIdentityToken:\s*true/);
  assert.match(app, /allowed:\s*false,[\s\S]{0,180}credentialVerified,/);
});

test("offline or missing-role login can no longer bypass server credential authority", () => {
  assert.match(app, /if \(!isOnline \|\| !roleId\)\s*\{[\s\S]{0,260}ok:\s*false,[\s\S]{0,120}allowed:\s*false,[\s\S]{0,120}credentialVerified:\s*false/);
  assert.match(app, /目前無法完成帳號驗證，請確認網路後再試一次。/);
});

test("backend marks credential state explicitly before device-security and session decisions", () => {
  assert.match(backend, /let credentialVerified = false/);
  assert.match(backend, /if \(!requestAuth\.ok\) return res\.status\(401\)\.json\(\{ ok: false, credentialVerified: false/);
  assert.match(backend, /if \(!credential\.ok\)\s*\{[\s\S]{0,1000}return res\.status\(401\)\.json\(\{ ok: false, credentialVerified: false/);
  assert.match(backend, /if \(checked\.throttled\) return res\.status\(429\)\.json\(\{ ok: false, credentialVerified: false/);
  assert.match(backend, /credentialVerified = true;/);
  assert.match(backend, /const sessionEligible = payload\?\.allowed === true/);
  assert.match(backend, /credentialVerified:\s*true,[\s\S]{0,220}applicationIdentity:/);
});

test("B1B2 fails closed when secure application session issuance is incomplete", () => {
  assert.match(backend, /return res\.status\(503\)\.json\(\{[\s\S]{0,220}credentialVerified,/);
  assert.match(app, /requestApplicationIdentityToken:\s*true/);
  assert.match(app, /allowed:\s*false,[\s\S]{0,120}credentialVerified,/);
  assert.match(app, /登入工作階段未建立/);
  assert.doesNotMatch(app, /const mustBlock = !credentialVerified \|\| shouldFailClosed/);
});

test("B1C2C1 removes browser password comparison and delegates every role login to backend authority", () => {
  assert.doesNotMatch(login, /password === correctPass/);
  assert.doesNotMatch(login, /account && account\.password === password/);
  assert.doesNotMatch(login, /therapist && therapist\.password === tPassword/);
  assert.doesNotMatch(login, /managerAuth|masterAuth|trainerAuth|directorAuth/);
  assert.match(login, /const finishBackendLogin = async/);
  assert.match(login, /result\?\.credentialRejected/);
  assert.match(login, /onChangeApplicationPassword/);
  for (const role of ["director", "trainer", "manager", "store", "therapist"]) {
    assert.match(login, new RegExp(`roleId: \"${role}\"`));
  }
});

test("B1B2 server-issued application session is now consumed by Firestore claim enforcement", () => {
  assert.match(app, /requestApplicationIdentityToken\s*:\s*true/);
  assert.match(app, /applicationIdentityCustomToken/);
  assert.match(app, /signInWithCustomToken\(auth, customToken\)/);
  assert.match(app, /claims\?\.drcyjIdentity === true/);
  assert.match(app, /signInAnonymously\(auth\)/);
  assert.match(rules, /request\.auth\.token\.drcyjIdentity == true/);
  assert.match(rules, /request\.auth\.token\.identityVersion == 'application-identity-v1'/);
  assert.match(app, CURRENT_APP_VERSION_SOURCE_PATTERN);
});
