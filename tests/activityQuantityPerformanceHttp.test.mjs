import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { initializeApp, deleteApp } from "firebase/app";
import {
  getAuth,
  connectAuthEmulator,
  createUserWithEmailAndPassword,
  signInWithEmailAndPassword,
  signOut,
} from "firebase/auth";

const require = createRequire(import.meta.url);
const admin = require("../functions/node_modules/firebase-admin");
const { taipeiReportDate } =
  require("../functions/dailyReportStoreScopeAuthority.js");
const { quantityRecordId } =
  require("../functions/activityQuantityAuthority.js");

const projectId = "demo-drcyj-activity-sales";
const firestoreHost = process.env.FIRESTORE_EMULATOR_HOST;
const authHost = process.env.FIREBASE_AUTH_EMULATOR_HOST;
const functionsHost = process.env.FUNCTIONS_EMULATOR_HOST;

const local = (value) => /^127\.0\.0\.1:\d+$/.test(value || "");

if (!local(firestoreHost) || !local(authHost) || !local(functionsHost)) {
  throw new Error("BLOCKED: localhost emulators required");
}
if (
  process.env.GOOGLE_CLOUD_PROJECT !== projectId ||
  process.env.GOOGLE_APPLICATION_CREDENTIALS !== "/dev/null"
) {
  throw new Error("BLOCKED: demo project isolation required");
}

if (!admin.apps.length) admin.initializeApp({ projectId });
const db = admin.firestore();

const planCollection = (brand) =>
  brand === "cyj"
    ? db.collection(
        "artifacts/default-app-id/public/data/activity_sales/v1/plans"
      )
    : db.collection(`brands/${brand}/activity_sales/v1/plans`);

const setting = (brand, name) =>
  brand === "cyj"
    ? db.doc(`artifacts/default-app-id/public/data/global_settings/${name}`)
    : db.doc(`brands/${brand}/settings/${name}`);

const collection = (brand, name) =>
  brand === "cyj"
    ? db.collection(`artifacts/default-app-id/public/data/${name}`)
    : db.collection(`brands/${brand}/${name}`);

async function seed(brand, planId, date) {
  const accountId = `director-${brand}`;

  await setting(brand, "permissions").set({
    activitySalesActionsByRole: {
      director: ["view", "create", "edit"],
      trainer: [],
      manager: [],
      store: [],
      therapist: [],
    },
  });

  await setting(brand, "director_auth").set({
    accounts: {
      [accountId]: {
        id: accountId,
        name: "測試主管",
        password: "fresh",
        level: "super_admin",
        isActive: true,
      },
    },
  });

  await collection(brand, "account_devices")
    .doc(`${brand}_director_${accountId}`)
    .set({
      devices: {
        "trusted-device": { trusted: true, status: "trusted" },
      },
    });

  await setting(brand, "org_structure").set({
    managers: {
      測試經理: ["台北", "台中"],
    },
  });

  await setting(brand, "store_account_data").set({
    accounts: [],
  });

  await collection(brand, "store_lifecycle")
    .doc("master")
    .set({
      brandId: brand,
      datasetStatus: "READY",
      stores: {
        台北: {
          storeKey: "台北",
          coreStoreName: "台北",
          firstEligibleMonth: "2026-01",
          openDate: "2026-01-01",
          exemptMonths: [],
        },
        台中: {
          storeKey: "台中",
          coreStoreName: "台中",
          firstEligibleMonth: "2026-01",
          openDate: "2026-01-01",
          exemptMonths: [],
        },
      },
    });

  await planCollection(brand).doc(planId).set({
    brandId: brand,
    schemaVersion: "activity-plan-v1",
    status: "published",
    revision: 2,
    name: "HTTP 驗收活動",
    fixedUnitPrice: 1200,
    startDate: date,
    endDate: date,
    applicableStoreIds: ["台北", "台中"],
    // Fixed published status fixture: source-effective publication must predate report date.
    publishedAtText: new Date(new Date(`${date}T00:00:00.000Z`).getTime() - 86400000).toISOString(),
    targetGroupsByStoreId: {
      台北: 0,
      台中: 2,
    },
  });
}

async function identity(brand) {
  const unique = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
  const app = initializeApp(
    {
      projectId,
      apiKey: "demo-key",
      authDomain: "demo.firebaseapp.com",
    },
    `activity-http-${brand}-${unique}`
  );

  const auth = getAuth(app);
  connectAuthEmulator(auth, `http://${authHost}`, {
    disableWarnings: true,
  });

  const email = `${brand}-${unique}@example.test`;

  const credential = await createUserWithEmailAndPassword(
    auth,
    email,
    "local-test-password"
  );

  await admin.auth().setCustomUserClaims(credential.user.uid, {
    drcyjIdentity: true,
    identityVersion: "application-identity-v1",
    brandId: brand,
    roleId: "director",
    accountId: `director-${brand}`,
  });

  await signOut(auth);
  await signInWithEmailAndPassword(
    auth,
    email,
    "local-test-password"
  );

  return {
    token: await auth.currentUser.getIdToken(true),
    dispose: async () => {
      await signOut(auth);
      await deleteApp(app);
    },
  };
}

async function call(functionName, token, body) {
  const response = await fetch(
    `http://${functionsHost}/${projectId}/us-central1/${functionName}`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: JSON.stringify(body),
    }
  );

  return {
    status: response.status,
    body: await response.json(),
  };
}

for (const brand of ["cyj", "anniu", "yibo"]) {
  test(`${brand}: Activity Quantity and Performance real HTTP`, async () => {
    // Exercise historical backfill independent of today's 15:00 submit cutoff.
    const currentReportDate = taipeiReportDate(new Date());
    const date = new Date(Date.parse(`${currentReportDate}T00:00:00.000Z`) - 86400000)
      .toISOString().slice(0, 10);
    const planId = `http_${brand}_${Date.now()}`;
    const requestId = `request_${brand}_${Date.now()}`;

    await seed(brand, planId, date);
    const user = await identity(brand);

    const actor = {
      roleId: "director",
      accountId: `director-${brand}`,
      deviceId: "trusted-device",
      credentialPassword: "fresh",
    };

    const context = {
      brandId: brand,
      storeId: "台北",
      operationalDate: date,
      actor,
    };

    const quantity = {
      action: "record_quantity",
      ...context,
      planId,
      quantity: 0,
      reportRequestId: requestId,
      expectedRevision: 0,
    };

    const quantityRef = planCollection(brand)
      .doc(planId)
      .collection("quantities")
      .doc(
        quantityRecordId({
          planId,
          storeId: "台北",
          operationalDate: date,
        })
      );

    try {
      const before = await call("manageActivityQuantity", user.token, {
        action: "read_quantity_context",
        ...context,
      });

      assert.equal(before.status, 200, JSON.stringify(before.body));

      const beforeActivity = before.body.activities.find(
        (row) => row.activityPlanId === planId
      );
      assert.ok(beforeActivity);
      assert.equal(beforeActivity.recordExists, false);
      assert.equal(beforeActivity.quantity, null);

      const created = await call(
        "manageActivityQuantity",
        user.token,
        quantity
      );

      assert.equal(created.status, 200, JSON.stringify(created.body));
      assert.equal(created.body.quantity.quantity, 0);
      assert.equal(created.body.quantity.revision, 1);
      assert.equal(created.body.idempotent, false);

      const stored = await quantityRef.get();
      assert.equal(stored.exists, true);
      assert.equal(stored.data().quantity, 0);
      assert.equal(
        stored.data().updatedBy.accountId,
        `director-${brand}`
      );

      const retry = await call(
        "manageActivityQuantity",
        user.token,
        quantity
      );

      assert.equal(retry.status, 200, JSON.stringify(retry.body));
      assert.equal(retry.body.idempotent, true);

      const auditBefore = await quantityRef.collection("audit").get();
      assert.equal(auditBefore.size, 1);

      const after = await call("manageActivityQuantity", user.token, {
        action: "read_quantity_context",
        ...context,
      });

      assert.equal(after.status, 200, JSON.stringify(after.body));

      const afterActivity = after.body.activities.find(
        (row) => row.activityPlanId === planId
      );

      assert.deepEqual(
        [
          afterActivity.recordExists,
          afterActivity.quantity,
          afterActivity.revision,
        ],
        [true, 0, 1]
      );

      const invalid = await call(
        "manageActivityQuantity",
        user.token,
        { ...quantity, quantity: null }
      );

      assert.equal(invalid.status, 400, JSON.stringify(invalid.body));
      assert.equal(invalid.body.code, "quantity_invalid");

      const outOfScope = await call(
        "manageActivityQuantity",
        user.token,
        {
          action: "read_quantity_context",
          ...context,
          storeId: "未授權測試店",
        }
      );

      assert.equal(
        outOfScope.status,
        403,
        JSON.stringify(outOfScope.body)
      );

      const otherBrand = brand === "cyj" ? "anniu" : "cyj";

      const crossBrandQuantity = await call(
        "manageActivityQuantity",
        user.token,
        {
          action: "read_quantity_context",
          ...context,
          brandId: otherBrand,
        }
      );

      assert.equal(
        crossBrandQuantity.status,
        403,
        JSON.stringify(crossBrandQuantity.body)
      );

      // Historical quantity is a replacement, never an increment.
      const fiveRequest = {
        ...quantity, quantity: 5, expectedRevision: 1,
        reportRequestId: `${requestId}_five`,
      };
      const five = await call("manageActivityQuantity", user.token, fiveRequest);
      assert.equal(five.status, 200, JSON.stringify(five.body));
      assert.equal(five.body.quantity.quantity, 5);
      assert.equal(five.body.quantity.revision, 2);

      const threeRequest = {
        ...quantity, quantity: 3, expectedRevision: 2,
        reportRequestId: `${requestId}_three`,
      };
      const three = await call("manageActivityQuantity", user.token, threeRequest);
      assert.equal(three.status, 200, JSON.stringify(three.body));
      assert.equal(three.body.quantity.quantity, 3);
      assert.equal(three.body.quantity.revision, 3);

      const conflict = await call("manageActivityQuantity", user.token, {
        ...quantity, quantity: 4, expectedRevision: 1,
        reportRequestId: `${requestId}_stale`,
      });
      assert.equal(conflict.status, 409, JSON.stringify(conflict.body));
      assert.equal(conflict.body.code, "revision_conflict");

      const retryThree = await call("manageActivityQuantity", user.token, threeRequest);
      assert.equal(retryThree.status, 200, JSON.stringify(retryThree.body));
      assert.equal(retryThree.body.idempotent, true);

      const latest = await quantityRef.get();
      assert.equal(latest.data().quantity, 3);
      assert.equal(latest.data().revision, 3);

      const history = await quantityRef.collection("audit").get();
      assert.deepEqual(
        history.docs.map((row) => row.data())
          .sort((a, b) => a.revision - b.revision)
          .map((row) => [row.before?.quantity ?? null, row.after?.quantity]),
        [[null, 0], [0, 5], [5, 3]]
      );

      const performanceRequest = {
        action: "read_plan_performance",
        brandId: brand,
        planId,
        startDate: date,
        endDate: date,
        actor,
      };

      const performance = await call(
        "manageActivityPerformance",
        user.token,
        performanceRequest
      );

      assert.equal(
        performance.status,
        200,
        JSON.stringify(performance.body)
      );

      const rows = performance.body.performance.stores;
      const taipei = rows.find((row) => row.storeId === "台北");
      const taichung = rows.find((row) => row.storeId === "台中");

      assert.ok(taipei);
      assert.ok(taichung);
      assert.equal(taipei.reportedQuantity, 3);
      assert.equal(taipei.reportedAmount, 3600);
      assert.equal(taichung.reportedQuantity, null);
      assert.equal(taichung.reportedAmount, null);

      assert.equal(
        performance.body.performance.totals.reportedQuantity,
        3
      );

      const crossBrandPerformance = await call(
        "manageActivityPerformance",
        user.token,
        { ...performanceRequest, brandId: otherBrand }
      );

      assert.equal(
        crossBrandPerformance.status,
        403,
        JSON.stringify(crossBrandPerformance.body)
      );

      const missingAuth = await call(
        "manageActivityPerformance",
        "",
        performanceRequest
      );

      assert.equal(
        missingAuth.status,
        403,
        JSON.stringify(missingAuth.body)
      );

      const auditAfter = await quantityRef.collection("audit").get();
      assert.equal(auditAfter.size, 3);

      console.log(
        `PASS ${brand}: historical 0 → 5 → 3, OCC, idempotency, scope, brand, performance`
      );
    } finally {
      await user.dispose();
    }
  });
}
