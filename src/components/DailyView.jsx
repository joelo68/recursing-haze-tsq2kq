// src/components/DailyView.jsx
import React, { useContext, useMemo, useState, useEffect } from "react";
import { 
  Calendar, Search, DollarSign, CreditCard, Users, Sparkles, 
  AlertCircle, TrendingUp, CheckCircle, Map as MapIcon, Store as StoreIcon,
  Settings, X, Ban, Save, User, FileWarning, Loader2, Clock 
} from "lucide-react";
import { query, where, onSnapshot } from "firebase/firestore";
import { ViewWrapper, Card, AsyncActionButton } from "./SharedUI";
import { AppContext } from "../AppContext";
import { sortManagerNames, sortStoreNames, sortManagersByOrgOrder, sortStoresByOrgOrder } from "../utils/helpers";
import { KPI_VALUE_STATUS } from "../utils/kpiContracts.js";
import { resolveKpiPresentationLabel } from "../utils/kpiPresentation.js";
import { aggregateFormalMetrics } from "../utils/summarySemantics.js";
import { buildDailyObservedTotals, isDailyObservedFormalStatus } from "../utils/dailyObservedTotals.js";
import { getLifecycleEligibleStoreEntries, isLifecycleEntryExpectedForDate, normalizeLifecycleMaster } from "../utils/storeLifecycle.js";
import { storeExistsInPeriod } from "../utils/storePeriodVisibility.js";
import SmartDatePicker from "./SmartDatePicker";

const DailyView = () => {
  const { 
    fmtMoney, fmtNum, userRole, currentUser, 
    managers, managerOrder, currentBrand,
    auditExclusions, handleUpdateAuditExclusions, showToast,
    systemExclusionState,
    therapists, getCollectionPath, therapistModuleEnabled,
    accessibleStores = [], officialStores = [], delegatedStores = [], delegationAccess = {},
    getActiveDelegationForStore, currentLifecycleMasterState
  } = useContext(AppContext);

  const isTherapistModuleEnabled = therapistModuleEnabled !== false;
  const [viewMode, setViewMode] = useState((isTherapistModuleEnabled && (userRole === 'therapist' || userRole === 'trainer')) ? 'therapist' : 'store');

  useEffect(() => {
    if (!isTherapistModuleEnabled && viewMode === 'therapist') {
      setViewMode('store');
    }
  }, [isTherapistModuleEnabled, viewMode]);

  const [selectedDate, setSelectedDate] = useState(() => {
    const d = new Date();
    d.setDate(d.getDate() - 1);
    const yyyy = d.getFullYear();
    const mm = String(d.getMonth() + 1).padStart(2, '0');
    const dd = String(d.getDate()).padStart(2, '0');
    return `${yyyy}-${mm}-${dd}`;
  });

  const today = useMemo(() => {
    const d = new Date();
    const yyyy = d.getFullYear();
    const mm = String(d.getMonth() + 1).padStart(2, '0');
    const dd = String(d.getDate()).padStart(2, '0');
    return `${yyyy}-${mm}-${dd}`;
  }, []);

  const [selectedManager, setSelectedManager] = useState("");
  const [selectedStore, setSelectedStore] = useState("");
  
  const [sortConfig, setSortConfig] = useState({ key: 'cash', direction: 'desc' });
  const [therapistSortConfig, setTherapistSortConfig] = useState({ key: 'totalRevenue', direction: 'desc' });

  const [isConfigModalOpen, setIsConfigModalOpen] = useState(false);
  const [localExclusions, setLocalExclusions] = useState([]);

  // ★ 核心優化：專屬的單日資料狀態
  const [dailyStoreReports, setDailyStoreReports] = useState([]);
  const [dailyTherapistReports, setDailyTherapistReports] = useState([]);
  const [isLoading, setIsLoading] = useState(false);

  // ★ 核心優化：只抓取「選定日期 (selectedDate)」那一天的資料。
  // 品牌關閉管理師模組時，不建立 therapist_daily_reports 查詢。
  useEffect(() => {
    setIsLoading(true);

    let storeReady = false;
    let therapistReady = !isTherapistModuleEnabled;
    let unsubTherapist = null;

    const finishLoadingIfReady = () => {
      if (storeReady && therapistReady) setIsLoading(false);
    };

    const storeQuery = query(
      getCollectionPath("daily_reports"),
      where("date", "==", selectedDate)
    );

    const unsubStore = onSnapshot(storeQuery, (snapshot) => {
      setDailyStoreReports(snapshot.docs.map(d => d.data()));
      storeReady = true;
      finishLoadingIfReady();
    }, (error) => {
      console.error("讀取店務日報失敗:", error);
      setDailyStoreReports([]);
      storeReady = true;
      finishLoadingIfReady();
    });

    if (isTherapistModuleEnabled) {
      const therapistQuery = query(
        getCollectionPath("therapist_daily_reports"),
        where("date", "==", selectedDate)
      );

      unsubTherapist = onSnapshot(therapistQuery, (snapshot) => {
        setDailyTherapistReports(snapshot.docs.map(d => d.data()));
        therapistReady = true;
        finishLoadingIfReady();
      }, (error) => {
        console.error("讀取管理師日報失敗:", error);
        setDailyTherapistReports([]);
        therapistReady = true;
        finishLoadingIfReady();
      });
    } else {
      setDailyTherapistReports([]);
      finishLoadingIfReady();
    }

    return () => {
      unsubStore();
      if (typeof unsubTherapist === 'function') unsubTherapist();
    };
  }, [selectedDate, currentBrand, getCollectionPath, isTherapistModuleEnabled]);

  const { brandInfo, brandPrefix } = useMemo(() => {
    let id = "CYJ", name = "CYJ"; 
    if (currentBrand) {
      if (typeof currentBrand === 'string') id = currentBrand;
      else if (typeof currentBrand === 'object') { id = currentBrand.id || "CYJ"; name = currentBrand.name || currentBrand.label || id; }
    }
    const normalizedId = id.toLowerCase();
    if (normalizedId.includes("anniu") || normalizedId.includes("anew")) name = "安妞";
    else if (normalizedId.includes("yibo")) name = "伊啵";
    return { brandInfo: { id: normalizedId, name }, brandPrefix: name };
  }, [currentBrand]);

  const cleanName = useMemo(() => (name) => {
    if (!name) return "";
    let core = String(name).replace(new RegExp(`^(${brandPrefix}|CYJ|Anew|Yibo|安妞|伊啵)`, 'i'), '').trim();
    if (core === "新店") return "新店"; 
    return core.replace(/店$/, '').trim();
  }, [brandPrefix]);

  const selectedDateYearMonth = String(selectedDate || "").slice(0, 7);
  const lifecycleStateBrand = String(currentLifecycleMasterState?.brandId || "").toLowerCase();
  const lifecycleMaster = useMemo(() => {
    if (currentLifecycleMasterState?.ready !== true) return null;
    if (lifecycleStateBrand !== String(brandInfo.id || "").toLowerCase()) return null;
    if (!currentLifecycleMasterState?.data) return null;
    return normalizeLifecycleMaster(currentLifecycleMasterState.data, brandInfo.id);
  }, [currentLifecycleMasterState, lifecycleStateBrand, brandInfo.id]);
  const lifecycleReady = String(lifecycleMaster?.datasetStatus || "") === "READY";
  const lifecycleStateMatchesBrand = currentLifecycleMasterState?.ready === true &&
    lifecycleStateBrand === String(brandInfo.id || "").toLowerCase();
  const isLifecycleMasterLoading = !lifecycleStateMatchesBrand;
  const systemExclusionBrandId = String(systemExclusionState?.brandId || "").toLowerCase();
  const systemExclusionReady = systemExclusionState?.ready === true &&
    systemExclusionBrandId === String(brandInfo.id || "").toLowerCase();
  const isSystemExclusionLoading = !systemExclusionReady;
  const systemExcludedStoreSet = useMemo(() => new Set(
    systemExclusionReady
      ? (systemExclusionState?.stores || []).map(cleanName).filter(Boolean)
      : []
  ), [systemExclusionReady, systemExclusionState, cleanName]);
  const lifecycleExpectedStoreSet = useMemo(() => {
    if (!lifecycleReady || !selectedDateYearMonth) return new Set();
    return new Set(
      getLifecycleEligibleStoreEntries(lifecycleMaster, selectedDateYearMonth, { brandId: brandInfo.id, requireReady: true })
        .filter((entry) => isLifecycleEntryExpectedForDate(entry, selectedDate))
        .map((entry) => cleanName(entry.storeKey || entry.coreStoreName || entry.canonicalStoreName))
        .filter(Boolean)
    );
  }, [lifecycleMaster, lifecycleReady, selectedDateYearMonth, selectedDate, brandInfo.id, cleanName]);
  const isValidFormalStatus = isDailyObservedFormalStatus;

  const viewableDelegatedStores = useMemo(() => (
    (delegatedStores || []).filter((storeName) => {
      const core = cleanName(storeName);
      const permissions = delegationAccess?.storePermissions?.[core];
      return permissions ? permissions.viewOperations === true : true;
    })
  ), [delegatedStores, delegationAccess, cleanName]);

  const operationAccessibleStores = useMemo(() => (
    [...new Set([...(officialStores || []), ...viewableDelegatedStores].map(cleanName).filter(Boolean))]
  ), [officialStores, viewableDelegatedStores, cleanName]);

  const hasDelegationAccessProfile = Boolean(
    delegationAccess && (delegationAccess.role || delegationAccess.storePermissions || delegationAccess.accessibleStores)
  );

  const baseVisibleStores = useMemo(() => {
    if (userRole === 'director' || userRole === 'trainer' || userRole === 'therapist' || userRole === 'master') {
      return [...new Set(Object.values(managers || {}).flat().map(cleanName).filter(Boolean))];
    }
    if ((userRole === 'manager' || userRole === 'store') && currentUser) {
      const delegatedAwareStores = (hasDelegationAccessProfile ? operationAccessibleStores : accessibleStores).map(cleanName).filter(Boolean);
      if (delegatedAwareStores.length > 0) return [...new Set(delegatedAwareStores)];
      if (userRole === 'manager') return [...new Set((managers[currentUser.name] || []).map(cleanName).filter(Boolean))];
      return [...new Set((currentUser.stores || [currentUser.storeName]).map(cleanName).filter(Boolean))];
    }
    return []; 
  }, [userRole, currentUser, managers, accessibleStores, operationAccessibleStores, hasDelegationAccessProfile, cleanName]);

  const periodVisibleStores = useMemo(() => baseVisibleStores.filter(storeName => storeExistsInPeriod({ lifecycleState: currentLifecycleMasterState, brandId: brandInfo.id, storeName, endMonth: selectedDateYearMonth })), [baseVisibleStores, currentLifecycleMasterState, brandInfo.id, selectedDateYearMonth]);

  const allAccessibleStoreOptions = useMemo(() => (
    [...new Set(periodVisibleStores)]
      .sort((a, b) => String(a).localeCompare(String(b), 'zh-Hant', { numeric: true, sensitivity: 'base' }))
      .map((storeCore) => `${brandPrefix}${storeCore}店`)
  ), [periodVisibleStores, brandPrefix]);

  const officialStoreCoreSet = useMemo(
    () => new Set((officialStores || []).map(cleanName).filter(Boolean)),
    [officialStores, cleanName]
  );

  const delegatedStoreCoreSet = useMemo(
    () => new Set((viewableDelegatedStores || []).map(cleanName).filter(Boolean)),
    [viewableDelegatedStores, cleanName]
  );

  const officialStoresForDropdown = useMemo(
    () => allAccessibleStoreOptions.filter((storeName) => officialStoreCoreSet.has(cleanName(storeName))),
    [allAccessibleStoreOptions, officialStoreCoreSet, cleanName]
  );

  const delegatedStoresForDropdown = useMemo(
    () => allAccessibleStoreOptions.filter((storeName) => delegatedStoreCoreSet.has(cleanName(storeName))),
    [allAccessibleStoreOptions, delegatedStoreCoreSet, cleanName]
  );

  const delegatedStoreDetailsByCore = useMemo(() => {
    const details = {};
    delegatedStoresForDropdown.forEach((storeName) => {
      const core = cleanName(storeName);
      const delegation = typeof getActiveDelegationForStore === 'function'
        ? getActiveDelegationForStore(core, null, 'viewOperations')
        : null;
      details[core] = delegation ? {
        id: delegation.id || '',
        principalName: delegation.principalName || '',
        delegateName: delegation.delegateName || '',
        endDate: delegation.endDate || '',
      } : null;
    });
    return details;
  }, [delegatedStoresForDropdown, getActiveDelegationForStore, cleanName]);

  const groupedStoresForFilter = useMemo(() => {
    const groups = {};
    const availableSet = new Set(periodVisibleStores.map(s => `${brandPrefix}${s}店`));
    sortManagersByOrgOrder(managers, null, managerOrder).forEach((mgrName) => {
        const rawStores = managers?.[mgrName] || [];
        const mgrValidStores = [];
        (rawStores || []).forEach(rs => {
            const fullName = `${brandPrefix}${cleanName(rs)}店`;
            if (availableSet.has(fullName) && !mgrValidStores.includes(fullName)) mgrValidStores.push(fullName);
        });
        if (mgrValidStores.length > 0) groups[mgrName] = sortStoresByOrgOrder(managers, mgrValidStores, brandPrefix, managerOrder);
    });
    return groups;
  }, [managers, managerOrder, periodVisibleStores, cleanName, brandPrefix]);

  const availableStoresForDropdown = useMemo(() => {
    if ((userRole === 'manager' || userRole === 'store') && currentUser) return allAccessibleStoreOptions;
    if (selectedManager && groupedStoresForFilter[selectedManager]) return groupedStoresForFilter[selectedManager];
    return sortStoresByOrgOrder(managers, Object.values(groupedStoresForFilter).flat(), brandPrefix, managerOrder);
  }, [selectedManager, groupedStoresForFilter, managers, brandPrefix, managerOrder, userRole, currentUser, allAccessibleStoreOptions]);

  useEffect(() => {
    if (!selectedStore) return;
    const allowed = new Set(availableStoresForDropdown.map(cleanName));
    if (!allowed.has(cleanName(selectedStore))) setSelectedStore('');
  }, [selectedStore, availableStoresForDropdown, cleanName]);

  const effectiveStores = useMemo(() => {
    if (selectedStore) return [cleanName(selectedStore)];
    if (selectedManager) return (groupedStoresForFilter[selectedManager] || []).map(cleanName).filter(Boolean);
    return periodVisibleStores;
  }, [periodVisibleStores, selectedStore, selectedManager, groupedStoresForFilter, cleanName]);

  const dailyData = useMemo(() => {
    if (!lifecycleReady) {
      return {
        list: [],
        totals: { cash: null, accrual: null, traffic: null, newCustomers: null, skincare: null },
        reportedCount: 0,
        totalCount: 0,
        dataComplete: false,
        lifecycleReady: false,
      };
    }

    const storeDataMap = {};
    const presentationStores = (effectiveStores || []).filter((storeName) => {
      const core = cleanName(storeName);
      if (!core || !lifecycleExpectedStoreSet.has(core)) return false;
      return !systemExcludedStoreSet.has(core);
    });

    presentationStores.forEach((storeName) => {
      const core = cleanName(storeName);
      const delegationDetail = delegatedStoreDetailsByCore[core] || null;
      storeDataMap[core] = {
        storeName: core,
        isReported: false,
        isDelegated: delegatedStoreCoreSet.has(core),
        delegationDetail,
        cash: null,
        cashStatus: KPI_VALUE_STATUS.FIELD_MISSING,
        accrual: null,
        accrualStatus: KPI_VALUE_STATUS.FIELD_MISSING,
        traffic: 0,
        newCustomers: 0,
        newCustomerSales: 0,
        skincareSales: 0,
        reports: [],
      };
    });

    (dailyStoreReports || []).forEach((report) => {
      const core = cleanName(report.storeName);
      if (!storeDataMap[core]) return;
      storeDataMap[core].reports.push(report);
    });

    Object.values(storeDataMap).forEach((store) => {
      if (!store.reports.length) return;
      const formal = aggregateFormalMetrics(brandInfo.id, store.reports);
      store.isReported = true;
      store.cash = formal.formalNetCash;
      store.cashStatus = formal.formalNetCashStatus;
      store.accrual = formal.formalAccrual;
      store.accrualStatus = formal.formalAccrualStatus;
      store.traffic = store.reports.reduce((sum, row) => sum + Number(row?.traffic || 0), 0);
      store.newCustomers = store.reports.reduce((sum, row) => sum + Number(row?.newCustomers || 0), 0);
      store.newCustomerSales = store.reports.reduce((sum, row) => sum + Number(row?.newCustomerSales ?? row?.newCustomerRevenue ?? 0), 0);
      store.skincareSales = store.reports.reduce((sum, row) => sum + Number(row?.skincareSales || 0), 0);
    });

    let list = Object.values(storeDataMap);

    // Reporting completeness 與 observed actual 分離：
    // 尚未回報店家只影響 completeness warning，不把已知 KPI 全部抹成 N/A。
    // 若已回報文件本身 Formal KPI invalid，仍 fail closed，避免把壞資料當成有效累計。
    const observed = buildDailyObservedTotals(list);

    list.sort((a, b) => {
      if (!a.isReported && b.isReported) return 1;
      if (a.isReported && !b.isReported) return -1;
      const aValue = a?.[sortConfig.key];
      const bValue = b?.[sortConfig.key];
      const aMissing = aValue === null || aValue === undefined || !Number.isFinite(Number(aValue));
      const bMissing = bValue === null || bValue === undefined || !Number.isFinite(Number(bValue));
      if (aMissing || bMissing) {
        if (aMissing && bMissing) return 0;
        return aMissing ? 1 : -1;
      }
      if (sortConfig.direction === 'asc') return Number(aValue) - Number(bValue);
      return Number(bValue) - Number(aValue);
    });

    let currentRank = 1;
    list = list.map((item) => ({
      ...item,
      rank: item.isReported && isValidFormalStatus(item.cashStatus) ? currentRank++ : "-",
    }));

    return {
      list,
      totals: observed.totals,
      reportedCount: observed.reportedCount,
      totalCount: observed.totalCount,
      dataComplete: observed.dataComplete,
      lifecycleReady: true,
    };
  }, [
    dailyStoreReports,
    effectiveStores,
    cleanName,
    brandInfo.id,
    sortConfig,
    systemExcludedStoreSet,
    delegatedStoreCoreSet,
    delegatedStoreDetailsByCore,
    lifecycleReady,
    lifecycleExpectedStoreSet,
  ]);

  const therapistDailyData = useMemo(() => {
    let totalRev = 0, newRev = 0, oldRev = 0, returnRev = 0, newCount = 0;
    const list = [];

    // 改用精準抓取的 dailyTherapistReports
    dailyTherapistReports.forEach(r => {
      const cName = cleanName(r.storeName);

      if (systemExcludedStoreSet.has(cName)) return;
      if (!effectiveStores.includes(cName)) return;

      const total = Number(r.totalRevenue) || 0;
      const newR = Number(r.newCustomerRevenue) || 0;
      const oldR = Number(r.oldCustomerRevenue) || 0;
      const ret = Number(r.returnRevenue) || 0;
      const nC = Number(r.newCustomerCount) || 0;

      totalRev += total; newRev += newR; oldRev += oldR; returnRev += ret; newCount += nC;

      list.push({
        id: r.therapistId,
        name: r.therapistName,
        storeName: cName,
        totalRevenue: total,
        newCustomerRevenue: newR,
        oldCustomerRevenue: oldR,
        returnRevenue: ret,
        newCustomerCount: nC,
        newCustomerClosings: Number(r.newCustomerClosings) || 0,
      });
    });

    list.sort((a, b) => {
      if (therapistSortConfig.direction === 'asc') return a[therapistSortConfig.key] - b[therapistSortConfig.key];
      return b[therapistSortConfig.key] - a[therapistSortConfig.key];
    });

    list.forEach((t, i) => {
      t.rank = i + 1;
      t.isSystemStaff = therapists && Array.isArray(therapists) && therapists.some(st => st.id === t.id);
    });

    return {
      list,
      totals: { totalRev, newRev, oldRev, returnRev, newCount },
      reportedCount: list.length
    };
  }, [dailyTherapistReports, effectiveStores, systemExcludedStoreSet, cleanName, therapists, therapistSortConfig]);

  const isFiniteKpi = (value) => typeof value === "number" && Number.isFinite(value);
  const formatMoneyOrNA = (value, status = "") => (
    isFiniteKpi(value)
      ? fmtMoney(value)
      : resolveKpiPresentationLabel({ status, fallback: "尚無資料" })
  );
  const formatNumberOrNA = (value, status = "") => (
    isFiniteKpi(value)
      ? fmtNum(value)
      : resolveKpiPresentationLabel({ status, fallback: "尚無資料" })
  );

  const handleSort = (key) => setSortConfig(prev => ({ key, direction: prev.key === key && prev.direction === 'desc' ? 'asc' : 'desc' }));
  const handleTherapistSort = (key) => setTherapistSortConfig(prev => ({ key, direction: prev.key === key && prev.direction === 'desc' ? 'asc' : 'desc' }));

  const toggleExclusion = (store) => setLocalExclusions(prev => prev.includes(store) ? prev.filter(s => s !== store) : [...prev, store]);

  const saveConfig = async () => {
    const success = await handleUpdateAuditExclusions(localExclusions);
    if (success) {
      setIsConfigModalOpen(false);
      if(showToast) showToast("店家排除設定已更新", "success");
    } else {
      if(showToast) showToast("更新失敗，請稍後再試", "error");
    }
  };

  const hasDelegatedStores = delegatedStoresForDropdown.length > 0;
  const isScopedOperator = userRole === 'manager' || userRole === 'store';
  const canChooseStore = (
    userRole === 'director' ||
    userRole === 'trainer' ||
    userRole === 'manager' ||
    (userRole === 'store' && (availableStoresForDropdown.length > 1 || hasDelegatedStores))
  );

  const formatDelegationOptionLabel = (storeName) => {
    const detail = delegatedStoreDetailsByCore[cleanName(storeName)] || null;
    if (!detail) return `${storeName}（暫時托管）`;
    const owner = detail.principalName ? `原主管 ${detail.principalName}` : '暫時托管';
    const endDate = detail.endDate ? `至 ${detail.endDate.replace(/-/g, '/')}` : '';
    return `${storeName}（${owner}${endDate ? `・${endDate}` : ''}）`;
  };

  const MiniKpiCard = ({ title, value, icon: Icon, color, subText }) => (
    <div className="bg-white p-5 rounded-3xl border border-stone-100 shadow-sm hover:shadow-md transition-all relative overflow-hidden flex flex-col justify-between group">
      <div className={`absolute top-0 right-0 p-4 opacity-5 group-hover:opacity-10 transition-opacity ${color.text}`}><Icon size={80} className="transform translate-x-4 -translate-y-4" /></div>
      <div className="relative z-10 flex items-center gap-4 mb-3">
        <div className={`p-3.5 rounded-2xl ${color.bg} ${color.text} shadow-inner`}><Icon size={22} /></div>
        <p className="text-stone-500 text-xs font-bold uppercase tracking-wider">{title}</p>
      </div>
      <div className="relative z-10">
        <h3 className="text-3xl font-extrabold text-stone-800 font-mono tracking-tight">{value}</h3>
        {subText && <p className="text-xs text-stone-400 font-medium mt-2">{subText}</p>}
      </div>
    </div>
  );

  return (
    <ViewWrapper>
      <div className="space-y-6 pb-10 w-full min-w-0 relative">
        
        {/* 控制面板 */}
        <div className="bg-white p-4 md:p-5 rounded-3xl border border-stone-200 shadow-sm animate-in fade-in slide-in-from-top-2">
          <div className="flex flex-col xl:flex-row justify-between gap-5">
            
            <div className="flex flex-col sm:flex-row sm:items-center gap-4 md:gap-5 shrink-0">
              <div className="flex items-center gap-3">
                <div className={`p-2.5 rounded-2xl ${brandInfo.id.includes('anniu') ? 'bg-teal-50 text-teal-600' : brandInfo.id.includes('yibo') ? 'bg-purple-50 text-purple-600' : 'bg-amber-50 text-amber-600'}`}>
                  <Calendar size={24} />
                </div>
                <div>
                  <h1 className="text-xl md:text-2xl font-extrabold text-stone-800 tracking-tight">每日戰情看板</h1>
                  <p className="text-[11px] md:text-xs text-stone-400 font-bold tracking-wider uppercase mt-0.5">Daily Operations</p>
                </div>
              </div>

              {isTherapistModuleEnabled && userRole !== 'therapist' && userRole !== 'trainer' && (
                <>
                  <div className="hidden sm:block w-px h-10 bg-stone-100"></div>
                  <div className="bg-stone-100/80 p-1 rounded-2xl flex shadow-inner w-fit border border-stone-200/50">
                     <button onClick={() => setViewMode('store')} className={`px-4 md:px-5 py-2 rounded-xl text-sm font-bold flex items-center gap-2 transition-all duration-200 ${viewMode === 'store' ? 'bg-white text-stone-800 shadow-sm ring-1 ring-stone-200/50' : 'text-stone-500 hover:text-stone-700 hover:bg-stone-200/50'}`}><StoreIcon size={16}/> 門市營運</button>
                     <button onClick={() => setViewMode('therapist')} className={`px-4 md:px-5 py-2 rounded-xl text-sm font-bold flex items-center gap-2 transition-all duration-200 ${viewMode === 'therapist' ? 'bg-white text-stone-800 shadow-sm ring-1 ring-stone-200/50' : 'text-stone-500 hover:text-stone-700 hover:bg-stone-200/50'}`}><User size={16}/> 人員績效</button>
                  </div>
                </>
              )}
            </div>

            <div className="flex flex-wrap xl:flex-nowrap items-center gap-2 md:gap-3">
              <div className="w-full sm:w-auto min-w-[160px] z-20">
                <SmartDatePicker selectedDate={selectedDate} onDateSelect={setSelectedDate} maxDate={today} />
              </div>

              {canChooseStore && (
                <div className="flex items-center gap-2 w-full sm:w-auto">
                  {(userRole === 'director' || userRole === 'trainer') && (
                    <select value={systemExclusionReady ? selectedManager : ""}
                            disabled={!systemExclusionReady}
                            aria-busy={!systemExclusionReady} onChange={(e) => { setSelectedManager(e.target.value); setSelectedStore(""); }} className="flex-1 sm:flex-none px-4 py-2.5 border border-stone-200 rounded-xl text-sm font-bold text-stone-600 outline-none focus:border-amber-400 focus:ring-2 focus:ring-amber-100 bg-stone-50 hover:bg-white transition-all cursor-pointer disabled:cursor-wait disabled:text-stone-400 disabled:bg-stone-100 min-w-[110px]">
                        {systemExclusionReady ? (
                          <>

                      <option value="">全區</option>
                      {sortManagersByOrgOrder(managers, Object.keys(groupedStoresForFilter), managerOrder).map(m => <option key={m} value={m}>{m}區</option>)}
                                              </>
                        ) : (
                          <option value="">範圍同步中...</option>
                        )}
                        </select>
                  )}
                  <select value={systemExclusionReady ? selectedStore : ""}
                            disabled={!systemExclusionReady}
                            aria-busy={!systemExclusionReady} onChange={(e) => setSelectedStore(e.target.value)} className="flex-1 sm:flex-none px-4 py-2.5 border border-stone-200 rounded-xl text-sm font-bold text-stone-600 outline-none focus:border-amber-400 focus:ring-2 focus:ring-amber-100 bg-stone-50 hover:bg-white transition-all cursor-pointer disabled:cursor-wait disabled:text-stone-400 disabled:bg-stone-100 min-w-[150px]">
                        {systemExclusionReady ? (
                          <>

                    <option value="">
                      {isScopedOperator
                        ? (hasDelegatedStores ? "全部可管理店家" : (userRole === 'manager' ? "全區店家" : "我的店家"))
                        : (selectedManager ? "全區店家" : "顯示全區")}
                    </option>
                    {isScopedOperator ? (
                      <>
                        {officialStoresForDropdown.length > 0 && (
                          <optgroup label={userRole === 'manager' ? "正式轄區" : "正式店家"}>
                            {officialStoresForDropdown.map((storeName) => (
                              <option key={`official-${storeName}`} value={storeName}>{storeName}</option>
                            ))}
                          </optgroup>
                        )}
                        {delegatedStoresForDropdown.length > 0 && (
                          <optgroup label="暫時托管">
                            {delegatedStoresForDropdown.map((storeName) => (
                              <option key={`delegated-${storeName}`} value={storeName}>
                                {formatDelegationOptionLabel(storeName)}
                              </option>
                            ))}
                          </optgroup>
                        )}
                      </>
                    ) : (!selectedManager ? (
                      Object.entries(groupedStoresForFilter).map(([mgrName, stores]) => (
                        <optgroup key={mgrName} label={`${mgrName} 區`} className="font-bold text-stone-400 bg-stone-50">
                          {stores.map(s => (
                            <option key={s} value={s} className="font-medium text-stone-700 bg-white">{s}</option>
                          ))}
                        </optgroup>
                      ))
                    ) : (
                      availableStoresForDropdown.map(s => <option key={s} value={s} className="font-medium text-stone-700">{s}</option>)
                    ))}
                                            </>
                        ) : (
                          <option value="">店家範圍同步中...</option>
                        )}
                        </select>
                  
                  {(userRole === 'director' || userRole === 'trainer' || userRole === 'manager') && (
                    <button 
                      onClick={() => { setLocalExclusions(auditExclusions || []); setIsConfigModalOpen(true); }} 
                      className="p-2.5 bg-stone-50 text-stone-500 rounded-xl hover:bg-stone-200 hover:text-stone-700 transition-colors border border-stone-200 shadow-sm shrink-0"
                      title="設定不計算店家"
                    >
                      <Settings size={18}/>
                    </button>
                  )}
                </div>
              )}
            </div>

          </div>
        </div>

        {hasDelegatedStores && isScopedOperator && (
          <div className="flex flex-col gap-2 rounded-2xl border border-sky-100 bg-sky-50/70 px-4 py-3 text-sky-800 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-center gap-2 text-sm font-black">
              <Clock size={17} />
              <span>目前納入 {delegatedStoresForDropdown.length} 間暫時托管店家</span>
            </div>
            <p className="text-xs font-bold text-sky-600">本頁數據會合併正式與托管範圍；正式區績效歸屬維持原主管。</p>
          </div>
        )}

        {/* 載入中狀態 (改為局部載入) */}
        {(isLoading || isLifecycleMasterLoading || isSystemExclusionLoading) ? (
           <div className="flex h-64 items-center justify-center bg-white rounded-3xl border border-stone-200 shadow-sm">
             <Loader2 className="h-10 w-10 animate-spin text-stone-300" />
             <span className="ml-3 text-stone-400 font-bold">調閱單日戰情中...</span>
           </div>
        ) : (
          <>
            {/* 門市營運視圖 */}
            {viewMode === 'store' && (
              <div className="space-y-6 animate-in fade-in slide-in-from-bottom-4 duration-500 w-full min-w-0">
                <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4">
                  <MiniKpiCard title="單日現金總額" value={formatMoneyOrNA(dailyData.totals.cash)} icon={DollarSign} color={{bg: 'bg-amber-50', text: 'text-amber-600'}} subText={`${dailyData.dataComplete ? "全數完成" : "目前已回報累計"}｜已回報 ${dailyData.reportedCount} / 應回報 ${dailyData.totalCount} 店`} />
                  <MiniKpiCard title="單日權責總額" value={formatMoneyOrNA(dailyData.totals.accrual)} icon={CreditCard} color={{bg: 'bg-cyan-50', text: 'text-cyan-600'}} />
                  <MiniKpiCard title="單日操作人次" value={formatNumberOrNA(dailyData.totals.traffic)} icon={Users} color={{bg: 'bg-blue-50', text: 'text-blue-600'}} />
                  <MiniKpiCard title="單日新客數" value={formatNumberOrNA(dailyData.totals.newCustomers)} icon={Sparkles} color={{bg: 'bg-purple-50', text: 'text-purple-600'}} />
                </div>

                <div className="flex items-center gap-3 px-2">
                  <div className="flex-1 h-px bg-stone-200"></div>
                  <span className="text-xs font-bold text-stone-400 uppercase tracking-widest px-2 flex items-center gap-2">
                    回報狀態: {dailyData.reportedCount} / {dailyData.totalCount} 店 
                    {dailyData.reportedCount < dailyData.totalCount && <span className="text-rose-500 flex items-center gap-1"><AlertCircle size={14}/> 缺交提醒</span>}
                  </span>
                  <div className="flex-1 h-px bg-stone-200"></div>
                </div>

                <Card>
                  <div className="overflow-x-auto w-full pb-2">
                    <table className="w-full text-left border-collapse min-w-[800px] whitespace-nowrap">
                      <thead>
                        <tr className="text-xs font-bold text-stone-400 border-b border-stone-100 bg-stone-50/50">
                          <th className="p-4 w-16 text-center">排名</th>
                          <th className="p-4">門市名稱</th>
                          <th className="p-4 text-center cursor-pointer hover:bg-stone-100 transition-colors" onClick={() => handleSort('cash')}>
                            現金業績 {sortConfig.key === 'cash' && (sortConfig.direction === 'desc' ? '↓' : '↑')}
                          </th>
                          <th className="p-4 text-center cursor-pointer hover:bg-stone-100 transition-colors" onClick={() => handleSort('accrual')}>
                            權責業績 {sortConfig.key === 'accrual' && (sortConfig.direction === 'desc' ? '↓' : '↑')}
                          </th>
                          <th className="p-4 text-center cursor-pointer hover:bg-stone-100 transition-colors" onClick={() => handleSort('traffic')}>
                            操作客流 {sortConfig.key === 'traffic' && (sortConfig.direction === 'desc' ? '↓' : '↑')}
                          </th>
                          <th className="p-4 text-center cursor-pointer hover:bg-stone-100 transition-colors" onClick={() => handleSort('newCustomers')}>
                            新客數 {sortConfig.key === 'newCustomers' && (sortConfig.direction === 'desc' ? '↓' : '↑')}
                          </th>
                          <th className="p-4 text-center">保養品</th>
                        </tr>
                      </thead>
                      <tbody className="text-sm">
                        {dailyData.list.map((store) => (
                          <tr key={store.storeName} className={`border-b border-stone-50 transition-colors ${!store.isReported ? "bg-rose-50/30" : "hover:bg-stone-50"}`}>
                            <td className="p-4 text-center">
                              {!store.isReported ? (
                                <AlertCircle size={20} className="text-rose-400 mx-auto" />
                              ) : (
                                <span className={`inline-flex items-center justify-center w-8 h-8 rounded-full text-xs font-bold ${store.rank <= 3 ? "bg-amber-100 text-amber-700 ring-4 ring-amber-50" : "bg-stone-100 text-stone-500"}`}>
                                  {store.rank}
                                </span>
                              )}
                            </td>
                            <td className="p-4 font-bold text-stone-700">
                              <div className="flex flex-wrap items-center gap-2">
                                <span>{brandPrefix}{store.storeName}店</span>
                                {store.isDelegated && (
                                  <span
                                    title={`正式主管：${store.delegationDetail?.principalName || '未註記'}${store.delegationDetail?.endDate ? `｜托管至 ${store.delegationDetail.endDate}` : ''}`}
                                    className="rounded-full border border-sky-100 bg-sky-50 px-2 py-0.5 text-[10px] font-black text-sky-700"
                                  >
                                    暫時托管{store.delegationDetail?.endDate ? `至 ${store.delegationDetail.endDate.slice(5).replace('-', '/')}` : ''}
                                  </span>
                                )}
                                {!store.isReported && <span className="px-2 py-0.5 bg-rose-100 text-rose-600 text-[10px] rounded animate-pulse">未回報</span>}
                              </div>
                            </td>
                            
                            {store.isReported ? (
                              <>
                                <td className="p-4 text-center font-mono font-bold text-amber-600">{formatMoneyOrNA(store.cash, store.cashStatus)}</td>
                                <td className="p-4 text-center font-mono font-bold text-indigo-600">{formatMoneyOrNA(store.accrual, store.accrualStatus)}</td>
                                {/* ★ 修復：將操作客流與新客數改為純數字 fmtNum */}
                                <td className="p-4 text-center font-mono text-stone-600">{fmtNum(store.traffic)}</td>
                                <td className="p-4 text-center font-mono text-emerald-600">{fmtNum(store.newCustomers)}</td>
                                <td className="p-4 text-center font-mono text-stone-500">{fmtMoney(store.skincareSales)}</td>
                              </>
                            ) : (
                              <td colSpan="5" className="p-4 text-center text-rose-400 font-bold text-xs tracking-widest">
                                --- 無資料 / 等待回報中 ---
                              </td>
                            )}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </Card>
              </div>
            )}

            {/* 人員績效視圖 */}
            {isTherapistModuleEnabled && viewMode === 'therapist' && (
              <div className="space-y-6 animate-in fade-in slide-in-from-bottom-4 duration-500 w-full min-w-0">
                <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4">
                  <MiniKpiCard title="單日管理師總業績" value={fmtMoney(therapistDailyData.totals.totalRev)} icon={DollarSign} color={{bg: 'bg-indigo-50', text: 'text-indigo-600'}} />
                  <MiniKpiCard title="單日新客業績" value={fmtMoney(therapistDailyData.totals.newRev)} icon={Sparkles} color={{bg: 'bg-amber-50', text: 'text-amber-600'}} />
                  <MiniKpiCard title="單日舊客業績" value={fmtMoney(therapistDailyData.totals.oldRev)} icon={TrendingUp} color={{bg: 'bg-cyan-50', text: 'text-cyan-600'}} />
                  <MiniKpiCard title="單日退費總額" value={fmtMoney(therapistDailyData.totals.returnRev)} icon={FileWarning} color={{bg: 'bg-rose-50', text: 'text-rose-600'}} />
                </div>

                <div className="flex items-center gap-3 px-2">
                  <div className="flex-1 h-px bg-stone-200"></div>
                  <span className="text-xs font-bold text-stone-400 uppercase tracking-widest px-2 flex items-center gap-2">
                    今日回報人數: {therapistDailyData.reportedCount} 人
                  </span>
                  <div className="flex-1 h-px bg-stone-200"></div>
                </div>

                <Card>
                  <div className="overflow-x-auto w-full pb-2">
                    <table className="w-full text-left border-collapse min-w-[800px] whitespace-nowrap">
                      <thead>
                        <tr className="text-xs font-bold text-stone-400 border-b border-stone-100 bg-stone-50/50">
                          <th className="p-4 w-16 text-center">排名</th>
                          <th className="p-4">人員姓名</th>
                          <th className="p-4">門市名稱</th>
                          <th className="p-4 text-right cursor-pointer hover:bg-stone-100 transition-colors" onClick={() => handleTherapistSort('totalRevenue')}>
                            個人總業績 {therapistSortConfig.key === 'totalRevenue' && (therapistSortConfig.direction === 'desc' ? '↓' : '↑')}
                          </th>
                          <th className="p-4 text-right cursor-pointer hover:bg-stone-100 transition-colors" onClick={() => handleTherapistSort('newCustomerRevenue')}>
                            新客業績 {therapistSortConfig.key === 'newCustomerRevenue' && (therapistSortConfig.direction === 'desc' ? '↓' : '↑')}
                          </th>
                          <th className="p-4 text-right cursor-pointer hover:bg-stone-100 transition-colors" onClick={() => handleTherapistSort('oldCustomerRevenue')}>
                            舊客業績 {therapistSortConfig.key === 'oldCustomerRevenue' && (therapistSortConfig.direction === 'desc' ? '↓' : '↑')}
                          </th>
                          <th className="p-4 text-right cursor-pointer hover:bg-stone-100 text-rose-400 transition-colors" onClick={() => handleTherapistSort('returnRevenue')}>
                            當日退費 {therapistSortConfig.key === 'returnRevenue' && (therapistSortConfig.direction === 'desc' ? '↓' : '↑')}
                          </th>
                          <th className="p-4 text-center cursor-pointer hover:bg-stone-100 transition-colors" onClick={() => handleTherapistSort('newCustomerCount')}>
                            新客人數 {therapistSortConfig.key === 'newCustomerCount' && (therapistSortConfig.direction === 'desc' ? '↓' : '↑')}
                          </th>
                        </tr>
                      </thead>
                      <tbody className="text-sm">
                        {therapistDailyData.list.filter(t => userRole !== 'therapist' || t.id === currentUser?.id).map((t) => (
                          <tr key={t.id} className={`border-b border-stone-50 transition-colors hover:bg-stone-50 ${currentUser?.id === t.id ? "bg-indigo-50 hover:bg-indigo-100" : ""}`}>
                            <td className="p-4 text-center">
                               <span className={`inline-flex items-center justify-center w-8 h-8 rounded-full text-xs font-bold ${t.rank <= 3 ? "bg-amber-100 text-amber-700 ring-4 ring-amber-50" : "bg-stone-100 text-stone-500"}`}>
                                 {t.rank}
                               </span>
                            </td>
                            <td className="p-4 font-bold text-stone-700 flex flex-wrap items-center gap-2">
                               {t.name}
                               {!t.isSystemStaff && <span className="text-[10px] bg-stone-100 text-stone-500 px-1.5 py-0.5 rounded font-bold border border-stone-200">支援/離職</span>}
                               {currentUser?.id === t.id && <span className="px-2 py-0.5 bg-indigo-200 text-indigo-700 text-[10px] rounded-full">ME</span>}
                            </td>
                            <td className="p-4 text-stone-500">{brandPrefix}{t.storeName}店</td>
                            <td className="p-4 text-right font-mono font-bold text-indigo-600">{fmtMoney(t.totalRevenue)}</td>
                            <td className="p-4 text-right font-mono text-stone-600">{fmtMoney(t.newCustomerRevenue)}</td>
                            <td className="p-4 text-right font-mono text-stone-600">{fmtMoney(t.oldCustomerRevenue)}</td>
                            <td className="p-4 text-right font-mono text-rose-500">{fmtMoney(t.returnRevenue)}</td>
                            {/* ★ 人員視圖的「新客人數」已確認是 fmtNum，維持不變 */}
                            <td className="p-4 text-center font-mono text-emerald-600">{fmtNum(t.newCustomerCount)}</td>
                          </tr>
                        ))}
                        {therapistDailyData.list.length === 0 && (
                          <tr><td colSpan="8" className="p-8 text-center text-stone-400 font-bold">目前無相關人員資料</td></tr>
                        )}
                      </tbody>
                    </table>
                  </div>
                </Card>
              </div>
            )}
          </>
        )}
      </div>

      {isConfigModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4 animate-in fade-in duration-200">
          <div className="bg-white w-full max-w-lg rounded-2xl shadow-2xl overflow-hidden flex flex-col max-h-[90vh]">
            
            <div className="bg-stone-800 text-white p-4 font-bold text-lg flex justify-between items-center shrink-0">
              <span className="flex items-center gap-2"><Ban size={20} className="text-rose-400"/> 設定不計算店家</span>
              <button onClick={() => setIsConfigModalOpen(false)} className="hover:bg-white/10 p-1 rounded-lg transition-colors">
                <X size={20}/>
              </button>
            </div>
            
            <div className="p-6 overflow-y-auto space-y-6">
              {Object.entries(managers).map(([mgr, stores]) => {
                const cleanStores = stores.map(cleanName).filter(Boolean);
                if (cleanStores.length === 0) return null;
                
                return (
                  <div key={mgr}>
                    <h4 className="font-bold text-stone-400 text-xs uppercase mb-2 ml-1">{mgr} 區</h4>
                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                      {cleanStores.map(store => {
                        const isExcluded = localExclusions.includes(store);
                        return (
                          <button
                            key={store}
                            onClick={() => toggleExclusion(store)}
                            className={`px-3 py-2 rounded-xl text-sm font-bold border-2 transition-all flex items-center justify-center gap-2 ${
                              isExcluded 
                                ? "bg-rose-50 border-rose-500 text-rose-600 shadow-sm" 
                                : "bg-white border-stone-200 text-stone-500 hover:border-stone-400"
                            }`}
                          >
                            {isExcluded && <CheckCircle size={14}/>}
                            {store}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>
            
            <div className="p-4 border-t border-stone-100 bg-white shrink-0 flex justify-end gap-3">
              <button onClick={() => setIsConfigModalOpen(false)} className="px-6 py-2.5 rounded-xl font-bold text-stone-500 hover:bg-stone-50 transition-colors">取消</button>
              <AsyncActionButton onClick={saveConfig} className="px-6 py-2.5 rounded-xl font-bold bg-stone-800 text-white hover:bg-stone-700 shadow-lg flex items-center gap-2 transition-colors" loadingText="儲存中…">
                <Save size={18}/> 儲存設定
              </AsyncActionButton>
            </div>
            
          </div>
        </div>
      )}

    </ViewWrapper>
  );
};

export default DailyView;
