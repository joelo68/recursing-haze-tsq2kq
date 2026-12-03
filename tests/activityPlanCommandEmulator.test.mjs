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
const functionsHost = process.env.FUNCTIONS_EMULATOR_HOST || "127.0.0.1:5001";
if (!/^127\.0\.0\.1:/.test(firestoreHost) || !/^127\.0\.0\.1:/.test(authHost) || !/^127\.0\.0\.1:/.test(functionsHost)) throw new Error("activity_plan_emulator_requires_localhost_only");
process.env.FIRESTORE_EMULATOR_HOST = firestoreHost; process.env.FIREBASE_AUTH_EMULATOR_HOST = authHost;
if (!admin.apps.length) admin.initializeApp({ projectId });
const adminDb = admin.firestore();
const doc = (...parts) => adminDb.doc(parts.join("/"));
const planRoot = ["artifacts", "default-app-id", "public", "data", "activity_sales", "v1", "plans"];

async function token() {
  const app = initializeApp({ projectId, apiKey: "demo-key", authDomain: "demo.firebaseapp.com" }, `plan-${Date.now()}`);
  const auth = getAuth(app); connectAuthEmulator(auth, `http://${authHost}`, { disableWarnings: true });
  const email = `plan-${Date.now()}@example.test`; const credential = await createUserWithEmailAndPassword(auth, email, "local-test-password");
  await admin.auth().setCustomUserClaims(credential.user.uid, { drcyjIdentity: true, identityVersion: "application-identity-v1", brandId: "cyj", roleId: "director", accountId: "director-1" });
  await signOut(auth); await signInWithEmailAndPassword(auth, email, "local-test-password"); const value = await auth.currentUser.getIdToken(true);
  return { value, dispose: async () => { await signOut(auth); await deleteApp(app); } };
}

async function call(tokenValue, body) {
  const response = await fetch(`http://${functionsHost}/${projectId}/us-central1/manageActivityPlan`, { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${tokenValue}` }, body: JSON.stringify(body) });
  return { status: response.status, body: await response.json() };
}

test("localhost Functions Emulator saves an activity without content and records its audit trail", { skip: !process.env.FUNCTIONS_EMULATOR_HOST }, async () => {
  await doc("artifacts", "default-app-id", "public", "data", "global_settings", "permissions").set({ activitySalesActionsByRole: { director: ["view", "create", "edit", "publish"] } });
  await doc("artifacts", "default-app-id", "public", "data", "global_settings", "director_auth").set({ accounts: { "director-1": { id: "director-1", name: "測試主管", password: "fresh", level: "super_admin", isActive: true } } });
  await doc("artifacts", "default-app-id", "public", "data", "account_devices", "cyj_director_director-1").set({ devices: { "device-1": { trusted: true, status: "trusted" } } });
  await doc("artifacts", "default-app-id", "public", "data", "store_lifecycle", "master").set({ brandId: "cyj", datasetStatus: "READY", stores: { 台北: { storeKey: "台北", coreStoreName: "台北", firstEligibleMonth: "2026-01", openDate: "2026-01-01", exemptMonths: [] } } });
  const identity = await token();
  try {
    const actor = { roleId: "director", accountId: "director-1", deviceId: "device-1", credentialPassword: "fresh" };
    const draft = { name: "Emulator 草稿", startDate: "2026-12-01", endDate: "2026-12-31", fixedUnitPrice: 1000, applicableStoreIds: ["台北"], targetGroupsByStoreId: { 台北: 0 }, createRequestId: "emulator_request_123456" };
    const created = await call(identity.value, { action: "create_draft", brandId: "cyj", actor, draft }); assert.equal(created.status, 200, JSON.stringify(created.body)); assert.equal(created.body.plan.targetGroupsByStoreId.台北, 0);
    const ref = doc(...planRoot, created.body.plan.id);
    const stored = await ref.get();
    assert.equal(stored.exists, true);
    assert.equal(Object.hasOwn(stored.data(), "content"), false);
    const audit = await ref.collection("audit").get();
    assert.equal(audit.size, 1);
    assert.equal(audit.docs[0].data().action, "create_draft");
    assert.equal(Object.hasOwn(audit.docs[0].data().after, "content"), false);
    const read = await call(identity.value, { action: "read_draft", brandId: "cyj", actor, planId: created.body.plan.id, startDate: draft.startDate }); assert.equal(read.status, 200);
    const edited = await call(identity.value, { action: "edit_draft", brandId: "cyj", actor, planId: ref.id, expectedRevision: 1, draft: { ...draft, name: "已更新" } }); assert.equal(edited.status, 200); assert.equal(edited.body.plan.revision, 2);
    const published = await call(identity.value, { action: "publish", brandId: "cyj", actor, planId: ref.id, expectedRevision: 2 });
    assert.equal(published.status, 200);
    const reread = await call(identity.value, { action: "read_draft", brandId: "cyj", actor, planId: ref.id, startDate: draft.startDate });
    assert.equal(reread.status, 200);
    assert.equal(reread.body.plan.name, "已更新");
    assert.equal(reread.body.plan.status, "published");
    const revisions = await ref.collection("audit").get();
    assert.deepEqual(revisions.docs.map((snap) => snap.data().action).sort(), ["create_draft", "edit_draft", "publish"]);
    for (const entry of revisions.docs.map((snap) => snap.data())) {
      assert.equal(Object.hasOwn(entry.after, "content"), false);
      if (entry.before) assert.equal(Object.hasOwn(entry.before, "content"), false);
    }
  } finally { await identity.dispose(); }
});
