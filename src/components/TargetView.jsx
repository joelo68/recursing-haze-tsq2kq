// src/components/TargetView.jsx
import React, { useState, useContext, useEffect, useMemo } from "react";
import { 
  Save, Calendar, Store, DollarSign, CreditCard, TrendingUp, Lock, Unlock, CheckCircle, Star, X 
} from "lucide-react";
import { doc, documentId, getDocs, onSnapshot, query, where, writeBatch, serverTimestamp, deleteField } from "firebase/firestore";

import { db, appId } from "../config/firebase";
import { AppContext } from "../AppContext";
import { ViewWrapper, Card } from "./SharedUI";
import { formatNumber, sortManagerNames, sortStoreNames, sortManagersByOrgOrder, sortStoresByOrgOrder } from "../utils/helpers";
import TargetNumberInput from "./TargetNumberInput";
import { storeExistsInPeriod } from "../utils/storePeriodVisibility.js";
import { KPI_VALUE_STATUS, validBaseTarget, validChallengeTarget } from "../utils/kpiContracts";

// 年度目標頁面的店名正規化需與 App / DailyView 的既有規則一致。
// 「新店」是地名本體，不能把最後一個「店」當成一般門市後綴移除。
const TARGET_STORE_BRAND_PATTERN = /^(DRCYJ|DR\.CYJ|CYJ|Anew\s*\(安妞\)|Yibo\s*\(伊啵\)|安妞|伊啵|Anew|Yibo|Ann)\s*/i;

const normalizeTargetStoreCore = (value = "") => {
  let core = String(value || "")
    .trim()
    .replace(TARGET_STORE_BRAND_PATTERN, "")
    .replace(/[　\s]+/g, "")
    .trim();

  if (core === "新店") return "新店";
  return core.replace(/店$/, "").trim();
};

const formatTargetStoreName = (value, brandPrefix) => {
  const core = normalizeTargetStoreCore(value);
  return core ? `${brandPrefix}${core}店` : "";
};

// Batch 5E final acceptance:
// Raw monthly target 的 explicit numeric 0 是已設定 VALID_ZERO，不可在重新載入時被 > 0 判斷吃掉。
// missing/null/blank 才回到空 input；configured 0 必須回到真正的 "0" value。
const formatBaseTargetInputValue = (row = null, field = "") => {
  if (!row || !field || !Object.prototype.hasOwnProperty.call(row, field)) return "";
  const result = validBaseTarget(row[field]);
  if (!result.valid) return "";
  return result.value === 0 ? "0" : formatNumber(result.value);
};

const hasConfiguredBaseTarget = (row = null) => {
  if (!row || typeof row !== "object") return false;
  return validBaseTarget(row.cashTarget).valid || validBaseTarget(row.accrualTarget).valid;
};

const createEmptyMonthTargets = () => Array.from({ length: 12 }, (_, i) => ({
  month: i + 1,
  cashTarget: "",
  accrualTarget: "",
  challengeCashTarget: "",
  challengeAccrualTarget: "",
  isUnlocked: false,
  isChallengeExpanded: false,
  isDirty: false,
}));

const TargetView = () => {
  const { 
    userRole, 
    managers, managerOrder, 
    currentUser, 
    showToast, 
    logActivity,
    getCollectionPath,
    currentBrand,
    isOnline,
    isLowPowerMode,
    trackTargetEditorRead, currentLifecycleMasterState, canEditStoreReport,
  } = useContext(AppContext);

  const currentYear = new Date().getFullYear();
  const [selectedYear, setSelectedYear] = useState(currentYear);
  const [selectedManager, setSelectedManager] = useState("");
  const [selectedStore, setSelectedStore] = useState("");
  const [isSaving, setIsSaving] = useState(false);
  const [budgets, setBudgets] = useState({});
  const [targetReadState, setTargetReadState] = useState({ scopeKey: "", status: "idle", error: "", loaded: false });
  const [isPageVisible, setIsPageVisible] = useState(() => (
    typeof document === "undefined" ? true : document.visibilityState !== "hidden"
  ));

  const [monthTargets, setMonthTargets] = useState(createEmptyMonthTargets);

  const brandPrefix = useMemo(() => {
    let name = "CYJ";
    if (currentBrand) {
      const id = typeof currentBrand === 'string' ? currentBrand : (currentBrand.id || "CYJ");
      const normalizedId = id.toLowerCase();
      
      if (normalizedId.includes("anniu") || normalizedId.includes("anew")) {
        name = "安妞";
      } else if (normalizedId.includes("yibo")) {
        name = "伊啵";
      } else {
        name = "CYJ";
      }
    }
    return name;
  }, [currentBrand]);

  useEffect(() => {
    if (typeof document === "undefined") return undefined;
    const syncVisibility = () => setIsPageVisible(document.visibilityState !== "hidden");
    syncVisibility();
    document.addEventListener("visibilitychange", syncVisibility);
    return () => document.removeEventListener("visibilitychange", syncVisibility);
  }, []);


  const availableStores = useMemo(() => {
    // 先用 org_structure 的原始店名排序，再轉成顯示名稱。
    // 這可避免「CYJ新店店」經共用排序 helper 正規化後改變既有 org 順序。
    const sortThenFormat = (stores = []) =>
      sortStoresByOrgOrder(managers, stores, brandPrefix, managerOrder)
        .filter((storeName) => storeExistsInPeriod({ lifecycleState: currentLifecycleMasterState, brandId: currentBrand?.id, storeName, endMonth: `${selectedYear}-12` }))
        .filter((storeName) => !["manager", "store"].includes(userRole) || typeof canEditStoreReport !== "function" || canEditStoreReport(storeName, "viewOperations") || canEditStoreReport(storeName, "editTargets"))
        .map((storeName) => formatTargetStoreName(storeName, brandPrefix))
        .filter(Boolean);

    if (userRole === "director" || userRole === "trainer")
      return selectedManager
        ? sortThenFormat(managers[selectedManager] || [])
        : [];

    if (userRole === "manager")
      return sortThenFormat(Object.values(managers).flat());

    if (userRole === "store" && currentUser)
      return sortThenFormat(currentUser.stores || [currentUser.storeName]);

    return [];
  }, [selectedManager, managers, managerOrder, currentUser, userRole, brandPrefix, currentLifecycleMasterState, currentBrand, selectedYear, canEditStoreReport]);

  useEffect(() => {
    if (selectedStore && !availableStores.includes(selectedStore)) {
      setSelectedStore("");
    }

    if (userRole === "store" && currentUser) {
      const myStores = currentUser.stores || [currentUser.storeName];
      if (myStores.length > 0) {
        const rawCore = normalizeTargetStoreCore(myStores[0]);
        const fullName = formatTargetStoreName(myStores[0], brandPrefix);

        const foundMgr = Object.keys(managers).find((mgr) =>
          (managers[mgr] || []).some((storeName) => normalizeTargetStoreCore(storeName) === rawCore)
        );
        if (foundMgr) setSelectedManager(foundMgr);

        if (availableStores.includes(fullName)) setSelectedStore(fullName);
      }
    } else if (userRole === "manager" && currentUser) {
      setSelectedManager(currentUser.name);
    }
  }, [userRole, currentUser, managers, managerOrder, brandPrefix, availableStores]); 

  // 舊版 TargetView 曾把「CYJ新店店」錯寫成「CYJ新店」。
  // 讀取時仍保留 legacy fallback，避免尚未整理的歷史年份突然看不到資料；
  // 但任何新的解鎖 / 儲存寫入都必須使用 canonical key，禁止舊 key 再次被建立。
  const getCanonicalTargetStoreName = (storeName = "") => {
    const core = normalizeTargetStoreCore(storeName);
    if (!core) return "";

    // ★ CYJ「新店」的正式名稱固定為「CYJ新店店」。
    // 其他品牌 / 其他門市維持目前既有格式，不擴大變更範圍。
    if (brandPrefix === "CYJ" && core === "新店") return "CYJ新店店";

    return formatTargetStoreName(storeName, brandPrefix) || String(storeName || "").trim();
  };

  const getCanonicalTargetBudgetKey = (storeName, year, month) => {
    const canonicalStoreName = getCanonicalTargetStoreName(storeName);
    return `${canonicalStoreName}_${year}_${month}`;
  };

  const getLegacyCyjNewStoreBudgetKey = (storeName, year, month) => {
    if (brandPrefix !== "CYJ" || normalizeTargetStoreCore(storeName) !== "新店") return "";
    return `CYJ新店_${year}_${month}`;
  };

  const resolveTargetBudgetReadKey = (storeName, year, month) => {
    const canonicalKey = getCanonicalTargetBudgetKey(storeName, year, month);
    if (budgets?.[canonicalKey]) return canonicalKey;

    const legacyKey = getLegacyCyjNewStoreBudgetKey(storeName, year, month);
    if (legacyKey && budgets?.[legacyKey]) return legacyKey;

    return canonicalKey;
  };

  const canonicalTargetPrefix = selectedStore
    ? getCanonicalTargetBudgetKey(selectedStore, selectedYear, 1).replace(/_1$/, "_")
    : "";
  const legacyTargetPrefix = selectedStore
    ? getLegacyCyjNewStoreBudgetKey(selectedStore, selectedYear, 1).replace(/_1$/, "_")
    : "";
  const targetReadBrandKey = typeof currentBrand === "string"
    ? currentBrand
    : (currentBrand?.id || brandPrefix);
  const targetReadScopeKey = canonicalTargetPrefix
    ? `${targetReadBrandKey}|${canonicalTargetPrefix}`
    : "";

  const targetReadReady = Boolean(
    targetReadScopeKey &&
    targetReadState.scopeKey === targetReadScopeKey &&
    targetReadState.status === "ready"
  );

  const targetReadHydrated = Boolean(
    targetReadScopeKey &&
    targetReadState.scopeKey === targetReadScopeKey &&
    targetReadState.loaded
  );

  // P2 Read Optimization：年度目標編輯器不再讀整個 monthly_targets collection。
  // canonical Raw 只保留「選定店家 × 選定年份」document-id prefix 的單一 live query；
  // CYJ 新店歷史 alias 只做一次 bounded one-shot fallback，canonical 永遠優先。
  useEffect(() => {
    setBudgets({});
    setTargetReadState({
      scopeKey: targetReadScopeKey,
      status: targetReadScopeKey ? "loading" : "idle",
      error: "",
      loaded: false,
    });
  }, [targetReadScopeKey]);

  useEffect(() => {
    if (!targetReadScopeKey || !selectedStore) return undefined;

    if (!isPageVisible || !isOnline || isLowPowerMode) {
      setTargetReadState((previous) => ({
        ...previous,
        scopeKey: targetReadScopeKey,
        status: "paused",
        error: "",
      }));
      return undefined;
    }

    let cancelled = false;
    let canonicalRows = {};
    let legacyRows = {};
    let canonicalReady = false;

    const buildPrefixQuery = (prefix) => query(
      getCollectionPath("monthly_targets"),
      where(documentId(), ">=", prefix),
      where(documentId(), "<=", `${prefix}\uf8ff`)
    );
    let legacyReady = !legacyTargetPrefix;

    setTargetReadState((previous) => ({
      ...previous,
      scopeKey: targetReadScopeKey,
      status: "loading",
      error: "",
    }));

    const publishRows = () => {
      if (cancelled) return;
      setBudgets({ ...legacyRows, ...canonicalRows });
      if (canonicalReady && legacyReady) {
        setTargetReadState({ scopeKey: targetReadScopeKey, status: "ready", error: "", loaded: true });
      }
    };

    const canonicalQuery = buildPrefixQuery(canonicalTargetPrefix);
    const unsubscribe = onSnapshot(
      canonicalQuery,
      (budgetSnap) => {
        if (cancelled) return;
        const nextCanonicalRows = {};
        budgetSnap.docs.forEach((targetDoc) => {
          nextCanonicalRows[targetDoc.id] = targetDoc.data();
        });
        canonicalRows = nextCanonicalRows;
        canonicalReady = true;
        trackTargetEditorRead?.("live", budgetSnap);
        publishRows();
      },
      (error) => {
        if (cancelled) return;
        console.error("monthly_targets scoped 即時監聽失敗:", error);
        setTargetReadState({
          scopeKey: targetReadScopeKey,
          status: "error",
          error: "目標資料同步失敗，請重新整理後再試",
          loaded: false,
        });
      }
    );

    if (legacyTargetPrefix) {
      getDocs(buildPrefixQuery(legacyTargetPrefix))
        .then((legacySnap) => {
          if (cancelled) return;
          const nextLegacyRows = {};
          legacySnap.docs.forEach((targetDoc) => {
            nextLegacyRows[targetDoc.id] = targetDoc.data();
          });
          legacyRows = nextLegacyRows;
          legacyReady = true;
          trackTargetEditorRead?.("legacy-fallback", legacySnap);
          publishRows();
        })
        .catch((error) => {
          if (cancelled) return;
          console.error("CYJ新店 legacy monthly_targets fallback 讀取失敗:", error);
          setTargetReadState({
            scopeKey: targetReadScopeKey,
            status: "error",
            error: "歷史目標相容資料同步失敗，已停止編輯以避免覆寫",
            loaded: false,
          });
        });
    }

    return () => {
      cancelled = true;
      try { unsubscribe?.(); } catch (error) { console.warn("monthly_targets scoped unsubscribe failed", error); }
    };
  }, [
    targetReadScopeKey,
    canonicalTargetPrefix,
    legacyTargetPrefix,
    selectedStore,
    getCollectionPath,
    isPageVisible,
    isOnline,
    isLowPowerMode,
    trackTargetEditorRead,
  ]);

  useEffect(() => {
    if (!selectedStore || !targetReadHydrated) {
      setMonthTargets(createEmptyMonthTargets());
      return;
    }

    const newTargets = Array.from({ length: 12 }, (_, i) => {
      const month = i + 1;
      const key = resolveTargetBudgetReadKey(selectedStore, selectedYear, month);
      const existing = budgets[key];
      const hasChallenge = existing && (existing.challengeCashTarget > 0 || existing.challengeAccrualTarget > 0);
      
      return {
        month,
        cashTarget: formatBaseTargetInputValue(existing, "cashTarget"),
        accrualTarget: formatBaseTargetInputValue(existing, "accrualTarget"),
        challengeCashTarget: existing && existing.challengeCashTarget > 0 ? formatNumber(existing.challengeCashTarget) : "",
        challengeAccrualTarget: existing && existing.challengeAccrualTarget > 0 ? formatNumber(existing.challengeAccrualTarget) : "",
        isUnlocked: existing ? !!existing.isUnlocked : false,
        isChallengeExpanded: !!hasChallenge,
        isDirty: false,
      };
    });
    
    setMonthTargets(newTargets);
  }, [selectedStore, selectedYear, budgets, targetReadHydrated]);

  const isDataLockedForStore = (monthIndex) => {
    if (monthTargets[monthIndex].isUnlocked) {
        return false;
    }
    const month = monthIndex + 1;
    const key = resolveTargetBudgetReadKey(selectedStore, selectedYear, month);
    const existing = budgets[key];
    return hasConfiguredBaseTarget(existing);
  };

  const isInputDisabled = (monthIndex) => {
    if (!targetReadReady) return true;
    if (["manager", "store"].includes(userRole) && typeof canEditStoreReport === "function" && !canEditStoreReport(selectedStore, "editTargets")) return true;
    if (!storeExistsInPeriod({ lifecycleState: currentLifecycleMasterState, brandId: currentBrand?.id, storeName: selectedStore, endMonth: `${selectedYear}-${String(monthIndex + 1).padStart(2, "0")}` })) return true;
    if (userRole === "director" || userRole === "manager" || userRole === "trainer") {
      return false; 
    }
    return isDataLockedForStore(monthIndex);
  };

  const handleUnlock = async (monthIndex) => {
    if (["manager", "store"].includes(userRole) && typeof canEditStoreReport === "function" && !canEditStoreReport(selectedStore, "editTargets")) {
      showToast("您沒有此門市的目標調整權限", "error");
      return;
    }
    if (!storeExistsInPeriod({ lifecycleState: currentLifecycleMasterState, brandId: currentBrand?.id, storeName: selectedStore, endMonth: `${selectedYear}-${String(monthIndex + 1).padStart(2, "0")}` })) {
      showToast("該月份尚未開始納管", "error");
      return;
    }
    if (!targetReadReady) {
      showToast("目標資料尚未同步完成，請稍後再試", "error");
      return;
    }
    const month = monthIndex + 1;
    const confirmUnlock = window.confirm(`確定要「開放修改」 ${selectedStore} ${month} 月的目標嗎？\n\n(注意：解鎖後原數字會保留，店長可重新登入修改，存檔後將再次鎖定)`);

    if (!confirmUnlock) return;

    setIsSaving(true);
    try {
      const readKey = resolveTargetBudgetReadKey(selectedStore, selectedYear, month);
      const writeKey = getCanonicalTargetBudgetKey(selectedStore, selectedYear, month);
      const canonicalStoreName = getCanonicalTargetStoreName(selectedStore);
      const existingTarget = budgets?.[readKey] || {};

      const unlockPayload = {
        isUnlocked: true,
        updatedAt: new Date().toISOString(),
        updatedBy: `${currentUser?.name || "主管"} (開放解鎖)`
      };

      const batch = writeBatch(db);

      // 寫入端永遠使用 canonical key。
      batch.set(
        doc(getCollectionPath("monthly_targets"), writeKey),
        {
          ...existingTarget,
          ...unlockPayload,
        },
        { merge: true }
      );

      // 若歷史年份仍只存在舊版 CYJ新店 key，解鎖時同步遷移：
      // 同一個 batch 先建立 canonical，再刪 legacy，避免形成雙文件。
      if (
        readKey !== writeKey &&
        readKey === getLegacyCyjNewStoreBudgetKey(selectedStore, selectedYear, month)
      ) {
        batch.delete(doc(getCollectionPath("monthly_targets"), readKey));
      }

      await batch.commit();

      setMonthTargets(prev => {
        const newData = [...prev];
        newData[monthIndex] = { ...newData[monthIndex], isUnlocked: true };
        return newData;
      });

      showToast(`${month} 月目標已解鎖！請通知店長進行修改`, "success");
      logActivity(userRole, currentUser?.name, "開放解鎖年度目標", `${canonicalStoreName} ${selectedYear}年 ${month}月`);

    } catch (error) {
      console.error("Unlock error:", error);
      showToast("解鎖失敗，請檢查網路連線", "error");
    } finally {
      setIsSaving(false);
    }
  };

  const handleInputChange = (index, field, value) => {
    if (isInputDisabled(index)) return;
    const rawValue = value.replace(/,/g, "");
    if (!/^\d*$/.test(rawValue)) return;

    setMonthTargets(prev => {
      const newData = [...prev];
      newData[index] = { ...newData[index], [field]: rawValue, isDirty: true };
      return newData;
    });
  };

  const toggleChallenge = (index, e) => {
    if (e) {
      e.preventDefault();
      e.stopPropagation();
    }
    
    if (isInputDisabled(index)) return; 

    setMonthTargets(prev => {
      const newData = [...prev];
      const currentItem = newData[index];
      const isExpanding = !currentItem.isChallengeExpanded;

      if (!isExpanding && (currentItem.challengeCashTarget || currentItem.challengeAccrualTarget)) {
         const confirm = window.confirm("關閉挑戰目標將會清空該月已輸入的「挑戰數字」，確定嗎？");
         if (confirm) {
            newData[index] = {
               ...currentItem,
               challengeCashTarget: "",
               challengeAccrualTarget: "",
               isChallengeExpanded: false,
               isDirty: true,
            };
         }
      } else {
         newData[index] = {
            ...currentItem,
            isChallengeExpanded: isExpanding,
            isDirty: true,
         };
      }
      return newData;
    });
  };

  const handleSaveAll = async () => {
    if (!targetReadReady) {
      showToast("目標資料尚未同步完成，為避免覆寫已停止儲存", "error");
      return;
    }
    if (!selectedStore) {
      showToast("請選擇店家", "error");
      return;
    }

    const editableChanges = monthTargets
      .map((item, index) => ({ item, index }))
      .filter(({ item, index }) => item.isDirty && !isInputDisabled(index));

    if (!editableChanges.length) {
      showToast("沒有需要儲存的目標異動", "info");
      return;
    }

    // Batch 3：目標 validity 由 canonical KPI contract 判斷。
    // blank / missing 代表「未設定」；explicit numeric 0 是 configured VALID_ZERO，必須原值寫入。
    const normalizedChanges = [];
    for (const { item, index } of editableChanges) {
      const cashResult = validBaseTarget(item.cashTarget);
      const accrualResult = validBaseTarget(item.accrualTarget);
      const challengeCashResult = validChallengeTarget(item.cashTarget, item.challengeCashTarget);
      const challengeAccrualResult = validChallengeTarget(item.accrualTarget, item.challengeAccrualTarget);

      const baseInvalid = [
        ["現金目標", cashResult],
        ["權責目標", accrualResult],
      ].find(([, result]) => result.status === KPI_VALUE_STATUS.DATA_INVALID);

      if (baseInvalid) {
        showToast(`${item.month} 月${baseInvalid[0]}格式不正確`, "error");
        return;
      }

      const challengeInvalid = [
        ["挑戰現金目標", challengeCashResult],
        ["挑戰權責目標", challengeAccrualResult],
      ].find(([, result]) => result.status === KPI_VALUE_STATUS.DATA_INVALID);

      if (challengeInvalid) {
        showToast(`${item.month} 月${challengeInvalid[0]}必須大於同類型基本目標`, "error");
        return;
      }

      normalizedChanges.push({
        item,
        index,
        cashResult,
        accrualResult,
        challengeCashResult,
        challengeAccrualResult,
      });
    }

    setIsSaving(true);
    try {
      const batch = writeBatch(db);
      const canonicalStoreName = getCanonicalTargetStoreName(selectedStore);
      const normalizedBrandId = currentBrand?.id || "cyj";

      normalizedChanges.forEach(({
        item,
        cashResult,
        accrualResult,
        challengeCashResult,
        challengeAccrualResult,
      }) => {
        const readKey = resolveTargetBudgetReadKey(selectedStore, selectedYear, item.month);
        const writeKey = getCanonicalTargetBudgetKey(selectedStore, selectedYear, item.month);
        const yearMonth = `${selectedYear}-${String(item.month).padStart(2, "0")}`;
        const docRef = doc(getCollectionPath("monthly_targets"), writeKey);

        const targetPayload = {
          brandId: normalizedBrandId,
          yearMonth,
          storeName: canonicalStoreName,
          cashTarget: cashResult.valid ? cashResult.value : deleteField(),
          accrualTarget: accrualResult.valid ? accrualResult.value : deleteField(),
          challengeCashTarget: challengeCashResult.valid ? challengeCashResult.value : deleteField(),
          challengeAccrualTarget: challengeAccrualResult.valid ? challengeAccrualResult.value : deleteField(),
          isUnlocked: false,
          updatedAt: new Date().toISOString(),
          updatedBy: currentUser?.name || "unknown"
        };

        // Raw target 寫入固定 canonical key；只有未設定欄位使用 deleteField，explicit 0 必須保留。
        batch.set(docRef, targetPayload, { merge: true });

        // Legacy 只允許讀取相容；重新儲存時就安全遷移並移除舊 key。
        if (
          readKey !== writeKey &&
          readKey === getLegacyCyjNewStoreBudgetKey(selectedStore, selectedYear, item.month)
        ) {
          batch.delete(doc(getCollectionPath("monthly_targets"), readKey));
        }

        // monthly_targets_summary 自 Batch 3 起由 Backend event-driven writer 維護。
        // Frontend 不再直接寫 Derived Target Summary，避免 writer semantic 漂移。

        // 目標調整仍會影響歷史 Summary / 月結資料，保留既有 recalc queue。
        batch.set(doc(getCollectionPath("recalc_queue")), {
          status: "pending",
          affectedYearMonth: yearMonth,
          sourceType: "monthly_targets",
          sourceId: writeKey,
          storeName: canonicalStoreName,
          reason: "monthly_target_updated",
          createdAt: serverTimestamp(),
          createdAtText: new Date().toISOString(),
          createdBy: currentUser?.name || "unknown",
          createdByRole: userRole || "unknown",
        });
      });

      await batch.commit();

      setMonthTargets(prev => prev.map((item, index) => {
        const changed = normalizedChanges.some((entry) => entry.index === index);
        return changed ? { ...item, isUnlocked: false, isDirty: false } : item;
      }));

      showToast(`${selectedYear}年度 目標更新成功`, "success");
      logActivity(userRole, currentUser?.name, "更新年度目標", `${canonicalStoreName} ${selectedYear}年`);

    } catch (error) {
      console.error("Save targets error:", error);
      showToast("儲存失敗，請檢查網路", "error");
    } finally {
      setIsSaving(false);
    }
  };

  const isManagementRole = userRole === "director" || userRole === "manager" || userRole === "trainer";

  return (
    <ViewWrapper>
      <div className="max-w-4xl mx-auto space-y-6 pb-20">
        
        <Card>
          <div className="flex flex-col md:flex-row gap-4 items-end md:items-center justify-between">
            <div className="flex items-center gap-2">
              <div className="p-3 bg-indigo-100 text-indigo-600 rounded-xl">
                 <TrendingUp size={24} />
              </div>
              <div>
                <h2 className="text-xl font-bold text-stone-800">年度目標設定</h2>
                <div className="flex items-center gap-2 text-xs text-stone-500 mt-1">
                  <p>Annual Budget Planning ({brandPrefix})</p>
                  {userRole === 'store' ? (
                    <span className="flex items-center gap-1 text-amber-600 bg-amber-50 px-2 py-0.5 rounded-full font-bold">
                      <Lock size={10} /> 鎖定規則：已存檔月份，若需修改請聯繫區長
                    </span>
                  ) : (
                    <span className="flex items-center gap-1 text-indigo-600 bg-indigo-50 px-2 py-0.5 rounded-full font-bold">
                      <Unlock size={10} /> 主管權限：可直接修改數字覆寫，或點選鎖頭開放店長修改
                    </span>
                  )}
                </div>
              </div>
            </div>

            <div className="flex flex-wrap gap-3 w-full md:w-auto">
              <div className="relative min-w-[100px] flex-1 md:flex-none">
                 <select
                   value={selectedYear}
                   onChange={(e) => setSelectedYear(Number(e.target.value))}
                   className="w-full pl-9 pr-4 py-3 md:py-2 bg-stone-50 border border-stone-200 rounded-xl font-bold text-stone-700 outline-none focus:border-indigo-400 appearance-none"
                 >
                   <option value={currentYear - 1}>{currentYear - 1} 年</option>
                   <option value={currentYear}>{currentYear} 年</option>
                   <option value={currentYear + 1}>{currentYear + 1} 年</option>
                 </select>
                 <Calendar className="absolute left-3 top-3.5 md:top-2.5 text-stone-400 pointer-events-none" size={16} />
              </div>

              <div className="relative min-w-[120px] flex-1 md:flex-none">
                 <select
                    value={selectedManager}
                    onChange={(e) => {
                      setSelectedManager(e.target.value);
                      setSelectedStore("");
                    }}
                    disabled={!isManagementRole}
                    className="w-full pl-3 pr-8 py-3 md:py-2 bg-stone-50 border border-stone-200 rounded-xl font-bold text-stone-700 outline-none focus:border-indigo-400 disabled:opacity-50"
                  >
                    <option value="">選擇區域...</option>
                    {sortManagersByOrgOrder(managers, null, managerOrder).map((m) => (
                      <option key={m} value={m}>{m}區</option>
                    ))}
                  </select>
              </div>

              <div className="relative min-w-[140px] flex-1 md:flex-none">
                  <select
                    value={selectedStore}
                    onChange={(e) => setSelectedStore(e.target.value)}
                    disabled={!selectedManager}
                    className="w-full pl-9 pr-4 py-3 md:py-2 bg-stone-50 border border-stone-200 rounded-xl font-bold text-stone-700 outline-none focus:border-indigo-400 appearance-none disabled:opacity-50"
                  >
                    <option value="">選擇店家...</option>
                    {availableStores.map((s) => (
                      <option key={s} value={s}>{s}</option>
                    ))}
                  </select>
                  <Store className="absolute left-3 top-3.5 md:top-2.5 text-stone-400 pointer-events-none" size={16} />
              </div>
            </div>
          </div>
        </Card>

        {selectedStore && targetReadState.status !== "ready" && (
          <div className={`rounded-2xl border px-4 py-3 text-sm font-bold ${
            targetReadState.status === "error"
              ? "border-rose-200 bg-rose-50 text-rose-600"
              : "border-amber-200 bg-amber-50 text-amber-700"
          }`}>
            {targetReadState.status === "error"
              ? (targetReadState.error || "目標資料同步失敗，已暫停編輯")
              : targetReadState.status === "paused"
                ? "目前離線、背景分頁或省流量待機中；恢復連線後會自動重新同步目標資料。"
                : "正在同步此店家所選年度的目標資料…"}
          </div>
        )}

        {selectedStore ? (
          <>
            <div className="hidden md:block animate-in fade-in slide-in-from-bottom-4 duration-500">
              <Card title={`${selectedStore} - ${selectedYear} 年度預算表`}>
                <div className="overflow-hidden rounded-xl border border-stone-200">
                  <table className="w-full text-sm text-left">
                    <thead className="bg-stone-50 text-stone-500 font-bold border-b border-stone-200">
                      <tr>
                        <th className="py-3 pl-4">月份</th>
                        <th className="py-3 px-2">現金目標</th>
                        <th className="py-3 px-2">權責目標</th>
                        <th className="py-3 px-2 w-[80px] text-center">狀態</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-stone-100">
                      {monthTargets.map((item, idx) => {
                        const storeLocked = isDataLockedForStore(idx);
                        const disabled = isInputDisabled(idx);
                        
                        return (
                          <React.Fragment key={item.month}>
                            <tr className={`transition-colors ${disabled ? 'bg-stone-50/50' : 'hover:bg-stone-50 group'}`}>
                              <td className="py-2 pl-4 font-bold text-stone-600 w-[80px] align-middle">
                                <div className="flex flex-col gap-1">
                                  <span>{item.month} 月</span>
                                </div>
                              </td>
                              <td className="py-2 px-2 align-middle">
                                <div className="relative">
                                  <DollarSign size={14} className={`absolute left-3 top-3 ${disabled ? 'text-stone-300' : 'text-stone-400'}`} />
                                  <TargetNumberInput
                                    type="text"
                                    placeholder={disabled ? "-" : "未設定"}
                                    value={item.cashTarget}
                                    onValueChange={(value) => handleInputChange(idx, 'cashTarget', value)}
                                    disabled={disabled}
                                    className={`w-full pl-8 pr-3 py-2 border rounded-lg font-mono font-bold outline-none transition-colors
                                      ${disabled
                                        ? "bg-transparent text-stone-400 border-transparent cursor-not-allowed" 
                                        : "bg-white text-stone-700 border-stone-200 focus:border-amber-400 focus:ring-2 focus:ring-amber-100"
                                      }
                                    `}
                                  />
                                </div>
                              </td>
                              <td className="py-2 px-2 align-middle">
                                 <div className="relative">
                                  <CreditCard size={14} className={`absolute left-3 top-3 ${disabled ? 'text-stone-300' : 'text-stone-400'}`} />
                                  <TargetNumberInput
                                    type="text"
                                    placeholder={disabled ? "-" : "未設定"}
                                    value={item.accrualTarget}
                                    onValueChange={(value) => handleInputChange(idx, 'accrualTarget', value)}
                                    disabled={disabled}
                                    className={`w-full pl-8 pr-3 py-2 border rounded-lg font-mono font-bold outline-none transition-colors
                                      ${disabled
                                        ? "bg-transparent text-stone-400 border-transparent cursor-not-allowed" 
                                        : "bg-white text-stone-700 border-stone-200 focus:border-indigo-400 focus:ring-2 focus:ring-indigo-100"
                                      }
                                    `}
                                  />
                                </div>
                              </td>
                              <td className="py-2 px-2 text-center align-middle">
                                <div className="flex flex-col items-center justify-center gap-2">
                                  <div className="h-6 flex items-center">
                                    {!targetReadReady ? (
                                      <span className="text-[10px] font-bold text-amber-500">同步中</span>
                                    ) : storeLocked ? (
                                      isManagementRole ? (
                                        <button 
                                          type="button"
                                          onClick={() => handleUnlock(idx)}
                                          title="開放修改"
                                          className="flex items-center justify-center text-stone-400 hover:text-amber-500 hover:bg-amber-50 p-1.5 rounded-lg transition-all mx-auto group/btn shadow-sm border border-transparent hover:border-amber-100"
                                        >
                                          <Lock size={16} className="block group-hover/btn:hidden transition-transform" />
                                          <Unlock size={16} className="hidden group-hover/btn:block scale-110 transition-transform" />
                                        </button>
                                      ) : (
                                        <div className="flex items-center justify-center text-stone-300" title="已鎖定 (如需修改請聯繫區長解鎖)">
                                          <Lock size={16} />
                                        </div>
                                      )
                                    ) : (
                                      (item.cashTarget || item.isUnlocked) ? (
                                        <div className={`flex items-center justify-center ${item.isUnlocked ? 'text-amber-500 animate-pulse' : 'text-emerald-500'}`} title={item.isUnlocked ? "已為您解鎖，請盡快修改存檔" : "可編輯 / 已填寫"}>
                                          {item.isUnlocked ? <Unlock size={16} /> : <CheckCircle size={16} className={`${isManagementRole ? 'opacity-100' : 'opacity-50 group-hover:opacity-100'} transition-opacity`} />}
                                        </div>
                                      ) : (
                                        <div className="flex items-center justify-center text-stone-200">
                                          <TrendingUp size={16} />
                                        </div>
                                      )
                                    )}
                                  </div>
                                  
                                  {!item.isChallengeExpanded && !disabled && (
                                     <button
                                       type="button"
                                       onClick={(e) => toggleChallenge(idx, e)}
                                       className="text-[10px] font-bold px-2 py-0.5 rounded-full flex items-center gap-0.5 transition-all bg-amber-50 text-amber-600 hover:bg-amber-100 border border-amber-200 opacity-0 group-hover:opacity-100"
                                       title="新增活動挑戰目標"
                                     >
                                       <Star size={10} /> 挑戰
                                     </button>
                                  )}
                                </div>
                              </td>
                            </tr>
                            
                            {item.isChallengeExpanded && (
                               <tr className={`transition-colors ${disabled ? 'bg-stone-50/50' : 'bg-amber-50/30'} border-b border-amber-100`}>
                                  <td className="py-2 pl-4 w-[80px] align-middle relative">
                                     <div className="absolute left-6 top-0 bottom-1/2 border-l-2 border-b-2 border-amber-200 w-3 rounded-bl-lg"></div>
                                     <div className="pl-6">
                                       <div className="flex items-center gap-1 text-[11px] font-bold text-amber-700 bg-amber-200/50 px-1.5 py-0.5 rounded w-fit">
                                         <Star size={10}/> 挑戰
                                       </div>
                                     </div>
                                  </td>
                                  <td className="py-2 px-2 align-middle">
                                     <div className="relative">
                                      <DollarSign size={14} className={`absolute left-3 top-3 ${disabled ? 'text-stone-300' : 'text-amber-500'}`} />
                                      <TargetNumberInput
                                        type="text"
                                        placeholder={disabled ? "-" : "輸入挑戰現金..."}
                                        value={item.challengeCashTarget}
                                        onValueChange={(value) => handleInputChange(idx, 'challengeCashTarget', value)}
                                        disabled={disabled}
                                        className={`w-full pl-8 pr-3 py-2 border rounded-lg font-mono font-bold outline-none transition-colors
                                          ${disabled
                                            ? "bg-transparent text-stone-400 border-transparent cursor-not-allowed" 
                                            : "bg-white text-amber-700 border-amber-200 focus:border-amber-400 focus:ring-2 focus:ring-amber-100"
                                          }
                                        `}
                                      />
                                    </div>
                                  </td>
                                  <td className="py-2 px-2 align-middle">
                                     <div className="relative">
                                      <CreditCard size={14} className={`absolute left-3 top-3 ${disabled ? 'text-stone-300' : 'text-amber-500'}`} />
                                      <TargetNumberInput
                                        type="text"
                                        placeholder={disabled ? "-" : "輸入挑戰權責..."}
                                        value={item.challengeAccrualTarget}
                                        onValueChange={(value) => handleInputChange(idx, 'challengeAccrualTarget', value)}
                                        disabled={disabled}
                                        className={`w-full pl-8 pr-3 py-2 border rounded-lg font-mono font-bold outline-none transition-colors
                                          ${disabled
                                            ? "bg-transparent text-stone-400 border-transparent cursor-not-allowed" 
                                            : "bg-white text-amber-700 border-amber-200 focus:border-amber-400 focus:ring-2 focus:ring-amber-100"
                                          }
                                        `}
                                      />
                                    </div>
                                  </td>
                                  <td className="py-2 px-2 text-center align-middle">
                                     {!disabled && (
                                       <button 
                                         type="button"
                                         onClick={(e) => toggleChallenge(idx, e)} 
                                         className="p-1.5 text-stone-400 hover:text-rose-500 hover:bg-rose-50 rounded-lg transition-colors mx-auto block"
                                         title="移除挑戰目標"
                                       >
                                         <X size={16} />
                                       </button>
                                     )}
                                  </td>
                               </tr>
                            )}
                          </React.Fragment>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </Card>
            </div>

            <div className="md:hidden space-y-4 animate-in fade-in slide-in-from-bottom-4 duration-500">
              <div className="flex items-center justify-between px-2">
                <h3 className="font-bold text-stone-700 text-lg flex items-center gap-2">
                  <Store size={18} className="text-amber-500"/> 
                  {selectedStore} 
                  <span className="text-xs font-normal text-stone-400 bg-white px-2 py-1 rounded-full border">{selectedYear}</span>
                </h3>
              </div>

              {monthTargets.map((item, idx) => {
                const storeLocked = isDataLockedForStore(idx);
                const disabled = isInputDisabled(idx);
                
                return (
                  <div 
                    key={item.month} 
                    className={`p-4 rounded-2xl border shadow-sm transition-all relative overflow-hidden
                      ${disabled 
                        ? "bg-stone-100 border-stone-200 opacity-95" 
                        : (item.isUnlocked ? "bg-amber-50/30 border-amber-200" : "bg-white border-stone-100")
                      }
                    `}
                  >
                    {item.isChallengeExpanded && (
                       <div className="absolute -top-10 -right-10 w-32 h-32 bg-amber-400 opacity-5 rounded-full blur-2xl pointer-events-none"></div>
                    )}

                    <div className="flex justify-between items-center mb-4 border-b border-stone-100 pb-2 relative z-10">
                      <h4 className="font-bold text-lg text-stone-700 flex items-center gap-2">
                        <span className="bg-stone-800 text-white text-xs px-2 py-1 rounded-md">{item.month} 月</span>
                        {(item.cashTarget || item.isUnlocked) && !storeLocked && (
                            item.isUnlocked ? <Unlock size={16} className="text-amber-500 animate-pulse" /> : <CheckCircle size={16} className="text-emerald-500"/>
                        )}
                      </h4>
                      {!targetReadReady ? (
                        <div className="flex items-center gap-1 text-xs font-bold text-amber-600 bg-amber-50 border border-amber-100 px-2 py-1 rounded-lg">
                          <Calendar size={12} /> 同步中
                        </div>
                      ) : storeLocked ? (
                         isManagementRole ? (
                           <button 
                             type="button"
                             onClick={() => handleUnlock(idx)}
                             className="flex items-center gap-1 text-xs font-bold text-stone-500 bg-stone-100 border border-stone-200 px-3 py-1.5 rounded-lg hover:bg-amber-50 hover:text-amber-600 hover:border-amber-200 transition-all shadow-sm group"
                           >
                             <Lock size={12} className="block group-hover:hidden" />
                             <Unlock size={12} className="hidden group-hover:block" />
                             點擊解鎖
                           </button>
                         ) : (
                           <div className="flex items-center gap-1 text-xs font-bold text-stone-400 bg-stone-200 px-2 py-1 rounded-lg">
                             <Lock size={12} /> 已鎖定
                           </div>
                         )
                      ) : (
                         <div className={`flex items-center gap-1 text-xs font-bold px-2 py-1 rounded-lg shadow-sm ${item.isUnlocked ? 'text-amber-600 bg-amber-50 border border-amber-100 animate-pulse' : 'text-emerald-600 bg-emerald-50 border border-emerald-100'}`}>
                           {item.isUnlocked ? '已解鎖開放' : '可編輯'}
                         </div>
                      )}
                    </div>

                    <div className="space-y-4 relative z-10">
                      <div className="grid grid-cols-2 gap-3">
                        <div>
                          <label className="text-xs font-bold text-stone-400 mb-1 block flex items-center gap-1">
                            <DollarSign size={12}/> 現金目標
                          </label>
                          <TargetNumberInput
                            type="text"
                            inputMode="numeric" 
                            placeholder={disabled ? "-" : "未設定"}
                            value={item.cashTarget}
                            onValueChange={(value) => handleInputChange(idx, 'cashTarget', value)}
                            disabled={disabled}
                            className={`w-full p-2.5 border-2 rounded-xl font-bold outline-none transition-all text-sm
                              ${disabled
                                ? "bg-transparent border-transparent text-stone-400" 
                                : "bg-stone-50 border-stone-100 text-stone-800 focus:bg-white focus:border-amber-400 focus:shadow-lg"
                              }
                            `}
                          />
                        </div>
                        <div>
                          <label className="text-xs font-bold text-stone-400 mb-1 block flex items-center gap-1">
                            <CreditCard size={12}/> 權責目標
                          </label>
                          <TargetNumberInput
                            type="text"
                            inputMode="numeric" 
                            placeholder={disabled ? "-" : "未設定"}
                            value={item.accrualTarget}
                            onValueChange={(value) => handleInputChange(idx, 'accrualTarget', value)}
                            disabled={disabled}
                            className={`w-full p-2.5 border-2 rounded-xl font-bold outline-none transition-all text-sm
                              ${disabled
                                ? "bg-transparent border-transparent text-stone-400" 
                                : "bg-stone-50 border-stone-100 text-stone-800 focus:bg-white focus:border-indigo-400 focus:shadow-lg"
                              }
                            `}
                          />
                        </div>
                      </div>

                      {/* ★ 改名為 挑戰目標 (Challenge) */}
                      {!item.isChallengeExpanded ? (
                        !disabled && (
                           <button 
                             type="button"
                             onClick={(e) => toggleChallenge(idx, e)} 
                             className="w-full py-2.5 mt-2 border border-dashed border-amber-300 text-amber-600 text-xs font-bold rounded-xl flex justify-center items-center gap-1 hover:bg-amber-50 transition-colors"
                           >
                             <Star size={14} /> 新增挑戰目標 (週慶/加碼)
                           </button>
                        )
                      ) : (
                        <div className="mt-4 p-3.5 bg-gradient-to-br from-amber-50 to-orange-50 border border-amber-200 rounded-xl space-y-3 relative shadow-inner">
                           {!disabled && (
                              <button 
                                type="button"
                                onClick={(e) => toggleChallenge(idx, e)} 
                                className="absolute top-2 right-2 text-stone-400 hover:text-rose-500 bg-white rounded-full p-1 shadow-sm transition-colors"
                              >
                                 <X size={14}/>
                              </button>
                           )}
                           <h5 className="text-xs font-bold text-amber-700 flex items-center gap-1 mb-1">
                             <Star size={14} /> 挑戰目標 (Challenge)
                           </h5>
                           <div className="grid grid-cols-2 gap-3">
                             <div>
                                <TargetNumberInput
                                  type="text"
                                  inputMode="numeric" 
                                  placeholder={disabled ? "-" : "現金..."}
                                  value={item.challengeCashTarget}
                                  onValueChange={(value) => handleInputChange(idx, 'challengeCashTarget', value)}
                                  disabled={disabled}
                                  className={`w-full p-2 border-2 rounded-xl font-bold outline-none transition-all text-sm
                                    ${disabled
                                      ? "bg-transparent border-transparent text-stone-400" 
                                      : "bg-white border-amber-100 text-amber-800 focus:border-amber-400 focus:shadow-lg"
                                    }
                                  `}
                                />
                             </div>
                             <div>
                                <TargetNumberInput
                                  type="text"
                                  inputMode="numeric" 
                                  placeholder={disabled ? "-" : "權責..."}
                                  value={item.challengeAccrualTarget}
                                  onValueChange={(value) => handleInputChange(idx, 'challengeAccrualTarget', value)}
                                  disabled={disabled}
                                  className={`w-full p-2 border-2 rounded-xl font-bold outline-none transition-all text-sm
                                    ${disabled
                                      ? "bg-transparent border-transparent text-stone-400" 
                                      : "bg-white border-amber-100 text-amber-800 focus:border-amber-400 focus:shadow-lg"
                                    }
                                  `}
                                />
                             </div>
                           </div>
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>

            <div className="fixed bottom-6 left-0 right-0 px-4 md:static md:px-0 z-50 md:mt-6 md:flex md:justify-end">
               <button
                 type="button"
                 onClick={handleSaveAll}
                 disabled={isSaving || !targetReadReady}
                 className="w-full md:w-auto px-8 py-4 md:py-3 bg-stone-800 text-white rounded-2xl md:rounded-xl font-bold shadow-2xl md:shadow-lg hover:bg-stone-700 hover:shadow-xl active:scale-95 transition-all flex items-center justify-center gap-2 disabled:opacity-50"
               >
                 {isSaving ? "儲存中..." : <><Save size={20} /> 儲存設定</>}
               </button>
            </div>
            <div className="h-24 md:hidden"></div>
          </>
        ) : (
          <div className="py-20 text-center text-stone-400 bg-stone-50 rounded-2xl border-2 border-dashed border-stone-200">
             <Store size={48} className="mx-auto mb-2 opacity-20" />
             <p>請先選擇上方的「區域」與「店家」以開始設定目標</p>
          </div>
        )}

      </div>
    </ViewWrapper>
  );
};

export default TargetView;