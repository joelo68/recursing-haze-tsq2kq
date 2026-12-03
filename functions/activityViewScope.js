"use strict";

const { normalizeStoreLifecycleCore, detectStoreBrandFromName } = require("./storeLifecycle");

// Null means brand-wide. A missing or ambiguous assignment is never widened.
async function resolveActivityViewScope({ db, brandId, roleId, accountId, verified, permissions, brandSetting, brandCollection, reader = null }) {
  if (roleId === "director") {
    const level = verified.credential?.isMasterCredential ? "super_admin" : verified.credential?.directorLevel;
    if (level === "super_admin") return null;
    if (!["operation_admin", "finance_admin", "viewer"].includes(level) || !permissions.directorLevels?.[level]?.includes("activity-plans") || !permissions.activitySalesActionsByRole?.director?.includes("view")) throw new Error("action_permission_denied");
    return null;
  }
  if (!Array.isArray(permissions?.[roleId]) || !permissions[roleId].includes("activity-plans") || !Array.isArray(permissions?.activitySalesActionsByRole?.[roleId]) || !permissions.activitySalesActionsByRole[roleId].includes("view")) throw new Error("action_permission_denied");
  if (roleId === "trainer") return null;
  let rawStores = [];
  if (roleId === "manager") {
    const orgRef = brandSetting(db, brandId, "org_structure");
    const org = await (reader ? reader.get(orgRef) : orgRef.get());
    const managers = org.exists ? org.data()?.managers || {} : {};
    const matches = Object.keys(managers).filter((name) => name !== "未分配" && [accountId, verified.credential?.userName].includes(name));
    if (matches.length !== 1 || !Array.isArray(managers[matches[0]])) throw new Error("store_scope_unavailable");
    const others = new Set(Object.entries(managers).filter(([name]) => name !== matches[0]).flatMap(([, values]) => Array.isArray(values) ? values.map(normalizeStoreLifecycleCore) : []));
    rawStores = managers[matches[0]].filter((name) => !others.has(normalizeStoreLifecycleCore(name)));
  } else if (roleId === "store") {
    rawStores = verified.credential?.stores || [];
  } else if (roleId === "therapist") {
    const therapistRef = brandCollection(db, brandId, "therapists").doc(accountId);
    const snap = await (reader ? reader.get(therapistRef) : therapistRef.get());
    if (!snap.exists) throw new Error("store_scope_unavailable");
    const person = snap.data() || {};
    if (String(person.id || snap.id) !== accountId || person.isActive === false || person.isResigned === true || person.resigned === true || ["resigned", "離職", "封存"].includes(String(person.status || "").toLowerCase())) throw new Error("store_scope_unavailable");
    rawStores = [...(Array.isArray(person.stores) ? person.stores : []), person.store, person.storeName, person.primaryStore].filter(Boolean);
  } else {
    throw new Error("store_scope_unavailable");
  }
  const stores = new Set(rawStores.filter((id) => !detectStoreBrandFromName(id) || detectStoreBrandFromName(id) === brandId).map(normalizeStoreLifecycleCore).filter(Boolean));
  if (!stores.size) throw new Error("store_scope_unavailable");
  return stores;
}

module.exports = { resolveActivityViewScope };
