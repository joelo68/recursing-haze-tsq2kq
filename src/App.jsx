import { getCurrentTaipeiReportDate } from "./utils/dailyReportDateSafety.js";
import { calendarPeriod, shouldFollowCalendar, calendarYearOptions } from "./utils/calendarRollover.js";
import { canReadSmartForecast } from "./utils/forecastPermission.mjs";
import { clearAppUpdateCaches, updateTargetKey } from "./utils/appUpdateCleanup.js";
import LoginReportReminder from "./components/LoginReportReminder.jsx";
import AnnualPage from "./components/AnnualPage.jsx";
import { resolveLoginDirectorySummaryStatus } from "./utils/loginOrganizationReadiness.js";
import { listenToTargetSummary } from "./utils/targetSummaryListener.js";
// src/App.jsx
/* eslint-disable no-undef */
/* eslint-disable react-hooks/exhaustive-deps */
/* eslint-disable no-unused-vars */

import { resolveActivityPlanEffectiveActions } from "./utils/activitySalesEffectiveActions.mjs";
import React, {
  useState,
  useEffect,
  useMemo,
  useContext,
  useCallback,
  useRef,
  lazy,
  Suspense
} from "react";

import {
  app, auth, db, appId, isLocalEmulatorMode } from "./config/firebase"; import { onAuthStateChanged, signInAnonymously, signInWithCustomToken, signOut } from "firebase/auth"; import { collection, addDoc, deleteDoc, updateDoc, doc, getDoc, onSnapshot, serverTimestamp, setDoc, query, orderBy, limit, deleteField, where, increment, getDocs } from "firebase/firestore"; import { BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip as RechartsTooltip, Legend, ResponsiveContainer, LineChart, Line, ComposedChart, Area, Cell, PieChart, Pie } from "recharts"; import {    LayoutDashboard, Upload, TrendingUp, Map as MapIcon, Settings, ClipboardCheck, Menu, Search, Filter, Trash2, Save, Plus, DollarSign, Target, Users, Award, Loader2, FileText, AlertCircle, CheckCircle, User, Store, Lock, LogOut, FileWarning, Edit2, CheckSquare, X, Download, ChevronLeft, ChevronRight, Activity, Sparkles, ChevronDown, Heart, Coffee, Shield, WifiOff, ShoppingBag, CreditCard, Smartphone, Monitor, Bell, Clock, Music, ShieldAlert, Calendar
} from "lucide-react";

import { ROLES, ALL_MENU_ITEMS, DEFAULT_REGIONAL_MANAGERS, DEFAULT_PERMISSIONS, getRoleLabel } from "./constants/index";
import { resolveDirectorLevelPermissionProfile } from "./utils/directorPermissions";
import { generateUUID, formatLocalYYYYMMDD, toStandardDateFormat, formatNumber, parseNumber, normalizeManagerOrder } from "./utils/helpers";
import { validPositiveSetting } from "./utils/kpiContracts";
import { inspectHistoricalSystemExclusionTrust, normalizeSystemExclusionState } from "./utils/systemExclusion";
import { resolveHistoricalDashboardReadPolicy, resolveHistoricalTherapistReadPolicy } from "./utils/dashboardReadPolicy";
import { inspectHistoricalReportingCalendarTrust } from "./utils/storeLifecycle";
import { isFormalReportSummaryPairCompatible } from "./utils/reportFormalConsumer";
import {
  buildDelegationAccessProfile,
  canAccessStore as canAccessDelegatedStore,
  canPerformDelegatedStoreAction,
  getDelegationForStore as resolveDelegationForStore,
  getLocalDateString,
  resolveActiveDelegations,
} from "./utils/delegationResolver";
import { ViewWrapper, Card, Skeleton, Toast, ConfirmModal } from "./components/SharedUI";
import { Sidebar, MobileTopNav } from "./components/Navigation";
import { AppContext } from "./AppContext";
import LoginView from "./components/LoginView";
import DeviceApprovalGate from "./components/DeviceApprovalGate";
import DeviceApprovalPanel from "./components/DeviceApprovalPanel";
import {
  trackSnapshotRead,
  trackReadSource,
  flushReadTrackerToFirestore,
  setReadTrackerMode,
  resolveReadTrackerModeFromConfig,
  getReadTrackerScheduleStatus,
  getReadTrackerNextScheduleBoundaryDelayMs,
} from "./utils/readTracker";
import {
  flattenCurrentStoreMonthReports,
  inspectCurrentStoreMonthReportsReadiness,
} from "./utils/currentStoreMonthReportsConsumer.js";
import { useAnnualDataAuthority } from "./hooks/useAnnualDataAuthority";
import { useDashboardTherapistSummary } from "./hooks/useDashboardTherapistSummary.js";
import { fetchPublishedReleaseIdentity, getLoadedEntryAsset } from "./utils/releaseIdentity.js";

// ==========================================
// ★ 系統核心版本號 (終極動態快取版)
// ==========================================
const CURRENT_APP_VERSION = "3.7.3";
const LOCAL_EMULATOR_FUNCTION_ORIGIN = "http://127.0.0.1:5001/demo-drcyj-activity-sales/us-central1";
const LOCAL_EMULATOR_FUNCTIONS = new Set([
  "checkDeviceAccess",
  "getApplicationLoginDirectory",
  "manageModulePermissions",
  "manageActivityPlan",
  "manageActivityQuantity",
  "manageActivityPerformance",
  "manageActivityPersonal",
  "manageStoreDailyReport",
  "readPrivateForecastMaster",
  "readTherapistAnnual",
  "manageAnnualRewardThresholds",
  "manageApplicationAccount",
]);
const resolveFunctionsEndpoint = (functionName) => {
  if (isLocalEmulatorMode) {
    return LOCAL_EMULATOR_FUNCTIONS.has(functionName)
      ? `${LOCAL_EMULATOR_FUNCTION_ORIGIN}/${functionName}`
      : `http://127.0.0.1:1/drcyj-local-emulator-disabled/${functionName}`;
  }
  return `https://us-central1-cyjsituation-analysis.cloudfunctions.net/${functionName}`;
};
const PRIVATE_FORECAST_MASTER_ENDPOINT = resolveFunctionsEndpoint("readPrivateForecastMaster");
const THERAPIST_ANNUAL_ENDPOINT = resolveFunctionsEndpoint("readTherapistAnnual");
const ANNUAL_REWARD_ENDPOINT = resolveFunctionsEndpoint("manageAnnualRewardThresholds");
const LOGIN_LOCATION_ENDPOINT = isLocalEmulatorMode ? "" : "https://resolveloginlocation-hyhcwrnyaa-uc.a.run.app";
const DEVICE_ACCESS_ENDPOINT = resolveFunctionsEndpoint("checkDeviceAccess");
const LOGIN_DIRECTORY_ENDPOINT = resolveFunctionsEndpoint("getApplicationLoginDirectory");
const CHANGE_APPLICATION_PASSWORD_ENDPOINT = resolveFunctionsEndpoint("changeApplicationPassword");
const MANAGE_APPLICATION_ACCOUNT_ENDPOINT = resolveFunctionsEndpoint("manageApplicationAccount");
const MANAGE_MANAGER_ORGANIZATION_ENDPOINT = resolveFunctionsEndpoint("manageManagerOrganization");
const MANAGE_MANAGEMENT_DELEGATION_ENDPOINT = resolveFunctionsEndpoint("manageManagementDelegation");
const THERAPIST_MASTER_ENDPOINT = resolveFunctionsEndpoint("manageTherapistMaster");
const DEVICE_APPROVAL_REVIEW_ENDPOINT = resolveFunctionsEndpoint("reviewDeviceApproval");
const DEVICE_MANAGEMENT_ENDPOINT = resolveFunctionsEndpoint("manageAccountDevice");
const DEVICE_EMERGENCY_ENDPOINT = resolveFunctionsEndpoint("emergencyUnblockDevice");
const LOGIN_SECURITY_EVENT_ENDPOINT = resolveFunctionsEndpoint("reportLoginSecurityEvent");
const TELEGRAM_SECURITY_CONFIG_ENDPOINT = resolveFunctionsEndpoint("updateTelegramSecurityAlertConfig");
const SYSTEM_EXCLUSION_ENDPOINT = resolveFunctionsEndpoint("manageSystemExclusions");
const STORE_LIFECYCLE_ENDPOINT = resolveFunctionsEndpoint("manageStoreLifecycle");
const MODULE_PERMISSIONS_ENDPOINT = resolveFunctionsEndpoint("manageModulePermissions");
const ACTIVITY_PLAN_ENDPOINT = !isLocalEmulatorMode && import.meta.env.DEV && window.location.hostname === "localhost" && window.location.port === "5173" ? "http://127.0.0.1:5198/manageActivityPlan" : resolveFunctionsEndpoint("manageActivityPlan");
const ACTIVITY_QUANTITY_ENDPOINT = !isLocalEmulatorMode && import.meta.env.DEV && window.location.hostname === "localhost" && window.location.port === "5173" ? "http://127.0.0.1:5198/manageActivityQuantity" : resolveFunctionsEndpoint("manageActivityQuantity");
const ACTIVITY_PERFORMANCE_ENDPOINT = !isLocalEmulatorMode && import.meta.env.DEV && window.location.hostname === "localhost" && window.location.port === "5173"
  ? "http://127.0.0.1:5199/manageActivityPerformance"
  : resolveFunctionsEndpoint("manageActivityPerformance");
const ACTIVITY_PERSONAL_ENDPOINT = !isLocalEmulatorMode && import.meta.env.DEV && window.location.hostname === "localhost" && window.location.port === "5173" ? "http://127.0.0.1:5198/manageActivityPersonal" : resolveFunctionsEndpoint("manageActivityPersonal");
const STORE_DAILY_REPORT_ENDPOINT = resolveFunctionsEndpoint("manageStoreDailyReport");
const ADMINISTRATIVE_SETTINGS_ENDPOINT = resolveFunctionsEndpoint("manageAdministrativeSetting");
const PROJECTION_CONTEXT_ENDPOINT = resolveFunctionsEndpoint("manageProjectionContext");
const PRODUCTION_OBSERVABILITY_ENDPOINT = resolveFunctionsEndpoint("getProductionHealthSnapshot");


const isNewerVersion = (local, remote) => {
  if (!remote) return true;
  const l = local.split('.').map(Number);
  const r = remote.split('.').map(Number);
  for (let i = 0; i < Math.max(l.length, r.length); i++) {
    const numL = l[i] || 0; const numR = r[i] || 0;
    if (numL > numR) return true;
    if (numL < numR) return false;
  }
  return false;
};

const isOlderVersion = (local, remote) => {
  if (!remote) return false;
  const l = local.split('.').map(Number);
  const r = remote.split('.').map(Number);
  for (let i = 0; i < Math.max(l.length, r.length); i++) {
    const numL = l[i] || 0; const numR = r[i] || 0;
    if (numL < numR) return true;
    if (numL > numR) return false;
  }
  return false;
};

const lazyWithRetry = (componentImport) =>
  lazy(async () => {
    try {
      return await componentImport();
    } catch (error) {
      console.warn("模組載入失敗，正在自動重整...", error);
      const currentUrl = window.location.href.split('?')[0]; 
      window.location.replace(`${currentUrl}?v=${new Date().getTime()}`);
      return { default: () => <div className="p-10 text-center text-stone-400">正在載入最新版本...</div> };
    }
  });

const DashboardView = lazyWithRetry(() => import("./components/DashboardView"));
const DailyView = lazyWithRetry(() => import("./components/DailyView"));
const RegionalView = lazyWithRetry(() => import("./components/RegionalView"));
const RankingView = lazyWithRetry(() => import("./components/RankingView"));
const StoreAnalysisView = lazyWithRetry(() => import("./components/StoreAnalysisView"));
const AuditView = lazyWithRetry(() => import("./components/AuditView"));
const HistoryView = lazyWithRetry(() => import("./components/HistoryView"));
const InputView = lazyWithRetry(() => import("./components/InputView"));
const SystemMonitor = lazyWithRetry(() => import("./components/SystemMonitor"));
const SettingsView = lazyWithRetry(() => import("./components/SettingsView"));
const AnnualView = lazyWithRetry(() => import("./components/AnnualView"));
const TargetView = lazyWithRetry(() => import("./components/TargetView"));
const TherapistTargetView = lazyWithRetry(() => import("./components/TherapistTargetView"));
const TherapistScheduleView = lazyWithRetry(() => import("./components/TherapistScheduleView"));
const StoreScheduleView = lazyWithRetry(() => import("./components/StoreScheduleView"));
const NotificationManager = lazyWithRetry(() => import("./components/NotificationManager"));
const SmartForecastView = lazyWithRetry(() => import("./components/SmartForecastView"));
const TherapistManagerView = lazyWithRetry(() => import("./components/TherapistManagerView"));
const ActivityPlanView = lazyWithRetry(() => import("./components/ActivityPlanView"));


// Page entry is a UI-only allowance for a verified highest manager. It never
// grants Activity data access; that remains in evaluateActivityPermissionAccess.
export function evaluateActivityPageEntryAccess({
  currentBrandId,
  userRole,
  sessionIdentity,
  permissions,
} = {}) {
  const brandId = String(currentBrandId || "").trim().toLowerCase();
  const roleId = String(userRole || "").trim().toLowerCase();
  const identity = sessionIdentity || {};
  const identityBrandId = String(identity.brandId || "").trim().toLowerCase();
  const identityRoleId = String(identity.roleId || "").trim().toLowerCase();
  const verifiedSession = Boolean(String(identity.uid || "").trim() && String(identity.accountId || "").trim());
  if (!verifiedSession || brandId !== identityBrandId || roleId !== identityRoleId) return false;
  const verifiedHighestManager = roleId === "director" && (identity.isMasterCredential === true || String(identity.directorLevel || "").trim() === "super_admin");
  return verifiedHighestManager;
}

// A new module evaluation gets a new epoch, so Fast Refresh cannot reuse an
// older ready snapshot without another successful authority read.
const ACTIVITY_PERMISSION_RUNTIME_EPOCH = Symbol("activity-permission-runtime");

// Activity grants are valid only for the exact identity/brand/role snapshot that
// loaded them. Keeping this pure makes the render-time deny decision testable.
export function evaluateActivityPermissionAccess({
  action = "view",
  permissions,
  readiness,
  currentBrandId,
  userRole,
  sessionIdentity,
  runtimeEpoch,
} = {}) {
  const brandId = String(currentBrandId || "").trim().toLowerCase();
  const roleId = String(userRole || "").trim().toLowerCase();
  const identity = sessionIdentity || {};
  const identityBrandId = String(identity.brandId || "").trim().toLowerCase();
  const identityRoleId = String(identity.roleId || "").trim().toLowerCase();
  const accountId = String(identity.accountId || "").trim();
  const uid = String(identity.uid || "").trim();
  const principalKey = uid && accountId && identityBrandId && identityRoleId
    ? `${uid}:${identityBrandId}:${identityRoleId}:${accountId}`
    : "";
  if (!new Set(["director", "trainer", "manager", "store", "therapist"]).has(roleId) || !new Set(["view", "create", "edit", "publish", "changeTarget", "changeStores", "extend", "terminate", "close", "approveCloseRevision"]).has(action) || !brandId || !roleId || !principalKey) return false;
  if (identityBrandId !== brandId || identityRoleId !== roleId) return false;
  if (readiness?.status !== "ready" || readiness?.brandId !== brandId || readiness?.roleId !== roleId || readiness?.principalKey !== principalKey || readiness?.runtimeEpoch !== runtimeEpoch) return false;
  return resolveActivityPlanEffectiveActions(permissions, roleId, identity).includes(action);
}

// This is a local-development observability aid only. It deliberately expands
// the exact deny order above without changing the authorization decision.
const ACTIVITY_PERMISSION_DIAGNOSTIC_ACTION_IDS = new Set([
  "view", "create", "edit", "submit", "approve", "publish", "changeTarget",
  "changeStores", "extend", "terminate", "close", "approveCloseRevision",
]);

export function isLocalActivityPermissionDiagnosticEnabled({
  isDev = false,
  hostname = "",
  diagnosticSwitch = "",
  sessionDiagnosticSwitch = "",
} = {}) {
  return isDev === true
    && new Set(["localhost", "127.0.0.1"]).has(String(hostname || "").trim().toLowerCase())
    && [diagnosticSwitch, sessionDiagnosticSwitch].some((value) => String(value || "").trim() === "1");
}

export function inspectActivityPermissionGate({
  permissions,
  readiness,
  permissionContext,
  currentBrandId,
  userRole,
  sessionIdentity,
  runtimeEpoch,
} = {}) {
  const brandId = String(currentBrandId || "").trim().toLowerCase();
  const roleId = String(userRole || "").trim().toLowerCase();
  const identity = sessionIdentity || {};
  const identityBrandId = String(identity.brandId || "").trim().toLowerCase();
  const identityRoleId = String(identity.roleId || "").trim().toLowerCase();
  const accountId = String(identity.accountId || "").trim();
  const uid = String(identity.uid || "").trim();
  const principalKey = uid && accountId && identityBrandId && identityRoleId
    ? `${uid}:${identityBrandId}:${identityRoleId}:${accountId}`
    : "";
  const normalizedDirectorActionIds = [...new Set((Array.isArray(permissions?.activitySalesActionsByRole?.director)
    ? permissions.activitySalesActionsByRole.director
    : [])
    .filter((actionId) => typeof actionId === "string" && ACTIVITY_PERMISSION_DIAGNOSTIC_ACTION_IDS.has(actionId.trim()))
    .map((actionId) => actionId.trim()))].sort();
  const supportedRole = new Set(["director", "trainer", "manager", "store", "therapist"]).has(roleId);
  const hasVerifiedPrincipal = Boolean(brandId && roleId && principalKey);
  const identityBrandMatch = identityBrandId === brandId;
  const identityRoleMatch = identityRoleId === roleId;
  const readinessBrandMatch = readiness?.brandId === brandId;
  const readinessRoleMatch = readiness?.roleId === roleId;
  const principalMatch = readiness?.principalKey === principalKey;
  const epochMatch = readiness?.runtimeEpoch === runtimeEpoch;
  const readinessStatus = String(readiness?.status || "unknown");
  let failClosedReason = "UNKNOWN";
  if (!supportedRole || !hasVerifiedPrincipal) failClosedReason = "UNKNOWN";
  else if (!identityBrandMatch) failClosedReason = "BRAND_MISMATCH";
  else if (!identityRoleMatch) failClosedReason = "ROLE_MISMATCH";
  else if (readinessStatus !== "ready") failClosedReason = "READINESS_NOT_READY";
  else if (!readinessBrandMatch) failClosedReason = "BRAND_MISMATCH";
  else if (!readinessRoleMatch) failClosedReason = "ROLE_MISMATCH";
  else if (!principalMatch) failClosedReason = "PRINCIPAL_MISMATCH";
  else if (!epochMatch) failClosedReason = "EPOCH_MISMATCH";
  else if (!evaluateActivityPermissionAccess({ action: "view", permissions, readiness, currentBrandId, userRole, sessionIdentity, runtimeEpoch })) failClosedReason = "VIEW_NOT_AUTHORIZED";
  else failClosedReason = "VIEW_ALLOWED";
  return {
    currentBrand: brandId || "unknown",
    canonicalRole: roleId || "other",
    permissionRevision: Number.isFinite(Number(permissionContext?.revision)) ? Number(permissionContext.revision) : null,
    readinessStatus,
    brandMatch: identityBrandMatch && readinessBrandMatch,
    roleMatch: identityRoleMatch && readinessRoleMatch,
    principalMatch,
    epochMatch,
    normalizedDirectorActionIds,
    rawDirectorActionIds: "RAW_UNAVAILABLE",
    directorView: normalizedDirectorActionIds.includes("view"),
    canUseActivityView: evaluateActivityPermissionAccess({
      action: "view", permissions, readiness, currentBrandId, userRole, sessionIdentity, runtimeEpoch,
    }),
    failClosedReason,
  };
}

const activityPermissionPrincipalKey = (identity = {}) => {
  const uid = String(identity?.uid || "").trim();
  const brandId = String(identity?.brandId || "").trim().toLowerCase();
  const roleId = String(identity?.roleId || "").trim().toLowerCase();
  const accountId = String(identity?.accountId || "").trim();
  return uid && brandId && roleId && accountId ? `${uid}:${brandId}:${roleId}:${accountId}` : "";
};

const removeUndefinedDeep = (value) => {
  if (Array.isArray(value)) {
    return value.map(removeUndefinedDeep).filter((item) => item !== undefined);
  }
  if (value && typeof value === "object" && !(value instanceof Date)) {
    return Object.entries(value).reduce((acc, [key, item]) => {
      if (item !== undefined) {
        acc[key] = removeUndefinedDeep(item);
      }
      return acc;
    }, {});
  }
  return value;
};

const normalizeLoginLocationPayload = (location = {}) => {
  const display = String(location?.display || "").trim() || "未知位置";
  return {
    display,
    countryCode: location?.countryCode || "",
    countryName: location?.countryName || "",
    region: location?.region || "",
    city: location?.city || "",
    district: location?.district || "",
    timezone: location?.timezone || "",
    isp: location?.isp || "",
    ipMasked: location?.ipMasked || "",
    source: location?.source || (display === "未知位置" ? "unknown" : "ip_geolocation"),
    confidence: location?.confidence || "unknown",
    isProxy: Boolean(location?.isProxy),
    isMobileNetwork: Boolean(location?.isMobileNetwork),
    updatedAtText: location?.updatedAtText || new Date().toISOString(),
  };
};

const UNKNOWN_LOGIN_LOCATION = normalizeLoginLocationPayload({ display: "未知位置", source: "unknown" });


const BRANDS = [
  { id: 'cyj', label: 'CYJ', icon: Sparkles, pathType: 'legacy', color: 'amber', gradient: 'from-amber-500 to-orange-600', bg: 'bg-amber-50', text: 'text-amber-600' },
  { id: 'anniu', label: '安妞', icon: Heart, pathType: 'new', color: 'rose', gradient: 'from-rose-400 to-pink-600', bg: 'bg-rose-50', text: 'text-rose-600' },
  { id: 'yibo', label: '伊啵', icon: Music, pathType: 'new', color: 'sky', gradient: 'from-sky-400 to-indigo-600', bg: 'bg-sky-50', text: 'text-sky-600' }
];

const APPLICATION_LOGIN_DIRECTORY_VERSION = "application-login-directory-v1";
const APPLICATION_LOGIN_ORGANIZATION_VERSION = "application-login-organization-v1";
const APPLICATION_LOGIN_DIRECTORY_SUMMARY_VERSION = "application-login-directory-summary-v1";
const EMPTY_LOGIN_DIRECTORY = Object.freeze({
  version: APPLICATION_LOGIN_DIRECTORY_VERSION,
  brandId: "",
  directors: [],
  trainers: [],
  managers: [],
  stores: [],
  therapists: [],
});

const LOGIN_DIRECTORY_ARRAY_KEYS = ["directors", "trainers", "managers", "stores", "therapists"];
const LOGIN_DIRECTORY_FORBIDDEN_KEY = /(?:password|secret|token)/i;

const assertSanitizedLoginDirectory = (directory, expectedBrandId) => {
  if (!directory || typeof directory !== "object" || Array.isArray(directory)) {
    throw new Error("登入名單格式不正確");
  }
  if (String(directory.version || "") !== APPLICATION_LOGIN_DIRECTORY_VERSION) {
    throw new Error("登入名單版本不相容");
  }
  if (String(directory.brandId || "").trim().toLowerCase() !== String(expectedBrandId || "").trim().toLowerCase()) {
    throw new Error("登入名單品牌不一致");
  }
  for (const key of LOGIN_DIRECTORY_ARRAY_KEYS) {
    if (!Array.isArray(directory[key])) throw new Error(`登入名單缺少 ${key}`);
  }

  const scan = (value) => {
    if (Array.isArray(value)) {
      value.forEach(scan);
      return;
    }
    if (!value || typeof value !== "object") return;
    for (const [key, child] of Object.entries(value)) {
      if (LOGIN_DIRECTORY_FORBIDDEN_KEY.test(String(key || "").replace(/[_-]/g, ""))) {
        throw new Error("登入名單包含不應傳到瀏覽器的敏感欄位");
      }
      scan(child);
    }
  };
  scan(directory);
  return directory;
};


const LOGIN_ORGANIZATION_RESERVED_KEYS = new Set(["__proto__", "prototype", "constructor"]);

const assertSanitizedLoginOrganization = (organization, expectedBrandId) => {
  if (!organization || typeof organization !== "object" || Array.isArray(organization)) {
    throw new Error("登入組織資料格式不正確");
  }
  if (String(organization.version || "") !== APPLICATION_LOGIN_ORGANIZATION_VERSION) {
    throw new Error("登入組織資料版本不相容");
  }
  if (String(organization.brandId || "").trim().toLowerCase() !== String(expectedBrandId || "").trim().toLowerCase()) {
    throw new Error("登入組織資料品牌不一致");
  }

  const rawManagers = organization.managers;
  if (!rawManagers || typeof rawManagers !== "object" || Array.isArray(rawManagers)) {
    throw new Error("登入組織資料缺少區域架構");
  }
  if (!Array.isArray(organization.managerOrder)) {
    throw new Error("登入組織資料缺少排序");
  }

  const managers = {};
  for (const [rawName, rawStores] of Object.entries(rawManagers)) {
    const name = String(rawName || "").trim();
    if (!name || LOGIN_ORGANIZATION_RESERVED_KEYS.has(name.toLowerCase()) || !Array.isArray(rawStores)) {
      throw new Error("登入組織資料內容不正確");
    }
    const stores = rawStores.map((value) => String(value || "").trim()).filter(Boolean);
    managers[name] = [...new Set(stores)];
  }

  const managerKeys = new Set(Object.keys(managers));
  const managerOrder = [];
  const seen = new Set();
  organization.managerOrder.forEach((rawName) => {
    const name = String(rawName || "").trim();
    if (!name || seen.has(name) || !managerKeys.has(name)) return;
    seen.add(name);
    managerOrder.push(name);
  });

  return {
    version: APPLICATION_LOGIN_ORGANIZATION_VERSION,
    brandId: String(expectedBrandId || "").trim().toLowerCase(),
    exists: organization.exists === true,
    managers,
    managerOrder,
  };
};

const assertSanitizedLoginDirectorySummary = (summary, expectedBrandId) => {
  if (!summary || typeof summary !== "object" || Array.isArray(summary)) {
    throw new Error("登入名單同步格式不正確");
  }
  if (String(summary.version || "") !== APPLICATION_LOGIN_DIRECTORY_SUMMARY_VERSION) {
    throw new Error("登入名單同步版本不相容");
  }
  if (String(summary.brandId || "").trim().toLowerCase() !== String(expectedBrandId || "").trim().toLowerCase()) {
    throw new Error("登入名單同步品牌不一致");
  }
  const revision = Math.max(0, Number(summary.revision || 0));
  if (revision < 1) throw new Error("登入名單同步版本尚未就緒");
  return {
    directory: assertSanitizedLoginDirectory(summary.directory, expectedBrandId),
    revision,
    updatedAtText: String(summary.updatedAtText || ""),
  };
};

const DEFAULT_SECURITY_CONFIG = {
  enabled: true,
  timeoutMinutes: 240,
  warningSeconds: 60,
  exemptRoles: ["director", "master"],
  lowPowerEnabled: true,
  lowPowerIdleMinutes: 30,
  autoLogoutEnabled: true,
  autoLogoutMinutes: 240,
  logoutWarningSeconds: 60,
  // 新裝置登入保護預設關閉：新版部署不會突然改變既有登入行為。
  deviceApprovalMode: "off",
  deviceApprovalRoles: ["director", "trainer", "manager", "store", "therapist"],
  deviceApprovalExpiryMinutes: 15,
  allowTrustedDeviceSelfApproval: true,
};

const DEFAULT_FEATURE_FLAGS = {
  therapistModuleEnabled: true,
  annualAverageSettings: {
    brandStartMonth: "",
    autoDetectFirstCompleteMonth: true,
    excludePartialFirstMonth: true,
    storeStartMonthOverrides: {},
  },
};

const normalizeFeatureFlags = (flags = {}) => {
  const rawAnnualAverageSettings = flags?.annualAverageSettings || {};
  return {
    ...DEFAULT_FEATURE_FLAGS,
    ...(flags || {}),
    therapistModuleEnabled: flags?.therapistModuleEnabled !== false,
    annualAverageSettings: {
      ...DEFAULT_FEATURE_FLAGS.annualAverageSettings,
      ...rawAnnualAverageSettings,
      storeStartMonthOverrides:
        rawAnnualAverageSettings?.storeStartMonthOverrides &&
        typeof rawAnnualAverageSettings.storeStartMonthOverrides === "object"
          ? rawAnnualAverageSettings.storeStartMonthOverrides
          : {},
    },
  };
};


const VIEW_ACTIVITY_LABELS = Object.fromEntries(
  ALL_MENU_ITEMS.map(({ id, label }) => [id, label])
);

const IMPORTANT_PAGE_VIEW_SET = new Set([
  "dashboard",
  "input",
  "history",
  "audit",
  "targets",
  "t-targets",
  "settings",
  "logs",
  "annual",
]);

const normalizeSecurityConfig = (config = {}) => ({
  ...DEFAULT_SECURITY_CONFIG,
  ...config,
  autoLogoutEnabled: config.autoLogoutEnabled ?? config.enabled ?? DEFAULT_SECURITY_CONFIG.autoLogoutEnabled,
  autoLogoutMinutes: Number(config.autoLogoutMinutes ?? config.timeoutMinutes ?? DEFAULT_SECURITY_CONFIG.autoLogoutMinutes),
  logoutWarningSeconds: Number(config.logoutWarningSeconds ?? config.warningSeconds ?? DEFAULT_SECURITY_CONFIG.logoutWarningSeconds),
  lowPowerEnabled: config.lowPowerEnabled ?? DEFAULT_SECURITY_CONFIG.lowPowerEnabled,
  lowPowerIdleMinutes: Number(config.lowPowerIdleMinutes ?? DEFAULT_SECURITY_CONFIG.lowPowerIdleMinutes),
  enabled: config.enabled ?? config.autoLogoutEnabled ?? DEFAULT_SECURITY_CONFIG.enabled,
  timeoutMinutes: Number(config.timeoutMinutes ?? config.autoLogoutMinutes ?? DEFAULT_SECURITY_CONFIG.timeoutMinutes),
  warningSeconds: Number(config.warningSeconds ?? config.logoutWarningSeconds ?? DEFAULT_SECURITY_CONFIG.warningSeconds),
  exemptRoles: config.exemptRoles || DEFAULT_SECURITY_CONFIG.exemptRoles,
  deviceApprovalMode: ["off", "monitor", "enforce"].includes(config.deviceApprovalMode) ? config.deviceApprovalMode : DEFAULT_SECURITY_CONFIG.deviceApprovalMode,
  deviceApprovalRoles: Array.isArray(config.deviceApprovalRoles) && config.deviceApprovalRoles.length ? config.deviceApprovalRoles : DEFAULT_SECURITY_CONFIG.deviceApprovalRoles,
  deviceApprovalExpiryMinutes: Math.max(5, Math.min(60, Number(config.deviceApprovalExpiryMinutes ?? DEFAULT_SECURITY_CONFIG.deviceApprovalExpiryMinutes))),
  allowTrustedDeviceSelfApproval: config.allowTrustedDeviceSelfApproval !== false,
});

const formatDeviceApprovalNoticeTime = (value = "") => {
  if (!value) return "剛剛";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "剛剛";
  return new Intl.DateTimeFormat("zh-TW", {
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(date);
};

const getDeviceApprovalResolvedText = (request = {}) => {
  const resolvedBy = String(request?.resolvedBy || "其他最高管理者").trim() || "其他最高管理者";
  const status = String(request?.status || "");
  if (status === "approved") return `已由 ${resolvedBy} 完成確認`;
  if (status === "observing") return `已由 ${resolvedBy} 設為繼續觀察`;
  if (status === "reverify_required") return `已由 ${resolvedBy} 要求重新驗證`;
  if (status === "blocked") return `已由 ${resolvedBy} 禁止此裝置使用`;
  if (status === "rejected") return `已由 ${resolvedBy} 完成安全處理`;
  return `已由 ${resolvedBy} 完成處理`;
};


const getClientDeviceInfo = () => {
  const ua = typeof navigator !== "undefined" ? navigator.userAgent : "";
  const lowerUa = ua.toLowerCase();

  let device = "PC";
  if (lowerUa.includes("android")) device = "Android";
  else if (lowerUa.includes("iphone") || lowerUa.includes("ipad")) device = "iOS";
  else if (lowerUa.includes("mobile")) device = "Mobile";

  let browser = "Browser";
  if (lowerUa.includes("edg/")) browser = "Edge";
  else if (lowerUa.includes("chrome/") && !lowerUa.includes("edg/")) browser = "Chrome";
  else if (lowerUa.includes("safari/") && !lowerUa.includes("chrome/")) browser = "Safari";
  else if (lowerUa.includes("firefox/")) browser = "Firefox";

  let os = "Unknown";
  if (lowerUa.includes("mac os")) os = "macOS";
  else if (lowerUa.includes("windows")) os = "Windows";
  else if (lowerUa.includes("iphone") || lowerUa.includes("ipad")) os = "iOS";
  else if (lowerUa.includes("android")) os = "Android";

  let deviceId = "";
  let deviceStorageStatus = "ok";
  let deviceStorageMigrated = false;

  try {
    const stableKey = "drcyj_stable_device_id_v2";
    const legacyKey = "cyj_device_id_v1";
    const legacyDeviceId = localStorage.getItem(legacyKey);
    deviceId = localStorage.getItem(stableKey) || legacyDeviceId || "";

    if (!deviceId) {
      const randomPart = typeof crypto !== "undefined" && crypto.randomUUID
        ? crypto.randomUUID()
        : `${Date.now()}_${Math.random().toString(36).slice(2, 12)}`;
      deviceId = `dev_${randomPart}`;
    }

    localStorage.setItem(stableKey, deviceId);
    localStorage.setItem(legacyKey, deviceId);
    deviceStorageMigrated = Boolean(legacyDeviceId && legacyDeviceId === deviceId);
  } catch (error) {
    deviceStorageStatus = "session_fallback";
    deviceId = `dev_session_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
  }

  const deviceFingerprint = [device, browser, os].filter(Boolean).join("|");

  return {
    device,
    browser,
    os,
    deviceId,
    stableDeviceId: deviceId,
    deviceShort: String(deviceId || "").replace(/^dev_/, "").slice(-8),
    deviceFingerprint,
    deviceStorageStatus,
    deviceStorageMigrated,
    userAgent: ua,
  };
};

const persistStableClientDeviceId = (deviceId = "") => {
  const stableId = String(deviceId || "").trim();
  if (!stableId || stableId.startsWith("dev_session_")) return false;

  try {
    localStorage.setItem("drcyj_stable_device_id_v2", stableId);
    localStorage.setItem("cyj_device_id_v1", stableId);
    return true;
  } catch (error) {
    console.warn("persistStableClientDeviceId failed:", error);
    return false;
  }
};

const sanitizeSecurityKey = (value = "") => {
  return String(value || "")
    .trim()
    .replace(/[\/.#$\[\]\s]+/g, "_")
    .slice(0, 120) || "unknown";
};


const DIRECTOR_RESTRICTED_VIEW_IDS = [
  "history",
  "input",
  "targets",
  "t-targets",
  "t-schedule",
  "store-schedule",
  "settings",
  "therapist-manager",
  "logs",
  "audit",
  "notification",
];

const DIRECTOR_RESTRICTED_VIEWS = Object.fromEntries(
  DIRECTOR_RESTRICTED_VIEW_IDS.map((viewId) => [
    viewId,
    VIEW_ACTIVITY_LABELS[viewId] || viewId,
  ])
);

// ★ 讀取節流 v1：把大型資料源限制在真正需要的頁面。
// Annual data activation / query ownership 已由 useAnnualDataAuthority 統一管理；
// 月度明細只供 Dashboard / 排行 / 區域 / 店家分析 / 檢核 / 修正使用。
// 日報輸入、系統設定、登入監控、目標設定等頁面不應背景常駐讀整月或全年資料。
const MONTHLY_REPORT_DATA_VIEWS = new Set(["dashboard", "regional", "ranking", "store-analysis", "audit", "history"]);

// ★ 讀取節流 v2：拆開「店日報」與「管理師日報」監聽。
// regional / ranking / store-analysis 只需要店日報，不應同步常駐讀 therapist_daily_reports。
// Dashboard 預設店鋪模式時也先不讀管理師日報；切到人員績效才啟動。
// HistoryView owns its own user-triggered date-range getDocs query.
const MONTHLY_DAILY_REPORT_DATA_VIEWS = new Set(["dashboard", "regional", "ranking", "store-analysis", "audit"]);
// P2-A2.4B4：只有廣域 current-month store consumers 允許切到 store-month Projection。
// Audit / Daily 維持 Raw SoT；Store Analysis 選定單店後也維持既有小範圍 Raw query。
const CURRENT_STORE_MONTH_PROJECTION_VIEWS = new Set(["dashboard", "regional", "ranking", "store-analysis"]);
const OPERATIONAL_FORMAL_LIFECYCLE_VIEWS = new Set(["dashboard", "regional", "ranking", "daily", "audit", "store-analysis", "annual", "targets", "history"]);
const HISTORICAL_SUMMARY_READINESS_RECOVERY_DELAY_MS = 10_000;
// HistoryView also owns therapist history through the same scoped, user-triggered query flow.
const MONTHLY_THERAPIST_REPORT_DATA_VIEWS = new Set(["audit"]);


export default function App() {
  const [user, setUser] = useState(null);
  const [userRole, setUserRole] = useState(null);
  const [personalReportStatus, setPersonalReportStatus] = useState(null);
  const [currentUser, setCurrentUser] = useState(null);
  const [loading, setLoading] = useState(true);
  const [activeView, setActiveView] = useState("dashboard");
  const [dashboardViewMode, setDashboardViewMode] = useState("store");
  const [storeAnalysisSelectedStore, setStoreAnalysisSelectedStore] = useState("");
  const [auditType, setAuditType] = useState("daily");
  const [isSidebarOpen, setSidebarOpen] = useState(true);
  const [toast, setToast] = useState(null);
  const [loginSecurityNotice, setLoginSecurityNotice] = useState(null);
  const [emergencyMasterPassword, setEmergencyMasterPassword] = useState("");
  const [isEmergencyUnlocking, setIsEmergencyUnlocking] = useState(false);
  const [confirmModal, setConfirmModal] = useState({ isOpen: false, title: "", message: "", onConfirm: null });
  const [globalSearchTerm, setGlobalSearchTerm] = useState("");
  const [currentBrandId, setCurrentBrandId] = useState("cyj");
  const [hasSelectedBrand, setHasSelectedBrand] = useState(false);
  const [dailyLoginCount, setDailyLoginCount] = useState(0);
  const [yesterdayLoginCount, setYesterdayLoginCount] = useState(0);
  const [deviceApprovalSummary, setDeviceApprovalSummary] = useState({
    myPendingCount: 0,
    brandPendingCount: 0,
    adminAssistancePendingCount: 0,
    adminAssistancePendingItems: [],
    latestAdminAssistanceRequestId: "",
    latestAdminAssistanceUserName: "",
    latestAdminAssistanceRole: "",
    latestAdminAssistanceDevice: "",
    latestAdminAssistanceAtText: "",
    adminAssistanceSummaryReady: false,
    adminAssistanceSummaryError: "",
    latestUserName: "",
    latestDevice: "",
    latestAtText: "",
  });
  const [isDeviceApprovalPanelOpen, setIsDeviceApprovalPanelOpen] = useState(false);
  const [guidedDeviceApprovalRequestId, setGuidedDeviceApprovalRequestId] = useState("");
  // ★ 最高管理者 Security Action Card：只提醒「需要主管協助」的正式模式待確認申請。
  const [superAdminDeviceNotice, setSuperAdminDeviceNotice] = useState(null);
  const [superAdminApprovalFocusId, setSuperAdminApprovalFocusId] = useState("");
  const superAdminNoticeSeenRef = useRef(new Set());
  const superAdminNoticeResolveTimerRef = useRef(null);
  const [pendingDeviceLogin, setPendingDeviceLogin] = useState(null);
  const pendingDeviceLoginRef = useRef(null);
  // 僅保存在目前頁面記憶體中，供需要較高權限的裝置確認動作再次向後端驗證。
  // 不寫入 Firestore / localStorage / sessionStorage。
  const securitySessionCredentialRef = useRef("");
  // P0-B1B2：Custom Token 只存在 Firebase Auth 記憶體／SDK session；
  // 這個 ref 只保留非敏感 application identity metadata，不保存 token。
  const applicationSessionIdentityRef = useRef(null);
  const [applicationSessionIdentity, setApplicationSessionIdentity] = useState(null);
  // Reload restoration is deliberately staged.  Claims are verified first, then
  // the existing authority reader must succeed before the role shell is shown.
  // Neither a password nor a Custom Token is retained here.
  const applicationSessionRestoreRequestRef = useRef(0);
  // One in-memory owner for interactive Custom Token login.  It exists before
  // signInWithCustomToken so the Auth observer can distinguish that flow from
  // a genuine persisted-session restoration without storing secrets.
  const interactiveLoginAttemptRef = useRef({ epoch: 0, current: null, retiredUids: new Set() });
  const bootstrapAuthInFlightRef = useRef(false);
  const [pendingApplicationSessionRestore, setPendingApplicationSessionRestore] = useState(null);
  const activityPermissionRequestRef = useRef(0);
  // Permissions are brand- and verified-principal-scoped. This publication
  // epoch prevents a late read/save response from replacing a newer context.
  const permissionPublicationEpochRef = useRef(0);
  const [permissionContext, setPermissionContext] = useState({
    status: "unready",
    brandId: "",
    principalKey: "",
    requestEpoch: 0,
    requestType: "",
    revision: 0,
  });
  const [activityPermissionReadiness, setActivityPermissionReadiness] = useState({
    status: "unready",
    brandId: "",
    roleId: "",
    principalKey: "",
    runtimeEpoch: ACTIVITY_PERMISSION_RUNTIME_EPOCH,
  });
  const permissionAuthorityRevisionRef = useRef({ brandId: "", principalKey: "", revision: 0 });
  const [currentDeviceTrust, setCurrentDeviceTrust] = useState({
    status: "checking",
    label: "裝置狀態確認中",
    deviceShort: "",
    deviceId: "",
    approvalRequestId: "",
  });

  const [isUpdating, setIsUpdating] = useState(false);
  const [updateFailed, setUpdateFailed] = useState(false);
  const updateInFlightRef = useRef(false);
  const pendingUpdateMarkerRef = useRef(null);
  const [publishedSystemVersion, setPublishedSystemVersion] = useState("");
  const [publishedSystemRelease, setPublishedSystemRelease] = useState({
    version: "",
    releaseSourceCommit: "",
    entryAsset: "",
    revision: 0,
  });
  const [isOnline, setIsOnline] = useState(navigator.onLine);
  const [isPageVisible, setIsPageVisible] = useState(() =>
    typeof document === "undefined" ? true : document.visibilityState !== "hidden"
  );

  const currentBrand = useMemo(() => BRANDS.find(b => b.id === currentBrandId) || BRANDS[0], [currentBrandId]);
  const currentBrandIdRef = useRef(currentBrandId);

  useEffect(() => {
    currentBrandIdRef.current = currentBrandId;
  }, [currentBrandId]);

  const hasVerifiedApplicationSession = useMemo(() => {
    const identity = applicationSessionIdentity || {};
    const brandId = String(currentBrandId || "").trim().toLowerCase();
    const roleId = String(userRole || "").trim().toLowerCase();
    const identityBrandId = String(identity.brandId || "").trim().toLowerCase();
    const identityRoleId = String(identity.roleId || "").trim().toLowerCase();
    const identityUid = String(identity.uid || "").trim();
    const identityAccountId = String(identity.accountId || "").trim();

    return Boolean(
      identityUid &&
      identityAccountId &&
      brandId &&
      roleId &&
      identityBrandId === brandId &&
      identityRoleId === roleId
    );
  }, [applicationSessionIdentity, currentBrandId, userRole]);

  useEffect(() => {
    if (!hasVerifiedApplicationSession) setPersonalReportStatus(null);
  }, [hasVerifiedApplicationSession]);

  const getReadMeta = useCallback((label = "") => ({
    label,
    role: userRole || "guest",
    brand: currentBrandId,
    view: activeView,
    userName: currentUser?.name || userRole || "unknown",
  }), [userRole, currentBrandId, activeView, currentUser]);

  // ★ 穩定版讀取追蹤資訊：
  // 高流量的即時監聽不應該因為 activeView 切換而重新建立。
  // 這個 ref 讓監聽 callback 仍可取得最新畫面資訊，但不把 activeView 放進監聽依賴。
  const readMetaRef = useRef({
    role: userRole || "guest",
    brand: currentBrandId,
    view: activeView,
    userName: currentUser?.name || userRole || "unknown",
  });

  const readTrackerConfigRef = useRef({
    mode: "off",
    scheduleEnabled: false,
    scheduleMode: "global",
    startTime: "19:00",
    endTime: "07:00",
    timezone: "Asia/Taipei",
  });
  const [readTrackerConfigState, setReadTrackerConfigState] = useState(readTrackerConfigRef.current);

  useEffect(() => {
    readMetaRef.current = {
      role: userRole || "guest",
      brand: currentBrandId,
      view: activeView,
      userName: currentUser?.name || userRole || "unknown",
    };
  }, [userRole, currentBrandId, activeView, currentUser]);

  const getStableReadMeta = useCallback((label = "") => ({
    label,
    ...readMetaRef.current,
  }), []);

  // Target editor owns the scoped monthly_targets read. Keep read-tracker metadata in App
  // so the existing observability stream can compare pre/post optimization under the same label.
  const trackTargetEditorRead = useCallback((mode = "live", snapshot = null) => {
    if (!snapshot) return;
    const label = mode === "legacy-fallback"
      ? "monthly_targets_legacy_fallback"
      : "monthly_targets_live";
    trackSnapshotRead(label, snapshot, getStableReadMeta(label));
  }, [getStableReadMeta]);

  const handleSwitchBrand = (brandId) => {
    const nextBrandId = String(brandId || "").trim().toLowerCase();
    const activeIdentity = applicationSessionIdentityRef.current;

    if (nextBrandId && nextBrandId !== String(currentBrandIdRef.current || "").trim().toLowerCase()) {
      const attemptState = interactiveLoginAttemptRef.current;
      if (attemptState.current?.uid) attemptState.retiredUids.add(attemptState.current.uid);
      attemptState.current = null;
      attemptState.epoch += 1;
      applicationSessionRestoreRequestRef.current += 1;
      permissionPublicationEpochRef.current += 1;
      setPermissionContext({ status: "unready", brandId: "", principalKey: "", requestEpoch: permissionPublicationEpochRef.current, requestType: "", revision: 0 });
    }

    // An application identity is scoped to one brand.  Never carry a persisted
    // Custom Token principal into a different brand selection.
    if (activeIdentity && nextBrandId && nextBrandId !== activeIdentity.brandId) {
      applicationSessionIdentityRef.current = null;
      setApplicationSessionIdentity(null);
      setPendingApplicationSessionRestore(null);
      securitySessionCredentialRef.current = "";
      setUserRole(null);
      setCurrentUser(null);
      setActiveView("dashboard");
      setCurrentDeviceTrust({
        status: "checking",
        label: "裝置狀態確認中",
        deviceShort: "",
        deviceId: "",
        approvalRequestId: "",
      });
      signInAnonymously(auth).catch((error) => {
        console.warn("品牌切換後建立匿名登入工作階段失敗:", error);
        signOut(auth).catch((signOutError) => console.warn("品牌切換登出失敗:", signOutError));
      });
    }

    currentBrandIdRef.current = nextBrandId || currentBrandIdRef.current;
    setCurrentBrandId(nextBrandId || "cyj");
    setHasSelectedBrand(true);
  };

  const getCollectionPath = useCallback((collectionName) => {
    return currentBrand.pathType === 'legacy' ? collection(db, "artifacts", appId, "public", "data", collectionName) : collection(db, "brands", currentBrand.id, collectionName);
  }, [currentBrand]);

  const getDocPath = useCallback((docName) => {
    return currentBrand.pathType === 'legacy' ? doc(db, "artifacts", appId, "public", "data", "global_settings", docName) : doc(db, "brands", currentBrand.id, "settings", docName);
  }, [currentBrand]);

  const getSecuritySummaryDocPath = useCallback((docName = "device_alerts") => {
    return currentBrand.pathType === "legacy"
      ? doc(db, "artifacts", appId, "public", "data", "security_summary", docName)
      : doc(db, "brands", currentBrand.id, "security_summary", docName);
  }, [currentBrand]);

  const currentSecurityAccountRawId = useMemo(() => (
    String(currentUser?.securityAccountId || currentUser?.id || currentUser?.accountId || currentUser?.name || userRole || "").trim()
  ), [currentUser, userRole]);

  const currentSecurityAccountId = useMemo(() => (
    sanitizeSecurityKey(currentSecurityAccountRawId)
  ), [currentSecurityAccountRawId]);

  const currentSecurityAccountKey = useMemo(() => (
    userRole && currentSecurityAccountId
      ? sanitizeSecurityKey(`${currentBrandId}_${userRole}_${currentSecurityAccountId}`)
      : ""
  ), [currentBrandId, userRole, currentSecurityAccountId]);

  const isDeviceSecuritySuperAdmin = Boolean(
    userRole === "director" && (
      currentUser?.directorLevel === "super_admin" ||
      currentUser?.isSuperAdmin === true ||
      currentUser?.isMasterLogin === true
    )
  );

  // 新版 Header 只監聽極小的待確認摘要，不再為了紅色數字讀完整 account_devices。
  useEffect(() => {
    if (!userRole || !currentUser || !currentSecurityAccountKey) {
      setDeviceApprovalSummary({
        myPendingCount: 0,
        brandPendingCount: 0,
        adminAssistancePendingCount: 0,
        adminAssistancePendingItems: [],
        latestAdminAssistanceRequestId: "",
        latestAdminAssistanceUserName: "",
        latestAdminAssistanceRole: "",
        latestAdminAssistanceDevice: "",
        latestAdminAssistanceAtText: "",
        adminAssistanceSummaryReady: false,
        adminAssistanceSummaryError: "",
        latestUserName: "",
        latestDevice: "",
        latestAtText: "",
      });
      return undefined;
    }

    // 品牌／帳號切換後，先清空上一個 Security Summary，再等待目前 scope 的既有 listener 回填。
    // Action Center 因此不會短暫重用上一品牌的主管待辦數。
    setDeviceApprovalSummary((prev) => ({
      ...prev,
      brandPendingCount: 0,
      adminAssistancePendingCount: 0,
      adminAssistancePendingItems: [],
      latestAdminAssistanceRequestId: "",
      latestAdminAssistanceUserName: "",
      latestAdminAssistanceRole: "",
      latestAdminAssistanceDevice: "",
      latestAdminAssistanceAtText: "",
      adminAssistanceSummaryReady: false,
      adminAssistanceSummaryError: "",
    }));

    const unsubscribers = [];
    const myInboxRef = doc(getCollectionPath("device_approval_inbox"), currentSecurityAccountKey);
    unsubscribers.push(onSnapshot(myInboxRef, (snap) => {
      const data = snap.exists() ? snap.data() || {} : {};
      setDeviceApprovalSummary((prev) => ({
        ...prev,
        myPendingCount: Math.max(0, Number(data.pendingCount || 0)),
      }));
    }, (error) => console.warn("讀取我的新裝置提醒失敗:", error)));

    if (isDeviceSecuritySuperAdmin) {
      unsubscribers.push(onSnapshot(getSecuritySummaryDocPath("device_approvals"), (snap) => {
        const data = snap.exists() ? snap.data() || {} : {};
        const adminAssistancePendingItems = Array.isArray(data.adminAssistancePendingItems)
          ? data.adminAssistancePendingItems.filter((item) => item && item.requestId).slice(0, 50)
          : [];
        setDeviceApprovalSummary((prev) => ({
          ...prev,
          brandPendingCount: Math.max(0, Number(data.pendingCount || 0)),
          adminAssistancePendingCount: Math.max(0, Number(data.adminAssistancePendingCount || 0)),
          adminAssistancePendingItems,
          latestAdminAssistanceRequestId: data.latestAdminAssistanceRequestId || "",
          latestAdminAssistanceUserName: data.latestAdminAssistanceUserName || "",
          latestAdminAssistanceRole: data.latestAdminAssistanceRole || "",
          latestAdminAssistanceDevice: data.latestAdminAssistanceDevice || "",
          latestAdminAssistanceAtText: data.latestAdminAssistanceAtText || "",
          adminAssistanceSummaryReady: true,
          adminAssistanceSummaryError: "",
          latestUserName: data.latestUserName || "",
          latestDevice: data.latestDevice || "",
          latestAtText: data.latestAtText || data.updatedAtText || "",
        }));
      }, (error) => {
        console.warn("讀取待確認裝置摘要失敗:", error);
        setDeviceApprovalSummary((prev) => ({
          ...prev,
          adminAssistanceSummaryReady: true,
          adminAssistanceSummaryError: error?.message || "security summary unavailable",
        }));
      }));
    } else {
      setDeviceApprovalSummary((prev) => ({
        ...prev,
        brandPendingCount: 0,
        adminAssistancePendingCount: 0,
        adminAssistancePendingItems: [],
        latestAdminAssistanceRequestId: "",
        latestAdminAssistanceUserName: "",
        latestAdminAssistanceRole: "",
        latestAdminAssistanceDevice: "",
        latestAdminAssistanceAtText: "",
        adminAssistanceSummaryReady: false,
        adminAssistanceSummaryError: "",
      }));
    }

    return () => unsubscribers.forEach((unsubscribe) => unsubscribe?.());
  }, [userRole, currentUser, currentSecurityAccountKey, isDeviceSecuritySuperAdmin, getCollectionPath, getSecuritySummaryDocPath]);

  const openDeviceApprovalPanel = useCallback(() => {
    // 從 Header Badge 手動進入時顯示完整待確認清單，不鎖定特定提醒案件。
    setSuperAdminApprovalFocusId("");
    setIsDeviceApprovalPanelOpen(true);
  }, []);

  useEffect(() => {
    const handler = (event) => {
      const detail = event?.detail || {};
      if (!detail.deviceShort && !detail.deviceId) return;

      setCurrentDeviceTrust((prev) => {
        const isSameDevice =
          (detail.deviceId && prev.deviceId && detail.deviceId === prev.deviceId) ||
          (detail.deviceShort && prev.deviceShort && detail.deviceShort === prev.deviceShort);

        if (!isSameDevice) return prev;

        const isBlocked = detail.status === "blocked" || detail.source === "manual_blocked";
        const isTrusted = detail.status === "trusted" || detail.trusted === true;
        const isObserving = detail.status === "observing" || detail.source === "manual_observing";
        const isReverifyRequired = detail.status === "reverify_required" || detail.source === "manual_reverify_required";
        const nextStatus = isBlocked
          ? "blocked"
          : isTrusted
            ? "trusted"
            : isReverifyRequired
              ? "reverify_required"
              : isObserving
                ? "observing"
                : "new";
        const nextLabel = nextStatus === "blocked"
          ? "⛔ 此裝置已停用"
          : nextStatus === "trusted"
            ? "🛡 目前裝置已信任"
            : nextStatus === "reverify_required"
              ? "⚠ 主管要求重新驗證"
              : nextStatus === "observing"
                ? "⚠ 新裝置待觀察"
                : "⚠ 新裝置待確認";
        return {
          ...prev,
          status: nextStatus,
          label: nextLabel,
          deviceShort: detail.deviceShort || prev.deviceShort,
          deviceId: detail.deviceId || prev.deviceId,
          approvalRequestId: ["trusted", "blocked", "observing", "reverify_required"].includes(nextStatus) ? "" : prev.approvalRequestId,
        };
      });
    };

    window.addEventListener("cyj_device_trust_updated", handler);
    return () => window.removeEventListener("cyj_device_trust_updated", handler);
  }, []);

  // Monitor 模式下，新裝置已經能進入系統，因此要額外同步「目前這台裝置」的確認結果。
  // iPhone / Safari 私密瀏覽可能暫停背景 request listener；因此採三層同步：
  // 1. request 即時監聽；2. 我的待確認數歸零時主動確認一次；3. 回到前景時再確認一次。
  // 全程只讀目前這一筆 request，不讀完整裝置歷史，也不做固定秒數輪詢。
  const deviceApprovalReconcileRef = useRef({
    inFlight: false,
    lastRequestId: "",
    lastCheckedAt: 0,
  });
  const previousMyPendingCountRef = useRef(0);

  const applyCurrentDeviceApprovalResult = useCallback((requestId, data = {}) => {
    const requestStatus = String(data?.status || "pending");

    if (requestStatus === "approved") {
      setCurrentDeviceTrust((prev) => {
        if (String(prev?.approvalRequestId || "") !== String(requestId || "")) return prev;
        return {
          ...prev,
          status: "trusted",
          label: "🛡 目前裝置已信任",
          approvalRequestId: "",
        };
      });
      return true;
    }

    if (["observing", "reverify_required", "blocked", "rejected", "expired"].includes(requestStatus)) {
      setCurrentDeviceTrust((prev) => {
        if (String(prev?.approvalRequestId || "") !== String(requestId || "")) return prev;

        if (requestStatus === "blocked") {
          return {
            ...prev,
            status: "blocked",
            label: "⛔ 此裝置已停用",
            approvalRequestId: "",
          };
        }

        if (requestStatus === "reverify_required") {
          return {
            ...prev,
            status: "reverify_required",
            label: "⚠ 主管要求重新驗證",
            approvalRequestId: "",
          };
        }

        if (requestStatus === "observing") {
          return {
            ...prev,
            status: "observing",
            label: "⚠ 新裝置待觀察",
            approvalRequestId: "",
          };
        }

        return {
          ...prev,
          status: prev.status === "suspicious" ? "suspicious" : "new",
          label: prev.status === "suspicious" ? "⚠ 需要管理者確認" : "⚠ 新裝置待確認",
          approvalRequestId: "",
        };
      });
      return true;
    }

    return false;
  }, []);

  const refreshCurrentDeviceApprovalStatus = useCallback(async (reason = "foreground") => {
    const requestId = String(currentDeviceTrust?.approvalRequestId || "").trim();
    const shouldRefresh = Boolean(
      userRole &&
      currentUser &&
      requestId &&
      ["new", "suspicious"].includes(currentDeviceTrust?.status)
    );
    if (!shouldRefresh) return false;

    const state = deviceApprovalReconcileRef.current;
    const now = Date.now();

    // visibilitychange + focus + pageshow 可能在極短時間內連續觸發，只允許一次小型確認讀取。
    if (state.inFlight) return false;
    if (state.lastRequestId === requestId && now - Number(state.lastCheckedAt || 0) < 1200) return false;

    state.inFlight = true;
    state.lastRequestId = requestId;
    state.lastCheckedAt = now;

    try {
      const requestRef = doc(getCollectionPath("device_approval_requests"), requestId);
      const snap = await getDoc(requestRef);
      if (!snap.exists()) return false;
      return applyCurrentDeviceApprovalResult(requestId, snap.data() || {});
    } catch (error) {
      console.warn(`重新確認目前裝置狀態失敗 (${reason}):`, error);
      return false;
    } finally {
      state.inFlight = false;
    }
  }, [
    userRole,
    currentUser,
    currentDeviceTrust?.approvalRequestId,
    currentDeviceTrust?.status,
    getCollectionPath,
    applyCurrentDeviceApprovalResult,
  ]);

  useEffect(() => {
    const requestId = String(currentDeviceTrust?.approvalRequestId || "").trim();
    const shouldWatch = Boolean(
      userRole &&
      currentUser &&
      requestId &&
      ["new", "suspicious"].includes(currentDeviceTrust?.status)
    );
    if (!shouldWatch) return undefined;

    const requestRef = doc(getCollectionPath("device_approval_requests"), requestId);
    return onSnapshot(requestRef, (snap) => {
      if (!snap.exists()) return;
      applyCurrentDeviceApprovalResult(requestId, snap.data() || {});
    }, (error) => {
      console.warn("同步目前裝置確認結果失敗:", error);
    });
  }, [
    userRole,
    currentUser,
    currentDeviceTrust?.approvalRequestId,
    currentDeviceTrust?.status,
    getCollectionPath,
    applyCurrentDeviceApprovalResult,
  ]);

  // 實測上 iPhone 私密瀏覽的「待確認數」會先即時歸零，因此把 1 -> 0 當成一次性 reconciliation 訊號。
  // 這不是輪詢，只在真的有待確認紀錄被處理完成時多讀目前 request 一次。
  useEffect(() => {
    const nextCount = Math.max(0, Number(deviceApprovalSummary?.myPendingCount || 0));
    const previousCount = Math.max(0, Number(previousMyPendingCountRef.current || 0));
    previousMyPendingCountRef.current = nextCount;

    const currentRequestId = String(currentDeviceTrust?.approvalRequestId || "").trim();
    const stillWaiting = Boolean(
      currentRequestId &&
      ["new", "suspicious"].includes(currentDeviceTrust?.status)
    );

    if (previousCount > 0 && nextCount === 0 && stillWaiting) {
      refreshCurrentDeviceApprovalStatus("pending-count-cleared");
    }
  }, [
    deviceApprovalSummary?.myPendingCount,
    currentDeviceTrust?.approvalRequestId,
    currentDeviceTrust?.status,
    refreshCurrentDeviceApprovalStatus,
  ]);

  // 手機瀏覽器從背景回到前景時主動確認目前這一筆 request。
  // Safari / PWA 可能以 visibilitychange、focus 或 pageshow 任一事件恢復，因此三者都接，內部已有 1.2 秒去重。
  useEffect(() => {
    if (typeof window === "undefined" || typeof document === "undefined") return undefined;

    const refreshIfVisible = () => {
      if (document.visibilityState === "hidden") return;
      refreshCurrentDeviceApprovalStatus("foreground");
    };

    const handleVisibilityChange = () => {
      if (document.visibilityState === "visible") refreshIfVisible();
    };

    document.addEventListener("visibilitychange", handleVisibilityChange);
    window.addEventListener("focus", refreshIfVisible);
    window.addEventListener("pageshow", refreshIfVisible);

    return () => {
      document.removeEventListener("visibilitychange", handleVisibilityChange);
      window.removeEventListener("focus", refreshIfVisible);
      window.removeEventListener("pageshow", refreshIfVisible);
    };
  }, [refreshCurrentDeviceApprovalStatus]);

  useEffect(() => {
    const handleDashboardViewModeChanged = (event) => {
      const nextMode = event?.detail?.viewMode;
      if (nextMode === "store" || nextMode === "therapist") {
        setDashboardViewMode((prev) => (prev === nextMode ? prev : nextMode));
      }
    };

    window.addEventListener("cyj_dashboard_view_mode_changed", handleDashboardViewModeChanged);
    return () => window.removeEventListener("cyj_dashboard_view_mode_changed", handleDashboardViewModeChanged);
  }, []);

  useEffect(() => {
    const handleStoreAnalysisStoreChanged = (event) => {
      const nextStore = String(event?.detail?.selectedStore || "").trim();
      setStoreAnalysisSelectedStore((prev) => (prev === nextStore ? prev : nextStore));
    };

    window.addEventListener("cyj_store_analysis_selected_store_changed", handleStoreAnalysisStoreChanged);
    return () => window.removeEventListener("cyj_store_analysis_selected_store_changed", handleStoreAnalysisStoreChanged);
  }, []);

  const [rawData, setRawData] = useState([]); 
  const [monthlyTargetSummary, setMonthlyTargetSummary] = useState(null); // ★ monthly_targets_summary/{yearMonth}：Dashboard 目標資料輕量即時來源
  const [monthlyTargetReadState, setMonthlyTargetReadState] = useState({ brandId: "", yearMonth: "", status: "loading" });
  const [monthlyTargetRetry, setMonthlyTargetRetry] = useState(0);
  const retryMonthlyTargetSummary = useCallback(() => setMonthlyTargetRetry((value) => value + 1), []);
  const [currentLifecycleMasterState, setCurrentLifecycleMasterState] = useState({
    brandId: "",
    ready: false,
    data: null,
    error: null,
  });
  const [currentDashboardSummary, setCurrentDashboardSummary] = useState(null); // ★ 報表 summary-first：Ranking / Regional / Dashboard 共用單一來源
  const [currentRankingsSummary, setCurrentRankingsSummary] = useState(null);
  const [currentReportSummaryReady, setCurrentReportSummaryReady] = useState(false);
  const [currentReportSummaryReadyYearMonth, setCurrentReportSummaryReadyYearMonth] = useState("");
  const [currentReportSummaryReadyBrandId, setCurrentReportSummaryReadyBrandId] = useState("");
  const [currentSummaryRecalcFlagState, setCurrentSummaryRecalcFlagState] = useState({
    brandId: "",
    yearMonth: "",
    ready: false,
    data: null,
    error: null,
  });
  // ★ 歷史月份 dirty-triggered refresh：Summary 失效時只重新抓取該月份明細一次，
  // 不恢復歷史月份長駐 onSnapshot，兼顧資料正確性與 reads。
  const [historicalDetailRefreshToken, setHistoricalDetailRefreshToken] = useState(0);
  const [historicalDetailRefreshState, setHistoricalDetailRefreshState] = useState({
    yearMonth: "",
    status: "idle", // idle | requested | loading | ready | error
    lastDirtyAtText: "",
    requestedAtText: "",
    loadedAtText: "",
    error: "",
  });
  const [targets, setTargets] = useState({ newASP: null, trafficASP: 1200, benchmarks: {} });
  const [managers, setManagers] = useState({});
  const [managerOrder, setManagerOrder] = useState([]); // ★ 穩定區長排序來源：org_structure.managerOrder
  const [storeAccounts, setStoreAccounts] = useState([]);
  const [managerAuth, setManagerAuth] = useState({});
  const [permissions, setPermissions] = useState(DEFAULT_PERMISSIONS);
  const [therapists, setTherapists] = useState([]);
  const [directorAuth, setDirectorAuth] = useState({});
  const [trainerAuth, setTrainerAuth] = useState({ accounts: {}, trainerOrder: [] });
  const [loginDirectory, setLoginDirectory] = useState(EMPTY_LOGIN_DIRECTORY);
  const [adminCredentialSourceState, setAdminCredentialSourceState] = useState({
    status: "idle", // idle | loading | ready | error
    brandId: "",
    view: "",
    error: "",
  });
  const [therapistReports, setTherapistReports] = useState([]); 
  const [therapistSchedules, setTherapistSchedules] = useState({}); 
  const [therapistTargets, setTherapistTargets] = useState({});
  const [therapistSchedulesLoad, setTherapistSchedulesLoad] = useState({ brandId: "", year: "", status: "idle" });
  const [therapistTargetsLoad, setTherapistTargetsLoad] = useState({ brandId: "", year: "", status: "idle" });
  const [auditExclusions, setAuditExclusions] = useState([]);
  const [systemExclusionState, setSystemExclusionState] = useState({
    ready: false, brandId: "", version: "system-exclusion-v1", revision: 0, stores: [], storeSet: new Set(), legacy: true,
  });
  // ★ 期間式代理與托管：獨立於正式 org_structure，不改寫正式隸屬。
  const [delegations, setDelegations] = useState([]);
  const [delegationDateKey, setDelegationDateKey] = useState(() => getLocalDateString());

  const [securityConfig, setSecurityConfig] = useState(DEFAULT_SECURITY_CONFIG);
  const [featureFlags, setFeatureFlags] = useState(DEFAULT_FEATURE_FLAGS);

  useEffect(() => {
    setAuditExclusions([]);
    setSystemExclusionState({
      ready: false, brandId: String(currentBrandId || "").toLowerCase(), version: "system-exclusion-v1", revision: 0, stores: [], storeSet: new Set(), legacy: true,
    });
  }, [currentBrandId]);

  // ★ System Exclusion authority：單文件、品牌隔離、event-driven 即時來源。
  // 從 fetchGlobalData 的 optional point-read 拆出，避免一次非必要設定讀取失敗後
  // current/detail Formal authority 永久停在 NOT_READY；也讓多管理者 OCC 更新能即時同步 revision。
  // Reads：每次登入/切品牌初始 1 doc，之後只在 audit_exclusions 真正變更時增加 1 doc；無 polling。
  useEffect(() => {
    const brandId = String(currentBrandId || "").toLowerCase();
    if (!hasVerifiedApplicationSession || !brandId) return undefined;

    const exclusionRef = getDocPath("audit_exclusions");
    const unsubscribe = onSnapshot(
      exclusionRef,
      (snap) => {
        trackReadSource(
          "system_exclusion_authority_live",
          snap.exists() ? 1 : 0,
          getStableReadMeta("system_exclusion_authority_live")
        );
        const nextState = normalizeSystemExclusionState(
          snap.exists() ? (snap.data() || {}) : {},
          brandId,
          { ready: true }
        );
        setSystemExclusionState(nextState);
        setAuditExclusions(nextState.stores);
      },
      (error) => {
        console.error("System Exclusion authority 監聽失敗:", error);
        setSystemExclusionState((prev) => ({
          ...(String(prev?.brandId || "").toLowerCase() === brandId ? prev : {
            brandId,
            version: "system-exclusion-v1",
            revision: 0,
            stores: [],
            storeSet: new Set(),
            legacy: true,
          }),
          ready: false,
          error,
        }));
      }
    );

    return () => unsubscribe();
  }, [hasVerifiedApplicationSession, currentBrandId, getDocPath, getStableReadMeta]);

  // ★ Guided Device Approval：正式模式下，只要「自己的新裝置」正在等待確認，
  // 原本已信任的裝置會主動進入確認流程，不再要求一般使用者自己注意 Header Badge。
  // 先透過極小的 inbox pendingCount 判斷；只有真的有待確認時，才額外查最多 10 筆自己的 pending request。
  const guidedDeviceApprovalLookupRef = useRef({ key: "", inFlight: false });

  useEffect(() => {
    const pendingCount = Math.max(0, Number(deviceApprovalSummary?.myPendingCount || 0));
    const canGuide = Boolean(
      userRole &&
      currentUser &&
      currentSecurityAccountKey &&
      securityConfig?.deviceApprovalMode === "enforce" &&
      currentDeviceTrust?.status === "trusted" &&
      pendingCount > 0
    );

    if (!canGuide) {
      guidedDeviceApprovalLookupRef.current.key = "";
      if (pendingCount === 0 || currentDeviceTrust?.status !== "trusted" || securityConfig?.deviceApprovalMode !== "enforce") {
        setGuidedDeviceApprovalRequestId("");
      }
      return undefined;
    }

    const lookupKey = [
      currentBrandId,
      currentSecurityAccountKey,
      pendingCount,
      currentDeviceTrust?.deviceId || "",
    ].join("|");
    const lookupState = guidedDeviceApprovalLookupRef.current;
    if (lookupState.inFlight || lookupState.key === lookupKey) return undefined;

    lookupState.inFlight = true;
    lookupState.key = lookupKey;
    let cancelled = false;

    (async () => {
      try {
        const pendingQuery = query(
          getCollectionPath("device_approval_requests"),
          where("accountKey", "==", currentSecurityAccountKey),
          where("status", "==", "pending"),
          limit(10)
        );
        const snap = await getDocs(pendingQuery);
        const now = Date.now();
        const actionable = snap.docs
          .map((docSnap) => ({ id: docSnap.id, ...(docSnap.data() || {}) }))
          .filter((request) => (
            request.status === "pending" &&
            Number(request.expiresAtMs || 0) > now &&
            request.selfApprovalAllowed !== false &&
            String(request.deviceId || "") !== String(currentDeviceTrust?.deviceId || "")
          ))
          .sort((a, b) => String(a.requestedAtText || "").localeCompare(String(b.requestedAtText || "")))[0];

        if (cancelled) return;
        if (actionable?.id) {
          // Guided flow 優先於一般抽屜，避免同時出現兩層裝置確認 UI。
          setIsDeviceApprovalPanelOpen(false);
          setGuidedDeviceApprovalRequestId(String(actionable.id));
        } else {
          setGuidedDeviceApprovalRequestId("");
        }
      } catch (error) {
        console.warn("主動新裝置確認載入失敗:", error);
      } finally {
        guidedDeviceApprovalLookupRef.current.inFlight = false;
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [
    userRole,
    currentUser,
    currentSecurityAccountKey,
    currentBrandId,
    securityConfig?.deviceApprovalMode,
    currentDeviceTrust?.status,
    currentDeviceTrust?.deviceId,
    deviceApprovalSummary?.myPendingCount,
    getCollectionPath,
  ]);

  // ★ Highest-admin Security Action Card — Summary-first
  // 後端已把「需要最高管理者協助」的 pending 小佇列直接寫進原本的
  // security_summary/device_approvals。最高管理者沿用既有 summary onSnapshot 即可判斷是否提醒，
  // 不再因 brandPendingCount 變化而額外 query device_approval_requests。
  // 同一 requestId 在同一登入工作階段只主動出現一次；按「稍後處理」後 Badge 仍會保留。
  useEffect(() => {
    const adminPendingCount = Math.max(0, Number(deviceApprovalSummary?.adminAssistancePendingCount || 0));
    const adminItems = Array.isArray(deviceApprovalSummary?.adminAssistancePendingItems)
      ? deviceApprovalSummary.adminAssistancePendingItems
      : [];

    const canNotify = Boolean(
      isDeviceSecuritySuperAdmin &&
      securityConfig?.deviceApprovalMode === "enforce" &&
      currentDeviceTrust?.status === "trusted" &&
      adminPendingCount > 0 &&
      !guidedDeviceApprovalRequestId
    );

    // 已完成狀態交由單筆 request listener 的 2.2 秒完成提示自行收尾，
    // 不因 summary count 先歸零而提前把完成訊息吃掉。
    if (superAdminDeviceNotice?.uiStatus === "resolved") return undefined;

    if (!canNotify) {
      if (!superAdminDeviceNotice && (
        adminPendingCount === 0 ||
        securityConfig?.deviceApprovalMode !== "enforce" ||
        !isDeviceSecuritySuperAdmin
      )) {
        setSuperAdminDeviceNotice(null);
      }
      return undefined;
    }

    // 主管正在完整 Panel 中時，視為已經看到目前這批主管待辦；
    // 記住 requestId，避免關閉 Panel 後又補跳同一批卡片。
    if (isDeviceApprovalPanelOpen) {
      adminItems.forEach((item) => {
        const requestId = String(item?.requestId || "");
        if (requestId) superAdminNoticeSeenRef.current.add(requestId);
      });
      return undefined;
    }

    if (superAdminDeviceNotice) return undefined;

    const actionable = adminItems.find((item) => {
      const requestId = String(item?.requestId || "");
      return requestId && !superAdminNoticeSeenRef.current.has(requestId);
    });
    if (!actionable?.requestId) return undefined;

    const requestId = String(actionable.requestId);
    superAdminNoticeSeenRef.current.add(requestId);
    setSuperAdminDeviceNotice({
      id: requestId,
      requestId,
      status: "pending",
      uiStatus: "pending",
      userName: actionable.userName || deviceApprovalSummary?.latestAdminAssistanceUserName || "使用者",
      role: actionable.role || deviceApprovalSummary?.latestAdminAssistanceRole || "",
      device: actionable.device || "裝置",
      browser: actionable.browser || "瀏覽器",
      os: actionable.os || "-",
      deviceShort: actionable.deviceShort || "",
      requestedAtText: actionable.requestedAtText || deviceApprovalSummary?.latestAdminAssistanceAtText || "",
      loginLocation: { display: actionable.loginLocationDisplay || "位置未確認" },
      hasTrustedApproverDevice: actionable.hasTrustedApproverDevice !== false,
      deviceStatus: actionable.deviceStatus || "new",
      selfApprovalAllowed: false,
      approvalMode: "enforce",
      adminOnly: true,
    });
    return undefined;
  }, [
    currentBrandId,
    isDeviceSecuritySuperAdmin,
    securityConfig?.deviceApprovalMode,
    currentDeviceTrust?.status,
    deviceApprovalSummary?.adminAssistancePendingCount,
    deviceApprovalSummary?.adminAssistancePendingItems,
    deviceApprovalSummary?.latestAdminAssistanceUserName,
    deviceApprovalSummary?.latestAdminAssistanceRole,
    deviceApprovalSummary?.latestAdminAssistanceAtText,
    guidedDeviceApprovalRequestId,
    isDeviceApprovalPanelOpen,
    superAdminDeviceNotice,
  ]);

  // 通知卡顯示期間只監聽「這一筆 request」；如果其他最高管理者先完成，
  // 立刻把卡片轉成「已由 XXX 完成確認」，短暫顯示後自動收起。
  useEffect(() => {
    const requestId = String(superAdminDeviceNotice?.id || "");
    if (!requestId || superAdminDeviceNotice?.uiStatus === "resolved") return undefined;

    const requestRef = doc(getCollectionPath("device_approval_requests"), requestId);
    return onSnapshot(requestRef, (snap) => {
      if (!snap.exists()) {
        setSuperAdminDeviceNotice(null);
        return;
      }

      const data = snap.data() || {};
      const status = String(data.status || "pending");
      if (status === "pending") {
        setSuperAdminDeviceNotice((prev) => (
          prev?.id === requestId ? { ...prev, ...data, id: requestId, uiStatus: "pending" } : prev
        ));
        return;
      }

      const resolvedNotice = {
        ...data,
        id: requestId,
        uiStatus: "resolved",
        resolvedText: getDeviceApprovalResolvedText(data),
      };
      setSuperAdminDeviceNotice(resolvedNotice);

      if (superAdminNoticeResolveTimerRef.current) {
        window.clearTimeout(superAdminNoticeResolveTimerRef.current);
      }
      superAdminNoticeResolveTimerRef.current = window.setTimeout(() => {
        setSuperAdminDeviceNotice((prev) => (prev?.id === requestId ? null : prev));
        superAdminNoticeResolveTimerRef.current = null;
      }, 2200);
    }, (error) => {
      console.warn("最高管理者單筆待確認提醒同步失敗:", error);
    });
  }, [superAdminDeviceNotice?.id, superAdminDeviceNotice?.uiStatus, getCollectionPath]);

  // 切換品牌／帳號時重新建立「本次工作階段已提醒」集合，避免跨品牌沿用狀態。
  useEffect(() => {
    superAdminNoticeSeenRef.current = new Set();
    setSuperAdminDeviceNotice(null);
    setSuperAdminApprovalFocusId("");
    if (superAdminNoticeResolveTimerRef.current) {
      window.clearTimeout(superAdminNoticeResolveTimerRef.current);
      superAdminNoticeResolveTimerRef.current = null;
    }
  }, [currentBrandId, currentSecurityAccountKey]);

  // 元件卸載時清掉短暫完成提示 timer。
  useEffect(() => () => {
    if (superAdminNoticeResolveTimerRef.current) {
      window.clearTimeout(superAdminNoticeResolveTimerRef.current);
    }
  }, []);

  const handleOpenSuperAdminDeviceNotice = useCallback(() => {
    const requestId = String(superAdminDeviceNotice?.id || "");
    if (!requestId) return;
    setSuperAdminApprovalFocusId(requestId);
    setSuperAdminDeviceNotice(null);
    setIsDeviceApprovalPanelOpen(true);
  }, [superAdminDeviceNotice?.id]);

  const handleDismissSuperAdminDeviceNotice = useCallback(() => {
    setSuperAdminDeviceNotice(null);
  }, []);

  // ★ 登入授權名單載入狀態：
  // 名單尚未完整發布前，登入頁只顯示一致的精緻載入畫面，不顯示暫時人數。
  const [accountDirectoryState, setAccountDirectoryState] = useState({
    status: "idle", // idle | loading | refreshing | ready | error
    brandId: "",
    attempt: 0,
    reason: "",
    error: "",
    updatedAtText: "",
  });
  const accountDirectoryStateRef = useRef(accountDirectoryState);
  const accountDirectoryRequestRef = useRef(0);
  const accountDirectoryInFlightRef = useRef(false);
  const organizationReadyBrandRef = useRef("");
  const accountDirectorySummaryRevisionRef = useRef({ brandId: "", revision: 0 });

  const updateAccountDirectoryState = useCallback((updater) => {
    setAccountDirectoryState((previous) => {
      const next = typeof updater === "function" ? updater(previous) : updater;
      accountDirectoryStateRef.current = next;
      return next;
    });
  }, []);

  const [selectedYear, setSelectedYear] = useState(new Date().getFullYear().toString());
  const [selectedMonth, setSelectedMonth] = useState((new Date().getMonth() + 1).toString());
  const selectedCalendarRef = useRef({ year: selectedYear, month: selectedMonth });
  selectedCalendarRef.current = { year: String(selectedYear), month: String(selectedMonth) };
  const activeCalendarViewRef = useRef(activeView);
  activeCalendarViewRef.current = activeView;
  useEffect(() => {
    let previous = calendarPeriod();
    const syncCalendar = () => {
      const next = calendarPeriod();
      if (next.year === previous.year && next.month === previous.month) return;
      // Keep in-progress editing untouched; users may choose another period manually.
      if (shouldFollowCalendar(selectedCalendarRef.current, previous, next) && !["input", "targets", "t-targets", "t-schedule"].includes(activeCalendarViewRef.current)) {
        setSelectedYear(next.year);
        setSelectedMonth(next.month);
      }
      previous = next;
    };
    const timer = window.setInterval(syncCalendar, 60_000);
    window.addEventListener("focus", syncCalendar);
    document.addEventListener("visibilitychange", syncCalendar);
    return () => { window.clearInterval(timer); window.removeEventListener("focus", syncCalendar); document.removeEventListener("visibilitychange", syncCalendar); };
  }, []);

  const directorLevel = currentUser?.directorLevel || currentUser?.adminLevel || (userRole === "director" && String(currentUser?.name || "").includes("Joe") ? "super_admin" : "operation_admin");
  const directorPermissionProfile = useMemo(() => (
    userRole === "director"
      ? resolveDirectorLevelPermissionProfile(permissions, directorLevel)
      : null
  ), [userRole, permissions, directorLevel]);

  const canUseActivityAction = useCallback((action = "view") => evaluateActivityPermissionAccess({
    action,
    permissions,
    readiness: activityPermissionReadiness,
    currentBrandId,
    userRole,
    sessionIdentity: applicationSessionIdentity,
    runtimeEpoch: ACTIVITY_PERMISSION_RUNTIME_EPOCH,
  }), [permissions, activityPermissionReadiness, currentBrandId, userRole, applicationSessionIdentity]);

  const activityPermissionDiagnostic = useMemo(() => {
    const enabled = isLocalActivityPermissionDiagnosticEnabled({
      isDev: import.meta.env.DEV,
      hostname: typeof window === "undefined" ? "" : window.location.hostname,
      diagnosticSwitch: import.meta.env.VITE_DRCYJ_ACTIVITY_PERMISSION_DIAGNOSTIC,
      sessionDiagnosticSwitch: typeof window === "undefined" ? "" : window.sessionStorage?.getItem("DRCYJ_ACTIVITY_PERMISSION_DIAGNOSTIC"),
    });
    if (!enabled) return null;
    return inspectActivityPermissionGate({
      permissions,
      readiness: activityPermissionReadiness,
      permissionContext,
      currentBrandId,
      userRole,
      sessionIdentity: applicationSessionIdentity,
      runtimeEpoch: ACTIVITY_PERMISSION_RUNTIME_EPOCH,
    });
  }, [permissions, activityPermissionReadiness, permissionContext, currentBrandId, userRole, applicationSessionIdentity]);

  const canUseActivityPageEntry = useCallback(() => evaluateActivityPageEntryAccess({
    currentBrandId,
    userRole,
    sessionIdentity: applicationSessionIdentity,
    permissions,
  }), [currentBrandId, userRole, applicationSessionIdentity, permissions]);

  const canAccessSmartForecastView = useMemo(() => canReadSmartForecast({
    identity: applicationSessionIdentity,
    brandId: currentBrandId,
    roleId: userRole,
    permissionContext,
    permissions,
  }), [applicationSessionIdentity, currentBrandId, userRole, permissionContext, permissions]);

  const canDirectorAccessView = useCallback((viewId) => {
    if (viewId === 'annual' && userRole !== 'director') return Array.isArray(permissions?.[userRole]) && permissions[userRole].includes('annual');
    if (viewId === "smart-forecast") return canAccessSmartForecastView;
    if (viewId === "activity-plans") return canUseActivityPageEntry() || canUseActivityAction("view");
    if (viewId === "therapist-manager" && userRole === "trainer") {
      return (
        Array.isArray(permissions?.trainer) &&
        permissions.trainer.includes("therapist-manager")
      );
    }
    if (userRole !== "director") return true;
    if (currentUser?.isMasterLogin === true) return true;
    if (!directorPermissionProfile?.allowedViews) return true;
    return directorPermissionProfile.allowedViews.has(viewId);
  }, [userRole, currentUser?.isMasterLogin, directorPermissionProfile, permissions, canUseActivityPageEntry, canUseActivityAction, canAccessSmartForecastView]);

  const navigationPermissions = useMemo(() => {
    if (!userRole || !(canUseActivityPageEntry() || canUseActivityAction("view"))) return permissions;
    return { ...permissions, [userRole]: [...new Set([...(permissions?.[userRole] || []), "activity-plans"])] };
  }, [permissions, userRole, canUseActivityPageEntry, canUseActivityAction]);

  // Fail closed for Activity Plan on every brand/account/permission transition.
  // A master may see an empty shell, but actions are only published after the
  // exact identity-scoped authority read is ready.
  const activityPlanActionGrants = useMemo(() =>
    ["view", "create", "edit", "publish", "changeTarget", "changeStores", "extend", "terminate", "close", "approveCloseRevision"].filter((action) => canUseActivityAction(action)),
  [canUseActivityAction]);
  const activityPageContextPermissions = useMemo(() => {
    if (!userRole) return permissions;
    return {
      ...permissions,
      activitySalesActionsByRole: {
        ...(permissions?.activitySalesActionsByRole || {}),
        [userRole]: activityPlanActionGrants,
      },
    };
  }, [permissions, userRole, activityPlanActionGrants]);

  const therapistModuleEnabled = featureFlags?.therapistModuleEnabled !== false;

  useEffect(() => {
    if (!therapistModuleEnabled) {
      if (dashboardViewMode === "therapist") setDashboardViewMode("store");
      if (auditType === "therapist-daily" || auditType === "therapist-target") setAuditType("daily");
      if (activeView === "t-targets" || activeView === "t-schedule" || activeView === "therapist-manager") {
        setActiveView("dashboard");
      }
    }
  }, [therapistModuleEnabled, dashboardViewMode, auditType, activeView]);

  const handleProtectedSetActiveView = useCallback((nextView) => {
    if (!canDirectorAccessView(nextView)) {
      const viewLabel = DIRECTOR_RESTRICTED_VIEWS[nextView] || VIEW_ACTIVITY_LABELS[nextView] || "此功能";
      setToast({
        message: `${directorPermissionProfile?.label || "目前權限"}無法使用「${viewLabel}」`,
        type: "error",
      });
      setActiveView("dashboard");
      return;
    }
    setActiveView(nextView);
  }, [canDirectorAccessView, directorPermissionProfile?.label]);

  const openDailyAudit = useCallback(() => {
    setAuditType("daily");
    handleProtectedSetActiveView("audit");
  }, [handleProtectedSetActiveView]);

  useEffect(() => {
    if (!userRole) return;
    if (activeView === "activity-plans" && !canDirectorAccessView(activeView)) {
      setToast({ message: "目前帳號未開放活動方案查看權限", type: "error" });
      setActiveView("dashboard");
      return;
    }
    if (userRole !== "director") return;
    if (canDirectorAccessView(activeView)) return;

    const viewLabel = DIRECTOR_RESTRICTED_VIEWS[activeView] || VIEW_ACTIVITY_LABELS[activeView] || "此功能";
    setToast({
      message: `${directorPermissionProfile?.label || "目前權限"}無法使用「${viewLabel}」`,
      type: "error",
    });
    setActiveView("dashboard");
  }, [activeView, userRole, canDirectorAccessView, directorPermissionProfile?.label]);

  const canAccessStoreScheduleView = useMemo(() => {
    if (!userRole) return false;
    if (userRole === "director") return canDirectorAccessView("store-schedule");
    return Array.isArray(permissions?.[userRole]) && permissions[userRole].includes("store-schedule");
  }, [userRole, permissions, canDirectorAccessView]);

  useEffect(() => {
    if (activeView !== "store-schedule" || canAccessStoreScheduleView) return;
    setToast({ message: "目前角色尚未開放「店家排休」權限", type: "error" });
    setActiveView("dashboard");
  }, [activeView, canAccessStoreScheduleView]);

  useEffect(() => {
    if (activeView !== "smart-forecast" || canAccessSmartForecastView) return;
    setToast({ message: "目前角色尚未開放「智慧推估」權限", type: "error" });
    setActiveView("dashboard");
  }, [activeView, canAccessSmartForecastView]);

  const selectedYearMonth = useMemo(() => {
    const y = String(selectedYear || "");
    const m = String(selectedMonth || "").padStart(2, "0");
    return y && m ? `${y}-${m}` : "";
  }, [selectedYear, selectedMonth]);

  const isSelectedCurrentMonth = useMemo(() => {
    const now = new Date();
    return Number(selectedYear) === now.getFullYear() && Number(selectedMonth) === now.getMonth() + 1;
  }, [selectedYear, selectedMonth]);

  // Therapist Historical Summary-first:
  // App owns monthly read topology, so it also owns the dedicated therapist_summary loader invocation.
  // The loader itself remains a single-document, historical, view-scoped hook.
  const therapistSummaryState = useDashboardTherapistSummary({
    getCollectionPath,
    brandId: currentBrand?.id,
    selectedYearMonth,
    isSelectedCurrentMonth,
    isTherapistModuleEnabled: therapistModuleEnabled,
    viewMode: hasVerifiedApplicationSession &&
      activeView === "dashboard" &&
      (dashboardViewMode === "therapist" || userRole === "therapist")
      ? "therapist"
      : "store",
  });

  const [inputDate, setInputDate] = useState(() => getCurrentTaipeiReportDate());

  const [showIdleWarning, setShowIdleWarning] = useState(false);
  const [countdown, setCountdown] = useState(60);
  const [isLowPowerMode, setIsLowPowerMode] = useState(false);
  const lastActivityTimeRef = useRef(Date.now()); 
  const isWarningShowingRef = useRef(false);
  const lowPowerToastShownRef = useRef(false);
  const pageViewLogThrottleRef = useRef({});
  const loginSessionLocationRef = useRef(UNKNOWN_LOGIN_LOCATION);

  useEffect(() => {
    const handleOnline = () => setIsOnline(true);
    const handleOffline = () => setIsOnline(false);

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);

    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  // ★ 背景分頁節流：完整目標集合只在目前頁籤可見時保持即時監聽。
  // 回到此頁籤後，Firestore onSnapshot 會重新取得最新資料，不影響目標設定正確性。
  useEffect(() => {
    if (typeof document === "undefined") return undefined;

    const handleVisibilityChange = () => {
      const visible = document.visibilityState !== "hidden";
      setIsPageVisible(visible);

      if (visible) {
        // 返回系統頁籤視為使用者恢復操作，立即結束省流量待機並重新取得最新目標資料。
        lastActivityTimeRef.current = Date.now();
        setIsLowPowerMode(false);
      }
    };

    handleVisibilityChange();
    document.addEventListener("visibilitychange", handleVisibilityChange);

    return () => {
      document.removeEventListener("visibilitychange", handleVisibilityChange);
    };
  }, []);

  const handleStayLoggedIn = useCallback(() => {
    lastActivityTimeRef.current = Date.now();
    isWarningShowingRef.current = false; 
    setShowIdleWarning(false);           
    setCountdown(securityConfig.logoutWarningSeconds || securityConfig.warningSeconds || 60);
  }, [securityConfig]);

  const handleUserActivity = useCallback(() => {

  if (!userRole) return;

    if (isLowPowerMode) {
      setIsLowPowerMode(false);
      trackReadSource("low_power_resume_by_activity", 0, getReadMeta("low_power_resume_by_activity"));
    }

    if (isWarningShowingRef.current) return;
    lastActivityTimeRef.current = Date.now();
  }, [userRole, isLowPowerMode, getReadMeta]); 

  const resolveLoginLocation = useCallback(async (payload = {}) => {
    if (isLocalEmulatorMode) return UNKNOWN_LOGIN_LOCATION;
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 3500);
      const response = await fetch(LOGIN_LOCATION_ENDPOINT, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(removeUndefinedDeep({
          brandId: currentBrandId,
          brandLabel: currentBrand?.label || currentBrandId,
          role: payload.role || "",
          userName: payload.userName || "",
          deviceShort: payload.deviceInfo?.deviceShort || "",
        })),
        signal: controller.signal,
      });
      clearTimeout(timer);

      if (!response.ok) return UNKNOWN_LOGIN_LOCATION;
      const data = await response.json();
      return normalizeLoginLocationPayload(data?.location || {});
    } catch (error) {
      console.warn("登入位置解析失敗:", error?.message || error);
      return UNKNOWN_LOGIN_LOCATION;
    }
  }, [currentBrandId, currentBrand]);

  const logActivity = useCallback(async (role, user, action, details) => {
    if (!isOnline) return; 

    const detailPayload = details && typeof details === "object" && !Array.isArray(details) ? details : { message: details || "" };
    const clientDeviceInfo = getClientDeviceInfo();
    const loginLocation = normalizeLoginLocationPayload(
      detailPayload?.loginLocation ||
      detailPayload?.deviceInfo?.loginLocation ||
      loginSessionLocationRef.current ||
      UNKNOWN_LOGIN_LOCATION
    );

    const device = detailPayload?.deviceInfo?.device || clientDeviceInfo.device;
    const browser = detailPayload?.deviceInfo?.browser || clientDeviceInfo.browser;
    const os = detailPayload?.deviceInfo?.os || clientDeviceInfo.os;
    const deviceId = detailPayload?.deviceInfo?.deviceId || clientDeviceInfo.deviceId;
    const deviceShort = detailPayload?.deviceInfo?.deviceShort || clientDeviceInfo.deviceShort;
    const activityType = detailPayload.activityType || detailPayload.type || (
      action === "登入系統" ? "auth.login" :
      action === "登出系統" ? "auth.logout" :
      action.includes("查詢") ? "query" :
      action.includes("修改") || action.includes("更新") || action.includes("刪除") || action.includes("封存") || action.includes("還原") ? "data.change" :
      "general"
    );

    try { 
      const logRef = await addDoc(getCollectionPath("system_logs"), {
        timestamp: serverTimestamp(),
        createdAtText: new Date().toISOString(),
        role,
        user,
        action,
        details: removeUndefinedDeep({ ...detailPayload, loginLocation }),
        loginLocation: removeUndefinedDeep(loginLocation),
        activityType,
        view: detailPayload.view || activeView || "",
        device,
        browser,
        os,
        deviceId,
        deviceShort,
        isNewDevice: Boolean(detailPayload.isNewDevice),
        deviceTrusted: detailPayload.deviceTrusted ?? null,
        riskTags: detailPayload.riskTags || [],
        brand: currentBrandId,
        brandLabel: currentBrand?.label || currentBrandId,
      }); 
      if (action === "登入系統") {
        const todayStr = formatLocalYYYYMMDD(new Date());
        await setDoc(doc(getCollectionPath("system_stats"), todayStr), { count: increment(1), updatedAt: serverTimestamp() }, { merge: true });
      }
      return logRef;
    } catch (e) {
      console.error("Failed to log activity", e);
      return null;
    }
  }, [getCollectionPath, currentBrandId, currentBrand, activeView, isOnline]);

  const logDeviceCheckResult = useCallback(async (roleId, userName, deviceSecurity = {}, fallbackDeviceInfo = null) => {
    if (!isOnline) return;

    const info = deviceSecurity.deviceInfo || fallbackDeviceInfo || getClientDeviceInfo();
    const loginLocation = normalizeLoginLocationPayload(deviceSecurity.loginLocation || info.loginLocation || UNKNOWN_LOGIN_LOCATION);
    const isFailed = deviceSecurity.deviceStatus === "check_failed" || deviceSecurity.error;
    const activityType = isFailed ? "auth.device_check_failed" : "auth.device_check";
    const message = isFailed
      ? "裝置檢查失敗，但登入紀錄已保留"
      : deviceSecurity.isNewDevice
        ? (deviceSecurity.autoTrusted ? "初始信任裝置已建立" : "偵測到新裝置登入")
        : "已辨識信任裝置";

    const detailPayload = {
      activityType,
      message,
      deviceInfo: { ...info, loginLocation },
      loginLocation,
      isNewDevice: Boolean(deviceSecurity.isNewDevice),
      deviceTrusted: deviceSecurity.deviceTrusted ?? null,
      autoTrusted: Boolean(deviceSecurity.autoTrusted),
      alertCreated: Boolean(deviceSecurity.alertCreated),
      riskTags: deviceSecurity.riskTags || [],
      deviceStatus: deviceSecurity.deviceStatus || (isFailed ? "check_failed" : "checked"),
      deviceShort: info?.deviceShort,
      trustedDeviceCountBefore: deviceSecurity.trustedDeviceCountBefore ?? null,
      ...(deviceSecurity.error ? { error: deviceSecurity.error } : {}),
    };

    try {
      await addDoc(getCollectionPath("system_logs"), {
        timestamp: serverTimestamp(),
        createdAtText: new Date().toISOString(),
        role: roleId,
        user: userName,
        action: "裝置安全檢查",
        details: removeUndefinedDeep(detailPayload),
        loginLocation: removeUndefinedDeep(loginLocation),
        activityType,
        view: activeView || "",
        device: info.device,
        browser: info.browser,
        os: info.os,
        deviceId: info.deviceId,
        deviceShort: info.deviceShort,
        isNewDevice: Boolean(deviceSecurity.isNewDevice),
        deviceTrusted: deviceSecurity.deviceTrusted ?? null,
        riskTags: deviceSecurity.riskTags || [],
        brand: currentBrandId,
        brandLabel: currentBrand?.label || currentBrandId,
      });
    } catch (error) {
      console.warn("裝置安全檢查紀錄寫入失敗:", error);
    }
  }, [isOnline, getCollectionPath, currentBrandId, currentBrand, activeView]);


  const callDeviceSecurityEndpoint = useCallback(async (endpoint, payload = {}) => {
    const idToken = await auth.currentUser?.getIdToken?.().catch(() => "");
    const response = await fetch(endpoint, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...(idToken ? { Authorization: `Bearer ${idToken}` } : {}),
      },
      body: JSON.stringify(payload),
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok || result?.ok === false) {
      const error = new Error(result?.message || `HTTP ${response.status}`);
      error.result = result;
      error.status = response.status;
      error.code = String(result?.code || "");
      error.currentContext = result?.currentContext || null;
      throw error;
    }
    return result;
  }, []);

  const changeApplicationPassword = useCallback(async ({ roleId, accountId, currentPassword, newPassword } = {}) => {
    return callDeviceSecurityEndpoint(CHANGE_APPLICATION_PASSWORD_ENDPOINT, {
      brandId: currentBrandId,
      roleId: String(roleId || ""),
      accountId: String(accountId || ""),
      currentPassword: String(currentPassword || ""),
      newPassword: String(newPassword || ""),
    });
  }, [callDeviceSecurityEndpoint, currentBrandId]);

  const reportLoginSecurityEvent = useCallback(async ({ eventType, roleId, accountId, userName = "" } = {}) => {
    if (!isOnline || !eventType || !roleId || !accountId) return { ok: false, skipped: true };

    const deviceInfo = getClientDeviceInfo();
    const loginLocation = await resolveLoginLocation({ role: roleId, userName, deviceInfo });
    try {
      return await callDeviceSecurityEndpoint(LOGIN_SECURITY_EVENT_ENDPOINT, removeUndefinedDeep({
        brandId: currentBrandId,
        eventType,
        roleId,
        accountId: String(accountId),
        userName: String(userName || accountId || roleId),
        deviceInfo,
        loginLocation,
      }));
    } catch (error) {
      // 登入安全遙測不得阻擋正常登入流程；失敗只保留 console 診斷。
      console.warn("登入安全事件回報失敗:", error?.message || error);
      return { ok: false, message: error?.message || "security_event_failed" };
    }
  }, [isOnline, currentBrandId, resolveLoginLocation, callDeviceSecurityEndpoint]);

  const registerAccountDevice = useCallback(async (roleId, userInfo = {}, loginCredential = {}) => {
    const deviceInfo = getClientDeviceInfo();
    const accountId = String(loginCredential?.accountId || userInfo?.id || userInfo?.accountId || userInfo?.name || roleId).trim();
    const userName = userInfo?.name || (["director", "trainer"].includes(roleId) ? getRoleLabel(roleId, "使用者") : "使用者");
    const mode = securityConfig?.deviceApprovalMode || "off";
    const protectedRoles = Array.isArray(securityConfig?.deviceApprovalRoles)
      ? securityConfig.deviceApprovalRoles
      : DEFAULT_SECURITY_CONFIG.deviceApprovalRoles;
    const shouldFailClosed = mode === "enforce" && protectedRoles.includes(roleId);

    if (!isOnline || !roleId) {
      return {
        ok: false,
        allowed: false,
        credentialVerified: false,
        deviceInfo,
        isNewDevice: false,
        riskTags: ["帳號驗證未完成"],
        deviceStatus: "check_failed",
        approvalMode: mode,
        message: !roleId
          ? "登入資料不完整，請返回登入頁重新選擇帳號。"
          : "目前無法完成帳號驗證，請確認網路後再試一次。",
      };
    }

    const loginLocation = await resolveLoginLocation({ role: roleId, userName, deviceInfo });
    loginSessionLocationRef.current = loginLocation;
    deviceInfo.loginLocation = loginLocation;

    try {
      const result = await callDeviceSecurityEndpoint(DEVICE_ACCESS_ENDPOINT, {
        brandId: currentBrandId,
        roleId,
        accountId,
        userName,
        password: String(loginCredential?.password || ""),
        requestApplicationIdentityToken: true,
        deviceInfo,
        loginLocation: removeUndefinedDeep(loginLocation),
      });

      if (result?.credentialVerified !== true) {
        const verificationError = new Error("帳號驗證結果不完整，請重新登入。");
        verificationError.code = "credential_verification_missing";
        verificationError.result = result || {};
        verificationError.status = 503;
        throw verificationError;
      }

      if (result?.allowed === true && !String(result?.applicationIdentityCustomToken || "").trim()) {
        const sessionError = new Error("登入工作階段建立失敗，請稍後再試。");
        sessionError.code = "application_identity_token_missing";
        sessionError.result = result || {};
        sessionError.status = 503;
        throw sessionError;
      }

      if (result?.recoveredDeviceId && result.recoveredDeviceId !== deviceInfo.deviceId) {
        persistStableClientDeviceId(result.recoveredDeviceId);
      }

      const normalizedResult = {
        ...result,
        deviceInfo: result?.deviceInfo || deviceInfo,
        loginLocation: normalizeLoginLocationPayload(result?.loginLocation || loginLocation),
      };
      logDeviceCheckResult(roleId, userName, normalizedResult, deviceInfo);
      return normalizedResult;
    } catch (error) {
      console.warn("登入／裝置確認服務暫時無法完成:", error);
      const credentialVerified = error?.result?.credentialVerified === true;
      const credentialRejected = Boolean(
        error?.status === 401 && String(error?.result?.reason || "").trim()
      );
      const sessionUnavailable = [
        "application_identity_token_missing",
        "application_identity_token_unavailable",
      ].includes(String(error?.code || ""));

      // P0-B1B2：正式 application session 必須同時具備 server credential verification
      // 與 server-issued Custom Token。只要 endpoint / token issuance 未完整完成，
      // 不再以 anonymous Firebase session 作為營運登入 fallback。
      const result = {
        ok: false,
        allowed: false,
        credentialVerified,
        credentialRejected,
        loginWaitSeconds: error?.code === "login_wait" ? Math.max(1, Number(error?.result?.retryAfterSeconds || 1)) : 0,
        deviceInfo,
        isNewDevice: false,
        deviceTrusted: null,
        autoTrusted: false,
        alertCreated: false,
        riskTags: credentialVerified ? ["登入工作階段未建立"] : ["帳號驗證未完成"],
        deviceStatus: "check_failed",
        approvalMode: mode,
        loginLocation,
        error: error.message,
        message: error?.code === "login_wait"
          ? "密碼多次輸入錯誤，請稍候再試；若忘記密碼，請聯絡主管。"
          : !credentialVerified
          ? (credentialRejected
              ? "帳號或密碼驗證未通過，請重新輸入。"
              : "目前無法完成帳號驗證，請確認網路後再試一次。")
          : (sessionUnavailable
              ? "登入工作階段建立失敗，請稍後再試。"
              : "目前無法完成安全登入，請稍後再試一次。"),
      };
      logDeviceCheckResult(roleId, userName, result, deviceInfo);
      return result;
    }
  }, [isOnline, currentBrandId, securityConfig, resolveLoginLocation, callDeviceSecurityEndpoint, logDeviceCheckResult]);

  const activateApplicationIdentitySession = useCallback(async ({ deviceSecurity = {}, roleId = "" } = {}) => {
    const customToken = String(deviceSecurity?.applicationIdentityCustomToken || "").trim();
    const identity = deviceSecurity?.applicationIdentity || {};
    const expectedBrandId = String(currentBrandIdRef.current || currentBrandId || "").trim().toLowerCase();
    const expectedRoleId = String(roleId || "").trim().toLowerCase();
    const expectedAccountId = String(identity?.accountId || "").trim();

    if (
      deviceSecurity?.credentialVerified !== true ||
      deviceSecurity?.allowed !== true ||
      !customToken ||
      !expectedBrandId ||
      !expectedRoleId ||
      !expectedAccountId
    ) {
      throw new Error("登入身份資料不完整，請重新登入。");
    }

    if (
      String(identity?.brandId || "").trim().toLowerCase() !== expectedBrandId ||
      String(identity?.roleId || "").trim().toLowerCase() !== expectedRoleId
    ) {
      throw new Error("登入身份與目前品牌或角色不一致，請重新登入。");
    }

    try {
      const userCredential = await signInWithCustomToken(auth, customToken);
      const tokenResult = await userCredential.user.getIdTokenResult(true);
      const claims = tokenResult?.claims || {};

      const claimsValid =
        claims?.drcyjIdentity === true &&
        String(claims?.identityVersion || "") === String(identity?.version || "") &&
        String(claims?.brandId || "").trim().toLowerCase() === expectedBrandId &&
        String(claims?.roleId || "").trim().toLowerCase() === expectedRoleId &&
        String(claims?.accountId || "").trim() === expectedAccountId &&
        String(userCredential.user?.uid || "") === String(identity?.uid || "");

      if (!claimsValid) {
        throw new Error("登入身份驗證結果不一致，請重新登入。");
      }

      const loginAttempt = interactiveLoginAttemptRef.current.current;
      if (
        !loginAttempt ||
        loginAttempt.uid !== String(identity?.uid || "") ||
        loginAttempt.brandId !== expectedBrandId ||
        loginAttempt.roleId !== expectedRoleId ||
        loginAttempt.accountId !== expectedAccountId
      ) {
        const staleAttemptError = new Error("interactive_login_attempt_stale");
        staleAttemptError.code = "interactive_login_attempt_stale";
        throw staleAttemptError;
      }

      const verifiedSessionIdentity = {
        version: String(identity?.version || ""),
        uid: String(identity?.uid || ""),
        brandId: expectedBrandId,
        roleId: expectedRoleId,
        accountId: expectedAccountId,
        directorLevel: String(claims?.directorLevel || identity?.directorLevel || ""),
        isMasterCredential: identity?.isMasterCredential === true,
      };
      applicationSessionIdentityRef.current = verifiedSessionIdentity;
      setApplicationSessionIdentity(verifiedSessionIdentity);

      return verifiedSessionIdentity;
    } catch (error) {
      if (error?.code === "interactive_login_attempt_stale") throw error;
      applicationSessionIdentityRef.current = null;
      setApplicationSessionIdentity(null);
      try {
        await signInAnonymously(auth);
      } catch (rollbackError) {
        console.warn("Application session rollback to anonymous failed:", rollbackError);
        try { await signOut(auth); } catch (signOutError) { console.warn("Auth sign-out fallback failed:", signOutError); }
        setUser(null);
      }
      throw error;
    }
  }, [currentBrandId]);

  const stageRestoredApplicationIdentity = useCallback(async (firebaseUser, restoreRequestId) => {
    if (!firebaseUser || firebaseUser.isAnonymous) return false;

    try {
      // Force a claims refresh before accepting a persisted principal.  The
      // browser cache is never an authority for role, brand, or account scope.
      const tokenResult = await firebaseUser.getIdTokenResult(true);
      const claims = tokenResult?.claims || {};
      const brandId = String(claims?.brandId || "").trim().toLowerCase();
      const roleId = String(claims?.roleId || "").trim().toLowerCase();
      const accountId = String(claims?.accountId || "").trim();
      const uid = String(firebaseUser.uid || "").trim();
      const supportedRole = ["director", "trainer", "manager", "store", "therapist"].includes(roleId);

      if (
        claims?.drcyjIdentity !== true ||
        String(claims?.identityVersion || "") !== "application-identity-v1" ||
        !brandId ||
        !supportedRole ||
        !accountId ||
        !uid ||
        restoreRequestId !== applicationSessionRestoreRequestRef.current ||
        auth.currentUser?.uid !== uid
      ) {
        throw new Error("persisted_application_identity_invalid");
      }

      const restoredIdentity = {
        version: String(claims.identityVersion),
        uid,
        brandId,
        roleId,
        accountId,
        directorLevel: String(claims?.directorLevel || ""),
        // This privileged login detail is intentionally not reconstructed from
        // browser storage or inferred from an account name.
        isMasterCredential: false,
      };
      const deviceInfo = getClientDeviceInfo();

      currentBrandIdRef.current = brandId;
      applicationSessionIdentityRef.current = restoredIdentity;
      setCurrentBrandId(brandId);
      setHasSelectedBrand(true);
      setApplicationSessionIdentity(restoredIdentity);
      // A persisted principal is never published from the observer alone.
      // This point is reached only after refreshed claims, the active Auth
      // user, and the current restoration request have been verified.
      setUser(firebaseUser);
      setCurrentDeviceTrust({
        status: "checking",
        label: "裝置狀態確認中",
        deviceShort: deviceInfo.deviceShort,
        deviceId: deviceInfo.deviceId,
        approvalRequestId: "",
      });
      setPendingApplicationSessionRestore({ restoredIdentity, restoreRequestId });
      return true;
    } catch (error) {
      console.warn("已保存的 Application Identity 無法安全還原:", error);
      return false;
    }
  }, []);

  useEffect(() => {
    if (!userRole || !currentUser || !activeView) return;
    if (!IMPORTANT_PAGE_VIEW_SET.has(activeView)) return;

    const userName = currentUser?.name || (userRole === "director" ? "高階主管" : (userRole === "trainer" ? "教專" : userRole));
    const throttleKey = `${currentBrandId}_${userRole}_${userName}_${activeView}`;
    const now = Date.now();
    const lastAt = Number(pageViewLogThrottleRef.current[throttleKey] || 0);

    // 同一使用者、同品牌、同頁面 5 分鐘內只記一次，避免頁面切換或重整造成 system_logs 爆量。
    if (now - lastAt < 5 * 60 * 1000) return;
    pageViewLogThrottleRef.current[throttleKey] = now;

    logActivity(userRole, userName, "頁面瀏覽", {
      activityType: "page.view",
      view: activeView,
      viewLabel: VIEW_ACTIVITY_LABELS[activeView] || activeView,
      brandId: currentBrandId,
      brandLabel: currentBrand?.label || currentBrandId,
      path: typeof window !== "undefined" ? window.location.pathname : "",
      loginLocation: loginSessionLocationRef.current || UNKNOWN_LOGIN_LOCATION,
    });
  }, [activeView, userRole, currentUser, currentBrandId, currentBrand, logActivity]);


  const handleLogout = useCallback(async (reason = "使用者手動登出", options = {}) => {
    if (options.broadcast !== false) {
      try { const channel = new BroadcastChannel("drcyj.logout.signal"); channel.postMessage("logout"); channel.close(); } catch (error) { console.warn("跨分頁廣播不可用", error); }
      try { localStorage.setItem("drcyj.logout.signal", `${Date.now()}-${Math.random()}`); } catch (error) { console.warn("跨分頁登出通知失敗", error); }
    }
    const userName = currentUser?.name || (userRole === "director" ? "高階主管" : (userRole === "trainer" ? "教專" : "未知"));
    if (userRole) {
      await logActivity(userRole, userName, "登出系統", {
        message: reason,
        loginLocation: loginSessionLocationRef.current || UNKNOWN_LOGIN_LOCATION,
      });
    }
    loginSessionLocationRef.current = UNKNOWN_LOGIN_LOCATION;
    securitySessionCredentialRef.current = "";
    const attemptState = interactiveLoginAttemptRef.current;
    if (attemptState.current?.uid) attemptState.retiredUids.add(attemptState.current.uid);
    attemptState.current = null;
    attemptState.epoch += 1;
    applicationSessionRestoreRequestRef.current += 1;
    setPendingApplicationSessionRestore(null);
    permissionPublicationEpochRef.current += 1;
    setPermissionContext({ status: "unready", brandId: "", principalKey: "", requestEpoch: permissionPublicationEpochRef.current, requestType: "", revision: 0 });
    applicationSessionIdentityRef.current = null;
    setApplicationSessionIdentity(null);
    pendingDeviceLoginRef.current = null;
    setPendingDeviceLogin(null);
    setIsDeviceApprovalPanelOpen(false);
    setGuidedDeviceApprovalRequestId("");
    setSuperAdminDeviceNotice(null);
    setSuperAdminApprovalFocusId("");
    superAdminNoticeSeenRef.current = new Set();
    if (superAdminNoticeResolveTimerRef.current) {
      window.clearTimeout(superAdminNoticeResolveTimerRef.current);
      superAdminNoticeResolveTimerRef.current = null;
    }
    
    isWarningShowingRef.current = false; 
    setShowIdleWarning(false); 
    setCountdown(securityConfig.logoutWarningSeconds || securityConfig.warningSeconds || 60); 
    lastActivityTimeRef.current = Date.now(); 
    
    localStorage.removeItem("cyj_input_draft"); localStorage.removeItem("cyj_input_draft_v2"); localStorage.removeItem("cyj_input_draft_v3"); 
    localStorage.removeItem("cyj_therapist_draft"); localStorage.removeItem("cyj_therapist_draft_v2");
    
    setCurrentDeviceTrust({
      status: "checking",
      label: "裝置狀態確認中",
      deviceShort: "",
      deviceId: "",
      approvalRequestId: "",
    });
    setUserRole(null); setCurrentUser(null); setActiveView("dashboard");

    // B1B2 logout：正式 application identity session 退回 bootstrap anonymous auth。
    // 若 anonymous sign-in 因網路異常失敗，至少 signOut 清掉目前 custom identity，
    // 不讓已登出的畫面繼續保有上一位操作者的 Firebase claims。
    try {
      await signInAnonymously(auth);
    } catch (error) {
      console.warn("登出後建立匿名登入工作階段失敗:", error);
      try { await signOut(auth); } catch (signOutError) { console.warn("Firebase signOut fallback failed:", signOutError); }
      setUser(null);
    }
  }, [currentUser, userRole, logActivity, securityConfig]);
  // Restore should not restart merely because logout's captured settings or
  // user details changed while its authority request was in flight.
  const handleLogoutRef = useRef(handleLogout);
  handleLogoutRef.current = handleLogout;
  useEffect(() => {
    let handlingLogout = false;
    const applyRemoteLogout = async () => {
      if (handlingLogout || !applicationSessionIdentityRef.current) return;
      handlingLogout = true;
      try { await handleLogoutRef.current("其他分頁已登出", { broadcast:false }); }
      finally { handlingLogout = false; }
    };
    const handleLogoutSignal = event => {
      if (event.key === "drcyj.logout.signal" && event.newValue) applyRemoteLogout();
    };
    let channel;
    try {
      channel = new BroadcastChannel("drcyj.logout.signal");
      channel.onmessage = event => {
        if (event.data === "logout") applyRemoteLogout();
      };
    } catch (error) { console.warn("跨分頁廣播不可用", error); }
    window.addEventListener("storage", handleLogoutSignal);
    return () => { window.removeEventListener("storage", handleLogoutSignal); channel?.close(); };
  }, []);

  useEffect(() => {
    const globalVersionRef = doc(db, "artifacts", appId, "public", "data", "global_settings", "system_version");

    const normalizeSystemVersionMarker = (snapshot) => {
      const data = snapshot?.exists?.() ? snapshot.data() || {} : {};
      const revisionNumber = Number(data?.revision ?? 0);
      return {
        version: String(data?.version || "").trim(),
        releaseSourceCommit: String(data?.releaseSourceCommit || "").trim().toLowerCase(),
        entryAsset: String(data?.entryAsset || "").trim().replace(/^\/+/, ""),
        revision: Number.isInteger(revisionNumber) && revisionNumber >= 0 ? revisionNumber : 0,
      };
    };

    const checkAndExecuteUpdate = async (marker) => {
      if (updateInFlightRef.current) { pendingUpdateMarkerRef.current = marker; return; }
      updateInFlightRef.current = true;
      const remoteVersion = String(marker?.version || "").trim();
      const remoteEntryAsset = String(marker?.entryAsset || "").trim().replace(/^\/+/, "");
      const loadedEntryAsset = getLoadedEntryAsset();
      const versionRequiresUpdate = Boolean(
        remoteVersion && isOlderVersion(CURRENT_APP_VERSION, remoteVersion)
      );

      let releaseRequiresUpdate = false;
      const hasAssetMismatch = Boolean(
        remoteEntryAsset &&
        loadedEntryAsset &&
        remoteEntryAsset !== loadedEntryAsset
      );

      // 同版本 hotfix 只有在 marker 已經指向「目前正式 release」時才強制 refresh。
      // 這可避免新版先 deploy、但最高管理者尚未按「發布更新」的空窗期，
      // 新開頁面已載入新 asset 卻因 marker 還是舊 asset 而被錯誤重整。
      if (!versionRequiresUpdate && hasAssetMismatch) {
        try {
          const currentPublishedRelease = await fetchPublishedReleaseIdentity();
          releaseRequiresUpdate = currentPublishedRelease?.entryAsset === remoteEntryAsset;
        } catch (error) {
          console.warn("Release identity confirmation failed; skip asset-only forced update", error);
        }
      }

      if (pendingUpdateMarkerRef.current) {
        const latest = pendingUpdateMarkerRef.current;
        pendingUpdateMarkerRef.current = null;
        updateInFlightRef.current = false;
        void checkAndExecuteUpdate(latest);
        return;
      }

      if (versionRequiresUpdate || releaseRequiresUpdate) {
        const target = updateTargetKey(marker);
        if (sessionStorage.getItem('cyj_update_target') !== target) {
          sessionStorage.setItem('cyj_update_target', target);
          sessionStorage.removeItem('cyj_update_attempts');
        }
        const attempts = Number.parseInt(sessionStorage.getItem('cyj_update_attempts') || '0', 10) || 0;
        setIsUpdating(true);
        if (attempts >= 3) { setUpdateFailed(true); return; }
        try {
          await clearAppUpdateCaches();
          // Count actual navigation attempts, not overlapping checks or cleanup failures.
          sessionStorage.setItem('cyj_update_attempts', String(attempts + 1));
          const url = new URL(window.location.href);
          url.searchParams.set('v', String(Date.now()));
          window.location.replace(url.href);
        } catch (error) {
          console.warn('Update cleanup failed', error);
          setUpdateFailed(true);
        }
      } else {
        sessionStorage.removeItem('cyj_update_attempts');
        sessionStorage.removeItem('cyj_update_target');
        updateInFlightRef.current = false;
      }
    };

    const applySystemVersionSnapshot = (snapshot) => {
      const marker = normalizeSystemVersionMarker(snapshot);
      setPublishedSystemVersion(marker.version);
      setPublishedSystemRelease(marker);
      if (marker.version || marker.entryAsset) void checkAndExecuteUpdate(marker);
    };

    const unsubVersion = onSnapshot(globalVersionRef, applySystemVersionSnapshot);

    const handleVisibilityChange = async () => {
      if (document.visibilityState === 'visible' && isOnline) {
        try {
          applySystemVersionSnapshot(await getDoc(globalVersionRef));
        } catch (e) {
          console.warn("Wake up version check failed", e);
        }
      }
    };
    document.addEventListener("visibilitychange", handleVisibilityChange);

    return () => {
      unsubVersion();
      document.removeEventListener("visibilitychange", handleVisibilityChange);
    };
  }, [isOnline]);

  useEffect(() => {
    let intervalId = null;

    if (userRole) {
      intervalId = setInterval(() => {
        const now = Date.now();
        const elapsed = now - lastActivityTimeRef.current;

        const lowPowerEnabled = securityConfig.lowPowerEnabled !== false;
        const lowPowerThreshold = Math.max(1, Number(securityConfig.lowPowerIdleMinutes || 30)) * 60 * 1000;

        if (lowPowerEnabled && !isLowPowerMode && elapsed > lowPowerThreshold) {
          setIsLowPowerMode(true);
          trackReadSource("low_power_mode_enter", 0, {
            ...getReadMeta("low_power_mode_enter"),
            idleMinutes: securityConfig.lowPowerIdleMinutes || 30,
          });
        }

        const autoLogoutEnabled = securityConfig.autoLogoutEnabled ?? securityConfig.enabled ?? true;
        const isExempt = securityConfig.exemptRoles?.includes(userRole) || userRole === 'director' || userRole === 'master';

        if (!autoLogoutEnabled || isExempt) return;

        const logoutMinutes = Math.max(1, Number(securityConfig.autoLogoutMinutes || securityConfig.timeoutMinutes || 240));
        const warningSeconds = Math.max(5, Number(securityConfig.logoutWarningSeconds || securityConfig.warningSeconds || 60));

        const LOGOUT_THRESHOLD = logoutMinutes * 60 * 1000;
        const WARNING_THRESHOLD = LOGOUT_THRESHOLD - (warningSeconds * 1000);

        if (elapsed > LOGOUT_THRESHOLD) {
          clearInterval(intervalId);
          handleLogout(`閒置超過 ${logoutMinutes} 分鐘自動登出`);
        } else if (elapsed > WARNING_THRESHOLD) {
          if (!isWarningShowingRef.current) {
            isWarningShowingRef.current = true;
            setShowIdleWarning(true);
          }
          const remaining = Math.ceil((LOGOUT_THRESHOLD - elapsed) / 1000);
          setCountdown(remaining > 0 ? remaining : 0);
        } else {
          if (isWarningShowingRef.current) {
            isWarningShowingRef.current = false;
            setShowIdleWarning(false);
          }
        }
      }, 1000);
    }

    return () => { if (intervalId) clearInterval(intervalId); };
  }, [userRole, handleLogout, securityConfig, isLowPowerMode, getReadMeta]);

  useEffect(() => {
    if (userRole) {
      const events = ['mousemove', 'mousedown', 'keypress', 'scroll', 'touchstart', 'click'];
      let activityTimeout;
      const throttledActivity = () => { 
        if (!activityTimeout) { 
          handleUserActivity(); 
          activityTimeout = setTimeout(() => { activityTimeout = null; }, 500); 
        } 
      };
      events.forEach(event => window.addEventListener(event, throttledActivity));
      lastActivityTimeRef.current = Date.now();
      return () => { events.forEach(event => window.removeEventListener(event, throttledActivity)); };
    }
  }, [userRole, handleUserActivity]);

  const normalizeStore = useCallback((s) => {
      let core = String(s || "").replace(/^(CYJ|Anew\s*\(安妞\)|Yibo\s*\(伊啵\)|安妞|伊啵|Anew|Yibo)\s*/i, '').trim();
      if (core === "新店") return "新店"; 
      return core.replace(/店$/, '').trim();
  }, []);

  const publishSanitizedLoginDirectory = useCallback((directory, expectedBrandId) => {
    const nextLoginDirectory = assertSanitizedLoginDirectory(directory, expectedBrandId);
    const nextStoreAccounts = nextLoginDirectory.stores.map((account) => ({ ...account }));
    const nextTherapists = nextLoginDirectory.therapists.map((data) => {
      const storeName = data.store || data.storeName || data.primaryStore || (Array.isArray(data.stores) ? data.stores[0] : "");
      const managerName = data.manager || data.managerName || data.region || data.area || "";
      return {
        ...data,
        id: String(data.id || ""),
        store: storeName,
        storeName: data.storeName || storeName,
        manager: managerName,
        managerName: data.managerName || managerName,
        normalizedStoreCore: normalizeStore(storeName),
      };
    });

    setLoginDirectory(nextLoginDirectory);
    setStoreAccounts(nextStoreAccounts);
    setTherapists(nextTherapists);
    setManagerAuth({});
    setTrainerAuth({ accounts: {}, trainerOrder: [] });
    setDirectorAuth({});
    return nextLoginDirectory;
  }, [normalizeStore]);

  useEffect(() => {
    let disposed = false;

    const beginAnonymousBootstrap = async () => {
      if (bootstrapAuthInFlightRef.current || disposed) return;
      bootstrapAuthInFlightRef.current = true;
      try {
        await signInAnonymously(auth);
      } catch (error) {
        console.warn("Auth Error:", error);
      } finally {
        bootstrapAuthInFlightRef.current = false;
        if (!disposed) setLoading(false);
      }
    };

    const unsubscribe = onAuthStateChanged(auth, async (firebaseUser) => {
      if (disposed) return;
      const restoreRequestId = ++applicationSessionRestoreRequestRef.current;

      if (!firebaseUser) {
        setUser(null);
        await beginAnonymousBootstrap();
        return;
      }

      if (firebaseUser.isAnonymous) {
        if (auth.currentUser?.uid !== firebaseUser.uid) return;
        setUser((previous) => previous || firebaseUser);
        // Firebase auth is shared between tabs. Another tab can require a
        // fresh device verification and replace the application principal
        // with an anonymous one. Retire the old role immediately instead of
        // leaving an apparently signed-in screen that sends anonymous reads.
        if (applicationSessionIdentityRef.current) {
          applicationSessionIdentityRef.current = null;
          setApplicationSessionIdentity(null);
          setPendingApplicationSessionRestore(null);
          securitySessionCredentialRef.current = "";
          permissionPublicationEpochRef.current += 1;
          setPermissionContext({ status: "unready", brandId: "", principalKey: "", requestEpoch: permissionPublicationEpochRef.current, requestType: "", revision: 0 });
          setUserRole(null);
          setCurrentUser(null);
          setActiveView("dashboard");
          setUser(firebaseUser);
          setToast({ message: "登入狀態已變更，請重新登入。", type: "info" });
        }
        setLoading(false);
        return;
      }

      const firebaseUid = String(firebaseUser.uid || "");
      const attemptState = interactiveLoginAttemptRef.current;
      const interactiveAttempt = attemptState.current;
      const isCurrentInteractiveAuth = Boolean(
        interactiveAttempt &&
        interactiveAttempt.uid === firebaseUid &&
        interactiveAttempt.brandId === String(currentBrandIdRef.current || "").trim().toLowerCase()
      );

      // A Custom Token event belonging to the current interactive attempt is
      // owned by handleLogin.  Do not launch a competing reload restoration or
      // a second Authority read before that attempt installs its identity.
      if (isCurrentInteractiveAuth) {
        return;
      }

      // A late Custom Token event from a cancelled attempt must not turn into a
      // restored session after logout or a brand switch.
      if (attemptState.retiredUids.delete(firebaseUid)) {
        // A newer attempt will shortly install its own Custom Token.  Do not
        // let an old UID clear loading or force anonymous auth over it.
        if (!attemptState.current) {
          setUser(null);
          setLoading(false);
          await beginAnonymousBootstrap();
        }
        return;
      }

      // A fresh interactive login has already verified and installed the same
      // identity before this observer runs.  Do not race its authority read.
      if (String(applicationSessionIdentityRef.current?.uid || "") === String(firebaseUser.uid || "")) {
        setLoading(false);
        return;
      }

      setLoading(true);
      const restored = await stageRestoredApplicationIdentity(firebaseUser, restoreRequestId);
      if (disposed || restoreRequestId !== applicationSessionRestoreRequestRef.current) {
        if (!disposed) setLoading(false);
        return;
      }
      if (!restored) {
        applicationSessionIdentityRef.current = null;
        setApplicationSessionIdentity(null);
        setPendingApplicationSessionRestore(null);
        setUserRole(null);
        setCurrentUser(null);
        await beginAnonymousBootstrap();
      }
    });

    const initialToken = typeof __initial_auth_token !== "undefined" ? __initial_auth_token : "";
    if (initialToken) {
      signInWithCustomToken(auth, initialToken).catch((error) => {
        console.warn("Initial Auth Error:", error);
        beginAnonymousBootstrap();
      });
    }

    return () => {
      disposed = true;
      unsubscribe();
    };
  }, [stageRestoredApplicationIdentity]);

  const fetchGlobalData = useCallback(async (options = {}) => {
    if (!user) return false;

    const {
      reason = "manual",
      preserveExisting = true,
      force = false,
    } = options || {};

    const brandIdAtStart = currentBrand.id;
    const summaryRevisionAtStart =
      accountDirectorySummaryRevisionRef.current.brandId === brandIdAtStart
        ? Number(accountDirectorySummaryRevisionRef.current.revision || 0)
        : 0;
    const previousDirectoryState = accountDirectoryStateRef.current || {};
    const hasPublishedDirectory =
      previousDirectoryState.brandId === brandIdAtStart &&
      ["ready", "refreshing"].includes(previousDirectoryState.status);

    if (accountDirectoryInFlightRef.current && !force) return false;

    const requestId = ++accountDirectoryRequestRef.current;
    accountDirectoryInFlightRef.current = true;
    const startingStatus = preserveExisting && hasPublishedDirectory ? "refreshing" : "loading";

    updateAccountDirectoryState({
      status: startingStatus,
      brandId: brandIdAtStart,
      attempt: 1,
      reason,
      error: "",
      updatedAtText: previousDirectoryState.updatedAtText || "",
    });

    const retryDelays = [0, 900, 2200];
    let lastError = null;

    const withTimeout = (promise, label, timeoutMs = 12000) => new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error(`${label} 讀取逾時`)), timeoutMs);
      Promise.resolve(promise).then(
        (value) => {
          clearTimeout(timer);
          resolve(value);
        },
        (error) => {
          clearTimeout(timer);
          reject(error);
        }
      );
    });

    try {
      for (let attemptIndex = 0; attemptIndex < retryDelays.length; attemptIndex += 1) {
        const delayMs = retryDelays[attemptIndex];
        if (delayMs > 0) await new Promise((resolve) => setTimeout(resolve, delayMs));

        if (
          requestId !== accountDirectoryRequestRef.current ||
          currentBrandIdRef.current !== brandIdAtStart
        ) {
          return false;
        }

        updateAccountDirectoryState((previous) => ({
          ...previous,
          status: startingStatus,
          brandId: brandIdAtStart,
          attempt: attemptIndex + 1,
          reason,
          error: "",
        }));

        try {
          // P0-B1C2C1：登入名單由 Backend Sanitized Directory 統一提供。
          // Browser 正常 bootstrap 不再直接讀取 store/manager/trainer/director/master credential 文件。
          const tasks = [
            { key: "directory", required: true, promise: withTimeout(callDeviceSecurityEndpoint(LOGIN_DIRECTORY_ENDPOINT, { brandId: brandIdAtStart }), "授權名單") },
          ];

          const settledResults = await Promise.allSettled(tasks.map((task) => task.promise));
          const resultMap = {};
          settledResults.forEach((result, index) => {
            resultMap[tasks[index].key] = result;
          });

          // P0-FINAL-1C-1：登入前 Browser 不再直接讀 org_structure。
          // 登入名單與必要組織排序由同一個 Backend sanitized bootstrap response 提供。
          trackReadSource("fetchGlobalData_core_docs", 0, getStableReadMeta("fetchGlobalData_core_docs"));

          const failedRequiredTasks = tasks.filter((task) => (
            task.required && resultMap[task.key]?.status !== "fulfilled"
          ));
          if (failedRequiredTasks.length > 0) {
            const firstFailure = resultMap[failedRequiredTasks[0].key]?.reason;
            throw new Error(
              `${failedRequiredTasks.map((task) => task.key).join("、")} 載入失敗${firstFailure?.message ? `：${firstFailure.message}` : ""}`
            );
          }

          if (
            requestId !== accountDirectoryRequestRef.current ||
            currentBrandIdRef.current !== brandIdAtStart
          ) {
            return false;
          }

          const directoryResult = resultMap.directory.value || {};
          const nextLoginDirectory = assertSanitizedLoginDirectory(directoryResult.directory, brandIdAtStart);
          const loginOrganization = assertSanitizedLoginOrganization(directoryResult.organization, brandIdAtStart);

          trackReadSource(
            "login_directory_backend_estimated",
            Math.max(0, Number(directoryResult.readCount ?? (5 + nextLoginDirectory.therapists.length))),
            getStableReadMeta("login_directory_backend_estimated")
          );

          let nextManagers = {};
          let nextManagerOrder = [];

          if (loginOrganization.exists) {
            const rawManagers = loginOrganization.managers || {};
            const rawManagerOrder = Array.isArray(loginOrganization.managerOrder) ? loginOrganization.managerOrder : [];
            nextManagers = rawManagers;
            nextManagerOrder = normalizeManagerOrder(rawManagers, rawManagerOrder);
          } else {
            nextManagers = currentBrand.id === "cyj" ? DEFAULT_REGIONAL_MANAGERS : {};
            nextManagerOrder = normalizeManagerOrder(nextManagers);
          }

          // 必要來源全部完成後才一次發布。若登入畫面的 summary listener 在本次
          // bootstrap 期間收到更高 revision，保留較新的跨裝置名單，避免慢到的舊 request 覆蓋。
          organizationReadyBrandRef.current = brandIdAtStart;
          setManagers(nextManagers);
          setManagerOrder(nextManagerOrder);
          const liveSummaryRevision = accountDirectorySummaryRevisionRef.current;
          const summaryIsNewer =
            liveSummaryRevision.brandId === brandIdAtStart &&
            Number(liveSummaryRevision.revision || 0) > summaryRevisionAtStart;
          if (!summaryIsNewer) {
            publishSanitizedLoginDirectory(nextLoginDirectory, brandIdAtStart);
          }

          updateAccountDirectoryState({
            status: "ready",
            brandId: brandIdAtStart,
            attempt: attemptIndex + 1,
            reason,
            error: "",
            updatedAtText: new Date().toISOString(),
          });
          return true;
        } catch (error) {
          lastError = error;
          console.warn(`授權名單第 ${attemptIndex + 1} 次載入失敗：`, error);

          if (
            requestId !== accountDirectoryRequestRef.current ||
            currentBrandIdRef.current !== brandIdAtStart
          ) {
            return false;
          }
        }
      }

      if (startingStatus === "refreshing" && hasPublishedDirectory) {
        updateAccountDirectoryState({
          ...previousDirectoryState,
          status: "ready",
          brandId: brandIdAtStart,
          reason,
          error: lastError?.message || "背景同步未完成",
        });
        return false;
      }

      updateAccountDirectoryState({
        status: "error",
        brandId: brandIdAtStart,
        attempt: retryDelays.length,
        reason,
        error: "網路暫時不穩，授權名單尚未完整載入，請重新同步。",
        updatedAtText: "",
      });
      return false;
    } finally {
      if (requestId === accountDirectoryRequestRef.current) {
        accountDirectoryInFlightRef.current = false;
      }
    }
  }, [
    user,
    currentBrand,
    getDocPath,
    getStableReadMeta,
    normalizeStore,
    publishSanitizedLoginDirectory,
    updateAccountDirectoryState,
    callDeviceSecurityEndpoint,
  ]);

  // P0-FINAL-1B：正式營運 authority 只能在 server-issued application identity 完成後載入。
  // 原本登入前會發生的 3 個 point reads + 1 個小型 delegations query 延後到 claims 驗證後。
  // 不新增 listener、不新增 polling；使用者未完成登入時反而減少 reads。
  const fetchApplicationSessionAuthority = useCallback(async (sessionIdentity = null) => {
    const identity = sessionIdentity || applicationSessionIdentityRef.current || {};
    const brandIdAtStart = String(currentBrand?.id || currentBrandId || "").trim().toLowerCase();
    const identityBrandId = String(identity?.brandId || "").trim().toLowerCase();
    const identityUid = String(identity?.uid || "").trim();
    const identityRoleId = String(identity?.roleId || "").trim();
    const identityAccountId = String(identity?.accountId || "").trim();
    const principalKey = activityPermissionPrincipalKey(identity);
    const permissionRequestId = ++activityPermissionRequestRef.current;
    const permissionPublicationEpoch = ++permissionPublicationEpochRef.current;
    const permissionRequestContext = {
      brandId: brandIdAtStart,
      principalKey,
      requestEpoch: permissionPublicationEpoch,
      requestType: "read",
      revision: 0,
    };

    setActivityPermissionReadiness({
      status: "loading",
      brandId: brandIdAtStart,
      roleId: identityRoleId,
      principalKey,
      runtimeEpoch: ACTIVITY_PERMISSION_RUNTIME_EPOCH,
    });

    if (
      !identityUid ||
      !identityRoleId ||
      !identityAccountId ||
      !brandIdAtStart ||
      identityBrandId !== brandIdAtStart
    ) {
      setActivityPermissionReadiness({ status: "invalid", brandId: brandIdAtStart, roleId: identityRoleId, principalKey, runtimeEpoch: ACTIVITY_PERMISSION_RUNTIME_EPOCH });
      setPermissionContext({ status: "invalid", ...permissionRequestContext });
      return false;
    }

    const tasks = [
      { key: "permissions", promise: getDoc(getDocPath("permissions")) },
      { key: "securityConfig", promise: getDoc(getDocPath("security_config")) },
      { key: "featureFlags", promise: getDoc(getDocPath("feature_flags")) },
      {
        key: "delegations",
        promise: getDocs(
          query(
            getCollectionPath("management_delegations"),
            where("status", "in", ["active", "scheduled"])
          )
        ),
      },
    ];

    const settledResults = await Promise.allSettled(tasks.map((task) => task.promise));
    const resultMap = {};
    settledResults.forEach((result, index) => {
      resultMap[tasks[index].key] = result;
    });

    const liveIdentity = applicationSessionIdentityRef.current || {};
    const stillCurrent = Boolean(
      permissionRequestId === activityPermissionRequestRef.current &&
      String(currentBrandIdRef.current || "").trim().toLowerCase() === brandIdAtStart &&
      String(liveIdentity?.uid || "") === identityUid &&
      String(liveIdentity?.brandId || "").trim().toLowerCase() === brandIdAtStart &&
      String(liveIdentity?.roleId || "").trim().toLowerCase() === identityRoleId &&
      String(liveIdentity?.accountId || "").trim() === identityAccountId &&
      activityPermissionPrincipalKey(liveIdentity) === principalKey &&
      permissionPublicationEpoch === permissionPublicationEpochRef.current
    );
    if (!stillCurrent) return false;

    trackReadSource(
      "application_session_authority_docs",
      3,
      getStableReadMeta("application_session_authority_docs")
    );

    const applyOptionalDoc = (key, applyValue, fallbackLabel) => {
      const result = resultMap[key];
      if (result?.status === "fulfilled") {
        applyValue(result.value);
      } else if (result?.reason) {
        console.warn(`${fallbackLabel}讀取失敗，沿用目前值：`, result.reason);
      }
    };

    const permissionsResult = resultMap.permissions;
    if (permissionsResult?.status === "fulfilled") {
      const nextPermissions = permissionsResult.value.exists() ? permissionsResult.value.data() : DEFAULT_PERMISSIONS;
      const incomingRevision = Math.max(0, Number(nextPermissions?.revision || 0));
      const previousAuthority = permissionAuthorityRevisionRef.current;
      const sameAuthority = previousAuthority.brandId === brandIdAtStart && previousAuthority.principalKey === principalKey;
      const effectiveRevision = sameAuthority && incomingRevision < previousAuthority.revision ? previousAuthority.revision : incomingRevision;
      if (!sameAuthority || incomingRevision >= previousAuthority.revision) {
        permissionAuthorityRevisionRef.current = { brandId: brandIdAtStart, principalKey, revision: incomingRevision };
        setPermissions(nextPermissions);
      }
      setPermissionContext({
        status: "ready",
        ...permissionRequestContext,
        documentExists: permissionsResult.value.exists(),
        revision: effectiveRevision,
      });
      setActivityPermissionReadiness({ status: "ready", brandId: brandIdAtStart, roleId: identityRoleId, principalKey, runtimeEpoch: ACTIVITY_PERMISSION_RUNTIME_EPOCH });
    } else {
      // Preserve existing module permissions for their legacy behavior, but never
      // reuse an unconfirmed Activity grant after a failed authority read.
      setActivityPermissionReadiness({ status: "invalid", brandId: brandIdAtStart, roleId: identityRoleId, principalKey, runtimeEpoch: ACTIVITY_PERMISSION_RUNTIME_EPOCH });
      setPermissionContext({ status: "invalid", ...permissionRequestContext });
      console.warn("permissions 讀取失敗，活動權限已安全停用：", permissionsResult?.reason);
    }
    applyOptionalDoc("securityConfig", (snap) => {
      setSecurityConfig(snap.exists() ? normalizeSecurityConfig(snap.data()) : DEFAULT_SECURITY_CONFIG);
    }, "security_config ");
    applyOptionalDoc("featureFlags", (snap) => {
      setFeatureFlags(snap.exists() ? normalizeFeatureFlags(snap.data()) : DEFAULT_FEATURE_FLAGS);
    }, "feature_flags ");

    const delegationResult = resultMap.delegations;
    if (delegationResult?.status === "fulfilled") {
      const rows = delegationResult.value.docs.map((documentSnapshot) => ({
        id: documentSnapshot.id,
        ...documentSnapshot.data(),
      }));
      setDelegations(rows);
      trackReadSource(
        "application_session_authority_delegations",
        rows.length,
        getStableReadMeta("application_session_authority_delegations")
      );
    } else if (delegationResult?.reason) {
      console.warn("management_delegations 讀取失敗，沿用目前值：", delegationResult.reason);
    }

    // A restored shell must not inherit stale/default permissions if its
    // canonical permission document was unavailable.  The interactive login
    // path keeps its existing UI behavior; the restore caller fails closed.
    return permissionsResult?.status === "fulfilled";
  }, [
    currentBrand?.id,
    currentBrandId,
    getDocPath,
    getCollectionPath,
    getStableReadMeta,
  ]);

  useEffect(() => {
    const pending = pendingApplicationSessionRestore;
    if (!pending) return undefined;
    // A newer login or logout has retired this restore. Never start an
    // authority read for it, even if an old pending state survives a race.
    if (pending.restoreRequestId !== applicationSessionRestoreRequestRef.current) return undefined;

    const identity = pending.restoredIdentity || {};
    const brandId = String(identity.brandId || "").trim().toLowerCase();
    const roleId = String(identity.roleId || "").trim().toLowerCase();
    const accountId = String(identity.accountId || "").trim();
    const uid = String(identity.uid || "").trim();
    if (!brandId || !roleId || !accountId || !uid || brandId !== String(currentBrandId || "").trim().toLowerCase()) {
      return undefined;
    }

    let cancelled = false;
    const restoreAuthority = async () => {
      const authorityReady = await fetchApplicationSessionAuthority(identity).catch((error) => {
        console.warn("還原 Application Session Authority 失敗:", error);
        return false;
      });
      const stillCurrent = !cancelled &&
        pending.restoreRequestId === applicationSessionRestoreRequestRef.current &&
        String(applicationSessionIdentityRef.current?.uid || "") === uid &&
        String(currentBrandIdRef.current || "").trim().toLowerCase() === brandId;
      if (!stillCurrent) return;

      if (!authorityReady) {
        applicationSessionIdentityRef.current = null;
        setApplicationSessionIdentity(null);
        setPendingApplicationSessionRestore(null);
        setUserRole(null);
        setCurrentUser(null);
        setLoading(false);
        try {
          await signInAnonymously(auth);
        } catch (error) {
          console.warn("Authority restore rollback to anonymous failed:", error);
          try { await signOut(auth); } catch (signOutError) { console.warn("Authority restore sign-out fallback failed:", signOutError); }
        }
        return;
      }

      // A persisted Firebase/Application Identity session proves neither the
      // current browser's Trusted Device possession nor its current approval.
      // Do not create an operational role shell from restore-only claims. The
      // existing logout/login path retires this epoch and requires the normal
      // password + checkDeviceAccess verification before trust can be restored.
      setCurrentDeviceTrust((previous) => ({
        ...previous,
        status: "reverify_required",
        label: "需要重新驗證裝置信任",
        approvalRequestId: "",
      }));
      setToast({ message: "需要重新驗證裝置信任，請重新登入。", type: "info" });
      // Reverification is a fresh login entry, not an implicit continuation of
      // the restored brand. Return to the existing three-brand selector while
      // preserving every identity and device-trust fail-closed transition.
      setHasSelectedBrand(false);
      await handleLogoutRef.current("已還原工作階段需重新驗證裝置信任", { broadcast:false });
    };

    restoreAuthority();
    return () => { cancelled = true; };
  }, [pendingApplicationSessionRestore, currentBrandId, fetchApplicationSessionAuthority]);

  // B1C2E-2：只有登入畫面監聽 1 份 sanitized directory summary。
  // 已登入營運頁不常駐此 listener；無 polling、無 therapists collection listener。
  // Reads：登入畫面初始約 1 doc；之後只有可見登入名單真的變更時 +1 doc。
  useEffect(() => {
    const brandId = String(currentBrandId || "").trim().toLowerCase();
    const shouldWatchLoginDirectory = Boolean(user && hasSelectedBrand && !userRole && !pendingDeviceLogin && brandId);
    if (!shouldWatchLoginDirectory) return undefined;

    const summaryRef = doc(getCollectionPath("login_directory_summary"), "current");
    const unsubscribe = onSnapshot(
      summaryRef,
      (snap) => {
        trackReadSource(
          "login_directory_summary_login_screen",
          snap.exists() ? 1 : 0,
          getStableReadMeta("login_directory_summary_login_screen")
        );
        if (!snap.exists()) return;

        try {
          const summary = assertSanitizedLoginDirectorySummary(snap.data() || {}, brandId);
          const previousRevision = accountDirectorySummaryRevisionRef.current;
          if (
            previousRevision.brandId === brandId &&
            Number(previousRevision.revision || 0) > summary.revision
          ) {
            return;
          }

          accountDirectorySummaryRevisionRef.current = {
            brandId,
            revision: summary.revision,
          };
          publishSanitizedLoginDirectory(summary.directory, brandId);

          updateAccountDirectoryState((previous) => {
            const bootstrapStillRunning =
              accountDirectoryInFlightRef.current &&
              previous.brandId === brandId &&
              ["loading", "refreshing"].includes(previous.status);
            return {
              ...previous,
              // The login summary contains accounts, not organization data.
              // Never treat it as a successful organization bootstrap.
              status: resolveLoginDirectorySummaryStatus({ brandId, readyBrandId: organizationReadyBrandRef.current, previous, bootstrapStillRunning }),
              brandId,
              reason: "directory-summary-live",
              error: organizationReadyBrandRef.current === brandId || previous.brandId !== brandId ? "" : previous.error,
              updatedAtText: summary.updatedAtText || new Date().toISOString(),
            };
          });
        } catch (error) {
          // Summary 尚未 seed／版本不相容時沿用既有 Backend directory；不做大型 fallback read。
          console.warn("登入名單即時同步暫不可用，沿用目前名單:", error?.message || error);
        }
      },
      (error) => {
        console.warn("登入名單即時同步失敗，沿用目前名單:", error);
      }
    );

    return () => unsubscribe();
  }, [
    user,
    userRole,
    pendingDeviceLogin,
    hasSelectedBrand,
    currentBrandId,
    getCollectionPath,
    getStableReadMeta,
    publishSanitizedLoginDirectory,
    updateAccountDirectoryState,
  ]);

  useEffect(() => {
    if (!hasVerifiedApplicationSession) return;

    const unsubReadTrackerConfig = onSnapshot(getDocPath("read_tracker_config"), (s) => {
      trackReadSource("read_tracker_config", s.exists() ? 1 : 0, getReadMeta("read_tracker_config"));
      const remoteConfig = s.exists() ? s.data() : { mode: "off" };
      readTrackerConfigRef.current = remoteConfig;
      setReadTrackerConfigState(remoteConfig);

      const effectiveMode = resolveReadTrackerModeFromConfig(remoteConfig);
      const scheduleStatus = getReadTrackerScheduleStatus(remoteConfig);

      if (["off", "local", "global"].includes(effectiveMode)) {
        setReadTrackerMode(effectiveMode);
      }

      if (remoteConfig.scheduleEnabled) {
        console.info("[READ TRACKER SCHEDULE]", {
          effectiveMode,
          status: scheduleStatus.label,
          nowTime: scheduleStatus.nowTime,
          startTime: scheduleStatus.startTime,
          endTime: scheduleStatus.endTime,
        });
      }
    }, (error) => {
      console.warn("read tracker config sync failed", error);
    });

    return () => unsubReadTrackerConfig();
  }, [hasVerifiedApplicationSession, getDocPath, getReadMeta]);

  useEffect(() => {
    if (!hasVerifiedApplicationSession) return;

    let timerId = null;
    let cancelled = false;

    const applyScheduledReadTrackerMode = () => {
      if (cancelled) return;

      const remoteConfig = readTrackerConfigRef.current || { mode: "off" };
      const effectiveMode = resolveReadTrackerModeFromConfig(remoteConfig);

      if (["off", "local", "global"].includes(effectiveMode)) {
        setReadTrackerMode(effectiveMode);
      }

      const nextDelayMs = getReadTrackerNextScheduleBoundaryDelayMs(remoteConfig);
      if (nextDelayMs !== null) {
        timerId = window.setTimeout(applyScheduledReadTrackerMode, nextDelayMs);
      }
    };

    applyScheduledReadTrackerMode();

    return () => {
      cancelled = true;
      if (timerId) window.clearTimeout(timerId);
    };
  }, [hasVerifiedApplicationSession, readTrackerConfigState]);

  const lowFrequencyCacheRef = useRef({});

  // ★ P2 Read Optimization：Raw monthly_targets 的編輯 authority 已下放 TargetView。
  // TargetView 只監聽「選定店家 × 選定年份」的 canonical document-id prefix；
  // CYJ 新店 legacy alias 只做一次 bounded fallback。App 不再持有完整 collection listener / budgets mirror。

  // ★ KPI 參數獨立常駐監聽：
  // kpi_targets 只有 1 doc，必須在登入 / 品牌切換後穩定讀回，避免登出重登後還原成預設值。
  useEffect(() => {
    if (!hasVerifiedApplicationSession) {
      setTargets({ newASP: null, trafficASP: 1200, benchmarks: {} });
      return undefined;
    }

    const unsubKpiTargets = onSnapshot(
      getDocPath("kpi_targets"),
      (kpiSnap) => {
        trackReadSource("kpi_targets_live", kpiSnap.exists() ? 1 : 0, getStableReadMeta("kpi_targets_live"));
        const data = kpiSnap.exists() ? kpiSnap.data() : {};
        const newAspResult = validPositiveSetting(data.newASP);
        setTargets({
          ...data,
          newASP: newAspResult.valid ? newAspResult.value : null,
          trafficASP: Number(data.trafficASP ?? 1200),
          benchmarks: data?.benchmarks && typeof data.benchmarks === "object" ? data.benchmarks : {},
        });
      },
      (error) => console.error("kpi_targets 即時監聽失敗:", error)
    );

    return () => {
      try { unsubKpiTargets && unsubKpiTargets(); } catch (error) { console.warn("kpi_targets unsubscribe failed", error); }
    };
  }, [hasVerifiedApplicationSession, currentBrandId, getDocPath, getStableReadMeta]);

  // ★ monthly_targets_summary 輕量即時監聽：
  // 監聽「目前選擇月份」的目標 Summary，供 Dashboard / Ranking / Annual 等一般分析頁使用。
  // Raw monthly_targets 編輯讀取已由 TargetView 改成 selected-store × selected-year bounded scope。
  useEffect(() => {
    if (!hasVerifiedApplicationSession || !selectedYearMonth) {
      setMonthlyTargetSummary(null);
      setMonthlyTargetReadState({ brandId: "", yearMonth: "", status: "loading" });
      return;
    }

    const scope = { brandId: currentBrand?.id || "", yearMonth: selectedYearMonth };
    setMonthlyTargetSummary(null);
    setMonthlyTargetReadState({ ...scope, status: "loading" });
    return listenToTargetSummary({
      subscribe: (next, fail) => onSnapshot(doc(getCollectionPath("monthly_targets_summary"), selectedYearMonth), next, fail),
      onSnapshot: (summarySnap) => {
        trackReadSource("monthly_targets_summary_live", summarySnap.exists() ? 1 : 0, getStableReadMeta("monthly_targets_summary_live"));
        setMonthlyTargetSummary(summarySnap.exists() ? { id: summarySnap.id, ...summarySnap.data() } : null);
        setMonthlyTargetReadState({ ...scope, status: "ready" });
      },
      onFailure: (error, retrying) => {
        console.error("monthly_targets_summary 即時監聽失敗:", error);
        setMonthlyTargetSummary(null);
        setMonthlyTargetReadState({ ...scope, status: retrying ? "loading" : "error" });
      },
    });
  }, [hasVerifiedApplicationSession, selectedYearMonth, currentBrand?.id, getCollectionPath, getStableReadMeta, monthlyTargetRetry]);

  // Batch 7：Current/detail + Annual Formal consumers 共用單一 Store Lifecycle Master listener。
  // 只在正式營運 consumer views 啟用；不建立 per-store listener、query 或 polling。
  const shouldLoadCurrentLifecycleMaster = OPERATIONAL_FORMAL_LIFECYCLE_VIEWS.has(activeView);
  const shouldKeepCurrentLifecycleMasterLive = Boolean(hasVerifiedApplicationSession)
    && shouldLoadCurrentLifecycleMaster
    && isPageVisible
    && isOnline
    && !isLowPowerMode;

  useEffect(() => {
    const brandId = currentBrand?.id || currentBrandId || "";
    if (!hasVerifiedApplicationSession || !shouldLoadCurrentLifecycleMaster) {
      setCurrentLifecycleMasterState({ brandId: "", ready: false, data: null, error: null });
      return undefined;
    }

    if (!shouldKeepCurrentLifecycleMasterLive) return undefined;

    setCurrentLifecycleMasterState((prev) => (
      prev.brandId === brandId
        ? { ...prev, ready: false, error: null }
        : { brandId, ready: false, data: null, error: null }
    ));

    const lifecycleRef = doc(getCollectionPath("store_lifecycle"), "master");
    const unsubscribe = onSnapshot(
      lifecycleRef,
      (snap) => {
        trackReadSource(
          "store_lifecycle_master_operational",
          snap.exists() ? 1 : 0,
          getStableReadMeta("store_lifecycle_master_operational")
        );
        setCurrentLifecycleMasterState({
          brandId,
          ready: true,
          data: snap.exists() ? { id: snap.id, ...snap.data() } : null,
          error: snap.exists() ? null : new Error("STORE_LIFECYCLE_MASTER_MISSING"),
        });
      },
      (error) => {
        console.error("Store Lifecycle Master 即時監聽失敗:", error);
        setCurrentLifecycleMasterState({ brandId, ready: true, data: null, error });
      }
    );

    return () => unsubscribe();
  }, [
    hasVerifiedApplicationSession,
    currentBrand?.id,
    currentBrandId,
    getCollectionPath,
    getStableReadMeta,
    shouldLoadCurrentLifecycleMaster,
    shouldKeepCurrentLifecycleMasterLive,
  ]);

  // ★ 報表 summary-first v1：
  // Ranking / Regional 優先讀 dashboard_summary / rankings_summary，不再一進頁面就讀整月 daily_reports。
  // 若 Summary 不存在，才允許 App 回退到明細監聽，保留正式營運數字安全性。
  useEffect(() => {
    if (!hasVerifiedApplicationSession || !selectedYearMonth) {
      setCurrentDashboardSummary(null);
      setCurrentRankingsSummary(null);
      setCurrentReportSummaryReady(false);
      setCurrentReportSummaryReadyYearMonth("");
      setCurrentReportSummaryReadyBrandId("");
      return undefined;
    }

    let dashboardLoaded = false;
    let rankingsLoaded = false;

    const publishReady = () => {
      if (dashboardLoaded && rankingsLoaded) {
        setCurrentReportSummaryReady(true);
        setCurrentReportSummaryReadyYearMonth(selectedYearMonth);
        setCurrentReportSummaryReadyBrandId(currentBrand?.id || "");
      }
    };

    setCurrentDashboardSummary(null);
    setCurrentRankingsSummary(null);
    setCurrentReportSummaryReady(false);
    setCurrentReportSummaryReadyYearMonth("");
    setCurrentReportSummaryReadyBrandId("");

    const unsubDashboardSummary = onSnapshot(
      doc(getCollectionPath("dashboard_summary"), selectedYearMonth),
      (snap) => {
        trackReadSource("dashboard_summary_current_for_reports", snap.exists() ? 1 : 0, getStableReadMeta("dashboard_summary_current_for_reports"));
        setCurrentDashboardSummary(snap.exists() ? { id: snap.id, ...snap.data() } : null);
        dashboardLoaded = true;
        publishReady();
      },
      (error) => {
        console.error("dashboard_summary 報表輕量監聽失敗:", error);
        setCurrentDashboardSummary(null);
        dashboardLoaded = true;
        publishReady();
      }
    );

    const unsubRankingsSummary = onSnapshot(
      doc(getCollectionPath("rankings_summary"), selectedYearMonth),
      (snap) => {
        trackReadSource("rankings_summary_current_for_reports", snap.exists() ? 1 : 0, getStableReadMeta("rankings_summary_current_for_reports"));
        setCurrentRankingsSummary(snap.exists() ? { id: snap.id, ...snap.data() } : null);
        rankingsLoaded = true;
        publishReady();
      },
      (error) => {
        console.error("rankings_summary 報表輕量監聽失敗:", error);
        setCurrentRankingsSummary(null);
        rankingsLoaded = true;
        publishReady();
      }
    );

    return () => {
      try { unsubDashboardSummary && unsubDashboardSummary(); } catch (error) { console.warn("dashboard_summary report unsubscribe failed", error); }
      try { unsubRankingsSummary && unsubRankingsSummary(); } catch (error) { console.warn("rankings_summary report unsubscribe failed", error); }
    };
  }, [hasVerifiedApplicationSession, selectedYearMonth, currentBrand?.id, getCollectionPath, getStableReadMeta]);

  useEffect(() => {
    if (!user) return;

    const verifiedIdentity = applicationSessionIdentityRef.current || {};
    const userMatchesVerifiedApplicationIdentity = Boolean(
      !user.isAnonymous &&
      String(user.uid || "") &&
      String(user.uid || "") === String(verifiedIdentity.uid || "") &&
      String(verifiedIdentity.brandId || "").trim().toLowerCase() === String(currentBrandId || "").trim().toLowerCase()
    );

    // Publishing the verified Firebase user after an interactive Authority
    // read is not a brand transition. The prior anonymous bootstrap already
    // loaded this brand's global data; resetting it here would retire the
    // just-completed Authority request and turn a valid login into stale.
    if (userMatchesVerifiedApplicationIdentity) {
      if (organizationReadyBrandRef.current !== currentBrandId && !accountDirectoryInFlightRef.current) {
        fetchGlobalData({ reason: "verified-organization-recovery", preserveExisting: false, force: true });
      }
      return;
    }

    // 切換品牌時取消上一品牌尚未完成的請求，避免舊資料晚到後覆蓋新品牌。
    accountDirectoryRequestRef.current += 1;
    accountDirectoryInFlightRef.current = false;
    organizationReadyBrandRef.current = "";
    accountDirectorySummaryRevisionRef.current = { brandId: currentBrandId, revision: 0 };
    activityPermissionRequestRef.current += 1;
    permissionPublicationEpochRef.current += 1;
    permissionAuthorityRevisionRef.current = { brandId: "", principalKey: "", revision: 0 };
    setActivityPermissionReadiness({ status: "unready", brandId: "", roleId: "", principalKey: "", runtimeEpoch: ACTIVITY_PERMISSION_RUNTIME_EPOCH });
    setPermissionContext({ status: "unready", brandId: "", principalKey: "", requestEpoch: permissionPublicationEpochRef.current, requestType: "", revision: 0 });

    setManagers({});
    setManagerOrder([]);
    setLoginDirectory(EMPTY_LOGIN_DIRECTORY);
    setStoreAccounts([]);
    setManagerAuth({});
    setTherapists([]);
    setDirectorAuth({});
    setTrainerAuth({ accounts: {}, trainerOrder: [] });
    setAdminCredentialSourceState({ status: "idle", brandId: currentBrandId, view: "", error: "" });
    setDelegations([]);
    setTherapistSchedules({});
    setTherapistTargets({});
    setPermissions(DEFAULT_PERMISSIONS);
    setSecurityConfig(DEFAULT_SECURITY_CONFIG);
    setFeatureFlags(DEFAULT_FEATURE_FLAGS);

    updateAccountDirectoryState({
      status: "loading",
      brandId: currentBrandId,
      attempt: 1,
      reason: "brand-switch",
      error: "",
      updatedAtText: "",
    });

    fetchGlobalData({
      reason: "brand-switch",
      preserveExisting: false,
      force: true,
    });
  }, [user, currentBrandId, fetchGlobalData, updateAccountDirectoryState]);

  useEffect(() => {
    if (!user) return undefined;

    const recoverIncompleteDirectory = () => {
      const state = accountDirectoryStateRef.current || {};
      const shouldRecover = ["idle", "loading", "error"].includes(state.status);
      if (!shouldRecover || accountDirectoryInFlightRef.current) return;

      fetchGlobalData({
        reason: "connection-recovery",
        preserveExisting: false,
        force: true,
      });
    };

    const handleVisibilityChange = () => {
      if (document.visibilityState === "visible") recoverIncompleteDirectory();
    };

    window.addEventListener("online", recoverIncompleteDirectory);
    document.addEventListener("visibilitychange", handleVisibilityChange);

    return () => {
      window.removeEventListener("online", recoverIncompleteDirectory);
      document.removeEventListener("visibilitychange", handleVisibilityChange);
    };
  }, [user, fetchGlobalData]);

  // Admin Credential Writer Retirement：系統設定與管師帳號只使用 sanitized directory。
  // Browser 不再讀取 store_account_data / manager_auth / trainer_auth / director_auth credential 文件。
  // 需要變更或查看密碼時，一律走 Backend authority 的單筆、明確動作。
  useEffect(() => {
    const brandId = String(currentBrandId || "").trim().toLowerCase();
    const isDirectorAdmin = userRole === "director" && Boolean(currentUser) && canDirectorAccessView(activeView);
    const canUseTherapistManager = (
      activeView === "therapist-manager" &&
      Boolean(currentUser) &&
      (userRole === "director" || userRole === "trainer") &&
      canDirectorAccessView("therapist-manager")
    );
    const ownsSanitizedAdminView = (
      (isDirectorAdmin && activeView === "settings") ||
      canUseTherapistManager
    );

    const directory = loginDirectory?.brandId === brandId ? loginDirectory : EMPTY_LOGIN_DIRECTORY;
    setStoreAccounts(Array.isArray(directory.stores) ? directory.stores.map((item) => ({ ...item })) : []);
    setTherapists(Array.isArray(directory.therapists) ? directory.therapists.map((data) => {
      const storeName = data.store || data.storeName || data.primaryStore || (Array.isArray(data.stores) ? data.stores[0] : "");
      const managerName = data.manager || data.managerName || data.region || data.area || "";
      return {
        ...data,
        id: String(data.id || ""),
        store: storeName,
        storeName: data.storeName || storeName,
        manager: managerName,
        managerName: data.managerName || managerName,
        normalizedStoreCore: normalizeStore(storeName),
      };
    }) : []);
    setManagerAuth({});
    setTrainerAuth({ accounts: {}, trainerOrder: [] });
    setDirectorAuth({});

    if (ownsSanitizedAdminView) {
      setAdminCredentialSourceState({ status: "ready", brandId, view: activeView, error: "" });
    } else {
      setAdminCredentialSourceState({ status: "idle", brandId, view: "", error: "" });
    }
  }, [
    userRole,
    currentUser,
    activeView,
    currentBrandId,
    loginDirectory,
    accountDirectoryState.updatedAtText,
    canDirectorAccessView,
    normalizeStore,
  ]);

  useEffect(() => {
    if (!hasVerifiedApplicationSession) return;

    const targetYearStr = String(selectedYear);
    let isMounted = true;
    const lowFrequencyUnsubs = [];

    const fetchLowFrequencyData = async () => {
      try {
        const cacheTtlMs = 10 * 60 * 1000;
        const nowMs = Date.now();

        const shouldLoadSchedules = therapistModuleEnabled && (activeView === "t-schedule" || (activeView === "audit" && auditType === "therapist-daily"));

        // P2-A2.1 / Trainer Dashboard Mode：Dashboard 門市模式不需要管理師年度目標。
        // 可切換角色（含教專）只在 viewMode=therapist 時啟動；管理師角色本身固定使用人員績效。
        // t-targets / therapist-target audit 仍保留原本完整年度 live authority。
        const shouldLoadTherapistTargets = therapistModuleEnabled && (
          activeView === "t-targets" ||
          (activeView === "audit" && auditType === "therapist-target") ||
          (
            activeView === "dashboard" &&
            (dashboardViewMode === "therapist" || userRole === "therapist")
          )
        );

        if (shouldLoadSchedules) {
          setTherapistSchedulesLoad({ brandId: currentBrandId, year: targetYearStr, status: "loading" });
          const scheduleCacheKey = `${currentBrand.id}_${targetYearStr}_therapist_schedules_v2`;
          const scheduleCached = lowFrequencyCacheRef.current[scheduleCacheKey];

          if (activeView !== "t-schedule" && scheduleCached && scheduleCached.expiresAt > nowMs) {
            setTherapistSchedules(scheduleCached.data || {});
            setTherapistSchedulesLoad({ brandId: currentBrandId, year: targetYearStr, status: "ready" });
            trackReadSource("therapist_schedules_year_cache_hit", 0, getStableReadMeta("therapist_schedules_year_cache_hit"));
          } else {
            const scheduleSnap = await getDocs(query(getCollectionPath("therapist_schedules"), where("year", "==", targetYearStr)));
            trackReadSource("therapist_schedules_year", scheduleSnap.docs.length, getStableReadMeta("therapist_schedules_year_lazy"));

            if (!isMounted) return;
            if (scheduleSnap.metadata?.fromCache) {
              setTherapistSchedulesLoad({ brandId: currentBrandId, year: targetYearStr, status: "offline" });
              return;
            }

            const schedules = {};
            scheduleSnap.docs.forEach((d) => (schedules[d.id] = d.data()));
            setTherapistSchedules(schedules);
            setTherapistSchedulesLoad({ brandId: currentBrandId, year: targetYearStr, status: "ready" });
            lowFrequencyCacheRef.current[scheduleCacheKey] = {
              data: schedules,
              expiresAt: nowMs + cacheTtlMs,
            };
          }
        } else {
          setTherapistSchedules({});
          setTherapistSchedulesLoad({ brandId: "", year: "", status: "idle" });
        }

        if (shouldLoadTherapistTargets) {
          setTherapistTargetsLoad({ brandId: currentBrandId, year: targetYearStr, status: "loading" });
          const unsubTherapistTargets = onSnapshot(
            query(getCollectionPath("therapist_targets"), where("year", "==", targetYearStr)),
            { includeMetadataChanges: true },
            (tTargetSnap) => {
              if (!isMounted) return;
              if (tTargetSnap.metadata?.fromCache) {
                setTherapistTargetsLoad({ brandId: currentBrandId, year: targetYearStr, status: "offline" });
                return;
              }
              trackSnapshotRead("therapist_targets_year_live", tTargetSnap, getStableReadMeta("therapist_targets_year_live"));
              const t = {};
              tTargetSnap.docs.forEach((d) => (t[d.id] = d.data()));
              setTherapistTargets(t);
              setTherapistTargetsLoad({ brandId: currentBrandId, year: targetYearStr, status: "ready" });
            },
            (error) => { if (isMounted) setTherapistTargetsLoad({ brandId: currentBrandId, year: targetYearStr, status: "error" }); console.error("therapist_targets 即時監聽失敗:", error); }
          );
          lowFrequencyUnsubs.push(unsubTherapistTargets);
        } else {
          setTherapistTargets({});
          setTherapistTargetsLoad({ brandId: "", year: "", status: "idle" });
        }
      } catch (error) {
        if (isMounted) {
          setTherapistSchedulesLoad({ brandId: currentBrandId, year: targetYearStr, status: "error" });
          setTherapistTargetsLoad({ brandId: currentBrandId, year: targetYearStr, status: "error" });
        }
        console.error("Fetch low frequency data error:", error);
      }
    };

    fetchLowFrequencyData();

    return () => {
      isMounted = false;
      lowFrequencyUnsubs.forEach((unsubscribe) => {
        try { unsubscribe && unsubscribe(); } catch (error) { console.warn("low frequency unsubscribe failed", error); }
      });
    };
  }, [hasVerifiedApplicationSession, currentBrandId, currentBrand, getCollectionPath, selectedYear, activeView, auditType, therapistModuleEnabled, dashboardViewMode, userRole, getStableReadMeta]);

  useEffect(() => {
    if (!hasVerifiedApplicationSession) {
      setDailyLoginCount(0);
      setYesterdayLoginCount(0);
      return;
    }

    const todayStr = formatLocalYYYYMMDD(new Date());
    const d = new Date();
    d.setDate(d.getDate() - 1);
    const yesterdayStr = formatLocalYYYYMMDD(d);

    const unsubStatsToday = onSnapshot(doc(getCollectionPath("system_stats"), todayStr), (s) => {
      trackReadSource("system_stats_today", s.exists() ? 1 : 0, getStableReadMeta("system_stats_today"));
      if (s.exists()) setDailyLoginCount(s.data().count || 0);
      else setDailyLoginCount(0);
    });

    const unsubStatsYesterday = onSnapshot(doc(getCollectionPath("system_stats"), yesterdayStr), (s) => {
      trackReadSource("system_stats_yesterday", s.exists() ? 1 : 0, getStableReadMeta("system_stats_yesterday"));
      if (s.exists()) setYesterdayLoginCount(s.data().count || 0);
      else setYesterdayLoginCount(0);
    });

    return () => {
      unsubStatsToday();
      unsubStatsYesterday();
    };
  }, [hasVerifiedApplicationSession, currentBrandId, getCollectionPath, getStableReadMeta]);


  const monthCacheRef = useRef({});
  const historicalDirtyHandledRef = useRef({});

  // ★ 歷史 Summary 一變 dirty，就讓目前月份的明細快取失效並觸發一次性重抓。
  // 這個 listener 只監聽 1 個 flag doc；不會把歷史 daily_reports 改回長駐監聽。
  useEffect(() => {
    if (!hasVerifiedApplicationSession || !selectedYearMonth) {
      setCurrentSummaryRecalcFlagState({ brandId: "", yearMonth: "", ready: false, data: null, error: null });
      setHistoricalDetailRefreshState({
        yearMonth: "",
        status: "idle",
        lastDirtyAtText: "",
        requestedAtText: "",
        loadedAtText: "",
        error: "",
      });
      return undefined;
    }

    const now = new Date();
    const currentYearMonth = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
    if (selectedYearMonth >= currentYearMonth) {
      setCurrentSummaryRecalcFlagState({
        brandId: currentBrand?.id || "",
        yearMonth: selectedYearMonth,
        ready: true,
        data: null,
        error: null,
      });
      setHistoricalDetailRefreshState((prev) => (
        prev.yearMonth === selectedYearMonth
          ? { ...prev, status: "idle", error: "" }
          : prev
      ));
      return undefined;
    }

    setCurrentSummaryRecalcFlagState({
      brandId: currentBrand?.id || "",
      yearMonth: selectedYearMonth,
      ready: false,
      data: null,
      error: null,
    });

    const flagRef = doc(getCollectionPath("summary_recalc_flags"), selectedYearMonth);
    const unsubscribe = onSnapshot(
      flagRef,
      (snap) => {
        trackReadSource(
          "summary_recalc_flag_history_detail_refresh",
          snap.exists() ? 1 : 0,
          getStableReadMeta("summary_recalc_flag_history_detail_refresh")
        );

        const data = snap.exists() ? { id: snap.id, ...snap.data() } : null;
        setCurrentSummaryRecalcFlagState({
          brandId: currentBrand?.id || "",
          yearMonth: selectedYearMonth,
          ready: true,
          data,
          error: null,
        });

        if (!data) return;
        const status = String(data.status || "").toLowerCase();
        const isDirty = data.dirty === true || ["dirty", "pending", "rebuilding"].includes(status);
        if (!isDirty) return;

        const dirtyMillis =
          data.lastDirtyAt?.toMillis?.() ||
          data.updatedAt?.toMillis?.() ||
          0;
        const lastDirtyAtText = String(
          data.lastDirtyAtText ||
          data.updatedAtText ||
          (dirtyMillis ? new Date(dirtyMillis).toISOString() : "") ||
          "dirty"
        );
        const requestKey = `${currentBrand.id}_${selectedYearMonth}_${lastDirtyAtText}`;

        if (historicalDirtyHandledRef.current[selectedYearMonth] === requestKey) return;
        historicalDirtyHandledRef.current[selectedYearMonth] = requestKey;

        // 同月份可能存在 daily / therapist 等不同 cacheKey，全部清掉，避免 fallback 取到舊快取。
        const cachePrefix = `${currentBrand.id}_${selectedYearMonth.replace("-", "_")}_`;
        Object.keys(monthCacheRef.current).forEach((key) => {
          if (key.startsWith(cachePrefix)) delete monthCacheRef.current[key];
        });

        setHistoricalDetailRefreshState({
          yearMonth: selectedYearMonth,
          status: "requested",
          lastDirtyAtText,
          requestedAtText: new Date().toISOString(),
          loadedAtText: "",
          error: "",
        });
        setHistoricalDetailRefreshToken((prev) => prev + 1);
      },
      (error) => {
        console.error("歷史月份 dirty flag 監聽失敗:", error);
        setCurrentSummaryRecalcFlagState({
          brandId: currentBrand?.id || "",
          yearMonth: selectedYearMonth,
          ready: true,
          data: null,
          error,
        });
        setHistoricalDetailRefreshState((prev) => ({
          ...prev,
          yearMonth: selectedYearMonth,
          status: "error",
          error: error?.message || "歷史月份狀態監聽失敗",
        }));
      }
    );

    return () => {
      try { unsubscribe && unsubscribe(); } catch (error) { console.warn("history detail refresh flag unsubscribe failed", error); }
    };
  }, [hasVerifiedApplicationSession, selectedYearMonth, currentBrand.id, getCollectionPath, getStableReadMeta]);

  // Runtime stabilization — Historical Summary readiness one-shot recovery.
  //
  // Normal path: existing onSnapshot callbacks win before 10s => extra reads 0.
  // Stall path: point-read only the unresolved authority groups, max 3 docs:
  // dashboard_summary/{YM}, rankings_summary/{YM}, summary_recalc_flags/{YM}.
  // This is not polling and does not reopen historical daily_reports as a listener.
  useEffect(() => {
    if (!hasVerifiedApplicationSession || !selectedYearMonth) return undefined;

    const now = new Date();
    const currentYearMonth = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
    if (selectedYearMonth >= currentYearMonth) return undefined;

    const brandIdAtStart = currentBrand?.id || "";
    const summaryReadyForMonth = Boolean(
      currentReportSummaryReady &&
      currentReportSummaryReadyYearMonth === selectedYearMonth &&
      currentReportSummaryReadyBrandId === brandIdAtStart
    );
    const flagReadyForMonth = Boolean(
      currentSummaryRecalcFlagState?.ready === true &&
      currentSummaryRecalcFlagState?.yearMonth === selectedYearMonth &&
      currentSummaryRecalcFlagState?.brandId === brandIdAtStart
    );

    if (summaryReadyForMonth && flagReadyForMonth) return undefined;

    let cancelled = false;
    const recoveryTimer = setTimeout(async () => {
      const tasks = [];

      if (!summaryReadyForMonth) {
        tasks.push({
          key: "dashboard",
          source: "dashboard_summary_readiness_recovery",
          promise: getDoc(doc(getCollectionPath("dashboard_summary"), selectedYearMonth)),
        });
        tasks.push({
          key: "rankings",
          source: "rankings_summary_readiness_recovery",
          promise: getDoc(doc(getCollectionPath("rankings_summary"), selectedYearMonth)),
        });
      }

      if (!flagReadyForMonth) {
        tasks.push({
          key: "flag",
          source: "summary_recalc_flag_readiness_recovery",
          promise: getDoc(doc(getCollectionPath("summary_recalc_flags"), selectedYearMonth)),
        });
      }

      const settled = await Promise.all(tasks.map(async (task) => {
        try {
          return { ...task, snap: await task.promise, error: null };
        } catch (error) {
          return { ...task, snap: null, error };
        }
      }));

      if (cancelled) return;

      const byKey = Object.fromEntries(settled.map((row) => [row.key, row]));
      settled.forEach((row) => {
        if (!row.snap) return;
        trackReadSource(
          row.source,
          row.snap.exists() ? 1 : 0,
          getStableReadMeta(row.source)
        );
      });

      if (!summaryReadyForMonth) {
        const dashboardResult = byKey.dashboard || {};
        const rankingsResult = byKey.rankings || {};

        if (dashboardResult.error || rankingsResult.error) {
          console.warn(
            "Historical Summary readiness recovery encountered an error:",
            dashboardResult.error || rankingsResult.error
          );
        }

        setCurrentDashboardSummary(
          dashboardResult.snap?.exists()
            ? { id: dashboardResult.snap.id, ...dashboardResult.snap.data() }
            : null
        );
        setCurrentRankingsSummary(
          rankingsResult.snap?.exists()
            ? { id: rankingsResult.snap.id, ...rankingsResult.snap.data() }
            : null
        );
        // Important: even a point-read error ends the infinite LOADING state and
        // lets the existing read policy choose the safe fallback/error path.
        setCurrentReportSummaryReady(true);
        setCurrentReportSummaryReadyYearMonth(selectedYearMonth);
        setCurrentReportSummaryReadyBrandId(brandIdAtStart);
      }

      if (!flagReadyForMonth) {
        const flagResult = byKey.flag || {};
        if (flagResult.error) {
          console.warn("Historical Summary flag readiness recovery failed:", flagResult.error);
        }
        setCurrentSummaryRecalcFlagState({
          brandId: brandIdAtStart,
          yearMonth: selectedYearMonth,
          ready: true,
          data: flagResult.snap?.exists()
            ? { id: flagResult.snap.id, ...flagResult.snap.data() }
            : null,
          error: flagResult.error || null,
        });
      }
    }, HISTORICAL_SUMMARY_READINESS_RECOVERY_DELAY_MS);

    return () => {
      cancelled = true;
      clearTimeout(recoveryTimer);
    };
  }, [
    hasVerifiedApplicationSession,
    selectedYearMonth,
    currentBrand?.id,
    currentReportSummaryReady,
    currentReportSummaryReadyYearMonth,
    currentReportSummaryReadyBrandId,
    currentSummaryRecalcFlagState?.brandId,
    currentSummaryRecalcFlagState?.yearMonth,
    currentSummaryRecalcFlagState?.ready,
    getCollectionPath,
    getStableReadMeta,
  ]);

  // FRD-A5：Annual data authority 移出 App；App 僅保留 dependency wiring / AppContext publication。
  const {
    annualAggregatedData,
    annualDashboardSummaries,
    annualSummaryStatusMap,
    annualSummaryLoadState,
    annualMonthlyTargetSummaries,
    annualTargetSummaryLoadState,
    annualAggregateLoadState,
    therapistAnnualAggregatedData,
  } = useAnnualDataAuthority({
    hasVerifiedApplicationSession,
    currentBrand,
    selectedYear,
    activeView: userRole === 'therapist' && activeView === 'annual' ? '' : activeView,
    isLowPowerMode,
    getCollectionPath,
    getStableReadMeta,
    systemExclusionState,
    currentLifecycleMasterState,
  });

  useEffect(() => {
    const targetYear = String(selectedYear);
    const targetMonth = String(selectedMonth).padStart(2, '0');
    const targetYearMonth = `${targetYear}-${targetMonth}`;

    const now = new Date();
    const currentRealYear = String(now.getFullYear());
    const currentRealMonth = String(now.getMonth() + 1).padStart(2, '0');
    const isCurrentMonth = (targetYear === currentRealYear && targetMonth === currentRealMonth);

    const isHistoricalRefreshRequested =
      !isCurrentMonth &&
      historicalDetailRefreshState.yearMonth === targetYearMonth &&
      ["requested", "loading"].includes(historicalDetailRefreshState.status);

    const isSummaryFirstReportView = activeView === "ranking" || activeView === "regional";
    const isStoreAnalysisScopedView = activeView === "store-analysis";
    const dashboardSummaryYearMonth = String(currentDashboardSummary?.yearMonth || currentDashboardSummary?.id || "");
    const rankingsSummaryYearMonth = String(currentRankingsSummary?.yearMonth || currentRankingsSummary?.id || "");
    const hasUsableDashboardSummary = Boolean(
      dashboardSummaryYearMonth === targetYearMonth &&
      rankingsSummaryYearMonth === targetYearMonth &&
      isFormalReportSummaryPairCompatible({
        dashboardSummary: currentDashboardSummary,
        rankingsSummary: currentRankingsSummary,
        yearMonth: targetYearMonth,
        brandId: currentBrand?.id || "",
      })
    );
    const reportSummaryReadyForMonth = Boolean(
      currentReportSummaryReady &&
      currentReportSummaryReadyYearMonth === targetYearMonth &&
      currentReportSummaryReadyBrandId === currentBrand?.id
    );
    const summaryFlagReadyForMonth = Boolean(
      currentSummaryRecalcFlagState?.brandId === currentBrand?.id &&
      currentSummaryRecalcFlagState?.yearMonth === targetYearMonth &&
      currentSummaryRecalcFlagState?.ready === true
    );
    const systemExclusionTrust = inspectHistoricalSystemExclusionTrust({
      currentState: systemExclusionState,
      brandId: currentBrand?.id || "",
      summaries: [currentDashboardSummary, currentRankingsSummary],
      summaryFlag: currentSummaryRecalcFlagState?.data || null,
    });
    const reportingCalendarTrust = inspectHistoricalReportingCalendarTrust({
      currentLifecycleMasterState,
      dashboardSummary: currentDashboardSummary,
      summaryFlag: currentSummaryRecalcFlagState?.data || null,
      brandId: currentBrand?.id || "",
    });
    const dashboardReadPolicy = resolveHistoricalDashboardReadPolicy({
      isCurrentMonth,
      historicalRefreshRequested: isHistoricalRefreshRequested,
      reportSummaryReady: reportSummaryReadyForMonth,
      hasUsableDashboardSummary,
      summaryFlagReady: summaryFlagReadyForMonth,
      summaryFlag: currentSummaryRecalcFlagState?.data || null,
      summaryFlagError: currentSummaryRecalcFlagState?.error || null,
      systemExclusionTrusted: systemExclusionTrust.trusted,
      systemExclusionReason: systemExclusionTrust.reason,
      reportingCalendarTrusted: reportingCalendarTrust.trusted,
      reportingCalendarReason: reportingCalendarTrust.reason,
    });

    // P2-A2.2B：Audit 四個子頁只載入自己真正需要的 Raw report authority。
    // daily             -> daily_reports only
    // therapist-daily   -> therapist_daily_reports only
    // target            -> neither Raw report source (uses monthly_targets)
    // therapist-target  -> neither Raw report source (uses therapist_targets)
    const auditNeedsDailyReports = activeView !== "audit" || auditType === "daily";
    const auditNeedsTherapistReports = activeView !== "audit" || auditType === "therapist-daily";

    const shouldLoadDailyReportData =
      MONTHLY_DAILY_REPORT_DATA_VIEWS.has(activeView) &&
      auditNeedsDailyReports &&
      (
        (activeView === "dashboard" || isSummaryFirstReportView)
          ? dashboardReadPolicy.shouldLoadDailyReports
          : (
              isHistoricalRefreshRequested ||
              (
                (!isStoreAnalysisScopedView || !storeAnalysisSelectedStore) &&
                (
                  !isSummaryFirstReportView ||
                  isCurrentMonth ||
                  (currentReportSummaryReady && !hasUsableDashboardSummary)
                )
              )
            )
      );

    const therapistSummaryMatchesScope = Boolean(
      therapistSummaryState?.active === true &&
      therapistSummaryState?.ready === true &&
      !therapistSummaryState?.error &&
      therapistSummaryState?.data &&
      String(therapistSummaryState?.brandId || "").trim().toLowerCase() === String(currentBrand?.id || "").trim().toLowerCase() &&
      therapistSummaryState?.yearMonth === targetYearMonth
    );
    const historicalTherapistReadPolicy = resolveHistoricalTherapistReadPolicy({
      isCurrentMonth,
      dashboardReadPolicy,
      therapistSummaryActive: therapistSummaryState?.active === true,
      therapistSummaryReady: therapistSummaryState?.ready === true,
      therapistSummaryError: therapistSummaryState?.error || null,
      hasUsableTherapistSummary: therapistSummaryMatchesScope,
      // Store role may intentionally enter excluded own-store self-view, whose detail semantics
      // are presentation-specific. Preserve that raw authority until a dedicated shared scope
      // contract is promoted upstream.
      preserveDetailFallback: userRole === "store",
    });
    const dashboardNeedsTherapistReports = Boolean(
      activeView === "dashboard" &&
      (dashboardViewMode === "therapist" || userRole === "therapist") &&
      historicalTherapistReadPolicy.shouldLoadTherapistReports
    );
    const shouldLoadTherapistReportData = therapistModuleEnabled && (
      (
        MONTHLY_THERAPIST_REPORT_DATA_VIEWS.has(activeView) &&
        auditNeedsTherapistReports
      ) ||
      dashboardNeedsTherapistReports
    );

    if (!hasVerifiedApplicationSession || isLowPowerMode || (!shouldLoadDailyReportData && !shouldLoadTherapistReportData)) {
      setRawData([]);
      setTherapistReports([]);
      return;
    }

    const cacheKey = `${currentBrand.id}_${targetYear}_${targetMonth}_${shouldLoadDailyReportData ? "daily" : "nodaily"}_${shouldLoadTherapistReportData ? "therapist" : "notherapist"}`;

    const startDate = `${targetYear}-${targetMonth}-01`;
    const endDate = `${targetYear}-${targetMonth}-31`;

    if (isCurrentMonth) {
      if (!shouldLoadDailyReportData) setRawData([]);
      if (!shouldLoadTherapistReportData) setTherapistReports([]);

      let unsubReports = null;
      let unsubProjectionStatus = null;
      let unsubProjectionReports = null;
      let unsubTherapistReports = null;
      let dailySourceMode = "";
      let disposed = false;

      const stopRawReports = () => {
        if (unsubReports) {
          try { unsubReports(); } catch (error) { console.warn("current-month raw reports unsubscribe failed", error); }
          unsubReports = null;
        }
      };

      const stopProjectionReports = () => {
        if (unsubProjectionReports) {
          try { unsubProjectionReports(); } catch (error) { console.warn("current-month projection unsubscribe failed", error); }
          unsubProjectionReports = null;
        }
      };

      const startRawReports = (reason = "RAW_DEFAULT") => {
        if (disposed || !shouldLoadDailyReportData || dailySourceMode === "raw") return;
        stopProjectionReports();
        dailySourceMode = "raw";
        unsubReports = onSnapshot(
          query(getCollectionPath("daily_reports"), where("date", ">=", startDate), where("date", "<=", endDate), orderBy("date", "desc")),
          (s) => {
            if (disposed || dailySourceMode !== "raw") return;
            trackSnapshotRead("daily_reports_current_month", s, {
              ...getStableReadMeta("daily_reports_current_month"),
              fallbackReason: reason,
            });
            setRawData(s.docs.map((d) => ({ id: d.id, ...d.data() })));
          },
          (error) => {
            console.error("當月店日報 Raw listener 讀取失敗:", error);
          }
        );
      };

      const startProjectionReports = () => {
        if (disposed || !shouldLoadDailyReportData || dailySourceMode === "projection") return;
        stopRawReports();
        dailySourceMode = "projection";
        unsubProjectionReports = onSnapshot(
          query(getCollectionPath("current_store_month_reports"), where("yearMonth", "==", targetYearMonth)),
          (snap) => {
            if (disposed || dailySourceMode !== "projection") return;
            trackSnapshotRead(
              "current_store_month_reports_current_month",
              snap,
              getStableReadMeta("current_store_month_reports_current_month")
            );
            const projection = flattenCurrentStoreMonthReports({
              documents: snap.docs.map((d) => ({ id: d.id, data: d.data() })),
              brandId: currentBrand?.id || "",
              yearMonth: targetYearMonth,
            });
            if (!projection.compatible) {
              console.warn("Current store-month Projection 不可用，切回 Raw:", projection.reason);
              dailySourceMode = "";
              startRawReports(projection.reason || "PROJECTION_INVALID");
              return;
            }
            setRawData(projection.reports);
          },
          (error) => {
            console.warn("Current store-month Projection listener 失敗，切回 Raw:", error);
            if (disposed) return;
            dailySourceMode = "";
            startRawReports("PROJECTION_LISTENER_ERROR");
          }
        );
      };

      const shouldAttemptProjection = Boolean(
        shouldLoadDailyReportData &&
        CURRENT_STORE_MONTH_PROJECTION_VIEWS.has(activeView) &&
        !(activeView === "store-analysis" && storeAnalysisSelectedStore)
      );

      if (shouldLoadDailyReportData) {
        if (shouldAttemptProjection) {
          const statusRef = doc(getCollectionPath("current_store_month_reports_status"), targetYearMonth);
          unsubProjectionStatus = onSnapshot(
            statusRef,
            (snap) => {
              if (disposed) return;
              trackReadSource(
                "current_store_month_reports_status_current_month",
                1,
                getStableReadMeta("current_store_month_reports_status_current_month")
              );
              const readiness = inspectCurrentStoreMonthReportsReadiness({
                status: snap.exists() ? snap.data() : null,
                brandId: currentBrand?.id || "",
                yearMonth: targetYearMonth,
              });
              if (readiness.ready) {
                startProjectionReports();
              } else {
                if (dailySourceMode !== "raw") {
                  dailySourceMode = "";
                  startRawReports(readiness.reason || "CONSUMER_NOT_READY");
                }
              }
            },
            (error) => {
              console.warn("Current store-month readiness status 讀取失敗，切回 Raw:", error);
              if (disposed) return;
              if (dailySourceMode !== "raw") {
                dailySourceMode = "";
                startRawReports("READINESS_STATUS_ERROR");
              }
            }
          );
        } else {
          startRawReports("RAW_VIEW_AUTHORITY");
        }
      }

      if (shouldLoadTherapistReportData) {
        unsubTherapistReports = onSnapshot(
          query(getCollectionPath("therapist_daily_reports"), where("date", ">=", startDate), where("date", "<=", endDate), orderBy("date", "desc")),
          (s) => {
            trackSnapshotRead("therapist_daily_reports_current_month", s, getStableReadMeta("therapist_daily_reports_current_month"));
            setTherapistReports(s.docs.map((d) => ({ id: d.id, ...d.data() })));
          }
        );
      }

      return () => {
        disposed = true;
        stopRawReports();
        stopProjectionReports();
        if (unsubProjectionStatus) unsubProjectionStatus();
        if (unsubTherapistReports) unsubTherapistReports();
      };

    } else {
      if (monthCacheRef.current[cacheKey]) {
        setRawData(monthCacheRef.current[cacheKey].reports);
        setTherapistReports(monthCacheRef.current[cacheKey].therapistReports);
        setHistoricalDetailRefreshState((prev) => (
          prev.yearMonth === targetYearMonth && ["requested", "loading"].includes(prev.status)
            ? { ...prev, status: "ready", loadedAtText: new Date().toISOString(), error: "" }
            : prev
        ));
        return;
      }

      // dirty 後先保留原畫面，並明確標示正在抓取最新明細；
      // 新資料完成後才一次替換，避免中途顯示 0 或半套資料。
      const isDirtyTriggeredRefresh = isHistoricalRefreshRequested;
      if (!isDirtyTriggeredRefresh) {
        setRawData([]);
        setTherapistReports([]);
      }
      setHistoricalDetailRefreshState((prev) => ({
        yearMonth: targetYearMonth,
        status: "loading",
        lastDirtyAtText: prev.yearMonth === targetYearMonth ? prev.lastDirtyAtText : "",
        requestedAtText: prev.yearMonth === targetYearMonth && prev.requestedAtText
          ? prev.requestedAtText
          : new Date().toISOString(),
        loadedAtText: "",
        error: "",
      }));

      let isMounted = true;

      const fetchPastMonth = async () => {
        try {
          const [reportsSnap, tReportsSnap] = await Promise.all([
            shouldLoadDailyReportData
              ? getDocs(query(getCollectionPath("daily_reports"), where("date", ">=", startDate), where("date", "<=", endDate), orderBy("date", "desc")))
              : Promise.resolve({ docs: [] }),
            shouldLoadTherapistReportData
              ? getDocs(query(getCollectionPath("therapist_daily_reports"), where("date", ">=", startDate), where("date", "<=", endDate), orderBy("date", "desc")))
              : Promise.resolve({ docs: [] })
          ]);

          if (shouldLoadDailyReportData) {
            trackReadSource(
              isDirtyTriggeredRefresh ? "daily_reports_past_month_dirty_refresh" : "daily_reports_past_month_getDocs",
              reportsSnap.docs.length,
              getStableReadMeta(isDirtyTriggeredRefresh ? "daily_reports_past_month_dirty_refresh" : "daily_reports_past_month_getDocs")
            );
          }
          if (shouldLoadTherapistReportData) {
            trackReadSource(
              isDirtyTriggeredRefresh ? "therapist_daily_reports_past_month_dirty_refresh" : "therapist_daily_reports_past_month_getDocs",
              tReportsSnap.docs.length,
              getStableReadMeta(isDirtyTriggeredRefresh ? "therapist_daily_reports_past_month_dirty_refresh" : "therapist_daily_reports_past_month_getDocs")
            );
          }

          if (!isMounted) return;

          const reportsData = reportsSnap.docs.map(d => ({ id: d.id, ...d.data() }));
          const tReportsData = tReportsSnap.docs.map(d => ({ id: d.id, ...d.data() }));

          monthCacheRef.current[cacheKey] = {
            reports: reportsData,
            therapistReports: tReportsData,
            loadedAtText: new Date().toISOString(),
          };

          setRawData(reportsData);
          setTherapistReports(tReportsData);
          setHistoricalDetailRefreshState((prev) => ({
            yearMonth: targetYearMonth,
            status: "ready",
            lastDirtyAtText: prev.yearMonth === targetYearMonth ? prev.lastDirtyAtText : "",
            requestedAtText: prev.yearMonth === targetYearMonth ? prev.requestedAtText : "",
            loadedAtText: new Date().toISOString(),
            error: "",
          }));

        } catch (e) {
          console.error("單次獲取歷史月份失敗:", e);
          if (!isMounted) return;
          setHistoricalDetailRefreshState((prev) => ({
            ...prev,
            yearMonth: targetYearMonth,
            status: "error",
            error: e?.message || "最新歷史明細載入失敗",
          }));
        }
      };

      fetchPastMonth();

      return () => {
        isMounted = false; 
      };
    }
  }, [hasVerifiedApplicationSession, currentBrand, selectedYear, selectedMonth, activeView, auditType, dashboardViewMode, storeAnalysisSelectedStore, userRole, therapistModuleEnabled, therapistSummaryState, currentDashboardSummary, currentRankingsSummary, currentReportSummaryReady, currentReportSummaryReadyYearMonth, currentReportSummaryReadyBrandId, currentSummaryRecalcFlagState, systemExclusionState, getCollectionPath, getStableReadMeta, isLowPowerMode, historicalDetailRefreshToken]);


 const handleLogin = useCallback(async (roleId, userInfo = null, loginCredential = {}) => {
    setLoginSecurityNotice(null);
    setToast((prev) => {
      if (String(prev?.message || "").includes("裝置") || String(prev?.message || "").includes("登入")) return null;
      return prev;
    });

    let finalUser = userInfo;
    if (roleId === "therapist" && userInfo?.name) {
      // 同名人員仍以「姓名 + 店家」做既有防撞，避免改動人員身份邏輯。
      const foundTherapist = therapists.find((t) =>
        t.name === userInfo.name &&
        (t.store === userInfo.store || t.storeName === userInfo.store || t.store === userInfo.storeName)
      );
      if (foundTherapist) {
        finalUser = { ...userInfo, ...foundTherapist, id: foundTherapist.id || userInfo.id };
      }
    }

    const loginAccountId = String(
      loginCredential?.accountId || finalUser?.id || finalUser?.accountId || finalUser?.name || roleId
    ).trim();
    if (finalUser && loginAccountId) {
      finalUser = { ...finalUser, securityAccountId: loginAccountId };
    }

    let userName = finalUser?.name || (["director", "trainer"].includes(roleId) ? getRoleLabel(roleId, "使用者") : "使用者");
    const immediateDeviceInfo = getClientDeviceInfo();
    setCurrentDeviceTrust({
      status: "checking",
      label: "正在確認目前裝置",
      deviceShort: immediateDeviceInfo.deviceShort,
      deviceId: immediateDeviceInfo.deviceId,
    });

    const deviceSecurity = await registerAccountDevice(roleId, finalUser || { name: userName }, loginCredential);

    if (deviceSecurity?.credentialRejected === true) {
      setCurrentDeviceTrust({
        status: "checking",
        label: "裝置狀態確認中",
        deviceShort: immediateDeviceInfo.deviceShort,
        deviceId: immediateDeviceInfo.deviceId,
      });
      setUserRole(null);
      setCurrentUser(null);
      return {
        ok: false,
        credentialRejected: true,
        message: deviceSecurity?.message || "帳號或密碼驗證未通過，請重新輸入。",
      };
    }

    // P0-B1C2C1：登入後的身份層級／Master Credential 判斷只接受 Backend application identity。
    // Browser directory 僅負責帳號選擇，不再提供 password 或最高管理金鑰判斷。
    const verifiedIdentity = deviceSecurity?.applicationIdentity || {};
    const identityMatchesRequest =
      deviceSecurity?.credentialVerified === true &&
      String(verifiedIdentity?.brandId || "").trim().toLowerCase() === String(currentBrandId || "").trim().toLowerCase() &&
      String(verifiedIdentity?.roleId || "").trim().toLowerCase() === String(roleId || "").trim().toLowerCase();

    if (identityMatchesRequest) {
      const verifiedAccountId = String(verifiedIdentity?.accountId || loginAccountId || "").trim();
      const verifiedUserName = String(verifiedIdentity?.userName || finalUser?.name || userName || verifiedAccountId).trim();
      const verifiedStores = Array.isArray(verifiedIdentity?.stores) ? verifiedIdentity.stores.filter(Boolean) : null;
      finalUser = {
        ...(finalUser || {}),
        ...(verifiedAccountId ? { id: verifiedAccountId, accountId: verifiedAccountId, securityAccountId: verifiedAccountId } : {}),
        ...(verifiedUserName ? { name: verifiedUserName } : {}),
        ...(verifiedStores ? {
          stores: verifiedStores,
          store: verifiedStores[0] || finalUser?.store || finalUser?.storeName || "",
          storeName: verifiedStores[0] || finalUser?.storeName || finalUser?.store || "",
        } : {}),
        ...(roleId === "director" ? {
          directorLevel: String(verifiedIdentity?.directorLevel || finalUser?.directorLevel || ""),
          isSuperAdmin: String(verifiedIdentity?.directorLevel || "") === "super_admin",
          isMasterLogin: verifiedIdentity?.isMasterCredential === true,
        } : {}),
      };
      userName = verifiedUserName || userName;
    }

    if (deviceSecurity?.blocked || (deviceSecurity?.allowed === false && deviceSecurity?.deviceStatus === "blocked")) {
      setCurrentDeviceTrust({
        status: "blocked",
        label: "⛔ 此裝置已停用",
        deviceShort: deviceSecurity?.deviceInfo?.deviceShort || immediateDeviceInfo.deviceShort,
        deviceId: deviceSecurity?.deviceInfo?.deviceId || immediateDeviceInfo.deviceId,
      });

      logActivity(roleId, userName, "停用裝置嘗試登入", {
        activityType: "auth.blocked_device",
        message: "此裝置目前無法使用系統",
        deviceInfo: deviceSecurity?.deviceInfo || immediateDeviceInfo,
        deviceShort: deviceSecurity?.deviceInfo?.deviceShort || immediateDeviceInfo.deviceShort,
        riskTags: ["裝置已停用"],
        deviceStatus: "blocked",
      });

      setLoginSecurityNotice({
        type: "blocked",
        title: deviceSecurity?.globalBlocked ? "這台裝置已停止所有品牌使用" : "這台裝置目前無法使用系統",
        message: "請聯繫最高管理者確認裝置使用權限，或改用原本已信任的常用裝置登入。",
        deviceShort: deviceSecurity?.deviceInfo?.deviceShort || immediateDeviceInfo.deviceShort,
        deviceInfo: deviceSecurity?.deviceInfo || immediateDeviceInfo,
        roleId,
        accountId: sanitizeSecurityKey(loginCredential?.accountId || finalUser?.id || finalUser?.accountId || finalUser?.name || roleId),
        userName,
        globalBlocked: Boolean(deviceSecurity?.globalBlocked),
        blockedData: deviceSecurity?.existingDevice || null,
        blockedDeviceId: deviceSecurity?.blockedDeviceId || deviceSecurity?.existingDevice?.deviceId || "",
      });
      setToast({ message: "這台裝置目前無法使用系統，請聯繫最高管理者。", type: "error" });
      setUserRole(null);
      setCurrentUser(null);
      setActiveView("dashboard");
      return { ok: false, blocked: true };
    }

    const approvalRequired = Boolean(deviceSecurity?.approvalRequired);
    const enforceApproval = approvalRequired && deviceSecurity?.approvalMode === "enforce" && deviceSecurity?.allowed === false;

    if (enforceApproval) {
      const pending = {
        roleId,
        finalUser,
        loginCredential: { ...loginCredential },
        requestId: deviceSecurity.requestId,
        verificationCode: deviceSecurity.verificationCode,
        expiresAtMs: deviceSecurity.expiresAtMs,
        expiresAtText: deviceSecurity.expiresAtText,
        deviceInfo: deviceSecurity.deviceInfo || immediateDeviceInfo,
        loginLocation: deviceSecurity.loginLocation || UNKNOWN_LOGIN_LOCATION,
        likelyKnownDevice: Boolean(deviceSecurity.likelyKnownDevice),
        adminOnly: Boolean(deviceSecurity.adminOnly),
        selfApprovalAllowed: deviceSecurity.selfApprovalAllowed !== false,
        hasTrustedApproverDevice: deviceSecurity.hasTrustedApproverDevice !== false,
        deviceStatus: deviceSecurity.deviceStatus || "new",
      };
      pendingDeviceLoginRef.current = pending;
      setPendingDeviceLogin(pending);
      const pendingStatus = String(deviceSecurity?.deviceStatus || "new");
      const pendingLabel = pendingStatus === "reverify_required"
        ? "⚠ 主管要求重新驗證"
        : pendingStatus === "observing"
          ? "⚠ 新裝置待觀察"
          : pendingStatus === "suspicious"
            ? "⚠ 需要管理者確認"
            : "⚠ 新裝置待確認";
      setCurrentDeviceTrust({
        status: ["observing", "reverify_required", "suspicious"].includes(pendingStatus) ? pendingStatus : "new",
        label: pendingLabel,
        deviceShort: pending.deviceInfo.deviceShort,
        deviceId: pending.deviceInfo.deviceId,
      });
      setUserRole(null);
      setCurrentUser(null);
      return { ok: false, pending: true };
    }

    if (deviceSecurity?.allowed === false) {
      setCurrentDeviceTrust({
        status: "unknown",
        label: "裝置確認暫時無法完成",
        deviceShort: deviceSecurity?.deviceInfo?.deviceShort || immediateDeviceInfo.deviceShort,
        deviceId: deviceSecurity?.deviceInfo?.deviceId || immediateDeviceInfo.deviceId,
      });
      setToast({ message: deviceSecurity?.message || "目前無法完成裝置確認，請稍後再試一次。", type: "error" });
      setUserRole(null);
      setCurrentUser(null);
      return { ok: false, unavailable: true, message: deviceSecurity?.message, loginWaitSeconds: deviceSecurity?.loginWaitSeconds || 0 };
    }

    pendingDeviceLoginRef.current = null;
    setPendingDeviceLogin(null);

    const expectedIdentity = deviceSecurity?.applicationIdentity || {};
    const attemptState = interactiveLoginAttemptRef.current;
    if (attemptState.current?.uid) attemptState.retiredUids.add(attemptState.current.uid);
    const loginAttempt = {
      epoch: attemptState.epoch + 1,
      uid: String(expectedIdentity?.uid || ""),
      brandId: String(currentBrandIdRef.current || currentBrandId || "").trim().toLowerCase(),
      roleId: String(roleId || "").trim().toLowerCase(),
      accountId: String(expectedIdentity?.accountId || "").trim(),
    };
    attemptState.epoch = loginAttempt.epoch;
    attemptState.current = loginAttempt;
    attemptState.retiredUids.delete(loginAttempt.uid);
    applicationSessionRestoreRequestRef.current += 1;
    setPendingApplicationSessionRestore(null);
    permissionPublicationEpochRef.current += 1;
    setPermissionContext({ status: "unready", brandId: "", principalKey: "", requestEpoch: permissionPublicationEpochRef.current, requestType: "", revision: 0 });
    setLoading(false);

    const isCurrentInteractiveAttempt = () => {
      const currentAttempt = interactiveLoginAttemptRef.current.current;
      return Boolean(
        currentAttempt &&
        currentAttempt.epoch === loginAttempt.epoch &&
        currentAttempt.uid === loginAttempt.uid &&
        currentAttempt.brandId === loginAttempt.brandId &&
        currentAttempt.roleId === loginAttempt.roleId &&
        currentAttempt.accountId === loginAttempt.accountId
      );
    };

    let activatedIdentity = null;
    const isCurrentInteractiveIdentity = () => {
      const activeIdentity = applicationSessionIdentityRef.current || {};
      return Boolean(
        activatedIdentity &&
        String(activeIdentity.uid || "") === String(activatedIdentity.uid || "") &&
        String(activeIdentity.brandId || "").trim().toLowerCase() === String(activatedIdentity.brandId || "").trim().toLowerCase() &&
        String(activeIdentity.roleId || "").trim().toLowerCase() === String(activatedIdentity.roleId || "").trim().toLowerCase() &&
        String(activeIdentity.accountId || "") === String(activatedIdentity.accountId || "") &&
        String(currentBrandIdRef.current || "").trim().toLowerCase() === String(activatedIdentity.brandId || "").trim().toLowerCase()
      );
    };

    try {
      activatedIdentity = await activateApplicationIdentitySession({ deviceSecurity, roleId });
      const authorityReady = await fetchApplicationSessionAuthority(activatedIdentity);
      if (authorityReady !== true || !isCurrentInteractiveAttempt() || !isCurrentInteractiveIdentity()) {
        throw new Error("application_session_authority_not_ready");
      }
      const verifiedFirebaseUser = auth.currentUser;
      if (
        !verifiedFirebaseUser ||
        verifiedFirebaseUser.isAnonymous ||
        String(verifiedFirebaseUser.uid || "") !== String(activatedIdentity.uid || "")
      ) {
        throw new Error("application_session_firebase_user_stale");
      }
      // Keep the anonymous bootstrap principal until Authority has completed.
      // This prevents the user-dependent brand-reset effect from invalidating
      // the in-flight permission request, while still publishing only the
      // exact Firebase UID already bound to the verified identity.
      setUser(verifiedFirebaseUser);
    } catch (error) {
      // A later login, brand change, or logout owns the live state.  This stale
      // completion must fail without clearing that newer session.
      if (!isCurrentInteractiveAttempt()) {
        return { ok: false, sessionUnavailable: true };
      }
      if (loginAttempt.uid) attemptState.retiredUids.add(loginAttempt.uid);
      attemptState.current = null;
      console.error("Application identity session activation failed:", error);
      applicationSessionIdentityRef.current = null;
      setApplicationSessionIdentity(null);
      setUserRole(null);
      setCurrentUser(null);
      setLoading(false);
      setCurrentDeviceTrust({
        status: "unknown",
        label: "安全登入未完成",
        deviceShort: deviceSecurity?.deviceInfo?.deviceShort || immediateDeviceInfo.deviceShort,
        deviceId: deviceSecurity?.deviceInfo?.deviceId || immediateDeviceInfo.deviceId,
        approvalRequestId: "",
      });
      setToast({ message: error?.message || "安全登入未完成，請重新登入。", type: "error" });
      return { ok: false, sessionUnavailable: true };
    }

    attemptState.current = null;
    setLoading(false);
    setUserRole(roleId);
    if (finalUser) setCurrentUser(finalUser);
    securitySessionCredentialRef.current = String(loginCredential?.password || "");

    const loginDeviceInfo = deviceSecurity?.deviceInfo || immediateDeviceInfo;
    const loginLocation = normalizeLoginLocationPayload(deviceSecurity?.loginLocation || UNKNOWN_LOGIN_LOCATION);
    loginSessionLocationRef.current = loginLocation;

    // 真正進入系統後才記為「登入系統」，被新裝置確認擋住的嘗試不計入今日登入。
    logActivity(roleId, userName, "登入系統", {
      activityType: "auth.login",
      message: finalUser?.passwordUpdatedOnFirstLogin
        ? "登入成功，已完成首次安全更新"
        : (deviceSecurity?.deviceStatus === "reverify_required"
          ? "登入成功，主管已要求此裝置重新驗證"
          : deviceSecurity?.deviceStatus === "observing"
            ? "登入成功，此裝置維持觀察狀態"
            : (approvalRequired ? "登入成功，新裝置仍在觀察確認中" : "登入成功")),
      passwordUpdatedOnFirstLogin: Boolean(finalUser?.passwordUpdatedOnFirstLogin),
      deviceInfo: { ...loginDeviceInfo, loginLocation },
      loginLocation,
      deviceShort: loginDeviceInfo.deviceShort,
      isNewDevice: Boolean(deviceSecurity?.isNewDevice),
      deviceTrusted: deviceSecurity?.deviceTrusted ?? null,
      riskTags: deviceSecurity?.deviceStatus === "reverify_required"
        ? ["主管要求重新驗證"]
        : deviceSecurity?.deviceStatus === "observing"
          ? ["新裝置待觀察"]
          : (approvalRequired ? ["新裝置待確認"] : []),
      deviceStatus: deviceSecurity?.deviceStatus || "trusted",
    });

    let nextTrustStatus = "trusted";
    let nextTrustLabel = "🛡 目前裝置已信任";
    if (deviceSecurity?.deviceStatus === "check_failed") {
      nextTrustStatus = "unknown";
      nextTrustLabel = "裝置狀態暫時未確認";
    } else if (approvalRequired || deviceSecurity?.deviceTrusted === false) {
      const returnedStatus = String(deviceSecurity?.deviceStatus || "new");
      nextTrustStatus = ["observing", "reverify_required", "suspicious"].includes(returnedStatus) ? returnedStatus : "new";
      nextTrustLabel = nextTrustStatus === "reverify_required"
        ? "⚠ 主管要求重新驗證"
        : nextTrustStatus === "observing"
          ? "⚠ 新裝置待觀察"
          : nextTrustStatus === "suspicious"
            ? "⚠ 需要管理者確認"
            : "⚠ 新裝置待確認";
      // A role excluded from device approval has no approval request to action.
      if (nextTrustStatus === "new" && !approvalRequired && roleId === "therapist" &&
          Array.isArray(securityConfig?.deviceApprovalRoles) && !securityConfig.deviceApprovalRoles.includes("therapist")) {
        nextTrustStatus = "exempt";
        nextTrustLabel = "新裝置（免確認）";
      }
    }
    setCurrentDeviceTrust({
      status: nextTrustStatus,
      label: nextTrustLabel,
      deviceShort: loginDeviceInfo.deviceShort,
      deviceId: loginDeviceInfo.deviceId,
      approvalRequestId: approvalRequired ? String(deviceSecurity?.requestId || "") : "",
    });

    if (deviceSecurity?.approvalMode === "monitor") {
      if (deviceSecurity?.deviceStatus === "reverify_required") {
        setToast({ message: "主管已要求這台裝置重新驗證；目前仍可正常使用系統。", type: "info" });
      } else if (deviceSecurity?.deviceStatus === "observing") {
        setToast({ message: "這台裝置目前維持觀察狀態，仍可正常使用系統。", type: "info" });
      } else if (approvalRequired) {
        setToast({ message: "這台新裝置已列入待確認，您目前仍可正常使用系統。", type: "info" });
      }
    }

    if (finalUser?.passwordUpdatedOnFirstLogin) {
      logActivity(roleId, userName, "首次安全更新", {
        activityType: "auth.password_update",
        message: "使用初始密碼登入後，已完成密碼更新",
      });
    }
    setActiveView("dashboard");
    return {
      ok: true,
      identity: deviceSecurity?.applicationIdentity || null,
      isMasterCredential: deviceSecurity?.applicationIdentity?.isMasterCredential === true,
    };
  }, [therapists, currentBrandId, logActivity, registerAccountDevice, activateApplicationIdentitySession, fetchApplicationSessionAuthority, securityConfig]);

  const resumePendingDeviceLogin = useCallback(async () => {
    const pending = pendingDeviceLoginRef.current;
    if (!pending) return;
    setPendingDeviceLogin(null);
    pendingDeviceLoginRef.current = null;
    await handleLogin(pending.roleId, pending.finalUser, pending.loginCredential);
  }, [handleLogin]);

  const cancelPendingDeviceLogin = useCallback(() => {
    pendingDeviceLoginRef.current = null;
    setPendingDeviceLogin(null);
    setLoginSecurityNotice(null);
    setCurrentDeviceTrust({ status: "checking", label: "裝置狀態確認中", deviceShort: "", deviceId: "" });
  }, []);

  const buildDeviceSecurityActor = useCallback(() => ({
    roleId: userRole || "",
    accountId: currentSecurityAccountRawId,
    accountKey: currentSecurityAccountKey,
    userName: currentUser?.name || userRole || "",
    deviceId: currentDeviceTrust?.deviceId || getClientDeviceInfo().deviceId,
    // 僅傳給 Device Security backend 做當次再驗證，不寫入任何前端儲存空間。
    credentialPassword: securitySessionCredentialRef.current || "",
  }), [userRole, currentSecurityAccountRawId, currentSecurityAccountKey, currentUser, currentDeviceTrust]);

  const readPrivateForecastMaster = useCallback(async (year) => {
    const before = activityPermissionPrincipalKey(applicationSessionIdentityRef.current || {});
    const brand = String(currentBrandId || "");
    const result = await callDeviceSecurityEndpoint(PRIVATE_FORECAST_MASTER_ENDPOINT, {
      brandId: brand, year, actor: buildDeviceSecurityActor(),
    });
    if (!before || before !== activityPermissionPrincipalKey(applicationSessionIdentityRef.current || {}) || currentBrandIdRef.current !== brand) {
      throw new Error("登入身分已變更，請重新讀取");
    }
    return result.document || null;
  }, [currentBrandId, callDeviceSecurityEndpoint, buildDeviceSecurityActor]);

  const canManageTherapistAccounts = Boolean(
    isDeviceSecuritySuperAdmin ||
    (userRole === "trainer" && canDirectorAccessView("therapist-manager"))
  );

  const callTherapistMasterAuthority = useCallback(async (request = {}) => {
    if (!canManageTherapistAccounts) {
      throw new Error("目前帳號沒有管理管師帳號的權限");
    }
    if (currentDeviceTrust?.status !== "trusted") {
      throw new Error("目前裝置尚未完成信任確認，無法管理管師帳號");
    }

    const brandIdAtStart = String(currentBrandId || "").trim().toLowerCase();
    const result = await callDeviceSecurityEndpoint(THERAPIST_MASTER_ENDPOINT, {
      ...request,
      brandId: brandIdAtStart,
      actor: { ...buildDeviceSecurityActor(), roleId: userRole },
    });
    if (String(result?.brandId || "").trim().toLowerCase() !== brandIdAtStart) {
      throw new Error("管師帳號資料品牌不一致，已停止套用結果");
    }
    return { ...result, brandIdAtStart };
  }, [
    canManageTherapistAccounts,
    userRole,
    currentDeviceTrust?.status,
    currentBrandId,
    callDeviceSecurityEndpoint,
    buildDeviceSecurityActor,
  ]);

  const normalizeTherapistMasterRow = useCallback((data = {}) => {
    const storeName = data.store || data.storeName || data.primaryStore || (Array.isArray(data.stores) ? data.stores[0] : "");
    const managerName = data.manager || data.managerName || data.region || data.area || "";
    return {
      ...data,
      id: String(data.id || ""),
      store: storeName,
      storeName: data.storeName || storeName,
      manager: managerName,
      managerName: data.managerName || managerName,
      normalizedStoreCore: normalizeStore(storeName),
      masterSignature: String(data.masterSignature || ""),
    };
  }, [normalizeStore]);

  const refreshTherapistMasterRecord = useCallback(async (therapistId = "") => {
    const safeTherapistId = String(therapistId || "").trim();
    if (!safeTherapistId) throw new Error("缺少管理師帳號識別資料");

    const result = await callTherapistMasterAuthority({
      action: "get",
      therapistId: safeTherapistId,
    });
    const nextRow = result?.therapist
      ? normalizeTherapistMasterRow({
          ...result.therapist,
          masterSignature: result.masterSignature || "",
          credentialStorageMode: String(result.credentialStorageMode || ""),
        })
      : null;

    if (currentBrandIdRef.current === result.brandIdAtStart && nextRow) {
      setTherapists((previous) => {
        const list = Array.isArray(previous) ? previous : [];
        const index = list.findIndex((item) => String(item?.id || "") === nextRow.id);
        if (index < 0) return [...list, nextRow];
        const next = [...list];
        next[index] = nextRow;
        return next;
      });
      trackReadSource(
        "admin_therapist_master_record_backend",
        1,
        getStableReadMeta("admin_therapist_master_record_backend")
      );
    }

    return nextRow;
  }, [
    callTherapistMasterAuthority,
    normalizeTherapistMasterRow,
    getStableReadMeta,
  ]);

  const manageTherapistMasterAction = useCallback(async ({
    action = "",
    therapistId = "",
    expectedMasterSignature = "",
    payload = {},
    confirmPermanentDelete = false,
  } = {}) => {
    const safeAction = String(action || "").trim().toLowerCase();

    if (safeAction === "list") {
      throw new Error("管師帳號名單已改用登入授權名單，不再整批重新讀取");
    }

    if (safeAction === "get") {
      const therapist = await refreshTherapistMasterRecord(therapistId);
      return {
        ok: true,
        action: "get",
        therapistId: String(therapistId || ""),
        therapist,
        masterSignature: therapist?.masterSignature || "",
      };
    }

    try {
      const result = await callTherapistMasterAuthority(removeUndefinedDeep({
        action: safeAction,
        therapistId: therapistId || undefined,
        expectedMasterSignature: expectedMasterSignature || undefined,
        payload: payload && typeof payload === "object" ? payload : {},
        confirmPermanentDelete: confirmPermanentDelete === true,
      }));

      if (currentBrandIdRef.current === result.brandIdAtStart) {
        if (result.deleted === true) {
          setTherapists((previous) => (previous || []).filter((item) => String(item?.id || "") !== String(result.therapistId || "")));
        } else if (result.therapist) {
          const nextRow = normalizeTherapistMasterRow({
            ...result.therapist,
            masterSignature: result.masterSignature || "",
            credentialStorageMode: String(result.credentialStorageMode || ""),
          });
          setTherapists((previous) => {
            const list = Array.isArray(previous) ? previous : [];
            const index = list.findIndex((item) => String(item?.id || "") === nextRow.id);
            if (index < 0) return [...list, nextRow];
            const next = [...list];
            next[index] = nextRow;
            return next;
          });
        }
      }
      return result;
    } catch (error) {
      if (
        error?.status === 409 &&
        therapistId &&
        currentBrandIdRef.current === String(currentBrandId || "").trim().toLowerCase()
      ) {
        await refreshTherapistMasterRecord(therapistId).catch((refreshError) => {
          console.warn("管師帳號衝突後重新整理單筆資料失敗:", refreshError);
        });
      }
      throw error;
    }
  }, [
    currentBrandId,
    callTherapistMasterAuthority,
    normalizeTherapistMasterRow,
    refreshTherapistMasterRecord,
  ]);


  const manageApplicationAccountAction = useCallback(async ({
    roleId = "director",
    action = "",
    accountId = "",
    payload = {},
    managementKey = "",
  } = {}) => {
    if (!isDeviceSecuritySuperAdmin) {
      throw new Error("只有最高管理者可以管理高階主管帳號");
    }
    if (currentDeviceTrust?.status !== "trusted") {
      throw new Error("目前裝置尚未完成信任確認，無法管理高階主管帳號");
    }

    const brandIdAtStart = String(currentBrandId || "").trim().toLowerCase();
    const safeAction = String(action || "").trim().toLowerCase();
    const result = await callDeviceSecurityEndpoint(MANAGE_APPLICATION_ACCOUNT_ENDPOINT, {
      brandId: brandIdAtStart,
      roleId: String(roleId || "director").trim().toLowerCase(),
      action: safeAction,
      accountId: String(accountId || "").trim(),
      payload: payload && typeof payload === "object" ? payload : {},
      managementKey: String(managementKey || ""),
      actor: { ...buildDeviceSecurityActor(), roleId: "director" },
    });

    if (String(result?.brandId || "").trim().toLowerCase() !== brandIdAtStart) {
      throw new Error("高階主管帳號資料品牌不一致，已停止套用結果");
    }

    if (["verify_master_key", "change_master_key", "reveal_password"].includes(safeAction)) {
      return { ...result, directoryRefreshed: false };
    }

    const directoryRefreshed = await fetchGlobalData({
      reason: "director-account-management",
      preserveExisting: true,
      force: true,
    }).catch((error) => {
      console.warn("高階主管帳號操作完成，但名單重新同步失敗:", error);
      return false;
    });

    return { ...result, directoryRefreshed: directoryRefreshed === true };
  }, [
    isDeviceSecuritySuperAdmin,
    currentDeviceTrust?.status,
    currentBrandId,
    callDeviceSecurityEndpoint,
    buildDeviceSecurityActor,
    fetchGlobalData,
  ]);

  const manageAdministrativeSettingAction = useCallback(async ({
    action = "",
    payload = {},
    expectedRevision = 0,
  } = {}) => {
    if (!isDeviceSecuritySuperAdmin) {
      throw new Error("只有最高管理者可以修改系統管理設定");
    }
    if (currentDeviceTrust?.status !== "trusted") {
      throw new Error("目前裝置尚未完成信任確認，無法修改系統管理設定");
    }

    const brandIdAtStart = String(currentBrandId || "").trim().toLowerCase();
    const result = await callDeviceSecurityEndpoint(ADMINISTRATIVE_SETTINGS_ENDPOINT, {
      brandId: brandIdAtStart,
      action: String(action || "").trim().toLowerCase(),
      payload: payload && typeof payload === "object" ? payload : {},
      expectedRevision: Number(expectedRevision || 0),
      actor: { ...buildDeviceSecurityActor(), roleId: "director" },
    });

    if (String(result?.brandId || "").trim().toLowerCase() !== brandIdAtStart) {
      throw new Error("系統管理設定品牌不一致，已停止套用結果");
    }
    return result;
  }, [
    isDeviceSecuritySuperAdmin,
    currentDeviceTrust?.status,
    currentBrandId,
    callDeviceSecurityEndpoint,
    buildDeviceSecurityActor,
  ]);

  const buildManagerOrganizationSignatureClient = useCallback(async () => {
    const sourceManagers = managers && typeof managers === "object" ? managers : {};
    const normalizedManagers = {};
    Object.keys(sourceManagers)
      .sort((a, b) => String(a || "").localeCompare(String(b || ""), "zh-Hant", { numeric: true, sensitivity: "base" }))
      .forEach((name) => {
        normalizedManagers[name] = [...new Set((Array.isArray(sourceManagers[name]) ? sourceManagers[name] : [])
          .map((item) => String(item || "").trim())
          .filter(Boolean))];
      });
    const normalizedOrder = normalizeManagerOrder(sourceManagers, managerOrder || []);
    const payload = JSON.stringify({ managers: normalizedManagers, managerOrder: normalizedOrder });
    const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(payload));
    return Array.from(new Uint8Array(digest)).map((byte) => byte.toString(16).padStart(2, "0")).join("");
  }, [managers, managerOrder]);

  const manageManagerOrganizationAction = useCallback(async ({
    action = "",
    managerName = "",
    payload = {},
  } = {}) => {
    if (!isDeviceSecuritySuperAdmin) {
      throw new Error("只有最高管理者可以調整區長架構");
    }
    if (currentDeviceTrust?.status !== "trusted") {
      throw new Error("目前裝置尚未完成信任確認，無法調整區長架構");
    }

    const brandIdAtStart = String(currentBrandId || "").trim().toLowerCase();
    const expectedOrganizationSignature = await buildManagerOrganizationSignatureClient();
    try {
      const result = await callDeviceSecurityEndpoint(MANAGE_MANAGER_ORGANIZATION_ENDPOINT, {
        brandId: brandIdAtStart,
        action: String(action || "").trim().toLowerCase(),
        managerName: String(managerName || "").trim(),
        payload: payload && typeof payload === "object" ? payload : {},
        expectedOrganizationSignature,
        actor: { ...buildDeviceSecurityActor(), roleId: "director" },
      });

      if (String(result?.brandId || "").trim().toLowerCase() !== brandIdAtStart) {
        throw new Error("區長架構資料品牌不一致，已停止套用結果");
      }

      const directoryRefreshed = await fetchGlobalData({
        reason: "manager-organization-management",
        preserveExisting: true,
        force: true,
      }).catch((error) => {
        console.warn("區長架構操作完成，但名單重新同步失敗:", error);
        return false;
      });
      return { ...result, directoryRefreshed: directoryRefreshed === true };
    } catch (error) {
      if (error?.status === 409) {
        await fetchGlobalData({
          reason: "manager-organization-conflict",
          preserveExisting: true,
          force: true,
        }).catch(() => false);
      }
      throw error;
    }
  }, [
    isDeviceSecuritySuperAdmin,
    currentDeviceTrust?.status,
    currentBrandId,
    buildManagerOrganizationSignatureClient,
    callDeviceSecurityEndpoint,
    buildDeviceSecurityActor,
    fetchGlobalData,
  ]);

  const manageManagementDelegationAction = useCallback(async ({
    action = "",
    delegationId = "",
    payload = {},
    expectedDelegation = null,
  } = {}) => {
    if (!isDeviceSecuritySuperAdmin) {
      throw new Error("只有最高管理者可以調整代理與托管");
    }
    if (currentDeviceTrust?.status !== "trusted") {
      throw new Error("目前裝置尚未完成信任確認，無法調整代理與托管");
    }

    const brandIdAtStart = String(currentBrandId || "").trim().toLowerCase();
    const result = await callDeviceSecurityEndpoint(MANAGE_MANAGEMENT_DELEGATION_ENDPOINT, {
      brandId: brandIdAtStart,
      action: String(action || "").trim().toLowerCase(),
      delegationId: String(delegationId || "").trim(),
      payload: payload && typeof payload === "object" ? payload : {},
      ...(expectedDelegation && typeof expectedDelegation === "object"
        ? { expectedDelegation }
        : {}),
      actor: { ...buildDeviceSecurityActor(), roleId: "director" },
    });

    if (String(result?.brandId || "").trim().toLowerCase() !== brandIdAtStart) {
      throw new Error("代理與托管資料品牌不一致，已停止套用結果");
    }
    return result;
  }, [
    isDeviceSecuritySuperAdmin,
    currentDeviceTrust?.status,
    currentBrandId,
    callDeviceSecurityEndpoint,
    buildDeviceSecurityActor,
  ]);

  const updateModulePermissions = useCallback(async (nextPermissions = {}) => {
    if (!isDeviceSecuritySuperAdmin) {
      throw new Error("只有最高管理者可以修改模組權限");
    }
    if (currentDeviceTrust?.status !== "trusted") {
      throw new Error("目前裝置尚未完成信任確認，無法修改模組權限");
    }

    const brandIdAtStart = String(currentBrandIdRef.current || currentBrandId || "").trim().toLowerCase();
    const identityAtStart = applicationSessionIdentityRef.current || {};
    const principalKey = activityPermissionPrincipalKey(identityAtStart);
    if (
      !brandIdAtStart ||
      !principalKey ||
      String(identityAtStart?.brandId || "").trim().toLowerCase() !== brandIdAtStart ||
      String(identityAtStart?.roleId || "").trim().toLowerCase() !== "director"
    ) {
      throw new Error("目前登入身份未完成權限設定驗證");
    }

    const requestEpoch = ++permissionPublicationEpochRef.current;
    const expectedRevision = Math.max(0, Number(permissions?.revision || 0));
    const requestContext = {
      brandId: brandIdAtStart,
      principalKey,
      requestEpoch,
      requestType: "save",
      revision: expectedRevision,
    };

    const result = await callDeviceSecurityEndpoint(MODULE_PERMISSIONS_ENDPOINT, {
      brandId: brandIdAtStart,
      permissions: nextPermissions,
      expectedRevision,
      actor: { ...buildDeviceSecurityActor(), roleId: "director" },
    });

    const liveIdentity = applicationSessionIdentityRef.current || {};
    const responseIsCurrent = Boolean(
      requestEpoch === permissionPublicationEpochRef.current &&
      String(currentBrandIdRef.current || "").trim().toLowerCase() === brandIdAtStart &&
      activityPermissionPrincipalKey(liveIdentity) === principalKey
    );
    if (!responseIsCurrent) {
      // The write may already have committed on the backend. Only discard this
      // stale client response; never report it as a cancelled write.
      return { ...result, contextApplied: false, permissionContext: requestContext };
    }

    if (result?.permissions) {
      const responseRevision = Math.max(0, Number(result.permissions?.revision || 0));
      if (responseRevision <= expectedRevision) {
        return { ...result, contextApplied: false, permissionContext: requestContext };
      }
      const publishedContext = { status: "ready", ...requestContext, documentExists: true, revision: responseRevision };
      permissionAuthorityRevisionRef.current = { brandId: brandIdAtStart, principalKey, revision: responseRevision };
      setPermissions(result.permissions);
      setPermissionContext(publishedContext);
      return { ...result, contextApplied: true, permissionContext: publishedContext };
    }
    return { ...result, contextApplied: false, permissionContext: requestContext };
  }, [
    isDeviceSecuritySuperAdmin,
    currentDeviceTrust?.status,
    callDeviceSecurityEndpoint,
    currentBrandId,
    permissions?.revision,
    buildDeviceSecurityActor,
  ]);

  const manageActivityPlanAction = useCallback(async (request = {}) => {
    const brandIdAtStart = String(currentBrandId || "").trim().toLowerCase();
    const result = await callDeviceSecurityEndpoint(ACTIVITY_PLAN_ENDPOINT, {
      ...request,
      brandId: brandIdAtStart,
      actor: buildDeviceSecurityActor(),
    });
    // Reject late responses from a different brand and never publish their
    // eligible store list or plan data into the currently selected brand.
    if (String(currentBrandIdRef.current || "").trim().toLowerCase() !== brandIdAtStart) {
      throw new Error("品牌已變更，已停止套用活動方案回應");
    }
    const planBrandIds = [
      result?.plan?.brandId,
      ...(Array.isArray(result?.plans) ? result.plans.map((plan) => plan?.brandId) : []),
    ].filter(Boolean).map((value) => String(value).trim().toLowerCase());
    if (planBrandIds.some((id) => id !== brandIdAtStart)) {
      throw new Error("活動方案回應品牌不一致，已停止套用結果");
    }
    return result;
  }, [callDeviceSecurityEndpoint, currentBrandId, buildDeviceSecurityActor]);

  // Activity Quantity remains a separate store-scoped command from the financial
  // daily-report writer. The backend is the authority for eligible plans, scope,
  // revisions and idempotency; this adapter only preserves the existing secure
  // Firebase-token + Trusted Device actor transport.
  const manageActivityQuantityAction = useCallback(async (request = {}) => {
    const brandIdAtStart = String(currentBrandId || "").trim().toLowerCase();
    const result = await callDeviceSecurityEndpoint(ACTIVITY_QUANTITY_ENDPOINT, {
      ...request,
      brandId: brandIdAtStart,
      actor: buildDeviceSecurityActor(),
    });
    if (String(currentBrandIdRef.current || "").trim().toLowerCase() !== brandIdAtStart) {
      throw new Error("品牌已變更，已停止套用活動銷售回應");
    }
    const resultBrandIds = [result?.quantity?.brandId, ...(Array.isArray(result?.activities) ? result.activities.map((row) => row?.brand) : [])]
      .filter(Boolean)
      .map((value) => String(value).trim().toLowerCase());
    if (resultBrandIds.some((brandId) => brandId !== brandIdAtStart)) {
      throw new Error("活動銷售回應品牌不一致，已停止套用結果");
    }
    return result;
  }, [callDeviceSecurityEndpoint, currentBrandId, buildDeviceSecurityActor]);

  // Store financial reports use the trusted Backend transaction writer. Activity
  // quantities remain independent and never share a reportRequestId or payload.
  const manageStoreDailyReportAction = useCallback(async (request = {}) => {
    const brandIdAtStart = String(currentBrandIdRef.current || currentBrandId || "").trim().toLowerCase();
    const principalAtStart = activityPermissionPrincipalKey(applicationSessionIdentityRef.current || {});
    if (!["cyj", "anniu", "yibo"].includes(brandIdAtStart) || !principalAtStart ||
        String(applicationSessionIdentityRef.current?.brandId || "").toLowerCase() !== brandIdAtStart) {
      throw new Error("財務日報的品牌／登入身分尚未確認");
    }
    const result = await callDeviceSecurityEndpoint(STORE_DAILY_REPORT_ENDPOINT, {
      ...request,
      brandId: brandIdAtStart,
      actor: buildDeviceSecurityActor(),
    });
    if (String(currentBrandIdRef.current || "").trim().toLowerCase() !== brandIdAtStart ||
        activityPermissionPrincipalKey(applicationSessionIdentityRef.current || {}) !== principalAtStart) {
      const error = new Error("回應期間品牌或登入身分已切換；請先核對原日報，避免重複申報");
      error.code = "report_response_identity_changed";
      throw error;
    }
    return result;
  }, [callDeviceSecurityEndpoint, currentBrandId, buildDeviceSecurityActor]);

  const manageActivityPersonalAction = useCallback(async (request = {}) => {
    const brandIdAtStart = String(currentBrandId || "").trim().toLowerCase();
    const principalAtStart = activityPermissionPrincipalKey(applicationSessionIdentityRef.current || {});
    if (!principalAtStart) throw new Error("登入身分尚未確認");
    const result = await callDeviceSecurityEndpoint(ACTIVITY_PERSONAL_ENDPOINT, { ...request, brandId: brandIdAtStart, actor: buildDeviceSecurityActor() });
    if (String(currentBrandIdRef.current || "").trim().toLowerCase() !== brandIdAtStart || activityPermissionPrincipalKey(applicationSessionIdentityRef.current || {}) !== principalAtStart) throw new Error("品牌或登入身分已變更");
    return result;
  }, [callDeviceSecurityEndpoint, currentBrandId, buildDeviceSecurityActor]);

  const manageActivityPerformanceAction = useCallback(async (request = {}) => {
    const brandIdAtStart = String(currentBrandId || "").trim().toLowerCase();
    const result = await callDeviceSecurityEndpoint(ACTIVITY_PERFORMANCE_ENDPOINT, { ...request, brandId: brandIdAtStart, actor: buildDeviceSecurityActor() });
    if (String(currentBrandIdRef.current || "").trim().toLowerCase() !== brandIdAtStart || String(result?.performance?.plan?.brandId || "").trim().toLowerCase() !== brandIdAtStart) throw new Error("活動戰績回應品牌不一致，已停止套用結果");
    return result;
  }, [callDeviceSecurityEndpoint, currentBrandId, buildDeviceSecurityActor]);

  const readTherapistAnnual = useCallback(async (year) => {
    const brandId = String(currentBrandId || '').toLowerCase();
    const principal = activityPermissionPrincipalKey(applicationSessionIdentityRef.current || {});
    if (!principal) throw new Error('登入身分尚未確認');
    const result = await callDeviceSecurityEndpoint(THERAPIST_ANNUAL_ENDPOINT, { brandId, year:String(year), actor:buildDeviceSecurityActor() });
    if (String(currentBrandIdRef.current || '').toLowerCase() !== brandId || activityPermissionPrincipalKey(applicationSessionIdentityRef.current || {}) !== principal || result.brandId !== brandId || result.year !== String(year)) throw new Error('資料來源已變更');
    return { rows:result.rows, monthStatuses:result.monthStatuses || null };
  }, [callDeviceSecurityEndpoint, currentBrandId, buildDeviceSecurityActor]);

  const readTherapistRanking = useCallback(async (year, startMonth, endMonth) => {
    const brandId = String(currentBrandId || '').toLowerCase();
    const principal = activityPermissionPrincipalKey(applicationSessionIdentityRef.current || {});
    if (!principal) throw new Error('登入身分尚未確認');
    const result = await callDeviceSecurityEndpoint(THERAPIST_ANNUAL_ENDPOINT, {brandId,year:String(year),ranking:{startMonth,endMonth},actor:buildDeviceSecurityActor()});
    if (String(currentBrandIdRef.current || '').toLowerCase() !== brandId || activityPermissionPrincipalKey(applicationSessionIdentityRef.current || {}) !== principal || result.brandId !== brandId || result.year !== String(year) || result.startMonth !== startMonth || result.endMonth !== endMonth) throw new Error('資料來源已變更');
    return result.ranking;
  }, [callDeviceSecurityEndpoint, currentBrandId, buildDeviceSecurityActor]);


  const manageAnnualRewardThresholds = useCallback(async ({ action, year, amounts, managementKey } = {}) => {
    const brandId = String(currentBrandId || '').toLowerCase();
    const principal = activityPermissionPrincipalKey(applicationSessionIdentityRef.current || {});
    if (!principal) throw new Error('登入身分尚未確認');
    if (action === 'save' && !isDeviceSecuritySuperAdmin) throw new Error('只有最高管理者可以設定');
    const body = { brandId, action, actor: buildDeviceSecurityActor() };
    if (action === 'read') body.year = String(year);
    if (action === 'save') { body.amounts = amounts; body.managementKey = managementKey; }
    const result = await callDeviceSecurityEndpoint(ANNUAL_REWARD_ENDPOINT, body);
    if (String(currentBrandIdRef.current || '').toLowerCase() !== brandId || activityPermissionPrincipalKey(applicationSessionIdentityRef.current || {}) !== principal || result.brandId !== brandId) throw new Error('資料來源已變更');
    return result;
  }, [callDeviceSecurityEndpoint, currentBrandId, buildDeviceSecurityActor, isDeviceSecuritySuperAdmin]);

  const updateProjectionContext = useCallback(async ({
    yearMonth = "",
    events = [],
    expectedRevision = 0,
  } = {}) => {
    if (!isDeviceSecuritySuperAdmin) {
      throw new Error("只有最高管理者可以修改本月活動資訊");
    }
    if (currentDeviceTrust?.status !== "trusted") {
      throw new Error("目前裝置尚未完成信任確認，無法修改本月活動資訊");
    }

    return callDeviceSecurityEndpoint(PROJECTION_CONTEXT_ENDPOINT, {
      brandId: currentBrandId,
      yearMonth,
      events,
      expectedRevision: Math.max(0, Number(expectedRevision || 0)),
      actor: { ...buildDeviceSecurityActor(), roleId: "director" },
    });
  }, [
    isDeviceSecuritySuperAdmin,
    currentDeviceTrust?.status,
    callDeviceSecurityEndpoint,
    currentBrandId,
    buildDeviceSecurityActor,
  ]);

  const updateStoreSchedule = useCallback(async ({
    storeKey = "",
    yearMonth = "",
    dates = [],
    expectedCalendarRevision = 0,
  } = {}) => {
    if (!["director", "manager", "store"].includes(String(userRole || ""))) {
      throw new Error("目前角色沒有店家排休寫入範圍");
    }
    if (currentDeviceTrust?.status !== "trusted") {
      throw new Error("目前裝置尚未完成信任確認，無法修改店家排休");
    }

    return callDeviceSecurityEndpoint(STORE_LIFECYCLE_ENDPOINT, {
      brandId: currentBrandId,
      action: "update_store_schedule_v1",
      storeKey,
      yearMonth,
      dates,
      expectedCalendarRevision: Math.max(0, Number(expectedCalendarRevision || 0)),
      actor: buildDeviceSecurityActor(),
    });
  }, [
    userRole,
    currentDeviceTrust?.status,
    callDeviceSecurityEndpoint,
    currentBrandId,
    buildDeviceSecurityActor,
  ]);

  const updateTelegramSecurityAlertConfig = useCallback(async ({ config, expectedRevision = 0, credentialPassword = "" } = {}) => {
    if (!isDeviceSecuritySuperAdmin) {
      throw new Error("只有最高管理者可以修改登入安全 Telegram 設定");
    }
    if (currentDeviceTrust?.status !== "trusted") {
      throw new Error("目前裝置尚未完成信任確認，無法修改登入安全 Telegram 設定");
    }
    const password = String(credentialPassword || "").trim();
    if (!password) {
      throw new Error("請輸入目前最高管理者密碼");
    }
    return callDeviceSecurityEndpoint(TELEGRAM_SECURITY_CONFIG_ENDPOINT, {
      brandId: currentBrandId,
      config,
      expectedRevision: Math.max(0, Number(expectedRevision || 0)),
      actor: {
        ...buildDeviceSecurityActor(),
        roleId: "director",
        credentialPassword: password,
      },
    });
  }, [
    isDeviceSecuritySuperAdmin,
    currentDeviceTrust?.status,
    callDeviceSecurityEndpoint,
    currentBrandId,
    buildDeviceSecurityActor,
  ]);

  const reviewDeviceApprovalAction = useCallback(async ({ request, action, verificationCode = "" }) => {
    try {
      return await callDeviceSecurityEndpoint(DEVICE_APPROVAL_REVIEW_ENDPOINT, {
        brandId: currentBrandId,
        requestId: request?.requestId || request?.id,
        action,
        verificationCode,
        actor: buildDeviceSecurityActor(),
      });
    } catch (error) {
      return { ok: false, message: error?.result?.message || error.message || "目前無法完成裝置確認" };
    }
  }, [callDeviceSecurityEndpoint, currentBrandId, buildDeviceSecurityActor]);

  const manageDeviceSecurityAction = useCallback(async (profile, device, nextStatus) => {
    try {
      return await callDeviceSecurityEndpoint(DEVICE_MANAGEMENT_ENDPOINT, {
        brandId: currentBrandId,
        accountKey: profile?.id,
        deviceId: device?.deviceId,
        nextStatus,
        actor: buildDeviceSecurityActor(),
      });
    } catch (error) {
      return { ok: false, message: error?.result?.message || error.message || "裝置狀態更新失敗" };
    }
  }, [callDeviceSecurityEndpoint, currentBrandId, buildDeviceSecurityActor]);

  const emergencyRecoverDevice = useCallback(async ({ masterPassword, target = null } = {}) => {
    const pending = target || pendingDeviceLoginRef.current || loginSecurityNotice;
    if (!pending) return { ok: false, message: "目前沒有需要協助的裝置" };
    const roleId = pending.roleId || "unknown";
    const accountId = sanitizeSecurityKey(pending.loginCredential?.accountId || pending.accountId || pending.finalUser?.id || pending.finalUser?.accountId || pending.finalUser?.name || pending.userName || roleId);
    const userName = pending.finalUser?.name || pending.userName || accountId;
    const deviceInfo = pending.deviceInfo || getClientDeviceInfo();
    try {
      return await callDeviceSecurityEndpoint(DEVICE_EMERGENCY_ENDPOINT, {
        brandId: currentBrandId,
        masterPassword,
        roleId,
        accountId,
        userName,
        deviceInfo,
        loginLocation: pending.loginLocation || pending.blockedData?.loginLocation || UNKNOWN_LOGIN_LOCATION,
        blockedDeviceId: pending.blockedDeviceId || pending.blockedData?.deviceId || pending.recoveredFromDeviceId || "",
      });
    } catch (error) {
      return { ok: false, message: error?.result?.message || error.message || "目前無法完成協助" };
    }
  }, [callDeviceSecurityEndpoint, currentBrandId, loginSecurityNotice]);

  const getProductionHealthSnapshotAction = useCallback(async () => {
    try {
      return await callDeviceSecurityEndpoint(PRODUCTION_OBSERVABILITY_ENDPOINT, {
        brandId: currentBrandId,
      });
    } catch (error) {
      return {
        ok: false,
        message: error?.result?.message || error?.message || "系統狀態暫時無法取得，請稍後再試。",
      };
    }
  }, [callDeviceSecurityEndpoint, currentBrandId]);

  const showToast = useCallback((message, type = "info") => setToast({ message, type }), []);

  // ==========================================
  // ★ 省流量待機提示：進入 / 恢復時通知使用者
  // ==========================================
  useEffect(() => {
    if (!userRole) return;

    if (isLowPowerMode && !lowPowerToastShownRef.current) {
      showToast("已進入省流量待機，即時資料同步已暫停", "info");
      lowPowerToastShownRef.current = true;
    }

    if (!isLowPowerMode && lowPowerToastShownRef.current) {
      showToast("已恢復即時同步，系統正在更新最新資料", "success");
      lowPowerToastShownRef.current = false;
    }
  }, [isLowPowerMode, userRole, showToast]);
  const openConfirm = useCallback((title, message, onConfirm) => setConfirmModal({ isOpen: true, title, message, onConfirm: () => { onConfirm(); setConfirmModal((p) => ({ ...p, isOpen: false })); }, }), []);
  const closeConfirmModal = useCallback(() => setConfirmModal((p) => ({ ...p, isOpen: false })), []);

  const refreshDelegations = useCallback(async (options = {}) => {
    if (!hasVerifiedApplicationSession) return [];
    const includeHistory = options === true || options?.includeHistory === true;
    try {
      const collectionRef = getCollectionPath("management_delegations");
      const sourceQuery = includeHistory
        ? collectionRef
        : query(collectionRef, where("status", "in", ["active", "scheduled"]));
      const snap = await getDocs(sourceQuery);
      const rows = snap.docs.map((documentSnapshot) => ({ id: documentSnapshot.id, ...documentSnapshot.data() }));
      const label = includeHistory ? "management_delegations_history" : "management_delegations_active";
      trackReadSource(label, rows.length, getStableReadMeta(label));
      setDelegations(rows);
      return rows;
    } catch (error) {
      console.error("代理與托管資料更新失敗：", error);
      return [];
    }
  }, [hasVerifiedApplicationSession, getCollectionPath, getStableReadMeta]);

  const handleUpdateAuditExclusions = useCallback(async (newExclusions) => {
    const brandIdAtStart = currentBrandId;
    const nextExclusions = Array.isArray(newExclusions) ? [...newExclusions] : [];
    const expectedRevision = Number(systemExclusionState?.revision || 0);

    try {
      if (systemExclusionState?.ready !== true || String(systemExclusionState?.brandId || "") !== String(brandIdAtStart || "")) {
        throw new Error("排除店家設定尚未載入完成，請稍後再試");
      }
      if (!isDeviceSecuritySuperAdmin || currentDeviceTrust?.status !== "trusted") {
        throw new Error("此設定僅限已信任裝置上的最高管理者修改");
      }
      const result = await callDeviceSecurityEndpoint(SYSTEM_EXCLUSION_ENDPOINT, {
        brandId: brandIdAtStart,
        stores: nextExclusions,
        expectedRevision,
        actor: { ...buildDeviceSecurityActor(), roleId: "director" },
      });
      if (currentBrandIdRef.current === brandIdAtStart) {
        const nextState = normalizeSystemExclusionState(result?.systemExclusion || {}, brandIdAtStart, { ready: true });
        setSystemExclusionState(nextState);
        setAuditExclusions(nextState.stores);
      }
      return true;
    } catch (e) {
      console.error(e);
      if (e?.status === 409 && e?.result?.currentSystemExclusion && currentBrandIdRef.current === brandIdAtStart) {
        const currentState = normalizeSystemExclusionState(e.result.currentSystemExclusion, brandIdAtStart, { ready: true });
        setSystemExclusionState(currentState);
        setAuditExclusions(currentState.stores);
      }
      return false;
    }
  }, [
    currentBrandId,
    systemExclusionState,
    isDeviceSecuritySuperAdmin,
    currentDeviceTrust?.status,
    callDeviceSecurityEndpoint,
    buildDeviceSecurityActor,
  ]);
  
  const navigateToStore = useCallback((storeName) => { if (!canDirectorAccessView("store-analysis")) { handleProtectedSetActiveView("store-analysis"); return; } setActiveView("store-analysis"); window.dispatchEvent(new CustomEvent("navigate-to-store", { detail: storeName })); }, [canDirectorAccessView, handleProtectedSetActiveView]);

  useEffect(() => {
    const refreshDateKey = () => setDelegationDateKey((previous) => {
      const next = getLocalDateString();
      return previous === next ? previous : next;
    });
    const timer = window.setInterval(refreshDateKey, 60 * 1000);
    window.addEventListener("focus", refreshDateKey);
    document.addEventListener("visibilitychange", refreshDateKey);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("focus", refreshDateKey);
      document.removeEventListener("visibilitychange", refreshDateKey);
    };
  }, []);

  const activeDelegations = useMemo(
    () => resolveActiveDelegations(delegations, delegationDateKey),
    [delegations, delegationDateKey]
  );

  const delegationAccess = useMemo(() => buildDelegationAccessProfile({
    role: userRole,
    user: currentUser || {},
    managers,
    storeAccounts,
    delegations,
    date: delegationDateKey,
  }), [userRole, currentUser, managers, storeAccounts, delegations, delegationDateKey]);

  const accessibleStores = delegationAccess.accessibleStores || [];
  const officialStores = delegationAccess.officialStores || [];
  const delegatedStores = delegationAccess.delegatedStores || [];

  const canAccessStore = useCallback(
    (storeName) => canAccessDelegatedStore(delegationAccess, storeName),
    [delegationAccess]
  );

  const canEditStoreReport = useCallback(
    (storeName, permissionKey = "editReports") => canPerformDelegatedStoreAction(delegationAccess, storeName, permissionKey),
    [delegationAccess]
  );

  const getActiveDelegationForStore = useCallback((storeName, date = null, permissionKey = "") => resolveDelegationForStore({
    delegations,
    storeName,
    managers,
    storeAccounts,
    date: date || delegationDateKey,
    permissionKey,
  }), [delegations, managers, storeAccounts, delegationDateKey]);

  const operationsScopeViews = new Set(["dashboard", "regional", "ranking", "daily", "audit", "store-analysis", "annual"]);
  const visibleRawData = useMemo(() => {
    if (userRole === ROLES.TRAINER.id) return []; 
    if ((userRole === ROLES.STORE.id || userRole === ROLES.MANAGER.id) && currentUser) {
      const allowed = new Set((accessibleStores || []).map(normalizeStore).filter(Boolean));
      return rawData.filter((d) => {
        const store = d.storeName || d.store;
        return allowed.has(normalizeStore(store)) && (!operationsScopeViews.has(activeView) || canEditStoreReport(store, "viewOperations"));
      });
    }
    return rawData;
  }, [rawData, userRole, currentUser, accessibleStores, normalizeStore, activeView, canEditStoreReport]);


  // ============================================================================
  // ★ 終極權限解鎖：炸毀資料防火牆 ★
  // 無論是店長還是區長，只要是合法登入角色，系統一律下發「全區管理師報表」
  // 讓前端畫面可以自動算出全區排名與全區大盤，不受權限影響！
  // ============================================================================
  const visibleTherapistReports = useMemo(() => {
    return therapistReports;
  }, [therapistReports]);

  const visibleTherapists = useMemo(() => {
    if (userRole === 'director' || userRole === 'trainer' || userRole === 'manager' || userRole === 'store' || userRole === 'master') {
      return therapists;
    }
    if (userRole === 'therapist' && currentUser) return therapists.filter(t => t.id === currentUser.id);
    return [];
  }, [therapists, userRole, currentUser]);
  // ============================================================================


  const visibleManagers = useMemo(() => {
    let result = managers; 
    if ((userRole === ROLES.MANAGER.id || userRole === ROLES.STORE.id) && currentUser) {
      const allowed = new Set((accessibleStores || []).map(normalizeStore).filter(Boolean));
      const filteredManagers = {};
      Object.entries(managers || {}).forEach(([mgr, stores]) => {
        const intersectingStores = (Array.isArray(stores) ? stores : []).filter((store) => allowed.has(normalizeStore(store)) && (!operationsScopeViews.has(activeView) || canEditStoreReport(store, "viewOperations")));
        if (intersectingStores.length > 0) filteredManagers[mgr] = intersectingStores;
      });
      result = filteredManagers;
    }
    // 正式分組不因代理而改名；代理人看得到受託店家，但店家仍列在原區長名下。
    if (activeView !== 'settings' && userRole !== 'director' && userRole !== 'master') {
       const filtered = {};
       Object.entries(result || {}).forEach(([mgr, stores]) => { if (!String(mgr).includes("未分配") && !String(mgr).includes("未分區")) filtered[mgr] = Array.isArray(stores) ? stores : []; });
       return filtered;
    }
    return result;
  }, [managers, userRole, currentUser, activeView, normalizeStore, accessibleStores, canEditStoreReport]);

  const visibleManagerOrder = useMemo(() => {
    const visibleKeys = Object.keys(visibleManagers || {});
    return normalizeManagerOrder(visibleManagers || {}, managerOrder).filter((name) => visibleKeys.includes(name));
  }, [visibleManagers, managerOrder]);

  const publicManagers = useMemo(() => {
    const filtered = {};
    Object.entries(managers || {}).forEach(([mgr, stores]) => {
      if (!String(mgr).includes("未分配") && !String(mgr).includes("未分區")) {
        filtered[mgr] = Array.isArray(stores) ? stores : [];
      }
    });
    return filtered;
  }, [managers]);

  const allStoreNames = useMemo(() => {
    const prefix = currentBrandId === 'anniu' ? '安妞' : currentBrandId === 'yibo' ? '伊啵' : 'CYJ';
    return Object.values(managers || {})
      .flatMap((stores) => Array.isArray(stores) ? stores : [])
      .filter(Boolean)
      .map((s) => `${prefix}${normalizeStore(s)}店`);
  }, [managers, currentBrandId, normalizeStore]);

  const fmtMoney = (val) => `$${(val || 0).toLocaleString()}`;
  const fmtNum = (val) => (val || 0).toLocaleString();

  // Action Center 只發布最高管理者真正需要處理的「主管協助」摘要。
  // 不把完整 pending request / device history 放進 Dashboard，也不新增任何 listener。
  const deviceApprovalActionSummary = useMemo(() => ({
    eligible: isDeviceSecuritySuperAdmin,
    ready: isDeviceSecuritySuperAdmin
      ? deviceApprovalSummary.adminAssistanceSummaryReady === true
      : true,
    error: isDeviceSecuritySuperAdmin
      ? String(deviceApprovalSummary.adminAssistanceSummaryError || "")
      : "",
    pendingCount: isDeviceSecuritySuperAdmin
      ? Math.max(0, Number(deviceApprovalSummary.adminAssistancePendingCount || 0))
      : 0,
  }), [
    isDeviceSecuritySuperAdmin,
    deviceApprovalSummary.adminAssistanceSummaryReady,
    deviceApprovalSummary.adminAssistanceSummaryError,
    deviceApprovalSummary.adminAssistancePendingCount,
  ]);

  useEffect(() => {
    if (!userRole) return;

    const timer = setInterval(() => {
      flushReadTrackerToFirestore({
        db,
        brandId: currentBrandId,
        brandLabel: currentBrand?.label || currentBrandId,
        userRole,
        userName: currentUser?.name || (userRole === "director" ? "高階主管" : userRole),
        activeView,
      }).catch((error) => {
        console.warn("read tracker flush failed", error);
      });
    }, 60 * 1000);

    return () => clearInterval(timer);
  }, [userRole, currentUser, currentBrandId, currentBrand, activeView]);

  const contextValue = useMemo(() => ({
    user, loading, personalReportStatus, managers: visibleManagers, managerOrder: visibleManagerOrder, monthlyTargetSummary, monthlyTargetReadState, retryMonthlyTargetSummary, currentLifecycleMasterState, currentDashboardSummary, currentRankingsSummary, currentReportSummaryReady, currentReportSummaryReadyYearMonth, currentReportSummaryReadyBrandId, currentSummaryRecalcFlagState, historicalDetailRefreshState, targets, rawData: visibleRawData, allReports: rawData,
    annualAggregatedData, annualDashboardSummaries, annualSummaryStatusMap, annualSummaryLoadState,
    annualMonthlyTargetSummaries, annualTargetSummaryLoadState, annualAggregateLoadState, therapistAnnualAggregatedData, readTherapistAnnual, readTherapistRanking, manageAnnualRewardThresholds, // ★ 年度 trust / target / fallback readiness
    showToast, openConfirm, fmtMoney, fmtNum, readPrivateForecastMaster, inputDate, setInputDate, setTargets, selectedYear, selectedMonth, setSelectedYear, setSelectedMonth, permissions: activeView === "activity-plans" ? activityPageContextPermissions : permissions, permissionContext, activityPermissionDiagnostic, storeAccounts, managerAuth, currentUser, userRole, logActivity, manageTherapistMasterAction, navigateToStore, activeView, appId,
    therapists: visibleTherapists, therapistReports: visibleTherapistReports, therapistSummaryState, therapistSchedules, therapistTargets, therapistSchedulesLoad, therapistTargetsLoad, trainerAuth, systemExclusionState, auditExclusions, handleUpdateAuditExclusions, currentBrand, setCurrentBrandId, getCollectionPath, getDocPath, dailyLoginCount, yesterdayLoginCount, securityConfig, featureFlags, therapistModuleEnabled, isOnline, isLowPowerMode, trackTargetEditorRead,
    currentDeviceTrust, currentSecurityAccountKey, manageDeviceSecurityAction, reviewDeviceApprovalAction, updateTelegramSecurityAlertConfig, manageApplicationAccountAction, manageAdministrativeSettingAction, manageManagerOrganizationAction, manageManagementDelegationAction, updateModulePermissions, manageActivityPlanAction, manageActivityQuantityAction, manageActivityPerformanceAction, manageActivityPersonalAction, manageStoreDailyReportAction, updateProjectionContext, updateStoreSchedule, getProductionHealthSnapshotAction, appVersion: CURRENT_APP_VERSION, publishedSystemVersion, publishedSystemRelease, canManageDeviceSecurity: isDeviceSecuritySuperAdmin, canRevealTherapistPassword: isDeviceSecuritySuperAdmin, canDeleteTherapistAccount: isDeviceSecuritySuperAdmin, openDeviceApprovalPanel, openDailyAudit, deviceApprovalActionSummary,
    loginDirectory,
    fetchGlobalData,
    officialManagers: managers,
    delegations, activeDelegations, delegationAccess, accessibleStores, officialStores, delegatedStores,
    refreshDelegations, canAccessStore, canEditStoreReport, getActiveDelegationForStore,
    directorLevel,
    directorPermissionProfile,
    canDirectorAccessView,
    activityPlanActionGrants,
    isReadOnlyDirector: userRole === "director" && !canDirectorAccessView("history")
  }), [user, loading, readPrivateForecastMaster, personalReportStatus, visibleManagers, visibleManagerOrder, monthlyTargetSummary, monthlyTargetReadState, retryMonthlyTargetSummary, currentLifecycleMasterState, currentDashboardSummary, currentRankingsSummary, currentReportSummaryReady, currentReportSummaryReadyYearMonth, currentReportSummaryReadyBrandId, currentSummaryRecalcFlagState, historicalDetailRefreshState, targets, visibleRawData, rawData, annualAggregatedData, annualDashboardSummaries, annualSummaryStatusMap, annualSummaryLoadState, annualTargetSummaryLoadState, annualAggregateLoadState, therapistAnnualAggregatedData, readTherapistAnnual, readTherapistRanking, manageAnnualRewardThresholds, inputDate, selectedYear, selectedMonth, permissions, activityPageContextPermissions, activityPlanActionGrants, permissionContext, activityPermissionDiagnostic, storeAccounts, managerAuth, currentUser, userRole, logActivity, manageTherapistMasterAction, navigateToStore, activeView, appId, visibleTherapists, visibleTherapistReports, therapistSummaryState, therapistSchedules, therapistTargets, therapistSchedulesLoad, therapistTargetsLoad, trainerAuth, systemExclusionState, auditExclusions, handleUpdateAuditExclusions, currentBrand, setCurrentBrandId, getCollectionPath, getDocPath, dailyLoginCount, yesterdayLoginCount, securityConfig, featureFlags, therapistModuleEnabled, isOnline, isLowPowerMode, trackTargetEditorRead, currentDeviceTrust, currentSecurityAccountKey, manageDeviceSecurityAction, reviewDeviceApprovalAction, updateTelegramSecurityAlertConfig, manageApplicationAccountAction, manageAdministrativeSettingAction, manageManagerOrganizationAction, manageManagementDelegationAction, updateModulePermissions, manageActivityPlanAction, manageActivityQuantityAction, manageActivityPerformanceAction, manageActivityPersonalAction, manageStoreDailyReportAction, updateProjectionContext, updateStoreSchedule, getProductionHealthSnapshotAction, publishedSystemVersion, publishedSystemRelease, isDeviceSecuritySuperAdmin, openDeviceApprovalPanel, openDailyAudit, deviceApprovalActionSummary, loginDirectory, fetchGlobalData, managers, delegations, activeDelegations, delegationAccess, accessibleStores, officialStores, delegatedStores, refreshDelegations, canAccessStore, canEditStoreReport, getActiveDelegationForStore, directorLevel, directorPermissionProfile, canDirectorAccessView]); // ★ 依賴陣列也要加
  
  const memoizedViews = useMemo(() => {
    return (
      <main className="flex-1 p-4 md:p-8 overflow-y-auto overflow-x-hidden min-w-0 w-full relative">
        <Suspense fallback={
          <div className="flex h-[70vh] items-center justify-center flex-col animate-in fade-in duration-300">
            <Loader2 className="w-12 h-12 animate-spin text-stone-300 mb-4" />
            <span className="text-stone-400 font-bold tracking-widest text-sm">系統模組載入中...</span>
          </div>
        }>
          {activeView === "dashboard" && canDirectorAccessView("dashboard") && <DashboardView />}
          {activeView === "daily" && canDirectorAccessView("daily") && <DailyView />}
          {activeView === "regional" && canDirectorAccessView("regional") && <RegionalView />}
          {activeView === "ranking" && canDirectorAccessView("ranking") && <RankingView />}
          {activeView === "store-analysis" && canDirectorAccessView("store-analysis") && <StoreAnalysisView />}
          {activeView === "audit" && canDirectorAccessView("audit") && <AuditView auditType={auditType} setAuditType={setAuditType} />}
          {activeView === "history" && canDirectorAccessView("history") && <HistoryView />}
          {activeView === "input" && canDirectorAccessView("input") && <InputView />}
          {activeView === "activity-plans" && canDirectorAccessView("activity-plans") && <ActivityPlanView />}
          {activeView === "logs" && canDirectorAccessView("logs") && <SystemMonitor />}
          {activeView === "settings" && canDirectorAccessView("settings") && (
            adminCredentialSourceState.status === "ready" && adminCredentialSourceState.view === "settings" && adminCredentialSourceState.brandId === currentBrandId
              ? <SettingsView />
              : (
                <div className="flex min-h-[55vh] items-center justify-center px-4">
                  <div className="w-full max-w-md rounded-3xl border border-[#E8DDD0] bg-[#FFFCF8] p-6 text-center shadow-sm">
                    {adminCredentialSourceState.status === "error" ? (
                      <>
                        <AlertCircle className="mx-auto mb-3 text-rose-400" size={28} />
                        <div className="text-sm font-black text-[#4D4338]">帳號管理資料暫時無法開啟</div>
                        <div className="mt-2 text-xs font-bold leading-5 text-[#8C8176]">{adminCredentialSourceState.error || "請稍後重新進入系統設定。"}</div>
                      </>
                    ) : (
                      <>
                        <Loader2 className="mx-auto mb-3 animate-spin text-[#B7863D]" size={28} />
                        <div className="text-sm font-black text-[#4D4338]">帳號管理資料同步中…</div>
                        <div className="mt-2 text-xs font-bold text-[#8C8176]">完成後即可安全進行帳號設定。</div>
                      </>
                    )}
                  </div>
                </div>
              )
          )}
          {activeView === "annual" && canDirectorAccessView("annual") && <AnnualPage key={`${currentBrandId}:${userRole}:${currentUser?.id || ''}:${selectedYear}`} />}
          {activeView === "targets" && canDirectorAccessView("targets") && <TargetView />}
          {activeView === "t-targets" && canDirectorAccessView("t-targets") && <TherapistTargetView />}
          {activeView === "t-schedule" && canDirectorAccessView("t-schedule") && <TherapistScheduleView />}
          {activeView === "store-schedule" && canAccessStoreScheduleView && <StoreScheduleView />}
          {activeView === "smart-forecast" && canAccessSmartForecastView && <SmartForecastView />}
          {activeView === "notification" && canDirectorAccessView("notification") && <NotificationManager />}
          {activeView === "therapist-manager" && canDirectorAccessView("therapist-manager") && (
            adminCredentialSourceState.status === "ready" && adminCredentialSourceState.view === "therapist-manager" && adminCredentialSourceState.brandId === currentBrandId
              ? <TherapistManagerView />
              : (
                <div className="flex min-h-[55vh] items-center justify-center px-4">
                  <div className="w-full max-w-md rounded-3xl border border-[#E8DDD0] bg-[#FFFCF8] p-6 text-center shadow-sm">
                    {adminCredentialSourceState.status === "error" ? (
                      <>
                        <AlertCircle className="mx-auto mb-3 text-rose-400" size={28} />
                        <div className="text-sm font-black text-[#4D4338]">管師帳號資料暫時無法開啟</div>
                        <div className="mt-2 text-xs font-bold leading-5 text-[#8C8176]">{adminCredentialSourceState.error || "請稍後重新進入管師帳號。"}</div>
                      </>
                    ) : (
                      <>
                        <Loader2 className="mx-auto mb-3 animate-spin text-[#B7863D]" size={28} />
                        <div className="text-sm font-black text-[#4D4338]">管師帳號資料同步中…</div>
                        <div className="mt-2 text-xs font-bold text-[#8C8176]">完成後即可安全進行帳號管理。</div>
                      </>
                    )}
                  </div>
                </div>
              )
          )}
        </Suspense>
      </main>
    );
  }, [activeView, auditType, canDirectorAccessView, canAccessStoreScheduleView, canAccessSmartForecastView, adminCredentialSourceState, currentBrandId, userRole, currentUser?.id, selectedYear]);

  if (loading) return <div className="min-h-screen flex flex-col items-center justify-center bg-[#F9F8F6]"><Loader2 className="w-16 h-16 animate-spin text-stone-400 mb-4" /><p className="animate-pulse text-stone-500 font-bold tracking-wider">Loading DRCYJ Cloud...</p></div>;
  
if (isUpdating) {
    const updateAttempts = parseInt(sessionStorage.getItem('cyj_update_attempts') || '0');
    const hasUpdateFailed = updateFailed;
    const handleManualHardRefresh = async () => {
      try {
        await clearAppUpdateCaches();
        sessionStorage.removeItem('cyj_update_attempts');
        sessionStorage.removeItem('cyj_update_target');
        const url = new URL(window.location.href);
        url.searchParams.set('v', String(Date.now()));
        window.location.replace(url.href);
      } catch (error) {
        console.warn('manual refresh cleanup failed', error);
        setUpdateFailed(true);
      }
    };

    return (
      <div className="fixed inset-0 z-[99999] flex items-center justify-center bg-[linear-gradient(135deg,#FBF7F1_0%,#F8F1E8_45%,#FDFBF8_100%)] px-5 animate-in fade-in duration-300">
        <div className="w-full max-w-[460px] rounded-[2rem] border border-[#E8DDD0] bg-white/92 p-7 text-center shadow-[0_24px_80px_rgba(154,118,84,0.14)] backdrop-blur">
          <div className="mx-auto mb-5 flex h-16 w-16 items-center justify-center rounded-[1.35rem] border border-[#F0DDBB] bg-[#FFF6E4] text-[#B7863D] shadow-[0_14px_30px_rgba(183,134,61,0.16)]">
            {hasUpdateFailed ? (
              <AlertCircle className="h-8 w-8 text-[#B66A79]" />
            ) : (
              <Loader2 className="h-8 w-8 animate-spin" />
            )}
          </div>

          <div className="mb-3 inline-flex items-center rounded-full border border-[#EADCC9] bg-[#FDF8EF] px-3 py-1 text-[11px] font-black tracking-[0.16em] text-[#A77732]">
            SYSTEM UPDATE
          </div>

          <h2 className="text-2xl font-black tracking-tight text-[#4F3F33]">
            {hasUpdateFailed ? '更新尚未完成' : '正在同步最新版本'}
          </h2>

          <p className="mt-3 text-sm font-bold leading-7 text-[#7D6753]">
            {hasUpdateFailed
              ? '系統已嘗試自動更新，但此裝置可能仍讀到舊快取。請使用下方按鈕重新整理，或完全關閉系統後再重新開啟。'
              : '我們正在為您更新系統內容，讓畫面與資料邏輯保持在最新狀態。請稍候片刻。'}
          </p>

          <div className="mt-5 rounded-2xl border border-[#EFE5DA] bg-[#FBF7F1] px-4 py-3 text-xs font-bold text-[#8A7868]">
            目前版本：<span className="font-black text-[#B7863D]">v{CURRENT_APP_VERSION}</span>
            <span className="mx-2 text-[#CDBEAE]">｜</span>
            更新嘗試：<span className="font-black text-[#B7863D]">{updateAttempts}</span> / 3
          </div>

          {hasUpdateFailed ? (
            <div className="mt-6 space-y-3">
              <button
                type="button"
                onClick={handleManualHardRefresh}
                className="w-full rounded-2xl bg-gradient-to-r from-[#DAB98B] to-[#C89F68] px-5 py-3 text-sm font-black text-white shadow-[0_12px_28px_rgba(200,159,104,0.24)] transition hover:brightness-[1.03] active:scale-[0.98]"
              >
                清除快取並重新整理
              </button>
              <p className="text-xs font-bold leading-6 text-[#9A8978]">
                手機 / 平板若仍無法更新，請將瀏覽器或 APP 完全關閉後重新開啟。電腦可使用 Ctrl + F5 或 Cmd + Shift + R。
              </p>
            </div>
          ) : (
            <div className="mt-6 space-y-3">
              <div className="h-2 overflow-hidden rounded-full bg-[#EFE5DA]">
                <div className="h-full w-2/3 animate-pulse rounded-full bg-gradient-to-r from-[#E9C98E] to-[#C89F68]" />
              </div>
              <button
                type="button"
                onClick={handleManualHardRefresh}
                className="rounded-2xl border border-[#E6DDD4] bg-white px-5 py-2.5 text-xs font-black text-[#8B7056] transition hover:bg-[#FAF7F2] active:scale-[0.98]"
              >
                立即同步新版
              </button>
            </div>
          )}
        </div>
      </div>
    );
  }
  const handleEmergencyUnblockCurrentDevice = async () => {
    if (!loginSecurityNotice || loginSecurityNotice.type !== "blocked") return;
    const inputPassword = String(emergencyMasterPassword || "").trim();
    if (!inputPassword) {
      setToast({ message: "請輸入最高管理者密碼。", type: "error" });
      return;
    }

    setIsEmergencyUnlocking(true);
    try {
      const result = await emergencyRecoverDevice({ masterPassword: inputPassword, target: loginSecurityNotice });
      if (!result?.ok) {
        setToast({ message: result?.message || "目前無法完成協助。", type: "error" });
        return;
      }
      try {
        localStorage.setItem("cyj_device_unblock_success_notice", JSON.stringify({
          deviceId: loginSecurityNotice?.deviceInfo?.deviceId || "",
          deviceShort: loginSecurityNotice?.deviceShort || "",
          at: Date.now(),
        }));
      } catch (storageError) {
        console.warn("裝置恢復提示暫存失敗:", storageError);
      }
      setLoginSecurityNotice({
        type: "unblocked",
        title: "這台裝置已恢復使用",
        message: "已由最高管理者完成協助，請重新登入。",
        deviceShort: loginSecurityNotice?.deviceShort || "",
      });
      setEmergencyMasterPassword("");
      setToast({ message: "這台裝置已恢復使用，請重新登入。", type: "success" });
    } catch (error) {
      console.error("最高管理者協助失敗:", error);
      setToast({ message: "目前無法完成協助，請稍後再試。", type: "error" });
    } finally {
      setIsEmergencyUnlocking(false);
    }
  };





  if (pendingDeviceLogin) {
    const approvalRequestRef = doc(getCollectionPath("device_approval_requests"), pendingDeviceLogin.requestId);
    return (
      <DeviceApprovalGate
        approval={pendingDeviceLogin}
        requestRef={approvalRequestRef}
        onApproved={resumePendingDeviceLogin}
        onCancel={cancelPendingDeviceLogin}
        onEmergencyRecovery={(masterPassword) => emergencyRecoverDevice({ masterPassword, target: pendingDeviceLogin })}
      />
    );
  }

  if (!userRole) return (
    <>
      <LoginView 
        appVersion={CURRENT_APP_VERSION}
        onLogin={handleLogin}
        onChangeApplicationPassword={changeApplicationPassword}
        onSecurityEvent={reportLoginSecurityEvent}
        loginDirectory={loginDirectory}
        managers={publicManagers} managerOrder={managerOrder}
        currentBrandId={currentBrandId} onSwitchBrand={handleSwitchBrand} hasSelectedBrand={hasSelectedBrand}
        accountDirectoryStatus={accountDirectoryState.status}
        accountDirectoryError={accountDirectoryState.error}
        onRetryAccountDirectory={() => fetchGlobalData({ reason: "manual-retry", preserveExisting: false, force: true })}
      />

      {loginSecurityNotice?.type === "blocked" && (
        <div className="fixed left-1/2 top-5 z-[999999] w-[calc(100%-32px)] max-w-md -translate-x-1/2 rounded-2xl border border-rose-100 bg-white/95 p-4 shadow-2xl shadow-rose-100/70 backdrop-blur-md animate-in fade-in slide-in-from-top-3">
          <div className="flex items-start gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-rose-50 text-lg">
              ⛔
            </div>
            <div className="min-w-0 flex-1">
              <div className="text-sm font-black text-rose-600">
                {loginSecurityNotice.title || "此裝置已被封鎖"}
              </div>
              <div className="mt-1 text-xs font-bold leading-5 text-stone-500">
                {loginSecurityNotice.message || "請聯繫主管確認裝置權限。"}
              </div>
              {loginSecurityNotice.deviceShort && (
                <div className="mt-2 inline-flex rounded-full bg-stone-100 px-2.5 py-1 text-[11px] font-black text-stone-400">
                  裝置碼 #{loginSecurityNotice.deviceShort}
                </div>
              )}

              <div className="mt-3 rounded-2xl border border-stone-100 bg-stone-50/80 p-3">
                <div className="text-[11px] font-black text-stone-500 mb-2">
                  最高管理者協助
                </div>
                <div className="text-[11px] font-bold leading-5 text-stone-400 mb-2">
                  僅供裝置誤停用時使用。輸入最高管理者密碼後，只會恢復這台裝置的使用權限，完成後仍需重新登入。
                </div>
                <div className="flex gap-2">
                  <input
                    type="password"
                    value={emergencyMasterPassword}
                    onChange={(e) => setEmergencyMasterPassword(e.target.value)}
                    placeholder="輸入最高管理者密碼"
                    className="min-w-0 flex-1 rounded-xl border border-stone-200 bg-white px-3 py-2 text-xs font-bold text-stone-600 outline-none focus:border-amber-300"
                  />
                  <button
                    type="button"
                    disabled={isEmergencyUnlocking}
                    onClick={handleEmergencyUnblockCurrentDevice}
                    className="shrink-0 rounded-xl border border-[#E8C77A] bg-gradient-to-r from-[#FFF4D8] to-[#EFD399] px-3 py-2 text-xs font-black text-[#6A4D26] disabled:opacity-50 active:scale-95"
                  >
                    {isEmergencyUnlocking ? "處理中" : "協助恢復"}
                  </button>
                </div>
              </div>
            </div>
            <button
              type="button"
              onClick={() => {
                setLoginSecurityNotice(null);
                setEmergencyMasterPassword("");
              }}
              className="rounded-full px-2 py-1 text-xs font-black text-stone-300 hover:bg-stone-100 hover:text-stone-500"
              aria-label="關閉提示"
            >
              ×
            </button>
          </div>
        </div>
      )}

      {loginSecurityNotice?.type === "unblocked" && (
        <div className="fixed left-1/2 top-5 z-[999999] w-[calc(100%-32px)] max-w-md -translate-x-1/2 rounded-2xl border border-emerald-100 bg-white/95 p-4 shadow-2xl shadow-emerald-100/70 backdrop-blur-md animate-in fade-in slide-in-from-top-3">
          <div className="flex items-start gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-emerald-50 text-lg">
              🛡
            </div>
            <div className="min-w-0 flex-1">
              <div className="text-sm font-black text-emerald-700">
                {loginSecurityNotice.title || "這台裝置已恢復使用"}
              </div>
              <div className="mt-1 text-xs font-bold leading-5 text-stone-500">
                {loginSecurityNotice.message || "請重新登入。"}
              </div>
            </div>
            <button
              type="button"
              onClick={() => setLoginSecurityNotice(null)}
              className="rounded-full px-2 py-1 text-xs font-black text-stone-300 hover:bg-stone-100 hover:text-stone-500"
              aria-label="關閉提示"
            >
              ×
            </button>
          </div>
        </div>
      )}
    </>
  );

  const headerDeviceApprovalCount = isDeviceSecuritySuperAdmin
    ? Number(deviceApprovalSummary.brandPendingCount || 0)
    : Number(deviceApprovalSummary.myPendingCount || 0);

  return (
    <AppContext.Provider value={contextValue}>
      {isLocalEmulatorMode && <div className="fixed bottom-2 right-2 z-[1500] rounded-full bg-indigo-700 px-3 py-1 text-xs font-bold text-white shadow">隔離測試資料</div>}
      <LoginReportReminder enabled={hasVerifiedApplicationSession} role={userRole} user={currentUser} brandId={currentBrandId} getCollectionPath={getCollectionPath} accessibleStores={accessibleStores} exclusionsReady={systemExclusionState.ready && systemExclusionState.brandId === currentBrandId} exclusions={auditExclusions} therapists={therapists} activeView={userRole === "therapist" ? activeView : ""} onPersonalStatusChange={setPersonalReportStatus} onGo={() => handleProtectedSetActiveView("input")} />
      {!isOnline && (
        <div className="fixed top-0 left-0 right-0 bg-rose-500 text-white z-[999999] py-2 px-4 flex items-center justify-center gap-2 shadow-md animate-in slide-in-from-top-full duration-300">
          <WifiOff size={18} className="animate-pulse" />
          <span className="text-sm font-bold tracking-wide">目前無網路連線！請確保網路通暢，以免報表無法成功送出。</span>
        </div>
      )}

      {superAdminDeviceNotice && isDeviceSecuritySuperAdmin && !guidedDeviceApprovalRequestId && !isDeviceApprovalPanelOpen && (
        <div
          className={`fixed right-3 z-[99980] w-[calc(100%-1.5rem)] max-w-[410px] md:right-6 ${!isOnline ? "top-32" : "top-24"} animate-in fade-in slide-in-from-top-3 md:slide-in-from-right duration-300`}
          role="status"
          aria-live="polite"
        >
          <div className={`overflow-hidden rounded-[1.5rem] border bg-white/95 shadow-[0_20px_60px_rgba(80,62,45,0.20)] backdrop-blur-md ${
            superAdminDeviceNotice.uiStatus === "resolved" ? "border-emerald-100" : "border-[#E8D7BF]"
          }`}>
            <div className={`h-1.5 w-full ${superAdminDeviceNotice.uiStatus === "resolved" ? "bg-emerald-500" : "bg-[#B7863D]"}`} />
            <div className="p-4 sm:p-5">
              <div className="flex items-start gap-3">
                <div className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl ${
                  superAdminDeviceNotice.uiStatus === "resolved"
                    ? "bg-emerald-50 text-emerald-600"
                    : "bg-[#FFF7E8] text-[#B7863D]"
                }`}>
                  {superAdminDeviceNotice.uiStatus === "resolved"
                    ? <CheckCircle size={22} />
                    : <ShieldAlert size={22} />}
                </div>

                <div className="min-w-0 flex-1">
                  <div className={`text-base font-black ${
                    superAdminDeviceNotice.uiStatus === "resolved" ? "text-emerald-700" : "text-[#4D4338]"
                  }`}>
                    {superAdminDeviceNotice.uiStatus === "resolved"
                      ? "這筆申請已完成"
                      : "有一筆新裝置需要確認"}
                  </div>
                  <div className="mt-1 text-xs font-bold text-[#9A8F83]">
                    {superAdminDeviceNotice.uiStatus === "resolved"
                      ? (superAdminDeviceNotice.resolvedText || getDeviceApprovalResolvedText(superAdminDeviceNotice))
                      : `目前有 ${Math.max(1, Number(deviceApprovalSummary.adminAssistancePendingCount || 0))} 筆需要最高管理者處理`}
                  </div>
                </div>
              </div>

              <div className="mt-4 border-t border-[#EFE7DA] pt-4">
                <div className="flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <div className="truncate text-base font-black text-[#4D4338]">
                      {superAdminDeviceNotice.userName || "使用者"}
                      <span className="ml-2 text-xs font-black text-[#A69C91]">
                        {getRoleLabel(superAdminDeviceNotice.role, superAdminDeviceNotice.role || "帳號")}
                      </span>
                    </div>
                  </div>
                  <div className="shrink-0 rounded-full border border-[#EDE2D4] bg-[#FAF7F2] px-2.5 py-1 text-[10px] font-black text-[#8A7D70]">
                    {formatDeviceApprovalNoticeTime(superAdminDeviceNotice.requestedAtText)}
                  </div>
                </div>

                <div className="mt-3 grid gap-2 text-xs font-bold text-[#756A60]">
                  <div className="flex items-center gap-2">
                    <Smartphone size={15} className="shrink-0 text-[#B7863D]" />
                    <span className="truncate">{superAdminDeviceNotice.device || "裝置"} / {superAdminDeviceNotice.browser || "瀏覽器"} / {superAdminDeviceNotice.os || "-"}</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <MapIcon size={15} className="shrink-0 text-[#B7863D]" />
                    <span className="truncate">{superAdminDeviceNotice.loginLocation?.display || "位置未確認"}</span>
                  </div>
                </div>

                {superAdminDeviceNotice.uiStatus !== "resolved" && (
                  <>
                    <div className="mt-4 rounded-xl border border-[#F0E3D1] bg-[#FFFBF4] px-3 py-2.5 text-xs font-bold leading-5 text-[#806B52]">
                      {superAdminDeviceNotice.hasTrustedApproverDevice === false
                        ? "此帳號目前沒有其他已信任裝置，需要最高管理者完成第一次確認。"
                        : superAdminDeviceNotice.deviceStatus === "suspicious"
                          ? "這次登入需要主管進一步確認，請核對使用者與裝置資訊。"
                          : "這筆登入無法自行完成認證，需要最高管理者協助確認。"}
                    </div>

                    <div className="mt-4 grid grid-cols-[1fr_auto] gap-2">
                      <button
                        type="button"
                        onClick={handleOpenSuperAdminDeviceNotice}
                        className="rounded-xl border border-[#D8C19C] bg-gradient-to-r from-[#F8EACD] to-[#E9D0A0] px-4 py-3 text-sm font-black text-[#5A4225] shadow-sm hover:brightness-[1.02] active:scale-[0.98]"
                      >
                        查看並確認
                      </button>
                      <button
                        type="button"
                        onClick={handleDismissSuperAdminDeviceNotice}
                        className="rounded-xl border border-stone-200 bg-stone-50 px-4 py-3 text-xs font-black text-stone-500 hover:bg-stone-100 active:scale-[0.98]"
                      >
                        稍後處理
                      </button>
                    </div>
                    <div className="mt-2 text-center text-[10px] font-bold text-[#B0A59A]">稍後處理只會收起提醒，右上角待確認數量仍會保留。</div>
                  </>
                )}

                {superAdminDeviceNotice.uiStatus === "resolved" && (
                  <div className="mt-4 rounded-xl border border-emerald-100 bg-emerald-50/70 px-3 py-3 text-center text-xs font-black text-emerald-700">
                    已即時同步其他最高管理者的處理結果，這張提醒即將自動收起。
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      <div className={`flex min-h-screen bg-[#F9F8F6] text-stone-600 font-sans selection:bg-stone-200 selection:text-stone-800 overflow-x-hidden transition-all duration-300 ${!isOnline ? 'mt-9' : 'mt-0'} ${isLowPowerMode ? 'pb-24' : ''}`}>
        <Sidebar activeView={activeView} setActiveView={handleProtectedSetActiveView} isSidebarOpen={isSidebarOpen} setSidebarOpen={setSidebarOpen} user={user} userRole={userRole} onLogout={() => handleLogout()} permissions={navigationPermissions} currentUser={currentUser} canAccessView={canDirectorAccessView} />
        <div className={`flex-1 flex flex-col transition-all duration-500 w-full max-w-full ${isSidebarOpen ? "md:ml-64" : "md:ml-20"} ml-0`}>
          <header className="bg-white/80 backdrop-blur-md border-b border-stone-200 sticky top-0 z-40 px-4 md:px-8 py-3 md:h-20 shadow-sm shadow-stone-200/50 shrink-0 transition-all">
            {/* Desktop Header */}
            <div className="hidden md:flex items-center justify-between gap-4 h-full">
              <div className="flex items-center gap-4 min-w-0">
                <button onClick={() => setSidebarOpen(!isSidebarOpen)} className="p-2.5 hover:bg-stone-100 rounded-xl text-stone-400 hidden md:block transition-colors">
                  <Menu size={24} />
                </button>

                <h1 className="text-xl md:text-2xl font-extrabold text-stone-800 tracking-tight truncate hidden sm:flex items-center gap-2 min-w-0">
                  <span className="text-amber-600">●</span>
                  {ALL_MENU_ITEMS.find((i) => i.id === activeView)?.label || (activeView === "targets" ? "年度目標設定" : "DRCYJ System")}
                  <span className="ml-2 text-[11px] font-mono bg-stone-100 text-stone-400 px-2 py-0.5 rounded-md border border-stone-200/60 shadow-inner select-all" title="系統當前版本">
                    v{CURRENT_APP_VERSION}
                  </span>
                </h1>
              </div>

              <div className="flex items-center gap-2 lg:gap-3 flex-1 justify-end min-w-0 overflow-hidden">
                <div className="relative hidden md:block w-40 lg:w-48 xl:w-56 2xl:w-64 shrink min-w-0 group">
                  <Search className="absolute left-3 top-2.5 text-stone-400 group-focus-within:text-stone-600 transition-colors" size={18} />
                  <input
                    type="text"
                    placeholder="搜尋店名..."
                    value={globalSearchTerm}
                    onChange={(e) => setGlobalSearchTerm(e.target.value)}
                    className="w-full pl-10 pr-4 py-2 bg-white border border-stone-200 rounded-full text-sm focus:ring-4 focus:ring-stone-100 focus:border-stone-300 transition-all outline-none shadow-sm text-stone-600 placeholder-stone-300"
                  />
                  {globalSearchTerm && (
                    <div className="absolute top-full left-0 right-0 mt-2 bg-white border border-stone-200 rounded-2xl shadow-xl z-50 max-h-60 overflow-y-auto animate-in fade-in slide-in-from-top-2">
                      {allStoreNames.filter((s) => s.includes(globalSearchTerm)).length > 0 ? (
                        allStoreNames.filter((s) => s.includes(globalSearchTerm)).map((s) => (
                          <button
                            key={s}
                            onClick={() => {
                              navigateToStore(s);
                              setGlobalSearchTerm("");
                            }}
                            className="w-full text-left px-4 py-3 hover:bg-stone-50 text-sm font-medium text-stone-600 flex items-center gap-2 transition-colors"
                          >
                            <Store size={16} className="text-stone-400" /> {s}
                          </button>
                        ))
                      ) : (
                        <div className="px-4 py-3 text-xs text-stone-400 text-center">無相符店家</div>
                      )}
                    </div>
                  )}
                </div>

                {currentDeviceTrust.deviceShort && (
                  <div
                    className={`hidden md:flex items-center justify-center rounded-full border px-2 lg:px-2.5 2xl:px-3 py-2 text-[11px] lg:text-xs font-black shadow-sm whitespace-nowrap shrink-0 max-w-[92px] lg:max-w-[112px] 2xl:max-w-none overflow-hidden ${
                      currentDeviceTrust.status === "blocked"
                        ? "border-stone-200 bg-stone-100 text-stone-700"
                        : ["new", "observing", "reverify_required", "suspicious"].includes(currentDeviceTrust.status)
                          ? "border-rose-100 bg-rose-50 text-rose-600"
                          : currentDeviceTrust.status === "trusted"
                            ? "border-emerald-100 bg-emerald-50 text-emerald-700"
                            : "border-stone-100 bg-stone-50 text-stone-500"
                    }`}
                    title={currentDeviceTrust.deviceShort ? `裝置碼：${currentDeviceTrust.deviceShort}` : "目前裝置狀態"}
                  >
                    <span className="2xl:hidden truncate">
                      {currentDeviceTrust.status === "blocked" ? "⛔ 已停用" : currentDeviceTrust.status === "reverify_required" ? "⚠ 需重驗" : currentDeviceTrust.status === "observing" ? "⚠ 觀察中" : currentDeviceTrust.status === "suspicious" ? "⚠ 待主管確認" : currentDeviceTrust.status === "new" ? (userRole === "therapist" && !currentDeviceTrust.approvalRequestId && Array.isArray(securityConfig?.deviceApprovalRoles) && !securityConfig.deviceApprovalRoles.includes("therapist") ? "新裝置（免確認）" : "⚠ 待確認") : currentDeviceTrust.status === "exempt" ? "新裝置（免確認）" : currentDeviceTrust.status === "trusted" ? "🛡 已信任" : "確認中"}
                    </span>
                    <span className="hidden 2xl:inline">{currentDeviceTrust.status === "new" && userRole === "therapist" && !currentDeviceTrust.approvalRequestId && Array.isArray(securityConfig?.deviceApprovalRoles) && !securityConfig.deviceApprovalRoles.includes("therapist") ? "新裝置（免確認）" : currentDeviceTrust.label}</span>
                  </div>
                )}

                {headerDeviceApprovalCount > 0 && (
                  <button
                    type="button"
                    onClick={openDeviceApprovalPanel}
                    className="hidden lg:flex items-center gap-1.5 2xl:gap-2 rounded-full border border-rose-100 bg-rose-50 px-2.5 2xl:px-3 py-2 text-xs font-black text-rose-600 shadow-sm hover:bg-rose-100 active:scale-95 transition-all whitespace-nowrap shrink-0"
                    title={isDeviceSecuritySuperAdmin && deviceApprovalSummary.latestUserName ? `最新：${deviceApprovalSummary.latestUserName}｜${deviceApprovalSummary.latestDevice}` : "有新裝置等待確認"}
                  >
                    <ShieldAlert size={16} />
                    <span className="2xl:hidden">{headerDeviceApprovalCount}</span>
                    <span className="hidden 2xl:inline">待確認 {headerDeviceApprovalCount}</span>
                  </button>
                )}

                <div className="flex items-center gap-2 bg-stone-100 px-2 py-1 md:px-3 md:py-1.5 rounded-lg border border-stone-200 shrink-0 min-w-fit">
                  <Filter size={16} className="text-stone-400 hidden sm:block" />
                  <select
                    value={selectedYear}
                    onChange={(e) => setSelectedYear(e.target.value)}
                    className="bg-transparent text-sm font-bold text-stone-600 outline-none border-r border-stone-200 pr-2 mr-2 cursor-pointer hover:text-stone-800 transition-colors"
                  >
                    {calendarYearOptions().map((y) => (
                      <option key={y} value={y}>{y}</option>
                    ))}
                  </select>
                  <select
                    value={selectedMonth}
                    onChange={(e) => setSelectedMonth(e.target.value)}
                    className="bg-transparent text-sm font-bold text-stone-600 outline-none cursor-pointer hover:text-stone-800 transition-colors"
                  >
                    {Array.from({ length: 12 }, (_, i) => i + 1).map((m) => (
                      <option key={m} value={m}>{m}月</option>
                    ))}
                  </select>
                </div>
              </div>
            </div>

            {/* Mobile Header：精緻版，不讓信任膠囊擠壓年/月篩選器 */}
            <div className="md:hidden space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div className="min-w-0 flex items-center gap-2">
                  <h1 className="text-lg font-bold text-stone-800 tracking-tight truncate flex items-center gap-2 min-w-0">
                    <Coffee size={20} className="text-amber-600 shrink-0" />
                    <span className="truncate">DRCYJ Cloud</span>
                  </h1>
                  <span className="text-[10px] font-mono bg-stone-100 text-stone-400 px-1.5 py-0.5 rounded-md border border-stone-200/60 shadow-inner select-all shrink-0">
                    v{CURRENT_APP_VERSION}
                  </span>
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  {currentDeviceTrust.deviceShort && (
                    <div
                      className={`flex items-center justify-center rounded-full border px-2.5 py-1.5 text-[11px] font-black shadow-sm whitespace-nowrap ${
                        ["new", "observing", "reverify_required", "suspicious"].includes(currentDeviceTrust.status)
                          ? "border-rose-100 bg-rose-50 text-rose-600"
                          : currentDeviceTrust.status === "trusted"
                            ? "border-emerald-100 bg-emerald-50 text-emerald-700"
                            : "border-stone-100 bg-stone-50 text-stone-500"
                      }`}
                      title={currentDeviceTrust.deviceShort ? `裝置碼：${currentDeviceTrust.deviceShort}` : "目前裝置狀態"}
                    >
                      {currentDeviceTrust.status === "blocked"
                        ? "⛔ 已停用"
                        : currentDeviceTrust.status === "reverify_required"
                          ? "⚠ 需重驗"
                          : currentDeviceTrust.status === "observing"
                            ? "⚠ 觀察中"
                            : currentDeviceTrust.status === "suspicious"
                              ? "⚠ 待主管確認"
                              : currentDeviceTrust.status === "new"
                                ? (userRole === "therapist" && !currentDeviceTrust.approvalRequestId && Array.isArray(securityConfig?.deviceApprovalRoles) && !securityConfig.deviceApprovalRoles.includes("therapist") ? "新裝置（免確認）" : "⚠ 待確認")
                                : currentDeviceTrust.status === "exempt"
                                  ? "新裝置（免確認）"
                                  : currentDeviceTrust.status === "trusted"
                                  ? "🛡 已信任"
                                  : "確認中"}
                    </div>
                  )}

                  {headerDeviceApprovalCount > 0 && (
                    <button
                      type="button"
                      onClick={openDeviceApprovalPanel}
                      className="flex items-center justify-center gap-1 rounded-full border border-rose-100 bg-rose-50 px-2.5 py-1.5 text-[11px] font-black text-rose-600 shadow-sm whitespace-nowrap"
                      title="有新裝置等待確認"
                    >
                      <ShieldAlert size={13} />
                      {headerDeviceApprovalCount}
                    </button>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div className="flex items-center gap-2 bg-white px-3 py-2.5 rounded-2xl border border-stone-200 shadow-sm min-w-0">
                  <Calendar size={17} className="text-stone-400 shrink-0" />
                  <select
                    value={selectedYear}
                    onChange={(e) => setSelectedYear(e.target.value)}
                    className="w-full min-w-0 bg-transparent text-sm font-black text-stone-700 outline-none cursor-pointer"
                  >
                    {calendarYearOptions().map((y) => (
                      <option key={y} value={y}>{y} 年</option>
                    ))}
                  </select>
                </div>

                <div className="flex items-center gap-2 bg-white px-3 py-2.5 rounded-2xl border border-stone-200 shadow-sm min-w-0">
                  <Calendar size={17} className="text-stone-400 shrink-0" />
                  <select
                    value={selectedMonth}
                    onChange={(e) => setSelectedMonth(e.target.value)}
                    className="w-full min-w-0 bg-transparent text-sm font-black text-stone-700 outline-none cursor-pointer"
                  >
                    {Array.from({ length: 12 }, (_, i) => i + 1).map((m) => (
                      <option key={m} value={m}>{m} 月</option>
                    ))}
                  </select>
                </div>
              </div>
            </div>
          </header>
          <MobileTopNav activeView={activeView} setActiveView={handleProtectedSetActiveView} permissions={navigationPermissions} userRole={userRole} onLogout={() => handleLogout()} canAccessView={canDirectorAccessView} />
          
          {memoizedViews}
          
        </div>

        {isLowPowerMode && (
          <div className="fixed bottom-5 left-1/2 -translate-x-1/2 z-[9998] w-[calc(100%-2rem)] max-w-2xl animate-in fade-in slide-in-from-bottom-3 duration-300">
            <div className="relative overflow-hidden rounded-[1.65rem] border border-amber-100/80 bg-[#FFFCF7]/95 px-4 py-3.5 shadow-[0_18px_50px_rgba(120,95,55,0.16)] backdrop-blur-xl">
              <div className="absolute -left-12 -top-12 h-28 w-28 rounded-full bg-amber-100/60 blur-3xl pointer-events-none" />
              <div className="absolute -right-10 bottom-0 h-24 w-24 rounded-full bg-stone-100/80 blur-2xl pointer-events-none" />

              <div className="relative flex flex-col sm:flex-row sm:items-center gap-3 sm:gap-4">
                <div className="flex items-center gap-3 min-w-0 flex-1">
                  <div className="w-11 h-11 rounded-2xl bg-gradient-to-br from-[#FFF7DF] via-[#FFFDF7] to-[#F1E7D6] border border-amber-100 text-[#B7863D] flex items-center justify-center shrink-0 shadow-[0_8px_22px_rgba(190,145,70,0.12)]">
                    <Activity size={20} strokeWidth={1.9} />
                  </div>
                  <div className="min-w-0">
                    <p className="text-sm font-black tracking-tight text-stone-800">系統已進入省流量待機</p>
                    <p className="text-xs text-stone-500 mt-0.5 font-bold leading-relaxed">已暫停高流量即時監聽；移動滑鼠、點擊或觸控即可恢復。</p>
                  </div>
                </div>

                <button
                  onClick={handleUserActivity}
                  className="h-10 px-4 rounded-2xl border border-amber-200 bg-gradient-to-r from-[#FFF7DF] via-[#F7E8C6] to-[#EACB86] text-[#5A4225] text-xs font-black shadow-[0_8px_20px_rgba(190,145,70,0.16)] hover:brightness-[1.02] active:scale-[0.98] transition-all shrink-0"
                >
                  立即恢復
                </button>
              </div>
            </div>
          </div>
        )}

        <DeviceApprovalPanel
          open={Boolean(guidedDeviceApprovalRequestId)}
          guided
          guidedRequestId={guidedDeviceApprovalRequestId}
          currentDeviceId={currentDeviceTrust.deviceId}
          onGuidedComplete={() => setGuidedDeviceApprovalRequestId("")}
          getCollectionPath={getCollectionPath}
          accountKey={currentSecurityAccountKey}
          currentDeviceTrusted={currentDeviceTrust.status === "trusted"}
          isSuperAdmin={isDeviceSecuritySuperAdmin}
          onReview={reviewDeviceApprovalAction}
        />

        <DeviceApprovalPanel
          open={isDeviceApprovalPanelOpen}
          onClose={() => {
            setIsDeviceApprovalPanelOpen(false);
            setSuperAdminApprovalFocusId("");
          }}
          getCollectionPath={getCollectionPath}
          accountKey={currentSecurityAccountKey}
          currentDeviceId={currentDeviceTrust.deviceId}
          currentDeviceTrusted={currentDeviceTrust.status === "trusted"}
          isSuperAdmin={isDeviceSecuritySuperAdmin}
          onReview={reviewDeviceApprovalAction}
          focusRequestId={superAdminApprovalFocusId}
        />

        {toast && (<Toast message={toast.message} type={toast.type} onClose={() => setToast(null)} />)}
        <ConfirmModal isOpen={confirmModal.isOpen} title={confirmModal.title} message={confirmModal.message} onConfirm={confirmModal.onConfirm} onCancel={closeConfirmModal} />
        
        {showIdleWarning && (
          <div className="fixed inset-0 z-[9999] flex items-center justify-center p-4 bg-stone-900/35 backdrop-blur-md animate-in fade-in duration-300">
            <div className="relative w-full max-w-[430px] overflow-hidden rounded-[2rem] border border-white/70 bg-[#FFFCF7]/95 shadow-[0_24px_80px_rgba(80,65,45,0.18)] animate-in zoom-in-95 slide-in-from-bottom-3 duration-500">
              <div className="absolute -top-24 left-1/2 h-48 w-48 -translate-x-1/2 rounded-full bg-amber-100/60 blur-3xl pointer-events-none" />
              <div className="absolute -right-20 bottom-10 h-40 w-40 rounded-full bg-stone-100/80 blur-3xl pointer-events-none" />
              <div className="absolute inset-x-10 top-0 h-px bg-gradient-to-r from-transparent via-amber-200 to-transparent" />

              <div className="relative px-7 pt-8 pb-7 md:px-8 md:pt-9 md:pb-8 text-center">
                <div className="mx-auto mb-5 flex h-16 w-16 items-center justify-center rounded-[1.4rem] border border-amber-100 bg-gradient-to-br from-[#FFF8E8] via-[#FFFDF7] to-[#F6EFE2] text-[#B7863D] shadow-[0_10px_30px_rgba(190,145,70,0.14)]">
                  <Shield size={28} strokeWidth={1.8} />
                </div>

                <div className="mb-3 flex items-center justify-center gap-2">
                  <span className="h-px w-8 bg-amber-200/80" />
                  <span className="text-[11px] font-black tracking-[0.28em] text-[#B7863D]">
                    資料安全提醒
                  </span>
                  <span className="h-px w-8 bg-amber-200/80" />
                </div>

                <h3 className="mb-3 text-2xl font-black tracking-tight text-stone-800">
                  為您保護營運資料安全
                </h3>

                <p className="mx-auto mb-6 max-w-[330px] text-sm font-bold leading-7 text-stone-500">
                  系統偵測到您已暫時離開。為避免營運資料停留於公開畫面，將於倒數結束後自動登出。
                </p>

                <div className="mb-6 rounded-[1.5rem] border border-stone-100 bg-white/70 px-5 py-5 shadow-[inset_0_1px_0_rgba(255,255,255,0.9),0_10px_30px_rgba(120,100,70,0.06)]">
                  <div className="flex items-end justify-center gap-2">
                    <span className="text-6xl md:text-7xl font-black leading-none tracking-tight text-[#5A4A3A] tabular-nums">
                      {countdown}
                    </span>
                    <span className="mb-2 text-sm font-black text-[#B7863D]">秒</span>
                  </div>

                  <p className="mt-2 text-xs font-bold text-stone-400">
                    倒數結束後將自動登出
                  </p>

                  <div className="mt-4 h-2 overflow-hidden rounded-full bg-stone-100">
                    <div
                      className="h-full rounded-full bg-gradient-to-r from-[#E8C77A] via-[#D6A84F] to-[#B7863D] transition-all duration-1000 ease-linear"
                      style={{
                        width: `${Math.max(
                          4,
                          Math.min(
                            100,
                            (countdown /
                              Math.max(
                                1,
                                Number(
                                  securityConfig?.logoutWarningSeconds ||
                                    securityConfig?.warningSeconds ||
                                    60
                                )
                              )) *
                              100
                          )
                        )}%`,
                      }}
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <button
                    onClick={() => handleLogout('使用者於閒置提醒中手動登出')}
                    className="order-2 sm:order-1 h-12 rounded-2xl border border-stone-200 bg-white/80 px-5 text-sm font-black text-stone-500 transition-all hover:bg-stone-50 hover:text-stone-700 active:scale-[0.98] flex items-center justify-center gap-2"
                  >
                    <LogOut size={16} strokeWidth={2.2} />
                    立即登出
                  </button>

                  <button
                    onClick={handleStayLoggedIn}
                    className="order-1 sm:order-2 h-12 rounded-2xl border border-amber-200 bg-gradient-to-r from-[#FFF7DF] via-[#F7E8C6] to-[#EACB86] px-5 text-sm font-black text-[#5A4225] shadow-[0_10px_24px_rgba(190,145,70,0.18)] transition-all hover:brightness-[1.02] active:scale-[0.98] flex items-center justify-center gap-2"
                  >
                    <CheckCircle size={17} strokeWidth={2.4} />
                    繼續使用
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}

      </div>
    </AppContext.Provider>
  );
}
