import React, { useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { Plus, Save, RefreshCw, Edit2, AlertCircle, Archive } from "lucide-react";
import { AppContext } from "../AppContext";
import { ViewWrapper, Card, AsyncActionButton } from "./SharedUI";
import ActivityPerformancePanel from "./ActivityPerformancePanel";
import ActivityPersonalPanel from "./ActivityPersonalPanel";
import ActivityStaffPerformance from "./ActivityStaffPerformance";
import ActivityStoreTargets from "./ActivityStoreTargets";
import { activityPlanManagementAction } from "./activityPlanListActions.mjs";
import { defaultActivityTargetRegion } from "./activityTargetRegions.mjs";
import SmartDatePicker from "./SmartDatePicker";
import SmartMonthPicker from "./SmartMonthPicker";
import { activityOverlapsMonth } from "../utils/activityPerformanceUI";
import {
  emptyActivityDraft,
  changeActivityStartDate,
  normalizeActivityDraftForSubmit,
  activityPlanErrorMessage,
  formatActivityUpdatedAt, activityPlanActionLabel, activityDisplayStatus, taipeiToday,
} from "../utils/activityPlanDraftUI.mjs";

const dayAfter = (date) => { const value = new Date(`${date}T00:00:00Z`); value.setUTCDate(value.getUTCDate() + 1); return value.toISOString().slice(0, 10); };
const createRequestId = () => globalThis.crypto?.randomUUID?.().replaceAll("-", "") || `${Date.now()}${Math.random().toString(36).slice(2)}`;

export default function ActivityPlanView() {
  const {
    currentBrand, showToast, openConfirm, activityPlanActionGrants, selectedYear, selectedMonth, setSelectedYear, setSelectedMonth,
    manageActivityPlanAction, manageActivityPerformanceAction, manageActivityPersonalAction, officialManagers = {}, managerOrder = [], userRole, directorLevel, currentUser,
  } = useContext(AppContext);
  const brandId = String(currentBrand?.id || "").toLowerCase();
  const brandGeneration = useRef({ id: brandId, value: 0 });
  if (brandGeneration.current.id !== brandId) brandGeneration.current = { id: brandId, value: brandGeneration.current.value + 1 };
  // App publishes only verified, identity-scoped effective actions. Never
  // consult generic director grants directly in the Activity Plan view.
  const actions = useMemo(() => new Set(
    Array.isArray(activityPlanActionGrants) ? activityPlanActionGrants : [],
  ), [activityPlanActionGrants]);
  const canView = actions.has("view");
  const isManager = ["manager", "store", "therapist"].includes(userRole);
  const listMonth = `${selectedYear}-${String(selectedMonth).padStart(2, "0")}`;
  const [plans, setPlans] = useState([]);
  const [performanceView, setPerformanceView] = useState("store");
  const [targetView, setTargetView] = useState("store");
  const [performanceMonth, setPerformanceMonth] = useState(listMonth);
  const [targetMonth, setTargetMonth] = useState(listMonth);
  const targetDirty = useRef({ store: false, staff: false });
  const setStoreTargetDirty = useCallback((dirty) => { targetDirty.current.store = dirty; }, []);
  const setStaffTargetDirty = useCallback((dirty) => { targetDirty.current.staff = dirty; }, []);
  useEffect(() => {
    setPerformanceMonth(listMonth);
    if (!targetDirty.current.store && !targetDirty.current.staff) setTargetMonth(listMonth);
  }, [listMonth]);
  const changeTargetMonth = (value) => {
    if (!value || value === targetMonth) return;
    if ((targetDirty.current.store || targetDirty.current.staff) && !window.confirm("目標尚未儲存，切換月份會捨棄修改。確定要繼續嗎？")) return;
    targetDirty.current = { store: false, staff: false };
    setTargetMonth(value);
  };
  const [today, setToday] = useState(taipeiToday);
  useEffect(() => {
    const refreshToday = () => setToday(taipeiToday());
    const timer = window.setInterval(refreshToday, 60000);
    document.addEventListener("visibilitychange", refreshToday);
    return () => { window.clearInterval(timer); document.removeEventListener("visibilitychange", refreshToday); };
  }, []);
  const [eligibleStores, setEligibleStores] = useState([]);
  const visiblePlans = useMemo(() => plans.filter((plan) => activityOverlapsMonth(plan, listMonth)), [plans, listMonth]);
  const performancePlans = useMemo(() => plans.filter((plan) => activityOverlapsMonth(plan, performanceMonth)), [plans, performanceMonth]);
  const targetPlans = useMemo(() => plans.filter((plan) => activityOverlapsMonth(plan, targetMonth)), [plans, targetMonth]);
  const [draft, setDraft] = useState(emptyActivityDraft);
  const [editing, setEditing] = useState(null);
  const [closeContext, setCloseContext] = useState(null);
  const [correctionKey, setCorrectionKey] = useState("");
  const [correctionQuantity, setCorrectionQuantity] = useState("");
  const [correctionReason, setCorrectionReason] = useState("");
  const [listState, setListState] = useState("loading");
  const [listError, setListError] = useState("");
  const [actionError, setActionError] = useState("");
  const [openingPlanId, setOpeningPlanId] = useState("");
  const [savingDraft, setSavingDraft] = useState(false);
  const [savingStores, setSavingStores] = useState(false);
  const [refreshIndex, setRefreshIndex] = useState(0);
  const [selectedRegion, setSelectedRegion] = useState("");
  const [selectedStore, setSelectedStore] = useState("");
  const [revisionRegion, setRevisionRegion] = useState("");
  const [revisionStore, setRevisionStore] = useState("");
  const [storeEffectiveDate, setStoreEffectiveDate] = useState("");
  const [testStore, setTestStore] = useState("");
  const [testAddRevision, setTestAddRevision] = useState("");
  const [testRemoveRevision, setTestRemoveRevision] = useState("");
  const [historyReason, setHistoryReason] = useState("");
  const [priceFocused, setPriceFocused] = useState(false);
  const [extensionEndDate, setExtensionEndDate] = useState("");
  const readEpochRef = useRef(0);
  const createAttemptRef = useRef({ payload: "", id: "" });

  // This result is the only authority for selectable stores. Login directory
  // stores are NOT substituted for server-verified lifecycle eligibility.
  useEffect(() => {
    let disposed = false;
    if (!canView) {
      setPlans([]);
      setEligibleStores([]);
      setListState("not_allowed");
      return undefined;
    }
    setListState("loading");
    setListError("");
    setEligibleStores([]);
    (async () => {
      try {
        const result = await manageActivityPlanAction({ action: "list_drafts", startDate: draft.startDate, months: [...new Set([listMonth, performanceMonth, targetMonth])] });
        if (disposed) return;
        if (result?.ok !== true || !Array.isArray(result.plans) || !Array.isArray(result.eligibleStoreIds)) {
          throw new Error("活動方案服務回傳的門市資格資料不完整。");
        }
        if (result.plans.some((plan) => String(plan.brandId || "").toLowerCase() !== brandId)) {
          throw new Error("活動方案回應品牌不一致，已停止套用結果。");
        }
        setPlans(result.plans);
        setEligibleStores([...new Set(result.eligibleStoreIds.filter((id) => typeof id === "string" && id.trim()))].sort());
        setListState("ready");
      } catch (error) {
        if (disposed) return;
        setPlans([]);
        setEligibleStores([]);
        setListState("error");
        setListError(activityPlanErrorMessage(error));
      }
    })();
    return () => { disposed = true; };
  }, [canView, manageActivityPlanAction, draft.startDate, brandId, refreshIndex, listMonth, performanceMonth, targetMonth]);

  // Brand transitions must not retain draft data or a create idempotency key
  // from the previous brand. No cross-brand fallback is allowed.
  useEffect(() => {
    readEpochRef.current += 1;
    createAttemptRef.current = { payload: "", id: "" };
    setEditing(null);
    setSavingDraft(false);
    setSavingStores(false);
    setOpeningPlanId("");
    setActionError("");
    setPriceFocused(false);
    setDraft(emptyActivityDraft());
  }, [brandId]);

  const requestReload = useCallback(() => setRefreshIndex((value) => value + 1), []);

  const toggleStore = (storeId) => setDraft((previous) => {
    if (!eligibleStores.includes(storeId)) return previous;
    const selected = previous.applicableStoreIds.includes(storeId);
    const applicableStoreIds = selected
      ? previous.applicableStoreIds.filter((id) => id !== storeId)
      : [...previous.applicableStoreIds, storeId].sort();
    const targetGroupsByStoreId = { ...previous.targetGroupsByStoreId };
    if (selected) delete targetGroupsByStoreId[storeId];
    else targetGroupsByStoreId[storeId] = true ? "0" : "";
    return { ...previous, applicableStoreIds, targetGroupsByStoreId };
  });

  const save = async () => {
    const canSave = editing ? actions.has("edit") : actions.has("create");
    if (savingDraft || savingStores || !canSave || (editing?.status === "published" && editing.hasActivitySales !== false)) return;
    const requestBrandGeneration = brandGeneration.current.value;
    setSavingDraft(true);
    setActionError("");
    try {
      if (listState !== "ready") throw new Error("請先完成適用門市資格讀取，才可儲存草稿。");
      const payload = normalizeActivityDraftForSubmit(draft, eligibleStores);
      const requestBody = editing
        ? { action: editing.status === "published" ? "amend_published" : "edit_draft", planId: editing.id, expectedRevision: editing.revision, draft: payload }
        : (() => {
          // Keep one request id across retries of the identical payload. A
          // network timeout must not create duplicate drafts on another click.
          const fingerprint = JSON.stringify(payload);
          if (createAttemptRef.current.payload !== fingerprint) {
            createAttemptRef.current = { payload: fingerprint, id: createRequestId() };
          }
          return { action: "create_draft", draft: { ...payload, createRequestId: createAttemptRef.current.id } };
        })();
      const result = await manageActivityPlanAction(requestBody);
      if (brandGeneration.current.value !== requestBrandGeneration) return null;
      if (result?.ok !== true || !result?.plan) throw new Error("活動儲存回應不完整，請先重新載入確認，避免重複建立。");
      createAttemptRef.current = { payload: "", id: "" };
      if (editing?.status === "published") {
        setEditing(result.plan);
        setDraft({ name: result.plan.name || "", startDate: result.plan.startDate, endDate: result.plan.endDate, fixedUnitPrice: String(result.plan.fixedUnitPrice ?? ""), applicableStoreIds: result.plan.applicableStoreIds || [], targetGroupsByStoreId: result.plan.targetGroupsByStoreId || {} });
      } else {
        setEditing(null);
        setDraft(emptyActivityDraft());
      }
      showToast(editing ? (editing.status === "published" ? "已修正活動方案" : "活動草稿已更新") : "活動草稿已儲存", "success");
      requestReload();
      return result;
    } catch (error) {
      if (brandGeneration.current.value === requestBrandGeneration) setActionError(activityPlanErrorMessage(error));
      return null;
    } finally { if (brandGeneration.current.value === requestBrandGeneration) setSavingDraft(false); }
  };

  const openPlan = async (plan) => {
    if (savingDraft || savingStores || !canView || !plan?.id) return;
    const requestEpoch = ++readEpochRef.current;
    const requestBrandGeneration = brandGeneration.current.value;
    automaticRegionKey.current.revision = "";
    setOpeningPlanId(plan.id);
    setTestStore(""); setTestAddRevision(""); setTestRemoveRevision(""); setHistoryReason("");
    setStoreEffectiveDate(""); setCorrectionKey(""); setCorrectionQuantity(""); setCorrectionReason("");
    setActionError("");
    try {
      const result = await manageActivityPlanAction({ action: "read_draft", planId: plan.id, startDate: plan.startDate });
      if (requestEpoch !== readEpochRef.current || brandGeneration.current.value !== requestBrandGeneration) return;
      const current = result?.plan;
      if (result?.ok !== true || !current || String(current.brandId || "").toLowerCase() !== brandId) {
        throw new Error("活動方案讀取結果不完整或品牌不一致。");
      }
      setEditing(current);
      setCloseContext(null);
      if (current.status === "closed") {
        const closed=await manageActivityPlanAction({action:"read_close_context",planId:current.id});
        if (requestEpoch !== readEpochRef.current || brandGeneration.current.value !== requestBrandGeneration) return;
        setCloseContext(closed);
      }
      setExtensionEndDate(current.endDate || "");
      setPriceFocused(false);
      setDraft({
        name: current.name || "",
        startDate: current.startDate, endDate: current.endDate,
        fixedUnitPrice: String(current.fixedUnitPrice ?? ""),
        applicableStoreIds: current.applicableStoreIds || [],
        targetGroupsByStoreId: current.targetGroupsByStoreId || {},
      });
      if (Array.isArray(result.eligibleStoreIds)) {
        setEligibleStores([...new Set(result.eligibleStoreIds)].sort());
      }
    } catch (error) {
      if (requestEpoch === readEpochRef.current && brandGeneration.current.value === requestBrandGeneration) setActionError(activityPlanErrorMessage(error));
    } finally {
      if (requestEpoch === readEpochRef.current && brandGeneration.current.value === requestBrandGeneration) setOpeningPlanId("");
    }
  };

  const refreshCloseContext = async (plan, requestBrandGeneration) => {
    const context=await manageActivityPlanAction({action:"read_close_context",planId:plan.id});
    if (brandGeneration.current.value !== requestBrandGeneration) return false;
    if (!context?.ok) throw new Error("無法讀取結案資料。");
    setCloseContext(context);
    return true;
  };
  const confirmParticipationHistory = () => {
    const requestBrandGeneration = brandGeneration.current.value;
    if (!editing) return;
    const hasPair=Boolean(testStore || testAddRevision || testRemoveRevision);
    const pair=hasPair ? {storeId:testStore.trim(),addRevision:Number(testAddRevision),removeRevision:Number(testRemoveRevision)} : null;
    if (hasPair && (!pair.storeId || !Number.isInteger(pair.addRevision) || !Number.isInteger(pair.removeRevision) || pair.addRevision<1 || pair.removeRevision<1 || !historyReason.trim())) { setActionError("請完整填寫測試門市、加入與移除版本及確認原因。");return; }
    openConfirm("確認舊活動參加紀錄", "系統會核對歷史紀錄與銷售資料，並保留本次確認紀錄。", async()=>{
      if (brandGeneration.current.value !== requestBrandGeneration) return;
      try {const result=await manageActivityPlanAction({action:"confirm_participation_history",planId:editing.id,expectedRevision:editing.revision,confirmedTestPairs:pair?[pair]:[],confirmationReason:historyReason});
      if (brandGeneration.current.value !== requestBrandGeneration) return;
        setEditing(result.plan);requestReload();showToast("已確認門市參加期間", "success");
      } catch(error){if (brandGeneration.current.value === requestBrandGeneration) setActionError(activityPlanErrorMessage(error));}
    });
  };
  const closeActivity = () => {
    const requestBrandGeneration = brandGeneration.current.value;
    if (!editing || !actions.has("close")) return;
    openConfirm("確認結案", "系統會檢查各參加門市每天的回報是否完整，並保留結案紀錄。", async () => {
      if (brandGeneration.current.value !== requestBrandGeneration) return;
      try { const result=await manageActivityPlanAction({action:"close_published",planId:editing.id,expectedRevision:editing.revision});
      if (brandGeneration.current.value !== requestBrandGeneration) return;
        setEditing(result.plan); if (!await refreshCloseContext(result.plan, requestBrandGeneration)) return; requestReload(); showToast("活動已結案", "success");
      } catch(error){ if (brandGeneration.current.value === requestBrandGeneration) setActionError(activityPlanErrorMessage(error)); }
    });
  };
  const proposeCloseRevision = async () => {
    const requestBrandGeneration = brandGeneration.current.value;
    try {
      if (!correctionKey || correctionQuantity === "" || !correctionReason.trim()) throw new Error("請選擇回報紀錄並填寫更正組數與原因。");
      const quantity=Number(correctionQuantity);
      if (!Number.isSafeInteger(quantity) || quantity<0) throw new Error("更正組數必須是非負整數。");
      await manageActivityPlanAction({action:"propose_close_revision",planId:editing.id,expectedRevision:editing.revision,requestId:createRequestId(),correction:{key:correctionKey,quantity,reason:correctionReason}});
      if (brandGeneration.current.value !== requestBrandGeneration) return;
      setCorrectionQuantity("");setCorrectionReason("");if (!await refreshCloseContext(editing, requestBrandGeneration)) return;showToast("修訂已送出，等待核准", "success");
    } catch(error){ if (brandGeneration.current.value === requestBrandGeneration) setActionError(activityPlanErrorMessage(error)); }
  };
  const approveCloseRevision = async (requestId) => {
    const requestBrandGeneration = brandGeneration.current.value;
    try { const result=await manageActivityPlanAction({action:"approve_close_revision",planId:editing.id,expectedRevision:editing.revision,requestId});
      if (brandGeneration.current.value !== requestBrandGeneration) return;
      setEditing(result.plan);if (!await refreshCloseContext(result.plan, requestBrandGeneration)) return;requestReload();showToast("結案修訂已核准", "success");
    } catch(error){ if (brandGeneration.current.value === requestBrandGeneration) setActionError(activityPlanErrorMessage(error)); }
  };
  const publish = () => {
    const requestBrandGeneration = brandGeneration.current.value;
    if (!editing || editing.status !== "draft" || !actions.has("publish")) return;
    openConfirm("確認發佈活動方案", `「${editing.name}」發佈後將不可再以草稿方式修改。`, async () => {
      if (brandGeneration.current.value !== requestBrandGeneration) return;
      setActionError("");
      try {
        const result = await manageActivityPlanAction({ action: "publish", planId: editing.id, expectedRevision: editing.revision });
      if (brandGeneration.current.value !== requestBrandGeneration) return;
        if (result?.ok !== true || !result.plan) throw new Error("活動發佈回應不完整，請重新載入核對狀態。");
        setEditing(result.plan);
        showToast("活動方案已發佈", "success");
        requestReload();
      } catch (error) {
        if (brandGeneration.current.value === requestBrandGeneration) setActionError(activityPlanErrorMessage(error));
      }
    });
  };
  const amendPublishedTargets = async () => {
    const requestBrandGeneration = brandGeneration.current.value;
    if (!editing || editing.status !== "published" || !actions.has("changeTarget")) return;
    setActionError("");
    try {
      const targetGroupsByStoreId = Object.fromEntries(editing.applicableStoreIds.map((storeId) => {
        const value = draft.targetGroupsByStoreId[storeId];
        const target = Number(value);
        if (value == null || value === "" || !Number.isSafeInteger(target) || target < 0) throw new Error(`請為「${storeId}」填寫非負整數組數目標。`);
        return [storeId, target];
      }));
      const result = await manageActivityPlanAction({ action: "amend_published_targets", planId: editing.id, expectedRevision: editing.revision, targetGroupsByStoreId });
      if (brandGeneration.current.value !== requestBrandGeneration) return;
      if (result?.ok !== true || !result.plan) throw new Error("目標修訂回應不完整，請重新載入確認。");
      setEditing({ ...result.plan, hasActivitySales: editing.hasActivitySales });
      setDraft((previous) => ({ ...previous, targetGroupsByStoreId: result.plan.targetGroupsByStoreId || {} }));
      showToast("已更新活動門市目標", "success");
      requestReload();
    } catch (error) {
      if (brandGeneration.current.value === requestBrandGeneration) setActionError(activityPlanErrorMessage(error));
    }
  };
  const amendManagerStores = async () => {
    if (savingDraft || savingStores) return;
    const requestBrandGeneration = brandGeneration.current.value;
    setSavingStores(true);
    setActionError("");
    try {
      if (!storeEffectiveDate) throw new Error("請選擇門市變更生效日期。");
      const result = await manageActivityPlanAction({
        effectiveDate: storeEffectiveDate,
        action: isManager ? "amend_manager_stores" : "amend_published_stores", planId: editing.id, expectedRevision: editing.revision,
        applicableStoreIds: draft.applicableStoreIds,
      });
      if (brandGeneration.current.value !== requestBrandGeneration) return;
      if (result?.ok !== true) throw new Error("門市修訂回應不完整，請重新載入確認。");
      resetDraft();
      requestReload();
      showToast("已更新活動適用門市", "success");
    } catch (error) {
      if (brandGeneration.current.value === requestBrandGeneration) setActionError(activityPlanErrorMessage(error));
    } finally { if (brandGeneration.current.value === requestBrandGeneration) setSavingStores(false); }
  };

  const archivePublished = () => {
    const requestBrandGeneration = brandGeneration.current.value;
    if (!editing || editing.status !== "published" || !actions.has("terminate")) return;
    openConfirm("確認封存活動方案", `「${editing.name}」會從日報申報與活動戰績的可選清單移除，但既有申報與稽核紀錄會保留。`, async () => {
      if (brandGeneration.current.value !== requestBrandGeneration) return;
      setActionError("");
      try {
        const result = await manageActivityPlanAction({ action: "archive_published", planId: editing.id, expectedRevision: editing.revision });
      if (brandGeneration.current.value !== requestBrandGeneration) return;
        if (result?.ok !== true || !result.plan) throw new Error("活動封存回應不完整，請重新載入確認。");
        setEditing(result.plan);
        showToast("活動方案已封存", "success");
        requestReload();
      } catch (error) {
        if (brandGeneration.current.value === requestBrandGeneration) setActionError(activityPlanErrorMessage(error));
      }
    });
  };
  const renamePublished = async () => {
    const requestBrandGeneration = brandGeneration.current.value;
    if (!editing || editing.status !== "published" || !actions.has("edit")) return;
    setActionError("");
    try {
      const result = await manageActivityPlanAction({ action: "rename_published", planId: editing.id, expectedRevision: editing.revision, name: draft.name });
      if (brandGeneration.current.value !== requestBrandGeneration) return;
      if (result?.ok !== true || !result.plan) throw new Error("活動更名回應不完整，請重新載入確認。");
      setEditing(result.plan); setDraft((previous) => ({ ...previous, name: result.plan.name }));
      showToast("活動名稱已修正", "success"); requestReload();
    } catch (error) { if (brandGeneration.current.value === requestBrandGeneration) setActionError(activityPlanErrorMessage(error)); }
  };
  const extendPublished = async () => {
    const requestBrandGeneration = brandGeneration.current.value;
    if (!editing || editing.status !== "published" || !actions.has("extend")) return;
    setActionError("");
    try {
      const result = await manageActivityPlanAction({ action: "extend_published", planId: editing.id, expectedRevision: editing.revision, endDate: extensionEndDate });
      if (brandGeneration.current.value !== requestBrandGeneration) return;
      if (result?.ok !== true || !result.plan) throw new Error("活動延長回應不完整，請重新載入確認。");
      setEditing(result.plan); setDraft((previous) => ({ ...previous, endDate: result.plan.endDate })); setExtensionEndDate(result.plan.endDate);
      showToast("活動期間已延長", "success"); requestReload();
    } catch (error) { if (brandGeneration.current.value === requestBrandGeneration) setActionError(activityPlanErrorMessage(error)); }
  };
  const hasUnsavedChanges = () => {
    const original = editing || emptyActivityDraft();
    const beforeStores = [...(original.applicableStoreIds || [])].sort();
    const afterStores = [...(draft.applicableStoreIds || [])].sort();
    const fieldsChanged = ["name", "startDate", "endDate", "fixedUnitPrice"].some(
      (key) => String(draft[key] ?? "") !== String(original[key] ?? ""),
    );
    const storesChanged = JSON.stringify(beforeStores) !== JSON.stringify(afterStores);
    const targetsChanged = afterStores.some((id) =>
      String(draft.targetGroupsByStoreId?.[id] ?? "") !== String(original.targetGroupsByStoreId?.[id] ?? ""),
    );
    return fieldsChanged || storesChanged || targetsChanged ||
      Boolean(editing && actions.has("extend") && extensionEndDate !== (editing.endDate || ""));
  };

  const leaveOrClear = () => {
    if (!hasUnsavedChanges()) return resetDraft();
    const title = editing ? "退出活動修正" : "清空表單";
    const message = editing
      ? "尚有未儲存的變更，退出後這些變更不會保留。已儲存的修訂不受影響。"
      : "表單中尚有未儲存的內容，清空後將無法復原。";
    openConfirm(title, message, resetDraft);
  };

  const resetDraft = () => {
    readEpochRef.current += 1;
    createAttemptRef.current = { payload: "", id: "" };
    setEditing(null);
    setDraft(emptyActivityDraft());
    setActionError("");
    setPriceFocused(false);
    setRevisionRegion("");
    setRevisionStore("");
  };

  const regionOptions = useMemo(() => {
    const byCanonicalStore = new Map(eligibleStores.map((storeId) => [String(storeId).replace(/^(CYJ|安妞|伊啵)/, "").replace(/店$/, "").trim(), storeId]));
    const orderedRegions = [...managerOrder, ...Object.keys(officialManagers).filter((name) => !managerOrder.includes(name))];
    return orderedRegions.map((region) => ({
      region,
      stores: [...new Set((officialManagers?.[region] || []).map((store) => byCanonicalStore.get(String(store).replace(/^(CYJ|安妞|伊啵)/, "").replace(/店$/, "").trim())).filter(Boolean))],
    })).filter(({ stores }) => stores.length > 0);
  }, [eligibleStores, officialManagers, managerOrder]);
  const storesInSelectedRegion = regionOptions.find(({ region }) => region === selectedRegion)?.stores || [];
  const visibleStores = selectedStore ? storesInSelectedRegion.filter((storeId) => storeId === selectedStore) : storesInSelectedRegion;
  const revisionRegions = useMemo(() => {
    const available = [...new Set([...eligibleStores, ...(editing?.applicableStoreIds || [])])];
    const canonical = (name) => String(name).replace(/^(CYJ|安妞|伊啵)/, "").replace(/店$/, "").trim();
    const byName = new Map(available.map((store) => [canonical(store), store]));
    const regions = [...managerOrder, ...Object.keys(officialManagers).filter((name) => !managerOrder.includes(name))]
      .map((region) => ({
        region,
        stores: [...new Set((officialManagers[region] || []).map((store) => byName.get(canonical(store))).filter(Boolean))],
      })).filter(({ stores }) => stores.length);
    const assigned = new Set(regions.flatMap(({ stores }) => stores));
    const unassigned = available.filter((store) => !assigned.has(store)).sort();
    if (unassigned.length) regions.push({ region: "未分配門市", stores: unassigned });
    return regions;
  }, [eligibleStores, editing?.applicableStoreIds, officialManagers, managerOrder]);
  const automaticRegionKey = useRef({ create: "", revision: "" });
  const identityRegionKey = `${brandId}:${userRole}:${currentUser?.id || currentUser?.name || ""}`;
  useEffect(() => {
    const key = `${identityRegionKey}:create`;
    if (!regionOptions.length || automaticRegionKey.current.create === key) return;
    automaticRegionKey.current.create = key;
    const defaultRegion = defaultActivityTargetRegion(regionOptions, userRole, currentUser?.name);
    if (defaultRegion) { setSelectedRegion(defaultRegion); setSelectedStore(""); }
  }, [identityRegionKey, regionOptions, userRole, currentUser?.name]);
  useEffect(() => {
    if (!editing?.id || !revisionRegions.length) return;
    const key = `${identityRegionKey}:${editing.id}`;
    if (automaticRegionKey.current.revision === key) return;
    automaticRegionKey.current.revision = key;
    const defaultRegion = defaultActivityTargetRegion(revisionRegions, userRole, currentUser?.name);
    if (defaultRegion) { setRevisionRegion(defaultRegion); setRevisionStore(""); }
  }, [identityRegionKey, editing?.id, revisionRegions, userRole, currentUser?.name]);
  const revisionRegionStores = revisionRegions.find(({ region }) => region === revisionRegion)?.stores || [];
  const visibleRevisionStores = revisionStore
    ? revisionRegionStores.filter((store) => store === revisionStore)
    : revisionRegionStores;

  if (!canView) return (
    <ViewWrapper><div className="space-y-6"><Card title="活動方案管理">
      <div className="py-12 text-center text-sm font-bold text-[#A69C91]">目前帳號未開放活動方案查看權限。</div>
    </Card></div></ViewWrapper>
  );

  const showPlanManagement = !true || visiblePlans.some(plan => activityPlanManagementAction(plan.status, actions));
  const eligibilityReady = listState === "ready";
  const selectedOutsideScope = draft.applicableStoreIds.filter((id) => !eligibleStores.includes(id));
  const canSubmit = (editing ? actions.has("edit") : actions.has("create")) && eligibilityReady && eligibleStores.length > 0;
  const isPublished = editing?.status === "published";
  const isClosed = editing?.status === "closed";
  const canFullyAmendPublished = isPublished && editing?.hasActivitySales === false && actions.has("edit");
  const publishedCapabilities = [
    actions.has("edit") && "修正活動名稱",
    actions.has("changeTarget") && "調整門市目標",
    actions.has("changeStores") && "調整適用店家",
    actions.has("extend") && "延長活動期間",
    actions.has("terminate") && "終止活動",
  ].filter(Boolean);

  return (
    <ViewWrapper>
      <div className="grid w-[99%] max-w-full grid-cols-1 gap-6 pb-20 mx-auto">
        <div>
          <p className="mb-2 text-[11px] font-black tracking-[0.28em] text-[#B7863D]">活動銷售</p>
          <h2 className="text-2xl font-black tracking-tight text-[#2F2923]">活動方案管理</h2>
          <p className="mt-2 text-sm font-bold text-[#A69C91]">依活動權限建立與管理方案；尚無銷售資料可完整修正，已有資料則以個別修訂保留歷史。</p>
        </div>

        {listState === "error" && (
          <div role="alert" className="flex items-start gap-2 rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm font-bold text-rose-700">
            <AlertCircle size={18} className="mt-0.5 shrink-0" />
            <span>活動清單與適用門市未能取得：{listError}</span>
          </div>
        )}
        {actionError && (
          <div role="alert" className="flex items-start gap-2 rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm font-bold text-rose-700">
            <AlertCircle size={18} className="mt-0.5 shrink-0" />{actionError}
          </div>
        )}

        <Card title="活動方案列表">
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-end gap-3">
              <span className="text-sm font-bold text-[#7C7063]">活動月份</span>
              <SmartMonthPicker value={listMonth} onChange={(value) => { if (!value) return; const [year, month] = value.split("-"); setSelectedYear(year); setSelectedMonth(String(Number(month))); }} />
              <button type="button" onClick={requestReload} disabled={listState === "loading"} className="flex items-center gap-2 rounded-xl border border-[#E8DDD0] bg-white px-4 py-2 text-xs font-black text-[#7C7063] disabled:opacity-50">
                <RefreshCw size={15} />重新載入
              </button>
            </div>
            <div className="overflow-x-auto rounded-2xl border border-[#EFE7DA]">
              <table className="w-full min-w-[850px] text-left text-sm">
                <thead className="bg-[#FFFCF7] text-[#7C7063]"><tr>
                  {['活動名稱','所屬品牌','活動期間','統一售價','活動狀態','最後更新時間', ...(showPlanManagement ? ['活動管理'] : [])].map((label) => <th key={label} className="whitespace-nowrap px-3 py-3">{label}</th>)}
                </tr></thead>
                <tbody className="divide-y divide-[#EFE7DA]">
                  {listState === "loading" ? (
                    <tr><td className="p-5 text-center text-[#A69C91]" colSpan={showPlanManagement ? 7 : 6}>載入中…</td></tr>
                  ) : listState === "error" ? (
                    <tr><td className="p-5 text-center text-rose-600" colSpan={showPlanManagement ? 7 : 6}>活動清單讀取失敗，並非目前沒有活動。</td></tr>
                  ) : visiblePlans.length ? visiblePlans.map((plan) => (
                    <tr key={plan.id}>
                      <td className="min-w-[160px] max-w-[260px] px-3 py-4 font-bold leading-relaxed text-[#4D4338] break-words">{plan.name}</td>
                      <td className="whitespace-nowrap px-3 py-4">{currentBrand?.label || plan.brandId}</td>
                      <td className="whitespace-nowrap px-3 py-4 tabular-nums">{plan.startDate} ～ {plan.endDate}</td>
                      <td className="whitespace-nowrap px-3 py-4 tabular-nums">${Number(plan.fixedUnitPrice).toLocaleString()}</td>
                      <td className="whitespace-nowrap px-3 py-4">{activityDisplayStatus(plan, today)}</td>
                      <td className="whitespace-nowrap px-3 py-4 tabular-nums">{formatActivityUpdatedAt(plan.updatedAt)}</td>
                      {showPlanManagement && <td className="whitespace-nowrap px-3 py-4">{(!true || activityPlanManagementAction(plan.status, actions)) && <button type="button" disabled={!!openingPlanId || savingDraft || savingStores} onClick={() => openPlan(plan)} className="inline-flex items-center gap-1 whitespace-nowrap text-xs font-black text-[#B7863D] disabled:opacity-50"><Edit2 size={14}/>{openingPlanId === plan.id ? "讀取中…" : (true ? activityPlanManagementAction(plan.status, actions) : activityPlanActionLabel(plan.status, actions))}</button>}</td>}
                    </tr>
                  )) : (
                    <tr><td className="p-5 text-center text-[#A69C91]" colSpan={showPlanManagement ? 7 : 6}>此月份沒有活動方案。</td></tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </Card>

        {(() => {
          const controls = true ? <div className="flex flex-wrap items-center justify-between gap-3"><div className="flex w-fit max-w-full gap-1 rounded-2xl bg-stone-100 p-1" role="group" aria-label="活動戰績檢視方式">{userRole !== "therapist" && [["store", "門市戰績"], ["staff", "人員戰績"]].map(([id, label]) => <button key={id} type="button" aria-pressed={performanceView === id} onClick={() => setPerformanceView(id)} className={`rounded-xl px-5 py-3 text-sm font-bold ${performanceView === id ? "bg-white text-stone-800 shadow-sm" : "text-stone-500"}`}>{label}</button>)}</div><div className="flex items-center gap-2"><span className="text-sm font-bold text-stone-500">活動月份</span><SmartMonthPicker value={performanceMonth} onChange={setPerformanceMonth}/></div></div> : null;
          return <>{(!true || userRole !== "therapist") && (!true || performanceView === "store") && <ActivityPerformancePanel controls={controls} plans={plans} currentBrand={currentBrand} systemMonth={listMonth} sharedMonth={true ? performanceMonth : ""} canView={canView && eligibilityReady} manageActivityPerformanceAction={manageActivityPerformanceAction} />}{true && userRole !== "therapist" && performanceView === "staff" && canView && eligibilityReady && <ActivityStaffPerformance controls={controls} key={`${brandId}:${performanceMonth}`} plans={performancePlans} manageActivityPersonalAction={manageActivityPersonalAction} />}{true && canView && eligibilityReady && userRole === "therapist" && <ActivityPersonalPanel controls={controls} key={`${brandId}:${performanceMonth}`} plans={performancePlans} userRole={userRole} canChangeTarget={actions.has("changeTarget")} manageActivityPersonalAction={manageActivityPersonalAction} />}</>;
        })()}

        {(editing || actions.has("create")) && <Card title={editing ? (isClosed ? "已結案活動" : isPublished ? "已發佈活動方案" : "編輯活動草稿") : "建立活動"}>
          <div className="space-y-5">
            <fieldset disabled={savingDraft || savingStores || isClosed || (isPublished && !canFullyAmendPublished)}>
              <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                <label className="text-xs font-bold text-[#7C7063]">活動名稱
                  <input value={draft.name} maxLength={120} onChange={(e) => setDraft((prev) => ({ ...prev, name: e.target.value }))} className="mt-2 w-full rounded-xl border-2 border-[#EFE7DA] px-3 py-2 outline-none focus:border-[#D6A84F]" />
                </label>
                <label className="text-xs font-bold text-[#7C7063]">統一固定售價
                  <div className="relative mt-2"><span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-sm font-black text-[#7C7063]">$</span><input inputMode="numeric" value={priceFocused ? draft.fixedUnitPrice : (draft.fixedUnitPrice === "" ? "" : Number(draft.fixedUnitPrice).toLocaleString())} onFocus={() => setPriceFocused(true)} onBlur={() => setPriceFocused(false)} onChange={(e) => { const raw = e.target.value.replace(/,/g, ""); if (/^\d*$/.test(raw)) setDraft((prev) => ({ ...prev, fixedUnitPrice: raw })); }} className="w-full rounded-xl border-2 border-[#EFE7DA] py-2 pl-7 pr-3 outline-none focus:border-[#D6A84F]" /> </div>
                </label>
                <div className="text-xs font-bold text-[#7C7063]">
                  <div className="mb-2">開始日期</div>
                  <SmartDatePicker selectedDate={draft.startDate} onDateSelect={(date) => setDraft((prev) => changeActivityStartDate(prev, date))} disabled={savingDraft || savingStores || (isPublished && !canFullyAmendPublished)} />
                </div>
                <div className="text-xs font-bold text-[#7C7063]">
                  <div className="mb-2">結束日期</div>
                  <SmartDatePicker selectedDate={draft.endDate} onDateSelect={(date) => setDraft((prev) => ({ ...prev, endDate: date }))} minDate={draft.startDate} disabled={savingDraft || savingStores || (isPublished && !canFullyAmendPublished)} />
                </div>
              </div>
              {!isPublished && !isClosed && <div className="mt-4">
                <p className="mb-2 text-xs font-black text-[#7C7063]">{true ? "選擇適用門市（目標預設為 0，可在目標設定調整）" : "適用門市與銷售組數目標"}</p>
                {!eligibilityReady && (
                  <p className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-3 text-xs font-bold text-amber-800">
                    {listState === "loading" ? "正在由活動方案後端確認門市資格…" : "後端門市資格尚未確認，暫停選店及建立草稿。請先排除上方 API 錯誤。"}
                  </p>
                )}
                {eligibilityReady && eligibleStores.length === 0 && (
                  <p className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-3 text-xs font-bold text-amber-800">此活動開始月份沒有後端確認的合格門市，請檢查 Store Lifecycle 設定或活動日期。</p>
                )}
                {eligibilityReady && selectedOutsideScope.length > 0 && (
                  <p className="mb-2 text-xs font-bold text-rose-700">已有選取門市不在目前開始月份資格內：{selectedOutsideScope.join("、")}。請重新確認後儲存。</p>
                )}
                {eligibilityReady && eligibleStores.length > 0 && <>
                  <div className="mb-3 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                    <div className="grid w-full grid-cols-1 gap-2 sm:grid-cols-2">
                      <select value={selectedRegion} onChange={(event) => { setSelectedRegion(event.target.value); setSelectedStore(""); }} className="rounded-xl border border-[#E8DDD0] bg-white px-3 py-2 text-sm font-bold text-[#7C7063] outline-none focus:border-[#D6A84F]"><option value="">選擇區域</option>{regionOptions.map(({ region, stores }) => <option key={region} value={region}>{region}區（{stores.length} 店）</option>)}</select>
                      <select value={selectedStore} disabled={!selectedRegion} onChange={(event) => setSelectedStore(event.target.value)} className="rounded-xl border border-[#E8DDD0] bg-white px-3 py-2 text-sm font-bold text-[#7C7063] outline-none focus:border-[#D6A84F] disabled:bg-[#F3EEE6] disabled:text-[#A69C91]"><option value="">{selectedRegion ? "顯示全區門市" : "請先選擇區域"}</option>{storesInSelectedRegion.map((storeId) => <option key={storeId} value={storeId}>{storeId}</option>)}</select>
                    </div>
                  </div>
                  {!selectedRegion && <p className="rounded-xl border border-[#EFE7DA] px-3 py-5 text-center text-xs font-bold text-[#A69C91]">請先選擇區域，再選擇單一門市或顯示該區門市；不會一次展開全品牌名單。</p>}
                  <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
                  {visibleStores.map((storeId) => {
                    const selected = draft.applicableStoreIds.includes(storeId);
                    return (
                      <div key={storeId} className="flex items-center gap-3 rounded-xl border border-[#EFE7DA] bg-[#FFFCF7] p-3">
                        <input type="checkbox" checked={selected} onChange={() => toggleStore(storeId)} aria-label={`適用門市 ${storeId}`} />
                        <span className="min-w-0 flex-1 text-sm font-bold text-[#4D4338]">{storeId}</span>
                        {selected && !true && <input type="number" min="0" step="1" value={draft.targetGroupsByStoreId[storeId] ?? ""} onChange={(e) => setDraft((prev) => ({ ...prev, targetGroupsByStoreId: { ...prev.targetGroupsByStoreId, [storeId]: e.target.value } }))} placeholder="組數目標" aria-label={`${storeId}銷售組數目標`} className="w-28 rounded-lg border border-[#E8DDD0] px-2 py-1 text-sm" />}
                      </div>
                    );
                  })}
                  </div>
                </>}
              </div>}
            </fieldset>
            {isPublished && !Array.isArray(editing?.participationPeriods) && userRole === "director" && (directorLevel === "super_admin" || currentUser?.isMasterLogin) && actions.has("edit") && <section className="space-y-2 rounded-xl border border-amber-300 bg-amber-50 p-4">
              <h3 className="font-black">確認舊活動參加期間</h3><p className="text-sm">系統會依完整變更紀錄還原；若有已確認未正式參加的測試變更，請填寫門市及兩次版本。</p>
              <label className="block text-sm">測試門市（沒有則留白）<input value={testStore} onChange={(event)=>setTestStore(event.target.value)} className="block w-full rounded-lg border p-2" /></label>
              <div className="grid grid-cols-2 gap-2"><label className="text-sm">加入版本<input type="number" min="1" value={testAddRevision} onChange={(event)=>setTestAddRevision(event.target.value)} className="block w-full rounded-lg border p-2" /></label><label className="text-sm">移除版本<input type="number" min="1" value={testRemoveRevision} onChange={(event)=>setTestRemoveRevision(event.target.value)} className="block w-full rounded-lg border p-2" /></label></div>
              <label className="block text-sm">確認原因<input value={historyReason} onChange={(event)=>setHistoryReason(event.target.value)} className="block w-full rounded-lg border p-2" /></label>
              <button type="button" onClick={confirmParticipationHistory} className="rounded-xl border border-amber-400 bg-white px-4 py-2 font-bold">確認並保存參加期間</button>
            </section>}
            {Array.isArray(editing?.participationPeriods) && <details className="rounded-xl border border-[#E8DDD0] p-4"><summary className="cursor-pointer font-bold">查看門市參加期間</summary><div className="mt-3 space-y-1 text-sm">{editing.participationPeriods.map((period,index)=><p key={`${period.storeId}-${period.startDate}-${index}`}>{period.storeId}：{period.startDate} 起至 {period.endDate || "活動結束"}</p>)}</div></details>}
            {isPublished && actions.has("changeStores") && (
              <fieldset disabled={savingDraft || savingStores} className="space-y-3 rounded-xl border border-[#EFE7DA] p-4">
                <h3 className="font-black">{isManager ? "調整所屬適用門市" : "調整適用門市"}</h3>
                  <p className="text-sm">新加入的門市目標預設為 0，可在儲存門市後另行調整。已有銷售紀錄的門市無法移除。</p>
                  <div className="space-y-2 text-sm font-bold"><span>門市變更生效日期</span><SmartDatePicker ariaLabel="門市變更生效日期" disabled={savingDraft || savingStores} selectedDate={storeEffectiveDate} onDateSelect={setStoreEffectiveDate} minDate={editing.startDate > dayAfter(today) ? editing.startDate : dayAfter(today)} maxDate={editing.endDate} placeholder="選擇生效日期" /></div>
                  <p className="text-xs text-[#7C7063]">變更從所選日期生效；請選擇明天起的活動日期。</p>
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    <select aria-label="選擇區長" value={revisionRegion} onChange={(event) => { setRevisionRegion(event.target.value); setRevisionStore(""); }} className="rounded-xl border border-[#E8DDD0] bg-white px-3 py-2 text-sm font-bold text-[#7C7063]">
                      <option value="">選擇區長</option>
                      {revisionRegions.map(({ region, stores }) => <option key={region} value={region}>{region}（{stores.length} 店）</option>)}
                    </select>
                    <select aria-label="選擇店家" value={revisionStore} disabled={!revisionRegion} onChange={(event) => setRevisionStore(event.target.value)} className="rounded-xl border border-[#E8DDD0] bg-white px-3 py-2 text-sm font-bold text-[#7C7063] disabled:bg-[#F3EEE6]">
                      <option value="">{revisionRegion ? "顯示全區門市" : "請先選擇區長"}</option>
                      {revisionRegionStores.map((store) => <option key={store} value={store}>{store}</option>)}
                    </select>
                  </div>
                  {!revisionRegion && <p className="text-sm text-[#7C7063]">請先選擇區長，再選擇店家或顯示全區門市。</p>}
                  <div className="grid max-h-56 gap-2 overflow-auto sm:grid-cols-2">
                    {visibleRevisionStores.map((id) => (
                      <label key={id} className="flex items-center gap-2">
                        <input type="checkbox" disabled={!eligibleStores.includes(id) && !editing.applicableStoreIds.includes(id)} checked={draft.applicableStoreIds.includes(id)} onChange={() => setDraft((previous) => ({
                          ...previous,
                          applicableStoreIds: previous.applicableStoreIds.includes(id)
                            ? previous.applicableStoreIds.filter((store) => store !== id) : [...previous.applicableStoreIds, id],
                        }))} />
                        {id}
                      </label>
                    ))}
                  </div>
                  <div className="flex justify-end">
                    <AsyncActionButton onClick={amendManagerStores} disabled={!eligibilityReady} className="inline-flex items-center gap-2 rounded-xl border border-[#E8C77A] bg-[#FFF7DF] px-5 py-3 text-sm font-black text-[#5A4225] disabled:opacity-50" loadingText="儲存中…">
                      <Save size={16} />儲存門市修訂
                    </AsyncActionButton>
                  </div>
              </fieldset>
            )}
            {isPublished && canFullyAmendPublished && (
              <div className="rounded-2xl border border-emerald-200 bg-emerald-50/60 p-4 text-sm font-bold text-emerald-800">
                此活動尚未有活動銷售資料。依目前權限可修正名稱、售價、活動期間、適用門市與目標；儲存後會保留修訂稽核紀錄。
              </div>
            )}
            {isPublished && !canFullyAmendPublished && (
              <div className="rounded-2xl border border-amber-200 bg-amber-50/50 p-4">
                <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between"><div><p className="text-sm font-black text-[#5A4225]">已發佈活動的安全修訂</p><p className="mt-1 text-xs font-bold text-[#7C7063]">已有活動銷售資料時，不能整份覆寫，以避免改寫既有申報。每次儲存均保留稽核紀錄。</p></div><span className="text-xs font-bold text-[#7C7063]">{editing.applicableStoreIds.length} 間適用門市</span></div>
                <p className="mt-3 rounded-xl border border-amber-200 bg-white/80 px-3 py-2 text-xs font-bold text-[#7C7063]">目前帳號可執行：{publishedCapabilities.length ? publishedCapabilities.join("、") : "沒有已發佈活動修訂權限"}。</p>
                {!actions.has("changeTarget") && <p className="mt-2 text-xs font-bold text-[#A66A23]">未授與「調整目標」權限，因此不顯示門市組數目標輸入。</p>}
                {!actions.has("extend") && <p className="mt-1 text-xs font-bold text-[#A66A23]">未授與「延長」權限，因此不顯示結束日期延長。</p>}
                {!actions.has("terminate") && <p className="mt-1 text-xs font-bold text-[#A66A23]">未授與「終止」權限，因此不顯示終止活動。</p>}
                {!true && actions.has("changeTarget") && <><div className="mt-4 grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">{editing.applicableStoreIds.map((storeId) => <label key={storeId} className="flex items-center gap-3 rounded-xl border border-[#E8DDD0] bg-white p-3"><span className="min-w-0 flex-1 text-sm font-bold text-[#4D4338]">{storeId}</span><input type="number" min="0" step="1" value={draft.targetGroupsByStoreId[storeId] ?? ""} onChange={(event) => setDraft((previous) => ({ ...previous, targetGroupsByStoreId: { ...previous.targetGroupsByStoreId, [storeId]: event.target.value } }))} aria-label={`${storeId}已發佈銷售組數目標`} className="w-28 rounded-lg border border-[#E8DDD0] px-2 py-1 text-sm" /></label>)}</div><div className="mt-4 flex justify-end"><AsyncActionButton onClick={amendPublishedTargets} className="rounded-xl border border-[#E8C77A] bg-[#FFF7DF] px-5 py-3 text-sm font-black text-[#5A4225]" loadingText="儲存中…"><Save size={16}/>儲存目標修訂</AsyncActionButton></div></>}
                <div className="mt-4 grid grid-cols-1 gap-3 border-t border-amber-200 pt-4 md:grid-cols-2">
                  {actions.has("edit") && <label className="text-xs font-bold text-[#7C7063]">活動名稱修正<input value={draft.name} maxLength={120} onChange={(event) => setDraft((previous) => ({ ...previous, name: event.target.value }))} className="mt-2 w-full rounded-xl border border-[#E8DDD0] px-3 py-2" /></label>}
                  {actions.has("extend") && <label className="text-xs font-bold text-[#7C7063]">延長至<SmartDatePicker selectedDate={extensionEndDate} onDateSelect={setExtensionEndDate} minDate={editing.endDate} /></label>}
                </div>
                <div className="mt-4 flex flex-col gap-3 sm:flex-row sm:justify-end">{actions.has("terminate") && <AsyncActionButton onClick={archivePublished} className="rounded-xl border border-rose-200 bg-white px-5 py-3 text-sm font-black text-rose-700" loadingText="封存中…"><Archive size={16}/>終止活動</AsyncActionButton>}{actions.has("extend") && <AsyncActionButton onClick={extendPublished} className="rounded-xl border border-sky-200 bg-white px-5 py-3 text-sm font-black text-sky-700" loadingText="延長中…"><Save size={16}/>儲存延長</AsyncActionButton>}{actions.has("edit") && <AsyncActionButton onClick={renamePublished} className="rounded-xl border border-[#E8C77A] bg-[#FFF7DF] px-5 py-3 text-sm font-black text-[#5A4225]" loadingText="儲存中…"><Save size={16}/>儲存名稱修正</AsyncActionButton>}</div>
              </div>
            )}
            {isClosed && closeContext?.snapshot && <section className="space-y-3 rounded-xl border border-[#E8DDD0] p-4">
              <h3 className="font-black">結案紀錄與修訂</h3><p>目前結案總組數：{closeContext.snapshot.total}</p>
              {actions.has("edit") && <div className="space-y-2">
                <label className="block text-sm">需更正的門市與日期<select value={correctionKey} onChange={(event)=>setCorrectionKey(event.target.value)} className="block w-full rounded-xl border p-2"><option value="">請選擇回報紀錄</option>{closeContext.snapshot.rows.map((row)=><option key={row.key} value={row.key}>{row.key.replace("|","　")}（{row.quantity} 組）</option>)}</select></label>
                <label className="block text-sm">更正後組數<input type="number" min="0" step="1" value={correctionQuantity} onChange={(event)=>setCorrectionQuantity(event.target.value)} className="block w-full rounded-xl border p-2" /></label>
                <label className="block text-sm">更正原因<input value={correctionReason} onChange={(event)=>setCorrectionReason(event.target.value)} className="block w-full rounded-xl border p-2" /></label>
                <AsyncActionButton onClick={proposeCloseRevision} className="rounded-xl border px-4 py-2">送出結案修訂</AsyncActionButton>
              </div>}
              <h4 className="font-bold">待核准修訂</h4>{!closeContext.requests?.length ? <p className="text-sm">目前沒有待核准修訂。</p> : closeContext.requests.map((item)=><div key={item.id} className="rounded-lg border p-3"><p>{item.correction?.key?.replace("|","　")}：{item.correction?.quantity} 組</p><p>原因：{item.correction?.reason}</p>{actions.has("approveCloseRevision") && <AsyncActionButton onClick={()=>approveCloseRevision(item.id)} className="rounded-xl border px-4 py-2">核准修訂</AsyncActionButton>}</div>)}
            </section>}
            <div className="flex flex-col gap-3 border-t border-[#EFE7DA] pt-4 md:flex-row md:justify-end">
              <button type="button" disabled={savingDraft || savingStores} onClick={leaveOrClear} className="rounded-xl bg-[#F3EEE6] px-5 py-3 text-sm font-black text-[#7C7063]">{editing ? "退出修正" : "清空表單"}</button>
              {isPublished && actions.has("close") && <AsyncActionButton onClick={closeActivity} className="rounded-xl border px-5 py-3">結案</AsyncActionButton>}
              {editing?.status === "draft" && actions.has("publish") && (
                <AsyncActionButton onClick={publish} className="rounded-xl border border-emerald-200 bg-emerald-50 px-6 py-3 text-sm font-black text-emerald-700" loadingText="發佈中…">發佈活動方案</AsyncActionButton>
              )}
              {!isClosed && (!isPublished || canFullyAmendPublished) && (
                <AsyncActionButton onClick={save} disabled={savingDraft || savingStores || !canSubmit} className="rounded-xl border border-[#E8C77A] bg-gradient-to-r from-[#FFF7DF] via-[#F7E8C6] to-[#EACB86] px-6 py-3 text-sm font-black text-[#5A4225]" loadingText="儲存中…">
                  <Save size={16}/>{editing ? (isPublished ? "儲存活動修正" : "儲存草稿變更") : <><Plus size={16}/>建立活動草稿</>}
                </AsyncActionButton>
              )}
            </div>
          </div>
        </Card>}
        {true && canView && userRole !== "therapist" && actions.has("changeTarget") && <Card title="目標設定"><div className="space-y-5"><div className="flex flex-wrap items-center justify-between gap-3"><div className="flex w-fit gap-1 rounded-2xl bg-stone-100 p-1" role="group" aria-label="目標設定類型">{[["store", "店家目標"], ["staff", "人員目標"]].map(([id,label])=><button type="button" key={id} aria-pressed={targetView===id} onClick={()=>setTargetView(id)} className={`rounded-xl px-5 py-3 text-sm font-bold ${targetView===id ? "bg-white text-stone-800 shadow-sm" : "text-stone-500"}`}>{label}</button>)}</div><div className="flex items-center gap-2"><span className="text-sm font-bold text-stone-500">活動月份</span><SmartMonthPicker value={targetMonth} onChange={changeTargetMonth}/></div></div><div hidden={targetView!=="store"}><ActivityStoreTargets key={`store:${targetMonth}`} userRole={userRole} currentUser={currentUser} onDirtyChange={setStoreTargetDirty} officialManagers={officialManagers} managerOrder={managerOrder} plans={targetPlans} canEditDraft={actions.has("edit")} manageActivityPlanAction={manageActivityPlanAction} onSaved={requestReload}/></div><div hidden={targetView!=="staff"}><ActivityPersonalPanel key={`staff:${targetMonth}`} onDirtyChange={setStaffTargetDirty} embedded plans={targetPlans} userRole={userRole} canChangeTarget={actions.has("changeTarget")} manageActivityPersonalAction={manageActivityPersonalAction}/></div></div></Card>}
      </div>
    </ViewWrapper>
  );
}
