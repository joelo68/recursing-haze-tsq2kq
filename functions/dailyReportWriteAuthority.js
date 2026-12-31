"use strict";

const crypto = require("node:crypto");
const { onRequest } = require("firebase-functions/v2/https");
const { FieldValue } = require("firebase-admin/firestore");
const { requireFirebaseRequestAuth, getBrandCollection, getBrandSettingDoc } = require("./deviceApproval");
const { normalizeDelegationStoreCore } = require("./managementDelegationAuthority");
const { detectStoreBrandFromName, getCanonicalStoreName } = require("./storeLifecycle");
const { resolveVerifiedDailyReportStoreScope } = require("./dailyReportStoreScopeAuthority");

// Phase A: add a transaction/OCC foundation without switching the existing
// browser daily_reports writers or changing existing A/B/C financial semantics.
const VERSION = "store-daily-report-writer-v1";
const BRANDS = new Set(["cyj", "anniu", "yibo"]);
const WRITER_ROLES = new Set(["director", "manager", "store"]);
const FIELDS = Object.freeze([
  "cash", "accrual", "operationalAccrual", "skincareSales", "skincareRefund",
  "traffic", "newCustomers", "newCustomerClosings", "newCustomerSales", "refund",
]);
const MAX_DAY_REPORTS = 80;

class DailyReportWriteError extends Error {
  constructor(code, status = 400) { super(code); this.code = code; this.status = status; }
}

const text = (v, n = 180) => String(v ?? "").trim().slice(0, n);
const hash = (v) => crypto.createHash("sha256").update(JSON.stringify(v)).digest("hex");
const normalizedDate = (v) => String(v ?? "").trim().replace(/\//g, "-");
const exactDate = (v) => /^\d{4}-\d{2}-\d{2}$/.test(v) &&
  !Number.isNaN(new Date(`${v}T00:00:00.000Z`).getTime()) &&
  new Date(`${v}T00:00:00.000Z`).toISOString().slice(0, 10) === v;

function parseScope(body = {}) {
  const brandId = text(body.brandId, 24).toLowerCase();
  const storeId = normalizeDelegationStoreCore(body.storeId);
  const operationalDate = normalizedDate(body.operationalDate);
  const storeName = text(body.storeName || "", 120);
  const explicitStoreBrand = detectStoreBrandFromName(storeName);
  if (!BRANDS.has(brandId) || !storeId || /[\/#?\[\]]/.test(storeId) || !exactDate(operationalDate)) throw new DailyReportWriteError("invalid_scope");
  if (storeName && (normalizeDelegationStoreCore(storeName) !== storeId || (explicitStoreBrand && explicitStoreBrand !== brandId))) {
    throw new DailyReportWriteError("store_identity_mismatch", 403);
  }
  return { brandId, storeId, operationalDate };
}

function parseFields(raw = {}) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new DailyReportWriteError("report_fields_required");
  const fields = {};
  for (const field of FIELDS) {
    const value = raw[field];
    if (!Object.prototype.hasOwnProperty.call(raw, field) || (typeof value !== "number" && typeof value !== "string") || (typeof value === "string" && !/^\d+$/.test(value))) {
      throw new DailyReportWriteError("report_field_invalid");
    }
    const number = Number(value);
    if (!Number.isSafeInteger(number) || number < 0) throw new DailyReportWriteError("report_field_invalid");
    fields[field] = number;
  }
  if (fields.accrual !== fields.operationalAccrual + fields.skincareSales) throw new DailyReportWriteError("accrual_mismatch");
  return fields;
}

function fingerprint(raw = {}) {
  const timestamp = raw.timestamp || {};
  return hash([
    normalizedDate(raw.date), text(raw.storeName || raw.store), text(raw.brandId).toLowerCase(),
    ...FIELDS.map((field) => raw[field] ?? null),
    timestamp.seconds ?? timestamp._seconds ?? null,
    timestamp.nanoseconds ?? timestamp._nanoseconds ?? null,
    text(raw.submittedBy), text(raw.operatedBy), text(raw.officialManager),
    Number.isInteger(raw.revision) ? raw.revision : null,
  ]);
}

function collectTarget({ snaps, canonicalSnap, brandId, storeId, operationalDate, canonicalId }) {
  if ((snaps?.docs || []).length > MAX_DAY_REPORTS) throw new DailyReportWriteError("day_report_limit_exceeded", 409);
  const matched = new Map();
  function inspect(snap, canonical = false) {
    if (!snap?.exists) return;
    const raw = snap.data() || {};
    const sameDate = normalizedDate(raw.date) === operationalDate;
    const sameStore = normalizeDelegationStoreCore(raw.storeName || raw.store) === storeId;
    if (canonical && (!sameDate || !sameStore)) throw new DailyReportWriteError("canonical_id_collision", 409);
    if (!sameDate || !sameStore) return;
    if (raw.brandId && text(raw.brandId).toLowerCase() !== brandId) throw new DailyReportWriteError("legacy_brand_conflict", 409);
    if (detectStoreBrandFromName(raw.storeName || raw.store) && detectStoreBrandFromName(raw.storeName || raw.store) !== brandId) {
      throw new DailyReportWriteError("legacy_store_brand_conflict", 409);
    }
    matched.set(snap.id, snap);
  }
  for (const doc of snaps?.docs || []) inspect(doc);
  inspect(canonicalSnap, true);
  if (matched.size > 1) throw new DailyReportWriteError("duplicate_report_detected", 409);
  const existing = [...matched.values()][0] || null;
  const raw = existing ? existing.data() || {} : null;
  const revision = raw && Number.isInteger(raw.revision) && raw.revision >= 0 ? raw.revision : 0;
  return {
    id: existing?.id || canonicalId,
    exists: Boolean(existing),
    revision,
    fingerprint: raw ? fingerprint(raw) : "",
    previous: raw,
  };
}

function getDayQuery(collection, date) {
  return collection.where("date", "in", [date, date.replace(/-/g, "/")]).limit(MAX_DAY_REPORTS + 1);
}

async function getTarget({ db, brandId, storeId, operationalDate, transaction }) {
  const collection = getBrandCollection(db, brandId, "daily_reports");
  const canonicalId = `${operationalDate}_${getCanonicalStoreName(storeId, brandId)}`;
  const query = getDayQuery(collection, operationalDate);
  const canonicalRef = collection.doc(canonicalId);
  const [snaps, canonicalSnap] = transaction
    ? await Promise.all([transaction.get(query), transaction.get(canonicalRef)])
    : await Promise.all([query.get(), canonicalRef.get()]);
  // Historical edits may change a report's date without changing its document
  // identity. Keep that record untouched and use a deterministic alternative
  // only when the occupied identity is demonstrably the same store and brand.
  const occupied = canonicalSnap.exists ? canonicalSnap.data() || {} : null;
  const occupiedDate = normalizedDate(occupied?.date);
  const occupiedStore = occupied?.storeName || occupied?.store || "";
  const occupiedBrand = detectStoreBrandFromName(occupiedStore);
  const displacedSameStore = Boolean(occupied) && exactDate(occupiedDate) &&
    occupiedDate !== operationalDate && normalizeDelegationStoreCore(occupiedStore) === storeId &&
    (!occupied.brandId || text(occupied.brandId).toLowerCase() === brandId) &&
    (!occupiedBrand || occupiedBrand === brandId);
  let selectedId = canonicalId;
  let selectedSnap = canonicalSnap;
  if (displacedSameStore) {
    selectedId = `${canonicalId}__date_${operationalDate}`;
    const alternateRef = collection.doc(selectedId);
    selectedSnap = transaction ? await transaction.get(alternateRef) : await alternateRef.get();
  }
  const target = collectTarget({ snaps, canonicalSnap: selectedSnap, brandId, storeId, operationalDate, canonicalId: selectedId });
  return { ...target, ref: collection.doc(target.id) };
}

function publicPreflight(target) {
  return { reportId: target.id, exists: target.exists, expectedRevision: target.revision, expectedFingerprint: target.fingerprint };
}

// A daily-report writer authorization is distinct from Activity Sales action grants.
// A director's navigation access alone does not authorize a financial write.
// Deny an unrecognized level or a missing/malformed brand permissions document.
async function assertDailyReportWritePermission({ db, brandId, scope, brandSetting = getBrandSettingDoc } = {}) {
  const roleId = text(scope?.roleId, 32).toLowerCase();
  let views;
  if (roleId === "director") {
    const level = text(scope?.directorLevel, 32).toLowerCase();
    if (level === "super_admin") return true;
    if (!["operation_admin", "finance_admin"].includes(level)) {
      throw new DailyReportWriteError("financial_write_permission_denied", 403);
    }
    const snap = await brandSetting(db, brandId, "permissions").get();
    if (!snap?.exists) throw new DailyReportWriteError("financial_write_permission_unavailable", 403);
    views = (snap.data() || {}).directorLevels?.[level];
  } else if (roleId === "manager" || roleId === "store") {
    const snap = await brandSetting(db, brandId, "permissions").get();
    if (!snap?.exists) throw new DailyReportWriteError("financial_write_permission_unavailable", 403);
    views = (snap.data() || {})[roleId];
  } else {
    throw new DailyReportWriteError("financial_write_permission_denied", 403);
  }
  if (!Array.isArray(views) || !views.includes("input")) {
    throw new DailyReportWriteError("financial_write_permission_denied", 403);
  }
  return true;
}

function createDailyReportWriteAuthorityFunctions({
  admin, db, onRequestImpl = onRequest, authImpl = requireFirebaseRequestAuth,
  resolveStoreScope = resolveVerifiedDailyReportStoreScope,
  authorizeWriter = assertDailyReportWritePermission,
  now = () => new Date(),
} = {}) {
  if (!admin || !db || typeof onRequestImpl !== "function" || typeof authImpl !== "function" || typeof resolveStoreScope !== "function" || typeof authorizeWriter !== "function") {
    throw new Error("daily_report_write_dependencies_missing");
  }
  const fieldValue = admin?.firestore?.FieldValue || FieldValue;
  const manageStoreDailyReport = onRequestImpl({ cors: true, timeoutSeconds: 30, memory: "256MiB" }, async (req, res) => {
    if (req.method !== "POST") return res.status(405).json({ ok: false, code: "method_not_allowed" });
    try {
      const body = req.body || {};
      const action = text(body.action, 24);
      if (!['prepare', 'submit'].includes(action)) throw new DailyReportWriteError("action_invalid");
      const request = parseScope(body);
      const requestAuth = await authImpl(req, admin);
      if (!requestAuth?.ok || requestAuth?.decoded?.drcyjIdentity !== true) throw new DailyReportWriteError("auth_required", 403);
      const scope = await resolveStoreScope({
        db, requestAuth, actor: body.actor || {},
        brandId: request.brandId, storeId: request.storeId,
        operationalDate: request.operationalDate,
        allowHistorical: true, enforceWriteCutoff: action === "submit",
        now: now(),
      });
      if (!scope?.ok || scope.brandId !== request.brandId || scope.storeId !== request.storeId || scope.operationalDate !== request.operationalDate || !WRITER_ROLES.has(scope.roleId)) {
        throw new DailyReportWriteError(scope?.code || "report_scope_denied", 403);
      }
      await authorizeWriter({ db, brandId: request.brandId, scope, action });
      if (action === 'prepare') {
        const target = await getTarget({ db, ...request });
        return res.status(200).json({ ok: true, version: VERSION, preflight: publicPreflight(target) });
      }
      const fields = parseFields(body.fields);
      const reportRequestId = text(body.reportRequestId, 120);
      if (!/^[A-Za-z0-9_-]{12,120}$/.test(reportRequestId)) throw new DailyReportWriteError("request_id_invalid");
      const expectedReportId = text(body.reportId, 240);
      const expectedRevision = body.expectedRevision;
      const expectedFingerprint = body.expectedFingerprint;
      if (!expectedReportId || expectedReportId.includes('/') || !Number.isInteger(expectedRevision) || expectedRevision < 0 || typeof expectedFingerprint !== 'string' || expectedFingerprint.length > 128) {
        throw new DailyReportWriteError("preflight_required");
      }
      const requestHash = hash({ ...request, fields });
      let response;
      await db.runTransaction(async (transaction) => {
        const target = await getTarget({ db, ...request, transaction });
        if (target.exists && target.previous?.lastReportRequestId === reportRequestId && target.previous?.lastReportPayloadHash === requestHash && target.previous?.writerAccountId === scope.accountId) {
          response = { reportId: target.id, revision: target.revision, idempotent: true };
          return;
        }
        if (target.id !== expectedReportId || target.revision !== expectedRevision || target.fingerprint !== expectedFingerprint) {
          throw new DailyReportWriteError("revision_conflict", 409);
        }
        const canonicalName = getCanonicalStoreName(request.storeId, request.brandId);
        const existingName = text(target.previous?.storeName || "", 120);
        const storeName = target.exists && existingName ? existingName : canonicalName;
        const actorAccountId = text(scope.accountId, 180);
        const actorRole = text(scope.roleId, 32);
        const nowText = now().toISOString();
        const revision = target.revision + 1;
        const next = {
          ...fields,
          brandId: request.brandId,
          date: request.operationalDate,
          storeName,
          timestamp: fieldValue.serverTimestamp(),
          submittedBy: actorAccountId,
          operatedBy: actorAccountId,
          officialManager: text(scope.officialManager || target.previous?.officialManager || "", 120),
          actingManager: scope.source === 'delegation' ? text(scope.actorName || actorAccountId, 120) : '',
          delegationId: scope.source === 'delegation' ? text(scope.delegationId, 120) : '',
          managementMode: scope.source === 'delegation' ? 'delegated' : 'official',
          revision,
          lastReportRequestId: reportRequestId,
          lastReportPayloadHash: requestHash,
          writerAccountId: actorAccountId,
          writerRoleId: actorRole,
          writerVersion: VERSION,
          ...(target.exists ? {} : { createdAtText: nowText }),
          updatedAtText: nowText,
        };
        const auditRef = getBrandCollection(db, request.brandId, 'daily_report_write_audits')
          .doc(hash([target.id, reportRequestId]).slice(0, 48));
        transaction.set(target.ref, next, { merge: true });
        transaction.create(auditRef, {
          schemaVersion: VERSION,
          brandId: request.brandId, storeId: request.storeId,
          operationalDate: request.operationalDate, reportId: target.id,
          revision, reportRequestId, actorAccountId, actorRoleId: actorRole,
          scopeSource: scope.source || '',
          before: target.previous ? Object.fromEntries(FIELDS.map((key) => [key, target.previous[key] ?? null])) : null,
          after: fields,
          createdAt: fieldValue.serverTimestamp(), createdAtText: nowText,
        });
        response = { reportId: target.id, revision, idempotent: false };
      });
      return res.status(200).json({ ok: true, version: VERSION, ...response });
    } catch (error) {
      return res.status(error instanceof DailyReportWriteError ? error.status : 500).json({
        ok: false,
        code: error instanceof DailyReportWriteError ? error.code : 'daily_report_write_failed',
      });
    }
  });
  return { manageStoreDailyReport };
}

module.exports = {
  VERSION, FIELDS, MAX_DAY_REPORTS, DailyReportWriteError, parseScope,
  parseFields, fingerprint, collectTarget, assertDailyReportWritePermission, createDailyReportWriteAuthorityFunctions,
};
