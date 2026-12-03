// src/components/SettingsView.jsx
import React, { useState, useContext, useEffect, useMemo, useCallback, useRef } from "react";
import {
  Save, Plus, Trash2, Edit2, Edit, Lock, User, Store, Target,
  CheckCircle, AlertCircle, X, Shield, ChevronDown, Search,
  UserCheck, Calendar, DollarSign, Users, LayoutGrid,
  Database, Activity, Clock, MoreVertical, CheckSquare, Key
} from "lucide-react";
// ★ 確保這裡有引入 getDocs 和 writeBatch
import { 
  doc, deleteField,
  getDocs, writeBatch
} from "firebase/firestore";

import { db, appId } from "../config/firebase";
import { AppContext } from "../AppContext";
import { ViewWrapper, Card, AsyncActionButton } from "./SharedUI";
import { APPLICATION_ROLE_METADATA, DEFAULT_PERMISSIONS, ALL_MENU_ITEMS, getRoleLabel } from "../constants/index";
import {
  DIRECTOR_LEVEL_OPTIONS as DIRECTOR_PERMISSION_LEVEL_OPTIONS,
  DIRECTOR_PERMISSION_REQUIRED_VIEW_IDS,
  DIRECTOR_PERMISSION_SUPER_ADMIN_ONLY_VIEW_IDS,
  normalizeDirectorLevelPermissionMap,
} from "../utils/directorPermissions";
import { generateUUID, normalizeManagerOrder, sortManagersByOrgOrder, sortStoresByOrgOrder } from "../utils/helpers";
import { KPI_VALUE_STATUS, validPositiveSetting, validateStoreHealthBenchmark } from "../utils/kpiContracts";
import {
  DEFAULT_DELEGATION_PERMISSIONS,
  DELEGATION_PERMISSION_LABELS,
  describeDelegationScope,
  getDelegationStatus,
  normalizeDelegation,
  normalizeDelegationStoreCore,
  resolveDelegationStores,
  validateDelegationConflict,
} from "../utils/delegationResolver";
import SystemMaintenance from "./SystemMaintenance";
import ReportingCalendarManager from "./ReportingCalendarManager";
import StoreLifecycleManager from "./StoreLifecycleManager";

// ★ 引入自訂日曆元件
import SmartDatePicker from "./SmartDatePicker";

const getTodayStr = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

const shiftDateString = (dateText, days) => {
  const value = new Date(`${dateText || getTodayStr()}T00:00:00`);
  value.setDate(value.getDate() + Number(days || 0));
  return `${value.getFullYear()}-${String(value.getMonth() + 1).padStart(2, "0")}-${String(value.getDate()).padStart(2, "0")}`;
};

const createEmptyDelegationForm = () => ({
  type: "regional_manager",
  principalKey: "",
  delegateKey: "",
  scopeMode: "all_assigned_stores",
  storeNames: [],
  startDate: getTodayStr(),
  endDate: shiftDateString(getTodayStr(), 14),
  reason: "",
  permissions: { ...DEFAULT_DELEGATION_PERMISSIONS },
});


const BENCHMARK_CATEGORIES = [
  { id: 'financial', title: '財務健康 (回收率)', sub: '現金佔權責比例 (建議 80% 以上)', type: 'percent', suffix: '%', step: 5 },
  { id: 'sales', title: '銷售結構 (產品比)', sub: '產品業績佔比 (建議 10%-45%)', type: 'percent', suffix: '%', step: 1 },
  { id: 'loyalty', title: '顧客黏著 (留客率)', sub: '舊客佔總客數比 (建議 50% 以上)', type: 'percent', suffix: '%', step: 1 },
  { id: 'mining', title: '客單挖掘 (舊客強度)', sub: '舊客客單是新客的幾% (建議 >100%)', type: 'percent', suffix: '%', step: 5 },
  { id: 'acquisition', title: '新客質量 (達標率)', sub: '新客客單達成目標的幾% (基準 100%)', type: 'percent', suffix: '%', step: 5 },
];

const PERMISSION_ROLE_COLUMNS = [
  {
    id: "trainer",
    label: getRoleLabel("trainer"),
    headerClass: "bg-rose-50/95",
    cellClass: "bg-rose-50/30",
    activeClass: "bg-rose-100/70 ring-2 ring-inset ring-rose-200",
    chipClass: "border-rose-200 bg-rose-50 text-rose-700",
  },
  {
    id: "manager",
    label: getRoleLabel("manager"),
    headerClass: "bg-teal-50/95",
    cellClass: "bg-teal-50/30",
    activeClass: "bg-teal-100/70 ring-2 ring-inset ring-teal-200",
    chipClass: "border-teal-200 bg-teal-50 text-teal-700",
  },
  {
    id: "store",
    label: getRoleLabel("store"),
    headerClass: "bg-[#FFF7DF]/95",
    cellClass: "bg-[#FFF7DF]/30",
    activeClass: "bg-[#F8E7B9]/70 ring-2 ring-inset ring-[#E8C77A]",
    chipClass: "border-[#E8C77A] bg-[#FFF7DF] text-[#7A5A2D]",
  },
  {
    id: "therapist",
    label: getRoleLabel("therapist"),
    headerClass: "bg-indigo-50/95",
    cellClass: "bg-indigo-50/30",
    activeClass: "bg-indigo-100/70 ring-2 ring-inset ring-indigo-200",
    chipClass: "border-indigo-200 bg-indigo-50 text-indigo-700",
  },
];

// Activity Sales actions are separate from menu access. Missing legacy settings
// normalize to this empty matrix, so a rollout never invents a permission grant.
const ACTIVITY_SALES_ACTIONS = [
  { id: "view", label: "查看" }, { id: "create", label: "建立" }, { id: "edit", label: "編輯" },
  { id: "publish", label: "發布" },
  { id: "changeTarget", label: "調整目標" }, { id: "changeStores", label: "調整店家" }, { id: "extend", label: "延長" },
  { id: "terminate", label: "終止" }, { id: "close", label: "結案" }, { id: "approveCloseRevision", label: "核准結案修訂" },
];
// Preserve stored legacy grants when saving another action, but do not display
// unused submit/approve controls after the Owner's direct-publish decision.
const ACTIVITY_SALES_LEGACY_ACTION_IDS = ["submit", "approve"];
const ACTIVITY_SALES_ACTION_IDS = new Set([
  ...ACTIVITY_SALES_ACTIONS.map((action) => action.id),
  ...ACTIVITY_SALES_LEGACY_ACTION_IDS,
]);
const ACTIVITY_SALES_ROLE_COLUMNS = [{ id: "director", label: getRoleLabel("director") }, ...PERMISSION_ROLE_COLUMNS.map(({ id, label }) => ({ id, label }))];
const emptyActivitySalesActionsByRole = () => ({
  ...Object.fromEntries(ACTIVITY_SALES_ROLE_COLUMNS.map(({ id }) => [id, []])),
  directorLevels: Object.fromEntries(DIRECTOR_PERMISSION_LEVEL_OPTIONS.filter(({ id }) => id !== "super_admin").map(({ id }) => [id, []])),
});
const normalizeActivitySalesActionsByRole = (raw = {}) => {
  const source = raw && typeof raw === "object" && !Array.isArray(raw) ? raw : {};
  const sourceLevels = source.directorLevels && typeof source.directorLevels === "object" && !Array.isArray(source.directorLevels) ? source.directorLevels : {};
  const normalizeActions = (value) => [...new Set((Array.isArray(value) ? value : []).filter((actionId) => typeof actionId === "string" && ACTIVITY_SALES_ACTION_IDS.has(actionId.trim())).map((actionId) => actionId.trim()))].sort();
  const normalized = emptyActivitySalesActionsByRole();
  ACTIVITY_SALES_ROLE_COLUMNS.forEach(({ id }) => { normalized[id] = normalizeActions(source[id]); });
  Object.keys(normalized.directorLevels).forEach((levelId) => { normalized.directorLevels[levelId] = normalizeActions(sourceLevels[levelId]); });
  return normalized;
};

// Stage P0: retain explicitly configured director-level grants on save.
// The Backend intersects them with director role grants and hard-limits viewer
// to view. Never grant missing levels implicitly or silently clear valid levels.
const ACTIVITY_DIRECTOR_LEVEL_COLUMNS = DIRECTOR_PERMISSION_LEVEL_OPTIONS
  .filter(({ id }) => id !== "super_admin");
const canonicalActivitySalesActionsByRole = (raw = {}) => {
  const normalized = normalizeActivitySalesActionsByRole(raw);
  normalized.directorLevels.viewer = normalized.directorLevels.viewer.filter((action) => action === "view");
  return normalized;
};

const SettingsView = () => {
  const {
    targets, setTargets, showToast, managers, managerOrder, storeAccounts,
    userRole, permissions, permissionContext, currentUser,
    getDocPath, getCollectionPath,
    currentBrand, securityConfig, featureFlags,
    currentDeviceTrust,
    loginDirectory, manageApplicationAccountAction, manageAdministrativeSettingAction, manageManagerOrganizationAction, manageManagementDelegationAction,
    updateModulePermissions,
    user, officialManagers, delegations = [], refreshDelegations,
    fetchGlobalData
  } = useContext(AppContext);

  const [activeTab, setActiveTab] = useState("");
  const [localTargets, setLocalTargets] = useState(targets || { newASP: "", trafficASP: 1200, benchmarks: {} });
  const [localPermissions, setLocalPermissions] = useState(permissions || DEFAULT_PERMISSIONS);
  const [activePermissionRole, setActivePermissionRole] = useState("");
  const [permissionMatrixTouched, setPermissionMatrixTouched] = useState(false);
  const [directorPermissionMatrixTouched, setDirectorPermissionMatrixTouched] = useState(false);
  const [activitySalesPermissionMatrixTouched, setActivitySalesPermissionMatrixTouched] = useState(false);
  const activitySalesDraftRef = useRef({
    scopeKey: "",
    dirty: false,
    baseRevision: 0,
    saveAttempt: 0,
  });
  const [activeDirectorPermissionLevel, setActiveDirectorPermissionLevel] = useState("operation_admin");
  const [localManagers, setLocalManagers] = useState(managers || {});
  const [localManagerOrder, setLocalManagerOrder] = useState(normalizeManagerOrder(managers || {}, managerOrder));
  
  const DEFAULT_SECURITY_CONFIG = {
    // 舊版相容：enabled / timeoutMinutes 仍保留，避免舊程式讀不到
    enabled: true,
    timeoutMinutes: 240,
    warningSeconds: 60,
    exemptRoles: ["director", "master"],

    // 新版：閒置省流量待機
    lowPowerEnabled: true,
    lowPowerIdleMinutes: 30,

    // 新版：自動登出
    autoLogoutEnabled: true,
    autoLogoutMinutes: 240,
    logoutWarningSeconds: 60,

    // 新裝置登入保護：預設關閉，部署新版後不會突然改變既有登入行為。
    deviceApprovalMode: "off",
    deviceApprovalRoles: ["director", "trainer", "manager", "store", "therapist"],
    deviceApprovalExpiryMinutes: 15,
    allowTrustedDeviceSelfApproval: true,
  };

  const [localSecurityConfig, setLocalSecurityConfig] = useState(DEFAULT_SECURITY_CONFIG);
  const [localFeatureFlags, setLocalFeatureFlags] = useState({
    therapistModuleEnabled: true,
  });


  const { brandKey, brandLabel } = useMemo(() => {
    let key = "default"; let label = "通用預設 (CYJ)";
    if (currentBrand) {
      const id = typeof currentBrand === 'string' ? currentBrand : (currentBrand.id || "CYJ");
      const normalizedId = id.toLowerCase();
      if (normalizedId.includes("anniu") || normalizedId.includes("anew")) { key = "安妞"; label = "安妞"; } 
      else if (normalizedId.includes("yibo")) { key = "伊啵"; label = "伊啵"; }
    }
    return { brandKey: key, brandLabel: label };
  }, [currentBrand]);

  // This UI-only scope never grants permissions. It merely keeps an unsaved
  // Activity matrix draft attached to the same App-published authority context.
  const activitySalesDraftScopeKey = useMemo(() => {
    const brandId = String(typeof currentBrand === "string" ? currentBrand : currentBrand?.id || "").trim().toLowerCase();
    const uid = String(user?.uid || "").trim();
    const roleId = String(userRole || "").trim().toLowerCase();
    const accountId = String(currentUser?.securityAccountId || currentUser?.id || currentUser?.accountId || "").trim();
    const contextBrandId = String(permissionContext?.brandId || "").trim().toLowerCase();
    const contextPrincipalKey = String(permissionContext?.principalKey || "").trim();
    const principalKey = uid && brandId && roleId && accountId ? `${uid}:${brandId}:${roleId}:${accountId}` : "";
    if (permissionContext?.status !== "ready" || !principalKey || contextBrandId !== brandId || contextPrincipalKey !== principalKey) return "";
    return principalKey;
  }, [currentBrand, user?.uid, userRole, currentUser?.securityAccountId, currentUser?.id, currentUser?.accountId, permissionContext]);

  const effectiveDirectorLevelPermissions = useMemo(
    () => normalizeDirectorLevelPermissionMap(localPermissions?.directorLevels || {}),
    [localPermissions?.directorLevels]
  );
  const directorRequiredViewIds = useMemo(
    () => new Set(DIRECTOR_PERMISSION_REQUIRED_VIEW_IDS),
    []
  );
  const directorSuperAdminOnlyViewIds = useMemo(
    () => new Set(DIRECTOR_PERMISSION_SUPER_ADMIN_ONLY_VIEW_IDS),
    []
  );
  const isLocalDirectorPermissionTrial = typeof window !== "undefined"
    && ["localhost", "127.0.0.1"].includes(window.location.hostname);

  useEffect(() => {
    if (managers) {
      setLocalManagers(managers);
      setLocalManagerOrder(normalizeManagerOrder(managers || {}, managerOrder));
    }
  }, [managers, managerOrder]);
  useEffect(() => {
    if (!permissions) return;
    const incomingRevision = Math.max(0, Number(permissions?.revision || 0));
    const draft = activitySalesDraftRef.current;

    if (!activitySalesDraftScopeKey || draft.scopeKey !== activitySalesDraftScopeKey) {
      activitySalesDraftRef.current = { scopeKey: activitySalesDraftScopeKey, dirty: false, baseRevision: incomingRevision, saveAttempt: draft.saveAttempt };
      setLocalPermissions(permissions);
      setPermissionMatrixTouched(false);
      setDirectorPermissionMatrixTouched(false);
      setActivitySalesPermissionMatrixTouched(false);
      return;
    }

    if (draft.dirty) {
      if (incomingRevision > draft.baseRevision) {
        activitySalesDraftRef.current = { ...draft, dirty: false, baseRevision: incomingRevision };
        setLocalPermissions(permissions);
        setActivitySalesPermissionMatrixTouched(false);
        showToast("活動權限已由較新權威版本更新，未儲存變更未被保存。", "error");
      }
      return;
    }

    if (incomingRevision < draft.baseRevision) return;

    activitySalesDraftRef.current = { ...draft, baseRevision: incomingRevision };
    setLocalPermissions(permissions);
    setPermissionMatrixTouched(false);
    setDirectorPermissionMatrixTouched(false);
    setActivitySalesPermissionMatrixTouched(false);
  }, [permissions, activitySalesDraftScopeKey, showToast]);
  useEffect(() => { 
    if (targets) {
      const newAspResult = validPositiveSetting(targets?.newASP);
      setLocalTargets(prev => ({
        ...prev,
        ...targets,
        newASP: newAspResult.valid ? String(newAspResult.value) : "",
        trafficASP: Number(targets?.trafficASP ?? 1200),
        benchmarks: targets?.benchmarks && typeof targets.benchmarks === "object" ? targets.benchmarks : {}
      }));
    }
  }, [targets]);
  
  useEffect(() => {
    if (securityConfig) {
      setLocalSecurityConfig({
        ...DEFAULT_SECURITY_CONFIG,
        ...securityConfig,
        autoLogoutEnabled: securityConfig.autoLogoutEnabled ?? securityConfig.enabled ?? true,
        autoLogoutMinutes: Number(securityConfig.autoLogoutMinutes ?? securityConfig.timeoutMinutes ?? 240),
        logoutWarningSeconds: Number(securityConfig.logoutWarningSeconds ?? securityConfig.warningSeconds ?? 60),
        lowPowerEnabled: securityConfig.lowPowerEnabled ?? true,
        lowPowerIdleMinutes: Number(securityConfig.lowPowerIdleMinutes ?? 30),
      });
    }
  }, [securityConfig]);

  useEffect(() => {
    const { annualAverageSettings: _legacyAnnualAverageSettings, ...runtimeFeatureFlags } = featureFlags || {};
    setLocalFeatureFlags({
      therapistModuleEnabled: featureFlags?.therapistModuleEnabled !== false,
      ...runtimeFeatureFlags,
    });
  }, [featureFlags]);

  const [newStoreAccount, setNewStoreAccount] = useState({ name: "", stores: "" });
  const [editingStoreAccount, setEditingStoreAccount] = useState(null);
  const [editStoreForm, setEditStoreForm] = useState({ name: "", stores: [] });
  const [newManager, setNewManager] = useState({ name: "" });
  const [editingManager, setEditingManager] = useState(null);
  const [editingManagerStores, setEditingManagerStores] = useState([]);
  const [editingReleasedStores, setEditingReleasedStores] = useState([]);
  const [editingManagerName, setEditingManagerName] = useState("");
  const [newShop, setNewShop] = useState({ name: "", manager: "" });
  const [newDirectorName, setNewDirectorName] = useState("");
  const [newDirectorLevel, setNewDirectorLevel] = useState("operation_admin");
  const [editingDirectorId, setEditingDirectorId] = useState("");
  const [editingDirectorName, setEditingDirectorName] = useState("");
  const [directorActionBusy, setDirectorActionBusy] = useState("");
  const directorManagementKeyRef = useRef("");
  const [directorManagementUnlocked, setDirectorManagementUnlocked] = useState(false);
  const [directorManagementKeyInput, setDirectorManagementKeyInput] = useState("");
  const [directorManagementGateBusy, setDirectorManagementGateBusy] = useState(false);
  const [showMasterManagementKeyChange, setShowMasterManagementKeyChange] = useState(false);
  const [currentMasterManagementKey, setCurrentMasterManagementKey] = useState("");
  const [newMasterManagementKey, setNewMasterManagementKey] = useState("");
  const [confirmMasterManagementKey, setConfirmMasterManagementKey] = useState("");
  const [credentialReveal, setCredentialReveal] = useState({
    open: false,
    roleId: "",
    accountId: "",
    accountName: "",
    managementKey: "",
    password: "",
    loading: false,
    error: "",
  });
  const [newTrainerName, setNewTrainerName] = useState("");
  const [editingTrainerId, setEditingTrainerId] = useState("");
  const [editingTrainerName, setEditingTrainerName] = useState("");
  
  const [delegationForm, setDelegationForm] = useState(createEmptyDelegationForm);
  const [editingDelegationId, setEditingDelegationId] = useState("");
  const [savingDelegation, setSavingDelegation] = useState(false);
  const [delegationListFilter, setDelegationListFilter] = useState("current");

  useEffect(() => {
    if (activeTab === "delegations") refreshDelegations?.({ includeHistory: true });
  }, [activeTab, refreshDelegations]);

  const UNASSIGNED_KEY = "未分配"; 

  const directorLevel = currentUser?.directorLevel || currentUser?.adminLevel || (String(currentUser?.name || "").includes("Joe") ? "super_admin" : "operation_admin");
  const isDirectorSuperAdmin = userRole !== "director" || currentUser?.isMasterLogin === true || directorLevel === "super_admin";
  const currentDirectorManagementBrandId = String(
    typeof currentBrand === "string" ? currentBrand : (currentBrand?.id || "")
  ).trim().toLowerCase();

  const lockDirectorManagement = useCallback(() => {
    directorManagementKeyRef.current = "";
    setDirectorManagementUnlocked(false);
    setDirectorManagementKeyInput("");
    setDirectorManagementGateBusy(false);
    setShowMasterManagementKeyChange(false);
    setCurrentMasterManagementKey("");
    setNewMasterManagementKey("");
    setConfirmMasterManagementKey("");
    setEditingDirectorId("");
    setEditingDirectorName("");
  }, []);

  useEffect(() => {
    lockDirectorManagement();
    setCredentialReveal({
      open: false, roleId: "", accountId: "", accountName: "",
      managementKey: "", password: "", loading: false, error: "",
    });
  }, [activeTab, currentDirectorManagementBrandId, lockDirectorManagement]);

  const visibleTabs = useMemo(() => {
    const tabs = [];
    const myPerms = permissions?.[userRole] || [];

    // Director Permission v1：
    // 系統管理中心屬高風險區，第一階段只允許最高管理者 / Master 登入者進入。
    if (userRole === "director" && !isDirectorSuperAdmin) {
      return [];
    }
    const allTabsDefinition = [
      { id: "kpi", label: "營運指標設定", isAdminOnly: true, icon: Target },
      { id: "health", label: "標準設定", isAdminOnly: true, icon: Activity },
      { id: "permissions", label: "權限資安", isAdminOnly: true, icon: Shield },
      { id: "feature-flags", label: "品牌功能", isAdminOnly: true, icon: CheckSquare },
      { id: "director-account", label: "高階主管帳號", isAdminOnly: true, icon: Shield },
      { id: "trainer-account", label: "教專帳號", isAdminOnly: true, icon: Users }, 
      { id: "shops", label: "店家管理", isAdminOnly: true, icon: Store },
      { id: "reporting-calendar", label: "營運日曆", isAdminOnly: true, icon: Calendar },
      { id: "store-lifecycle", label: "門市營運期間", isAdminOnly: true, icon: Calendar },
      { id: "stores", label: "店經帳號", isAdminOnly: true, icon: UserCheck },
      { id: "managers", label: "區長架構", isAdminOnly: true, icon: LayoutGrid },
      { id: "delegations", label: "代理與托管", isAdminOnly: true, icon: Users },
      { id: "maintenance", label: "系統維護", isAdminOnly: true, icon: Database }
    ];
    allTabsDefinition.forEach(tab => {
      if (userRole === 'director') tabs.push(tab);
      else if (!tab.isAdminOnly && tab.permissionId && myPerms.includes(tab.permissionId)) tabs.push(tab);
    });
    return tabs;
  }, [userRole, permissions, isDirectorSuperAdmin]);

  useEffect(() => {
    if (visibleTabs.length > 0) {
      const isCurrentTabValid = visibleTabs.some(t => t.id === activeTab);
      if (!activeTab || !isCurrentTabValid) setActiveTab(visibleTabs[0].id);
    }
  }, [visibleTabs, activeTab]);

  const normalizeStoreList = (stores = []) => [...new Set((stores || []).filter(Boolean))];



  const DIRECTOR_LEVEL_OPTIONS = [
    { value: "super_admin", label: "最高管理者", note: "可管理帳號、權限與系統安全設定" },
    { value: "operation_admin", label: "營運管理", note: "可管理日常營運功能" },
    { value: "finance_admin", label: "財務管理", note: "以財務相關檢視與管理為主" },
    { value: "viewer", label: "僅查看", note: "僅保留允許的查看權限" },
  ];

  const directorAccounts = useMemo(() => {
    const rows = Array.isArray(loginDirectory?.directors) ? loginDirectory.directors : [];
    return [...rows].sort((a, b) => {
      const ao = Number.isFinite(Number(a?.sortOrder)) ? Number(a.sortOrder) : 9999;
      const bo = Number.isFinite(Number(b?.sortOrder)) ? Number(b.sortOrder) : 9999;
      if (ao !== bo) return ao - bo;
      return String(a?.name || a?.id || "").localeCompare(String(b?.name || b?.id || ""), "zh-Hant");
    });
  }, [loginDirectory]);

  const currentDirectorAccountId = String(
    currentUser?.accountId || currentUser?.id || currentUser?.name || ""
  ).trim();

  const getDirectorLevelLabel = (level = "") => (
    DIRECTOR_LEVEL_OPTIONS.find((item) => item.value === level)?.label || "營運管理"
  );

  const explainDirectorAccountError = (error) => {
    const code = String(error?.code || error?.result?.code || "");
    if (code === "account_already_exists") return "這個高階主管姓名已存在";
    if (code === "last_super_admin_required") return "至少需要保留一位啟用中的最高管理者";
    if (code === "self_account_admin_action_not_allowed") return "目前正在使用的高階主管帳號不能直接變更自己的名稱、權限、狀態或刪除；請由另一位最高管理者操作";
    if (code === "super_admin_reverification_required") return "目前登入驗證已失效，請重新登入後再操作";
    if (code === "master_management_key_required") return "請先輸入最高管理金鑰";
    if (code === "master_management_key_invalid") return "最高管理金鑰不正確";
    if (code === "master_management_key_missing") return "此品牌尚未設定最高管理金鑰，請先確認正式安全設定";
    if (code === "personal_super_admin_login_required") return "變更最高管理金鑰時，請先使用自己的最高管理者帳號密碼登入，不可使用最高管理金鑰登入後直接改金鑰";
    if (code === "missing_new_management_key") return "請輸入新的最高管理金鑰";
    if (code === "new_management_key_too_short") return "新的最高管理金鑰至少需要 6 碼";
    if (code === "new_management_key_too_long") return "新的最高管理金鑰長度過長";
    if (code === "new_management_key_matches_current") return "新的最高管理金鑰不可與目前相同";
    if (code === "weak_new_management_key") return "新的最高管理金鑰過於簡單，請改用較安全的組合";
    if (code === "account_missing") return "這個高階主管帳號已不存在，請重新整理後再試";
    return error?.message || "操作失敗，請稍後再試";
  };

  const handleUnlockDirectorManagement = async () => {
    const managementKey = String(directorManagementKeyInput || "");
    if (!managementKey) {
      showToast("請輸入最高管理金鑰", "error");
      return;
    }
    if (typeof manageApplicationAccountAction !== "function") {
      showToast("高階主管帳號服務尚未就緒", "error");
      return;
    }
    if (directorManagementGateBusy) return;

    setDirectorManagementGateBusy(true);
    try {
      const result = await manageApplicationAccountAction({
        roleId: "director",
        action: "verify_master_key",
        managementKey,
      });
      if (result?.verified !== true) throw new Error("最高管理金鑰驗證未完成");
      directorManagementKeyRef.current = managementKey;
      setDirectorManagementUnlocked(true);
      setDirectorManagementKeyInput("");
      showToast("最高管理金鑰驗證完成", "success");
    } catch (error) {
      console.error("最高管理金鑰驗證失敗:", error);
      directorManagementKeyRef.current = "";
      setDirectorManagementUnlocked(false);
      showToast(explainDirectorAccountError(error), "error");
    } finally {
      setDirectorManagementGateBusy(false);
    }
  };

  const handleChangeMasterManagementKey = async () => {
    if (currentUser?.isMasterLogin === true) {
      showToast("請先使用自己的最高管理者帳號密碼重新登入，再變更最高管理金鑰", "error");
      return;
    }

    const currentKey = String(currentMasterManagementKey || "");
    const nextKey = String(newMasterManagementKey || "").trim();
    const confirmKey = String(confirmMasterManagementKey || "").trim();

    if (!currentKey) return showToast("請再次輸入目前最高管理金鑰", "error");
    if (!nextKey) return showToast("請輸入新的最高管理金鑰", "error");
    if (nextKey.length < 6) return showToast("新的最高管理金鑰至少需要 6 碼", "error");
    if (nextKey !== confirmKey) return showToast("兩次輸入的新金鑰不一致", "error");
    if (directorManagementGateBusy || directorActionBusy) return;
    if (!window.confirm("確定要變更此品牌的最高管理金鑰嗎？\n\n變更後，舊金鑰會立即失效，所有使用最高管理金鑰的緊急／最高權限驗證都必須改用新金鑰。")) return;

    setDirectorManagementGateBusy(true);
    try {
      const result = await manageApplicationAccountAction({
        roleId: "director",
        action: "change_master_key",
        managementKey: currentKey,
        payload: { newManagementKey: nextKey },
      });
      if (result?.changed !== true) throw new Error("最高管理金鑰變更未完成");
      showToast("最高管理金鑰已更新，請使用新金鑰重新進入高階主管帳號", "success");
      lockDirectorManagement();
    } catch (error) {
      console.error("最高管理金鑰變更失敗:", error);
      const code = String(error?.code || error?.result?.code || "");
      if (["master_management_key_invalid", "master_management_key_missing", "super_admin_reverification_required"].includes(code)) {
        lockDirectorManagement();
      }
      showToast(explainDirectorAccountError(error), "error");
    } finally {
      setDirectorManagementGateBusy(false);
    }
  };

  const runDirectorAccountAction = async ({ action, accountId = "", payload = {}, successMessage = "已完成" }) => {
    if (typeof manageApplicationAccountAction !== "function") {
      showToast("高階主管帳號服務尚未就緒", "error");
      return false;
    }
    if (!directorManagementUnlocked || !directorManagementKeyRef.current) {
      showToast("請先輸入最高管理金鑰", "error");
      lockDirectorManagement();
      return false;
    }
    const busyKey = `${action}:${accountId || payload?.name || "new"}`;
    if (directorActionBusy) return false;
    setDirectorActionBusy(busyKey);
    try {
      const result = await manageApplicationAccountAction({
        roleId: "director",
        action,
        accountId,
        payload,
        managementKey: directorManagementKeyRef.current,
      });
      showToast(
        result?.directoryRefreshed === false
          ? `${successMessage}，名單會在重新進入頁面後同步`
          : successMessage,
        "success"
      );
      return true;
    } catch (error) {
      console.error("高階主管帳號操作失敗:", error);
      const code = String(error?.code || error?.result?.code || "");
      if (["master_management_key_required", "master_management_key_invalid", "master_management_key_missing", "super_admin_reverification_required"].includes(code)) {
        lockDirectorManagement();
      }
      showToast(explainDirectorAccountError(error), "error");
      return false;
    } finally {
      setDirectorActionBusy("");
    }
  };

  const handleAddDirectorAccount = async () => {
    const name = String(newDirectorName || "").trim();
    if (!name) return showToast("請輸入高階主管姓名", "error");
    const success = await runDirectorAccountAction({
      action: "create",
      payload: { name, level: newDirectorLevel },
      successMessage: `已新增「${name}」，首次登入請使用系統初始密碼`,
    });
    if (success) {
      setNewDirectorName("");
      setNewDirectorLevel("operation_admin");
    }
  };

  const beginEditDirector = (account) => {
    setEditingDirectorId(String(account?.id || account?.name || ""));
    setEditingDirectorName(String(account?.name || account?.id || ""));
  };

  const cancelEditDirector = () => {
    setEditingDirectorId("");
    setEditingDirectorName("");
  };

  const handleRenameDirector = async (account) => {
    const id = String(account?.id || "");
    const nextName = String(editingDirectorName || "").trim();
    if (!id || !nextName) return showToast("請輸入高階主管姓名", "error");
    if (nextName === String(account?.name || "")) {
      cancelEditDirector();
      return;
    }
    const success = await runDirectorAccountAction({
      action: "rename",
      accountId: id,
      payload: { name: nextName },
      successMessage: "高階主管姓名已更新",
    });
    if (success) cancelEditDirector();
  };

  const handleDirectorLevelChange = async (account, level) => {
    const id = String(account?.id || "");
    if (!id || !level || level === account?.level) return;
    await runDirectorAccountAction({
      action: "set_level",
      accountId: id,
      payload: { level },
      successMessage: `「${account?.name || id}」的管理權限已更新`,
    });
  };

  const handleToggleDirectorAccount = async (account) => {
    const id = String(account?.id || "");
    if (!id) return;
    const nextActive = account?.isActive === false;
    const verb = nextActive ? "重新啟用" : "停用";
    if (!window.confirm(`確定要${verb}「${account?.name || id}」嗎？`)) return;
    await runDirectorAccountAction({
      action: "set_active",
      accountId: id,
      payload: { isActive: nextActive },
      successMessage: nextActive ? "高階主管帳號已重新啟用" : "高階主管帳號已停用",
    });
  };

  const handleResetDirectorPassword = async (account) => {
    const id = String(account?.id || "");
    if (!id) return;
    if (!window.confirm(`確定重設「${account?.name || id}」的登入密碼嗎？\n\n重設後會回到該品牌的系統初始密碼，對方下次登入時需重新建立自己的密碼。`)) return;
    await runDirectorAccountAction({
      action: "reset_password",
      accountId: id,
      successMessage: "登入密碼已重設，下次登入會要求重新建立密碼",
    });
  };

  const handleDeleteDirectorAccount = async (account) => {
    const id = String(account?.id || "");
    if (!id) return;
    if (!window.confirm(`確定永久刪除高階主管「${account?.name || id}」嗎？\n\n此操作無法復原；若只是暫時停止使用，建議選擇「停用」。`)) return;
    const success = await runDirectorAccountAction({
      action: "delete",
      accountId: id,
      successMessage: "高階主管帳號已刪除",
    });
    if (success && editingDirectorId === id) cancelEditDirector();
  };

  const trainerAccounts = useMemo(() => (
    Array.isArray(loginDirectory?.trainers)
      ? loginDirectory.trainers.map((account) => ({ ...account })).filter((account) => account?.id)
      : []
  ), [loginDirectory]);

  const closeCredentialReveal = useCallback(() => {
    setCredentialReveal({
      open: false,
      roleId: "",
      accountId: "",
      accountName: "",
      managementKey: "",
      password: "",
      loading: false,
      error: "",
    });
  }, []);

  const openCredentialReveal = useCallback((roleId, accountId, accountName) => {
    setCredentialReveal({
      open: true,
      roleId: String(roleId || ""),
      accountId: String(accountId || ""),
      accountName: String(accountName || accountId || "帳號"),
      managementKey: "",
      password: "",
      loading: false,
      error: "",
    });
  }, []);

  const submitCredentialReveal = async () => {
    const managementKey = String(credentialReveal.managementKey || "");
    if (!managementKey) {
      setCredentialReveal((previous) => ({ ...previous, error: "請輸入最高管理金鑰" }));
      return;
    }
    if (typeof manageApplicationAccountAction !== "function") {
      setCredentialReveal((previous) => ({ ...previous, error: "帳號安全服務尚未就緒" }));
      return;
    }

    setCredentialReveal((previous) => ({ ...previous, loading: true, error: "", password: "" }));
    try {
      const result = await manageApplicationAccountAction({
        roleId: credentialReveal.roleId,
        action: "reveal_password",
        accountId: credentialReveal.accountId,
        managementKey,
      });
      const password = String(result?.password || "");
      if (!password) throw new Error("目前無法取得這個帳號的登入密碼");
      setCredentialReveal((previous) => ({
        ...previous,
        loading: false,
        error: "",
        password,
        managementKey: "",
      }));
    } catch (error) {
      const code = String(error?.code || error?.result?.code || "");
      const message = code === "master_management_key_invalid"
        ? "最高管理金鑰不正確"
        : code === "personal_super_admin_login_required"
          ? "請使用個人最高管理者帳號登入後再查看密碼"
          : code === "account_inactive"
            ? "停用或封存中的帳號不提供密碼查看"
            : error?.result?.message || error?.message || "目前無法查看密碼";
      setCredentialReveal((previous) => ({ ...previous, loading: false, password: "", error: message }));
    }
  };

  const runManagedAccountAction = async ({ roleId, action, accountId = "", payload = {}, successMessage = "已完成" }) => {
    if (typeof manageApplicationAccountAction !== "function") {
      showToast("帳號安全服務尚未就緒", "error");
      return false;
    }
    try {
      const result = await manageApplicationAccountAction({ roleId, action, accountId, payload });
      showToast(
        result?.directoryRefreshed === false
          ? `${successMessage}，名單會在重新進入頁面後同步`
          : successMessage,
        "success"
      );
      return true;
    } catch (error) {
      console.error("帳號管理操作失敗:", error);
      const code = String(error?.code || error?.result?.code || "");
      const message = code === "last_trainer_account_required"
        ? "至少需保留一位教專帳號"
        : code === "account_already_exists"
          ? "相同名稱的帳號已存在"
          : code === "store_assignment_conflict"
            ? "選擇的店家已由其他店經理負責"
            : code === "store_outside_organization"
              ? "所選店家不在目前品牌的正式組織中"
              : error?.result?.message || error?.message || "操作失敗";
      showToast(message, "error");
      return false;
    }
  };

  const beginEditTrainer = (account) => {
    setEditingTrainerId(String(account?.id || ""));
    setEditingTrainerName(String(account?.name || ""));
  };

  const cancelEditTrainer = () => {
    setEditingTrainerId("");
    setEditingTrainerName("");
  };

  const handleAddTrainerAccount = async () => {
    const name = String(newTrainerName || "").trim();
    if (!name) return showToast("請輸入教專姓名", "error");
    const duplicated = trainerAccounts.some((account) => String(account?.name || "").trim() === name);
    if (duplicated) return showToast("教專姓名已存在", "error");
    const success = await runManagedAccountAction({
      roleId: "trainer",
      action: "create",
      payload: { name },
      successMessage: `已新增「${name}」，首次登入請使用系統初始密碼`,
    });
    if (success) setNewTrainerName("");
  };

  const handleSaveTrainerAccount = async (id) => {
    const name = String(editingTrainerName || "").trim();
    if (!id || !name) return showToast("請輸入教專姓名", "error");
    const duplicated = trainerAccounts.some((account) => account.id !== id && String(account?.name || "").trim() === name);
    if (duplicated) return showToast("教專姓名已存在", "error");
    const success = await runManagedAccountAction({
      roleId: "trainer",
      action: "update_profile",
      accountId: id,
      payload: { name },
      successMessage: "教專帳號已更新",
    });
    if (success) cancelEditTrainer();
  };

  const handleToggleTrainerAccount = async (account) => {
    if (!account?.id) return;
    const nextActive = account.isActive === false;
    await runManagedAccountAction({
      roleId: "trainer",
      action: "set_active",
      accountId: account.id,
      payload: { isActive: nextActive },
      successMessage: nextActive ? "教專帳號已啟用" : "教專帳號已停用",
    });
  };

  const handleResetTrainerPassword = async (account) => {
    if (!account?.id) return;
    if (!window.confirm(`確定重設「${account?.name || account.id}」的登入密碼嗎？\n\n重設後會回到系統初始密碼，對方下次登入時需重新建立自己的密碼。`)) return;
    await runManagedAccountAction({
      roleId: "trainer",
      action: "reset_password",
      accountId: account.id,
      successMessage: "登入密碼已重設，下次登入會要求重新建立密碼",
    });
  };

  const handleDeleteTrainerAccount = async (account) => {
    if (!account?.id) return;
    if (!window.confirm(`確定刪除「${account.name}」的教專帳號嗎？`)) return;
    const success = await runManagedAccountAction({
      roleId: "trainer",
      action: "delete",
      accountId: account.id,
      successMessage: "教專帳號已刪除",
    });
    if (success && editingTrainerId === account.id) cancelEditTrainer();
  };

  const moveTrainerAccount = async (id, direction) => {
    const order = trainerAccounts.map((account) => account.id);
    const index = order.indexOf(id);
    const nextIndex = index + direction;
    if (index < 0 || nextIndex < 0 || nextIndex >= order.length) return;
    const nextOrder = [...order];
    [nextOrder[index], nextOrder[nextIndex]] = [nextOrder[nextIndex], nextOrder[index]];
    await runManagedAccountAction({
      roleId: "trainer",
      action: "reorder",
      payload: { order: nextOrder },
      successMessage: "教專排序已更新",
    });
  };

  const managerEntries = useMemo(() => {
    const currentManagers = JSON.parse(JSON.stringify(localManagers || {}));

    if (!Array.isArray(currentManagers[UNASSIGNED_KEY])) currentManagers[UNASSIGNED_KEY] = [];

    // 編輯轄區時，畫面上先做「暫存預覽」：
    // 1. 從區長移除的店家，立即顯示在未分配。
    // 2. 從未分配加入區長的店家，立即從未分配隱藏。
    // 實際 Firestore 寫入仍然等到按「儲存名稱與轄區」才執行，取消可完整還原畫面。
    if (editingManager && currentManagers[editingManager]) {
      const originalStores = normalizeStoreList(currentManagers[editingManager] || []);
      const currentEditingStores = normalizeStoreList(editingManagerStores || []);
      const releasedStores = originalStores.filter((s) => !currentEditingStores.includes(s));
      const newlyAssignedStores = currentEditingStores.filter((s) => !originalStores.includes(s));

      currentManagers[UNASSIGNED_KEY] = normalizeStoreList([
        ...(currentManagers[UNASSIGNED_KEY] || []),
        ...releasedStores,
        ...editingReleasedStores,
      ]).filter((s) => !newlyAssignedStores.includes(s));
    }

    const entries = Object.entries(currentManagers);
    const hasUnassigned = entries.some(([key]) => key === UNASSIGNED_KEY);
    if (!hasUnassigned) entries.push([UNASSIGNED_KEY, []]);

    const orderedKeys = normalizeManagerOrder(currentManagers, localManagerOrder);
    const rank = new Map(orderedKeys.map((key, index) => [key, index]));
    return entries.sort((a, b) => {
      const ar = rank.has(a[0]) ? rank.get(a[0]) : 9999;
      const br = rank.has(b[0]) ? rank.get(b[0]) : 9999;
      if (ar !== br) return ar - br;
      return a[0].localeCompare(b[0], "zh-Hant");
    });
  }, [localManagers, localManagerOrder, editingManager, editingManagerStores, editingReleasedStores]);

  
  const handleSaveTargets = async () => {
    try {
      const newAspResult = validPositiveSetting(localTargets?.newASP);
      if (newAspResult.status === KPI_VALUE_STATUS.DATA_INVALID) {
        showToast("目標新客客單必須是大於 0 的有效數字；若不設定請留白", "error");
        return;
      }

      const currentBrandBenchmarks = localTargets?.benchmarks?.[brandKey] && typeof localTargets.benchmarks[brandKey] === "object"
        ? localTargets.benchmarks[brandKey]
        : {};
      const nextBrandBenchmarks = { ...currentBrandBenchmarks };
      const benchmarkFieldUpdates = {};

      for (const category of BENCHMARK_CATEGORIES) {
        const raw = currentBrandBenchmarks?.[category.id] || {};
        const minMissing = raw.min === "" || raw.min === null || raw.min === undefined;
        const maxMissing = raw.max === "" || raw.max === null || raw.max === undefined;
        const fieldPath = `benchmarks.${brandKey}.${category.id}`;

        if (minMissing && maxMissing) {
          delete nextBrandBenchmarks[category.id];
          benchmarkFieldUpdates[fieldPath] = deleteField();
          continue;
        }

        if (minMissing || maxMissing) {
          showToast(`${category.title}需同時設定「及格」與「滿分」，或兩者都留白`, "error");
          return;
        }

        const validation = validateStoreHealthBenchmark(raw.min, raw.max);
        if (!validation.valid) {
          showToast(`${category.title}設定無效：及格需 > 0，且滿分必須大於及格`, "error");
          return;
        }

        const normalized = { ...raw, min: validation.min, max: validation.max, label: raw.label || category.title };
        nextBrandBenchmarks[category.id] = normalized;
        benchmarkFieldUpdates[fieldPath] = normalized;
      }

      const trafficASP = Number(localTargets?.trafficASP ?? 1200);
      const nextTargets = {
        ...localTargets,
        newASP: newAspResult.valid ? newAspResult.value : null,
        trafficASP: Number.isFinite(trafficASP) ? trafficASP : 1200,
        benchmarks: {
          ...(localTargets?.benchmarks || {}),
          [brandKey]: nextBrandBenchmarks,
        },
      };

      if (typeof manageAdministrativeSettingAction !== "function") {
        throw new Error("系統管理設定安全服務尚未就緒");
      }

      const result = await manageAdministrativeSettingAction({
        action: "update_kpi_targets",
        expectedRevision: Number(targets?.revision || 0),
        payload: {
          newASP: newAspResult.valid ? newAspResult.value : null,
          trafficASP: nextTargets.trafficASP,
          benchmarks: nextTargets.benchmarks,
        },
      });

      const nextRevision = Number(result?.revision || Number(targets?.revision || 0));
      setTargets({ ...nextTargets, revision: nextRevision });
      setLocalTargets({
        ...nextTargets,
        newASP: newAspResult.valid ? String(newAspResult.value) : "",
      });
      showToast("營運指標設定已儲存", "success");
    } catch (e) {
      console.error("KPI 參數儲存失敗:", e);
      showToast("儲存失敗", "error");
    }
  };
  const handleSavePermissions = async () => {
    try {
      if (typeof updateModulePermissions !== "function") {
        throw new Error("模組權限安全服務尚未就緒");
      }
      const result = await updateModulePermissions(localPermissions);
      if (result?.permissions) setLocalPermissions(result.permissions);
      setPermissionMatrixTouched(false);
      showToast("權限設定已更新", "success");
      if (fetchGlobalData) fetchGlobalData();
    } catch (error) {
      console.error("模組權限更新失敗:", error);
      if (error?.status === 409 && error?.result?.currentPermissions) {
        setLocalPermissions(error.result.currentPermissions);
        setPermissionMatrixTouched(false);
      }
      showToast(error?.result?.message || error?.message || "更新失敗", "error");
    }
  };
  const togglePermission = (role, menuId) => {
    setActivePermissionRole(role);
    setPermissionMatrixTouched(true);
    setLocalPermissions((previous) => {
      const current = previous?.[role] || [];
      const updated = current.includes(menuId)
        ? current.filter((id) => id !== menuId)
        : [...current, menuId];
      return { ...previous, [role]: updated };
    });
  };
  
  const toggleDirectorLevelPermission = (levelId, menuId) => {
    if (levelId === "super_admin") return;
    if (directorRequiredViewIds.has(menuId)) return;
    if (directorSuperAdminOnlyViewIds.has(menuId)) return;

    setActiveDirectorPermissionLevel(levelId);
    setDirectorPermissionMatrixTouched(true);
    setLocalPermissions((previous) => {
      const normalized = normalizeDirectorLevelPermissionMap(previous?.directorLevels || {});
      const current = normalized[levelId] || [];
      const updated = current.includes(menuId)
        ? current.filter((id) => id !== menuId)
        : [...current, menuId];
      return {
        ...previous,
        directorLevels: {
          ...normalized,
          [levelId]: updated,
        },
      };
    });
  };

  const handleSaveDirectorLevelPermissions = async () => {
    const directorLevels = normalizeDirectorLevelPermissionMap(localPermissions?.directorLevels || {});
    const nextPermissions = {
      ...localPermissions,
      directorLevels,
    };

    if (isLocalDirectorPermissionTrial) {
      setLocalPermissions((previous) => ({
        ...previous,
        ...nextPermissions,
        revision: Math.max(0, Number(previous?.revision || 0)) + 1,
      }));
      setDirectorPermissionMatrixTouched(false);
      showToast("本機試跑：高階主管頁面權限已模擬儲存，不會寫入正式資料", "success");
      return;
    }

    try {
      if (typeof updateModulePermissions !== "function") {
        throw new Error("模組權限安全服務尚未就緒");
      }
      const result = await updateModulePermissions(nextPermissions);
      if (result?.permissions) setLocalPermissions(result.permissions);
      setDirectorPermissionMatrixTouched(false);
      showToast(`${brandLabel}高階主管頁面權限已更新`, "success");
      if (fetchGlobalData) fetchGlobalData();
    } catch (error) {
      console.error("高階主管頁面權限更新失敗:", error);
      if (error?.status === 409 && error?.result?.currentPermissions) {
        setLocalPermissions(error.result.currentPermissions);
        setDirectorPermissionMatrixTouched(false);
      }
      showToast(error?.result?.message || error?.message || "更新失敗", "error");
    }
  };

  const toggleActivitySalesAction = (scopeId, actionId, levelId = "") => {
    if (!ACTIVITY_SALES_ACTION_IDS.has(actionId) || (levelId && (
      !ACTIVITY_DIRECTOR_LEVEL_COLUMNS.some(({ id }) => id === levelId) ||
      (levelId === "viewer" && actionId !== "view")
    ))) return;
    if (!activitySalesDraftScopeKey) {
      showToast("活動權限資料尚未完成驗證，暫時無法修改。", "error");
      return;
    }
    const currentRevision = Math.max(0, Number(localPermissions?.revision || 0));
    activitySalesDraftRef.current = {
      ...activitySalesDraftRef.current,
      scopeKey: activitySalesDraftScopeKey,
      dirty: true,
      baseRevision: currentRevision,
    };
    setActivitySalesPermissionMatrixTouched(true);
    setLocalPermissions((previous) => {
      const activitySalesActionsByRole = normalizeActivitySalesActionsByRole(previous?.activitySalesActionsByRole);
      const current = levelId ? activitySalesActionsByRole.directorLevels[levelId] : activitySalesActionsByRole[scopeId];
      const updated = current.includes(actionId) ? current.filter((id) => id !== actionId) : [...current, actionId].sort();
      if (levelId) activitySalesActionsByRole.directorLevels[levelId] = updated;
      else activitySalesActionsByRole[scopeId] = updated;
      return { ...previous, activitySalesActionsByRole };
    });
  };

  const handleSaveActivitySalesPermissions = async () => {
    const nextPermissions = { ...localPermissions, activitySalesActionsByRole: canonicalActivitySalesActionsByRole(localPermissions?.activitySalesActionsByRole) };
    const saveScopeKey = activitySalesDraftScopeKey;
    const expectedRevision = Math.max(0, Number(nextPermissions?.revision || 0));
    const saveAttempt = activitySalesDraftRef.current.saveAttempt + 1;
    if (!saveScopeKey) {
      showToast("活動權限資料尚未完成驗證，請重新載入後再儲存。", "error");
      return;
    }
    activitySalesDraftRef.current = {
      ...activitySalesDraftRef.current,
      scopeKey: saveScopeKey,
      dirty: true,
      baseRevision: expectedRevision,
      saveAttempt,
    };
    try {
      if (typeof updateModulePermissions !== "function") throw new Error("模組權限安全服務尚未就緒");
      const result = await updateModulePermissions(nextPermissions);
      const responseRevision = Math.max(0, Number(result?.permissions?.revision || 0));
      const isCurrentSave = result?.contextApplied === true
        && activitySalesDraftRef.current.saveAttempt === saveAttempt
        && activitySalesDraftRef.current.scopeKey === saveScopeKey
        && activitySalesDraftScopeKey === saveScopeKey
        && responseRevision > expectedRevision;
      if (!isCurrentSave || !result?.permissions) {
        showToast("權限回應已過期或尚未完成確認，請重新載入後確認。", "error");
        return;
      }
      activitySalesDraftRef.current = { ...activitySalesDraftRef.current, dirty: false, baseRevision: responseRevision };
      setLocalPermissions(result.permissions);
      setActivitySalesPermissionMatrixTouched(false);
      showToast(`${brandLabel}權限設定已更新`, "success");
      if (fetchGlobalData) fetchGlobalData();
    } catch (error) {
      console.error("Activity Sales 操作權限更新失敗:", error);
      if (error?.status === 409 && error?.result?.currentPermissions) {
        const currentScope = activitySalesDraftRef.current.scopeKey === saveScopeKey && activitySalesDraftScopeKey === saveScopeKey;
        if (currentScope) {
          const conflictRevision = Math.max(0, Number(error.result.currentPermissions?.revision || 0));
          activitySalesDraftRef.current = { ...activitySalesDraftRef.current, dirty: false, baseRevision: conflictRevision };
          setLocalPermissions(error.result.currentPermissions);
          setActivitySalesPermissionMatrixTouched(false);
          showToast("權限設定已被其他管理者更新，請重新載入最新設定後再儲存。", "error");
        }
        return;
      }
      showToast(error?.result?.message || error?.message || "更新失敗", "error");
    }
  };

  const handleSaveSecurityConfig = async () => { 
    try {
      const lowPowerIdleMinutes = Math.max(1, Number(localSecurityConfig.lowPowerIdleMinutes || 30));
      const autoLogoutMinutes = Math.max(1, Number(localSecurityConfig.autoLogoutMinutes || localSecurityConfig.timeoutMinutes || 240));
      const logoutWarningSeconds = Math.max(5, Number(localSecurityConfig.logoutWarningSeconds || localSecurityConfig.warningSeconds || 60));
      const deviceApprovalMode = ["off", "monitor", "enforce"].includes(localSecurityConfig.deviceApprovalMode)
        ? localSecurityConfig.deviceApprovalMode
        : "off";
      const deviceApprovalRoles = Array.isArray(localSecurityConfig.deviceApprovalRoles) && localSecurityConfig.deviceApprovalRoles.length
        ? [...new Set(localSecurityConfig.deviceApprovalRoles)]
        : ["director", "trainer", "manager", "store", "therapist"];
      const deviceApprovalExpiryMinutes = Math.max(5, Math.min(60, Number(localSecurityConfig.deviceApprovalExpiryMinutes || 15)));

      if (deviceApprovalMode === "enforce" && securityConfig?.deviceApprovalMode !== "enforce") {
        const confirmed = window.confirm(
          "確定要正式啟用新裝置登入保護嗎？\n\n啟用後，新的手機或電腦完成確認前將無法進入系統；目前已信任的常用裝置不受影響。"
        );
        if (!confirmed) return;
      }

      // 省流量待機與自動登出為兩套獨立邏輯：
      // 主管可豁免自動登出，但仍需要依省流時間進入待機；
      // 因此不再強制要求「省流量時間」必須小於「自動登出時間」。
      if (!Number.isFinite(lowPowerIdleMinutes) || lowPowerIdleMinutes < 1) {
        showToast("省流量待機時間至少需為 1 分鐘", "error");
        return;
      }

      if (!Number.isFinite(autoLogoutMinutes) || autoLogoutMinutes < 1) {
        showToast("自動登出時間至少需為 1 分鐘", "error");
        return;
      }

      if (!Number.isFinite(logoutWarningSeconds) || logoutWarningSeconds < 5) {
        showToast("登出前倒數提醒至少需為 5 秒", "error");
        return;
      }

      const payload = {
        ...localSecurityConfig,
        lowPowerEnabled: Boolean(localSecurityConfig.lowPowerEnabled),
        lowPowerIdleMinutes,
        autoLogoutEnabled: Boolean(localSecurityConfig.autoLogoutEnabled),
        autoLogoutMinutes,
        logoutWarningSeconds,
        deviceApprovalMode,
        deviceApprovalRoles,
        deviceApprovalExpiryMinutes,
        allowTrustedDeviceSelfApproval: localSecurityConfig.allowTrustedDeviceSelfApproval !== false,

        // 舊版相容欄位：App 舊邏輯或其他頁面仍可讀
        enabled: Boolean(localSecurityConfig.autoLogoutEnabled),
        timeoutMinutes: autoLogoutMinutes,
        warningSeconds: logoutWarningSeconds,
        exemptRoles: localSecurityConfig.exemptRoles || ["director", "master"],
      };

      if (typeof manageAdministrativeSettingAction !== "function") {
        throw new Error("系統管理設定安全服務尚未就緒");
      }
      const result = await manageAdministrativeSettingAction({
        action: "update_security_config",
        expectedRevision: Number(securityConfig?.revision || 0),
        payload,
      });
      setLocalSecurityConfig({ ...payload, revision: Number(result?.revision || securityConfig?.revision || 0) });
      showToast("資安、省流量與閒置控管已更新", "success"); 
      if (fetchGlobalData) fetchGlobalData();
    } catch (e) {
      console.error(e);
      showToast("更新失敗", "error");
    } 
  };

  const handleSaveFeatureFlags = async () => {
    try {
      // Batch 7：annualAverageSettings 已退休為 legacy data。
      // 不刪除既有 Firestore 欄位，避免 destructive migration；新年度平均 authority
      // 完全由 Store Lifecycle + Reporting Completeness 決定。
      const { annualAverageSettings: _legacyAnnualAverageSettings, ...featureFlagsWithoutLegacyAnnualAverage } = localFeatureFlags || {};
      const payload = {
        ...featureFlagsWithoutLegacyAnnualAverage,
        therapistModuleEnabled: localFeatureFlags.therapistModuleEnabled !== false,
        updatedAtText: new Date().toISOString(),
        updatedBy: currentUser?.name || userRole || "system",
        updatedByRole: userRole || "",
      };

      if (typeof manageAdministrativeSettingAction !== "function") {
        throw new Error("系統管理設定安全服務尚未就緒");
      }
      const result = await manageAdministrativeSettingAction({
        action: "update_feature_flags",
        expectedRevision: Number(featureFlags?.revision || 0),
        payload,
      });
      setLocalFeatureFlags({ ...payload, revision: Number(result?.revision || featureFlags?.revision || 0) });
      if (fetchGlobalData) await fetchGlobalData();
      showToast("品牌功能設定已更新", "success");
    } catch (e) {
      console.error("品牌功能設定儲存失敗:", e);
      showToast("品牌功能設定儲存失敗", "error");
    }
  };

  const handleBenchmarkChange = (categoryId, field, value, type) => {
    const text = String(value ?? "").trim();
    setLocalTargets(prev => {
      const currentBrandBenchmarks = prev?.benchmarks?.[brandKey] || {};
      const currentCategory = currentBrandBenchmarks?.[categoryId] || {};
      const nextCategory = { ...currentCategory };

      if (!text) {
        delete nextCategory[field];
      } else {
        const parsed = Number(text);
        nextCategory[field] = Number.isFinite(parsed)
          ? (type === 'percent' ? parsed / 100 : parsed)
          : text;
      }

      return {
        ...prev,
        benchmarks: {
          ...(prev?.benchmarks || {}),
          [brandKey]: {
            ...currentBrandBenchmarks,
            [categoryId]: nextCategory,
          },
        },
      };
    });
  };

  const handleAddGlobalStore = async () => {
    if (!newShop.name || !newShop.manager) return showToast("請輸入完整資訊", "error");

    const success = await runManagerOrganizationAction({
      action: "assign_store",
      managerName: newShop.manager,
      payload: { storeName: String(newShop.name || "").trim() },
      successMessage: "已新增，並建立修改前快照",
    });
    if (success) setNewShop({ name: "", manager: "" });
  };

  const handleDeleteGlobalStore = async (storeName, managerName) => {
    const isPermanentDelete = managerName === UNASSIGNED_KEY;
    if (!confirm(isPermanentDelete ? "確定永久刪除此店家？" : "確定將此店家移至『未分配』名單？")) return;

    await runManagerOrganizationAction({
      action: isPermanentDelete ? "delete_unassigned_store" : "move_store_to_unassigned",
      managerName: isPermanentDelete ? "" : managerName,
      payload: { storeName },
      successMessage: isPermanentDelete ? "已永久刪除，並建立修改前快照" : "已移至未分配，並建立修改前快照",
    });
  };

  const openEditManager = (managerName, stores = []) => {
    setEditingManager(managerName);
    setEditingManagerName(managerName);
    setEditingManagerStores(normalizeStoreList(stores));
    setEditingReleasedStores([]);
  };

  const cancelEditManager = () => {
    setEditingManager(null);
    setEditingManagerName("");
    setEditingManagerStores([]);
    setEditingReleasedStores([]);
  };

  const runManagerOrganizationAction = async ({ action, managerName = "", payload = {}, successMessage = "已完成" }) => {
    if (typeof manageManagerOrganizationAction !== "function") {
      showToast("區長架構安全服務尚未就緒", "error");
      return false;
    }
    try {
      const result = await manageManagerOrganizationAction({ action, managerName, payload });
      showToast(
        result?.directoryRefreshed === false
          ? `${successMessage}，名單會在重新進入頁面後同步`
          : successMessage,
        "success"
      );
      return true;
    } catch (error) {
      console.error("區長架構操作失敗:", error);
      const code = String(error?.code || error?.result?.code || "");
      const message = code === "organization_conflict"
        ? "區長架構剛被其他管理者更新，系統已重新同步；請確認後再操作一次。"
        : code === "manager_already_exists"
          ? "同名區長已存在"
          : code === "store_owned_by_other_manager"
            ? "其中一間店已被其他區長接手，請重新確認轄區"
            : code === "store_already_exists"
              ? "這間店已存在於目前組織架構，請先確認現有歸屬"
              : code === "store_owner_changed"
                ? "這間店的區域歸屬剛被其他管理者更新，系統已重新同步；請確認後再操作"
                : code === "store_not_unassigned"
                  ? "這間店已不在未分配名單，系統已重新同步；請確認後再操作"
                  : code === "store_missing"
                    ? "找不到這間店，系統已重新同步；請確認後再操作"
                    : error?.result?.message || error?.message || "區長架構更新失敗";
      showToast(message, "error");
      return false;
    }
  };

  const handleSaveManagerStores = async (name) => {
    const nextName = String(editingManagerName || "").trim();
    if (!nextName) return showToast("請輸入區長姓名", "error");
    if (nextName === UNASSIGNED_KEY) return showToast("區長姓名不可使用『未分配』", "error");
    const originalStores = normalizeStoreList(localManagers?.[name] || []);
    const nextStores = normalizeStoreList(editingManagerStores || []);
    const removedStores = originalStores.filter((store) => !nextStores.includes(store));
    const success = await runManagerOrganizationAction({
      action: "update",
      managerName: name,
      payload: { name: nextName, stores: nextStores },
      successMessage: removedStores.length > 0
        ? `區長名稱與轄區已更新，${removedStores.length} 間店已移至未分配`
        : "區長名稱與管理區域已更新",
    });
    if (success) cancelEditManager();
  };

  const availableUnassignedStores = useMemo(() => {
    const all = Object.values(localManagers || {}).flat();
    const assigned = storeAccounts.flatMap((account) => account?.stores || []);
    return sortStoresByOrgOrder(localManagers, all.filter((store) => !assigned.includes(store)), "", localManagerOrder);
  }, [localManagers, localManagerOrder, storeAccounts]);

  const availableStoresForManagerEdit = useMemo(() => {
    const base = localManagers && localManagers[UNASSIGNED_KEY] ? localManagers[UNASSIGNED_KEY] : [];
    return sortStoresByOrgOrder(localManagers, normalizeStoreList([...base, ...editingReleasedStores]), "", localManagerOrder);
  }, [localManagers, editingReleasedStores]);

  const availableStoresForEditing = useMemo(() => {
    const all = Object.values(localManagers || {}).flat();
    const assigned = storeAccounts
      .filter((account) => account.id !== editingStoreAccount?.id)
      .flatMap((account) => account?.stores || []);
    return sortStoresByOrgOrder(
      localManagers,
      all.filter((store) => !assigned.includes(store) && !editStoreForm.stores.includes(store)),
      "",
      localManagerOrder
    );
  }, [localManagers, localManagerOrder, storeAccounts, editingStoreAccount, editStoreForm.stores]);

  const handleAddStoreAccount = async () => {
    const name = String(newStoreAccount.name || "").trim();
    if (!name) return showToast("請輸入店經理姓名 / 帳號", "error");
    const stores = newStoreAccount.stores ? [newStoreAccount.stores] : [];
    const success = await runManagedAccountAction({
      roleId: "store",
      action: "create",
      payload: { name, stores },
      successMessage: `已新增「${name}」，首次登入請使用系統初始密碼`,
    });
    if (success) setNewStoreAccount({ name: "", stores: "" });
  };

  const openEditStoreAccount = (account) => {
    setEditingStoreAccount(account);
    setEditStoreForm({ name: String(account?.name || ""), stores: Array.isArray(account?.stores) ? [...account.stores] : [] });
  };

  const handleAddStoreToEditForm = (storeName) => {
    if (storeName && !editStoreForm.stores.includes(storeName)) {
      setEditStoreForm({ ...editStoreForm, stores: [...editStoreForm.stores, storeName] });
    }
  };

  const handleRemoveStoreFromEditForm = (storeName) => {
    setEditStoreForm({ ...editStoreForm, stores: editStoreForm.stores.filter((store) => store !== storeName) });
  };

  const handleUpdateStoreAccount = async () => {
    if (!editingStoreAccount?.id || !String(editStoreForm.name || "").trim()) {
      return showToast("請輸入店經理姓名 / 帳號", "error");
    }
    const success = await runManagedAccountAction({
      roleId: "store",
      action: "update_profile",
      accountId: editingStoreAccount.id,
      payload: { name: String(editStoreForm.name).trim(), stores: editStoreForm.stores },
      successMessage: "店經理帳號已更新",
    });
    if (success) setEditingStoreAccount(null);
  };

  const handleResetStorePassword = async (account) => {
    if (!account?.id) return;
    if (!window.confirm(`確定重設「${account?.name || account.id}」的登入密碼嗎？\n\n重設後會回到系統初始密碼，對方下次登入時需重新建立自己的密碼。`)) return;
    await runManagedAccountAction({
      roleId: "store",
      action: "reset_password",
      accountId: account.id,
      successMessage: "店經理登入密碼已重設",
    });
  };

  const handleDeleteStoreAccount = async (id) => {
    const account = storeAccounts.find((item) => item?.id === id);
    if (!id || !window.confirm(`確定刪除店經理「${account?.name || id}」嗎？`)) return;
    await runManagedAccountAction({
      roleId: "store",
      action: "delete",
      accountId: id,
      successMessage: "店經理帳號已刪除",
    });
  };

  const handleAddManager = async () => {
    const name = String(newManager.name || "").trim();
    if (!name) return showToast("請輸入區長姓名", "error");
    const success = await runManagerOrganizationAction({
      action: "create",
      payload: { name },
      successMessage: `已新增區長「${name}」，首次登入請使用系統初始密碼`,
    });
    if (success) setNewManager({ name: "" });
  };

  const handleAddStoreToEditing = (storeName) => {
    if (!storeName) return;
    if (!editingManagerStores.includes(storeName)) {
      setEditingManagerStores([...editingManagerStores, storeName]);
    }
    setEditingReleasedStores((previous) => previous.filter((store) => store !== storeName));
  };

  const handleRemoveStoreFromEditing = (storeName) => {
    setEditingManagerStores(editingManagerStores.filter((store) => store !== storeName));
    setEditingReleasedStores((previous) => normalizeStoreList([...previous, storeName]));
  };

  const handleResetManagerPassword = async (managerName) => {
    if (!managerName) return;
    if (!window.confirm(`確定重設區長「${managerName}」的登入密碼嗎？\n\n重設後會回到系統初始密碼，對方下次登入時需重新建立自己的密碼。`)) return;
    await runManagedAccountAction({
      roleId: "manager",
      action: "reset_password",
      accountId: managerName,
      successMessage: "區長登入密碼已重設",
    });
  };

  const handleDeleteManager = async (name) => {
    if (!window.confirm(`確定要刪除區長「${name}」嗎？\n\n此操作不會刪除店家，該區長底下店家會自動移至「未分配」。`)) return;
    await runManagerOrganizationAction({
      action: "delete",
      managerName: name,
      successMessage: "區長已刪除，原轄區店家已移至未分配",
    });
  };

  const delegationManagers = useMemo(() => (
    sortManagersByOrgOrder(officialManagers || localManagers || {}, null, localManagerOrder)
      .filter((name) => name && name !== UNASSIGNED_KEY && !String(name).includes("未分區"))
  ), [officialManagers, localManagers, localManagerOrder]);

  const delegationStoreAccounts = useMemo(() => (
    (storeAccounts || []).filter((account) => account?.id || account?.name)
  ), [storeAccounts]);

  const getDelegationAccountOption = useCallback((role, key) => {
    if (role === "manager") {
      const name = delegationManagers.find((managerName) => managerName === key) || "";
      return name ? { id: name, name, role: "manager" } : null;
    }
    const account = delegationStoreAccounts.find((item) => String(item.id || item.name) === String(key));
    return account ? { ...account, id: String(account.id || account.name), name: account.name || String(account.id), role: "store" } : null;
  }, [delegationManagers, delegationStoreAccounts]);

  const delegationRole = delegationForm.type === "store_manager" ? "store" : "manager";
  const selectedDelegationPrincipal = useMemo(
    () => getDelegationAccountOption(delegationRole, delegationForm.principalKey),
    [delegationRole, delegationForm.principalKey, getDelegationAccountOption]
  );
  const selectedDelegationDelegate = useMemo(
    () => getDelegationAccountOption(delegationRole, delegationForm.delegateKey),
    [delegationRole, delegationForm.delegateKey, getDelegationAccountOption]
  );

  const delegationPrincipalStores = useMemo(() => {
    if (!selectedDelegationPrincipal) return [];
    if (delegationRole === "manager") {
      return sortStoresByOrgOrder(
        officialManagers || localManagers || {},
        (officialManagers || localManagers || {})[selectedDelegationPrincipal.name] || [],
        "",
        localManagerOrder
      ).map(normalizeDelegationStoreCore).filter(Boolean);
    }
    return [...new Set((selectedDelegationPrincipal.stores || (selectedDelegationPrincipal.storeName ? [selectedDelegationPrincipal.storeName] : []))
      .map(normalizeDelegationStoreCore).filter(Boolean))];
  }, [selectedDelegationPrincipal, delegationRole, officialManagers, localManagers, localManagerOrder]);

  const resetDelegationForm = () => {
    setDelegationForm(createEmptyDelegationForm());
    setEditingDelegationId("");
  };

  const toggleDelegationStore = (storeName) => {
    const core = normalizeDelegationStoreCore(storeName);
    setDelegationForm((previous) => ({
      ...previous,
      storeNames: previous.storeNames.includes(core)
        ? previous.storeNames.filter((store) => store !== core)
        : [...previous.storeNames, core],
    }));
  };

  const toggleDelegationPermission = (permissionKey) => {
    if (permissionKey === "editOrganization") return;
    setDelegationForm((previous) => ({
      ...previous,
      permissions: {
        ...previous.permissions,
        [permissionKey]: !previous.permissions?.[permissionKey],
        editOrganization: false,
      },
    }));
  };

  const handleSaveDelegation = async () => {
    if (savingDelegation) return;
    const principal = selectedDelegationPrincipal;
    const delegate = selectedDelegationDelegate;
    if (!principal || !delegate) {
      showToast("請選擇原主管與代理人", "error");
      return;
    }
    if (typeof manageManagementDelegationAction !== "function") {
      showToast("代理與托管安全服務尚未就緒", "error");
      return;
    }

    const id = editingDelegationId || `DLG-${getTodayStr().replace(/-/g, "")}-${generateUUID()}`;
    const candidate = {
      id,
      schemaVersion: "delegation-v1",
      type: delegationForm.type,
      brandId: currentBrand?.id || "unknown",
      brandLabel: currentBrand?.label || currentBrand?.name || currentBrand?.id || "目前品牌",
      principalRole: delegationRole,
      principalId: String(principal.id || principal.name),
      principalName: principal.name,
      delegateRole: delegationRole,
      delegateId: String(delegate.id || delegate.name),
      delegateName: delegate.name,
      scopeMode: delegationForm.scopeMode,
      storeNames: delegationForm.scopeMode === "selected_stores"
        ? delegationForm.storeNames.map(normalizeDelegationStoreCore).filter(Boolean)
        : [],
      principalStoreSnapshot: delegationPrincipalStores,
      startDate: delegationForm.startDate,
      endDate: delegationForm.endDate,
      status: delegationForm.startDate > getTodayStr() ? "scheduled" : "active",
      permissions: {
        ...DEFAULT_DELEGATION_PERMISSIONS,
        ...(delegationForm.permissions || {}),
        editOrganization: false,
      },
      reason: String(delegationForm.reason || "").trim(),
    };

    const validation = validateDelegationConflict({
      candidate,
      existingDelegations: delegations,
      managers: officialManagers || localManagers || {},
      storeAccounts,
    });
    if (!validation.valid) {
      showToast(validation.error || "代理安排無法儲存", "error");
      return;
    }

    const expectedDelegation = editingDelegationId
      ? (delegations || []).find((item) => String(item?.id || "") === String(editingDelegationId)) || null
      : null;
    if (editingDelegationId && !expectedDelegation) {
      showToast("代理安排資料已更新，請重新整理後再編輯", "error");
      await refreshDelegations?.({ includeHistory: true });
      return;
    }

    setSavingDelegation(true);
    try {
      await manageManagementDelegationAction({
        action: editingDelegationId ? "update" : "create",
        delegationId: id,
        payload: candidate,
        expectedDelegation,
      });
      await refreshDelegations?.({ includeHistory: true });
      showToast(editingDelegationId ? "代理安排已更新" : "代理安排已建立", "success");
      resetDelegationForm();
    } catch (error) {
      console.error("代理安排儲存失敗:", error);
      const code = String(error?.code || error?.result?.code || "");
      if (error?.status === 409) {
        await refreshDelegations?.({ includeHistory: true });
      }
      const message = code === "delegation_overlap_conflict"
        ? `代理期間與既有安排重疊${Array.isArray(error?.result?.overlapStores) && error.result.overlapStores.length ? `：${error.result.overlapStores.slice(0, 4).join("、")}` : ""}`
        : code === "delegation_conflict"
          ? "這筆代理安排剛被其他管理者更新，系統已重新同步；請確認後再操作一次。"
          : code === "delegation_store_outside_principal_scope"
            ? "原主管的正式轄區剛有變更，系統已重新同步；請重新選擇代理範圍。"
            : code === "principal_account_missing"
              ? "找不到原主管的正式帳號或轄區，請重新確認。"
              : code === "delegate_account_missing"
                ? "找不到代理人的正式帳號，請重新確認。"
                : error?.result?.message || error?.message || "代理安排儲存失敗";
      showToast(message, "error");
    } finally {
      setSavingDelegation(false);
    }
  };

  const handleEditDelegation = (raw) => {
    const item = normalizeDelegation(raw, raw?.id);
    setEditingDelegationId(item.id);
    setDelegationForm({
      type: item.type,
      principalKey: item.principalId || item.principalName,
      delegateKey: item.delegateId || item.delegateName,
      scopeMode: item.scopeMode,
      storeNames: item.storeNames || [],
      startDate: item.startDate,
      endDate: item.endDate,
      reason: item.reason || "",
      permissions: { ...DEFAULT_DELEGATION_PERMISSIONS, ...(item.permissions || {}), editOrganization: false },
    });
    setActiveTab("delegations");
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const handleEndDelegation = async (raw) => {
    const item = normalizeDelegation(raw, raw?.id);
    if (!item.id || !confirm(`確定立即結束「${item.delegateName} 代理 ${item.principalName}」嗎？`)) return;
    if (typeof manageManagementDelegationAction !== "function") {
      showToast("代理與托管安全服務尚未就緒", "error");
      return;
    }
    if (savingDelegation) return;

    setSavingDelegation(true);
    try {
      await manageManagementDelegationAction({
        action: "end",
        delegationId: item.id,
        expectedDelegation: raw,
      });
      await refreshDelegations?.({ includeHistory: true });
      if (editingDelegationId === item.id) resetDelegationForm();
      showToast("代理安排已立即結束，正式隸屬不受影響", "success");
    } catch (error) {
      console.error("結束代理失敗:", error);
      const code = String(error?.code || error?.result?.code || "");
      if (error?.status === 409) {
        await refreshDelegations?.({ includeHistory: true });
      }
      const message = code === "delegation_conflict"
        ? "這筆代理安排剛被其他管理者更新，系統已重新同步；請確認後再操作一次。"
        : code === "delegation_already_ended"
          ? "這筆代理安排已經結束，系統已重新同步。"
          : error?.result?.message || error?.message || "結束代理失敗";
      showToast(message, "error");
    } finally {
      setSavingDelegation(false);
    }
  };

  const delegationRows = useMemo(() => {
    const rows = (delegations || []).map((item) => ({
      ...normalizeDelegation(item, item?.id),
      computedStatus: getDelegationStatus(item),
    })).sort((a, b) => String(b.startDate).localeCompare(String(a.startDate)) || String(b.updatedAtText || "").localeCompare(String(a.updatedAtText || "")));
    if (delegationListFilter === "all") return rows;
    if (delegationListFilter === "history") return rows.filter((item) => ["ended", "expired", "invalid"].includes(item.computedStatus));
    return rows.filter((item) => ["active", "scheduled"].includes(item.computedStatus));
  }, [delegations, delegationListFilter]);


  if (visibleTabs.length === 0) return <ViewWrapper><Card title="權限不足"><div className="text-center py-10 text-[#A69C91]"><Lock size={48} className="mx-auto mb-4 opacity-50" /><p>您沒有權限存取此頁面</p></div></Card></ViewWrapper>;

  return (
    <ViewWrapper>
      <div className="grid grid-cols-1 w-[99%] max-w-full gap-6 pb-20 mx-auto">
        
        <div className="relative overflow-hidden rounded-[2rem] border border-[#EFE7DA] bg-gradient-to-br from-[#FFFCF7] via-[#FFF8EF] to-[#F8EFE2] p-6 shadow-[0_18px_50px_rgba(90,74,54,0.08)]">
          <div className="absolute -right-20 -top-20 h-56 w-56 rounded-full bg-[#F3DFB8]/50 blur-3xl pointer-events-none" />
          <div className="absolute -left-24 bottom-0 h-48 w-48 rounded-full bg-[#FFFCF7]/70 blur-3xl pointer-events-none" />
          <div className="relative flex flex-col gap-4 w-full min-w-0">
            <div className="flex flex-col md:flex-row md:items-end md:justify-between gap-2">
              <div>
                <p className="text-[11px] font-black tracking-[0.28em] text-[#B7863D] mb-2">系統設定</p>
                <h2 className="text-2xl md:text-3xl font-black text-[#2F2923] tracking-tight">系統管理中心</h2>
                <p className="text-sm font-bold text-[#A69C91] mt-2">品牌營運參數、權限資安、帳號架構與系統維護設定。</p>
              </div>
              <div className="hidden md:flex h-12 w-12 rounded-2xl bg-[#FFFCF7]/70 border border-[#F3DFB8] items-center justify-center shadow-sm">
                <Shield size={22} className="text-[#B7863D]" />
              </div>
            </div>
            
            <div className="w-full bg-[#FFFCF7]/75 backdrop-blur p-1.5 rounded-2xl shadow-sm border border-[#EFE7DA] overflow-x-auto no-scrollbar">
              <div className="flex gap-2 min-w-max p-1">
                  {visibleTabs.map((tab) => (
                      <button key={tab.id} onClick={() => setActiveTab(tab.id)} className={`px-4 py-2.5 rounded-xl text-sm font-black whitespace-nowrap transition-all flex items-center gap-2 ${activeTab === tab.id ? "bg-gradient-to-r from-[#FFF7DF] via-[#F7E8C6] to-[#EACB86] text-[#5A4225] shadow-[0_8px_20px_rgba(183,134,61,0.16)] border border-[#E8C77A]" : "text-[#7C7063] hover:bg-[#FAF7F1]"}`}>{tab.icon && <tab.icon size={16}/>}{tab.label}</button>
                  ))}
              </div>
            </div>
          </div>
        </div>

        {activeTab === "kpi" && (<Card title="KPI 目標參數"><div className="max-w-md w-full space-y-6 min-w-0"><div><label className="block text-sm font-bold text-[#7C7063] mb-2">目標新客客單</label><input type="number" min="0" value={localTargets.newASP ?? ""} onChange={(e) => setLocalTargets({...localTargets, newASP: e.target.value})} placeholder="未設定" className="w-full px-4 py-3 border-2 rounded-xl outline-none focus:border-[#D6A84F]"/><p className="mt-1 text-[11px] font-bold text-[#A69C91]">留白或 0 代表「目標未設定」，系統不會自動寫入預設值。</p></div><div><label className="block text-sm font-bold text-[#7C7063] mb-2">目標消耗客單</label><input type="number" value={localTargets.trafficASP ?? 1200} onChange={(e) => setLocalTargets({...localTargets, trafficASP: Number(e.target.value)})} className="w-full px-4 py-3 border-2 rounded-xl outline-none focus:border-[#D6A84F]"/></div><AsyncActionButton onClick={handleSaveTargets} className="w-full bg-gradient-to-r from-[#FFF7DF] via-[#F7E8C6] to-[#EACB86] text-[#5A4225] border border-[#E8C77A] py-3 rounded-xl font-bold active:scale-95 transition-transform" loadingText="儲存中…">儲存設定</AsyncActionButton></div></Card>)}
        
        {activeTab === "health" && (
            <Card title="門市體質診斷標準">
                <div className="space-y-6 w-full min-w-0">
                    <div className="bg-[#FAF7F1] p-4 rounded-xl border border-[#E8DDCC] flex items-center gap-2"><Lock size={18} className="text-[#B7863D]" /><span className="text-sm font-bold text-[#675B4E]">當前設定品牌：</span><span className="text-lg font-bold text-[#B7863D]">{brandLabel}</span></div>
                    <div className="grid grid-cols-1 md:grid-cols-2 2xl:grid-cols-3 gap-4">
                        {BENCHMARK_CATEGORIES.map(cat => {
                            const currentVal = localTargets.benchmarks?.[brandKey]?.[cat.id] || {};
                            const minNumber = Number(currentVal.min);
                            const maxNumber = Number(currentVal.max);
                            const hasMin = currentVal.min !== "" && currentVal.min !== null && currentVal.min !== undefined;
                            const hasMax = currentVal.max !== "" && currentVal.max !== null && currentVal.max !== undefined;
                            const displayMin = hasMin && Number.isFinite(minNumber) ? (minNumber * 100).toFixed(0) : "";
                            const displayMax = hasMax && Number.isFinite(maxNumber) ? (maxNumber * 100).toFixed(0) : "";
                            const benchmarkCheck = displayMin && displayMax ? validateStoreHealthBenchmark(currentVal.min, currentVal.max) : null;
                            const standardLabel = benchmarkCheck?.valid ? `${displayMin}% - ${displayMax}%` : "未設定";
                            return (
                                <div key={cat.id} className="bg-[#FAF7F1] border border-[#E8DDCC] rounded-xl p-4 hover:shadow-sm transition-shadow">
                                    <div className="mb-3 flex justify-between items-start"><div><h4 className="font-bold text-[#4D4338]">{cat.title}</h4><p className="text-[10px] text-[#A69C91] mt-0.5">{cat.sub}</p></div><span className="text-[10px] font-bold text-[#A69C91] bg-[#FFFCF7] px-2 py-1 rounded border border-[#EFE7DA] ml-2 whitespace-nowrap">標準: {standardLabel}</span></div>
                                    <div className="grid grid-cols-2 gap-3">
                                        <div><label className="block text-[10px] font-bold text-[#A69C91] mb-1">及格 ({cat.suffix})</label><div className="relative"><input type="number" step={cat.step} value={displayMin} placeholder="未設定" onChange={(e) => handleBenchmarkChange(cat.id, 'min', e.target.value, cat.type)} className="w-full pl-3 pr-8 py-2 border rounded-lg font-mono font-bold text-[#4D4338] focus:border-[#D6A84F] outline-none text-center bg-[#FFFCF7]"/><span className="absolute right-3 top-2 text-xs font-bold text-[#A69C91] pointer-events-none">{cat.suffix}</span></div></div>
                                        <div><label className="block text-[10px] font-bold text-[#A69C91] mb-1">滿分 ({cat.suffix})</label><div className="relative"><input type="number" step={cat.step} value={displayMax} placeholder="未設定" onChange={(e) => handleBenchmarkChange(cat.id, 'max', e.target.value, cat.type)} className="w-full pl-3 pr-8 py-2 border rounded-lg font-mono font-bold text-[#4D4338] focus:border-[#D6A84F] outline-none text-center bg-[#FFFCF7]"/><span className="absolute right-3 top-2 text-xs font-bold text-[#A69C91] pointer-events-none">{cat.suffix}</span></div></div>
                                    </div>
                                </div>
                            );
                        })}
                    </div>
                    <div className="flex justify-end pt-4 border-t border-[#EFE7DA]"><AsyncActionButton onClick={handleSaveTargets} className="w-full md:w-auto bg-gradient-to-r from-[#FFF7DF] via-[#F7E8C6] to-[#EACB86] text-[#5A4225] border border-[#E8C77A] px-8 py-3 rounded-xl font-bold hover:brightness-[1.02] shadow-lg active:scale-95 transition-all flex items-center justify-center gap-2" loadingText="儲存中…"><Save size={18} /> 儲存體質標準</AsyncActionButton></div>
                </div>
            </Card>
        )}

        {activeTab === "permissions" && (
          <div className="space-y-6 w-full max-w-full min-w-0">
            <Card title="模組讀寫權限管理">
              <div className="space-y-3">
                <div className="rounded-2xl border border-[#EFE7DA] bg-[#FAF7F1]/80 p-3.5">
                  <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
                    <div className="min-w-0">
                      <p className="text-sm font-black text-[#4D4338]">
                        目前編輯職務：
                        <span className="ml-2 text-[#B7863D]">
                          {PERMISSION_ROLE_COLUMNS.find((role) => role.id === activePermissionRole)?.label || "尚未選擇"}
                        </span>
                      </p>
                      <p className="mt-1 text-[11px] font-bold leading-5 text-[#A69C91]">
                        先點職務名稱再往下勾選；勾選任何欄位時也會自動切換目前編輯職務，該欄會持續高亮。
                      </p>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      {PERMISSION_ROLE_COLUMNS.map((role) => {
                        const selected = activePermissionRole === role.id;
                        return (
                          <button
                            key={role.id}
                            type="button"
                            onClick={() => setActivePermissionRole(role.id)}
                            className={`rounded-xl border px-3 py-2 text-xs font-black transition-all ${
                              selected
                                ? `${role.chipClass} ring-2 ring-offset-1 ring-[#E8C77A]/60 shadow-sm`
                                : "border-[#E8DDD0] bg-white text-[#7C7063] hover:border-[#D8B883]"
                            }`}
                          >
                            {selected ? "目前編輯：" : ""}{role.label}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>

                <div className="max-h-[68vh] overflow-auto rounded-2xl border border-[#EFE7DA] bg-white shadow-inner">
                  <div className="min-w-[720px]">
                    <table className="w-full text-left text-sm border-separate border-spacing-0">
                      <thead>
                        <tr>
                          <th className="sticky top-0 left-0 z-40 border-b border-r border-[#E8DDCC] bg-[#FFFCF7] p-4 font-black text-[#7C7063] shadow-[2px_2px_6px_-4px_rgba(0,0,0,0.20)]">
                            功能模組
                          </th>
                          {PERMISSION_ROLE_COLUMNS.map((role) => {
                            const selected = activePermissionRole === role.id;
                            return (
                              <th
                                key={role.id}
                                className={`sticky top-0 z-30 border-b border-[#E8DDCC] p-0 text-center ${
                                  selected ? role.activeClass : role.headerClass
                                }`}
                              >
                                <button
                                  type="button"
                                  onClick={() => setActivePermissionRole(role.id)}
                                  className="w-full px-4 py-4 font-black text-[#4D4338]"
                                  title={`切換目前編輯職務為${role.label}`}
                                >
                                  <span className="block">{role.label}</span>
                                  <span className={`mt-1 block text-[10px] font-black ${selected ? "text-[#B7863D]" : "text-[#A69C91]"}`}>
                                    {selected ? "目前編輯" : "點此聚焦"}
                                  </span>
                                </button>
                              </th>
                            );
                          })}
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-stone-100">
                        {ALL_MENU_ITEMS.filter((item) => item.directorOnly !== true).map((item) => (
                          <tr key={item.id} className="group">
                            <td className="sticky left-0 z-20 border-r border-[#EFE7DA] bg-[#FFFCF7]/95 p-4 shadow-[2px_0_5px_-2px_rgba(0,0,0,0.08)] backdrop-blur-sm">
                              <div className="flex items-center gap-3">
                                <div className="shrink-0 rounded-lg bg-[#F3EEE6] p-2 text-[#7C7063]"><item.icon size={18} /></div>
                                <span className="whitespace-nowrap font-bold text-[#4D4338]">{item.label}</span>
                              </div>
                            </td>
                            {PERMISSION_ROLE_COLUMNS.map((role) => {
                              const selected = activePermissionRole === role.id;
                              const checked = localPermissions?.[role.id]?.includes(item.id) || false;
                              return (
                                <td
                                  key={`${item.id}_${role.id}`}
                                  className={`p-4 text-center transition-all ${
                                    selected ? role.activeClass : role.cellClass
                                  }`}
                                >
                                  <input
                                    type="checkbox"
                                    checked={checked}
                                    onFocus={() => setActivePermissionRole(role.id)}
                                    onChange={() => togglePermission(role.id, item.id)}
                                    aria-label={`${role.label}｜${item.label}`}
                                    title={`${role.label}｜${item.label}`}
                                    className="h-5 w-5 cursor-pointer rounded border-stone-300"
                                  />
                                </td>
                              );
                            })}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>

                <div className="sticky bottom-3 z-30 flex flex-col gap-3 rounded-2xl border border-[#E8C77A] bg-[#FFFCF7]/95 p-3.5 shadow-[0_12px_30px_rgba(90,74,54,0.12)] backdrop-blur md:flex-row md:items-center md:justify-between">
                  <div>
                    <p className={`text-xs font-black ${permissionMatrixTouched ? "text-[#B7863D]" : "text-[#7C7063]"}`}>
                      {permissionMatrixTouched ? "有尚未儲存的權限變更" : "目前沒有尚未儲存的權限變更"}
                    </p>
                    <p className="mt-1 text-[10px] font-bold text-[#A69C91]">
                      儲存前請確認「目前編輯職務」與高亮欄位是否正確。
                    </p>
                  </div>
                  <AsyncActionButton
                    onClick={handleSavePermissions}
                    className="w-full rounded-xl border border-[#E8C77A] bg-gradient-to-r from-[#FFF7DF] via-[#F7E8C6] to-[#EACB86] px-8 py-3 font-bold text-[#5A4225] shadow-lg transition-all hover:brightness-[1.02] active:scale-95 md:w-auto"
                   loadingText="儲存中…">
                    儲存模組權限
                  </AsyncActionButton>
                </div>
              </div>
            </Card>

            <Card title="活動銷售權限設定">
              <div className="space-y-4">
                <div className="rounded-2xl border border-[#F3DFB8] bg-[#FFF9EF] p-4">
                  <p className="text-sm font-black text-[#5A4225]">依職務勾選可使用的活動功能。</p>
                  <p className="mt-1 text-xs font-bold text-[#7C7063]">要在選單顯示活動方案，請先在上方「模組權限」勾選該職務的「活動方案」並儲存；這裡設定進入後的活動操作範圍。</p>
                  {PERMISSION_ROLE_COLUMNS.filter((role) => normalizeActivitySalesActionsByRole(localPermissions?.activitySalesActionsByRole)[role.id].includes("view") && !(permissions?.[role.id] || []).includes("activity-plans")).map((role) => <p key={role.id} className="mt-1 text-xs font-bold text-amber-700">{role.label}已勾選活動查看，但尚未開啟活動方案頁面。</p>)}
                  <p className="mt-1 text-xs font-bold text-[#7C7063]">「高階主管」欄位直接控制所有高階主管的活動操作；不再有第二層主管細分權限。</p>
                </div>
                <div className="overflow-auto rounded-2xl border border-[#EFE7DA] bg-white shadow-inner">
                  <div className="min-w-[760px]">
                    <p className="border-b border-[#EFE7DA] bg-[#FFFCF7] px-4 py-3 text-sm font-black text-[#5A4225]">活動功能權限</p>
                    <table className="w-full text-left text-sm border-separate border-spacing-0">
                      <thead><tr><th className="sticky left-0 top-0 z-30 border-b border-r border-[#E8DDCC] bg-[#FFFCF7] p-3 font-black text-[#7C7063]">操作</th>{ACTIVITY_SALES_ROLE_COLUMNS.map((role) => <th key={role.id} className="sticky top-0 z-20 border-b border-[#E8DDCC] bg-[#FFF7DF] p-3 text-center font-black text-[#5A4225]">{role.label}</th>)}</tr></thead>
                      <tbody className="divide-y divide-stone-100">
                        {ACTIVITY_SALES_ACTIONS.map((action) => <tr key={action.id}><td className="sticky left-0 z-10 border-r border-[#EFE7DA] bg-[#FFFCF7] p-3 font-bold text-[#4D4338]">{action.label}</td>{ACTIVITY_SALES_ROLE_COLUMNS.map((role) => {
                          const checked = normalizeActivitySalesActionsByRole(localPermissions?.activitySalesActionsByRole)[role.id].includes(action.id);
                          return <td key={`${action.id}_${role.id}`} className="p-3 text-center"><input type="checkbox" checked={checked} disabled={!activitySalesDraftScopeKey} onChange={() => toggleActivitySalesAction(role.id, action.id)} aria-label={`${role.label}｜${action.label}`} className="h-5 w-5 cursor-pointer rounded border-stone-300 disabled:cursor-not-allowed disabled:opacity-40" /></td>;
                        })}</tr>)}
                      </tbody>
                    </table>
                  </div>
                </div>
                <div className="flex flex-col gap-3 rounded-2xl border border-[#E8C77A] bg-[#FFFCF7] p-4 md:flex-row md:items-center md:justify-between">
                  <div><p className={`text-xs font-black ${activitySalesPermissionMatrixTouched ? "text-[#B7863D]" : "text-[#7C7063]"}`}>{activitySalesPermissionMatrixTouched ? "有尚未儲存的權限變更" : "目前沒有尚未儲存的權限變更"}</p><p className="mt-1 text-[10px] font-bold text-[#A69C91]">每個品牌獨立保存職務的活動操作範圍。</p></div>
                  <AsyncActionButton type="button" onClick={handleSaveActivitySalesPermissions} disabled={!activitySalesPermissionMatrixTouched} className="w-full rounded-xl border border-[#E8C77A] bg-gradient-to-r from-[#FFF7DF] via-[#F7E8C6] to-[#EACB86] px-6 py-3 text-sm font-black text-[#5A4225] shadow-sm disabled:opacity-45 md:w-auto" loadingText="儲存中…"><Save size={16} /> 儲存權限設定</AsyncActionButton>
                </div>
              </div>
            </Card>

            <Card title="資安與閒置登入控管">
              <div className="space-y-6">
                {/* 新裝置登入保護：前端用語刻意保持生活化，避免工程術語。 */}
                <div className="rounded-[1.5rem] border border-sky-100 bg-gradient-to-br from-sky-50/70 via-white to-[#FFF9EF] shadow-sm overflow-hidden">
                  <div className="p-5 border-b border-sky-100/70 flex flex-col lg:flex-row lg:items-start lg:justify-between gap-4">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 text-sky-800 font-black">
                        <Shield size={18} /> 新裝置登入保護
                      </div>
                      <p className="text-xs text-sky-800/70 font-bold mt-1 leading-relaxed max-w-2xl">
                        當同一個帳號從新的手機或電腦登入時，可先提醒、觀察，或要求完成確認後才進入系統。已經信任的常用裝置不受影響。
                      </p>
                    </div>
                    <div className="rounded-full border border-sky-100 bg-white/80 px-3 py-1.5 text-[11px] font-black text-sky-700 whitespace-nowrap">
                      建議先「先觀察」再正式啟用
                    </div>
                  </div>

                  <div className="p-5 space-y-5">
                    <div>
                      <label className="block text-xs font-black text-[#A69C91] mb-2 tracking-wider">新裝置出現時怎麼處理</label>
                      <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                        {[
                          { value: "off", title: "維持目前方式", desc: "先不啟用新的確認流程。" },
                          { value: "monitor", title: "先觀察", desc: "會提醒並建立待確認紀錄，但暫時不阻擋登入。" },
                          { value: "enforce", title: "正式啟用", desc: "新裝置要完成確認後，才能進入系統。" },
                        ].map((option) => {
                          const selected = (localSecurityConfig.deviceApprovalMode || "off") === option.value;
                          return (
                            <button
                              key={option.value}
                              type="button"
                              onClick={() => setLocalSecurityConfig({ ...localSecurityConfig, deviceApprovalMode: option.value })}
                              className={`text-left rounded-2xl border-2 p-4 transition-all ${selected ? "border-sky-300 bg-sky-50 shadow-sm" : "border-[#EFE7DA] bg-white hover:border-sky-100"}`}
                            >
                              <div className={`text-sm font-black ${selected ? "text-sky-800" : "text-[#5A5047]"}`}>{option.title}</div>
                              <div className="mt-1 text-xs font-bold leading-5 text-[#9A8E82]">{option.desc}</div>
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    <div>
                      <label className="block text-xs font-black text-[#A69C91] mb-2 tracking-wider">套用對象</label>
                      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5">
                        {APPLICATION_ROLE_METADATA.map((role) => {
                          const checked = (localSecurityConfig.deviceApprovalRoles || ["director", "trainer", "manager", "store", "therapist"]).includes(role.id);
                          return (
                            <label key={role.id} className={`flex items-center gap-2.5 rounded-xl border-2 px-3 py-3 cursor-pointer ${checked ? "border-sky-200 bg-sky-50/70" : "border-[#EFE7DA] bg-white"}`}>
                              <input
                                type="checkbox"
                                checked={checked}
                                onChange={(event) => {
                                  const current = localSecurityConfig.deviceApprovalRoles || ["director", "trainer", "manager", "store", "therapist"];
                                  const next = event.target.checked ? [...new Set([...current, role.id])] : current.filter((item) => item !== role.id);
                                  setLocalSecurityConfig({ ...localSecurityConfig, deviceApprovalRoles: next });
                                }}
                                className="w-5 h-5 rounded border-stone-300 text-sky-600 focus:ring-sky-200"
                              />
                              <span className="text-sm font-black text-[#5A5047]">{role.label}</span>
                            </label>
                          );
                        })}
                      </div>
                    </div>

                    <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                      <div className="rounded-2xl border border-[#EFE7DA] bg-white p-4">
                        <label className="block text-xs font-black text-[#A69C91] mb-2">新裝置確認保留時間</label>
                        <div className="relative max-w-xs">
                          <input
                            type="number"
                            min="5"
                            max="60"
                            step="5"
                            value={localSecurityConfig.deviceApprovalExpiryMinutes ?? 15}
                            onChange={(event) => setLocalSecurityConfig({ ...localSecurityConfig, deviceApprovalExpiryMinutes: event.target.value })}
                            className="w-full pr-16 pl-4 py-3 border-2 border-[#EFE7DA] rounded-xl outline-none focus:border-sky-300 focus:ring-4 focus:ring-sky-50 font-black text-[#2F2923] bg-[#FFFCF7]"
                          />
                          <span className="absolute right-4 top-1/2 -translate-y-1/2 text-xs font-black text-[#A69C91]">分鐘</span>
                        </div>
                        <p className="mt-2 text-xs font-bold leading-5 text-[#A69C91]">建議 15 分鐘。時間過後需重新登入申請。</p>
                      </div>

                      <div className="rounded-2xl border border-[#EFE7DA] bg-white p-4">
                        <div className="flex items-start justify-between gap-4">
                          <div>
                            <div className="text-sm font-black text-[#5A5047]">本人可用舊裝置完成確認</div>
                            <p className="mt-1 text-xs font-bold leading-5 text-[#A69C91]">使用原本已信任的手機或電腦，輸入新裝置上的 6 位確認碼即可。</p>
                          </div>
                          <button
                            type="button"
                            onClick={() => setLocalSecurityConfig({ ...localSecurityConfig, allowTrustedDeviceSelfApproval: localSecurityConfig.allowTrustedDeviceSelfApproval === false })}
                            className={`w-14 h-8 rounded-full p-1 transition-all shrink-0 ${localSecurityConfig.allowTrustedDeviceSelfApproval !== false ? "bg-sky-500" : "bg-stone-200"}`}
                          >
                            <span className={`block w-6 h-6 rounded-full bg-white shadow-md transition-transform ${localSecurityConfig.allowTrustedDeviceSelfApproval !== false ? "translate-x-6" : "translate-x-0"}`} />
                          </button>
                        </div>
                      </div>
                    </div>

                    <div className="rounded-2xl border border-amber-100 bg-amber-50/60 p-4 text-xs font-bold leading-6 text-amber-800">
                      建議流程：先選「先觀察」使用 1～2 天，確認新裝置提醒與人員使用習慣正常後，再切換成「正式啟用」。這樣可以避免正常同仁因換手機或瀏覽器資料重設而突然無法登入。
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-1 xl:grid-cols-2 gap-5">
                  {/* 閒置省流量待機 */}
                  <div className="bg-[#FFFCF7] rounded-[1.5rem] border border-emerald-100 shadow-sm overflow-hidden">
                    <div className="p-5 border-b border-emerald-100/70 bg-emerald-50/40 flex items-start justify-between gap-4">
                      <div>
                        <div className="flex items-center gap-2 text-emerald-700 font-black">
                          <Activity size={18} /> 閒置省流量待機
                        </div>
                        <p className="text-xs text-emerald-700/70 font-bold mt-1 leading-relaxed">
                          使用者離開但未登出時，暫停較耗流量的即時資料更新，回來操作後自動恢復。
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => setLocalSecurityConfig({
                          ...localSecurityConfig,
                          lowPowerEnabled: !localSecurityConfig.lowPowerEnabled,
                        })}
                        className={`w-14 h-8 rounded-full p-1 transition-all shrink-0 ${localSecurityConfig.lowPowerEnabled ? 'bg-emerald-500' : 'bg-stone-200'}`}
                      >
                        <span className={`block w-6 h-6 rounded-full bg-[#FFFCF7] shadow-md transition-transform ${localSecurityConfig.lowPowerEnabled ? 'translate-x-6' : 'translate-x-0'}`} />
                      </button>
                    </div>

                    <div className="p-5 space-y-4">
                      <div>
                        <label className="block text-xs font-black text-[#A69C91] mb-2 tracking-wider">
                          閒置幾分鐘後進入省流量
                        </label>
                        <div className="relative max-w-xs">
                          <input
                            type="number"
                            min="1"
                            step="1"
                            value={localSecurityConfig.lowPowerIdleMinutes ?? 30}
                            onChange={(e) => setLocalSecurityConfig({
                              ...localSecurityConfig,
                              lowPowerIdleMinutes: e.target.value,
                            })}
                            className="w-full pr-16 pl-4 py-3 border-2 border-[#EFE7DA] rounded-xl outline-none focus:border-emerald-300 focus:ring-4 focus:ring-emerald-50 font-black text-[#2F2923] bg-[#FFFCF7] transition-all"
                          />
                          <span className="absolute right-4 top-1/2 -translate-y-1/2 text-xs font-black text-[#A69C91]">分鐘</span>
                        </div>
                      </div>

                      <div className="rounded-2xl bg-[#FAF7F1] border border-[#EFE7DA] p-4 text-xs text-[#7C7063] font-bold leading-relaxed">
                        省流量待機只暫停高讀取來源，例如當月店日報、管理師日報與年度彙總監聽；不會登出、不會清除表單。
                      </div>
                    </div>
                  </div>

                  {/* 閒置自動登出 */}
                  <div className="bg-[#FFFCF7] rounded-[1.5rem] border border-[#F3DFB8] shadow-sm overflow-hidden">
                    <div className="p-5 border-b border-[#F3DFB8]/70 bg-[#FFF7DF]/40 flex items-start justify-between gap-4">
                      <div>
                        <div className="flex items-center gap-2 text-[#8A632E] font-black">
                          <Clock size={18} /> 閒置自動登出
                        </div>
                        <p className="text-xs text-[#8A632E]/70 font-bold mt-1 leading-relaxed">
                          長時間無操作時啟動登出倒數，作為營業資料與帳號安全的最後防線。
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => setLocalSecurityConfig({
                          ...localSecurityConfig,
                          autoLogoutEnabled: !localSecurityConfig.autoLogoutEnabled,
                          enabled: !localSecurityConfig.autoLogoutEnabled,
                        })}
                        className={`w-14 h-8 rounded-full p-1 transition-all shrink-0 ${localSecurityConfig.autoLogoutEnabled ? 'bg-[#B7863D]' : 'bg-stone-200'}`}
                      >
                        <span className={`block w-6 h-6 rounded-full bg-[#FFFCF7] shadow-md transition-transform ${localSecurityConfig.autoLogoutEnabled ? 'translate-x-6' : 'translate-x-0'}`} />
                      </button>
                    </div>

                    <div className="p-5 grid grid-cols-1 md:grid-cols-2 gap-4">
                      <div>
                        <label className="block text-xs font-black text-[#A69C91] mb-2 tracking-wider">
                          閒置幾分鐘後自動登出
                        </label>
                        <div className="relative">
                          <input
                            type="number"
                            min="1"
                            step="1"
                            value={localSecurityConfig.autoLogoutMinutes ?? localSecurityConfig.timeoutMinutes ?? 240}
                            onChange={(e) => setLocalSecurityConfig({
                              ...localSecurityConfig,
                              autoLogoutMinutes: e.target.value,
                              timeoutMinutes: e.target.value,
                            })}
                            className="w-full pr-16 pl-4 py-3 border-2 border-[#EFE7DA] rounded-xl outline-none focus:border-amber-300 focus:ring-4 focus:ring-[#FFF7DF] font-black text-[#2F2923] bg-[#FFFCF7] transition-all"
                          />
                          <span className="absolute right-4 top-1/2 -translate-y-1/2 text-xs font-black text-[#A69C91]">分鐘</span>
                        </div>
                      </div>

                      <div>
                        <label className="block text-xs font-black text-[#A69C91] mb-2 tracking-wider">
                          登出前倒數提醒
                        </label>
                        <div className="relative">
                          <input
                            type="number"
                            min="5"
                            step="5"
                            value={localSecurityConfig.logoutWarningSeconds ?? localSecurityConfig.warningSeconds ?? 60}
                            onChange={(e) => setLocalSecurityConfig({
                              ...localSecurityConfig,
                              logoutWarningSeconds: e.target.value,
                              warningSeconds: e.target.value,
                            })}
                            className="w-full pr-12 pl-4 py-3 border-2 border-[#EFE7DA] rounded-xl outline-none focus:border-amber-300 focus:ring-4 focus:ring-[#FFF7DF] font-black text-[#2F2923] bg-[#FFFCF7] transition-all"
                          />
                          <span className="absolute right-4 top-1/2 -translate-y-1/2 text-xs font-black text-[#A69C91]">秒</span>
                        </div>
                      </div>
                    </div>
                  </div>
                </div>

                <div className="rounded-2xl border border-[#EFE7DA] bg-[#FAF7F1]/50 p-5">
                  <label className="block text-sm font-bold text-[#7C7063] mb-3 flex items-center gap-2">
                    <Shield size={16}/> 豁免自動登出的職務
                    <span className="text-xs font-normal text-[#A69C91] ml-2">只豁免自動登出，不豁免省流量待機</span>
                  </label>
                  <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-5 gap-3">
                    <label className="flex items-center gap-3 p-3 border-2 border-[#F3DFB8] rounded-xl bg-[#FFF7DF] text-[#8A632E] cursor-not-allowed opacity-80">
                      <input type="checkbox" checked disabled className="w-5 h-5 rounded text-[#B7863D]" />
                      <span className="font-bold">{getRoleLabel("director")} <br/><span className="text-[10px] font-normal opacity-80">系統預設豁免登出</span></span>
                    </label>

                    {APPLICATION_ROLE_METADATA.filter((role) => role.id !== "director").map(role => (
                      <label key={role.id} className={`flex items-center gap-3 p-3 border-2 rounded-xl cursor-pointer transition-all ${localSecurityConfig.exemptRoles?.includes(role.id) ? 'border-[#D6A84F] bg-[#FFF7DF]/30' : 'border-[#EFE7DA] bg-[#FFFCF7] hover:border-[#E8DDCC]'}`}>
                        <input type="checkbox"
                          checked={localSecurityConfig.exemptRoles?.includes(role.id)}
                          onChange={(e) => {
                            const checked = e.target.checked;
                            let newRoles = [...(localSecurityConfig.exemptRoles || ["director", "master"])];
                            if(checked && !newRoles.includes(role.id)) newRoles.push(role.id);
                            if(!checked) newRoles = newRoles.filter(r => r !== role.id);
                            setLocalSecurityConfig({...localSecurityConfig, exemptRoles: newRoles});
                          }}
                          className="w-5 h-5 rounded border-stone-300 text-[#B7863D] focus:ring-[#FFF7DF]0"
                        />
                        <span className={`font-bold ${localSecurityConfig.exemptRoles?.includes(role.id) ? 'text-[#8A632E]' : 'text-[#675B4E]'}`}>{role.label}</span>
                      </label>
                    ))}
                  </div>
                </div>

                <div className="rounded-2xl bg-[#FFF7DF]/70 border border-[#F3DFB8] p-4 text-xs text-[#8A632E] font-bold leading-relaxed">
                  省流量與自動登出可分別設定。若某職務豁免自動登出，仍會依省流量時間進入待機；因此省流時間可以大於或小於自動登出時間。建議可依角色管理策略設定，例如一般人員較快登出，高階主管保留登入但進入省流。
                </div>

                <div className="flex justify-end pt-4 border-t border-[#EFE7DA]">
                  <AsyncActionButton onClick={handleSaveSecurityConfig} className="w-full md:w-auto bg-gradient-to-r from-[#FFF7DF] via-[#F7E8C6] to-[#EACB86] text-[#5A4225] border border-[#E8C77A] px-8 py-3 rounded-xl font-bold hover:brightness-[1.02] shadow-lg active:scale-95 transition-all flex items-center gap-2 justify-center" loadingText="儲存中…">
                    <Save size={18} /> 儲存資安與省流量設定
                  </AsyncActionButton>
                </div>
              </div>
            </Card>
          </div>
        )}
        

        {activeTab === "feature-flags" && (
          <Card title="品牌功能開關">
            <div className="space-y-5 w-full max-w-3xl">
              <div className="rounded-2xl border border-[#EFE7DA] bg-[#FFFCF7] p-5">
                <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 text-[#4D4338] font-black">
                      <CheckSquare size={18} className="text-[#B7863D]" />
                      管理師模組
                    </div>
                    <p className="mt-2 text-sm font-bold leading-6 text-[#A69C91]">
                      關閉後，該品牌會暫時隱藏管理師日報、管理師目標、人員績效等分頁，並停止不必要的管理師資料讀取。未來需要時可立即重新開啟。
                    </p>
                    <p className="mt-2 text-xs font-black text-[#B7863D]">
                      目前品牌：{currentBrand?.label || currentBrand?.name || brandLabel}
                    </p>
                  </div>

                  <button
                    type="button"
                    onClick={() => setLocalFeatureFlags((prev) => ({
                      ...prev,
                      therapistModuleEnabled: !(prev.therapistModuleEnabled !== false),
                    }))}
                    className={`shrink-0 w-20 h-10 rounded-full p-1 transition-all ${localFeatureFlags.therapistModuleEnabled !== false ? 'bg-emerald-500' : 'bg-stone-300'}`}
                    title={localFeatureFlags.therapistModuleEnabled !== false ? "目前開啟" : "目前關閉"}
                  >
                    <span className={`block w-8 h-8 rounded-full bg-white shadow-md transition-transform ${localFeatureFlags.therapistModuleEnabled !== false ? 'translate-x-10' : 'translate-x-0'}`} />
                  </button>
                </div>

                <div className={`mt-4 rounded-2xl border px-4 py-3 text-sm font-black ${localFeatureFlags.therapistModuleEnabled !== false ? "border-emerald-100 bg-emerald-50 text-emerald-700" : "border-rose-100 bg-rose-50 text-rose-700"}`}>
                  {localFeatureFlags.therapistModuleEnabled !== false
                    ? "目前狀態：管理師模組已開啟。"
                    : "目前狀態：管理師模組已關閉，前台將只顯示門市營運相關功能。"}
                </div>
              </div>

              <div className="rounded-2xl border border-emerald-100 bg-emerald-50/60 p-5">
                <div className="flex items-start gap-3">
                  <div className="mt-0.5 rounded-xl bg-white p-2 text-emerald-600">
                    <Calendar size={18} />
                  </div>
                  <div className="min-w-0">
                    <h3 className="font-black text-emerald-800">年度平均樣本由門市營運期間自動判定</h3>
                    <p className="mt-1 text-sm font-bold leading-6 text-emerald-700/80">
                      年度平均現在只採用門市營運期間設定完整、回報完整且營運指標有效的月份。開店／永久結束的不完整月份會自動排除；完整回報的真實 0 仍會納入平均。
                    </p>
                    <p className="mt-2 text-xs font-bold leading-5 text-emerald-700/70">
                      舊版「年度平均起算月份／例外門市」設定已停止影響年度平均；既有相容欄位暫時保留，不會在這裡覆寫或刪除。
                    </p>
                  </div>
                </div>
              </div>

              <div className="rounded-2xl bg-[#FFF7DF]/70 border border-[#F3DFB8] p-4 text-xs text-[#8A632E] font-bold leading-relaxed">
                這是品牌層級設定，只會影響目前選擇的品牌，不會影響其他品牌。設定儲存後會立即重新抓取全域設定。
              </div>

              <div className="flex justify-end">
                <AsyncActionButton
                  onClick={handleSaveFeatureFlags}
                  className="w-full md:w-auto bg-gradient-to-r from-[#FFF7DF] via-[#F7E8C6] to-[#EACB86] text-[#5A4225] border border-[#E8C77A] px-8 py-3 rounded-xl font-bold hover:brightness-[1.02] shadow-lg active:scale-95 transition-all flex items-center gap-2 justify-center"
                 loadingText="儲存中…">
                  <Save size={18} /> 儲存品牌功能設定
                </AsyncActionButton>
              </div>
            </div>
          </Card>
        )}

        {activeTab === "director-account" && (
          <Card title="高階主管帳號管理">
            {!directorManagementUnlocked ? (
              <div className="mx-auto w-full max-w-xl py-6">
                <div className="rounded-[1.75rem] border border-[#E8DDD0] bg-gradient-to-br from-[#FFF9EC] via-white to-[#FFF4DC] p-6 shadow-sm">
                  <div className="flex items-start gap-4">
                    <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl border border-[#F3DFB8] bg-white text-[#B7863D] shadow-sm">
                      <Key size={21} />
                    </div>
                    <div className="min-w-0">
                      <div className="text-lg font-black text-[#4D4338]">請先輸入最高管理金鑰</div>
                      <p className="mt-1 text-xs font-bold leading-5 text-[#8A7D70]">此區可以新增、停用、刪除高階主管及重設登入密碼。為避免誤操作，進入前必須再次驗證目前品牌的最高管理金鑰。</p>
                    </div>
                  </div>

                  <div className={`mt-5 rounded-xl border px-3 py-2.5 text-xs font-black ${currentDeviceTrust?.status === "trusted" ? "border-emerald-100 bg-emerald-50 text-emerald-700" : "border-rose-100 bg-rose-50 text-rose-700"}`}>
                    {currentDeviceTrust?.status === "trusted" ? "🛡 目前裝置已信任" : "⚠ 請改用已信任裝置後再進入"}
                  </div>

                  <label className="mt-5 block">
                    <span className="mb-2 block text-xs font-black text-[#7C7063]">最高管理金鑰</span>
                    <input
                      autoFocus
                      type="password"
                      value={directorManagementKeyInput}
                      onChange={(event) => setDirectorManagementKeyInput(event.target.value)}
                      onKeyDown={(event) => {
                        if (event.key === "Enter" && !directorManagementGateBusy) handleUnlockDirectorManagement();
                      }}
                      placeholder="輸入目前品牌的最高管理金鑰"
                      autoComplete="off"
                      className="w-full rounded-xl border-2 border-[#E8DDD0] bg-white px-4 py-3 text-sm font-bold text-[#4D4338] outline-none focus:border-amber-300 focus:ring-4 focus:ring-amber-50"
                    />
                    <span className="mt-2 block text-[10px] font-bold leading-5 text-[#A69C91]">金鑰只會用於本次頁面驗證與後續高階主管操作，不會寫入瀏覽器儲存空間，也不會顯示目前設定值。</span>
                  </label>

                  <button
                    type="button"
                    onClick={handleUnlockDirectorManagement}
                    disabled={!directorManagementKeyInput || directorManagementGateBusy || currentDeviceTrust?.status !== "trusted"}
                    className="mt-5 inline-flex w-full items-center justify-center gap-2 rounded-xl border border-[#E8C77A] bg-gradient-to-r from-[#FFF7DF] via-[#F7E8C6] to-[#EACB86] px-5 py-3 text-sm font-black text-[#5A4225] disabled:opacity-45"
                  >
                    {directorManagementGateBusy ? <Clock size={17} /> : <Shield size={17} />}
                    {directorManagementGateBusy ? "驗證中…" : "驗證並進入"}
                  </button>
                </div>
              </div>
            ) : (
            <div className="w-full space-y-6 min-w-0">
              <div className="rounded-2xl border border-[#F3DFB8] bg-[#FFF9EF] p-5">
                <div className="flex items-start gap-3">
                  <div className="mt-0.5 rounded-xl border border-[#F3DFB8] bg-white p-2 text-[#B7863D]"><Shield size={18} /></div>
                  <div>
                    <p className="font-black text-[#5A4225]">高階主管帳號改到登入後管理</p>
                    <p className="mt-1 text-xs font-bold leading-5 text-[#8A7D70]">登入頁只負責登入。新增、權限調整、停用、密碼重設與刪除都在這裡處理；系統不會顯示任何人的正式登入密碼。</p>
                  </div>
                </div>
              </div>

              <div className="rounded-2xl border border-[#DDE8E0] bg-[#F6FBF7] p-5">
                <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
                  <div className="flex items-start gap-3">
                    <div className="mt-0.5 rounded-xl border border-emerald-100 bg-white p-2 text-emerald-600"><Shield size={18} /></div>
                    <div>
                      <p className="font-black text-[#3F5145]">最高管理金鑰已驗證</p>
                      <p className="mt-1 text-xs font-bold leading-5 text-[#7C8A80]">離開此頁籤、切換品牌或重新整理後會立即重新鎖定。高階主管的每一項修改仍會由後端再次核對同一把金鑰。</p>
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => setShowMasterManagementKeyChange((previous) => !previous)}
                      disabled={currentUser?.isMasterLogin === true}
                      className="rounded-xl border border-[#D8C7A8] bg-white px-4 py-2.5 text-xs font-black text-[#765A31] disabled:cursor-not-allowed disabled:opacity-45"
                      title={currentUser?.isMasterLogin === true ? "請使用自己的最高管理者帳號密碼登入後再變更金鑰" : "變更目前品牌的最高管理金鑰"}
                    >
                      <Key size={14} className="mr-1 inline" />變更最高管理金鑰
                    </button>
                    <button
                      type="button"
                      onClick={lockDirectorManagement}
                      className="rounded-xl border border-[#E8DDD0] bg-white px-4 py-2.5 text-xs font-black text-[#7C7063]"
                    >
                      <Lock size={14} className="mr-1 inline" />重新鎖定
                    </button>
                  </div>
                </div>

                {currentUser?.isMasterLogin === true && (
                  <div className="mt-4 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2.5 text-xs font-bold leading-5 text-amber-700">
                    本次是使用最高管理金鑰登入。為避免變更後讓目前管理工作階段立即失效，請先使用自己的最高管理者帳號密碼重新登入，再執行金鑰變更。
                  </div>
                )}

                {showMasterManagementKeyChange && currentUser?.isMasterLogin !== true && (
                  <div className="mt-5 rounded-2xl border border-[#E8DDD0] bg-white p-5">
                    <div className="text-sm font-black text-[#4D4338]">變更最高管理金鑰</div>
                    <p className="mt-1 text-xs font-bold leading-5 text-[#8A7D70]">變更後舊金鑰會立即失效，也會同步影響所有使用最高管理金鑰的緊急／最高權限驗證。系統不提供查看目前金鑰。</p>
                    <div className="mt-4 grid grid-cols-1 gap-4 lg:grid-cols-3">
                      <label className="block">
                        <span className="mb-2 block text-xs font-black text-[#7C7063]">目前最高管理金鑰</span>
                        <input
                          type="password"
                          value={currentMasterManagementKey}
                          onChange={(event) => setCurrentMasterManagementKey(event.target.value)}
                          autoComplete="off"
                          className="w-full rounded-xl border-2 border-[#EFE7DA] px-4 py-3 text-sm font-bold outline-none focus:border-[#D6A84F]"
                        />
                      </label>
                      <label className="block">
                        <span className="mb-2 block text-xs font-black text-[#7C7063]">新的最高管理金鑰</span>
                        <input
                          type="password"
                          value={newMasterManagementKey}
                          onChange={(event) => setNewMasterManagementKey(event.target.value)}
                          autoComplete="new-password"
                          placeholder="至少 6 碼"
                          className="w-full rounded-xl border-2 border-[#EFE7DA] px-4 py-3 text-sm font-bold outline-none focus:border-[#D6A84F]"
                        />
                      </label>
                      <label className="block">
                        <span className="mb-2 block text-xs font-black text-[#7C7063]">再次輸入新金鑰</span>
                        <input
                          type="password"
                          value={confirmMasterManagementKey}
                          onChange={(event) => setConfirmMasterManagementKey(event.target.value)}
                          autoComplete="new-password"
                          className="w-full rounded-xl border-2 border-[#EFE7DA] px-4 py-3 text-sm font-bold outline-none focus:border-[#D6A84F]"
                        />
                      </label>
                    </div>
                    <div className="mt-4 flex flex-col gap-2 sm:flex-row sm:justify-end">
                      <button
                        type="button"
                        onClick={() => {
                          setShowMasterManagementKeyChange(false);
                          setCurrentMasterManagementKey("");
                          setNewMasterManagementKey("");
                          setConfirmMasterManagementKey("");
                        }}
                        disabled={directorManagementGateBusy}
                        className="rounded-xl border border-[#E8DDD0] bg-white px-4 py-2.5 text-xs font-black text-[#7C7063] disabled:opacity-40"
                      >
                        取消
                      </button>
                      <button
                        type="button"
                        onClick={handleChangeMasterManagementKey}
                        disabled={directorManagementGateBusy || !currentMasterManagementKey || !newMasterManagementKey || !confirmMasterManagementKey}
                        className="rounded-xl border border-[#E8C77A] bg-gradient-to-r from-[#FFF7DF] to-[#EFD399] px-5 py-2.5 text-xs font-black text-[#5A4225] disabled:opacity-45"
                      >
                        {directorManagementGateBusy ? "驗證並更新中…" : "確認變更最高管理金鑰"}
                      </button>
                    </div>
                  </div>
                )}
              </div>


              <div className="rounded-2xl border border-[#E5DDD2] bg-white p-5 shadow-sm">
                <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="text-base font-black text-[#3F3A35]">高階主管頁面權限</p>
                      <span className="rounded-full border border-[#E8C77A] bg-[#FFF8E7] px-2.5 py-1 text-[10px] font-black text-[#8A632E]">
                        目前品牌：{brandLabel}
                      </span>
                      {isLocalDirectorPermissionTrial && (
                        <span className="rounded-full border border-sky-200 bg-sky-50 px-2.5 py-1 text-[10px] font-black text-sky-700">
                          本機試跑・不寫正式資料
                        </span>
                      )}
                    </div>
                    <p className="mt-2 max-w-4xl text-xs font-bold leading-5 text-[#8A7D70]">
                      調整「營運管理、財務管理、僅查看」可以進入哪些系統頁面。最高管理者固定保留全部頁面；
                      「營運總覽」固定保留作為登入首頁，「系統設定」固定只允許最高管理者。
                    </p>
                    <p className="mt-1 text-[11px] font-bold leading-5 text-[#A69C91]">
                      此設定是頁面進入權限，不會把頁面內既有操作自動改成唯讀。其他已在線使用者會在下次重新整理、重新登入或切換品牌後取得新設定。
                    </p>
                  </div>
                  <div className="shrink-0 rounded-xl border border-[#EFE7DA] bg-[#FAF7F1] px-3 py-2 text-[11px] font-black text-[#7C7063]">
                    revision {Math.max(0, Number(localPermissions?.revision || 0))}
                  </div>
                </div>

                <div className="mt-5 max-h-[62vh] overflow-auto rounded-2xl border border-[#EFE7DA] bg-[#FFFCF7]">
                  <div className="min-w-[820px]">
                    <table className="w-full border-separate border-spacing-0 text-left text-sm">
                      <thead>
                        <tr>
                          <th className="sticky left-0 top-0 z-40 border-b border-r border-[#E8DDCC] bg-[#FFFCF7] p-4 font-black text-[#7C7063]">
                            系統頁面
                          </th>
                          {DIRECTOR_PERMISSION_LEVEL_OPTIONS.map((level) => {
                            const selected = activeDirectorPermissionLevel === level.id;
                            return (
                              <th
                                key={level.id}
                                className={`sticky top-0 z-30 border-b border-[#E8DDCC] p-0 text-center ${
                                  selected ? "bg-[#FFF2D1]" : level.id === "super_admin" ? "bg-emerald-50" : "bg-white"
                                }`}
                              >
                                <button
                                  type="button"
                                  onClick={() => setActiveDirectorPermissionLevel(level.id)}
                                  className="w-full px-4 py-4"
                                >
                                  <span className="block font-black text-[#4D4338]">{level.label}</span>
                                  <span className={`mt-1 block text-[10px] font-black ${selected ? "text-[#B7863D]" : "text-[#A69C91]"}`}>
                                    {level.id === "super_admin" ? "固定全開" : selected ? "目前編輯" : "點此聚焦"}
                                  </span>
                                </button>
                              </th>
                            );
                          })}
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-stone-100">
                        {ALL_MENU_ITEMS.map((item) => (
                          <tr key={`director_${item.id}`}>
                            <td className="sticky left-0 z-20 border-r border-[#EFE7DA] bg-[#FFFCF7]/95 p-4">
                              <div className="flex items-center gap-3">
                                <div className="rounded-lg bg-[#F3EEE6] p-2 text-[#7C7063]"><item.icon size={18} /></div>
                                <div>
                                  <span className="whitespace-nowrap font-bold text-[#4D4338]">{item.label}</span>
                                  {directorRequiredViewIds.has(item.id) && (
                                    <span className="ml-2 rounded-full bg-sky-50 px-2 py-0.5 text-[9px] font-black text-sky-700">登入首頁</span>
                                  )}
                                  {directorSuperAdminOnlyViewIds.has(item.id) && (
                                    <span className="ml-2 rounded-full bg-amber-50 px-2 py-0.5 text-[9px] font-black text-amber-700">最高管理限定</span>
                                  )}
                                </div>
                              </div>
                            </td>
                            {DIRECTOR_PERMISSION_LEVEL_OPTIONS.map((level) => {
                              const isSuperAdmin = level.id === "super_admin";
                              const isRequired = directorRequiredViewIds.has(item.id);
                              const isSuperAdminOnly = directorSuperAdminOnlyViewIds.has(item.id);
                              const checked = isSuperAdmin
                                ? true
                                : isSuperAdminOnly
                                  ? false
                                  : isRequired || Boolean(effectiveDirectorLevelPermissions?.[level.id]?.includes(item.id));
                              const disabled = isSuperAdmin || isRequired || isSuperAdminOnly;
                              const selected = activeDirectorPermissionLevel === level.id;

                              return (
                                <td
                                  key={`director_${item.id}_${level.id}`}
                                  className={`p-4 text-center transition-all ${selected ? "bg-[#FFF7DF]/70" : isSuperAdmin ? "bg-emerald-50/40" : "bg-white"}`}
                                >
                                  <input
                                    type="checkbox"
                                    checked={checked}
                                    disabled={disabled}
                                    onFocus={() => setActiveDirectorPermissionLevel(level.id)}
                                    onChange={() => toggleDirectorLevelPermission(level.id, item.id)}
                                    aria-label={`${level.label}｜${item.label}`}
                                    title={
                                      isSuperAdmin
                                        ? "最高管理者固定可使用全部頁面"
                                        : isRequired
                                          ? "營運總覽固定保留"
                                          : isSuperAdminOnly
                                            ? "此頁固定只允許最高管理者"
                                            : `${level.label}｜${item.label}`
                                    }
                                    className="h-5 w-5 cursor-pointer rounded border-stone-300 disabled:cursor-not-allowed disabled:opacity-55"
                                  />
                                </td>
                              );
                            })}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>

                <div className="mt-4 flex flex-col gap-3 rounded-2xl border border-[#F3DFB8] bg-[#FFF9EF] p-4 md:flex-row md:items-center md:justify-between">
                  <div>
                    <p className={`text-xs font-black ${directorPermissionMatrixTouched ? "text-[#B7863D]" : "text-[#7C7063]"}`}>
                      {directorPermissionMatrixTouched ? "有尚未儲存的高階主管頁面權限變更" : "目前沒有尚未儲存的頁面權限變更"}
                    </p>
                    <p className="mt-1 text-[10px] font-bold text-[#A69C91]">
                      每個品牌獨立保存；儲存由最高管理者 Backend authority 與 revision OCC 再次驗證。
                    </p>
                  </div>
                  <AsyncActionButton
                    type="button"
                    onClick={handleSaveDirectorLevelPermissions}
                    disabled={!directorPermissionMatrixTouched}
                    className="w-full rounded-xl border border-[#E8C77A] bg-gradient-to-r from-[#FFF7DF] via-[#F7E8C6] to-[#EACB86] px-6 py-3 text-sm font-black text-[#5A4225] shadow-sm disabled:opacity-45 md:w-auto"
                    loadingText="儲存中…"
                  >
                    <Save size={16} />
                    {isLocalDirectorPermissionTrial ? "模擬儲存頁面權限" : "儲存高階主管頁面權限"}
                  </AsyncActionButton>
                </div>
              </div>

              <div className="rounded-2xl border border-[#EFE7DA] bg-[#FFFCF7] p-5">
                <div className="grid grid-cols-1 gap-4 lg:grid-cols-[1fr_240px_auto] lg:items-end">
                  <div>
                    <label className="mb-2 block text-xs font-black text-[#A69C91]">新增高階主管姓名</label>
                    <input
                      type="text"
                      value={newDirectorName}
                      onChange={(e) => setNewDirectorName(e.target.value)}
                      placeholder="例如：營運副總"
                      className="w-full rounded-xl border-2 border-[#EFE7DA] px-4 py-3 font-bold outline-none focus:border-[#D6A84F]"
                    />
                  </div>
                  <div>
                    <label className="mb-2 block text-xs font-black text-[#A69C91]">管理權限</label>
                    <select
                      value={newDirectorLevel}
                      onChange={(e) => setNewDirectorLevel(e.target.value)}
                      className="w-full rounded-xl border-2 border-[#EFE7DA] bg-white px-4 py-3 font-bold text-[#4D4338] outline-none focus:border-[#D6A84F]"
                    >
                      {DIRECTOR_LEVEL_OPTIONS.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}
                    </select>
                  </div>
                  <AsyncActionButton
                    type="button"
                    onClick={handleAddDirectorAccount}
                    disabled={Boolean(directorActionBusy)}
                    className="flex w-full items-center justify-center gap-2 rounded-xl border border-[#E8C77A] bg-gradient-to-r from-[#FFF7DF] via-[#F7E8C6] to-[#EACB86] px-6 py-3 font-black text-[#5A4225] shadow-sm transition-all hover:brightness-[1.02] disabled:opacity-50 lg:w-auto"
                   loadingText="新增中…">
                    <Plus size={18} /> 新增高階主管
                  </AsyncActionButton>
                </div>
                <p className="mt-3 text-xs font-bold leading-5 text-[#A69C91]">新增後由系統使用該品牌的初始密碼建立帳號；主管首次登入時會被要求建立自己的新密碼。</p>
              </div>

              <div className="space-y-3">
                {directorAccounts.length === 0 ? (
                  <div className="rounded-2xl border-2 border-dashed border-[#E8DDCC] bg-[#FAF7F1] py-12 text-center text-sm font-bold text-[#A69C91]">目前沒有可顯示的高階主管帳號</div>
                ) : directorAccounts.map((account) => {
                  const id = String(account?.id || account?.name || "");
                  const isSelf = id === currentDirectorAccountId || String(account?.name || "") === String(currentUser?.name || "");
                  const isEditing = editingDirectorId === id;
                  const isActive = account?.isActive !== false;
                  const busy = Boolean(directorActionBusy);
                  return (
                    <div key={id} className={`rounded-2xl border p-4 ${isActive ? "border-[#EFE7DA] bg-white" : "border-stone-200 bg-stone-50 opacity-75"}`}>
                      <div className="flex flex-col gap-4 xl:flex-row xl:items-center xl:justify-between">
                        <div className="min-w-0 flex-1">
                          {isEditing ? (
                            <div className="flex max-w-xl gap-2">
                              <input
                                value={editingDirectorName}
                                onChange={(e) => setEditingDirectorName(e.target.value)}
                                className="min-w-0 flex-1 rounded-xl border-2 border-[#EFE7DA] px-3 py-2.5 font-bold outline-none focus:border-[#D6A84F]"
                              />
                              <AsyncActionButton type="button" disabled={busy} onClick={() => handleRenameDirector(account)} className="rounded-xl bg-[#5A4225] px-4 py-2 text-xs font-black text-white disabled:opacity-50" loadingText="儲存中…">儲存</AsyncActionButton>
                              <button type="button" onClick={cancelEditDirector} className="rounded-xl border border-[#EFE7DA] px-4 py-2 text-xs font-black text-[#7C7063]">取消</button>
                            </div>
                          ) : (
                            <div className="flex items-center gap-3">
                              <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl border border-[#F3DFB8] bg-[#FFF9EF] text-[#B7863D]"><Shield size={19} /></div>
                              <div className="min-w-0">
                                <div className="flex flex-wrap items-center gap-2">
                                  <p className="truncate text-base font-black text-[#3F3A35]">{account?.name || id}</p>
                                  {isSelf && <span className="rounded-full bg-sky-50 px-2.5 py-1 text-[11px] font-black text-sky-700">目前登入</span>}
                                  <span className={`rounded-full px-2.5 py-1 text-[11px] font-black ${isActive ? "bg-emerald-50 text-emerald-700" : "bg-stone-200 text-stone-500"}`}>{isActive ? "啟用中" : "已停用"}</span>
                                </div>
                                <p className="mt-1 text-xs font-bold text-[#A69C91]">{getDirectorLevelLabel(account?.level)}</p>
                              </div>
                            </div>
                          )}
                        </div>

                        {!isEditing && (
                          <div className="flex flex-wrap items-center gap-2 xl:justify-end">
                            <select
                              value={account?.level || "operation_admin"}
                              disabled={busy || isSelf}
                              onChange={(e) => handleDirectorLevelChange(account, e.target.value)}
                              className="rounded-xl border border-[#EFE7DA] bg-white px-3 py-2 text-xs font-black text-[#675B4E] disabled:cursor-not-allowed disabled:opacity-50"
                              title={isSelf ? "目前登入帳號請由另一位最高管理者調整權限" : "調整管理權限"}
                            >
                              {DIRECTOR_LEVEL_OPTIONS.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}
                            </select>
                            <button type="button" disabled={busy || isSelf} onClick={() => beginEditDirector(account)} className="rounded-xl border border-[#EFE7DA] px-3 py-2 text-xs font-black text-[#675B4E] disabled:opacity-40">修改姓名</button>
                            <button type="button" disabled={busy} onClick={() => openCredentialReveal("director", account.id, account.name)} className="rounded-xl border border-sky-100 bg-sky-50 px-3 py-2 text-xs font-black text-sky-700 disabled:opacity-40"><Shield size={14} className="mr-1 inline" />查看密碼</button>
                            <AsyncActionButton type="button" disabled={busy} onClick={() => handleResetDirectorPassword(account)} className="rounded-xl bg-[#FFF7DF] px-3 py-2 text-xs font-black text-[#8A632E] disabled:opacity-40" loadingText="重設中…"><Key size={14} className="mr-1 inline" />重設密碼</AsyncActionButton>
                            <AsyncActionButton type="button" disabled={busy || isSelf} onClick={() => handleToggleDirectorAccount(account)} className={`rounded-xl px-3 py-2 text-xs font-black disabled:opacity-40 ${isActive ? "bg-amber-50 text-amber-700" : "bg-emerald-50 text-emerald-700"}`} loadingText="更新中…">{isActive ? "停用" : "啟用"}</AsyncActionButton>
                            <AsyncActionButton type="button" disabled={busy || isSelf} onClick={() => handleDeleteDirectorAccount(account)} className="rounded-xl bg-rose-50 px-3 py-2 text-xs font-black text-rose-600 disabled:opacity-40" loadingText="刪除中…"><Trash2 size={14} className="mr-1 inline" />刪除</AsyncActionButton>
                          </div>
                        )}
                      </div>
                      {isSelf && <p className="mt-3 text-[11px] font-bold text-[#A69C91]">為避免目前登入中的身份突然失效，自己的姓名、權限、停用與刪除需由另一位最高管理者操作；重設自己的登入密碼仍可使用。</p>}
                    </div>
                  );
                })}
              </div>
            </div>
            )}
          </Card>
        )}

        {activeTab === "trainer-account" && (
          <Card title="教專帳號管理">
            <div className="w-full space-y-6 min-w-0">
              <div className="rounded-2xl border border-[#EFE7DA] bg-[#FFFCF7] p-5">
                <div className="flex flex-col lg:flex-row gap-4 lg:items-end">
                  <div className="flex-1 min-w-0">
                    <label className="block text-xs font-black text-[#A69C91] mb-2">新增教專姓名</label>
                    <input
                      type="text"
                      value={newTrainerName}
                      onChange={(e) => setNewTrainerName(e.target.value)}
                      placeholder="例如：Amy 教專"
                      className="w-full px-4 py-3 border-2 border-[#EFE7DA] rounded-xl outline-none focus:border-[#D6A84F] font-bold"
                    />
                  </div>
                  <AsyncActionButton
                    onClick={handleAddTrainerAccount}
                    className="w-full lg:w-auto bg-stone-900 text-white px-6 py-3 rounded-xl font-black shadow-lg hover:bg-stone-800 active:scale-[0.98] transition-all flex items-center justify-center gap-2"
                   loadingText="新增中…">
                    <Plus size={18} /> 新增教專
                  </AsyncActionButton>
                </div>
                <p className="mt-3 text-xs font-bold text-[#A69C91]">
                  新增帳號由系統自動套用初始密碼；一般畫面不會預載或顯示既有密碼。需要協助時可重設，或使用最高管理金鑰查看單一帳號。
                </p>
              </div>

              <div className="space-y-3">
                {trainerAccounts.map((account, index) => {
                  const isEditing = editingTrainerId === account.id;
                  const isActive = account.isActive !== false;
                  return (
                    <div key={account.id} className={`rounded-2xl border p-4 transition-all ${isActive ? "border-[#EFE7DA] bg-white" : "border-stone-200 bg-stone-50 opacity-75"}`}>
                      <div className="flex flex-col xl:flex-row gap-4 xl:items-center justify-between">
                        <div className="min-w-0 flex-1">
                          {isEditing ? (
                            <div>
                              <label className="block text-[11px] font-black text-[#A69C91] mb-1">教專姓名</label>
                              <input
                                value={editingTrainerName}
                                onChange={(e) => setEditingTrainerName(e.target.value)}
                                className="w-full px-3 py-2.5 border-2 border-[#EFE7DA] rounded-xl outline-none focus:border-[#D6A84F] font-bold"
                              />
                            </div>
                          ) : (
                            <div className="flex items-center gap-3 min-w-0">
                              <div className="w-10 h-10 rounded-2xl bg-[#FAF7F1] border border-[#EFE7DA] flex items-center justify-center text-[#B7863D]">
                                <Users size={18} />
                              </div>
                              <div className="min-w-0">
                                <div className="flex items-center gap-2 flex-wrap">
                                  <p className="text-base font-black text-[#3F3A35] truncate">{account.name}</p>
                                  <span className={`px-2.5 py-1 rounded-full text-[11px] font-black ${isActive ? "bg-emerald-50 text-emerald-700" : "bg-stone-200 text-stone-500"}`}>
                                    {isActive ? "啟用中" : "已停用"}
                                  </span>
                                </div>
                                <p className="text-xs font-bold text-[#A69C91] mt-1">排序 {index + 1}｜登入密碼 ••••••••</p>
                              </div>
                            </div>
                          )}
                        </div>

                        <div className="flex flex-wrap gap-2 justify-end">
                          <AsyncActionButton onClick={() => moveTrainerAccount(account.id, -1)} disabled={index === 0} className="px-3 py-2 rounded-xl border border-[#EFE7DA] text-xs font-black text-[#7C7063] disabled:opacity-30 hover:bg-[#FAF7F1]" loadingText="排序中…">上移</AsyncActionButton>
                          <AsyncActionButton onClick={() => moveTrainerAccount(account.id, 1)} disabled={index === trainerAccounts.length - 1} className="px-3 py-2 rounded-xl border border-[#EFE7DA] text-xs font-black text-[#7C7063] disabled:opacity-30 hover:bg-[#FAF7F1]" loadingText="排序中…">下移</AsyncActionButton>
                          {isEditing ? (
                            <>
                              <AsyncActionButton onClick={() => handleSaveTrainerAccount(account.id)} className="px-4 py-2 rounded-xl bg-stone-900 text-white text-xs font-black hover:bg-stone-800" loadingText="儲存中…">儲存</AsyncActionButton>
                              <button onClick={cancelEditTrainer} className="px-4 py-2 rounded-xl border border-stone-200 text-xs font-black text-stone-500 hover:bg-stone-50">取消</button>
                            </>
                          ) : (
                            <>
                              <button onClick={() => openCredentialReveal("trainer", account.id, account.name)} className="px-4 py-2 rounded-xl bg-sky-50 text-sky-700 text-xs font-black hover:bg-sky-100">查看密碼</button>
                              <AsyncActionButton onClick={() => handleResetTrainerPassword(account)} className="px-4 py-2 rounded-xl bg-[#FFF7DF] text-[#8A632E] text-xs font-black hover:bg-amber-100" loadingText="重設中…">重設密碼</AsyncActionButton>
                              <button onClick={() => beginEditTrainer(account)} className="px-4 py-2 rounded-xl border border-[#EFE7DA] text-xs font-black text-[#7C7063] hover:bg-[#FAF7F1]">修改</button>
                              <AsyncActionButton onClick={() => handleToggleTrainerAccount(account)} className={`px-4 py-2 rounded-xl text-xs font-black ${isActive ? "bg-amber-50 text-amber-700 hover:bg-amber-100" : "bg-emerald-50 text-emerald-700 hover:bg-emerald-100"}`} loadingText="更新中…">{isActive ? "停用" : "啟用"}</AsyncActionButton>
                              <AsyncActionButton onClick={() => handleDeleteTrainerAccount(account)} className="px-4 py-2 rounded-xl bg-rose-50 text-rose-600 text-xs font-black hover:bg-rose-100" loadingText="刪除中…">刪除</AsyncActionButton>
                            </>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </Card>
        )}

                {activeTab === "shops" && ( <div className="space-y-6 w-full max-w-full min-w-0"><Card title="新增營運店家"><div className="flex flex-col md:flex-row gap-4 items-end"><div className="flex-1 w-full"><label className="block text-xs font-bold text-[#A69C91] mb-1">分店簡稱</label><input type="text" value={newShop.name} onChange={(e) => setNewShop({ ...newShop, name: e.target.value })} placeholder="例如: 中山" className="w-full px-4 py-2 border-2 border-[#EFE7DA] rounded-xl outline-none focus:border-[#D6A84F] font-bold"/></div><div className="flex-1 w-full"><label className="block text-xs font-bold text-[#A69C91] mb-1">所屬區域</label><div className="relative"><select value={newShop.manager} onChange={(e) => setNewShop({ ...newShop, manager: e.target.value })} className="w-full px-4 py-2 border-2 border-[#EFE7DA] rounded-xl outline-none focus:border-[#D6A84F] font-bold appearance-none bg-[#FFFCF7] text-[#4D4338]"><option value="">請選擇...</option>{sortManagersByOrgOrder(localManagers, null, localManagerOrder).map((m) => (<option key={m} value={m}>{m} 區</option>))}</select><ChevronDown size={16} className="absolute right-3 top-3 text-[#A69C91] pointer-events-none"/></div></div><AsyncActionButton onClick={handleAddGlobalStore} className="w-full md:w-auto bg-gradient-to-r from-[#FFF7DF] via-[#F7E8C6] to-[#EACB86] text-[#5A4225] border border-[#E8C77A] px-6 py-2.5 rounded-xl font-bold hover:brightness-[1.02] shadow-sm flex items-center justify-center gap-2" loadingText="新增中…"><Plus size={18} /> 新增</AsyncActionButton></div></Card><Card title="全域店家列表"><div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">{managerEntries.map(([mgr, stores]) => (<div key={mgr} className={`bg-[#FAF7F1] rounded-2xl p-4 border ${mgr === UNASSIGNED_KEY ? "border-stone-300 shadow-inner" : "border-[#EFE7DA]"}`}><div className="flex items-center gap-2 mb-3 border-b border-[#E8DDCC] pb-2"><span className={`font-bold ${mgr === UNASSIGNED_KEY ? "text-[#7C7063]" : "text-[#4D4338]"}`}>{mgr} {mgr!==UNASSIGNED_KEY && "區"}</span><span className="text-xs text-[#A69C91] ml-auto">{stores.length} 間</span></div><div className="flex flex-wrap gap-2">{stores.map((store) => (<div key={store} className="group relative flex items-center"><span className={`px-3 py-1.5 border rounded-lg text-xs font-bold shadow-sm pr-7 ${mgr === UNASSIGNED_KEY ? "bg-[#FFFCF7] text-[#7C7063] border-[#E8DDCC]" : "bg-[#FFFCF7] text-[#675B4E] border-[#E8DDCC]"}`}>{store}</span><AsyncActionButton onClick={() => handleDeleteGlobalStore(store, mgr)} className="absolute right-1 p-1 text-stone-300 hover:text-rose-500 transition-colors" loadingText="處理中…"><X size={12} /></AsyncActionButton></div>))}</div></div>))}</div></Card></div> )}
        {activeTab === "reporting-calendar" && (
          <ReportingCalendarManager
            currentBrand={currentBrand}
            managers={localManagers}
            managerOrder={localManagerOrder}
            getCollectionPath={getCollectionPath}
            currentUser={currentUser}
            currentDeviceTrust={currentDeviceTrust}
            showToast={showToast}
          />
        )}
        {activeTab === "store-lifecycle" && (
          <StoreLifecycleManager
            currentBrand={currentBrand}
            managers={localManagers}
            getCollectionPath={getCollectionPath}
            currentUser={currentUser}
            currentDeviceTrust={currentDeviceTrust}
            showToast={showToast}
          />
        )}

        {activeTab === "stores" && (
          <div className="space-y-6 w-full max-w-full min-w-0">
            <Card title="新增店經理帳號">
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4 items-end">
                <div>
                  <label className="block text-xs font-bold text-[#A69C91] mb-1">姓名 / 帳號</label>
                  <input type="text" value={newStoreAccount.name} onChange={(e) => setNewStoreAccount({ ...newStoreAccount, name: e.target.value })} placeholder="例如: 王小明" className="w-full px-4 py-2 border-2 border-[#EFE7DA] rounded-xl outline-none focus:border-[#D6A84F] font-bold" />
                </div>
                <div>
                  <label className="block text-xs font-bold text-[#A69C91] mb-1">分配管理店家</label>
                  <div className="relative">
                    <Store size={16} className="absolute left-3 top-3 text-[#A69C91] pointer-events-none" />
                    <select value={newStoreAccount.stores} onChange={(e) => setNewStoreAccount({ ...newStoreAccount, stores: e.target.value })} className="w-full pl-10 pr-4 py-2 border-2 border-[#EFE7DA] rounded-xl outline-none focus:border-[#D6A84F] font-bold appearance-none bg-[#FFFCF7] text-[#4D4338]">
                      <option value="">請選擇未分配店家...</option>
                      {availableUnassignedStores.map((store) => <option key={store} value={store}>{store}</option>)}
                    </select>
                    <ChevronDown size={16} className="absolute right-3 top-3 text-[#A69C91] pointer-events-none" />
                  </div>
                </div>
                <AsyncActionButton onClick={handleAddStoreAccount} className="bg-gradient-to-r from-[#FFF7DF] via-[#F7E8C6] to-[#EACB86] text-[#5A4225] border border-[#E8C77A] px-4 py-2.5 rounded-xl font-bold hover:brightness-[1.02]" loadingText="新增中…">新增店經理</AsyncActionButton>
              </div>
              <p className="mt-3 text-xs font-bold text-[#A69C91]">新增帳號由系統自動設定初始密碼；一般畫面不會預載既有密碼。</p>
            </Card>

            <Card title="現有店經理列表">
              <div className="overflow-x-auto w-full pb-2">
                <table className="w-full min-w-[760px] text-left text-sm">
                  <thead className="bg-[#FAF7F1] font-bold text-[#7C7063] uppercase">
                    <tr><th className="p-4">姓名</th><th className="p-4">登入密碼</th><th className="p-4">負責店家</th><th className="p-4 text-right">操作</th></tr>
                  </thead>
                  <tbody className="divide-y divide-stone-100">
                    {storeAccounts.map((account) => (
                      <tr key={account.id} className="hover:bg-[#FAF7F1]">
                        <td className="p-4 font-bold text-[#4D4338]">{account.name}</td>
                        <td className="p-4 font-mono text-[#A69C91]">••••••••</td>
                        <td className="p-4"><div className="flex flex-wrap gap-1">{(account.stores || []).map((store) => <span key={store} className="px-2 py-1 bg-[#F3EEE6] rounded text-xs font-bold text-[#675B4E]">{store}</span>)}</div></td>
                        <td className="p-4"><div className="flex justify-end gap-1 flex-wrap">
                          <button onClick={() => openCredentialReveal("store", account.id, account.name)} className="px-3 py-2 rounded-lg bg-sky-50 text-sky-700 text-xs font-black">查看密碼</button>
                          <AsyncActionButton onClick={() => handleResetStorePassword(account)} className="px-3 py-2 rounded-lg bg-[#FFF7DF] text-[#8A632E] text-xs font-black" loadingText="重設中…">重設密碼</AsyncActionButton>
                          <button onClick={() => openEditStoreAccount(account)} className="text-[#A69C91] hover:text-[#675B4E] hover:bg-[#F3EEE6] p-2 rounded-lg"><Edit2 size={18} /></button>
                          <AsyncActionButton onClick={() => handleDeleteStoreAccount(account.id)} className="text-rose-400 hover:text-rose-600 hover:bg-rose-50 p-2 rounded-lg" loadingText="刪除中…"><Trash2 size={18} /></AsyncActionButton>
                        </div></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Card>

            {editingStoreAccount && (
              <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-stone-900/30 backdrop-blur-sm">
                <div className="bg-[#FFFCF7] w-full max-w-md rounded-2xl shadow-2xl overflow-hidden animate-in zoom-in-95">
                  <div className="border-b border-[#F3DFB8] p-4 font-bold text-[#5A4225] flex justify-between items-center"><span>編輯店經理帳號</span><button onClick={() => setEditingStoreAccount(null)}><X size={20} /></button></div>
                  <div className="p-6 space-y-4">
                    <div><label className="text-xs font-bold text-[#A69C91] block mb-1">姓名 / 帳號</label><input type="text" value={editStoreForm.name} onChange={(e) => setEditStoreForm({ ...editStoreForm, name: e.target.value })} className="w-full p-2 border rounded-lg font-bold" /></div>
                    <div><label className="text-xs font-bold text-[#A69C91] block mb-1">登入密碼</label><div className="rounded-xl border border-[#EFE7DA] bg-[#FAF7F1] px-3 py-2 text-xs font-bold text-[#A69C91]">••••••••　密碼請使用列表上的「查看密碼」或「重設密碼」</div></div>
                    <div>
                      <label className="text-xs font-bold text-[#A69C91] block mb-1">管理店家（可多選）</label>
                      <div className="flex flex-wrap gap-2 mb-2 p-2 bg-[#FAF7F1] rounded-lg min-h-[40px]">{editStoreForm.stores.map((store) => <span key={store} className="px-2 py-1 bg-[#FFFCF7] border border-[#E8DDCC] rounded text-xs font-bold text-[#675B4E] shadow-sm flex items-center gap-1">{store}<button onClick={() => handleRemoveStoreFromEditForm(store)} className="text-stone-300 hover:text-rose-500"><X size={12} /></button></span>)}</div>
                      <select onChange={(e) => { handleAddStoreToEditForm(e.target.value); e.target.value = ""; }} className="w-full p-2 border rounded-lg font-bold bg-[#FFFCF7]"><option value="">+ 加入負責店家</option>{availableStoresForEditing.map((store) => <option key={store} value={store}>{store}</option>)}</select>
                    </div>
                    <div className="pt-4 flex gap-3"><button onClick={() => setEditingStoreAccount(null)} className="flex-1 py-3 bg-[#F3EEE6] text-[#7C7063] rounded-xl font-bold">取消</button><AsyncActionButton onClick={handleUpdateStoreAccount} className="flex-1 py-3 bg-gradient-to-r from-[#FFF7DF] via-[#F7E8C6] to-[#EACB86] text-[#5A4225] border border-[#E8C77A] rounded-xl font-bold" loadingText="儲存中…">儲存變更</AsyncActionButton></div>
                  </div>
                </div>
              </div>
            )}
          </div>
        )}

        {activeTab === "managers" && (
          <div className="space-y-6 w-full max-w-full min-w-0">
            <Card title="新增區長">
              <div className="flex flex-col md:flex-row gap-4 items-end">
                <div className="flex-1 w-full"><label className="block text-xs font-bold text-[#A69C91] mb-1">區長姓名</label><input type="text" value={newManager.name} onChange={(e) => setNewManager({ name: e.target.value })} placeholder="例如: Jonas" className="w-full px-4 py-2 border-2 border-[#EFE7DA] rounded-xl outline-none focus:border-[#D6A84F] font-bold" /></div>
                <AsyncActionButton onClick={handleAddManager} className="w-full md:w-auto bg-gradient-to-r from-[#FFF7DF] via-[#F7E8C6] to-[#EACB86] text-[#5A4225] border border-[#E8C77A] px-6 py-2.5 rounded-xl font-bold hover:brightness-[1.02] shadow-sm flex items-center justify-center gap-2" loadingText="新增中…"><Plus size={18} /> 新增區長</AsyncActionButton>
              </div>
              <p className="mt-3 text-xs font-bold text-[#A69C91]">新增區長會同時建立登入帳號並套用系統初始密碼；不接受管理者在瀏覽器自行指定密碼。</p>
            </Card>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              {managerEntries.map(([managerName, stores]) => (
                <Card key={managerName} className={`border ${managerName === UNASSIGNED_KEY ? "border-stone-300 bg-[#FAF7F1]" : "border-[#E8DDCC]"}`}>
                  <div className="flex flex-wrap justify-between items-start gap-3 mb-4">
                    <div>
                      <h3 className={`text-lg font-bold flex items-center gap-2 ${managerName === UNASSIGNED_KEY ? "text-[#7C7063]" : "text-[#4D4338]"}`}>{managerName === UNASSIGNED_KEY ? <LayoutGrid size={20} /> : <User size={20} className="text-[#B7863D]" />}{managerName} {managerName !== UNASSIGNED_KEY && "區"}</h3>
                      {managerName !== UNASSIGNED_KEY && <p className="text-xs text-[#A69C91] mt-1 font-mono">登入密碼：••••••••</p>}
                    </div>
                    {managerName !== UNASSIGNED_KEY && (
                      <div className="flex gap-2 flex-wrap justify-end">
                        <button onClick={() => openCredentialReveal("manager", managerName, managerName)} className="text-xs bg-sky-50 text-sky-700 px-3 py-1.5 rounded-lg font-bold">查看密碼</button>
                        <AsyncActionButton onClick={() => handleResetManagerPassword(managerName)} className="text-xs bg-[#FFF7DF] text-[#8A632E] px-3 py-1.5 rounded-lg font-bold" loadingText="重設中…">重設密碼</AsyncActionButton>
                        <button onClick={() => openEditManager(managerName, stores)} className="text-xs bg-[#F3EEE6] text-[#675B4E] px-3 py-1.5 rounded-lg font-bold whitespace-nowrap">編輯轄區</button>
                        <AsyncActionButton onClick={() => handleDeleteManager(managerName)} className="text-rose-400 hover:bg-rose-50 p-1.5 rounded-lg" loadingText="刪除中…"><Trash2 size={16} /></AsyncActionButton>
                      </div>
                    )}
                  </div>

                  {editingManager === managerName ? (
                    <div className="mt-4 animate-in fade-in bg-[#FAF7F1] p-4 rounded-xl border border-[#E8DDCC]">
                      <div className="mb-4">
                        <label className="block text-xs font-bold text-[#A69C91] mb-1">區長姓名</label>
                        <input type="text" value={editingManagerName} onChange={(e) => setEditingManagerName(e.target.value)} className="w-full px-3 py-2 border-2 border-[#E8DDCC] rounded-xl font-bold bg-[#FFFCF7] outline-none focus:border-[#D6A84F]" />
                      </div>
                      <div className="mb-3 rounded-2xl bg-amber-50/60 border border-amber-100 px-4 py-3 text-[11px] font-bold text-amber-700 leading-relaxed">從區長轄區移除的店家會自動回到「未分配」。若修改區長姓名，登入帳號會由 Backend transaction 同步改名。</div>
                      <label className="block text-xs font-bold text-[#A69C91] mb-2">已分配店家</label>
                      <div className="flex flex-wrap gap-2 mb-4">{editingManagerStores.map((store) => <div key={store} className="group relative flex items-center"><span className="px-3 py-1.5 bg-[#FFFCF7] border border-[#E8DDCC] rounded-lg text-xs font-bold text-[#675B4E] shadow-sm pr-7">{store}</span><button onClick={() => handleRemoveStoreFromEditing(store)} className="absolute right-1 p-1 text-stone-300 hover:text-rose-500"><X size={12} /></button></div>)}</div>
                      <div className="mb-4"><label className="block text-xs font-bold text-[#A69C91] mb-1">新增未分配店家</label><div className="relative"><select onChange={(e) => { handleAddStoreToEditing(e.target.value); e.target.value = ""; }} className="w-full px-4 py-2 border-2 border-[#E8DDCC] rounded-xl font-bold bg-[#FFFCF7] appearance-none text-[#4D4338]"><option value="">+ 點擊選擇店家</option>{availableStoresForManagerEdit.filter((store) => !editingManagerStores.includes(store)).map((store) => <option key={store} value={store}>{store}</option>)}</select><ChevronDown size={16} className="absolute right-3 top-3 text-[#A69C91] pointer-events-none" /></div></div>
                      <div className="flex gap-2 justify-end"><button onClick={cancelEditManager} className="px-3 py-1.5 text-xs font-bold text-[#A69C91]">取消</button><AsyncActionButton onClick={() => handleSaveManagerStores(managerName)} className="px-4 py-1.5 bg-gradient-to-r from-[#FFF7DF] via-[#F7E8C6] to-[#EACB86] text-[#5A4225] border border-[#E8C77A] text-xs font-bold rounded-lg" loadingText="儲存中…">儲存名稱與轄區</AsyncActionButton></div>
                    </div>
                  ) : (
                    <div className="flex flex-wrap gap-2 mt-4">{stores.map((store) => <span key={store} className={`px-2.5 py-1 border rounded-lg text-xs font-bold ${managerName === UNASSIGNED_KEY ? "bg-[#FFFCF7] border-[#E8DDCC] text-[#A69C91]" : "bg-[#FAF7F1] border-[#EFE7DA] text-[#675B4E]"}`}>{store}</span>)}</div>
                  )}
                </Card>
              ))}
            </div>
          </div>
        )}

        {activeTab === "delegations" && (
          <div className="space-y-6 w-full max-w-full min-w-0">
            <Card title={editingDelegationId ? "編輯代理安排" : "新增代理與托管"}>
              <div className="space-y-6">
                <div className="rounded-2xl border border-sky-100 bg-sky-50/60 p-4 text-sm text-sky-800">
                  <p className="font-black">正式隸屬不會被改動</p>
                  <p className="mt-1 leading-relaxed">此處只增加指定期間的管理權限。到期或提前結束後，代理權限會失效，店家仍保留在原區長或原店經理名下。</p>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                  <div>
                    <label className="block text-xs font-bold text-[#A69C91] mb-1.5">我要安排</label>
                    <select
                      value={delegationForm.type}
                      onChange={(event) => setDelegationForm({ ...createEmptyDelegationForm(), type: event.target.value })}
                      className="w-full px-4 py-3 border-2 border-[#EFE7DA] rounded-xl bg-[#FFFCF7] font-bold text-[#4D4338] outline-none focus:border-[#D6A84F]"
                    >
                      <option value="regional_manager">區長代理</option>
                      <option value="store_manager">店經理代理</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-[#A69C91] mb-1.5">原主管</label>
                    <select
                      value={delegationForm.principalKey}
                      onChange={(event) => setDelegationForm((previous) => ({ ...previous, principalKey: event.target.value, storeNames: [] }))}
                      className="w-full px-4 py-3 border-2 border-[#EFE7DA] rounded-xl bg-[#FFFCF7] font-bold text-[#4D4338] outline-none focus:border-[#D6A84F]"
                    >
                      <option value="">請選擇...</option>
                      {delegationRole === "manager"
                        ? delegationManagers.map((name) => <option key={name} value={name}>{name} 區</option>)
                        : delegationStoreAccounts.map((account) => <option key={account.id || account.name} value={account.id || account.name}>{account.name}</option>)}
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-[#A69C91] mb-1.5">代理人</label>
                    <select
                      value={delegationForm.delegateKey}
                      onChange={(event) => setDelegationForm((previous) => ({ ...previous, delegateKey: event.target.value }))}
                      className="w-full px-4 py-3 border-2 border-[#EFE7DA] rounded-xl bg-[#FFFCF7] font-bold text-[#4D4338] outline-none focus:border-[#D6A84F]"
                    >
                      <option value="">請選擇...</option>
                      {delegationRole === "manager"
                        ? delegationManagers.filter((name) => name !== delegationForm.principalKey).map((name) => <option key={name} value={name}>{name} 區</option>)
                        : delegationStoreAccounts.filter((account) => String(account.id || account.name) !== String(delegationForm.principalKey)).map((account) => <option key={account.id || account.name} value={account.id || account.name}>{account.name}</option>)}
                    </select>
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-bold text-[#A69C91] mb-1.5">代理開始日</label>
                    <SmartDatePicker selectedDate={delegationForm.startDate} onDateSelect={(value) => setDelegationForm((previous) => ({ ...previous, startDate: value }))} />
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-[#A69C91] mb-1.5">代理結束日</label>
                    <SmartDatePicker selectedDate={delegationForm.endDate} onDateSelect={(value) => setDelegationForm((previous) => ({ ...previous, endDate: value }))} />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-bold text-[#A69C91] mb-1.5">代理範圍</label>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    <button
                      type="button"
                      onClick={() => setDelegationForm((previous) => ({ ...previous, scopeMode: "all_assigned_stores", storeNames: [] }))}
                      className={`rounded-2xl border-2 p-4 text-left transition-all ${delegationForm.scopeMode === "all_assigned_stores" ? "border-sky-400 bg-sky-50 text-sky-800" : "border-[#EFE7DA] bg-white text-[#675B4E]"}`}
                    >
                      <p className="font-black">代理全部轄區</p>
                      <p className="text-xs mt-1 opacity-75">自動涵蓋原主管目前負責的 {delegationPrincipalStores.length} 間店</p>
                    </button>
                    <button
                      type="button"
                      onClick={() => setDelegationForm((previous) => ({ ...previous, scopeMode: "selected_stores" }))}
                      className={`rounded-2xl border-2 p-4 text-left transition-all ${delegationForm.scopeMode === "selected_stores" ? "border-sky-400 bg-sky-50 text-sky-800" : "border-[#EFE7DA] bg-white text-[#675B4E]"}`}
                    >
                      <p className="font-black">只代理指定店家</p>
                      <p className="text-xs mt-1 opacity-75">適合分流、短期支援或部分托管</p>
                    </button>
                  </div>
                  {delegationForm.scopeMode === "selected_stores" && (
                    <div className="mt-3 rounded-2xl border border-[#EFE7DA] bg-[#FAF7F1] p-4">
                      {!selectedDelegationPrincipal ? (
                        <p className="text-sm font-bold text-[#A69C91]">請先選擇原主管</p>
                      ) : delegationPrincipalStores.length === 0 ? (
                        <p className="text-sm font-bold text-rose-500">原主管目前沒有可交付店家</p>
                      ) : (
                        <div className="flex flex-wrap gap-2">
                          {delegationPrincipalStores.map((store) => {
                            const checked = delegationForm.storeNames.includes(store);
                            return (
                              <button
                                type="button"
                                key={store}
                                onClick={() => toggleDelegationStore(store)}
                                className={`px-3 py-2 rounded-xl border-2 text-sm font-bold transition-all ${checked ? "bg-sky-600 border-sky-600 text-white" : "bg-white border-[#E8DDCC] text-[#675B4E]"}`}
                              >
                                {checked && <CheckCircle size={14} className="inline mr-1" />}{store}店
                              </button>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  )}
                </div>

                <div>
                  <label className="block text-xs font-bold text-[#A69C91] mb-1.5">代理人可以做什麼？</label>
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                    {Object.entries(DELEGATION_PERMISSION_LABELS).filter(([key]) => key !== "editOrganization").map(([key, label]) => {
                      const checked = Boolean(delegationForm.permissions?.[key]);
                      return (
                        <button
                          type="button"
                          key={key}
                          onClick={() => toggleDelegationPermission(key)}
                          className={`flex items-center gap-2 rounded-xl border-2 px-4 py-3 text-left text-sm font-bold transition-all ${checked ? "border-emerald-300 bg-emerald-50 text-emerald-700" : "border-[#EFE7DA] bg-white text-[#8A7D70]"}`}
                        >
                          {checked ? <CheckCircle size={17} /> : <AlertCircle size={17} className="opacity-40" />}{label}
                        </button>
                      );
                    })}
                  </div>
                  <p className="text-xs text-[#A69C91] mt-2">代理人永遠不能修改正式組織架構；正式轉調或離職仍需到「區長架構／店經帳號」處理。</p>
                </div>

                <div>
                  <label className="block text-xs font-bold text-[#A69C91] mb-1.5">代理原因</label>
                  <textarea
                    value={delegationForm.reason}
                    onChange={(event) => setDelegationForm((previous) => ({ ...previous, reason: event.target.value }))}
                    placeholder="例如：育嬰假、長期休假、出差、短期跨區支援"
                    rows={3}
                    className="w-full px-4 py-3 border-2 border-[#EFE7DA] rounded-xl bg-[#FFFCF7] font-bold text-[#4D4338] outline-none focus:border-[#D6A84F] resize-none"
                  />
                </div>

                <div className="flex flex-col sm:flex-row gap-3 pt-2">
                  {editingDelegationId && (
                    <button type="button" onClick={resetDelegationForm} className="sm:w-40 py-3 rounded-xl bg-[#F3EEE6] text-[#675B4E] font-bold">取消編輯</button>
                  )}
                  <button
                    type="button"
                    onClick={handleSaveDelegation}
                    disabled={savingDelegation}
                    className="flex-1 py-3.5 rounded-xl bg-sky-600 hover:bg-sky-700 text-white font-black shadow-lg shadow-sky-100 disabled:opacity-50 flex items-center justify-center gap-2"
                  >
                    <Save size={18} />{savingDelegation ? "儲存中..." : editingDelegationId ? "儲存代理變更" : "建立代理安排"}
                  </button>
                </div>
              </div>
            </Card>

            <Card title="代理安排清單">
              <div className="space-y-4">
                <div className="flex flex-wrap gap-2">
                  {[
                    ["current", "目前與即將生效"],
                    ["history", "已結束與已到期"],
                    ["all", "全部紀錄"],
                  ].map(([value, label]) => (
                    <button key={value} onClick={() => setDelegationListFilter(value)} className={`px-4 py-2 rounded-xl text-sm font-bold ${delegationListFilter === value ? "bg-stone-800 text-white" : "bg-[#F3EEE6] text-[#675B4E]"}`}>{label}</button>
                  ))}
                </div>

                {delegationRows.length === 0 ? (
                  <div className="rounded-2xl border-2 border-dashed border-[#E8DDCC] bg-[#FAF7F1] py-12 text-center text-[#A69C91] font-bold">目前沒有符合條件的代理安排</div>
                ) : (
                  <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
                    {delegationRows.map((item) => {
                      const statusMeta = {
                        active: { label: "代理中", cls: "bg-emerald-50 text-emerald-700 border-emerald-200" },
                        scheduled: { label: "即將生效", cls: "bg-sky-50 text-sky-700 border-sky-200" },
                        expired: { label: "已到期", cls: "bg-stone-100 text-stone-500 border-stone-200" },
                        ended: { label: "已提前結束", cls: "bg-rose-50 text-rose-600 border-rose-200" },
                        invalid: { label: "日期異常", cls: "bg-amber-50 text-amber-700 border-amber-200" },
                      }[item.computedStatus] || { label: item.computedStatus, cls: "bg-stone-100 text-stone-500 border-stone-200" };
                      const stores = resolveDelegationStores(item, officialManagers || localManagers || {}, storeAccounts);
                      return (
                        <div key={item.id} className="rounded-2xl border border-[#EFE7DA] bg-white p-5 shadow-sm">
                          <div className="flex flex-wrap items-start justify-between gap-3">
                            <div>
                              <div className="flex flex-wrap items-center gap-2">
                                <span className={`px-2.5 py-1 rounded-full border text-xs font-black ${statusMeta.cls}`}>{statusMeta.label}</span>
                                <span className="text-xs font-bold text-[#A69C91]">{item.type === "store_manager" ? "店經理代理" : "區長代理"}</span>
                              </div>
                              <p className="mt-3 text-lg font-black text-[#4D4338]">{item.delegateName} <span className="text-sky-600">代理</span> {item.principalName}</p>
                              <p className="mt-1 text-sm font-bold text-[#8A7D70]">{item.startDate} ～ {item.endDate}</p>
                            </div>
                            <div className="flex gap-2">
                              {!["ended", "expired"].includes(item.computedStatus) && <button onClick={() => handleEditDelegation(item)} className="px-3 py-2 rounded-xl bg-[#F3EEE6] text-[#675B4E] text-xs font-bold">編輯</button>}
                              {!["ended", "expired"].includes(item.computedStatus) && <AsyncActionButton onClick={() => handleEndDelegation(item)} className="px-3 py-2 rounded-xl bg-rose-50 text-rose-600 text-xs font-bold" loadingText="結束中…">立即結束</AsyncActionButton>}
                            </div>
                          </div>
                          <div className="mt-4 rounded-xl bg-[#FAF7F1] p-3">
                            <p className="text-xs font-black text-[#7C7063]">{describeDelegationScope(item, officialManagers || localManagers || {}, storeAccounts)}</p>
                            <div className="mt-2 flex flex-wrap gap-1.5">
                              {stores.slice(0, 12).map((store) => <span key={store} className="px-2 py-1 rounded-lg bg-white border border-[#E8DDCC] text-xs font-bold text-[#675B4E]">{store}店</span>)}
                              {stores.length > 12 && <span className="px-2 py-1 text-xs font-bold text-[#A69C91]">另 {stores.length - 12} 間</span>}
                            </div>
                          </div>
                          {item.reason && <p className="mt-3 text-sm text-[#7C7063]"><span className="font-black">原因：</span>{item.reason}</p>}
                          <div className="mt-3 flex flex-wrap gap-1.5">
                            {Object.entries(item.permissions || {}).filter(([key, enabled]) => enabled && DELEGATION_PERMISSION_LABELS[key] && key !== "editOrganization").map(([key]) => (
                              <span key={key} className="px-2 py-1 rounded-lg bg-emerald-50 text-emerald-700 text-[11px] font-bold">{DELEGATION_PERMISSION_LABELS[key]}</span>
                            ))}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </Card>
          </div>
        )}

        {credentialReveal.open && (
          <div className="fixed inset-0 z-[10000] flex items-center justify-center bg-stone-900/40 p-4 backdrop-blur-sm">
            <div className="w-full max-w-md overflow-hidden rounded-3xl border border-[#EFE7DA] bg-[#FFFCF7] shadow-2xl">
              <div className="flex items-center justify-between border-b border-[#EFE7DA] px-5 py-4">
                <div>
                  <h3 className="font-black text-[#4D4338]">查看登入密碼</h3>
                  <p className="mt-1 text-xs font-bold text-[#A69C91]">{credentialReveal.accountName}</p>
                </div>
                <button type="button" onClick={closeCredentialReveal} className="rounded-xl p-2 text-stone-400 hover:bg-stone-100"><X size={18} /></button>
              </div>
              <div className="space-y-4 p-5">
                {!credentialReveal.password ? (
                  <>
                    <div className="rounded-2xl border border-amber-100 bg-amber-50/70 p-4 text-xs font-bold leading-5 text-amber-800">
                      為保護登入資料，只會讀取這一個指定帳號。請輸入目前品牌的最高管理金鑰再次確認；金鑰不會儲存在瀏覽器。
                    </div>
                    <div>
                      <label className="mb-1 block text-xs font-black text-[#A69C91]">最高管理金鑰</label>
                      <input
                        type="password"
                        autoComplete="off"
                        value={credentialReveal.managementKey}
                        onChange={(event) => setCredentialReveal((previous) => ({ ...previous, managementKey: event.target.value, error: "" }))}
                        onKeyDown={(event) => { if (event.key === "Enter" && !credentialReveal.loading) submitCredentialReveal(); }}
                        className="w-full rounded-xl border-2 border-[#EFE7DA] bg-white px-4 py-3 font-mono font-bold outline-none focus:border-[#D6A84F]"
                        placeholder="請輸入最高管理金鑰"
                      />
                    </div>
                    {credentialReveal.error && <p className="rounded-xl bg-rose-50 px-3 py-2 text-xs font-bold text-rose-600">{credentialReveal.error}</p>}
                    <div className="flex gap-3">
                      <button type="button" onClick={closeCredentialReveal} className="flex-1 rounded-xl bg-[#F3EEE6] py-3 text-xs font-black text-[#7C7063]">取消</button>
                      <button type="button" onClick={submitCredentialReveal} disabled={!credentialReveal.managementKey || credentialReveal.loading} className="flex-1 rounded-xl bg-stone-900 py-3 text-xs font-black text-white disabled:opacity-40">{credentialReveal.loading ? "驗證中…" : "驗證並查看"}</button>
                    </div>
                  </>
                ) : (
                  <>
                    <div className="rounded-2xl border border-emerald-100 bg-emerald-50/70 p-4">
                      <p className="text-xs font-black text-emerald-700">目前登入密碼</p>
                      <p className="mt-2 break-all font-mono text-xl font-black tracking-wider text-emerald-900">{credentialReveal.password}</p>
                    </div>
                    <p className="text-[11px] font-bold leading-5 text-[#A69C91]">密碼只暫時存在這個視窗的記憶體中；關閉、切換功能或離開頁面後即清除，不會寫入瀏覽器儲存空間或操作紀錄。</p>
                    <button type="button" onClick={closeCredentialReveal} className="w-full rounded-xl bg-stone-900 py-3 text-xs font-black text-white">關閉</button>
                  </>
                )}
              </div>
            </div>
          </div>
        )}

        {activeTab === "maintenance" && <SystemMaintenance />}

        {/* ========================================================================= */}
        {/* ★ 系統開發維護區 (目前功能已達成，使用註解隱藏以防誤觸，必要時可開啟) ★ */}
        {/* ========================================================================= */}

        {/* {userRole === 'director' && (
          <div className="mt-8 p-6 bg-rose-50 border border-rose-200 rounded-2xl shadow-sm w-full max-w-full">
            <h3 className="text-lg font-bold text-rose-700 mb-2 flex items-center gap-2">
              <AlertCircle size={20} />
              系統維護：歷史日報背景結算 (生成月總計)
            </h3>
            <p className="text-sm text-rose-600 mb-4 leading-relaxed">
              此功能會將系統開站以來的所有歷史日報按月份進行加總，並寫入一個名為 <code>monthly_aggregated</code> 的全新資料表。<br/>
              這是一個<b>唯讀且獨立</b>的操作，絕對<b>不會</b>修改、影響或刪除任何現有的營運日報，對前線營運 100% 零影響。
            </p>
            
            <button 
              onClick={async () => {
                if (!window.confirm("確定要執行歷史結算嗎？這可能會消耗較多讀取數（僅建議執行一次）。")) return;
                
                try {
                  showToast("開始結算歷史資料，請勿關閉視窗...", "info");
                  
                  const reportsRef = getCollectionPath("daily_reports");
                  const snapshot = await getDocs(reportsRef);

                  const aggregatedData = {};

                  snapshot.forEach((docSnap) => {
                    const data = docSnap.data();
                    if (!data.date || !data.storeName) return;

                    const yearMonth = data.date.substring(0, 7); 
                    const year = data.date.substring(0, 4);      
                    const store = data.storeName;
                    const key = `${yearMonth}_${store}`; 

                    if (!aggregatedData[key]) {
                      aggregatedData[key] = {
                        id: key,
                        yearMonth,
                        year,
                        storeName: store,
                        recordCount: 0 
                      };
                    }

                    aggregatedData[key].recordCount += 1;

                    Object.keys(data).forEach(field => {
                      if (typeof data[field] === 'number') {
                        aggregatedData[key][field] = (aggregatedData[key][field] || 0) + data[field];
                      }
                    });
                  });

                  const items = Object.values(aggregatedData);
                  const aggregatedRef = getCollectionPath("monthly_aggregated");
                  
                  const chunkArray = (arr, size) => {
                    const chunks = [];
                    for (let i = 0; i < arr.length; i += size) {
                      chunks.push(arr.slice(i, i + size));
                    }
                    return chunks;
                  };

                  const batches = chunkArray(items, 400); 
                  
                  for (const currentBatch of batches) {
                    const batch = writeBatch(db);
                    currentBatch.forEach(item => {
                      const docRef = doc(aggregatedRef, item.id);
                      batch.set(docRef, item, { merge: true }); 
                    });
                    await batch.commit();
                  }

                  showToast(`結算完成！共合併了 ${snapshot.size} 筆日報，成功生成 ${items.length} 筆月份總計。`, "success");
                  
                } catch (error) {
                  console.error("結算失敗:", error);
                  showToast("結算發生錯誤，請查看 Console", "error");
                }
              }}
              className="px-6 py-3 bg-rose-600 text-white font-bold rounded-xl hover:bg-rose-700 active:scale-95 transition-all shadow-md flex items-center justify-center gap-2"
            >
              <Database size={18} /> 一鍵結算歷史總計 (Data Backfill)
            </button>
          </div>
        )}
        */}

        {/* {userRole === 'director' && (
          <div className="mt-6 p-6 bg-[#FFF7DF] border border-[#E8C77A] rounded-2xl shadow-sm w-full max-w-full">
            <h3 className="text-lg font-bold text-[#8A632E] mb-2 flex items-center gap-2">
              <Lock size={20} />
              系統維護：人員排班與目標「時間鎖」標籤升級
            </h3>
            <p className="text-sm text-[#B7863D] mb-4 leading-relaxed">
              此功能會幫過去所有的「人員排班表」與「人員業績目標」補上 <code>year</code> 欄位。<br/>
              完成後我們就能把系統的時間鎖掛回去，徹底封印最後一個無效讀取黑洞！
            </p>
            
            <button 
              onClick={async () => {
                if (!window.confirm("確定要執行時間鎖標籤升級嗎？")) return;
                
                try {
                  showToast("開始掃描並升級資料，請稍候...", "info");
                  
                  const schedulesRef = getCollectionPath("therapist_schedules");
                  const targetsRef = getCollectionPath("therapist_targets");
                  
                  const [schedulesSnap, targetsSnap] = await Promise.all([
                    getDocs(schedulesRef),
                    getDocs(targetsRef)
                  ]);

                  const allUpdates = [];

                  const processSnap = (snap, collName) => {
                    snap.forEach(docSnap => {
                      const data = docSnap.data();
                      if (data.year) return;

                      let yearStr = "2026";
                      if (data.yearMonth) {
                        yearStr = data.yearMonth.substring(0, 4);
                      } else if (docSnap.id.match(/^202\d/)) {
                        yearStr = docSnap.id.substring(0, 4);
                      }

                      allUpdates.push({
                        ref: doc(getCollectionPath(collName), docSnap.id),
                        year: yearStr
                      });
                    });
                  };

                  processSnap(schedulesSnap, "therapist_schedules");
                  processSnap(targetsSnap, "therapist_targets");

                  if (allUpdates.length === 0) {
                    showToast("檢查完畢，所有資料都已經有時間標籤了！", "success");
                    return;
                  }

                  const chunkArray = (arr, size) => {
                    const chunks = [];
                    for (let i = 0; i < arr.length; i += size) {
                      chunks.push(arr.slice(i, i + size));
                    }
                    return chunks;
                  };

                  const batches = chunkArray(allUpdates, 400); 
                  
                  for (const currentBatch of batches) {
                    const batch = writeBatch(db);
                    currentBatch.forEach(item => {
                      batch.update(item.ref, { year: item.year }); 
                    });
                    await batch.commit();
                  }

                  showToast(`升級完成！成功幫 ${allUpdates.length} 筆舊資料掛上時間鎖標籤。`, "success");
                  
                } catch (error) {
                  console.error("升級失敗:", error);
                  showToast("發生錯誤，請查看 Console", "error");
                }
              }}
              className="px-6 py-3 bg-[#FFF7DF]0 text-white font-bold rounded-xl hover:bg-amber-600 active:scale-95 transition-all shadow-md flex items-center justify-center gap-2"
            >
              <CheckSquare size={18} /> 一鍵補齊時間標籤 (Time-Lock Backfill)
            </button>
          </div>
        )}
        */}
        
      </div>
    </ViewWrapper>
  );
};

export default SettingsView;
