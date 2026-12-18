"use strict";

const crypto = require("crypto");
const { onRequest } = require("firebase-functions/v2/https");
const { FieldValue } = require("firebase-admin/firestore");
const {
  getBrandCollection,
  getBrandSettingDoc,
  requireFirebaseRequestAuth,
  verifyTrustedApplicationActor,
  verifyPersonalActivityActor,
} = require("./deviceApproval");
const { validateApplicationClaims } = require("./accountAuthority");
const { createActivitySalesAuthorityPolicy } = require("./activitySalesAuthority");
const { normalizeStoreLifecycleCore, detectStoreBrandFromName, resolveRequestedBrandId, getLifecycleEligibleStoreEntries } = require("./storeLifecycle");
const { resolveActivityViewScope } = require("./activityViewScope");
const { canOperateWholePlan } = require("./activityOperationPolicy");
const { inspectActivityCompleteness } = require("./activityCompleteness");
const { updateParticipation } = require("./activityParticipationPolicy");
const { recoverParticipation } = require("./activityParticipationRecovery");
const { taipeiReportDate } = require("./dailyReportStoreScopeAuthority");
const { createRevisionRequest, approveRevisionRequest } = require("./activityClosePolicy");

const PLAN_SCHEMA_VERSION = "activity-plan-v1";
// Published plans remain repairable only within the Activity Permissions
// matrix.  A plan with no activity-sales records may be corrected in full;
// once records exist, narrow audited operations protect that history.
const COMMANDS = Object.freeze({ create_draft: "create", read_draft: "view", edit_draft: "edit", list_drafts: "view", publish: "publish", amend_published: "edit", amend_published_targets: "changeTarget", amend_manager_stores: "changeStores", amend_published_stores: "changeStores", rename_published: "edit", extend_published: "extend", archive_published: "terminate", close_published: "close", read_close_context: "view", confirm_participation_history: "edit", propose_close_revision: "edit", approve_close_revision: "approveCloseRevision" });
const MANAGER_ACTIONS = new Set(["view", "changeTarget", "changeStores"]);
const ROLES = new Set(["director", "trainer", "manager", "store", "therapist"]);
const BRANDS = new Set(["cyj", "anniu", "yibo"]);

class PlanError extends Error {
  constructor(code, message, status = 400, currentPlan = null) {
    super(message); this.code = code; this.status = status; this.currentPlan = currentPlan;
  }
}

const text = (value, max = 500) => String(value ?? "").trim().slice(0, max);
const canonicalBrand = (value) => { const brand = text(value, 20).toLowerCase(); return BRANDS.has(brand) ? brand : ""; };
const hash = (value) => crypto.createHash("sha256").update(JSON.stringify(value)).digest("hex");
const isIsoDate = (value) => {
  if (typeof value !== "string" || !/^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
};
const isoNow = () => new Date().toISOString();
const nextBusinessCalendarDay = (day) => { const d=new Date(`${day}T00:00:00Z`); d.setUTCDate(d.getUTCDate()+1); return d.toISOString().slice(0,10); };

function planCollection(db, brandId) {
  return brandId === "cyj"
    ? db.collection("artifacts/default-app-id/public/data/activity_sales/v1/plans")
    : db.collection("brands").doc(brandId).collection("activity_sales").doc("v1").collection("plans");
}

function publicPlan(id, raw = {}) {
  return {
    id, brandId: raw.brandId, name: raw.name, ...(raw.content !== undefined ? { content: raw.content } : {}), startDate: raw.startDate,
    endDate: raw.endDate, fixedUnitPrice: raw.fixedUnitPrice, applicableStoreIds: raw.applicableStoreIds || [],
    ...(Array.isArray(raw.participationPeriods) ? { participationPeriods: raw.participationPeriods } : {}),
    targetGroupsByStoreId: raw.targetGroupsByStoreId || {}, status: raw.status, revision: raw.revision, ...(Number.isInteger(raw.closeRevision) ? { closeRevision: raw.closeRevision } : {}),
    updatedAt: raw.updatedAtText || "", createdAt: raw.createdAtText || "", archivedAt: raw.archivedAtText || "",
  };
}

function parseExpectedRevision(value) {
  const revision = Number(value);
  if (!Number.isInteger(revision) || revision < 1) throw new PlanError("revision_invalid", "資料版本無效，請重新載入後再儲存。");
  return revision;
}

function normalizeDraft(raw = {}, validStoreIds = new Set(), { requireCreateId = false, brandId = "" } = {}) {
  if (["schemaVersion", "brandId", "status", "revision", "createdBy", "updatedBy", "createdAt", "updatedAt", "publishedBy", "publishedAt", "publishedAtText", "archivedBy", "archivedAt", "archivedAtText"].some((field) => Object.prototype.hasOwnProperty.call(raw || {}, field))) {
    throw new PlanError("client_metadata_not_allowed", "活動資料包含不允許的系統欄位。");
  }
  const name = text(raw.name, 120);
  const startDate = text(raw.startDate, 10); const endDate = text(raw.endDate, 10);
  // Empty/nullable/coerced values must not silently become a valid zero price.
  const rawPrice = raw.fixedUnitPrice;
  const priceProvided = (typeof rawPrice === "number" || typeof rawPrice === "string")
    && String(rawPrice).trim() !== "";
  const price = priceProvided ? Number(rawPrice) : Number.NaN;
  const stores = Array.isArray(raw.applicableStoreIds) ? [...new Set(raw.applicableStoreIds.map((id) => normalizeStoreLifecycleCore(id)).filter(Boolean))].sort() : [];
  const rawTargets = raw.targetGroupsByStoreId && typeof raw.targetGroupsByStoreId === "object" && !Array.isArray(raw.targetGroupsByStoreId) ? raw.targetGroupsByStoreId : null;
  const createRequestId = text(raw.createRequestId, 120);
  if (!name || !isIsoDate(startDate) || !isIsoDate(endDate) || startDate > endDate) throw new PlanError("draft_invalid", "活動資料不完整或日期範圍無效。");
  if (!Number.isFinite(price) || price < 0) throw new PlanError("fixed_price_invalid", "統一固定售價不得為空白，且必須為非負數。");
  if (brandId && [...(Array.isArray(raw.applicableStoreIds) ? raw.applicableStoreIds : []), ...Object.keys(rawTargets || {})]
    .some((id) => detectStoreBrandFromName(id) && detectStoreBrandFromName(id) !== brandId)) {
    throw new PlanError("store_brand_mismatch", "適用門市與目前品牌不一致。");
  }
  if (!stores.length || stores.some((id) => !validStoreIds.has(id))) throw new PlanError("store_scope_denied", "適用門市不在目前可用範圍內。");
  const targetKeys = Object.keys(rawTargets || {});
  const normalizedTargetKeys = targetKeys.map(normalizeStoreLifecycleCore);
  if (!rawTargets || targetKeys.some((id) => !stores.includes(normalizeStoreLifecycleCore(id)))
      || new Set(normalizedTargetKeys).size !== normalizedTargetKeys.length) {
    throw new PlanError("target_store_invalid", "門市目標資料無效或門市識別重複。");
  }
  const targetGroupsByStoreId = {};
  stores.forEach((storeId) => {
    const matchingKey = Object.keys(rawTargets).find((key) => normalizeStoreLifecycleCore(key) === storeId);
    if (!matchingKey) throw new PlanError("target_missing", "每間適用門市都必須設定組數目標。");
    const target = rawTargets[matchingKey];
    if (!Number.isSafeInteger(target) || target < 0) throw new PlanError("target_invalid", "門市組數目標必須是非負安全整數。");
    targetGroupsByStoreId[storeId] = target;
  });
  if (requireCreateId && !/^[A-Za-z0-9_-]{12,120}$/.test(createRequestId)) throw new PlanError("create_request_invalid", "建立識別無效，請重新操作。");
  return { name, startDate, endDate, fixedUnitPrice: price, applicableStoreIds: stores, targetGroupsByStoreId, ...(requireCreateId ? { createRequestId } : {}) };
}

function normalizePublishedTargets(rawTargets, applicableStoreIds = []) {
  if (!rawTargets || typeof rawTargets !== "object" || Array.isArray(rawTargets)) {
    throw new PlanError("target_store_invalid", "門市目標資料無效。");
  }
  const stores = [...new Set((Array.isArray(applicableStoreIds) ? applicableStoreIds : [])
    .map(normalizeStoreLifecycleCore).filter(Boolean))].sort();
  const targetKeys = Object.keys(rawTargets);
  const normalizedKeys = targetKeys.map(normalizeStoreLifecycleCore);
  if (!stores.length || normalizedKeys.length !== stores.length || new Set(normalizedKeys).size !== normalizedKeys.length
    || normalizedKeys.some((storeId) => !stores.includes(storeId))) {
    throw new PlanError("target_store_invalid", "門市目標必須完整且只包含原活動適用門市。");
  }
  const targets = {};
  stores.forEach((storeId) => {
    const key = targetKeys.find((candidate) => normalizeStoreLifecycleCore(candidate) === storeId);
    const target = rawTargets[key];
    if (!Number.isSafeInteger(target) || target < 0) throw new PlanError("target_invalid", "門市組數目標必須是非負安全整數。");
    targets[storeId] = target;
  });
  return targets;
}

// The verified credential is returned by the backend Trusted Device + password authority.
// Never accept directorLevel from request body or infer it from the generic director role.
function resolveVerifiedActivityGrants(permissions = {}, roleId = "", verified = {}) {
  const actionsByRole = permissions?.activitySalesActionsByRole || {};
  const roleActions = Array.isArray(actionsByRole?.[roleId]) ? actionsByRole[roleId] : [];
  if (roleId !== "director") return roleActions;
  const credential = verified?.credential || {};
  const level = credential.isMasterCredential === true ? "super_admin" : String(credential.directorLevel || "").trim();
  if (level !== "super_admin" && !["operation_admin", "finance_admin", "viewer"].includes(level)) {
    throw new PlanError("director_level_unverified", "目前無法確認主管層級權限。", 403);
  }
  return roleActions;
}

async function resolveContext({ req, admin, db, action, requireAuth = requireFirebaseRequestAuth, verifyTrusted = verifyTrustedApplicationActor, validateClaims = validateApplicationClaims, brandCollection = getBrandCollection, brandSetting = getBrandSettingDoc, resolveStoreEntries = getLifecycleEligibleStoreEntries }) {
  const requestAuth = await requireAuth(req, admin);
  if (!requestAuth?.ok || requestAuth?.decoded?.drcyjIdentity !== true) throw new PlanError("auth_required", "登入狀態已失效，請重新登入。", 401);
  const body = req.body || {}; const claimedBrand = canonicalBrand(requestAuth.decoded.brandId);
  const actor = body.actor && typeof body.actor === "object" ? body.actor : {};
  const roleId = text(actor.roleId, 32).toLowerCase(); const accountId = text(actor.accountId, 160);
  if (!claimedBrand || text(body.brandId, 20).toLowerCase() !== claimedBrand || !ROLES.has(roleId)) throw new PlanError("identity_invalid", "身份或品牌驗證失敗。", 403);
  const claims = validateClaims(requestAuth, { brandId: claimedBrand, roleId, accountId });
  if (!claims?.ok || claims.mode !== "application_identity") throw new PlanError("identity_invalid", "身份驗證失敗。", 403);
  const verifier = roleId === "therapist" && verifyTrusted === verifyTrustedApplicationActor ? verifyPersonalActivityActor : verifyTrusted;
  const verified = await verifier({ db, brandId: claimedBrand, actor, allowedRoles: [...ROLES] });
  if (!verified?.ok || text(verified.actorAccountId, 160) !== accountId || text(verified.actorRole, 32) !== roleId) throw new PlanError("trusted_device_required", "目前裝置或帳號驗證未通過。", 403);
  const permissionsRef = brandSetting(db, claimedBrand, "permissions");
  const [permissionSnap, lifecycleSnap] = await Promise.all([
    permissionsRef.get(),
    brandCollection(db, claimedBrand, "store_lifecycle").doc("master").get(),
  ]);
  const permissions = permissionSnap.exists ? permissionSnap.data() : {};
  const grants = resolveVerifiedActivityGrants(permissions, roleId, verified);
  // Resolve every role from server-owned page settings and store assignment.
  // Read again in transactions so revoked access cannot authorize a stale write.
  const readScope = async (reader = null, extraActions = []) => {
    const freshSnap = reader ? await reader.get(permissionsRef) : permissionSnap;
    const fresh = freshSnap.exists ? freshSnap.data() || {} : {};
    const freshGrants = resolveVerifiedActivityGrants(fresh, roleId, verified);
    if ((action !== "view" && !freshGrants.includes(action)) || extraActions.some((required) => !freshGrants.includes(required))) throw new PlanError("action_permission_denied", "目前帳號未開放此活動功能。", 403);
    try { return await resolveActivityViewScope({ db, brandId: claimedBrand, roleId, accountId, verified, permissions: fresh, brandSetting, brandCollection, reader, includeDelegations: action === "view" }); }
    catch (error) { throw new PlanError(error.message === "action_permission_denied" ? "action_permission_denied" : "store_scope_unavailable", "無法確認活動查看權限或門市範圍。", 403); }
  };
  const viewScope = await readScope();
  if (action === "view" && !grants.includes("view")) grants.push("view");
  if (!grants.includes(action)) throw new PlanError("action_permission_denied", "目前帳號未開放此活動功能。", 403);
  const managerScope = viewScope === null ? null : { stores: viewScope, readScope };
  if (!lifecycleSnap.exists) throw new PlanError("store_scope_unavailable", "目前無法確認適用門市範圍。", 409);
  const lifecycle = lifecycleSnap.data() || {};
  if (lifecycle.brandId && resolveRequestedBrandId(lifecycle.brandId) !== claimedBrand) {
    throw new PlanError("store_brand_mismatch", "門市生命週期品牌與目前品牌不一致。", 409);
  }
  if (String(lifecycle.datasetStatus || "") !== "READY") {
    throw new PlanError("store_scope_unavailable", "門市生命週期尚未確認為 READY，無法設定活動適用門市。", 409);
  }
  // List needs an explicit selection month. Missing dates must not appear as
  // a successful response with zero eligible stores.
  if (body.action === "list_drafts" && !isIsoDate(text(body.startDate, 10))) {
    throw new PlanError("eligibility_date_invalid", "請先選擇有效的活動開始日期。", 400);
  }
  const eligible = resolveStoreEntries(lifecycle, text(body.draft?.startDate || body.startDate, 10).slice(0, 7), { brandId: claimedBrand, requireReady: true });
  const storeIds = new Set(eligible.map((entry) => normalizeStoreLifecycleCore(entry.storeKey || entry.coreStoreName))
    .filter((id) => id && (!managerScope || managerScope.stores.has(id)) && (!viewScope || viewScope.has(id))));
  const policy = createActivitySalesAuthorityPolicy({ getVerifiedContext: async () => ({
    authenticated: true, identity: { applicationIdentityValid: true, identityVersion: "application-identity-v1", uid: requestAuth.uid, accountId, brandId: claimedBrand, roleId },
    trustedDevice: { verified: true }, account: { active: true }, brandScope: [claimedBrand], storeScope: { storeIds: [...storeIds] }, allowedRoleIds: [roleId], allowedActions: grants,
  }) });
  const check = await policy.authorize({ request: req, action, scope: { brandId: claimedBrand } });
  if (!check.ok) throw new PlanError(check.code, "活動權限驗證失敗。", 403);
  return { brandId: claimedBrand, actor: { accountId, roleId, name: verified.actorName }, grants, storeIds, eligibleStores: [...storeIds].sort(), lifecycle, resolveStoreEntries, managerScope, viewScope, readScope, highestManager: roleId === "director" && (verified.credential?.isMasterCredential === true || verified.credential?.directorLevel === "super_admin") };
}

function scopedPlan(id, raw, stores) {
  const plan = publicPlan(id, raw);
  if (!stores) return plan;
  const applicableStoreIds = plan.applicableStoreIds.filter((storeId) => stores.has(storeId));
  if (!applicableStoreIds.length || (plan.status !== "published" && !canOperateWholePlan(stores, plan.applicableStoreIds))) return null;
  const targetGroupsByStoreId = Object.fromEntries(Object.entries(plan.targetGroupsByStoreId)
    .filter(([storeId]) => stores.has(storeId)));
  return { ...plan, applicableStoreIds, targetGroupsByStoreId, ...(plan.participationPeriods ? {participationPeriods:plan.participationPeriods.filter((period)=>stores.has(period.storeId))} : {}) };
}

async function hasActivitySales(transaction, ref) {
  const [storeSales, personalSales] = await Promise.all([
    transaction.get(ref.collection("quantities").limit(1)),
    transaction.get(ref.collection("personal_quantities").limit(1)),
  ]);
  return [storeSales, personalSales].some((snap) => Array.isArray(snap.docs) && snap.docs.length > 0);
}

function requiresGrant(context, grant, message) {
  if (!context.grants.includes(grant)) throw new PlanError("action_permission_denied", message, 403);
}

function createActivityPlanAuthorityFunctions({ admin, db, onRequest: onRequestImpl = onRequest, requireFirebaseRequestAuth: authImpl = requireFirebaseRequestAuth, verifyTrustedApplicationActor: trustedImpl = verifyTrustedApplicationActor, validateApplicationClaims: claimsImpl = validateApplicationClaims, getBrandCollection: collectionImpl = getBrandCollection, getBrandSettingDoc: settingImpl = getBrandSettingDoc, resolveStores = getLifecycleEligibleStoreEntries, clock = () => new Date() } = {}) {
  // Dependency overrides are only for local unit fixtures; production uses the imports above.
  const resolve = (args) => resolveContext({ ...args, admin, db, requireAuth: authImpl, verifyTrusted: trustedImpl, validateClaims: claimsImpl, brandCollection: collectionImpl, brandSetting: settingImpl, resolveStoreEntries: resolveStores });
  const manageActivityPlan = onRequestImpl({ cors: true, timeoutSeconds: 20, memory: "256MiB" }, async (req, res) => {
    if (req.method !== "POST") return res.status(405).json({ ok: false, code: "method_not_allowed", message: "method_not_allowed" });
    const body = req.body || {}; const action = COMMANDS[text(body.action, 40)];
    if (!action) return res.status(400).json({ ok: false, code: "unsupported_action", message: "不支援的活動操作。" });
    try {
      const context = await resolve({ req, action }); const plans = planCollection(db, context.brandId);
      if (body.action === "list_drafts") {
        const months = body.months === undefined ? [text(body.startDate, 10).slice(0, 7)] : body.months;
        if (!Array.isArray(months) || !months.length || months.length > 3 || months.some((month) => typeof month !== "string" || !/^\d{4}-(0[1-9]|1[0-2])$/.test(month))) {
          throw new PlanError("plan_month_invalid", "請選擇有效的活動月份。", 400);
        }
        const readMonth = async (month) => {
          const [year, number] = month.split("-").map(Number);
          const lastDay = new Date(Date.UTC(year, number, 0)).getUTCDate();
          const first = `${month}-01`, last = `${month}-${String(lastDay).padStart(2, "0")}`;
          const rows = []; let cursor = null;
          do {
            let query = plans.where("startDate", "<=", last).where("endDate", ">=", first)
              .orderBy("startDate").orderBy("endDate").limit(100);
            if (cursor) query = query.startAfter(cursor);
            const page = await query.get(); rows.push(...page.docs);
            if (rows.length > 5000) throw new PlanError("plan_list_too_broad", "此月份活動資料過多，請聯絡管理者處理。", 409);
            cursor = page.docs.length === 100 ? page.docs[page.docs.length - 1] : null;
          } while (cursor);
          return rows;
        };
        const pages = await Promise.all([...new Set(months)].map(readMonth));
        const rows = [...new Map(pages.flat().map((row) => [row.id, row])).values()];
        const visible = rows.map((row) => {
          const data = row.data() || {};
          if (data.brandId !== context.brandId) return null;
          return scopedPlan(row.id, data, context.viewScope);
        }).filter(Boolean).sort((a, b) => String(b.updatedAtText || "").localeCompare(String(a.updatedAtText || "")) || String(a.id).localeCompare(String(b.id)));
        return res.status(200).json({ ok: true, plans: visible, eligibleStoreIds: context.eligibleStores });
      }
      const planId = text(body.planId, 120);
      if (body.action === "read_close_context") {
        if (!planId) throw new PlanError("plan_missing", "找不到活動方案。", 404);
        const ref=plans.doc(planId); const snap=await ref.get();
        if (!snap.exists || snap.data()?.brandId!==context.brandId) throw new PlanError("plan_missing", "找不到活動方案。", 404);
        const plan=snap.data()||{};
        const scopeStores=[...new Set([...(plan.applicableStoreIds||[]),...(Array.isArray(plan.participationPeriods)?plan.participationPeriods.map((period)=>period.storeId):[])])];
        if (!canOperateWholePlan(context.viewScope,scopeStores)) throw new PlanError("store_scope_denied", "此活動包含非本人負責門市，無法查看結案內容。",403);
        if(plan.status!=="closed" || !Number.isInteger(plan.closeRevision)) throw new PlanError("close_revision_unavailable", "目前活動尚未結案。",409);
        const [closed,pending]=await Promise.all([ref.collection("closures").doc(`v${plan.closeRevision}`).get(),ref.collection("close_revision_requests").where("status","==","pending").limit(51).get()]);
        if(!closed.exists || !closed.data()?.snapshot) throw new PlanError("close_revision_unavailable", "找不到結案資料。",409);
        if((pending.docs||[]).length>50)throw new PlanError("close_revision_query_too_broad", "待核准修訂筆數過多。",409);
        const requests=(pending.docs||[]).map((row)=>({id:row.id,correction:row.data()?.correction,createdAt:row.data()?.createdAtText||""}));
        return res.status(200).json({ok:true,closeRevision:plan.closeRevision,snapshot:closed.data().snapshot,requests});
      }
      if (body.action === "read_draft") {
        if (!planId) throw new PlanError("plan_missing", "找不到活動方案。");
        const snap = await plans.doc(planId).get();
        if (!snap.exists || snap.data()?.brandId !== context.brandId) throw new PlanError("plan_missing", "找不到活動方案。", 404);
        const plan = scopedPlan(snap.id, snap.data(), context.viewScope);
        if (!plan) throw new PlanError("plan_missing", "找不到活動方案。", 404);
        const [quantitySnap, personalSnap] = await Promise.all([
          plans.doc(planId).collection("quantities").limit(1).get(),
          plans.doc(planId).collection("personal_quantities").limit(1).get(),
        ]);
        return res.status(200).json({ ok: true, plan: { ...plan, hasActivitySales: quantitySnap.docs.length > 0 || personalSnap.docs.length > 0 }, eligibleStoreIds: context.eligibleStores });
      }
      if (body.action === "create_draft") {
        const draft = normalizeDraft(body.draft, context.storeIds, { requireCreateId: true, brandId: context.brandId }); const payloadHash = hash(draft);
        const generatedId = `plan_${hash([context.brandId, context.actor.accountId, draft.createRequestId]).slice(0, 40)}`; const ref = plans.doc(generatedId); let result;
        await db.runTransaction(async (transaction) => {
          const current = await transaction.get(ref);
          const scope = await context.readScope(transaction);
          if (!canOperateWholePlan(scope, draft.applicableStoreIds)) throw new PlanError("store_scope_denied", "只能建立本人負責門市的活動。", 403);
          if (current.exists) {
            const data = current.data() || {};
            if (data.createPayloadHash !== payloadHash || data.createdBy?.accountId !== context.actor.accountId) throw new PlanError("idempotency_conflict", "此建立操作與既有資料不一致。", 409);
            result = { plan: publicPlan(ref.id, data), idempotent: true }; return;
          }
          const now = isoNow(); const plan = { ...draft, schemaVersion: PLAN_SCHEMA_VERSION, brandId: context.brandId, status: "draft", revision: 1, createPayloadHash: payloadHash, createdBy: context.actor, updatedBy: context.actor, createdAt: FieldValue.serverTimestamp(), updatedAt: FieldValue.serverTimestamp(), createdAtText: now, updatedAtText: now };
          transaction.create(ref, plan); transaction.create(ref.collection("audit").doc(), { action: "create_draft", brandId: context.brandId, planId: ref.id, actor: context.actor, revision: 1, after: publicPlan(ref.id, plan), createdAt: FieldValue.serverTimestamp(), createdAtText: now }); result = { plan: publicPlan(ref.id, plan), idempotent: false };
        });
        return res.status(200).json({ ok: true, ...result });
      }
      if (!planId) throw new PlanError("plan_missing", "找不到活動方案。");
      const expectedRevision = parseExpectedRevision(body.expectedRevision); const ref = plans.doc(planId); let result;
      if (body.action === "confirm_participation_history") {
        if (!context.highestManager) throw new PlanError("action_permission_denied", "只有最高管理者可以確認舊活動參加紀錄。",403);
        const pairs=Array.isArray(body.confirmedTestPairs)?body.confirmedTestPairs:[];
        if(pairs.length>10 || pairs.some((pair)=>!pair || typeof pair.storeId!=="string" || !pair.storeId.trim() || !Number.isInteger(pair.addRevision) || !Number.isInteger(pair.removeRevision)) || (pairs.length && !text(body.confirmationReason,500))) throw new PlanError("participation_confirmation_invalid", "請確認測試紀錄與原因。",400);
        await db.runTransaction(async(transaction)=>{
          const current=await transaction.get(ref); const scope=await context.readScope(transaction);
          if(!current.exists || current.data()?.brandId!==context.brandId)throw new PlanError("plan_missing", "找不到活動方案。",404);
          const before=current.data()||{};
          if(!canOperateWholePlan(scope,before.applicableStoreIds))throw new PlanError("store_scope_denied", "無法確認活動門市範圍。",403);
          if(before.status!=="published" || Array.isArray(before.participationPeriods))throw new PlanError("participation_history_not_needed", "此活動已有參加期間或無法確認。",409);
          if(Number(before.revision)!==expectedRevision)throw new PlanError("revision_conflict", "活動已變更，請重新載入。",409);
          const history=await transaction.get(ref.collection("audit").limit(1001));
          if(history.docs.length>1000)throw new PlanError("participation_audit_too_large", "歷史紀錄過多，無法自動確認。",409);
          const checked=[];
          for(const pair of pairs){
            const storeId=normalizeStoreLifecycleCore(pair.storeId);
            const [storeSales,personalSales]=await Promise.all([transaction.get(ref.collection("quantities").where("storeId","==",storeId).limit(1)),transaction.get(ref.collection("personal_quantities").where("storeId","==",storeId).limit(1))]);
            if(!storeSales.empty || !personalSales.empty)throw new PlanError("participation_confirmation_has_sales", "此門市已有活動銷售紀錄，不能視為未參加。",409);
            checked.push({storeId,addRevision:pair.addRevision,removeRevision:pair.removeRevision,noSalesVerified:true,confirmedBy:context.actor.accountId,confirmedAt:isoNow()});
          }
          let periods;try { periods=recoverParticipation({plan:before,audits:history.docs.map((doc)=>doc.data()),confirmedNonParticipation:checked}); }
          catch(error){throw new PlanError(error.message || "participation_audit_incomplete", "歷史紀錄無法可靠還原，請先確認門市生效日期。",409);}
          const now=isoNow();const next={participationPeriods:periods,participationStoreIds:[...new Set(periods.map((item)=>item.storeId))].sort(),revision:expectedRevision+1,updatedBy:context.actor,updatedAt:FieldValue.serverTimestamp(),updatedAtText:now};
          transaction.update(ref,next);
          transaction.create(ref.collection("audit").doc(),{action:"confirm_participation_history",brandId:context.brandId,planId:ref.id,actor:context.actor,revision:next.revision,confirmedTestPairs:checked,confirmationReason:text(body.confirmationReason,500),before:publicPlan(ref.id,before),after:publicPlan(ref.id,{...before,...next}),createdAt:FieldValue.serverTimestamp(),createdAtText:now});
          result=publicPlan(ref.id,{...before,...next});
        });
        return res.status(200).json({ok:true,plan:result});
      }
      if (body.action === "close_published") {
        await db.runTransaction(async (transaction) => {
          const current = await transaction.get(ref);
          const lifecycleSnap = await transaction.get(collectionImpl(db, context.brandId, "store_lifecycle").doc("master"));
          const scope = await context.readScope(transaction);
          if (!current.exists || current.data()?.brandId !== context.brandId) throw new PlanError("plan_missing", "找不到活動方案。", 404);
          const before = current.data() || {};
          if (!canOperateWholePlan(scope, [...new Set([...(before.applicableStoreIds || []), ...(Array.isArray(before.participationPeriods) ? before.participationPeriods.map((period) => period.storeId) : [])])])) throw new PlanError("store_scope_denied", "此活動包含非本人負責門市，無法結案。", 403);
          if (before.status !== "published") throw new PlanError("plan_not_published", "只有已發佈活動可以結案。", 409);
          if (Number(before.revision) !== expectedRevision) throw new PlanError("revision_conflict", "活動已變更，請重新載入。", 409);
          const today = new Intl.DateTimeFormat("en-CA", {timeZone:"Asia/Taipei", year:"numeric", month:"2-digit", day:"2-digit"}).format(new Date());
          if (!isIsoDate(before.endDate) || before.endDate >= today) throw new PlanError("close_before_end", "活動結束後才能結案。", 409);
          if (!lifecycleSnap.exists) throw new PlanError("completeness_source_unavailable", "無法確認門市回報資格。", 409);
          const quantities = await transaction.get(ref.collection("quantities").limit(10001));
          if (quantities.docs.length > 10000) throw new PlanError("completeness_too_large", "活動回報筆數過多，暫無法結案。", 409);
          let report;
          try { report = inspectActivityCompleteness({plan:{...before,id:ref.id},lifecycle:lifecycleSnap.data(),quantities:quantities.docs.map((row)=>row.data())}); }
          catch (error) { throw new PlanError(error.message || "completeness_source_unavailable", "無法確認參加期間或活動回報，請先檢查資料。", 409); }
          if (!report.complete) throw new PlanError("closure_reports_incomplete", `仍有 ${report.missingKeys.length} 筆門市日報未完成。`, 409);
          const now=isoNow(); const next={status:"closed",closeRevision:1,revision:expectedRevision+1,closedBy:context.actor,closedAt:FieldValue.serverTimestamp(),closedAtText:now,updatedBy:context.actor,updatedAt:FieldValue.serverTimestamp(),updatedAtText:now};
          transaction.create(ref.collection("closures").doc("v1"), {schemaVersion:"activity-close-v1",brandId:context.brandId,planId:ref.id,revision:1,activityRevision:next.revision,snapshot:report.snapshot,expectedCount:report.expectedCount,createdBy:context.actor,createdAt:FieldValue.serverTimestamp(),createdAtText:now});
          transaction.update(ref,next);
          transaction.create(ref.collection("audit").doc(),{action:"close_published",brandId:context.brandId,planId:ref.id,actor:context.actor,revision:next.revision,before:publicPlan(ref.id,before),after:publicPlan(ref.id,{...before,...next}),createdAt:FieldValue.serverTimestamp(),createdAtText:now});
          result=publicPlan(ref.id,{...before,...next});
        });
        return res.status(200).json({ok:true,plan:result});
      }
      if (["propose_close_revision", "approve_close_revision"].includes(body.action)) {
        const requestId=text(body.requestId,120);
        if (!/^[A-Za-z0-9_-]{12,120}$/.test(requestId)) throw new PlanError("close_revision_request_invalid", "修訂識別無效，請重新操作。",400);
        await db.runTransaction(async (transaction) => {
          const current=await transaction.get(ref);
          const scope=await context.readScope(transaction);
          if (!current.exists || current.data()?.brandId!==context.brandId) throw new PlanError("plan_missing", "找不到活動方案。",404);
          const before=current.data()||{};
          if (!canOperateWholePlan(scope,[...new Set([...(before.applicableStoreIds || []), ...(Array.isArray(before.participationPeriods) ? before.participationPeriods.map((period) => period.storeId) : [])])])) throw new PlanError("store_scope_denied", "此活動包含非本人負責門市，無法修訂。",403);
          if (before.status!=="closed" || !Number.isInteger(before.closeRevision) || before.closeRevision<1) throw new PlanError("close_revision_unavailable", "目前活動沒有可修訂的結案資料。",409);
          if (Number(before.revision)!==expectedRevision) throw new PlanError("revision_conflict", "活動已變更，請重新載入。",409);
          const closeRef=ref.collection("closures").doc(`v${before.closeRevision}`);
          const requestRef=ref.collection("close_revision_requests").doc(requestId);
          const [closeSnap,requestSnap]=await Promise.all([transaction.get(closeRef),transaction.get(requestRef)]);
          if (!closeSnap.exists) throw new PlanError("close_revision_unavailable", "找不到原始結案紀錄。",409);
          const snapshot=closeSnap.data()?.snapshot;
          const now=isoNow();
          if (body.action==="propose_close_revision") {
            if(requestSnap.exists) throw new PlanError("close_revision_request_exists", "此修訂申請已存在。",409);
            const correction={key:text(body.correction?.key,240),quantity:body.correction?.quantity,reason:text(body.correction?.reason,500)};
            let proposed;try {proposed=createRevisionRequest({snapshot,correction,requester:context.actor,baseRevision:before.closeRevision});} catch(error){throw new PlanError(error.message,"修訂資料無效，請確認回報日期與更正原因。",400);}
            transaction.create(requestRef,{...proposed,brandId:context.brandId,planId:ref.id,createdAt:FieldValue.serverTimestamp(),createdAtText:now});
            result={requestId,status:"pending"};
          } else {
            if(!requestSnap.exists) throw new PlanError("close_revision_request_missing", "找不到待核准修訂。",404);
            let approved;try {approved=approveRevisionRequest({snapshot,request:requestSnap.data(),currentRevision:before.closeRevision,approver:context.actor});} catch(error){throw new PlanError(error.message,"修訂已處理或資料已變更，請重新載入。",409);}
            const next={revision:expectedRevision+1,closeRevision:approved.approval.revision,updatedBy:context.actor,updatedAt:FieldValue.serverTimestamp(),updatedAtText:now};
            transaction.create(ref.collection("closures").doc(`v${next.closeRevision}`),{schemaVersion:"activity-close-v1",brandId:context.brandId,planId:ref.id,revision:next.closeRevision,previousRevision:before.closeRevision,snapshot:approved.snapshot,requestId,createdBy:context.actor,createdAt:FieldValue.serverTimestamp(),createdAtText:now});
            transaction.update(requestRef,{status:"approved",approvedBy:context.actor,approvedAt:FieldValue.serverTimestamp(),approvedAtText:now});
            transaction.update(ref,next);
            transaction.create(ref.collection("audit").doc(),{action:"approve_close_revision",brandId:context.brandId,planId:ref.id,actor:context.actor,revision:next.revision,requestId,reason:requestSnap.data().correction.reason,createdAt:FieldValue.serverTimestamp(),createdAtText:now});
            result={requestId,status:"approved",plan:publicPlan(ref.id,{...before,...next})};
          }
        });
        return res.status(200).json({ok:true,...result});
      }
      if (body.action === "publish") {
        if (["publishedBy", "publishedAt", "publishedAtText", "status", "revision", "scope"].some((field) => Object.prototype.hasOwnProperty.call(body, field))) {
          throw new PlanError("client_metadata_not_allowed", "活動資料包含不允許的系統欄位。");
        }
        await db.runTransaction(async (transaction) => {
          const current = await transaction.get(ref);
          if (!current.exists || current.data()?.brandId !== context.brandId) throw new PlanError("plan_missing", "找不到活動方案。", 404);
          const before = current.data() || {};
          const scope = await context.readScope(transaction);
          if (!canOperateWholePlan(scope, [...new Set([...(before.applicableStoreIds || []), ...(Array.isArray(before.participationPeriods) ? before.participationPeriods.map((period) => period.storeId) : [])])])) throw new PlanError("store_scope_denied", "此活動包含非本人負責門市，無法修改。", 403);
          if (before.status !== "draft") throw new PlanError("plan_not_draft", "這份活動方案目前無法發佈。", 409, publicPlan(ref.id, before));
          if (Number(before.revision) !== expectedRevision) throw new PlanError("revision_conflict", "資料已被其他管理者更新，請重新載入後再操作。", 409, publicPlan(ref.id, before));
          const eligible = context.resolveStoreEntries(context.lifecycle, String(before.startDate || "").slice(0, 7), { brandId: context.brandId, requireReady: true });
          const eligibleStoreIds = new Set(eligible.map((entry) => normalizeStoreLifecycleCore(entry.storeKey || entry.coreStoreName)).filter(Boolean));
          normalizeDraft({ name: before.name, startDate: before.startDate, endDate: before.endDate, fixedUnitPrice: before.fixedUnitPrice, applicableStoreIds: before.applicableStoreIds, targetGroupsByStoreId: before.targetGroupsByStoreId }, eligibleStoreIds, { brandId: context.brandId });
          const businessDay=taipeiReportDate(clock());
          const participationStart=businessDay>before.startDate ? nextBusinessCalendarDay(businessDay) : before.startDate;
          if (participationStart>before.endDate) throw new PlanError("publication_period_expired", "活動已超過可發布並回報的期間。",409);
          const participationPeriods=before.applicableStoreIds.map((storeId)=>({storeId,startDate:participationStart,endDate:null,targetGroups:before.targetGroupsByStoreId[storeId]}));
          const now = isoNow(); const next = { status: "published", participationPeriods, participationStoreIds:[...before.applicableStoreIds], revision: expectedRevision + 1, publishedBy: context.actor, publishedAt: FieldValue.serverTimestamp(), publishedAtText: now, updatedBy: context.actor, updatedAt: FieldValue.serverTimestamp(), updatedAtText: now };
          transaction.update(ref, next);
          transaction.create(ref.collection("audit").doc(), { action: "publish", brandId: context.brandId, planId: ref.id, actor: context.actor, revision: next.revision, before: publicPlan(ref.id, before), after: publicPlan(ref.id, { ...before, ...next }), createdAt: FieldValue.serverTimestamp(), createdAtText: now });
          result = publicPlan(ref.id, { ...before, ...next });
        });
        return res.status(200).json({ ok: true, plan: result });
      }
      if (["amend_published_targets", "amend_manager_stores", "amend_published_stores"].includes(body.action)) {
        const changingStores = body.action !== "amend_published_targets";
        if ((body.action === "amend_manager_stores" && !context.managerScope) || (body.action === "amend_published_stores" && context.managerScope)) throw new PlanError("action_permission_denied", "目前帳號無法執行此門市操作。", 403);
        await db.runTransaction(async (transaction) => {
          const current = await transaction.get(ref);
          if (!current.exists || current.data()?.brandId !== context.brandId) throw new PlanError("plan_missing", "找不到活動方案。", 404);
          const before = current.data() || {};
          const scope = await context.readScope(transaction);
          if (!canOperateWholePlan(scope, [...new Set([...(before.applicableStoreIds || []), ...(Array.isArray(before.participationPeriods) ? before.participationPeriods.map((period) => period.storeId) : [])])])) throw new PlanError("store_scope_denied", "此活動包含非本人負責門市，無法修改。", 403);
          const visible = scopedPlan(ref.id, before, scope);
          if (!visible) throw new PlanError("plan_missing", "找不到活動方案。", 404);
          if (before.status !== "published") throw new PlanError("plan_not_published", "只有已發佈活動可以修訂門市目標。", 409, publicPlan(ref.id, before));
          if (Number(before.revision) !== expectedRevision) throw new PlanError("revision_conflict", "資料已被其他管理者更新，請重新載入後再操作。", 409, visible);
          const targets = { ...before.targetGroupsByStoreId };
          let stores = before.applicableStoreIds;
          let participationPeriods = before.participationPeriods;
          let effectiveDate = "";
          if (changingStores) {
            const requested = body.applicableStoreIds;
            effectiveDate=text(body.effectiveDate,10);
            if (!isIsoDate(effectiveDate) || effectiveDate<=taipeiReportDate(clock()) || effectiveDate<before.startDate || effectiveDate>before.endDate) throw new PlanError("participation_effective_date_invalid", "請選擇活動期間內、明天起生效的日期。",400);
            if (!Array.isArray(before.participationPeriods)) throw new PlanError("participation_history_missing", "舊活動尚未確認門市參加期間，請先完成歷史資料確認。",409);
            const eligible = context.resolveStoreEntries(context.lifecycle, before.startDate.slice(0, 7), { brandId: context.brandId, requireReady: true });
            const eligibleIds = new Set(eligible.map((entry) => normalizeStoreLifecycleCore(entry.storeKey || entry.coreStoreName)));
            if (!Array.isArray(requested) || requested.some((id) => typeof id !== "string" || (scope && !scope.has(id)) || (!visible.applicableStoreIds.includes(id) && !eligibleIds.has(id)))) {
              throw new PlanError("store_scope_denied", "只能調整所屬且符合資格的門市。", 403);
            }
            stores = [...new Set([...(scope ? stores.filter((id) => !scope.has(id)) : []), ...requested])].sort();
            if (!stores.length) throw new PlanError("store_scope_denied", "活動至少需保留一間適用門市。");
            const removed = visible.applicableStoreIds.filter((id) => !stores.includes(id));
            for (const id of removed) {
              const [records, personalRecords] = await Promise.all([
                transaction.get(ref.collection("quantities").where("storeId", "==", id).limit(1)),
                transaction.get(ref.collection("personal_quantities").where("storeId", "==", id).limit(1)),
              ]);
              if (!records.empty || !personalRecords.empty) throw new PlanError("store_sales_exist", "有銷售紀錄的門市無法移除。", 409);
            }
            for (const id of visible.applicableStoreIds) if (!stores.includes(id)) delete targets[id];
            for (const id of requested) if (!Object.hasOwn(targets, id)) targets[id] = 0;
            try { participationPeriods=updateParticipation(before.participationPeriods,{add:stores.filter((id)=>!before.applicableStoreIds.includes(id)),remove:before.applicableStoreIds.filter((id)=>!stores.includes(id)),effectiveDate}).map((period)=>period.targetGroups === undefined && (Object.hasOwn(targets,period.storeId) || Object.hasOwn(before.targetGroupsByStoreId || {},period.storeId)) ? {...period,targetGroups:Object.hasOwn(targets,period.storeId) ? targets[period.storeId] : before.targetGroupsByStoreId[period.storeId]} : period); }
            catch (error) { throw new PlanError(error.message, "門市參加期間無法確認，請重新載入或檢查生效日期。",409); }
          } else {
            Object.assign(targets, normalizePublishedTargets(body.targetGroupsByStoreId, visible.applicableStoreIds));
            if (Array.isArray(participationPeriods)) participationPeriods=participationPeriods.map((period)=>period.endDate===null && Object.hasOwn(body.targetGroupsByStoreId,period.storeId) ? {...period,targetGroups:targets[period.storeId]} : period);
          }
          const now = isoNow(); const next = { targetGroupsByStoreId: targets, ...(Array.isArray(participationPeriods) ? { participationPeriods } : {}), ...(changingStores ? { applicableStoreIds: stores, participationStoreIds:[...new Set(participationPeriods.map((period)=>period.storeId))].sort() } : {}), revision: expectedRevision + 1, updatedBy: context.actor, updatedAt: FieldValue.serverTimestamp(), updatedAtText: now };
          transaction.update(ref, next);
          transaction.create(ref.collection("audit").doc(), { action: body.action, ...(changingStores ? { effectiveDate } : {}), brandId: context.brandId, planId: ref.id, actor: context.actor, revision: next.revision, before: publicPlan(ref.id, before), after: publicPlan(ref.id, { ...before, ...next }), createdAt: FieldValue.serverTimestamp(), createdAtText: now });
          result = scopedPlan(ref.id, { ...before, ...next }, scope);
        });
        return res.status(200).json({ ok: true, plan: result });
      }
      if (body.action === "amend_published") {
        const draft = normalizeDraft(body.draft, context.storeIds, { brandId: context.brandId });
        await db.runTransaction(async (transaction) => {
          const current = await transaction.get(ref);
          if (!current.exists || current.data()?.brandId !== context.brandId) throw new PlanError("plan_missing", "找不到活動方案。", 404);
          const before = current.data() || {};
          const scope = await context.readScope(transaction);
          if (!canOperateWholePlan(scope, [...new Set([...(before.applicableStoreIds || []), ...(Array.isArray(before.participationPeriods) ? before.participationPeriods.map((period) => period.storeId) : [])])])) throw new PlanError("store_scope_denied", "此活動包含非本人負責門市，無法修改。", 403);
          if (before.status !== "published") throw new PlanError("plan_not_published", "只有已發佈活動可以修正。", 409, publicPlan(ref.id, before));
          if (Number(before.revision) !== expectedRevision) throw new PlanError("revision_conflict", "資料已被其他管理者更新，請重新載入後再操作。", 409, publicPlan(ref.id, before));
          if (await hasActivitySales(transaction, ref)) throw new PlanError("activity_sales_exist", "已有活動銷售資料，不能直接覆寫活動內容；請使用名稱、目標或延長等個別修訂。", 409, publicPlan(ref.id, before));
          if (Array.isArray(before.participationPeriods) && (before.startDate !== draft.startDate || draft.endDate < before.endDate)) throw new PlanError("participation_dates_locked", "已有門市參加期間，無法直接變更開始日期或縮短活動期間。",409);
          if (hash([...(before.applicableStoreIds || [])].sort()) !== hash(draft.applicableStoreIds)) {
            throw new PlanError("use_store_revision", "請使用「儲存門市修訂」調整適用門市。", 409);
          }
          if (hash(before.targetGroupsByStoreId || {}) !== hash(draft.targetGroupsByStoreId)) requiresGrant(context, "changeTarget", "目前帳號未開放調整目標權限。");
          if (hash([...(before.applicableStoreIds || [])].sort()) !== hash(draft.applicableStoreIds)) requiresGrant(context, "changeStores", "目前帳號未開放調整店家權限。");
          if (before.startDate !== draft.startDate || before.endDate !== draft.endDate) requiresGrant(context, "extend", "目前帳號未開放調整活動期間權限。");
          const secondaryActions = [];
          if (hash(before.targetGroupsByStoreId || {}) !== hash(draft.targetGroupsByStoreId)) secondaryActions.push("changeTarget");
          if (before.startDate !== draft.startDate || before.endDate !== draft.endDate) secondaryActions.push("extend");
          await context.readScope(transaction, secondaryActions);
          const now = isoNow(); const next = { ...draft, revision: expectedRevision + 1, updatedBy: context.actor, updatedAt: FieldValue.serverTimestamp(), updatedAtText: now };
          transaction.update(ref, next);
          transaction.create(ref.collection("audit").doc(), { action: "amend_published", brandId: context.brandId, planId: ref.id, actor: context.actor, revision: next.revision, before: publicPlan(ref.id, before), after: publicPlan(ref.id, { ...before, ...next }), createdAt: FieldValue.serverTimestamp(), createdAtText: now });
          result = { ...publicPlan(ref.id, { ...before, ...next }), hasActivitySales: false };
        });
        return res.status(200).json({ ok: true, plan: result });
      }
      if (body.action === "rename_published") {
        const name = text(body.name, 120);
        if (!name) throw new PlanError("draft_invalid", "活動名稱不可空白。");
        await db.runTransaction(async (transaction) => {
          const current = await transaction.get(ref);
          if (!current.exists || current.data()?.brandId !== context.brandId) throw new PlanError("plan_missing", "找不到活動方案。", 404);
          const before = current.data() || {};
          const scope = await context.readScope(transaction);
          if (!canOperateWholePlan(scope, [...new Set([...(before.applicableStoreIds || []), ...(Array.isArray(before.participationPeriods) ? before.participationPeriods.map((period) => period.storeId) : [])])])) throw new PlanError("store_scope_denied", "此活動包含非本人負責門市，無法修改。", 403);
          if (before.status !== "published") throw new PlanError("plan_not_published", "只有已發佈活動可以更名。", 409);
          if (Number(before.revision) !== expectedRevision) throw new PlanError("revision_conflict", "資料已被其他管理者更新，請重新載入後再操作。", 409, publicPlan(ref.id, before));
          const salesExist = await hasActivitySales(transaction, ref);
          const now = isoNow(); const next = { name, revision: expectedRevision + 1, updatedBy: context.actor, updatedAt: FieldValue.serverTimestamp(), updatedAtText: now };
          transaction.update(ref, next); transaction.create(ref.collection("audit").doc(), { action: "rename_published", brandId: context.brandId, planId: ref.id, actor: context.actor, revision: next.revision, before: publicPlan(ref.id, before), after: publicPlan(ref.id, { ...before, ...next }), createdAt: FieldValue.serverTimestamp(), createdAtText: now }); result = { ...publicPlan(ref.id, { ...before, ...next }), hasActivitySales: salesExist };
        });
        return res.status(200).json({ ok: true, plan: result });
      }
      if (body.action === "extend_published") {
        const endDate = text(body.endDate, 10);
        if (!isIsoDate(endDate)) throw new PlanError("draft_invalid", "結束日期無效。");
        await db.runTransaction(async (transaction) => {
          const current = await transaction.get(ref);
          if (!current.exists || current.data()?.brandId !== context.brandId) throw new PlanError("plan_missing", "找不到活動方案。", 404);
          const before = current.data() || {};
          const scope = await context.readScope(transaction);
          if (!canOperateWholePlan(scope, [...new Set([...(before.applicableStoreIds || []), ...(Array.isArray(before.participationPeriods) ? before.participationPeriods.map((period) => period.storeId) : [])])])) throw new PlanError("store_scope_denied", "此活動包含非本人負責門市，無法修改。", 403);
          if (before.status !== "published") throw new PlanError("plan_not_published", "只有已發佈活動可以延長。", 409);
          if (Number(before.revision) !== expectedRevision) throw new PlanError("revision_conflict", "資料已被其他管理者更新，請重新載入後再操作。", 409, publicPlan(ref.id, before));
          if (endDate <= before.endDate) throw new PlanError("extension_invalid", "結束日期必須晚於目前活動結束日。", 400);
          const salesExist = await hasActivitySales(transaction, ref);
          const now = isoNow(); const next = { endDate, revision: expectedRevision + 1, updatedBy: context.actor, updatedAt: FieldValue.serverTimestamp(), updatedAtText: now };
          transaction.update(ref, next); transaction.create(ref.collection("audit").doc(), { action: "extend_published", brandId: context.brandId, planId: ref.id, actor: context.actor, revision: next.revision, before: publicPlan(ref.id, before), after: publicPlan(ref.id, { ...before, ...next }), createdAt: FieldValue.serverTimestamp(), createdAtText: now }); result = { ...publicPlan(ref.id, { ...before, ...next }), hasActivitySales: salesExist };
        });
        return res.status(200).json({ ok: true, plan: result });
      }
      if (body.action === "archive_published") {
        await db.runTransaction(async (transaction) => {
          const current = await transaction.get(ref);
          if (!current.exists || current.data()?.brandId !== context.brandId) throw new PlanError("plan_missing", "找不到活動方案。", 404);
          const before = current.data() || {};
          const scope = await context.readScope(transaction);
          if (!canOperateWholePlan(scope, [...new Set([...(before.applicableStoreIds || []), ...(Array.isArray(before.participationPeriods) ? before.participationPeriods.map((period) => period.storeId) : [])])])) throw new PlanError("store_scope_denied", "此活動包含非本人負責門市，無法修改。", 403);
          if (before.status !== "published") throw new PlanError("plan_not_published", "只有已發佈活動可以封存。", 409, publicPlan(ref.id, before));
          if (Number(before.revision) !== expectedRevision) throw new PlanError("revision_conflict", "資料已被其他管理者更新，請重新載入後再操作。", 409, publicPlan(ref.id, before));
          const now = isoNow(); const next = { status: "archived", revision: expectedRevision + 1, archivedBy: context.actor, archivedAt: FieldValue.serverTimestamp(), archivedAtText: now, updatedBy: context.actor, updatedAt: FieldValue.serverTimestamp(), updatedAtText: now };
          transaction.update(ref, next);
          transaction.create(ref.collection("audit").doc(), { action: "archive_published", brandId: context.brandId, planId: ref.id, actor: context.actor, revision: next.revision, before: publicPlan(ref.id, before), after: publicPlan(ref.id, { ...before, ...next }), createdAt: FieldValue.serverTimestamp(), createdAtText: now });
          result = publicPlan(ref.id, { ...before, ...next });
        });
        return res.status(200).json({ ok: true, plan: result });
      }
      const draft = normalizeDraft(body.draft, context.storeIds, { brandId: context.brandId });
      await db.runTransaction(async (transaction) => {
        const current = await transaction.get(ref);
        if (!current.exists || current.data()?.brandId !== context.brandId) throw new PlanError("plan_missing", "找不到活動方案。", 404);
        const before = current.data() || {};
        const scope = await context.readScope(transaction);
        if (!canOperateWholePlan(scope, [...new Set([...(before.applicableStoreIds || []), ...(Array.isArray(before.participationPeriods) ? before.participationPeriods.map((period) => period.storeId) : [])])])) throw new PlanError("store_scope_denied", "此活動包含非本人負責門市，無法修改。", 403);
        if (before.status !== "draft") throw new PlanError("plan_not_draft", "這份活動方案目前無法編輯。", 409);
        if (Number(before.revision) !== expectedRevision) throw new PlanError("revision_conflict", "資料已被其他管理者更新，請重新載入後再編輯。", 409, publicPlan(ref.id, before));
        const now = isoNow(); const next = { ...draft, revision: expectedRevision + 1, updatedBy: context.actor, updatedAt: FieldValue.serverTimestamp(), updatedAtText: now };
        transaction.update(ref, next); transaction.create(ref.collection("audit").doc(), { action: "edit_draft", brandId: context.brandId, planId: ref.id, actor: context.actor, revision: next.revision, before: publicPlan(ref.id, before), after: publicPlan(ref.id, { ...before, ...next }), createdAt: FieldValue.serverTimestamp(), createdAtText: now }); result = publicPlan(ref.id, { ...before, ...next });
      });
      return res.status(200).json({ ok: true, plan: result });
    } catch (error) {
      const status = error instanceof PlanError ? error.status : 500;
      return res.status(status).json({ ok: false, code: error?.code || "activity_plan_failed", message: error?.message || "活動方案操作失敗。", ...(error?.currentPlan ? { currentPlan: error.currentPlan } : {}) });
    }
  });
  return { manageActivityPlan };
}

module.exports = { PLAN_SCHEMA_VERSION, COMMANDS, normalizeDraft, normalizePublishedTargets, resolveVerifiedActivityGrants, createActivityPlanAuthorityFunctions };
