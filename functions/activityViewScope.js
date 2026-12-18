"use strict";

const { normalizeStoreLifecycleCore, detectStoreBrandFromName } = require("./storeLifecycle");
const {normalizeComparableDelegation,resolveDelegationStores}=require("./managementDelegationAuthority");

// Null means brand-wide. A missing or ambiguous assignment is never widened.
async function resolveActivityViewScope({ db, brandId, roleId, accountId, verified, permissions, brandSetting, brandCollection, reader = null, includeDelegations = false, now = () => new Date() }) {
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
    if (includeDelegations) {
      const names=[...new Set([accountId,verified.actorName,verified.credential?.userName].filter(x=>typeof x==='string'&&x.trim()))];
      const collection=brandCollection(db,brandId,'management_delegations');
      const queries=names.flatMap(name=>[collection.where('delegateId','==',name).limit(101),collection.where('delegateName','==',name).limit(101)]);
      const snapshots=await Promise.all(queries.map(query=>reader?reader.get(query):query.get()));
      if(snapshots.some(snap=>snap.docs.length>100))throw new Error('store_scope_unavailable');
      const seen=new Set(),today=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Taipei',year:'numeric',month:'2-digit',day:'2-digit'}).format(now());
      for(const doc of snapshots.flatMap(snap=>snap.docs)){
        if(seen.has(doc.id))continue;seen.add(doc.id);
        const raw=doc.data()||{},d=normalizeComparableDelegation(raw,doc.id);
        if((raw.brandId && raw.brandId!==brandId) || d.type!=='regional_manager' || d.principalRole!=='manager' || d.delegateRole!=='manager' || !names.some(name=>name===d.delegateId||name===d.delegateName) || !['active','scheduled'].includes(d.status) || d.endedEarly || d.endedAtText || !d.startDate || !d.endDate || d.startDate>today || d.endDate<today || raw.permissions?.viewOperations!==true)continue;
        const principalStores=Array.isArray(managers[d.principalName])?managers[d.principalName]:[];
        const rawScope=[...(Array.isArray(raw.storeNames)?raw.storeNames:[]),...(Array.isArray(raw.principalStoreSnapshot)?raw.principalStoreSnapshot:[]),...principalStores];
        if(rawScope.some(name=>detectStoreBrandFromName(name) && detectStoreBrandFromName(name)!==brandId))continue;
        rawStores.push(...resolveDelegationStores(d,managers,[]));
      }
    }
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
