"use strict";

const crypto = require("crypto");
const { onRequest } = require("firebase-functions/v2/https");
const { markActivitySummaryDirty } = require("./activitySummaryLifecycle.cjs");
const { summaryRefs, prepareSynchronousSummary } = require("./activitySummarySynchronous.cjs");
const { createActivitySummaryRepository } = require("./activitySummaryRepository.cjs");
const { FieldValue } = require("firebase-admin/firestore");
const { requireFirebaseRequestAuth, verifyPersonalActivityActor } = require("./deviceApproval");
const { normalizeDelegationStoreCore } = require("./managementDelegationAuthority");
const {
  normalizeStoreLifecycleCore,
  getLifecycleEligibleStoreEntries,
  isLifecycleEntryExpectedForDate,
  resolveRequestedBrandId,
} = require("./storeLifecycle");
const { resolveVerifiedDailyReportStoreScope } = require("./dailyReportStoreScopeAuthority");
const { isParticipating } = require("./activityParticipationPolicy");

const ACTIVITY_QUANTITY_SCHEMA_VERSION = "activity-quantity-v1";
const BRANDS = new Set(["cyj", "anniu", "yibo"]);

class ActivityQuantityError extends Error {
  constructor(code, status = 400, current = null) { super(code); this.code = code; this.status = status; this.current = current; }
}

const text = (value = "", max = 180) => String(value ?? "").trim().slice(0, max);
const hash = (value) => crypto.createHash("sha256").update(JSON.stringify(value)).digest("hex");
const isoDate = (value = "") => /^\d{4}-\d{2}-\d{2}$/.test(value) && new Date(`${value}T00:00:00.000Z`).toISOString().slice(0, 10) === value;
const quantityRecordId = ({ planId, storeId, operationalDate }) => hash([planId, storeId, operationalDate]).slice(0, 48);
const personalQuantityRecordId = ({ planId, storeId, operationalDate, accountId }) => hash([planId, storeId, operationalDate, accountId]).slice(0, 48);

function planCollection(db, brandId) {
  return brandId === "cyj"
    ? db.collection("artifacts/default-app-id/public/data/activity_sales/v1/plans")
    : db.collection("brands").doc(brandId).collection("activity_sales").doc("v1").collection("plans");
}

function lifecycleMasterRef(db, brandId) {
  return brandId === "cyj"
    ? db.collection("artifacts/default-app-id/public/data/store_lifecycle").doc("master")
    : db.collection("brands").doc(brandId).collection("store_lifecycle").doc("master");
}

function assertStoreEligibleAtDate(master = {}, request = {}) {
  if (String(master.datasetStatus || "") !== "READY") throw new ActivityQuantityError("lifecycle_not_ready", 409);
  if (master.brandId && resolveRequestedBrandId(master.brandId) !== request.brandId) throw new ActivityQuantityError("lifecycle_brand_mismatch", 409);
  const entries = getLifecycleEligibleStoreEntries(master, request.operationalDate.slice(0, 7), {
    brandId: request.brandId, requireReady: true,
  });
  const match = entries.find((entry) => normalizeStoreLifecycleCore(entry.storeKey || entry.coreStoreName) === request.storeId);
  if (!match || !isLifecycleEntryExpectedForDate(match, request.operationalDate)) {
    throw new ActivityQuantityError("lifecycle_date_ineligible", 403);
  }
}

function publicQuantity(id, raw = {}) {
  return { id, brandId: raw.brandId, planId: raw.planId, storeId: raw.storeId, operationalDate: raw.operationalDate, quantity: raw.quantity, revision: raw.revision, planRevision: raw.planRevision, updatedAtText: raw.updatedAtText || "" };
}

function parsePayload(body = {}) {
  const brandId = text(body.brandId, 24).toLowerCase();
  const planId = text(body.planId, 120);
  const storeId = normalizeDelegationStoreCore(body.storeId);
  const operationalDate = text(body.operationalDate, 10);
  const rawQuantity = body.quantity;
  const quantity = typeof rawQuantity === "number"
    ? rawQuantity
    : typeof rawQuantity === "string" && rawQuantity.trim() !== ""
      ? Number(rawQuantity)
      : Number.NaN;
  const reportRequestId = text(body.reportRequestId, 120);
  const expectedRevision = Number(body.expectedRevision);
  if (!BRANDS.has(brandId) || !planId || !storeId || !isoDate(operationalDate)) throw new ActivityQuantityError("quantity_request_invalid");
  if (!Number.isSafeInteger(quantity) || quantity < 0) throw new ActivityQuantityError("quantity_invalid");
  if (!/^[A-Za-z0-9_-]{12,120}$/.test(reportRequestId)) throw new ActivityQuantityError("quantity_request_id_invalid");
  if (!Number.isInteger(expectedRevision) || expectedRevision < 0) throw new ActivityQuantityError("revision_invalid");
  return { brandId, planId, storeId, operationalDate, quantity, reportRequestId, expectedRevision };
}

function parseReadRequest(body = {}) {
  const brandId = text(body.brandId, 24).toLowerCase();
  const storeId = normalizeDelegationStoreCore(body.storeId);
  const operationalDate = text(body.operationalDate, 10);
  if (!BRANDS.has(brandId) || !storeId || !isoDate(operationalDate)) throw new ActivityQuantityError("quantity_read_request_invalid");
  return { brandId, storeId, operationalDate };
}

function publicQuantityRead({ planId, plan, request, quantitySnap }) {
  const base = { activityPlanId: planId, activityName: text(plan.name, 120), fixedPrice: Number(plan.fixedUnitPrice), operationalDate: request.operationalDate, brand: request.brandId, store: request.storeId };
  if (!quantitySnap.exists) return { ...base, recordExists: false, quantity: null, revision: null };
  const record = quantitySnap.data() || {};
  if (record.brandId !== request.brandId || record.planId !== planId || record.storeId !== request.storeId || record.operationalDate !== request.operationalDate || !Number.isSafeInteger(record.quantity) || record.quantity < 0 || !Number.isInteger(record.revision) || record.revision < 1) {
    throw new ActivityQuantityError("quantity_record_corrupt", 409);
  }
  return { ...base, recordExists: true, quantity: record.quantity, revision: record.revision };
}

function assertPublishedEligibility(plan = {}, request = {}) {
  if (plan.brandId !== request.brandId) throw new ActivityQuantityError("plan_missing", 404);
  if (plan.status !== "published") throw new ActivityQuantityError("plan_not_published", 409);
  if (request.operationalDate < String(plan.startDate || "") || request.operationalDate > String(plan.endDate || "")) throw new ActivityQuantityError("plan_date_ineligible", 409);
  const stores = Array.isArray(plan.applicableStoreIds) ? plan.applicableStoreIds.map(normalizeDelegationStoreCore) : [];
  const included = Array.isArray(plan.participationPeriods) ? isParticipating(plan.participationPeriods, request.storeId, request.operationalDate) : stores.includes(request.storeId);
  if (!included) throw new ActivityQuantityError("plan_store_ineligible", 403);
}

function createActivityQuantityAuthorityFunctions({
  admin,
  db,
  onRequest: onRequestImpl = onRequest,
  requireFirebaseRequestAuth: authImpl = requireFirebaseRequestAuth,
  resolveStoreScope = resolveVerifiedDailyReportStoreScope,
  now = () => new Date(),
} = {}) {
  if (!admin || !db || typeof onRequestImpl !== "function" || typeof authImpl !== "function" || typeof resolveStoreScope !== "function") throw new Error("activity_quantity_dependency_missing");
  const manageActivityQuantity = onRequestImpl({ cors: true, timeoutSeconds: 20, memory: "256MiB" }, async (req, res) => {
    if (req.method !== "POST") return res.status(405).json({ ok: false, code: "method_not_allowed" });
    try {
      const body = req.body || {};
      const action = text(body.action, 40);
      if (!["record_quantity", "read_quantity_context", "record_personal_quantity", "read_personal_quantity_context"].includes(action)) throw new ActivityQuantityError("unsupported_action");
      if (action === "read_quantity_context" || action === "read_personal_quantity_context") {
        const isPersonal = action === "read_personal_quantity_context";
        const request = parseReadRequest(body);
        const requestAuth = await authImpl(req, admin);
        const scope = await resolveStoreScope({ db, requestAuth, actor: body.actor || {}, brandId: request.brandId, storeId: request.storeId, operationalDate: request.operationalDate, allowHistorical: true, enforceWriteCutoff: false, ...(isPersonal ? { verifyTrusted: verifyPersonalActivityActor } : {}) });
        if (!scope?.ok) throw new ActivityQuantityError(scope?.code || "store_scope_denied", 403);
        if (isPersonal ? scope.roleId !== "therapist" : scope.roleId === "therapist") throw new ActivityQuantityError("action_permission_denied", 403);
        if (scope.brandId !== request.brandId || scope.storeId !== request.storeId || scope.operationalDate !== request.operationalDate) throw new ActivityQuantityError("scope_binding_invalid", 403);
        const lifecycleSnap = await lifecycleMasterRef(db, request.brandId).get();
        if (!lifecycleSnap.exists) throw new ActivityQuantityError("lifecycle_not_ready", 409);
        assertStoreEligibleAtDate(lifecycleSnap.data() || {}, request);
        // Reuse the existing activity-list date index. The business date may
        // fall anywhere within a cross-month plan; store participation is still
        // checked below, after the authenticated store scope has been verified.
        const plansRef = planCollection(db, request.brandId);
        const rows = [];
        let cursor = null;
        do {
          let query = plansRef.where("startDate", "<=", request.operationalDate)
            .where("endDate", ">=", request.operationalDate)
            .orderBy("startDate").orderBy("endDate").limit(100);
          if (cursor) query = query.startAfter(cursor);
          const page = await query.get();
          rows.push(...page.docs);
          if (rows.length > 5000) throw new ActivityQuantityError("eligible_plan_query_too_broad", 409);
          cursor = page.docs.length === 100 ? page.docs[page.docs.length - 1] : null;
        } while (cursor);
        const eligiblePlans = rows.filter((row) => {
          const plan = row.data() || {};
          const storeLinked = [plan.applicableStoreIds, plan.participationStoreIds]
            .some((stores) => Array.isArray(stores) && stores.includes(request.storeId));
          return plan.brandId === request.brandId
            && plan.status === "published"
            && String(plan.startDate || "") <= request.operationalDate
            && request.operationalDate <= String(plan.endDate || "")
            && storeLinked
            && (Array.isArray(plan.participationPeriods)
              ? isParticipating(plan.participationPeriods, request.storeId, request.operationalDate)
              : Array.isArray(plan.applicableStoreIds) && plan.applicableStoreIds.map(normalizeDelegationStoreCore).includes(request.storeId));
        });
        if (eligiblePlans.length > 50) throw new ActivityQuantityError("eligible_plan_query_too_broad", 409);
        const quantitySnaps = await Promise.all(eligiblePlans.map((row) => row.ref.collection(isPersonal ? "personal_quantities" : "quantities").doc(isPersonal ? personalQuantityRecordId({ planId: row.id, ...request, accountId: scope.accountId }) : quantityRecordId({ planId: row.id, ...request })).get()));
        const activities = await Promise.all(eligiblePlans.map(async (row, index) => {
          if (isPersonal && quantitySnaps[index].exists && quantitySnaps[index].data()?.accountId !== scope.accountId) throw new ActivityQuantityError("quantity_record_corrupt", 409);
          const result = publicQuantityRead({ planId: row.id, plan: row.data() || {}, request, quantitySnap: quantitySnaps[index] });
          if (!isPersonal && body.includePersonalDetails === true) {
            const snapshot = await row.ref.collection("personal_quantities").where("operationalDate", "==", request.operationalDate).limit(501).get();
            if (snapshot.docs.length > 500) throw new ActivityQuantityError("personal_query_too_broad", 409);
            const matching = snapshot.docs.map((doc) => doc.data()).filter((item) => item.storeId === request.storeId);
            if (matching.some((item) => item.brandId !== request.brandId || item.planId !== row.id || item.operationalDate !== request.operationalDate || !item.accountId || !Number.isSafeInteger(item.quantity) || item.quantity < 0)) throw new ActivityQuantityError("quantity_record_corrupt", 409);
            const details = matching.map((item) => ({ accountId: item.accountId, name: item.accountName || item.accountId, quantity: item.quantity }));
            result.personalDetails = details;
            result.personalTotal = details.reduce((sum, item) => sum + item.quantity, 0);
          }
          return result;
        }));
        return res.status(200).json({ ok: true, activities });
      }
      if (["brandScope", "publishedBy", "publishedAt", "revision", "actor"].some((key) => Object.prototype.hasOwnProperty.call(body.quantityRecord || {}, key))) throw new ActivityQuantityError("client_metadata_not_allowed");
      const request = parsePayload(body);
      const requestAuth = await authImpl(req, admin);
      const isPersonal = action === "record_personal_quantity";
      const scope = await resolveStoreScope({ db, requestAuth, actor: body.actor || {}, brandId: request.brandId, storeId: request.storeId, operationalDate: request.operationalDate, allowHistorical: true, enforceWriteCutoff: true, ...(isPersonal ? { verifyTrusted: verifyPersonalActivityActor } : {}) });
      if (!scope?.ok) throw new ActivityQuantityError(scope?.code || "store_scope_denied", 403);
      if (isPersonal ? scope.roleId !== "therapist" : scope.roleId === "therapist") throw new ActivityQuantityError("action_permission_denied", 403);
      if (scope.brandId !== request.brandId || scope.storeId !== request.storeId || scope.operationalDate !== request.operationalDate) throw new ActivityQuantityError("scope_binding_invalid", 403);
      const plans = planCollection(db, request.brandId);
      const planRef = plans.doc(request.planId);
      const quantityId = isPersonal ? personalQuantityRecordId({ ...request, accountId: scope.accountId }) : quantityRecordId(request);
      const quantityRef = planRef.collection(isPersonal ? "personal_quantities" : "quantities").doc(quantityId);
      const personalTargetRef = isPersonal ? planRef.collection('personal_targets').doc(crypto.createHash('sha256').update(request.storeId).digest('hex')) : null;
      const summary = summaryRefs(planRef,{storeId:request.storeId,operationalDate:request.operationalDate,personal:isPersonal});
      const payloadHash = hash({ planId: request.planId, storeId: request.storeId, operationalDate: request.operationalDate, quantity: request.quantity });
      let result;
      let repairSummary = false;
      await db.runTransaction(async (transaction) => {
        repairSummary = false;
        const [planSnap, quantitySnap, lifecycleSnap, personalTargetSnap, markerSnap, bucketSnap] = await Promise.all([
          transaction.get(planRef), transaction.get(quantityRef),
          transaction.get(lifecycleMasterRef(db, request.brandId)),
          isPersonal ? transaction.get(personalTargetRef) : Promise.resolve(null),
          transaction.get(summary.marker), transaction.get(summary.bucket),
        ]);
        if (!lifecycleSnap.exists) throw new ActivityQuantityError("lifecycle_not_ready", 409);
        assertStoreEligibleAtDate(lifecycleSnap.data() || {}, request);
        if (!planSnap.exists) throw new ActivityQuantityError("plan_missing", 404);
        const plan = planSnap.data() || {};
        assertPublishedEligibility(plan, request);
        if (quantitySnap.exists) {
          const previous = quantitySnap.data() || {};
          if (previous.lastRequestId === request.reportRequestId && previous.lastPayloadHash === payloadHash && previous.updatedBy?.accountId === scope.accountId) {
            result = { quantity: publicQuantity(quantityRef.id, previous), idempotent: true }; return;
          }
          if (Number(previous.revision) !== request.expectedRevision) throw new ActivityQuantityError("revision_conflict", 409, publicQuantity(quantityRef.id, previous));
        } else if (request.expectedRevision !== 0) {
          throw new ActivityQuantityError("revision_conflict", 409);
        }
        const revision = quantitySnap.exists ? request.expectedRevision + 1 : 1;
        const nowDate = now(); const nowText = nowDate.toISOString();
        const actor = { accountId: scope.accountId, roleId: scope.roleId };
        const scopeAudit = { authorityVersion: scope.version || "", source: scope.source || "", authorizationDate: scope.authorizationDate || "", isHistorical: scope.isHistorical === true };
        const next = { ...(isPersonal ? { accountId: scope.accountId, accountName: scope.actorName || scope.accountId } : {}), schemaVersion: ACTIVITY_QUANTITY_SCHEMA_VERSION, brandId: request.brandId, planId: request.planId, storeId: request.storeId, operationalDate: request.operationalDate, quantity: request.quantity, revision, planRevision: Number(plan.revision || 0), lastRequestId: request.reportRequestId, lastPayloadHash: payloadHash, updatedBy: actor, updatedAt: FieldValue.serverTimestamp(), updatedAtText: nowText, ...(quantitySnap.exists ? {} : { createdBy: actor, createdAt: FieldValue.serverTimestamp(), createdAtText: nowText }) };
        if (quantitySnap.exists) transaction.update(quantityRef, next); else transaction.create(quantityRef, next);
        const sync = prepareSynchronousSummary({marker:markerSnap.exists?markerSnap.data():null,bucket:bucketSnap.exists?bucketSnap.data():null,previous:quantitySnap.exists?quantitySnap.data():null,next,brandId:request.brandId,planId:request.planId,scope:summary.scope});
        if(sync){transaction.set(summary.marker,sync.marker,{merge:true});transaction.set(summary.bucket,sync.bucket);}
        else {
          markActivitySummaryDirty({ transaction, planRef, brandId: request.brandId, planId: request.planId, storeId: request.storeId, operationalDate: request.operationalDate, personal: isPersonal });
          repairSummary = plan.activitySummaryWriterVersion === 1;
        }
        if (isPersonal && !quantitySnap.exists && personalTargetSnap?.exists) {
          const target = personalTargetSnap.data() || {};
          if (target.summaryCountVersion === 1) {
            const valid = target.brandId === request.brandId && target.planId === request.planId && target.storeId === request.storeId && Number.isSafeInteger(target.summarySourceCount) && target.summarySourceCount >= 0 && target.summarySourceCount < Number.MAX_SAFE_INTEGER;
            transaction.set(personalTargetRef, valid ? { summarySourceCount: target.summarySourceCount + 1 } : { summaryCountVersion: 0 }, { merge: true });
          }
        }
        transaction.create(quantityRef.collection("audit").doc(`audit_${request.reportRequestId}`), { action: quantitySnap.exists ? "update_quantity" : "create_quantity", brandId: request.brandId, planId: request.planId, quantityId, storeId: request.storeId, operationalDate: request.operationalDate, revision, actor, scopeAudit, before: quantitySnap.exists ? publicQuantity(quantityRef.id, quantitySnap.data() || {}) : null, after: publicQuantity(quantityRef.id, next), createdAt: FieldValue.serverTimestamp(), createdAtText: nowText });
        result = { quantity: publicQuantity(quantityRef.id, next), idempotent: false };
      });
      if (repairSummary) {
        try {
          await createActivitySummaryRepository({db, planRef, brandId:request.brandId, planId:request.planId}).rebuild(summary.scope);
        } catch (_) { /* Keep the saved report and use detail until repair succeeds. */ }
      }
      return res.status(200).json({ ok: true, ...result });
    } catch (error) {
      const status = error instanceof ActivityQuantityError ? error.status : 500;
      return res.status(status).json({ ok: false, code: error?.code || "activity_quantity_failed", ...(error?.current ? { currentQuantity: error.current } : {}) });
    }
  });
  return { manageActivityQuantity };
}

module.exports = { ACTIVITY_QUANTITY_SCHEMA_VERSION, ActivityQuantityError, parsePayload, parseReadRequest, quantityRecordId, personalQuantityRecordId, assertPublishedEligibility, createActivityQuantityAuthorityFunctions };
