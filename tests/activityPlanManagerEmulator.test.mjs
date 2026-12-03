import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { initializeApp, deleteApp } from "firebase/app";
import { getAuth, connectAuthEmulator, signInWithEmailAndPassword } from "firebase/auth";

const projectId = "demo-drcyj-activity-sales";
const hosts = ["FIRESTORE_EMULATOR_HOST", "FIREBASE_AUTH_EMULATOR_HOST", "FUNCTIONS_EMULATOR_HOST"];
const enabled = hosts.every((key) => /^127\.0\.0\.1:\d+$/.test(process.env[key] || ""));

test("區長使用隔離帳號查看活動、修改所屬目標及門市，跨區讀寫遭拒", { skip: !enabled }, async (t) => {
  const admin = createRequire(import.meta.url)("../functions/node_modules/firebase-admin");
  const server = admin.initializeApp({ projectId }, "manager-uat-admin");
  const client = initializeApp({ projectId, apiKey: "demo-key" }, "manager-uat-client");
  t.after(async () => { await deleteApp(client); await server.delete(); });
  const db = server.firestore();
  const base = "artifacts/default-app-id/public/data";
  const setting = (id) => db.doc(`${base}/global_settings/${id}`);
  const plans = db.collection(`${base}/activity_sales/v1/plans`);
  const actions = ["view", "changeTarget", "changeStores"];
  const actor = { roleId: "manager", accountId: "隔離區長", deviceId: "local-uat", credentialPassword: "demo-local-password" };
  const startDate = "2026-11-01";
  const plan = { brandId: "cyj", name: "隔離驗收活動", status: "published", startDate, endDate: "2026-11-30",
    fixedUnitPrice: 1000, revision: 1, updatedAtText: "2026-11-26T12:00:00Z",
    applicableStoreIds: ["台北", "台中"], targetGroupsByStoreId: { 台北: 2, 台中: 8 } };
  const stores = Object.fromEntries(["台北", "新店", "台中"].map((id) => [id, {
    storeKey: id, coreStoreName: id, firstEligibleMonth: "2026-01", openDate: "2026-01-01", exemptMonths: [],
  }]));
  await Promise.all([
    setting("permissions").set({ manager: ["activity-plans"], activitySalesActionsByRole: { manager: actions } }),
    setting("org_structure").set({ managers: { [actor.accountId]: ["台北", "新店"], "另一區": ["台中"] } }),
    setting("manager_auth").set({ [actor.accountId]: { name: actor.accountId, password: actor.credentialPassword } }),
    db.doc(`${base}/account_devices/cyj_manager_${actor.accountId}`).set({ devices: { [actor.deviceId]: { trusted: true, status: "trusted" } } }),
    db.doc(`${base}/store_lifecycle/master`).set({ brandId: "cyj", datasetStatus: "READY", stores }),
    plans.doc("mixed").set(plan),
    plans.doc("other").set({ ...plan, applicableStoreIds: ["台中"], targetGroupsByStoreId: { 台中: 9 } }),
  ]);
  const email = "manager-uat@example.test";
  const user = await server.auth().createUser({ email, password: actor.credentialPassword });
  await server.auth().setCustomUserClaims(user.uid, {
    drcyjIdentity: true, identityVersion: "application-identity-v1", brandId: "cyj",
    roleId: actor.roleId, accountId: actor.accountId,
  });
  const auth = getAuth(client);
  connectAuthEmulator(auth, `http://${process.env.FIREBASE_AUTH_EMULATOR_HOST}`, { disableWarnings: true });
  const signedIn = await signInWithEmailAndPassword(auth, email, actor.credentialPassword);
  const token = await signedIn.user.getIdToken();
  async function call(action, payload = {}, status = 200) {
    const response = await fetch(`http://${process.env.FUNCTIONS_EMULATOR_HOST}/${projectId}/us-central1/manageActivityPlan`, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({ brandId: "cyj", actor, action, ...payload }),
      signal: AbortSignal.timeout(15000),
    });
    const body = await response.json();
    assert.equal(response.status, status, `${action}: ${body.code || response.status}`);
    return body;
  }
  const list = await call("list_drafts", { startDate });
  assert.ok(list.plans.some(({ id }) => id === "mixed"));
  assert.ok(!list.plans.some(({ id }) => id === "other"));
  assert.deepEqual(list.eligibleStoreIds, ["台北", "新店"]);
  const read = await call("read_draft", { planId: "mixed", startDate });
  assert.deepEqual(read.plan.applicableStoreIds, ["台北"]);
  assert.deepEqual(read.plan.targetGroupsByStoreId, { 台北: 2 });
  await call("read_draft", { planId: "other", startDate }, 404);

  const mixedTarget = { planId: "mixed", expectedRevision: 1 };
  await call("amend_published_targets", { ...mixedTarget, targetGroupsByStoreId: { 台北: 4 } }, 403);
  await call("amend_manager_stores", { ...mixedTarget, applicableStoreIds: ["新店"] }, 403);
  assert.deepEqual((await plans.doc("mixed").get()).data().applicableStoreIds, ["台北", "台中"]);
  assert.deepEqual((await plans.doc("other").get()).data().targetGroupsByStoreId, { 台中: 9 });

  const owned = { ...plan, startDate: "2099-01-01", endDate: "2099-01-31", applicableStoreIds: ["台北"], targetGroupsByStoreId: { 台北: 2 }, participationPeriods: [{ storeId: "台北", startDate: "2099-01-01", endDate: null, targetGroups: 2 }] };
  await plans.doc("owned").set(owned);
  const updated = await call("amend_published_targets", { planId: "owned", expectedRevision: 1, targetGroupsByStoreId: { 台北: 4 } });
  assert.deepEqual(updated.plan.targetGroupsByStoreId, { 台北: 4 });
  await call("amend_manager_stores", { planId: "owned", expectedRevision: 2, effectiveDate: "2099-01-02", applicableStoreIds: ["台北", "台中"] }, 403);
  const added = await call("amend_manager_stores", { planId: "owned", expectedRevision: 2, effectiveDate: "2099-01-02", applicableStoreIds: ["台北", "新店"] });
  assert.deepEqual(added.plan.targetGroupsByStoreId, { 台北: 4, 新店: 0 });
  const removed = await call("amend_manager_stores", { planId: "owned", expectedRevision: 3, effectiveDate: "2099-01-03", applicableStoreIds: ["新店"] });
  assert.deepEqual(removed.plan.applicableStoreIds, ["新店"]);
  await plans.doc("owned").collection("quantities").doc("saved").set({ storeId: "新店", quantity: 0 });
  await call("amend_manager_stores", { planId: "owned", expectedRevision: 4, effectiveDate: "2099-01-04", applicableStoreIds: ["台北"] }, 409);
  await setting("permissions").update({ "activitySalesActionsByRole.manager": ["view"] });
  await call("amend_published_targets", { planId: "owned", expectedRevision: 4, targetGroupsByStoreId: { 新店: 3 } }, 403);

  if (process.env.DRCYJ_MANAGER_BROWSER_UAT === "1") {
    await setting("permissions").update({ "activitySalesActionsByRole.manager": actions });
    await plans.doc("mixed").set(plan);
    await plans.doc("mixed").collection("quantities").doc("saved").delete();
  }
});
