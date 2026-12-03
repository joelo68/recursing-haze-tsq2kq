import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { initializeApp, deleteApp } from "firebase/app";
import { getAuth, connectAuthEmulator, createUserWithEmailAndPassword, signInWithEmailAndPassword, signInAnonymously, signOut } from "firebase/auth";
import { getFirestore, connectFirestoreEmulator, collection, deleteDoc, doc, getDoc, getDocs, setDoc, terminate } from "firebase/firestore";

const require = createRequire(import.meta.url);
const admin = require("../functions/node_modules/firebase-admin");
const PROJECT_ID = process.env.GCLOUD_PROJECT || process.env.GOOGLE_CLOUD_PROJECT || "demo-drcyj-activity-sales";
const FIRESTORE_HOST = process.env.FIRESTORE_EMULATOR_HOST || "127.0.0.1:8080";
const AUTH_HOST = process.env.FIREBASE_AUTH_EMULATOR_HOST || "127.0.0.1:9099";

if (!/^demo-/.test(PROJECT_ID) || !/^127\.0\.0\.1:/.test(FIRESTORE_HOST) || !/^127\.0\.0\.1:/.test(AUTH_HOST)) {
  throw new Error("activity_sales_rules_test_requires_explicit_local_demo_emulators");
}
process.env.FIRESTORE_EMULATOR_HOST = FIRESTORE_HOST;
process.env.FIREBASE_AUTH_EMULATOR_HOST = AUTH_HOST;

const [firestoreHost, firestorePortText] = FIRESTORE_HOST.split(":");
const [authHost, authPortText] = AUTH_HOST.split(":");
const authUrl = `http://${authHost}:${Number(authPortText || 9099)}`;
if (!admin.apps.length) admin.initializeApp({ projectId: PROJECT_ID });
const adminDb = admin.firestore();
let sequence = 0;

function activityPath(brandId, nested = false) {
  const leaf = nested ? ["activity_sales", "v1", "campaigns", "campaign-1", "audit", "event-1"] : ["activity_sales", "v1", "campaigns", "campaign-1"];
  return brandId === "cyj"
    ? ["artifacts", "default-app-id", "public", "data", ...leaf]
    : ["brands", brandId, ...leaf];
}

function dailyPath(brandId) {
  return brandId === "cyj"
    ? ["artifacts", "default-app-id", "public", "data", "daily_reports", "2026-11-19_CYJ"]
    : ["brands", brandId, "daily_reports", "2026-11-19_STORE"];
}

function monthlyTargetPath(brandId) {
  return brandId === "cyj"
    ? ["artifacts", "default-app-id", "public", "data", "monthly_targets", "2026-11_CYJ"]
    : ["brands", brandId, "monthly_targets", "2026-11_STORE"];
}

function adminDocument(path) {
  return adminDb.doc(path.join("/"));
}

function makeClient(label) {
  sequence += 1;
  const app = initializeApp({ projectId: PROJECT_ID, apiKey: "demo-key", authDomain: `${PROJECT_ID}.firebaseapp.com` }, `${label}-${sequence}`);
  const auth = getAuth(app);
  connectAuthEmulator(auth, authUrl, { disableWarnings: true });
  const db = getFirestore(app);
  connectFirestoreEmulator(db, firestoreHost, Number(firestorePortText || 8080));
  return { app, auth, db };
}

async function cleanup(client) {
  if (!client) return;
  try { await signOut(client.auth); } catch {}
  try { await terminate(client.db); } catch {}
  try { await deleteApp(client.app); } catch {}
}

async function expectDenied(operation, label) {
  try { await operation; } catch (error) {
    const code = String(error?.code || error?.message || "");
    assert.match(code, /permission-denied|PERMISSION_DENIED/);
    return;
  }
  assert.fail(`${label} expected permission denial`);
}

async function claimedClient({ brandId, roleId = "director", directorLevel = "" }) {
  const client = makeClient(`${brandId}-${roleId}`);
  const email = `${brandId}-${roleId}-${Date.now()}-${Math.random().toString(36).slice(2)}@example.test`;
  const credential = await createUserWithEmailAndPassword(client.auth, email, "rules-test-Password-123!");
  await admin.auth().setCustomUserClaims(credential.user.uid, {
    drcyjIdentity: true,
    identityVersion: "application-identity-v1",
    brandId,
    roleId,
    accountId: `${brandId}-${roleId}-account`,
    ...(directorLevel ? { directorLevel } : {}),
  });
  await signOut(client.auth);
  await signInWithEmailAndPassword(client.auth, email, "rules-test-Password-123!");
  await client.auth.currentUser.getIdToken(true);
  return client;
}

test("Activity namespace is denied to anonymous, same-brand directors, super-admin claims, and cross-brand identities while existing daily paths retain generic compatibility", async () => {
  const clients = [];
  try {
    for (const brandId of ["cyj", "anniu", "yibo"]) {
      await adminDocument(activityPath(brandId)).set({ seeded: true });
      await adminDocument(activityPath(brandId, true)).set({ seeded: true });
      await adminDocument(dailyPath(brandId)).set({ seeded: true });
      await adminDocument(monthlyTargetPath(brandId)).set({ seeded: true });
    }

    const anonymous = makeClient("anonymous");
    clients.push(anonymous);
    await signInAnonymously(anonymous.auth);
    for (const brandId of ["cyj", "anniu", "yibo"]) {
      await expectDenied(getDoc(doc(anonymous.db, ...activityPath(brandId))), `anonymous ${brandId} activity read`);
      await expectDenied(setDoc(doc(anonymous.db, ...activityPath(brandId)), { forged: true }), `anonymous ${brandId} activity write`);
    }

    const cyj = await claimedClient({ brandId: "cyj" });
    const anniu = await claimedClient({ brandId: "anniu" });
    const yibo = await claimedClient({ brandId: "yibo" });
    const ordinaryCyj = await claimedClient({ brandId: "cyj", roleId: "store" });
    const ordinaryAnniu = await claimedClient({ brandId: "anniu", roleId: "store" });
    const ordinaryYibo = await claimedClient({ brandId: "yibo", roleId: "store" });
    const superAdmin = await claimedClient({ brandId: "anniu", directorLevel: "super_admin" });
    clients.push(cyj, anniu, yibo, ordinaryCyj, ordinaryAnniu, ordinaryYibo, superAdmin);
    const byBrand = { cyj, anniu, yibo };
    const ordinaryByBrand = { cyj: ordinaryCyj, anniu: ordinaryAnniu, yibo: ordinaryYibo };

    for (const brandId of ["cyj", "anniu", "yibo"]) {
      const client = byBrand[brandId];
      await expectDenied(getDoc(doc(client.db, ...activityPath(brandId))), `${brandId} same-brand activity read`);
      await expectDenied(setDoc(doc(client.db, ...activityPath(brandId)), { forged: true }), `${brandId} same-brand activity write`);
      await expectDenied(deleteDoc(doc(client.db, ...activityPath(brandId))), `${brandId} same-brand activity delete`);
      await expectDenied(getDoc(doc(client.db, ...activityPath(brandId, true))), `${brandId} nested activity read`);
      const campaignCollection = brandId === "cyj"
        ? collection(client.db, "artifacts", "default-app-id", "public", "data", "activity_sales", "v1", "campaigns")
        : collection(client.db, "brands", brandId, "activity_sales", "v1", "campaigns");
      await expectDenied(getDocs(campaignCollection), `${brandId} activity list`);
      await expectDenied(getDoc(doc(ordinaryByBrand[brandId].db, ...activityPath(brandId))), `${brandId} ordinary same-brand activity read`);
      await expectDenied(setDoc(doc(ordinaryByBrand[brandId].db, ...activityPath(brandId)), { forged: true }), `${brandId} ordinary same-brand activity write`);
      await setDoc(doc(client.db, ...dailyPath(brandId)), { compatibility: brandId }, { merge: true });
      await getDoc(doc(client.db, ...dailyPath(brandId)));
      await setDoc(doc(client.db, ...monthlyTargetPath(brandId)), { compatibility: brandId }, { merge: true });
      await getDoc(doc(client.db, ...monthlyTargetPath(brandId)));
    }

    for (const [sourceBrand, targetBrand] of [["cyj", "anniu"], ["anniu", "yibo"], ["yibo", "cyj"]]) {
      await expectDenied(getDoc(doc(byBrand[sourceBrand].db, ...activityPath(targetBrand))), `${sourceBrand} cross-brand activity read`);
      await expectDenied(setDoc(doc(byBrand[sourceBrand].db, ...activityPath(targetBrand)), { forged: true }), `${sourceBrand} cross-brand activity write`);
    }
    await expectDenied(setDoc(doc(superAdmin.db, ...activityPath("anniu")), { forged: true }), "super-admin client activity write");
  } finally {
    await Promise.all(clients.map(cleanup));
  }
});
