"use strict";

const { onRequest } = require("firebase-functions/v2/https");
const { readStoreSummaries } = require("./activityStoreSummaryReader.cjs");
const {
  requireFirebaseRequestAuth,
  verifyTrustedApplicationActor,
  verifyPersonalActivityActor,
  getBrandSettingDoc,
  getBrandCollection,
} = require("./deviceApproval");
const { validateApplicationClaims } = require("./accountAuthority");
const { normalizeStoreLifecycleCore } = require("./storeLifecycle");
const { resolveActivityViewScope } = require("./activityViewScope");
const { validateParticipation, isParticipating } = require("./activityParticipationPolicy");

const ACTIVITY_PERFORMANCE_SCHEMA_VERSION = "activity-performance-v1";
const MAX_REPORTING_DAYS = 31;
const MAX_QUANTITY_ROWS = 1000;
const BRANDS = new Set(["cyj", "anniu", "yibo"]);

class ActivityPerformanceError extends Error {
  constructor(code, status = 400) { super(code); this.code = code; this.status = status; }
}

const text = (value = "", max = 180) => String(value ?? "").trim().slice(0, max);
const isoDate = (value = "") => /^\d{4}-\d{2}-\d{2}$/.test(value) && new Date(`${value}T00:00:00.000Z`).toISOString().slice(0, 10) === value;
const canonicalBrand = (value) => {
  const brandId = text(value, 24).toLowerCase();
  return BRANDS.has(brandId) ? brandId : "";
};

function planCollection(db, brandId) {
  return brandId === "cyj"
    ? db.collection("artifacts/default-app-id/public/data/activity_sales/v1/plans")
    : db.collection("brands").doc(brandId).collection("activity_sales").doc("v1").collection("plans");
}

function rangeDays(startDate, endDate) {
  return Math.floor((Date.parse(`${endDate}T00:00:00.000Z`) - Date.parse(`${startDate}T00:00:00.000Z`)) / 86400000) + 1;
}

function parseRequest(body = {}) {
  const allowed = new Set(["action", "brandId", "planId", "startDate", "endDate", "actor"]);
  if (Object.keys(body).some((key) => !allowed.has(key))) throw new ActivityPerformanceError("performance_request_invalid");
  const brandId = canonicalBrand(body.brandId);
  const planId = text(body.planId, 120);
  const startDate = text(body.startDate, 10);
  const endDate = text(body.endDate, 10);
  if (!brandId || !planId || !isoDate(startDate) || !isoDate(endDate) || startDate > endDate || startDate.slice(0, 7) !== endDate.slice(0, 7) || rangeDays(startDate, endDate) > MAX_REPORTING_DAYS) {
    throw new ActivityPerformanceError("performance_range_invalid");
  }
  return { brandId, planId, startDate, endDate };
}

async function resolveReadContext({ req, request, db, admin, requireAuth, validateClaims, verifyTrusted, brandSetting, brandCollection }) {
  const requestAuth = await requireAuth(req, admin);
  const decoded = requestAuth?.decoded || {};
  const brandId = canonicalBrand(decoded.brandId);
  const roleId = text(decoded.roleId, 32).toLowerCase();
  const accountId = text(decoded.accountId, 180);
  if (!requestAuth?.ok || decoded.drcyjIdentity !== true || !brandId || brandId !== request.brandId || !roleId || !accountId) {
    throw new ActivityPerformanceError("auth_required", 403);
  }
  const claims = validateClaims(requestAuth, { brandId, roleId, accountId });
  if (!claims?.ok || claims.mode !== "application_identity") throw new ActivityPerformanceError("identity_invalid", 403);
  const verifier = roleId === "therapist" && verifyTrusted === verifyTrustedApplicationActor ? verifyPersonalActivityActor : verifyTrusted;
  const trusted = await verifier({
    db,
    brandId,
    actor: { deviceId: req.body?.actor?.deviceId, credentialPassword: req.body?.actor?.credentialPassword, roleId, accountId },
    allowedRoles: ["director", "trainer", "manager", "store", "therapist"],
  });
  if (!trusted?.ok || text(trusted.actorAccountId, 180) !== accountId || text(trusted.actorRole, 32).toLowerCase() !== roleId) {
    throw new ActivityPerformanceError("trusted_device_required", 403);
  }
  const permissionSnap = await brandSetting(db, brandId, "permissions").get();
  const permissions = permissionSnap.exists ? permissionSnap.data() || {} : {};
  try {
    const storeIds = await resolveActivityViewScope({ db, brandId, roleId, accountId, verified: trusted, permissions, brandSetting, brandCollection, includeDelegations:true });
    return { brandId, actor: { accountId, roleId }, storeIds };
  } catch (error) {
    throw new ActivityPerformanceError(error.message === "action_permission_denied" ? "action_permission_denied" : "store_scope_unavailable", 403);
  }
}

function buildPerformance({ planId, plan, request, quantityDocs }) {
  const applicableStoreIds = Array.isArray(plan.applicableStoreIds)
    ? [...new Set(plan.applicableStoreIds.map(normalizeStoreLifecycleCore).filter(Boolean))].sort()
    : [];
  const targets = plan.targetGroupsByStoreId && typeof plan.targetGroupsByStoreId === "object" ? plan.targetGroupsByStoreId : {};
  const price = Number(plan.fixedUnitPrice);
  if (!Number.isFinite(price) || price < 0 || !applicableStoreIds.length) throw new ActivityPerformanceError("plan_contract_invalid", 409);
  const stores = new Map(applicableStoreIds.map((storeId) => {
    const targetGroups = Number(targets[storeId]);
    if (!Number.isSafeInteger(targetGroups) || targetGroups < 0) throw new ActivityPerformanceError("plan_contract_invalid", 409);
    return [storeId, { storeId, targetGroups, targetAmount: targetGroups * price, quantityRecordCount: 0, quantityRevisionMax: null, reportedQuantity: null, reportedAmount: null }];
  }));
  for (const row of quantityDocs) {
    const quantity = row.data() || {};
    const storeId = normalizeStoreLifecycleCore(quantity.storeId);
    if (quantity.brandId !== request.brandId || quantity.planId !== planId || !stores.has(storeId) || !isoDate(quantity.operationalDate) || quantity.operationalDate < request.startDate || quantity.operationalDate > request.endDate || !Number.isSafeInteger(quantity.quantity) || quantity.quantity < 0) {
      throw new ActivityPerformanceError("quantity_record_invalid", 409);
    }
    const store = stores.get(storeId);
    store.reportedQuantity = (store.reportedQuantity ?? 0) + quantity.quantity;
    store.quantityRecordCount += 1;
    if (!Number.isInteger(quantity.revision) || quantity.revision < 1) throw new ActivityPerformanceError("quantity_record_invalid", 409);
    store.quantityRevisionMax = Math.max(store.quantityRevisionMax ?? 0, quantity.revision);
  }
  const rows = [...stores.values()].map((store) => ({
    ...store,
    reportedAmount: store.reportedQuantity === null ? null : store.reportedQuantity * price,
    achievementRate: store.reportedQuantity === null || store.targetGroups <= 0 ? null : store.reportedQuantity / store.targetGroups,
  }));
  const ranked = rows.filter((row) => row.achievementRate !== null).sort((left, right) => (
    right.achievementRate - left.achievementRate
    || (right.reportedQuantity ?? 0) - (left.reportedQuantity ?? 0)
    || left.storeId.localeCompare(right.storeId, "zh-Hant")
  ));
  let lastRate = null; let lastQuantity = null; let rank = 0;
  ranked.forEach((row, index) => {
    if (row.achievementRate !== lastRate || row.reportedQuantity !== lastQuantity) rank = index + 1;
    row.rank = rank; lastRate = row.achievementRate; lastQuantity = row.reportedQuantity;
  });
  rows.forEach((row) => { if (row.rank === undefined) row.rank = null; });
  const reportedQuantity = rows.some((row) => row.reportedQuantity !== null) ? rows.reduce((sum, row) => sum + (row.reportedQuantity ?? 0), 0) : null;
  const targetQuantity = rows.reduce((sum, row) => sum + row.targetGroups, 0);
  return {
    schemaVersion: ACTIVITY_PERFORMANCE_SCHEMA_VERSION,
    source: "reported_activity_quantity",
    plan: { id: planId, brandId: request.brandId, name: text(plan.name, 120), revision: Number(plan.revision || 0), fixedUnitPrice: price, status: plan.status },
    reportingPeriod: { startDate: request.startDate, endDate: request.endDate },
    stores: rows,
    totals: {
      applicableStoreCount: rows.length,
      storesWithReportedQuantity: rows.filter((row) => row.reportedQuantity !== null).length,
      targetQuantity,
      targetAmount: targetQuantity * price,
      reportedQuantity,
      reportedAmount: reportedQuantity === null ? null : reportedQuantity * price,
      achievementRate: reportedQuantity === null || targetQuantity <= 0 ? null : reportedQuantity / targetQuantity,
    },
  };
}

function createActivityPerformanceAuthorityFunctions({
  admin,
  db,
  onRequest: onRequestImpl = onRequest,
  requireFirebaseRequestAuth: authImpl = requireFirebaseRequestAuth,
  validateApplicationClaims: claimsImpl = validateApplicationClaims,
  verifyTrustedApplicationActor: trustedImpl = verifyTrustedApplicationActor,
  getBrandSettingDoc: settingImpl = getBrandSettingDoc,
  getBrandCollection: collectionImpl = getBrandCollection,
} = {}) {
  if (!admin || !db || typeof onRequestImpl !== "function" || typeof authImpl !== "function" || typeof claimsImpl !== "function" || typeof trustedImpl !== "function" || typeof settingImpl !== "function") throw new Error("activity_performance_dependency_missing");
  const manageActivityPerformance = onRequestImpl({ cors: true, timeoutSeconds: 20, memory: "256MiB" }, async (req, res) => {
    if (req.method !== "POST") return res.status(405).json({ ok: false, code: "method_not_allowed" });
    try {
      if (text(req.body?.action, 40) !== "read_plan_performance") throw new ActivityPerformanceError("unsupported_action");
      const request = parseRequest(req.body || {});
      const context = await resolveReadContext({ req, request, db, admin, requireAuth: authImpl, validateClaims: claimsImpl, verifyTrusted: trustedImpl, brandSetting: settingImpl, brandCollection: collectionImpl });
      const planRef = planCollection(db, context.brandId).doc(request.planId);
      const planSnap = await planRef.get();
      if (!planSnap.exists || planSnap.data()?.brandId !== context.brandId) throw new ActivityPerformanceError("plan_missing", 404);
      const plan = planSnap.data() || {};
      if (!["published", "closed"].includes(plan.status)) throw new ActivityPerformanceError("plan_not_published", 409);
      if (request.startDate < String(plan.startDate || "") || request.endDate > String(plan.endDate || "")) throw new ActivityPerformanceError("performance_range_ineligible", 409);
      let availableStores = Array.isArray(plan.applicableStoreIds) ? plan.applicableStoreIds : [];
      let periodTargets = null;
      if (Array.isArray(plan.participationPeriods)) {
        let periods; try { periods=validateParticipation(plan.participationPeriods); } catch { throw new ActivityPerformanceError("participation_history_invalid",409); }
        const selected=periods.filter((period)=>period.startDate<=request.endDate && (!period.endDate || period.endDate>=request.startDate));
        availableStores=[...new Set(selected.map((period)=>period.storeId))];periodTargets={};
        for (const id of availableStores) {
          const all=periods.filter((period)=>period.storeId===id);const active=selected.filter((period)=>period.storeId===id);
          const values=active.map((period)=>Number.isSafeInteger(period.targetGroups)?period.targetGroups:(all.length===1 && (plan.applicableStoreIds||[]).includes(id)?plan.targetGroupsByStoreId?.[id]:undefined));
          if(values.some((value)=>!Number.isSafeInteger(value)||value<0)||new Set(values).size!==1)throw new ActivityPerformanceError("participation_target_unavailable",409);
          periodTargets[id]=values[0];
        }
      }
      let visiblePlan={...plan,applicableStoreIds:availableStores,...(periodTargets?{targetGroupsByStoreId:periodTargets}:{})};
      let visibleQuantities=[],dataSource='detail';
      if(plan.status === "closed") {
        dataSource='snapshot';
        if(!Number.isInteger(plan.closeRevision)||plan.closeRevision<1)throw new ActivityPerformanceError("close_revision_unavailable",409);
        const closed=await planRef.collection("closures").doc(`v${plan.closeRevision}`).get();
        if(!closed.exists || !Array.isArray(closed.data()?.snapshot?.rows))throw new ActivityPerformanceError("close_revision_unavailable",409);
        visibleQuantities=closed.data().snapshot.rows.map((row)=>{
          const pos=String(row.key||"").lastIndexOf("|");
          if(pos<1)throw new ActivityPerformanceError("quantity_record_invalid",409);
          const storeId=row.key.slice(0,pos),operationalDate=row.key.slice(pos+1);
          return {data:()=>({brandId:context.brandId,planId:planRef.id,storeId,operationalDate,quantity:row.quantity,revision:row.revision})};
        }).filter((row)=>row.data().operationalDate>=request.startDate && row.data().operationalDate<=request.endDate);
      } else {
        const scopedStores=context.storeIds ? availableStores.filter(id=>context.storeIds.has(normalizeStoreLifecycleCore(id))) : availableStores;
        const summaryRows=await readStoreSummaries({db,planRef,plan,planUpdateTime:planSnap.updateTime,brandId:context.brandId,planId:planRef.id,startDate:request.startDate,endDate:request.endDate,storeIds:scopedStores});
        if(summaryRows!==null) {visibleQuantities=summaryRows;dataSource='summary';}
        else {
          const quantitySnap = await planRef.collection("quantities")
            .where("operationalDate", ">=", request.startDate)
            .where("operationalDate", "<=", request.endDate)
            .orderBy("operationalDate", "asc")
            .limit(MAX_QUANTITY_ROWS + 1).get();
          if ((quantitySnap.docs || []).length > MAX_QUANTITY_ROWS) throw new ActivityPerformanceError("quantity_query_too_broad", 409);
          visibleQuantities=quantitySnap.docs||[];
        }
      }
      if (Array.isArray(plan.participationPeriods) && visibleQuantities.some((row)=>!isParticipating(plan.participationPeriods,normalizeStoreLifecycleCore(row.data()?.storeId),row.data()?.operationalDate))) throw new ActivityPerformanceError("quantity_record_invalid",409);
      if (context.storeIds) {
        const stores=availableStores.filter((id)=>context.storeIds.has(normalizeStoreLifecycleCore(id)));
        if (!stores.length) throw new ActivityPerformanceError("plan_missing",404);
        visiblePlan={...visiblePlan,applicableStoreIds:stores};
        visibleQuantities=visibleQuantities.filter((row)=>context.storeIds.has(normalizeStoreLifecycleCore(row.data()?.storeId)));
      }
      return res.status(200).json({ ok: true, performance: {...buildPerformance({ planId: planRef.id, plan: visiblePlan, request, quantityDocs: visibleQuantities }),dataSource} });
    } catch (error) {
      const status = error instanceof ActivityPerformanceError ? error.status : 500;
      return res.status(status).json({ ok: false, code: error?.code || "activity_performance_failed" });
    }
  });
  return { manageActivityPerformance };
}

module.exports = { ACTIVITY_PERFORMANCE_SCHEMA_VERSION, ActivityPerformanceError, parseRequest, buildPerformance, createActivityPerformanceAuthorityFunctions };
