import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { initializeApp, deleteApp } from "firebase/app";
import { getAuth, connectAuthEmulator, createUserWithEmailAndPassword, signInWithEmailAndPassword, signOut } from "firebase/auth";

const require = createRequire(import.meta.url);
const admin = require("../functions/node_modules/firebase-admin");
const projectId = "demo-drcyj-activity-sales";
const firestoreHost = process.env.FIRESTORE_EMULATOR_HOST || "127.0.0.1:8080";
const authHost = process.env.FIREBASE_AUTH_EMULATOR_HOST || "127.0.0.1:9099";
const functionsHost = process.env.FUNCTIONS_EMULATOR_HOST || "";
if (!/^127\.0\.0\.1:/.test(firestoreHost) || !/^127\.0\.0\.1:/.test(authHost) || (functionsHost && !/^127\.0\.0\.1:/.test(functionsHost))) throw new Error("negative_security_requires_localhost_only");
process.env.FIRESTORE_EMULATOR_HOST = firestoreHost; process.env.FIREBASE_AUTH_EMULATOR_HOST = authHost;
if (!admin.apps.length) admin.initializeApp({ projectId });
const db = admin.firestore();
const setting = (brand, name) => brand === "cyj" ? db.doc(`artifacts/default-app-id/public/data/global_settings/${name}`) : db.doc(`brands/${brand}/settings/${name}`);
const collection = (brand, name) => brand === "cyj" ? db.collection(`artifacts/default-app-id/public/data/${name}`) : db.collection(`brands/${brand}/${name}`);
const planCollection = (brand) => brand === "cyj" ? db.collection("artifacts/default-app-id/public/data/activity_sales/v1/plans") : db.collection(`brands/${brand}/activity_sales/v1/plans`);
const actions = (director = ["view", "create", "edit"]) => ({ director, trainer: [], manager: [], store: [], therapist: [], directorLevels: { operation_admin: ["view", "create", "edit"], finance_admin: [], viewer: [] } });
const actor = (brand, account = `director-${brand}`, deviceId = "trusted-device", credentialPassword = "fresh", roleId = "director") => ({ roleId, accountId: account, deviceId, credentialPassword, isSuperAdmin: true, storeScope: ["forged"] });
const draft = (id) => ({ name: "安全測試草稿", content: "local only", startDate: "2026-12-01", endDate: "2026-12-31", fixedUnitPrice: 1000, applicableStoreIds: ["測試店"], targetGroupsByStoreId: { 測試店: 0 }, createRequestId: id });
async function seed(brand, grants = actions()) {
  await setting(brand, "permissions").set({ director: ["dashboard", "settings"], activitySalesActionsByRole: grants });
  await setting(brand, "director_auth").set({ accounts: { [`director-${brand}`]: { id: `director-${brand}`, name: "測試最高管理者", password: "fresh", level: "super_admin", isActive: true }, [`inactive-${brand}`]: { id: `inactive-${brand}`, name: "停用", password: "fresh", level: "super_admin", isActive: false } } });
  await collection(brand, "account_devices").doc(`${brand}_director_director-${brand}`).set({ devices: { "trusted-device": { trusted: true, status: "trusted" }, "untrusted-device": { trusted: false, status: "pending" } } });
  await collection(brand, "store_lifecycle").doc("master").set({ brandId: brand, datasetStatus: "READY", stores: { 測試店: { storeKey: "測試店", coreStoreName: "測試店", firstEligibleMonth: "2026-01", openDate: "2026-01-01", exemptMonths: [] } } });
}
async function identity(brand, account = `director-${brand}`, claims = true) {
  const app = initializeApp({ projectId, apiKey: "demo-key", authDomain: "demo.firebaseapp.com" }, `negative-${Date.now()}-${Math.random()}`); const auth = getAuth(app); connectAuthEmulator(auth, `http://${authHost}`, { disableWarnings: true });
  const c = await createUserWithEmailAndPassword(auth, `negative-${Date.now()}-${Math.random().toString(36).slice(2)}@example.test`, "local-test-password");
  if (claims) await admin.auth().setCustomUserClaims(c.user.uid, { drcyjIdentity: true, identityVersion: "application-identity-v1", brandId: brand, roleId: "director", accountId: account });
  await signOut(auth); await signInWithEmailAndPassword(auth, c.user.email, "local-test-password");
  return { token: await auth.currentUser.getIdToken(true), dispose: async () => { await signOut(auth); await deleteApp(app); } };
}
async function call(token, body) { const r = await fetch(`http://${functionsHost}/${projectId}/us-central1/manageActivityPlan`, { method: "POST", headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: JSON.stringify(body) }); return { status: r.status, body: await r.json() }; }
const enabled = Boolean(functionsHost);

test("negative HTTP authority gates reject without plan or audit mutation", { skip: !enabled }, async () => {
  await seed("cyj"); const valid = await identity("cyj"); const base = { brandId: "cyj", actor: actor("cyj"), action: "create_draft", draft: draft(`negative_${Date.now()}_123456`) };
  const before = (await planCollection("cyj").get()).size;
  const cases = [
    ["missing", "", base, 401], ["malformed", "not-a-token", base, 401],
    ["identity", (await identity("cyj", "director-cyj", false)).token, base, 401],
    ["actor mismatch", valid.token, { ...base, actor: actor("cyj", "forged") }, 403],
    ["device", valid.token, { ...base, actor: actor("cyj", "director-cyj", "untrusted-device") }, 403],
    ["credential", valid.token, { ...base, actor: actor("cyj", "director-cyj", "trusted-device", "wrong") }, 403],
    ["brand", valid.token, { ...base, brandId: "anniu" }, 403],
    ["role", valid.token, { ...base, actor: actor("cyj", "director-cyj", "trusted-device", "fresh", "trainer") }, 403],
  ];
  for (const [, token, body, status] of cases) assert.equal((await call(token, body)).status, status);
  assert.equal((await planCollection("cyj").get()).size, before); assert.equal((await planCollection("cyj").doc("missing").collection("audit").get()).size, 0); await valid.dispose();
});

test("canonical grants, directorLevels, business input and brand isolation fail closed", { skip: !enabled }, async () => {
  await seed("cyj", actions([])); const id = await identity("cyj"); const a = actor("cyj");
  for (const command of ["list_drafts", "create_draft"]) assert.equal((await call(id.token, command === "list_drafts" ? { action: command, brandId: "cyj", actor: a } : { action: command, brandId: "cyj", actor: a, draft: draft(`deny_${Date.now()}_123456`) })).status, 403);
  await seed("cyj", { ...actions([]), directorLevels: { operation_admin: ["view", "create", "edit"], finance_admin: [], viewer: [] } }); assert.equal((await call(id.token, { action: "list_drafts", brandId: "cyj", actor: a })).status, 403);
  await seed("cyj");
  const invalid = [ { ...draft(`date_${Date.now()}_123456`), startDate: "bad" }, { ...draft(`range_${Date.now()}_123456`), startDate: "2026-12-31", endDate: "2026-12-01" }, { ...draft(`price_${Date.now()}_123456`), fixedUnitPrice: -1 }, { ...draft(`target_${Date.now()}_123456`), targetGroupsByStoreId: {} }, { ...draft(`metadata_${Date.now()}_123456`), status: "published" } ];
  for (const value of invalid) assert.equal((await call(id.token, { action: "create_draft", brandId: "cyj", actor: a, draft: value })).status, 400);
  assert.equal((await call(id.token, { action: "unknown", brandId: "cyj", actor: a })).status, 400);
  await seed("anniu"); const other = await identity("anniu"); const create = await call(other.token, { action: "create_draft", brandId: "anniu", actor: actor("anniu"), draft: draft(`anniu_${Date.now()}_123456`) }); assert.equal(create.status, 200, JSON.stringify(create.body));
  assert.equal((await call(id.token, { action: "read_draft", brandId: "anniu", actor: a, planId: create.body.plan.id })).status, 403);
  await id.dispose(); await other.dispose();
});
