// src/components/InputView.jsx
/* eslint-disable react-hooks/exhaustive-deps */
import React, { useState, useEffect, useContext, useMemo, useCallback, useRef } from "react";
import { 
  FileText, Upload, DollarSign,
  RotateCcw, Activity, AlertCircle, X, CheckCircle, User, Star, Bug, Sparkles,
  Layers, Users, TrendingDown, Calendar, AlertTriangle, Calculator,
  WifiOff 
} from "lucide-react";
import { 
  setDoc, doc, serverTimestamp, getDocFromServer
} from "firebase/firestore";

import { parseNumber, formatNumber, toStandardDateFormat, sortManagerNames, sortStoreNames, sortManagersByOrgOrder, sortStoresByOrgOrder } from "../utils/helpers";
import { calculateTherapistReportTotalRevenue, isAnniuTherapistReportBrand } from "../utils/therapistReportContract";
import { classifyDailyReportDate, formatReportMonthDay, getCurrentTaipeiReportDate } from "../utils/dailyReportDateSafety";
import { activityQuantityAmount, activityQuantitySubmissionRows, applyActivityQuantitySave, buildActivityQuantitySaveRequest, makeActivityQuantityContextKey, mergeActivityQuantityContext, normalizeActivityQuantityInput } from "../utils/activityQuantityUI";
import { normalizeStoreLifecycleCore } from "../utils/storeLifecycle.js";
import { parseStoreDailyReportPreflight, buildStoreDailyReportSubmit, validateStoreDailyReportReadback } from "../utils/dailyReportWriterClient.mjs";
import { AppContext } from "../AppContext";
import { ViewWrapper, Card } from "./SharedUI";
import SmartDatePicker from "./SmartDatePicker";
import PersonalActivityReport from "./PersonalActivityReport";

const getReportTodayString = () => getCurrentTaipeiReportDate();

// Store report prepare/submit is authorized by the Backend. No client-side
// cross-store daily_reports scan, persistent listener, or polling.

const buildDateSafetyBlock = (decision, kind = "日報") => {
  if (decision?.status === "SAME_DAY_BEFORE_CUTOFF") {
    return {
      title: `目前尚未到當日${kind}回報時間`,
      message: `現在是台北時間 ${decision.taipeiTimeText}。下午 3:00 前不可送出 ${decision.selectedDate} 當日${kind}，請重新確認回報日期。`,
      hint: `如果你要補登先前的${kind === "日報" ? "業績" : "活動成績"}，請先選擇正確的歷史日期。`,
    };
  }

  if (decision?.status === "FUTURE_DATE") {
    return {
      title: `不可填寫未來日期的${kind}`,
      message: `${decision.selectedDate || "目前選擇的日期"} 尚未進入可回報日期範圍，請重新確認日期。`,
      hint: `目前可回報日期上限為 ${decision.reportDate}。`,
    };
  }

  return {
    title: "回報日期無法辨識",
    message: "請重新選擇正確的回報日期後再送出。",
    hint: "",
  };
};

const DateSafetyBlockModal = ({ block, onClose }) => {
  if (!block) return null;
  return (
    <div className="fixed inset-0 z-[1100] flex items-center justify-center p-4 bg-stone-900/80 backdrop-blur-sm">
      <div className="bg-white rounded-3xl shadow-2xl w-full max-w-sm overflow-hidden animate-in zoom-in-95 border-4 border-rose-100">
        <div className="bg-rose-600 p-6 flex flex-col items-center text-center">
          <div className="bg-white/20 p-3 rounded-full mb-3"><AlertTriangle size={32} className="text-white"/></div>
          <h3 className="text-white text-xl font-extrabold tracking-wide">{block.title}</h3>
        </div>
        <div className="p-6 space-y-4">
          <p className="text-stone-700 font-bold leading-relaxed text-center">{block.message}</p>
          {block.hint && <p className="bg-rose-50 border border-rose-100 rounded-xl p-3 text-sm font-bold text-rose-700">{block.hint}</p>}
          <button onClick={onClose} className="w-full py-3.5 bg-stone-800 text-white rounded-xl font-bold hover:bg-stone-900 transition-colors">
            返回重新確認
          </button>
        </div>
      </div>
    </div>
  );
};


// ★ 管理師店家正規化：相容舊資料「新」，並避免正式地名「新店」被裁成「新」。
const normalizeTherapistStoreName = (value = "") => {
  const compact = String(value || "")
    .trim()
    .replace(/^(CYJ|DRCYJ|Anew\s*\(安妞\)|Yibo\s*\(伊啵\)|Anew|Yibo|安妞|伊啵)\s*/i, "")
    .replace(/[　\s]+/g, "")
    .trim();

  if (!compact) return "";
  if (compact === "新" || /^新店店?$/.test(compact)) return "新店";
  return compact.replace(/店$/, "").trim();
};

const resolveTherapistStoreName = (user = {}) => normalizeTherapistStoreName(
  user?.store ||
  user?.storeName ||
  user?.primaryStore ||
  (Array.isArray(user?.stores) ? user.stores[0] : "")
);

const formatTherapistStoreLabel = (value = "") => {
  const core = normalizeTherapistStoreName(value);
  if (!core) return "未綁定 (請重新登入)";
  return core === "新店" ? "新店" : `${core}店`;
};


// Summary dirty 與 recalc_queue 改由後端 Firestore onWrite 統一建立。
// 前端只負責正式日報寫入與本機草稿暫存，避免本月 Queue、重複 Queue 與背景掃描放大。

// ============================================================================
// ★★★ 子元件 A：店長專用輸入介面 (StoreInputView) ★★★
// ============================================================================
const StoreInputView = () => {
  const {
    currentUser, userRole, managers, officialManagers, managerOrder, inputDate, setInputDate, showToast, logActivity,
    getCollectionPath, currentBrand, isOnline, accessibleStores = [], delegatedStores = [],
    canEditStoreReport, getActiveDelegationForStore, manageActivityQuantityAction, manageStoreDailyReportAction
  } = useContext(AppContext);

  const [selectedManager, setSelectedManager] = useState("");
  const [selectedStore, setSelectedStore] = useState("");
  const defaultFormData = {
    cash: "", accrual: "", operationalAccrual: "", skincareSales: "", skincareRefund: "",
    traffic: "", newCustomers: "", newCustomerClosings: "", newCustomerSales: "", refund: "",
  };
  const [formData, setFormData] = useState(defaultFormData);
  const [isSubmitting, setIsSubmitting] = useState(false);
  
  const [showConfirmModal, setShowConfirmModal] = useState(false); 
  const [showDateWarningModal, setShowDateWarningModal] = useState(false); 
  const [dateSafetyBlock, setDateSafetyBlock] = useState(null);
  const [existingReportId, setExistingReportId] = useState(null);
  const [reportPreflight, setReportPreflight] = useState(null);
  const [isResolvingReport, setIsResolvingReport] = useState(false);
  const reportLookupBusyRef = useRef(false);
  const reportPendingRequestRef = useRef(null);
  const reportFormRevisionRef = useRef(0);
  const [activityQuantityData, setActivityQuantityData] = useState({ contextKey: "", rows: {} });
  const [activityQuantityLoadState, setActivityQuantityLoadState] = useState("idle");
  const [activityQuantityError, setActivityQuantityError] = useState("");
  const [activityConfirmRows, setActivityConfirmRows] = useState(null);
  const [activitySubmitting, setActivitySubmitting] = useState(false);
  const [activityDateWarning, setActivityDateWarning] = useState(false);
  const activityQuantityEpochRef = useRef(0);
  
  const LABELS = {
    cash: "現金業績", accrual: "總權責業績 (自動計算)", operationalAccrual: "操作權責 (技術)",
    skincareSales: "保養品業績", skincareRefund: "當日保養品退費", traffic: "課程操作人數",
    newCustomers: "新客數", newCustomerClosings: "新客留單人數", newCustomerSales: "新客業績", refund: "當日退費",
  };
  
  const today = getReportTodayString();
  const dateSafety = classifyDailyReportDate(inputDate);
  const isBackfillDate = dateSafety.status === "BACKFILL";
  const reportBrandId = typeof currentBrand === "string" ? currentBrand : currentBrand?.id || "unknown";
  const reportScopeKey = `${reportBrandId}|${toStandardDateFormat(inputDate).replace(/\//g, "-")}|${selectedStore}`;
  const reportScopeRef = useRef(reportScopeKey);
  reportScopeRef.current = reportScopeKey;

  useEffect(() => {
    setReportPreflight(null);
    setExistingReportId(null);
    setShowConfirmModal(false);
    setShowDateWarningModal(false);
    setActivityConfirmRows(null);
    setActivityDateWarning(false);
  }, [reportScopeKey]);

  const brandPrefix = useMemo(() => {
    if (!currentBrand) return "CYJ";
    const bId = typeof currentBrand === 'string' ? currentBrand : currentBrand.id;
    switch(bId) {
      case 'anniu': return '安妞';
      case 'yibo': return '伊啵';
      case 'cyj': return 'CYJ';
      default: return 'CYJ';
    }
  }, [currentBrand]);

  const getCoreStoreName = useCallback((name) => {
    if (!name) return "";
    let core = String(name).replace(/^(CYJ|Anew\s*\(安妞\)|Yibo\s*\(伊啵\)|安妞|伊啵|Anew|Yibo)\s*/i, '').trim();
    if (core === "新店") return "新店"; 
    return core.replace(/店$/, '').trim();
  }, []);

  useEffect(() => {
    setFormData(defaultFormData);
    setSelectedStore("");
    setSelectedManager("");
  }, [currentBrand]);

  useEffect(() => {
    const handleWakeUp = () => {
      if (document.visibilityState === "visible" || document.hasFocus()) {
        const realToday = getReportTodayString();
        const isFormEmpty = Object.values(formData).every(val => val === "");
        if (inputDate !== realToday && isFormEmpty) {
           setInputDate(realToday);
        }
      }
    };
    document.addEventListener("visibilitychange", handleWakeUp);
    window.addEventListener("focus", handleWakeUp);
    return () => {
      document.removeEventListener("visibilitychange", handleWakeUp);
      window.removeEventListener("focus", handleWakeUp);
    };
  }, [inputDate, formData, setInputDate]);

  useEffect(() => {
    const brandKey = typeof currentBrand === 'string' ? currentBrand : currentBrand?.id || 'unknown';
    const savedDraft = localStorage.getItem(`input_draft_${brandKey}`);
    if (savedDraft) {
      try {
        const parsed = JSON.parse(savedDraft);
        if (parsed.formData) setFormData(parsed.formData);
        if (parsed.store) setSelectedStore(parsed.store);
        if (parsed.manager) setSelectedManager(parsed.manager);
        
        const draftDate = parsed.date;
        if (draftDate === getReportTodayString()) {
           setInputDate(draftDate);
        }
      } catch (e) { console.error(e); }
    }
  }, [currentBrand]);

  useEffect(() => {
    const brandKey = typeof currentBrand === 'string' ? currentBrand : currentBrand?.id || 'unknown';
    const draft = { formData, store: selectedStore, manager: selectedManager, date: inputDate, timestamp: Date.now() };
    localStorage.setItem(`input_draft_${brandKey}`, JSON.stringify(draft));
  }, [formData, selectedStore, selectedManager, inputDate, currentBrand]);

  useEffect(() => {
    const op = parseNumber(formData.operationalAccrual);
    const skin = parseNumber(formData.skincareSales);
    setFormData(prev => {
      const total = op + skin;
      return parseNumber(prev.accrual) !== total ? { ...prev, accrual: formatNumber(total) } : prev;
    });
  }, [formData.operationalAccrual, formData.skincareSales]);

  const handleNumberChange = (key, value) => {
    const rawValue = value.replace(/,/g, "");
    if (!/^\d*$/.test(rawValue)) return;

    const headcountFields = ['traffic', 'newCustomers', 'newCustomerClosings'];
    
    if (headcountFields.includes(key)) {
      if (rawValue.length > 2) {
        showToast("⚠️ 人數不可能超過 99 人，請確認是否誤填為業績金額！", "error");
        return;
      }
      reportFormRevisionRef.current += 1;
      setFormData(prev => ({ ...prev, [key]: rawValue }));
    } else {
      reportFormRevisionRef.current += 1;
      setFormData(prev => ({ ...prev, [key]: formatNumber(rawValue) }));
    }
  };

  const availableStores = useMemo(() => {
    if (!selectedManager) return [];
    const allowed = new Set((accessibleStores || []).map(getCoreStoreName).filter(Boolean));
    const stores = (managers[selectedManager] || []).filter((store) => {
      if (userRole === "director" || userRole === "master") return true;
      return allowed.has(getCoreStoreName(store));
    });
    return sortStoresByOrgOrder(managers, stores.map((s) => `${brandPrefix}${getCoreStoreName(s)}店`), brandPrefix, managerOrder);
  }, [selectedManager, managers, managerOrder, userRole, accessibleStores, brandPrefix, getCoreStoreName]);

  useEffect(() => {
    if (selectedManager && managers[selectedManager]) return;
    const preferredCore = getCoreStoreName((accessibleStores || [])[0]);
    const preferredManager = Object.keys(managers || {}).find((managerName) =>
      (managers[managerName] || []).some((store) => getCoreStoreName(store) === preferredCore)
    );
    if (userRole === "manager" && managers[currentUser?.name]) setSelectedManager(currentUser.name);
    else if (preferredManager) setSelectedManager(preferredManager);
    else setSelectedManager("");
  }, [userRole, currentUser, managers, accessibleStores, selectedManager, getCoreStoreName]);

  useEffect(() => {
    if (selectedStore && availableStores.includes(selectedStore)) return;
    if (availableStores.length === 1) setSelectedStore(availableStores[0]);
    else if (selectedStore && !availableStores.includes(selectedStore)) setSelectedStore("");
  }, [availableStores, selectedStore]);

  const activityQuantityContext = useMemo(() => ({
    brandId: typeof currentBrand === "string" ? currentBrand : currentBrand?.id,
    storeId: selectedStore,
    operationalDate: toStandardDateFormat(inputDate).replace(/\//g, "-"),
  }), [currentBrand, selectedStore, inputDate]);
  const activityQuantityContextKey = makeActivityQuantityContextKey(activityQuantityContext);
  const activityQuantityRows = activityQuantityData.contextKey === activityQuantityContextKey
    ? activityQuantityData.rows
    : {};

  const activityQuantityErrorMessage = useCallback((error) => {
    const code = String(error?.code || error?.result?.code || "");
    if (code === "revision_conflict") return "資料已被其他使用者更新，請先重新讀取後再決定是否修改。";
    if (code === "store_scope_denied" || code.endsWith("store_scope_unavailable")) return "目前身份沒有此門市的活動回報授權。";
    if (code === "quantity_invalid") return "銷售組數必須是非負整數。";
    return "活動銷售回報無法完成，資料尚未寫入。";
  }, []);

  const loadActivityQuantityContext = useCallback(async ({ replaceDrafts = false } = {}) => {
    const context = activityQuantityContext;
    const contextKey = makeActivityQuantityContextKey(context);
    const epoch = ++activityQuantityEpochRef.current;
    if (!context.storeId || !context.operationalDate || !context.brandId) {
      setActivityQuantityData({ contextKey, rows: {} });
      setActivityQuantityLoadState("idle");
      setActivityQuantityError("");
      return;
    }
    if (!isOnline) {
      // Offline must not discard a quantity draft for the same store/date.
      setActivityQuantityData((previous) => previous.contextKey === contextKey ? previous : { contextKey, rows: {} });
      setActivityQuantityLoadState("error");
      setActivityQuantityError("目前離線，無法讀取活動銷售回報。");
      return;
    }
    setActivityQuantityLoadState("loading");
    setActivityQuantityError("");
    try {
      const result = await manageActivityQuantityAction({
        action: "read_quantity_context",
        includePersonalDetails: true,
        storeId: context.storeId,
        operationalDate: context.operationalDate,
      });
      if (epoch !== activityQuantityEpochRef.current || contextKey !== makeActivityQuantityContextKey(activityQuantityContext)) return;
      if (result?.ok !== true || !Array.isArray(result.activities)) throw new Error("activity_quantity_context_invalid");
      setActivityQuantityData((previous) => ({
        contextKey,
        rows: mergeActivityQuantityContext(result.activities, previous.contextKey === contextKey ? previous.rows : {}, { replaceDrafts }),
      }));
      setActivityQuantityLoadState("ready");
    } catch (error) {
      if (epoch !== activityQuantityEpochRef.current || contextKey !== makeActivityQuantityContextKey(activityQuantityContext)) return;
      // Keep unsent quantity drafts in memory for a same-context retry, but
      // render none while the server has not verified current eligibility.
      setActivityQuantityData((previous) => previous.contextKey === contextKey ? previous : { contextKey, rows: {} });
      setActivityQuantityLoadState("error");
      setActivityQuantityError(activityQuantityErrorMessage(error));
    }
  }, [activityQuantityContext, activityQuantityErrorMessage, isOnline, manageActivityQuantityAction]);

  useEffect(() => {
    loadActivityQuantityContext();
    return () => { activityQuantityEpochRef.current += 1; };
  }, [loadActivityQuantityContext]);

  const updateActivityQuantityDraft = (planId, value) => {
    const normalized = normalizeActivityQuantityInput(value);
    if (normalized === null) return;
    setActivityQuantityData((previous) => previous.contextKey !== activityQuantityContextKey ? previous : ({
      ...previous,
      rows: {
        ...previous.rows,
        [planId]: { ...previous.rows[planId], draft: normalized, dirty: true, saveState: previous.rows[planId].saveState === "saving" ? "saving" : "idle", saveError: "" },
      },
    }));
  };

  const saveActivityQuantity = async (planId, { silent = false, submittedRow = null } = {}) => {
    const contextKey = activityQuantityContextKey;
    const row = submittedRow || activityQuantityRows[planId];
    const prepared = buildActivityQuantitySaveRequest({ row, context: activityQuantityContext });
    if (!prepared) return false;
    setActivityQuantityData((previous) => previous.contextKey !== contextKey ? previous : ({
      ...previous,
      rows: { ...previous.rows, [planId]: { ...previous.rows[planId], requestId: prepared.requestId, saveState: "saving", saveError: "" } },
    }));
    try {
      const result = await manageActivityQuantityAction(prepared.request);
      if (contextKey !== makeActivityQuantityContextKey(activityQuantityContext)) return;
      const saved = result?.quantity;
      if (!saved || saved.planId !== planId || !Number.isInteger(saved.revision)) throw new Error("quantity_response_invalid");
      setActivityQuantityData((previous) => previous.contextKey !== contextKey ? previous : ({
        ...previous,
        rows: {
          ...previous.rows,
          [planId]: applyActivityQuantitySave(previous.rows[planId], saved, previous.rows[planId].draft),
        },
      }));
      if (!silent) showToast("活動銷售組數已儲存", "success");
      return true;
    } catch (error) {
      if (contextKey !== makeActivityQuantityContextKey(activityQuantityContext)) return;
      setActivityQuantityData((previous) => previous.contextKey !== contextKey ? previous : ({
        ...previous,
        rows: {
          ...previous.rows,
          [planId]: { ...previous.rows[planId], saveState: error?.code === "revision_conflict" ? "conflict" : "error", saveError: activityQuantityErrorMessage(error) },
        },
      }));
      return false;
    }
  };

  const confirmActivityQuantities = () => {
    const decision = classifyDailyReportDate(inputDate);
    if (!decision.allowed) { setDateSafetyBlock(buildDateSafetyBlock(decision, "活動成績")); return; }
    const rows = activityQuantitySubmissionRows(activityQuantityRows);
    if (rows.length && activityQuantityLoadState === "ready") {
      setActivityConfirmRows({ scopeKey: activityQuantityContextKey, rows });
      if (decision.status === "BACKFILL") setActivityDateWarning(true);
    }
  };

  const saveAllActivityQuantities = async () => {
    if (activitySubmitting || !isOnline || activityConfirmRows?.scopeKey !== activityQuantityContextKey) return;
    const decision = classifyDailyReportDate(inputDate);
    if (!decision.allowed) { setActivityConfirmRows(null); setDateSafetyBlock(buildDateSafetyBlock(decision, "活動成績")); return; }
    const rows = activityConfirmRows.rows;
    setActivitySubmitting(true);
    let saved = 0;
    try {
      for (const row of rows) if (await saveActivityQuantity(row.activityPlanId, { silent: true, submittedRow: row })) saved += 1;
      setActivityConfirmRows(null);
      if (saved === rows.length) showToast(`已提交 ${saved} 筆活動成績`, "success");
      else showToast(`${saved}/${rows.length} 筆活動成績已提交；其餘請依提示處理。`, "error");
    } finally { setActivitySubmitting(false); }
  };

  const handleReset = () => {
    if (confirm("確定要重置嗎？")) {
      reportFormRevisionRef.current += 1;
      setFormData(defaultFormData);
      const brandKey = typeof currentBrand === 'string' ? currentBrand : currentBrand?.id || 'unknown';
      localStorage.removeItem(`input_draft_${brandKey}`);
      showToast("表格已重置", "info");
    }
  };

  const handlePreSubmit = async (e) => {
    e.preventDefault();
    if (isSubmitting || reportLookupBusyRef.current) return;
    if (!isOnline) return showToast("目前處於離線狀態，無法送出日報", "error");
    if (!selectedStore) return showToast("請選擇店家", "error");
    if (typeof canEditStoreReport === "function" && !canEditStoreReport(selectedStore, "editReports")) {
      return showToast("你目前沒有這間店的日報填寫權限", "error");
    }
    const safetyDecision = classifyDailyReportDate(inputDate);
    if (!safetyDecision.allowed) {
      setDateSafetyBlock(buildDateSafetyBlock(safetyDecision));
      return;
    }

    const scopeKey = reportScopeKey;
    const safeDate = toStandardDateFormat(inputDate).replace(/\//g, "-");
    reportLookupBusyRef.current = true;
    setIsResolvingReport(true);
    setReportPreflight(null);
    setExistingReportId(null);
    try {
      const response = await manageStoreDailyReportAction({
        action: "prepare", storeId: selectedStore, storeName: selectedStore,
        operationalDate: safeDate,
      });
      const resolved = parseStoreDailyReportPreflight(response);
      if (reportScopeRef.current !== scopeKey) return;
      setReportPreflight({ ...resolved, scopeKey });
      setExistingReportId(resolved.exists ? resolved.reportId : null);
      if (safetyDecision.status === "BACKFILL") setShowDateWarningModal(true);
      else setShowConfirmModal(true);
    } catch (error) {
      console.error("確認日報覆蓋目標失敗:", error);
      if (reportScopeRef.current === scopeKey) {
        showToast(error?.code === "duplicate_report_detected"
          ? "同一店家與日期已有多筆舊日報，已停止提交，請先由管理者查核。"
          : "無法由後端確認日報寫入權限或舊資料，尚未提交。", "error");
      }
    } finally {
      reportLookupBusyRef.current = false;
      setIsResolvingReport(false);
    }
  };

  const handleDateWarningConfirm = () => {
    setShowDateWarningModal(false);
    setShowConfirmModal(true);
  };

  const handleFinalSubmit = async () => {
    if (isSubmitting || !isOnline || !reportPreflight || reportPreflight.scopeKey !== reportScopeKey) return;
    const safetyDecision = classifyDailyReportDate(inputDate);
    if (!safetyDecision.allowed) {
      setShowConfirmModal(false);
      setDateSafetyBlock(buildDateSafetyBlock(safetyDecision));
      return;
    }
    if (typeof canEditStoreReport === "function" && !canEditStoreReport(selectedStore, "editReports")) {
      showToast("這間店的日報填寫權限已變更，請重新確認。", "error");
      return;
    }
    const submittingScopeKey = reportScopeKey;
    const submittingFormRevision = reportFormRevisionRef.current;
    const safeDate = toStandardDateFormat(inputDate).replace(/\//g, "-");
    const brandId = reportBrandId;
    let prepared;
    try {
      prepared = buildStoreDailyReportSubmit({
        preflight: reportPreflight, brandId, storeName: selectedStore,
        operationalDate: safeDate, formData, parseNumber,
        pending: reportPendingRequestRef.current,
      });
    } catch (error) {
      showToast("日報欄位無效或權責加總不一致，尚未送出。", "error");
      return;
    }
    reportPendingRequestRef.current = { signature: prepared.signature, requestId: prepared.requestId };
    setIsSubmitting(true);
    let serverCommitted = false;
    try {
      const response = await manageStoreDailyReportAction(prepared.request);
      if (response?.ok !== true || response.reportId !== reportPreflight.reportId ||
          !Number.isInteger(response.revision) || response.revision < reportPreflight.expectedRevision) {
        throw new Error("report_submit_response_invalid");
      }
      serverCommitted = true;
      // This readback is an independent observation; a successful Backend
      // transaction ACK already means the write committed. Never label a
      // committed report as "not written" if this subsequent read fails.
      let verifiedMatch = false;
      try {
        const docRef = doc(getCollectionPath("daily_reports"), response.reportId);
        const verifySnap = await getDocFromServer(docRef);
        const verified = verifySnap.exists() ? verifySnap.data() : null;
        verifiedMatch = validateStoreDailyReportReadback({
          result: { ...response, reportRequestId: prepared.requestId }, verified,
          expectedFields: prepared.fields, brandId, storeName: selectedStore,
          operationalDate: safeDate, normalizeStore: normalizeStoreLifecycleCore,
        });
      } catch (readbackError) {
        console.warn("日報後端已提交，但後續讀回失敗:", readbackError);
      }
      setShowConfirmModal(false);
      setShowDateWarningModal(false);
      setReportPreflight(null);
      setExistingReportId(null);
      if (!verifiedMatch) {
        showToast("後端已確認提交，但最新日報讀回尚未核對；請先查詢業績修正紀錄，勿立即重新申報。", "error");
        return;
      }
      reportPendingRequestRef.current = null;
      if (reportScopeRef.current !== submittingScopeKey || reportFormRevisionRef.current !== submittingFormRevision) {
        showToast("先前選定的日報已提交；目前畫面的新草稿已保留。", "success");
        return;
      }
      logActivity(userRole, currentUser?.name, reportPreflight.exists ? "更新日報(覆蓋)" : "提交日報", `${selectedStore} ${safeDate}`);
      setFormData(defaultFormData);
      localStorage.removeItem(`input_draft_${brandId}`);
      showToast("店務日報已由後端提交並核對；活動組數仍需獨立確認。", "success");
    } catch (error) {
      console.error("提交店務日報失敗:", error);
      if (reportScopeRef.current !== submittingScopeKey) {
        showToast("原品牌／日期的寫入回應未確認，請先核對紀錄，勿立即重新申報。", "error");
      } else if (error?.code === "revision_conflict" || error?.status === 409) {
        setShowConfirmModal(false);
        setShowDateWarningModal(false);
        setReportPreflight(null);
        setExistingReportId(null);
        reportPendingRequestRef.current = null;
        showToast("日報已由其他管理者修改，後端拒絕覆蓋；請重新確認最新資料。", "error");
      } else if (serverCommitted) {
        setShowConfirmModal(false);
        showToast("後端已確認提交，後續畫面確認異常；請先核對紀錄，勿重複申報。", "error");
      } else {
        // A lost network ACK may occur after commit. Keep the SAME requestId
        // and preflight for a safe manual retry, never mint a fresh write ID.
        showToast("無法確認本次是否已提交；如需重試，請保留此視窗並使用相同申報重試。", "error");
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  const renderField = (key) => {
    const isHeadcount = ['traffic', 'newCustomers', 'newCustomerClosings'].includes(key);
    
    return (
      <div key={key}>
        <label className={`block text-xs font-bold mb-1.5 ${key.includes('Refund') ? "text-rose-500" : "text-stone-500"}`}>
          {LABELS[key] || key}
          {isHeadcount && <span className="text-stone-300 font-normal ml-1">(Max 99)</span>}
        </label>
        <input 
          type="text" 
          value={formData[key]} 
          onChange={(e) => handleNumberChange(key, e.target.value)} 
          readOnly={key === "accrual"} 
          placeholder="0" 
          inputMode="numeric" 
          pattern="[0-9]*"
          maxLength={isHeadcount ? 2 : undefined}
          className={`w-full border-2 p-3 rounded-xl outline-none font-bold transition-all ${
            key === "accrual" 
              ? "bg-stone-100 text-stone-500 cursor-not-allowed border-stone-100" 
              : "border-stone-100 focus:border-amber-400 focus:shadow-sm focus:bg-white bg-stone-50/50"
          }`} 
        />
      </div>
    );
  };

  return (
    <div className="space-y-6">
      
      <div className="flex items-center gap-2 text-xs text-amber-600 bg-amber-50 p-2 rounded-lg justify-center border border-amber-100">
         <CheckCircle size={14} /> 店務日報：輸入內容將自動暫存 ({brandPrefix})
      </div>

      {selectedStore && delegatedStores.map(getCoreStoreName).includes(getCoreStoreName(selectedStore)) && (
        <div className="flex items-start gap-2 text-sm text-sky-700 bg-sky-50 p-3 rounded-xl border border-sky-100">
          <Users size={17} className="mt-0.5 shrink-0" />
          <div><span className="font-black">代理管理店家：</span>你可在授權期間填寫此店日報；正式績效歸屬仍維持原主管。</div>
        </div>
      )}

      <div className="bg-white p-6 rounded-2xl border border-stone-100 shadow-sm space-y-4">
        <div>
          <label className="block text-xs font-bold mb-1.5 text-stone-400 uppercase">回報日期</label>
          <SmartDatePicker 
            selectedDate={inputDate} 
            onDateSelect={setInputDate} 
            stores={[]} 
            salesData={[]} 
            maxDate={today} 
          />
        </div>
        {isBackfillDate && (
          <div className="bg-rose-50 border border-rose-200 rounded-xl p-3 flex items-start gap-2 text-rose-700">
            <AlertTriangle size={18} className="shrink-0 mt-0.5"/>
            <div>
              <p className="font-black">補登日報</p>
              <p className="text-sm font-bold">你現在填寫的是 {inputDate} 日報；本次資料會寫入歷史日期，不是目前回報日 {today}。</p>
            </div>
          </div>
        )}
        <div className="grid grid-cols-2 gap-6">
          <div>
            <label className="block text-xs font-bold mb-1.5 text-stone-400">區域</label>
            <div className="relative">
              <select value={selectedManager} onChange={(e) => { setSelectedManager(e.target.value); setSelectedStore(""); }} disabled={userRole !== "director" && Object.keys(managers || {}).length <= 1} className="w-full border-2 border-stone-100 p-3 rounded-xl font-bold text-stone-700 bg-white disabled:bg-stone-50 outline-none focus:border-amber-400 appearance-none">
                <option value="">請選擇...</option>
                {sortManagersByOrgOrder(managers, null, managerOrder).map((m) => <option key={m} value={m}>{m}區</option>)}
              </select>
            </div>
          </div>
          <div>
            <label className="block text-xs font-bold mb-1.5 text-stone-400">店家</label>
            <div className="relative">
              <select value={selectedStore} onChange={(e) => setSelectedStore(e.target.value)} disabled={!selectedManager} className="w-full border-2 border-stone-100 p-3 rounded-xl font-bold text-stone-700 bg-white disabled:bg-stone-50 outline-none focus:border-amber-400 appearance-none">
                <option value="">請選擇...</option>
                {availableStores.map((s) => <option key={s} value={s}>{s}</option>)}
              </select>
            </div>
          </div>
        </div>
      </div>

      <div className="bg-white p-6 rounded-2xl border border-stone-200 shadow-lg space-y-8">
        <div className="flex items-center gap-2 pb-2 border-b border-stone-100">
           <FileText size={20} className="text-amber-500" /> 
           <h3 className="font-bold text-stone-700 text-lg">店務數據回報</h3>
        </div>
        
        <div>
          <h4 className="text-xs font-bold text-stone-400 uppercase tracking-wider mb-4 flex items-center gap-2"><Layers size={14}/> 核心業績數據</h4>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6">
            {renderField("cash")} {renderField("accrual")} {renderField("operationalAccrual")} {renderField("skincareSales")}
          </div>
        </div>

        <div>
          <h4 className="text-xs font-bold text-stone-400 uppercase tracking-wider mb-4 flex items-center gap-2"><Users size={14}/> 新客與客流</h4>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6">
            {renderField("newCustomerSales")} {renderField("traffic")} {renderField("newCustomers")} {renderField("newCustomerClosings")}
          </div>
        </div>

        <div>
          <h4 className="text-xs font-bold text-rose-300 uppercase tracking-wider mb-4 flex items-center gap-2 border-b border-rose-50 pb-1 w-full"><TrendingDown size={14}/> 退費資訊 (若無則留白)</h4>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6">
            {renderField("refund")} {renderField("skincareRefund")}
          </div>
        </div>


        <div className="flex gap-4 pt-4 border-t border-stone-100">
          <button onClick={handleReset} className="px-6 py-4 bg-stone-100 text-stone-500 rounded-xl hover:bg-stone-200 transition-colors"><RotateCcw size={20} /></button>

          <button
            onClick={handlePreSubmit}
            disabled={isSubmitting || isResolvingReport || !isOnline}
            className={`flex-1 py-4 rounded-xl font-bold shadow-xl transition-all active:scale-95 disabled:opacity-70 flex justify-center items-center gap-2
              ${!isOnline ? 'bg-stone-300 text-stone-500 cursor-not-allowed shadow-none' : 'bg-gradient-to-r from-amber-400 via-orange-400 to-orange-500 text-white shadow-orange-200/70 hover:from-amber-500 hover:to-orange-600'}
            `}
          >
            {!isOnline ? (
              <><WifiOff className="animate-pulse" size={20}/> 離線鎖定中</>
            ) : isSubmitting || isResolvingReport ? (
              <><Activity className="animate-spin" size={20}/>{isResolvingReport ? "確認舊日報中..." : "強制驗證與提交中..."}</>
            ) : (
              "提交日報"
            )}
          </button>
        </div>
      </div>

        <section className="bg-white p-6 rounded-2xl border border-stone-200 shadow-lg space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h3 className="text-lg font-bold text-stone-700 flex items-center gap-2"><Calculator size={20} className="text-sky-700"/> 活動銷售回報</h3>
              <p className="text-xs text-stone-500 mt-1">依目前品牌、店家與回報日期讀取；活動銷售組數會獨立保存，不影響本張日報的財務業績。</p>
            </div>

          </div>

          {!selectedStore ? (
            <p className="text-sm text-stone-400 bg-stone-50 rounded-xl p-3">請先選擇店家，再讀取該營運日期適用的已發佈活動。</p>
          ) : activityQuantityLoadState === "loading" ? (
            <div role="status" aria-live="polite" className="flex min-h-[88px] items-center gap-4 rounded-2xl border border-[#F0E2CB] bg-[#FFFCF7] px-4 py-4 sm:px-5">
              <span aria-hidden="true" className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[#F9EBD2] text-[#B78138] motion-safe:animate-pulse"><Sparkles size={20}/></span>
              <div className="min-w-0"><p className="text-sm font-bold text-[#66523C]">正在準備活動資料</p><p className="mt-1 flex items-center gap-2 text-xs text-[#9B8B78]">請稍候片刻 <span aria-hidden="true" className="inline-flex items-center gap-1">{[0, 250, 500].map(delay => <span key={delay} className="h-1 w-1 rounded-full bg-[#C39A64] motion-safe:animate-pulse" style={{ animationDelay: `${delay}ms` }}/>)}</span></p></div>
            </div>
          ) : activityQuantityLoadState === "error" ? (
            <div role="alert" className="text-sm text-rose-700 bg-rose-50 border border-rose-100 rounded-xl p-3 flex flex-wrap items-center justify-between gap-3"><span>{activityQuantityError} 活動回報錯誤不會單獨阻擋日報；日報仍需網路與原有權限正常，活動組數須另行儲存。</span><button type="button" onClick={() => loadActivityQuantityContext()} className="font-bold underline">重試</button></div>
          ) : activityQuantityLoadState === "ready" && Object.keys(activityQuantityRows).length === 0 ? (
            <p className="text-sm text-stone-400 bg-stone-50 rounded-xl p-3">此店家在所選日期沒有可回報的已發佈活動。</p>
          ) : (
            <div className="space-y-3">
              {Object.values(activityQuantityRows).map((row) => {
                const amount = activityQuantityAmount(row.draft, row.fixedPrice);
                return (
                  <div key={row.activityPlanId} className="rounded-xl border border-sky-100 bg-sky-50/40 p-4 space-y-3">
                    <div className="flex flex-wrap items-baseline justify-between gap-2"><span className="font-black text-stone-700">{row.activityName}</span><span className="text-xs font-bold text-sky-700">每組固定價格 ${formatNumber(Number(row.fixedPrice) || 0)}</span></div>
                    <div className="rounded-lg bg-white p-3 text-xs text-stone-600">
                      <p className="font-bold">管理師回報合計：{row.personalDetails?.length ? `${row.personalTotal} 組` : "尚無個人回報"}</p>
                      {row.personalDetails?.map((item) => <p key={item.accountId}>{item.name}：{item.quantity} 組</p>)}
                      <p className="mt-1">以上為參考；門市戰績以主管儲存的總組數為準。</p>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-end">
                      <label className="text-xs font-bold text-stone-500">當日銷售組數<input value={row.draft} disabled={row.saveState === "saving"} onChange={(event) => updateActivityQuantityDraft(row.activityPlanId, event.target.value)} inputMode="numeric" pattern="[0-9]*" placeholder="0" className="mt-1 w-full border-2 border-sky-100 bg-white p-2.5 rounded-lg outline-none focus:border-sky-400" /></label>
                      <div className="text-xs font-bold text-stone-500">活動換算金額<div className="mt-1 min-h-11 bg-white rounded-lg border border-sky-100 p-2.5 text-sm text-sky-800">{amount === null ? "未申報" : `$${formatNumber(amount)}`}</div></div>
                    </div>
                    {row.saveState === "saved" && <p className="text-xs font-bold text-emerald-700">已獨立保存；日報財務資料尚未提交。</p>}
                    {row.saveState === "conflict" && <p className="text-xs font-bold text-rose-700">{row.saveError} 請按下方重新讀取圖示取得目前版本；未儲存輸入不會自動覆蓋。</p>}
                    {row.saveState === "error" && <p className="text-xs font-bold text-rose-700">{row.saveError} 可修正後以相同安全重試識別重新保存。</p>}
                    <p className="text-xs text-stone-500">{row.recordExists ? `已回報 ${row.quantity} 組` : "尚未回報；提交活動成績後，空白將記為 0 組。"}</p>
                  </div>
                );
              })}
            </div>
          )}
          <div className="flex gap-4 pt-4 border-t border-stone-100">
            <button type="button" aria-label="重新讀取活動成績" title="重新讀取活動成績" onClick={() => { if (Object.values(activityQuantityRows).some((row) => row.dirty) && !window.confirm("重新讀取會清除尚未儲存的活動組數，確定繼續嗎？")) return; loadActivityQuantityContext({ replaceDrafts: true }); }} disabled={!selectedStore || activityQuantityLoadState === "loading" || !isOnline || activitySubmitting || Object.values(activityQuantityRows).some((row) => row.saveState === "saving")} className="px-6 py-4 bg-stone-100 text-stone-500 rounded-xl hover:bg-stone-200 transition-colors disabled:opacity-50"><RotateCcw size={20} /></button>
            <button type="button" onClick={confirmActivityQuantities} disabled={!isOnline || activityQuantityLoadState !== "ready" || activitySubmitting || !activityQuantitySubmissionRows(activityQuantityRows).length} className="flex-1 py-4 rounded-xl font-bold shadow-xl bg-gradient-to-r from-teal-400 via-emerald-500 to-teal-600 text-white shadow-teal-200/70 hover:from-teal-500 hover:to-teal-700 transition-all disabled:opacity-50">提交活動成績</button>
          </div>
        </section>


      {activityConfirmRows && !activityDateWarning && (
        <div className="fixed inset-0 z-[999] flex items-center justify-center p-4 bg-stone-900/60 backdrop-blur-sm" role="dialog" aria-modal="true" aria-label="確認提交活動成績">
          <div className="bg-white rounded-2xl shadow-xl w-full max-w-md overflow-hidden animate-in zoom-in-95">
            <div className="bg-teal-600 p-4 flex justify-between items-center"><h3 className="text-white font-bold flex gap-2"><AlertCircle/> {isBackfillDate ? "補登活動成績確認" : "確認提交活動成績"}</h3><button type="button" aria-label="關閉" onClick={()=>setActivityConfirmRows(null)} disabled={activitySubmitting}><X className="text-white"/></button></div>
            <div className="p-6 space-y-4">
              {isBackfillDate && <div className="bg-rose-50 border border-rose-200 rounded-xl p-3 text-rose-700 font-black text-center">你正在補登 {inputDate} 活動成績；送出後資料會記在 {inputDate}。</div>}
              <div className="bg-stone-50 p-4 rounded-xl space-y-2"><div className="flex justify-between font-bold text-stone-700"><span>日期</span><span>{inputDate}</span></div><div className="flex justify-between font-bold text-stone-700"><span>店家</span><span>{selectedStore}</span></div><div className="border-t pt-2 space-y-2 max-h-52 overflow-y-auto">{activityConfirmRows.rows.map(row=><div key={row.activityPlanId} className="flex justify-between gap-3 text-sm font-bold text-teal-800"><span>{row.activityName}</span><span>{row.recordExists ? `${row.quantity} → ` : "尚未回報 → "}{row.draft} 組</span></div>)}</div></div>
              <p className="text-sm text-sky-800 font-bold bg-sky-50 p-3 rounded">此操作只更新活動組數，不會提交或修改店務日報。</p>
              <div className="flex gap-3 pt-2"><button type="button" onClick={()=>setActivityConfirmRows(null)} disabled={activitySubmitting} className="flex-1 py-3 border rounded-xl font-bold text-stone-500 hover:bg-stone-50 disabled:opacity-50">重新檢查</button><button type="button" onClick={saveAllActivityQuantities} disabled={activitySubmitting} className="flex-1 py-3 bg-teal-600 text-white rounded-xl font-bold hover:bg-teal-700 disabled:opacity-70">{activitySubmitting ? "提交中…" : isBackfillDate ? `確認補登 ${formatReportMonthDay(inputDate)} 活動成績` : "確認提交活動成績"}</button></div>
            </div>
          </div>
        </div>
      )}

      {(showDateWarningModal || activityDateWarning) && (
        <div className="fixed inset-0 z-[1000] flex items-center justify-center p-4 bg-stone-900/80 backdrop-blur-sm">
          <div className="bg-white rounded-3xl shadow-2xl w-full max-w-sm overflow-hidden animate-in zoom-in-95 border-4 border-rose-100">
            <div className="bg-rose-500 p-6 flex flex-col items-center text-center"><div className="bg-white/20 p-3 rounded-full mb-3"><Calendar size={32} className="text-white"/></div><h3 className="text-white text-xl font-extrabold tracking-wide">補登{activityDateWarning ? "活動成績" : "日報"}日期確認</h3></div>
            <div className="p-6 space-y-6 text-center">
              <div><p className="text-stone-500 font-bold mb-1">您選擇的回報日期是</p><p className="text-3xl font-mono font-black text-rose-600">{inputDate}</p></div>
              <div className="bg-rose-50 p-4 rounded-xl border border-rose-100 text-left"><p className="flex items-start gap-2 text-rose-800 text-sm font-bold"><AlertTriangle size={18} className="shrink-0 mt-0.5"/><span>你正在補登 <u>{inputDate}</u> {activityDateWarning ? "活動成績" : "日報"}；目前回報日為 {today}。本次資料會寫入 {inputDate}，不是目前回報日。{(activityDateWarning ? activityConfirmRows?.rows.some(row => row.recordExists) : existingReportId) && (<span className="block mt-2 pt-2 border-t border-rose-200 text-rose-600">⚠️ 注意：該日期已有{activityDateWarning ? "活動回報" : "日報"}紀錄，繼續提交將會 <span className="underline font-black">更新舊資料</span>！</span>)}</span></p></div>
              <div className="flex gap-3"><button onClick={() => { if (activityDateWarning) { setActivityDateWarning(false); setActivityConfirmRows(null); } else setShowDateWarningModal(false); }} className="flex-1 py-3.5 bg-stone-100 text-stone-500 rounded-xl font-bold hover:bg-stone-200 transition-colors">取消</button><button onClick={activityDateWarning ? () => setActivityDateWarning(false) : handleDateWarningConfirm} className="flex-1 py-3.5 bg-rose-600 text-white rounded-xl font-bold hover:bg-rose-700 shadow-lg shadow-rose-200 transition-all active:scale-95">確認補登日期</button></div>
            </div>
          </div>
        </div>
      )}

      <DateSafetyBlockModal block={dateSafetyBlock} onClose={() => setDateSafetyBlock(null)} />

      {showConfirmModal && (
        <div className="fixed inset-0 z-[999] flex items-center justify-center p-4 bg-stone-900/60 backdrop-blur-sm">
          <div className="bg-white rounded-2xl shadow-xl w-full max-w-md overflow-hidden animate-in zoom-in-95">
            <div className="bg-amber-400 p-4 flex justify-between items-center"><h3 className="text-white font-bold flex gap-2"><AlertCircle/> {isBackfillDate ? "補登日報確認" : "確認提交日報"}</h3><button onClick={()=>setShowConfirmModal(false)}><X className="text-white"/></button></div>
            <div className="p-6 space-y-4">
              {isBackfillDate && <div className="bg-rose-50 border border-rose-200 rounded-xl p-3 text-rose-700 font-black text-center">你正在補登 {inputDate} 日報；送出後資料會記在 {inputDate}。</div>}
              <div className="bg-stone-50 p-4 rounded-xl space-y-2"><div className="flex justify-between font-bold text-stone-700"><span>日期</span><span>{inputDate}</span></div><div className="flex justify-between font-bold text-stone-700"><span>店家</span><span>{selectedStore}</span></div><div className="flex justify-between font-bold text-amber-600 border-t pt-2"><span>現金業績</span><span>${formData.cash || "0"}</span></div><div className="flex justify-between font-bold text-indigo-600"><span>總權責</span><span>${formData.accrual || "0"}</span></div></div>
              {existingReportId && <p className="text-sm text-rose-700 font-bold bg-rose-50 p-3 rounded">該日期已有日報，提交後將更新當日店務數據，包含目前顯示為 0 的欄位。</p>}<p className="text-sm text-sky-800 font-bold bg-sky-50 p-3 rounded">此操作只提交店務日報，不會提交活動成績。</p>
              <div className="flex gap-3 pt-2">
                <button onClick={()=>setShowConfirmModal(false)} disabled={isSubmitting} className="flex-1 py-3 border rounded-xl font-bold text-stone-500 hover:bg-stone-50 disabled:opacity-50">重新檢查</button>
                <button onClick={handleFinalSubmit} disabled={isSubmitting || !isOnline} className="flex-1 py-3 bg-amber-500 text-white rounded-xl font-bold hover:bg-amber-600 disabled:opacity-70 flex justify-center items-center gap-2">
                  {!isOnline ? <WifiOff size={20}/> : isSubmitting ? <Activity className="animate-spin" size={20}/> : isBackfillDate ? `確認補登 ${formatReportMonthDay(inputDate)} 日報` : "確認提交"}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

// ============================================================================
// ★★★ 子元件 B: 管理師專用輸入介面 (TherapistInputView) ★★★
// ============================================================================
const TherapistInputView = () => {
  const { 
    currentUser, userRole, inputDate, setInputDate, showToast, logActivity,
    getCollectionPath, currentBrand,
    isOnline 
  } = useContext(AppContext);
  
  const defaultPersonalData = {
    totalRevenue: "", newCustomerRevenue: "", newCustomerSkincareRevenue: "", newCustomerCount: "", newCustomerClosings: "",
    oldCustomerRevenue: "", oldCustomerSkincareRevenue: "", oldCustomerCount: "", returnRevenue: "",
  };
  
  const [formData, setFormData] = useState(defaultPersonalData);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [hasSubmittedToday, setHasSubmittedToday] = useState(false);

  const [showConfirmModal, setShowConfirmModal] = useState(false); 
  const [showDateWarningModal, setShowDateWarningModal] = useState(false); 
  const [dateSafetyBlock, setDateSafetyBlock] = useState(null);

  const LABELS = {
    totalRevenue: "今日總業績 (新客+舊客-退費)", newCustomerRevenue: "新客業績", newCustomerSkincareRevenue: "新客保養品業績", newCustomerCount: "新客人數",
    newCustomerClosings: "新客留單人數", oldCustomerRevenue: "舊客業績", oldCustomerSkincareRevenue: "舊客保養品業績", oldCustomerCount: "舊客人數", returnRevenue: "今日當月退費業績",
  };

  const today = getReportTodayString();
  const dateSafety = classifyDailyReportDate(inputDate);
  const isBackfillDate = dateSafety.status === "BACKFILL";

  const { brandInfo } = useMemo(() => {
    let id = "CYJ", name = "CYJ";
    if (currentBrand) {
      id = typeof currentBrand === 'string' ? currentBrand : (currentBrand.id || "CYJ");
      name = typeof currentBrand === 'object' ? (currentBrand.name || currentBrand.label || id) : id;
    }
    const normalizedId = id.toLowerCase();
    if (normalizedId.includes("anniu") || normalizedId.includes("anew")) name = "安妞";
    else if (normalizedId.includes("yibo")) name = "伊啵";
    return { brandInfo: { id: normalizedId, name } };
  }, [currentBrand]);

  const resolvedTherapistStoreName = useMemo(
    () => resolveTherapistStoreName(currentUser),
    [currentUser]
  );

  const isAnniuTherapistReport = isAnniuTherapistReportBrand(currentBrand);
  const totalRevenueLabel = isAnniuTherapistReport
    ? "今日總業績 (新客+新客保養品+舊客+舊客保養品-退費)"
    : LABELS.totalRevenue;

  useEffect(() => {
    const handleWakeUp = () => {
      if (document.visibilityState === "visible" || document.hasFocus()) {
        const realToday = getReportTodayString();
        const isFormEmpty = !formData.newCustomerRevenue && !formData.oldCustomerRevenue && !formData.newCustomerSkincareRevenue && !formData.oldCustomerSkincareRevenue;
        
        if (inputDate !== realToday && isFormEmpty) {
           setInputDate(realToday);
        }
      }
    };
    document.addEventListener("visibilitychange", handleWakeUp);
    window.addEventListener("focus", handleWakeUp);
    return () => {
      document.removeEventListener("visibilitychange", handleWakeUp);
      window.removeEventListener("focus", handleWakeUp);
    };
  }, [inputDate, formData, setInputDate]);

  useEffect(() => {
    const brandKey = typeof currentBrand === 'string' ? currentBrand : currentBrand?.id || 'unknown';
    const savedDraft = localStorage.getItem(`therapist_draft_${brandKey}`); 
    if (savedDraft) {
      try {
        const parsed = JSON.parse(savedDraft);
        if (parsed.formData) setFormData({ ...defaultPersonalData, ...parsed.formData });
        
        const draftDate = parsed.date;
        if (draftDate === getReportTodayString()) {
           setInputDate(draftDate);
        }
      } catch (e) { console.error(e); }
    }
  }, [currentBrand]);

  useEffect(() => {
    const brandKey = typeof currentBrand === 'string' ? currentBrand : currentBrand?.id || 'unknown';
    const draft = { formData, date: inputDate, timestamp: Date.now() };
    localStorage.setItem(`therapist_draft_${brandKey}`, JSON.stringify(draft));
  }, [formData, inputDate, currentBrand]);

  useEffect(() => {
    const total = calculateTherapistReportTotalRevenue(formData, currentBrand);
    
    if (parseNumber(formData.totalRevenue) !== total) {
      setFormData(prev => ({ ...prev, totalRevenue: formatNumber(total) }));
    }
  }, [formData.newCustomerRevenue, formData.newCustomerSkincareRevenue, formData.oldCustomerRevenue, formData.oldCustomerSkincareRevenue, formData.returnRevenue, currentBrand]);

  useEffect(() => {
    const checkSubmission = async () => {
      if (!currentUser?.id || !isOnline) return; 
      try {
        const normalizedDate = toStandardDateFormat(inputDate);
        const safeDate = normalizedDate.replace(/\//g, "-");
        const docId = `${safeDate}_${currentUser.id}`;
        const docRef = doc(getCollectionPath("therapist_daily_reports"), docId);
        const docSnap = await getDocFromServer(docRef);
        setHasSubmittedToday(docSnap.exists());
      } catch (e) {
        console.error("檢查重複提交失敗", e);
      }
    };
    checkSubmission();
  }, [inputDate, currentUser, getCollectionPath, isOnline]);

  const handleNumberChange = (key, value) => {
    const rawValue = value.replace(/,/g, "");
    if (!/^\d*$/.test(rawValue)) return;

    const headcountFields = ['serviceCount', 'newCustomerCount', 'oldCustomerCount', 'newCustomerClosings'];
    
    if (headcountFields.includes(key)) {
      if (rawValue.length > 2) {
        showToast("⚠️ 人數不可能超過 99 人，請確認是否誤填為業績金額！", "error");
        return;
      }
      setFormData(prev => ({ ...prev, [key]: rawValue }));
    } else {
      setFormData(prev => ({ ...prev, [key]: formatNumber(rawValue) }));
    }
  };

  const handlePreSubmit = () => {
    if (!isOnline) return showToast("目前處於離線狀態，無法送出日報", "error");
    const safetyDecision = classifyDailyReportDate(inputDate);
    if (!safetyDecision.allowed) {
      setDateSafetyBlock(buildDateSafetyBlock(safetyDecision));
      return;
    }
    const hasData = formData.newCustomerRevenue || formData.newCustomerSkincareRevenue || formData.oldCustomerRevenue || formData.oldCustomerSkincareRevenue || formData.newCustomerCount || formData.oldCustomerCount || formData.returnRevenue;
    if (!hasData) return showToast("請至少輸入一項業績或人數數據", "error");
    
    if (safetyDecision.status === "BACKFILL") {
      setShowDateWarningModal(true);
    } else {
      setShowConfirmModal(true);
    }
  };

  const handleDateWarningConfirm = () => {
    setShowDateWarningModal(false);
    setShowConfirmModal(true);
  };

  const handleFinalSubmit = async () => {
    if (isSubmitting || !isOnline) return;
    const safetyDecision = classifyDailyReportDate(inputDate);
    if (!safetyDecision.allowed) {
      setShowConfirmModal(false);
      setDateSafetyBlock(buildDateSafetyBlock(safetyDecision));
      return;
    }
    setIsSubmitting(true);

    try {
      if (!currentUser || !currentUser.id) throw new Error("目前使用者 ID 無法辨識，請重新登入！");

      const normalizedDate = toStandardDateFormat(inputDate);
      const safeDate = normalizedDate.replace(/\//g, "-");
      const docId = `${safeDate}_${currentUser.id}`;
      const brandId = typeof currentBrand === 'string' ? currentBrand : currentBrand?.id || 'unknown';
      
      const payload = {
        date: safeDate, 
        therapistId: currentUser.id,
        therapistName: currentUser.name,
        storeName: resolvedTherapistStoreName || "未註記店家", 
        brandId: brandId, 
        
        totalRevenue: parseNumber(formData.totalRevenue),
        newCustomerRevenue: parseNumber(formData.newCustomerRevenue),
        ...(isAnniuTherapistReport ? { newCustomerSkincareRevenue: parseNumber(formData.newCustomerSkincareRevenue) } : {}),
        newCustomerCount: parseNumber(formData.newCustomerCount),
        newCustomerClosings: parseNumber(formData.newCustomerClosings),
        oldCustomerRevenue: parseNumber(formData.oldCustomerRevenue),
        ...(isAnniuTherapistReport ? { oldCustomerSkincareRevenue: parseNumber(formData.oldCustomerSkincareRevenue) } : {}),
        oldCustomerCount: parseNumber(formData.oldCustomerCount),
        returnRevenue: parseNumber(formData.returnRevenue),
        
        updatedAt: serverTimestamp(),
      };

      const docRef = doc(getCollectionPath("therapist_daily_reports"), docId);
      await setDoc(docRef, payload);
      
      // ★ 絕對關鍵：強制向伺服器要資料，確保沒有被防火牆阻擋
      const verifySnap = await getDocFromServer(docRef);
      if (verifySnap.exists()) {
        logActivity("therapist", currentUser.name, "個人日報提交", `${safeDate} 業績`);

        // Summary dirty 與重算 Queue 由後端 onWrite 依歷史月份統一處理。

        showToast("提交成功！", "success");
        setHasSubmittedToday(true);
        setFormData(defaultPersonalData);
        localStorage.removeItem(`therapist_draft_${brandId}`);
        setShowConfirmModal(false); 
      } else {
        throw new Error("寫入失敗，雲端查無資料。");
      }
    } catch (e) {
      console.error("提交過程發生錯誤:", e);
      // 如果權限不足，這裡就會明確顯示出來
      showToast("提交失敗: 資料庫權限阻擋或網路異常", "error");
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="max-w-xl mx-auto space-y-6 pb-20">
      <div className={`bg-gradient-to-br ${brandInfo.id.includes('anniu') ? 'from-teal-500 to-emerald-600' : brandInfo.id.includes('yibo') ? 'from-purple-500 to-indigo-600' : 'from-indigo-600 to-blue-600'} rounded-2xl p-6 text-white shadow-lg relative overflow-hidden`}>
        <div className="relative z-10">
          <h2 className="text-2xl font-bold flex items-center gap-2 mb-1">
            <User className="text-white/80" /> {currentUser?.name} 您好
          </h2>
          <p className="text-white/80 text-sm opacity-90">
            所屬店家：{formatTherapistStoreLabel(resolvedTherapistStoreName)}
          </p>
        </div>
        <div className="absolute right-0 bottom-0 opacity-10 pointer-events-none">
          <Star size={120} />
        </div>
      </div>

      <div className="bg-stone-50 p-4 rounded-2xl border border-stone-200 flex flex-col sm:flex-row sm:justify-between sm:items-center gap-3">
         <span className="text-stone-500 font-bold text-sm">回報日期</span>
         <div className="w-full sm:w-auto">
            <SmartDatePicker 
              selectedDate={inputDate} 
              onDateSelect={setInputDate} 
              maxDate={today} 
            />
         </div>
      </div>

       {isBackfillDate && (
         <div className="bg-rose-50 border border-rose-200 rounded-xl p-3 flex items-start gap-2 text-rose-700">
           <AlertTriangle size={18} className="shrink-0 mt-0.5"/>
           <div>
             <p className="font-black">補登日報</p>
             <p className="text-sm font-bold">你現在填寫的是 {inputDate} 個人日報；本次資料會寫入歷史日期，不是目前回報日 {today}。</p>
           </div>
         </div>
       )}

      {hasSubmittedToday && (
        <div className="bg-emerald-50 text-emerald-600 p-3 rounded-xl text-sm font-bold flex items-center gap-2 border border-emerald-100">
          <CheckCircle size={16}/> 您已完成 {inputDate} 的回報。
        </div>
      )}

      <Card title="個人績效回報">
        <div className="space-y-6">
          <div className="bg-indigo-50 p-4 rounded-xl border border-indigo-100">
             <label className="text-xs font-bold text-indigo-500 mb-1 flex items-center gap-1">
                <Calculator size={12}/> {totalRevenueLabel} (自動加總)
             </label>
             <div className="relative">
                <DollarSign size={18} className="absolute left-3 top-3.5 text-indigo-400"/>
                <input type="text" value={formData.totalRevenue} readOnly className="w-full pl-10 pr-3 py-3 border-2 border-indigo-200 rounded-xl font-mono text-2xl font-bold text-indigo-700 bg-white outline-none" placeholder="0" />
             </div>
          </div>

          <div>
            <h4 className="text-xs font-bold text-stone-400 uppercase tracking-wider mb-2 flex items-center gap-2"><Star size={12}/> 新客數據</h4>
            <div className="grid grid-cols-2 gap-4">
                <div><label className="text-xs font-bold text-stone-500 mb-1 block">{LABELS.newCustomerRevenue}</label><input type="text" value={formData.newCustomerRevenue} onChange={(e) => handleNumberChange("newCustomerRevenue", e.target.value)} placeholder="0" className="w-full border-2 p-3 rounded-xl font-bold text-amber-600 focus:border-amber-400 outline-none" inputMode="numeric" pattern="[0-9]*"/></div>
                {isAnniuTherapistReport ? (
                  <div><label className="text-xs font-bold text-stone-500 mb-1 block">{LABELS.newCustomerSkincareRevenue}</label><input type="text" value={formData.newCustomerSkincareRevenue} onChange={(e) => handleNumberChange("newCustomerSkincareRevenue", e.target.value)} placeholder="0" className="w-full border-2 p-3 rounded-xl font-bold text-teal-600 focus:border-teal-400 outline-none" inputMode="numeric" pattern="[0-9]*"/></div>
                ) : (
                  <div><label className="text-xs font-bold text-stone-500 mb-1 block">{LABELS.newCustomerCount} <span className="text-stone-300 font-normal">(Max 99)</span></label><input type="text" value={formData.newCustomerCount} onChange={(e) => handleNumberChange("newCustomerCount", e.target.value)} placeholder="0" className="w-full border-2 p-3 rounded-xl font-bold text-stone-700 focus:border-amber-400 outline-none" inputMode="numeric" pattern="[0-9]*" maxLength={2}/></div>
                )}
                {isAnniuTherapistReport && <div><label className="text-xs font-bold text-stone-500 mb-1 block">{LABELS.newCustomerCount} <span className="text-stone-300 font-normal">(Max 99)</span></label><input type="text" value={formData.newCustomerCount} onChange={(e) => handleNumberChange("newCustomerCount", e.target.value)} placeholder="0" className="w-full border-2 p-3 rounded-xl font-bold text-stone-700 focus:border-amber-400 outline-none" inputMode="numeric" pattern="[0-9]*" maxLength={2}/></div>}
                <div className={isAnniuTherapistReport ? "" : "col-span-2"}><label className="text-xs font-bold text-stone-500 mb-1 block">{LABELS.newCustomerClosings} <span className="text-stone-300 font-normal">(Max 99)</span></label><input type="text" value={formData.newCustomerClosings} onChange={(e) => handleNumberChange("newCustomerClosings", e.target.value)} placeholder="0" className="w-full border-2 p-3 rounded-xl font-bold text-stone-700 focus:border-amber-400 outline-none" inputMode="numeric" pattern="[0-9]*" maxLength={2}/></div>
            </div>
          </div>

          <div>
            <h4 className="text-xs font-bold text-stone-400 uppercase tracking-wider mb-2 flex items-center gap-2"><Users size={12}/> 舊客數據</h4>
            <div className="grid grid-cols-2 gap-4">
                <div><label className="text-xs font-bold text-stone-500 mb-1 block">{LABELS.oldCustomerRevenue}</label><input type="text" value={formData.oldCustomerRevenue} onChange={(e) => handleNumberChange("oldCustomerRevenue", e.target.value)} placeholder="0" className="w-full border-2 p-3 rounded-xl font-bold text-indigo-600 focus:border-indigo-400 outline-none" inputMode="numeric" pattern="[0-9]*"/></div>
                {isAnniuTherapistReport ? (
                  <div><label className="text-xs font-bold text-stone-500 mb-1 block">{LABELS.oldCustomerSkincareRevenue}</label><input type="text" value={formData.oldCustomerSkincareRevenue} onChange={(e) => handleNumberChange("oldCustomerSkincareRevenue", e.target.value)} placeholder="0" className="w-full border-2 p-3 rounded-xl font-bold text-teal-600 focus:border-teal-400 outline-none" inputMode="numeric" pattern="[0-9]*"/></div>
                ) : (
                  <div><label className="text-xs font-bold text-stone-500 mb-1 block">{LABELS.oldCustomerCount} <span className="text-stone-300 font-normal">(Max 99)</span></label><input type="text" value={formData.oldCustomerCount} onChange={(e) => handleNumberChange("oldCustomerCount", e.target.value)} placeholder="0" className="w-full border-2 p-3 rounded-xl font-bold text-stone-700 focus:border-indigo-400 outline-none" inputMode="numeric" pattern="[0-9]*" maxLength={2}/></div>
                )}
                {isAnniuTherapistReport && <div className="col-span-2"><label className="text-xs font-bold text-stone-500 mb-1 block">{LABELS.oldCustomerCount} <span className="text-stone-300 font-normal">(Max 99)</span></label><input type="text" value={formData.oldCustomerCount} onChange={(e) => handleNumberChange("oldCustomerCount", e.target.value)} placeholder="0" className="w-full border-2 p-3 rounded-xl font-bold text-stone-700 focus:border-indigo-400 outline-none" inputMode="numeric" pattern="[0-9]*" maxLength={2}/></div>}
            </div>
          </div>

          <div>
             <label className="text-xs font-bold text-rose-500 mb-1 block flex items-center gap-1"><TrendingDown size={12}/> {LABELS.returnRevenue}</label>
             <input type="text" value={formData.returnRevenue} onChange={(e) => handleNumberChange("returnRevenue", e.target.value)} placeholder="0" className="w-full border-2 p-3 rounded-xl font-bold text-rose-600 border-rose-100 focus:border-rose-400 outline-none mb-4" inputMode="numeric" pattern="[0-9]*"/>
          </div>

          <PersonalActivityReport storeId={resolvedTherapistStoreName} operationalDate={toStandardDateFormat(inputDate).replace(/\//g, "-")} />

          <button 
            onClick={handlePreSubmit} 
            disabled={isSubmitting || !isOnline} 
            className={`w-full py-4 rounded-xl font-bold shadow-lg transition-all flex items-center justify-center gap-2 active:scale-95 disabled:opacity-50
              ${!isOnline ? 'bg-stone-300 text-stone-500 cursor-not-allowed shadow-none' : 'bg-indigo-600 hover:bg-indigo-700 text-white'}
            `}
          >
            {!isOnline ? (
              <><WifiOff className="animate-pulse" size={20}/> 離線鎖定中</>
            ) : isSubmitting ? (
              <><Activity className="animate-spin" size={20}/> 提交中...</>
            ) : (
              <><Upload size={20}/> 提交個人日報</>
            )}
          </button>
        </div>
      </Card>

      {showDateWarningModal && (
        <div className="fixed inset-0 z-[1000] flex items-center justify-center p-4 bg-stone-900/80 backdrop-blur-sm">
          <div className="bg-white rounded-3xl shadow-2xl w-full max-w-sm overflow-hidden animate-in zoom-in-95 border-4 border-rose-100">
            <div className="bg-rose-500 p-6 flex flex-col items-center text-center"><div className="bg-white/20 p-3 rounded-full mb-3"><Calendar size={32} className="text-white"/></div><h3 className="text-white text-xl font-extrabold tracking-wide">補登日報日期確認</h3></div>
            <div className="p-6 space-y-6 text-center">
              <div><p className="text-stone-500 font-bold mb-1">您選擇的回報日期是</p><p className="text-3xl font-mono font-black text-rose-600">{inputDate}</p></div>
              <div className="bg-rose-50 p-4 rounded-xl border border-rose-100 text-left"><p className="flex items-start gap-2 text-rose-800 text-sm font-bold"><AlertTriangle size={18} className="shrink-0 mt-0.5"/><span>你正在補登 <u>{inputDate}</u> 個人日報；目前回報日為 {today}。本次資料會寫入 {inputDate}，不是目前回報日。{hasSubmittedToday && (<span className="block mt-2 pt-2 border-t border-rose-200 text-rose-600">⚠️ 注意：該日期已有您的回報紀錄，繼續提交將會 <span className="underline font-black">覆蓋舊資料</span>！</span>)}</span></p></div>
              <div className="flex gap-3"><button onClick={() => setShowDateWarningModal(false)} className="flex-1 py-3.5 bg-stone-100 text-stone-500 rounded-xl font-bold hover:bg-stone-200 transition-colors">取消</button><button onClick={handleDateWarningConfirm} className="flex-1 py-3.5 bg-rose-600 text-white rounded-xl font-bold hover:bg-rose-700 shadow-lg shadow-rose-200 transition-all active:scale-95">確認補登日期</button></div>
            </div>
          </div>
        </div>
      )}

      <DateSafetyBlockModal block={dateSafetyBlock} onClose={() => setDateSafetyBlock(null)} />

      {showConfirmModal && (
        <div className="fixed inset-0 z-[999] flex items-center justify-center p-4 bg-stone-900/60 backdrop-blur-sm">
          <div className="bg-white rounded-2xl shadow-xl w-full max-w-md overflow-hidden animate-in zoom-in-95">
            <div className="bg-indigo-600 p-4 flex justify-between items-center"><h3 className="text-white font-bold flex gap-2"><AlertCircle/> {isBackfillDate ? "補登日報確認" : "確認提交"}</h3><button onClick={()=>setShowConfirmModal(false)}><X className="text-white"/></button></div>
            <div className="p-6 space-y-4">
              {isBackfillDate && <div className="bg-rose-50 border border-rose-200 rounded-xl p-3 text-rose-700 font-black text-center">你正在補登 {inputDate} 個人日報；送出後資料會記在 {inputDate}。</div>}
              <div className="bg-stone-50 p-4 rounded-xl space-y-2 text-sm"><div className="flex justify-between font-bold text-stone-700"><span>日期</span><span>{inputDate}</span></div><div className="flex justify-between font-bold text-stone-700"><span>人員</span><span>{currentUser?.name}</span></div><div className="border-t border-stone-200 my-2 pt-2 space-y-1"><div className="flex justify-between"><span className="text-stone-500">今日總業績</span><span className="font-mono font-bold text-indigo-600 text-lg">${formData.totalRevenue || 0}</span></div><div className="flex justify-between text-xs text-stone-400 pl-2"><span>{isAnniuTherapistReport ? `(新客 ${formData.newCustomerRevenue || 0} + 新客保養品 ${formData.newCustomerSkincareRevenue || 0} + 舊客 ${formData.oldCustomerRevenue || 0} + 舊客保養品 ${formData.oldCustomerSkincareRevenue || 0})` : `(新客 ${formData.newCustomerRevenue || 0} + 舊客 ${formData.oldCustomerRevenue || 0})`}</span></div><div className="flex justify-between mt-2"><span className="text-stone-500">退費業績</span><span className="font-mono font-bold text-rose-500">${formData.returnRevenue || 0}</span></div></div></div>
              {hasSubmittedToday && <p className="text-xs text-rose-500 font-bold bg-rose-50 p-2 rounded flex items-center gap-1"><AlertTriangle size={12}/> 提醒：資料將覆蓋當日舊紀錄。</p>}
              <div className="flex gap-3 pt-2">
                <button onClick={()=>setShowConfirmModal(false)} disabled={isSubmitting} className="flex-1 py-3 border rounded-xl font-bold text-stone-500 hover:bg-stone-50 disabled:opacity-50">返回</button>
                <button onClick={handleFinalSubmit} disabled={isSubmitting || !isOnline} className="flex-1 py-3 bg-indigo-600 text-white rounded-xl font-bold hover:bg-indigo-700 shadow-md disabled:opacity-70 flex justify-center items-center gap-2">
                  {!isOnline ? <WifiOff size={20}/> : isSubmitting ? <Activity className="animate-spin" size={20}/> : isBackfillDate ? `確認補登 ${formatReportMonthDay(inputDate)} 日報` : "確認提交"}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

    </div>
  );
};

const InputView = () => {
  const { userRole } = useContext(AppContext);
  return (
    <ViewWrapper>
      {userRole === "therapist" ? <TherapistInputView /> : <StoreInputView />}
    </ViewWrapper>
  );
};

export default InputView;
