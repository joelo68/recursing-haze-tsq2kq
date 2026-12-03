const { validateApplicationClaims } = require("./accountAuthority");
const {
  verifyTrustedApplicationActor,
  getBrandCollection,
  getBrandSettingDoc,
} = require("./deviceApproval");
const {
  normalizeDelegationStoreCore,
  normalizeComparableDelegation,
  normalizeStoreAccounts,
  resolveDelegationStores,
} = require("./managementDelegationAuthority");

const DAILY_REPORT_STORE_SCOPE_VERSION = "daily-report-store-scope-v1";
const SUPPORTED_BRANDS = new Set(["cyj", "anniu", "yibo"]);
const SUPPORTED_ROLES = new Set(["director", "manager", "store", "therapist", "trainer"]);
const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

class DailyReportStoreScopeError extends Error {
  constructor(code) {
    super(code);
    this.code = code;
  }
}

function text(value = "", max = 180) {
  return String(value ?? "").trim().slice(0, max);
}

function normalizedKey(value = "") {
  return text(value, 180).toLocaleLowerCase("zh-Hant").replace(/[　\s\-_/()（）.]/g, "");
}

function sameAccount({ id = "", name = "" } = {}, accountId = "", accountName = "") {
  const candidates = [id, name].map(normalizedKey).filter(Boolean);
  return candidates.includes(normalizedKey(accountId)) || candidates.includes(normalizedKey(accountName));
}

function normalizeDate(value = "") {
  const date = text(value, 16);
  const match = DATE_RE.exec(date);
  if (!match) return "";
  const parsed = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])));
  return parsed.getUTCFullYear() === Number(match[1])
    && parsed.getUTCMonth() + 1 === Number(match[2])
    && parsed.getUTCDate() === Number(match[3]) ? date : "";
}

function taipeiReportDate(now = new Date()) {
  const parts = Object.fromEntries(new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Taipei", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", hourCycle: "h23",
  }).formatToParts(now).filter((part) => part.type !== "literal").map((part) => [part.type, part.value]));
  const calendarDate = `${parts.year}-${parts.month}-${parts.day}`;
  if (Number(parts.hour) >= 4) return calendarDate;
  const utc = new Date(`${calendarDate}T00:00:00.000Z`);
  utc.setUTCDate(utc.getUTCDate() - 1);
  return utc.toISOString().slice(0, 10);
}

function assertOperationalDate(value, now, { allowHistorical = false, enforceWriteCutoff = false } = {}) {
  const date = normalizeDate(value);
  if (!date) throw new DailyReportStoreScopeError("invalid_operational_date");
  const currentReportDate = taipeiReportDate(now);
  if (date > currentReportDate) throw new DailyReportStoreScopeError("future_operational_date");
  if (date < currentReportDate && allowHistorical !== true) {
    throw new DailyReportStoreScopeError("historical_assignment_unverifiable");
  }
  // Mirror Daily Input's existing 15:00 Taipei same-day submit boundary.
  // Between 00:00 and 04:00, the current report date is yesterday.
  if (enforceWriteCutoff && date === currentReportDate) {
    const clock = Object.fromEntries(new Intl.DateTimeFormat("en-CA", {
      timeZone: "Asia/Taipei", year: "numeric", month: "2-digit", day: "2-digit",
      hour: "2-digit", hourCycle: "h23",
    }).formatToParts(now).filter((part) => part.type !== "literal")
      .map((part) => [part.type, part.value]));
    const hour = Number(clock.hour);
    const calendarDate = `${clock.year}-${clock.month}-${clock.day}`;
    if (date === calendarDate && hour >= 4 && hour < 15) {
      throw new DailyReportStoreScopeError("same_day_before_cutoff");
    }
  }
  return date;
}

function activeTherapistAtDate(raw = {}, date = "") {
  const status = text(raw.status, 40).toLowerCase();
  if (raw.isActive === false || raw.isResigned === true || raw.resigned === true || ["resigned", "離職", "封存"].includes(status)) return false;
  const onboardDate = normalizeDate(raw.onboardDate || raw.startDate || "");
  const resignDate = normalizeDate(raw.resignDate || raw.inactiveDate || raw.offboardDate || "");
  return Boolean(onboardDate && onboardDate <= date && (!resignDate || date < resignDate));
}

function getOrganizationStores(organization = {}) {
  const managers = organization?.managers && typeof organization.managers === "object" ? organization.managers : {};
  const byStore = new Map();
  Object.entries(managers).forEach(([managerName, stores]) => {
    (Array.isArray(stores) ? stores : []).forEach((store) => {
      const core = normalizeDelegationStoreCore(store);
      if (!core || byStore.has(core)) return;
      byStore.set(core, text(managerName, 120));
    });
  });
  return { managers, byStore };
}

function isActiveDelegationForActor(row, { roleId, accountId, actorName, storeId, date, managers, storeAccounts }) {
  const delegation = normalizeComparableDelegation(row, row?.id);
  if (!['active', 'scheduled'].includes(delegation.status) || delegation.endedEarly || delegation.endedAtText) return false;
  if (!delegation.startDate || !delegation.endDate || date < delegation.startDate || date > delegation.endDate) return false;
  if (delegation.delegateRole !== roleId) return false;
  if (!sameAccount({ id: delegation.delegateId, name: delegation.delegateName }, accountId, actorName)) return false;
  if (delegation.permissions?.editReports !== true) return false;
  return resolveDelegationStores(delegation, managers, storeAccounts).includes(storeId);
}

async function resolveVerifiedDailyReportStoreScope({
  db,
  requestAuth,
  actor = {},
  brandId,
  storeId,
  operationalDate,
  allowHistorical = false,
  enforceWriteCutoff = false,
  now = new Date(),
  validateClaims = validateApplicationClaims,
  verifyTrusted = verifyTrustedApplicationActor,
  brandCollection = getBrandCollection,
  brandSetting = getBrandSettingDoc,
} = {}) {
  try {
    if (!db || !requestAuth?.ok || requestAuth?.decoded?.drcyjIdentity !== true) throw new DailyReportStoreScopeError("auth_required");
    const decoded = requestAuth.decoded;
    const canonicalBrandId = text(decoded.brandId, 24).toLowerCase();
    const roleId = text(decoded.roleId, 32).toLowerCase();
    const accountId = text(decoded.accountId, 180);
    const requestedBrandId = text(brandId, 24).toLowerCase();
    const requestedStoreId = normalizeDelegationStoreCore(storeId);
    if (!SUPPORTED_BRANDS.has(canonicalBrandId) || canonicalBrandId !== requestedBrandId) throw new DailyReportStoreScopeError("brand_scope_denied");
    if (!SUPPORTED_ROLES.has(roleId) || !accountId || !requestedStoreId) throw new DailyReportStoreScopeError("identity_or_store_invalid");
    const claims = validateClaims(requestAuth, { brandId: canonicalBrandId, roleId, accountId });
    if (!claims?.ok || claims.mode !== "application_identity") throw new DailyReportStoreScopeError("identity_invalid");
    const date = assertOperationalDate(operationalDate, now, { allowHistorical, enforceWriteCutoff });
    const isHistorical = date < taipeiReportDate(now);
    if (roleId === "trainer") throw new DailyReportStoreScopeError("trainer_store_scope_unavailable");

    const verified = await verifyTrusted({
      db,
      brandId: canonicalBrandId,
      actor: { deviceId: actor?.deviceId, credentialPassword: actor?.credentialPassword, roleId, accountId },
      allowedRoles: ["director", "manager", "store", "therapist"],
    });
    if (!verified?.ok || text(verified.actorRole, 32) !== roleId || text(verified.actorAccountId, 180) !== accountId) throw new DailyReportStoreScopeError("trusted_device_required");

    const orgRef = brandSetting(db, canonicalBrandId, "org_structure");
    const storeAccountsRef = brandSetting(db, canonicalBrandId, "store_account_data");
    const delegationQuery = brandCollection(db, canonicalBrandId, "management_delegations").where("status", "in", ["active", "scheduled"]);
    const therapistRef = roleId === "therapist" ? brandCollection(db, canonicalBrandId, "therapists").doc(accountId) : null;
    const [orgSnap, storeAccountSnap, delegationSnap, therapistSnap] = await Promise.all([
      orgRef.get(), storeAccountsRef.get(), delegationQuery.get(), therapistRef ? therapistRef.get() : Promise.resolve(null),
    ]);
    if (!orgSnap?.exists || !storeAccountSnap?.exists) throw new DailyReportStoreScopeError("store_authority_unavailable");
    const { managers, byStore } = getOrganizationStores(orgSnap.data() || {});
    if (!byStore.has(requestedStoreId)) throw new DailyReportStoreScopeError("store_not_in_organization");
    const storeAccounts = normalizeStoreAccounts(storeAccountSnap.data() || {});
    const actorName = text(verified.actorName, 180);
    let directScope = false;

    if (roleId === "director") {
      directScope = true;
    } else if (roleId === "manager") {
      const managerName = Object.keys(managers).find((name) => sameAccount({ id: name, name }, accountId, actorName));
      if (!managerName || managerName === "未分配") throw new DailyReportStoreScopeError("manager_assignment_missing");
      directScope = (managers[managerName] || []).map(normalizeDelegationStoreCore).includes(requestedStoreId);
    } else if (roleId === "store") {
      const account = storeAccounts.find((item) => sameAccount(item, accountId, actorName));
      if (!account) throw new DailyReportStoreScopeError("store_assignment_missing");
      directScope = (account.stores || []).map(normalizeDelegationStoreCore).includes(requestedStoreId);
    } else if (roleId === "therapist") {
      if (!therapistSnap?.exists) throw new DailyReportStoreScopeError("therapist_master_missing");
      const therapist = therapistSnap.data() || {};
      if (text(therapist.id || therapistSnap.id, 180) !== accountId || !activeTherapistAtDate(therapist, date)) throw new DailyReportStoreScopeError("therapist_daily_report_ineligible");
      const stores = [ ...(Array.isArray(therapist.stores) ? therapist.stores : []), therapist.store, therapist.storeName, therapist.primaryStore ]
        .map(normalizeDelegationStoreCore).filter(Boolean);
      directScope = [...new Set(stores)].includes(requestedStoreId);
      if (!directScope) throw new DailyReportStoreScopeError("therapist_store_assignment_denied");
    }

    const delegationRows = (delegationSnap?.docs || []).map((snap) => ({ id: snap.id, ...(snap.data?.() || {}) }));
    // Historical corrections use the actor's verified *current* editReports
    // authority, matching existing Daily Input/HistoryView permissions. This
    // does not claim historical employment or ownership and never enlarges the
    // actor's currently accessible brand/store scope.
    const authorizationDate = isHistorical ? taipeiReportDate(now) : date;
    const matchingDelegation = !directScope && roleId !== "therapist"
      ? delegationRows.find((row) => isActiveDelegationForActor(row, { roleId, accountId, actorName, storeId: requestedStoreId, date: authorizationDate, managers, storeAccounts }))
      : null;
    if (!directScope && !matchingDelegation) throw new DailyReportStoreScopeError("daily_report_store_scope_denied");
    return { ok: true, version: DAILY_REPORT_STORE_SCOPE_VERSION, brandId: canonicalBrandId, roleId, accountId, storeId: requestedStoreId, operationalDate: date, isHistorical, authorizationDate, source: matchingDelegation ? "delegation" : "official_assignment", actorName, officialManager: byStore.get(requestedStoreId) || "", delegationId: matchingDelegation?.id || "", directorLevel: roleId === "director" ? text(verified.credential?.directorLevel, 32) : "" };
  } catch (error) {
    if (error instanceof DailyReportStoreScopeError) return { ok: false, code: error.code };
    return { ok: false, code: "authority_read_failed" };
  }
}

module.exports = { DAILY_REPORT_STORE_SCOPE_VERSION, DailyReportStoreScopeError, normalizeDate, taipeiReportDate, resolveVerifiedDailyReportStoreScope };
