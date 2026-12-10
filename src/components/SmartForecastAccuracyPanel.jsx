// src/components/SmartForecastAccuracyPanel.jsx
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { doc, getDoc, getDocFromServer } from "firebase/firestore";
import {
  Activity,
  AlertTriangle,
  BarChart3,
  CheckCircle2,
  ChevronDown,
  Circle,
  Clock3,
  LockKeyhole,
  RefreshCw,
  ShieldCheck,
  Sparkles,
} from "lucide-react";

import SmartMonthPicker from "./SmartMonthPicker";
import { PROJECTION_V2_BRANDS } from "../utils/projectionModelConsumer.js";
import {
  PROJECTION_HISTORICAL_METHOD_LABELS,
  SMART_FORECAST_ACCRUAL_CANDIDATE,
  buildProjectionAccuracyObservabilitySnapshot,
  buildProjectionHistoricalAccuracyComparison,
  buildSmartForecastControlCenterSnapshot,
  evaluateNaturalForecastMonths,
  evaluateSavedForecastPerformance,
  getProjectionAccuracyDisplayPct,
  getProjectionHistoryYearsForRange,
  getTaipeiProjectionYearMonth,
} from "../utils/projectionObservability.js";
import { AsyncActionButton } from "./SharedUI";

const emptyAccuracyState = () => ({
  status: "idle",
  data: null,
  raw: null,
  error: "",
  loadedAtText: "",
});

const emptyHistoryState = () => ({
  status: "idle",
  loadedYears: [],
  sessionReadCount: 0,
  error: "",
});

const shiftYearMonth = (yearMonth = "", offset = 0) => {
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(String(yearMonth || ""))) return "";
  const [year, month] = String(yearMonth).split("-").map(Number);
  const date = new Date(year, month - 1 + Number(offset || 0), 1);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`;
};

const formatPct = (value) => (
  typeof value === "number" && Number.isFinite(value)
    ? `${value.toFixed(1)}%`
    : "尚無資料"
);

const SmartForecastAccuracyPanel = ({
  brandId = "",
  brandLabel = "",
  selectedMonth = "",
  getCollectionPath,
  onSelectCurrentMonth,
  readPrivateForecastMaster,
  useMasterCredential = false,
}) => {
  const [accuracyState, setAccuracyState] = useState(emptyAccuracyState);
  const [observationState, setObservationState] = useState({ status: "idle", result: null });
  const observationRequestSeq = useRef(0);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [historyMode, setHistoryMode] = useState("latest4");
  const [historyStartMonth, setHistoryStartMonth] = useState("");
  const [historyEndMonth, setHistoryEndMonth] = useState("");
  const [historyMetric, setHistoryMetric] = useState("cash");
  const [appliedHistoryRange, setAppliedHistoryRange] = useState(null);
  const [historyDetailsOpen, setHistoryDetailsOpen] = useState(false);
  const [historyDocuments, setHistoryDocuments] = useState({});
  const [privateHistoryDocuments, setPrivateHistoryDocuments] = useState({});
  const [historyState, setHistoryState] = useState(emptyHistoryState);

  const accuracyCacheRef = useRef(new Map());
  const historyCacheRef = useRef(new Map());
  const accuracyRequestSeq = useRef(0);
  const historyRequestSeq = useRef(0);

  const currentYearMonth = getTaipeiProjectionYearMonth();
  const latestCompleteEndMonth = shiftYearMonth(currentYearMonth, -1);
  const latestCompleteStartMonth = shiftYearMonth(currentYearMonth, -4);
  const normalizedBrandId = String(brandId || "").trim().toLowerCase();
  const canUseRollingHistory = PROJECTION_V2_BRANDS.includes(normalizedBrandId);

  const accuracyCacheKey = `${brandId || "unknown"}|${selectedMonth}`;

  const loadAccuracy = useCallback(async ({ force = false } = {}) => {
    if (
      !selectedMonth ||
      !/^\d{4}-(0[1-9]|1[0-2])$/.test(String(selectedMonth || "")) ||
      typeof getCollectionPath !== "function"
    ) return;

    const requestSeq = ++accuracyRequestSeq.current;
    const cacheKey = `${brandId || "unknown"}|${selectedMonth}`;

    if (!force && accuracyCacheRef.current.has(cacheKey)) {
      setAccuracyState(accuracyCacheRef.current.get(cacheKey));
      return;
    }

    setAccuracyState((prev) => ({
      ...prev,
      status: "loading",
      error: "",
    }));

    try {
      const snap = await getDoc(doc(getCollectionPath("projection_accuracy"), selectedMonth));
      if (requestSeq !== accuracyRequestSeq.current) return;

      const accuracy = snap.exists() ? (snap.data() || {}) : null;
      const data = buildProjectionAccuracyObservabilitySnapshot({
        accuracy,
        brandId,
        yearMonth: selectedMonth,
        currentYearMonth: getTaipeiProjectionYearMonth(),
      });

      const next = {
        status: "ready",
        data,
        raw: accuracy,
        error: "",
        loadedAtText: new Date().toLocaleString("zh-TW", { hour12: false }),
      };
      accuracyCacheRef.current.set(cacheKey, next);
      setAccuracyState(next);
    } catch (error) {
      if (requestSeq !== accuracyRequestSeq.current) return;
      setAccuracyState({
        status: "error",
        data: null,
        raw: null,
        error: error?.message || String(error),
        loadedAtText: new Date().toLocaleString("zh-TW", { hour12: false }),
      });
    }
  }, [brandId, getCollectionPath, selectedMonth]);

  useEffect(() => {
    setHistoryOpen(false);
    setHistoryDetailsOpen(false);
    loadAccuracy({ force: false });
  }, [accuracyCacheKey, loadAccuracy]);

  useEffect(() => {
    historyRequestSeq.current += 1;
    observationRequestSeq.current += 1;
    setObservationState({ status: "idle", result: null });
    historyCacheRef.current = new Map();
    setHistoryDocuments({});
    setPrivateHistoryDocuments({});
    setAppliedHistoryRange(null);
    setHistoryState(emptyHistoryState());
    setHistoryOpen(false);
    setHistoryDetailsOpen(false);
    setHistoryMode("latest4");
    setHistoryStartMonth("");
    setHistoryEndMonth("");
    setHistoryMetric("cash");
  }, [brandId]);

  const historyRange = useMemo(() => {
    if (historyMode === "custom") {
      return {
        startMonth: historyStartMonth,
        endMonth: historyEndMonth,
      };
    }
    return {
      startMonth: latestCompleteStartMonth,
      endMonth: latestCompleteEndMonth,
    };
  }, [
    historyEndMonth,
    historyMode,
    historyStartMonth,
    latestCompleteEndMonth,
    latestCompleteStartMonth,
  ]);

  const liveHistoryDocuments = useMemo(
    () => Object.values(historyDocuments || {}).filter(Boolean),
    [historyDocuments]
  );

  const privateEvidence = useMemo(() => {
    const primary = { checkpointDays: [5, 7, 10, 15, 20, 25], brands: { [normalizedBrandId]: { months: {} } } };
    const supplemental = { evidenceVersion: "projection-accuracy-historical-current-authority-evidence-v1", auditSchemaVersion: "projection-accuracy-historical-backtest-current-authority-readonly-v1", statisticsVersion: "normalized-wape-components-v1", checkpointDays: primary.checkpointDays, brands: { [normalizedBrandId]: { months: {} } } };
    for (const item of Object.values(privateHistoryDocuments)) {
      if (item?.schemaVersion !== "private-forecast-backtest-v1" || item?.brandId !== normalizedBrandId) continue;
      Object.assign(primary.brands[normalizedBrandId].months, item.primaryMonths || {});
      Object.assign(supplemental.brands[normalizedBrandId].months, item.supplementalMonths || {});
    }
    return { primary, supplemental };
  }, [normalizedBrandId, privateHistoryDocuments]);

  const history = useMemo(() => buildProjectionHistoricalAccuracyComparison({
    brandId,
    evidence: privateEvidence.primary,
    supplementalEvidence: privateEvidence.supplemental,
    liveHistoryDocuments,
    startMonth: (appliedHistoryRange || historyRange).startMonth,
    endMonth: (appliedHistoryRange || historyRange).endMonth,
  }), [brandId, appliedHistoryRange, historyRange.endMonth, historyRange.startMonth, liveHistoryDocuments, privateEvidence]);

  const loadHistory = useCallback(async ({ force = false } = {}) => {
    if (!canUseRollingHistory || typeof getCollectionPath !== "function") return;

    const years = getProjectionHistoryYearsForRange({
      startMonth: historyRange.startMonth,
      endMonth: historyRange.endMonth,
      currentYearMonth: getTaipeiProjectionYearMonth(),
    });

    if (!years.length) {
      setHistoryState({
        status: "error",
        loadedYears: [],
        sessionReadCount: 0,
        error: "請確認要查看的月份區間",
      });
      return;
    }

    const requestSeq = ++historyRequestSeq.current;
    setHistoryState((prev) => ({
      ...prev,
      status: "loading",
      error: "",
    }));

    const nextDocuments = { ...historyDocuments };
    const nextPrivateDocuments = { ...privateHistoryDocuments };
    let readCount = 0;
    const errors = [];

    for (const year of years) {
      const cacheKey = `${brandId || "unknown"}|${year}`;

      try {
        if (useMasterCredential) {
          if (typeof readPrivateForecastMaster !== "function") throw new Error("私人歷史資料服務尚未就緒");
          nextPrivateDocuments[year] = await readPrivateForecastMaster(year);
        } else {
          const privateSnap = await getDocFromServer(doc(getCollectionPath("projection_private_backtest"), year));
          nextPrivateDocuments[year] = privateSnap.exists() ? privateSnap.data() : null;
        }
        const snap = await getDoc(doc(getCollectionPath("projection_accuracy_history"), year));
        readCount += 1;
        const data = snap.exists() ? (snap.data() || {}) : null;
        historyCacheRef.current.set(cacheKey, data);
        nextDocuments[year] = data;
      } catch (error) {
        delete nextPrivateDocuments[year];
        delete nextDocuments[year];
        errors.push(error?.message || String(error));
      }
    }

    if (requestSeq !== historyRequestSeq.current) return;

    setHistoryDocuments(nextDocuments);
    setPrivateHistoryDocuments(nextPrivateDocuments);
    if (!errors.length) setAppliedHistoryRange({ ...historyRange });
    setHistoryState((prev) => ({
      status: errors.length ? "error" : "ready",
      loadedYears: [...new Set([
        ...(prev.loadedYears || []),
        ...years,
      ])].sort(),
      sessionReadCount: Math.max(0, Number(prev.sessionReadCount || 0)) + readCount,
      error: errors[0] || "",
    }));
  }, [
    brandId,
    canUseRollingHistory,
    getCollectionPath,
    historyDocuments,
    privateHistoryDocuments,
    readPrivateForecastMaster,
    useMasterCredential,
    historyRange,
  ]);

  const openHistory = async () => {
    const nextOpen = !historyOpen;
    setHistoryOpen(nextOpen);
    setHistoryDetailsOpen(false);
    if (nextOpen && canUseRollingHistory && historyState.status === "idle") {
      await loadHistory({ force: false });
    }
  };

  const applyHistoryRange = async ({ force = false } = {}) => {
    setHistoryDetailsOpen(false);
    await loadHistory({ force });
  };

  const openModelPerformance = async () => {
    setHistoryMetric("accrual");
    setHistoryDetailsOpen(false);
    setHistoryOpen(true);
    if (canUseRollingHistory && historyState.status === "idle") {
      await loadHistory({ force: false });
    }
  };

  const checkObservationProgress = async () => {
    const seq = ++observationRequestSeq.current;
    setObservationState({ status: "loading", result: null });
    try {
      const months = Array.from({ length: 6 }, (_, i) => shiftYearMonth(currentYearMonth, -1 - i));
      const snapshots = await Promise.all(months.map((month) => `${month}-25` < SMART_FORECAST_ACCRUAL_CANDIDATE.activationDate
        ? Promise.resolve(null)
        : getDocFromServer(doc(getCollectionPath("projection_accuracy"), month))));
      if (seq !== observationRequestSeq.current) return;
      const savedMonths = months.map((yearMonth, index) => ({ yearMonth, accuracy: snapshots[index]?.exists() ? snapshots[index].data() : null }));
      const result = evaluateNaturalForecastMonths({ brandId, currentYearMonth, months: savedMonths });
      result.performance = evaluateSavedForecastPerformance({ brandId, currentYearMonth, months: savedMonths });
      setObservationState({ status: "ready", result });
    } catch {
      if (seq === observationRequestSeq.current) setObservationState({ status: "error", result: null });
    }
  };

  const isCurrentMonth = selectedMonth === currentYearMonth;
  const controlState = buildSmartForecastControlCenterSnapshot({
    accuracy: isCurrentMonth ? accuracyState.raw : null,
    brandId,
    historicalComparison: historyState.status === "ready" ? history : null,
  });

  const data = accuracyState.data;
  const statusTone = data?.status === "healthy"
    ? "border-emerald-100 bg-emerald-50 text-emerald-700"
    : data?.status === "error"
      ? "border-rose-100 bg-rose-50 text-rose-600"
      : "border-amber-100 bg-amber-50 text-amber-700";

  const renderCurrentMetric = (metricKey, label) => {
    const score = data?.metrics?.[metricKey]?.methods?.effective || {};
    const accuracyPct = getProjectionAccuracyDisplayPct(score.wapePct);
    return (
      <div className="rounded-2xl border border-stone-100 bg-white p-4">
        <p className="text-xs font-bold text-stone-400">{label}</p>
        <p className="mt-1 text-2xl font-extrabold text-stone-800">{formatPct(accuracyPct)}</p>
        <p className="mt-1 text-xs font-bold text-stone-400">
          已完成 {Number(score.count || 0)} 次比較
        </p>
      </div>
    );
  };

  const metricKey = historyMetric === "accrual" ? "accrual" : "cash";
  const metricLabel = metricKey === "cash" ? "現金業績" : "權責業績";
  const historyMetricData = history.metrics?.[metricKey] || {};
  const historyOverall = historyMetricData.overall || {};

  const stageTone = controlState.stageTone === "emerald"
    ? "border-emerald-100 bg-emerald-50 text-emerald-700"
    : controlState.stageTone === "rose"
      ? "border-rose-100 bg-rose-50 text-rose-600"
      : controlState.stageTone === "stone"
        ? "border-stone-200 bg-stone-50 text-stone-600"
        : "border-amber-100 bg-amber-50 text-amber-700";

  const timelineTone = (status) => {
    if (status === "complete") return "border-emerald-100 bg-emerald-50 text-emerald-700";
    if (status === "attention") return "border-rose-100 bg-rose-50 text-rose-600";
    if (status === "today") return "border-amber-200 bg-amber-50 text-amber-700";
    if (status === "not_applicable") return "border-stone-100 bg-stone-50 text-stone-400";
    return "border-stone-100 bg-white text-stone-500";
  };

  const stepIcon = (status) => {
    if (status === "complete") return <CheckCircle2 size={16} className="text-emerald-500" />;
    if (status === "current") return <Clock3 size={16} className="text-amber-500" />;
    return <Circle size={16} className="text-stone-300" />;
  };

  return (
    <div className="rounded-3xl border border-stone-100 bg-white p-5 md:p-6 shadow-sm">
      <div className="flex flex-col gap-3 md:flex-row md:items-start md:justify-between">
        <div>
          <div className="flex items-center gap-2 text-stone-800">
            <Activity size={20} className="text-amber-500" />
            <h2 className="font-extrabold text-lg">智慧推估進度</h2>
          </div>
          <p className="mt-1 text-sm leading-6 text-stone-500">
            這裡會直接告訴你目前用什麼、系統正在等什麼，以及哪些功能現在可以使用。
          </p>
        </div>
        <button
          type="button"
          onClick={() => loadAccuracy({ force: true })}
          disabled={accuracyState.status === "loading" || !isCurrentMonth}
          className="inline-flex items-center justify-center gap-2 rounded-xl border border-stone-200 bg-white px-3 py-2 text-sm font-bold text-stone-600 hover:bg-stone-50 disabled:opacity-45"
        >
          <RefreshCw size={16} className={accuracyState.status === "loading" ? "animate-spin" : ""} />
          更新目前狀態
        </button>
      </div>

      {!isCurrentMonth ? (
        <div className="mt-4 rounded-2xl border border-amber-100 bg-amber-50/55 p-4">
          <div className="flex items-start gap-3">
            <Clock3 size={18} className="mt-0.5 shrink-0 text-amber-600" />
            <div className="min-w-0">
              <p className="text-sm font-extrabold text-amber-800">
                目前正在查看 {selectedMonth} 的歷史月份
              </p>
              <p className="mt-1 text-sm font-bold leading-6 text-amber-700">
                即時學習進度與下一個自然驗證會以本月為準；回到 {currentYearMonth} 就能看到目前狀態。
              </p>
              {typeof onSelectCurrentMonth === "function" && (
                <button
                  type="button"
                  onClick={() => onSelectCurrentMonth(currentYearMonth)}
                  className="mt-3 rounded-xl border border-amber-200 bg-white px-3 py-2 text-xs font-extrabold text-amber-700"
                >
                  回到本月查看
                </button>
              )}
            </div>
          </div>
        </div>
      ) : (
        <div className="mt-4 space-y-4">
          <div className="grid grid-cols-1 gap-3 lg:grid-cols-3">
            <div className="rounded-2xl border border-stone-100 bg-[#FFFDF9] p-4">
              <p className="text-xs font-bold text-stone-400">品牌推估設定</p>
              <div className="mt-2 flex items-center gap-2">
                <ShieldCheck size={18} className="text-emerald-500" />
                <p className="font-extrabold text-stone-800">{controlState.formalMode.label}</p>
              </div>
              <p className="mt-2 text-xs font-bold leading-5 text-stone-500">
                {controlState.formalMode.detail}
              </p>
            </div>

            <div className="rounded-2xl border border-stone-100 bg-[#FFFDF9] p-4">
              <p className="text-xs font-bold text-stone-400">智慧學習階段</p>
              <span className={`mt-2 inline-flex rounded-full border px-3 py-1.5 text-xs font-extrabold ${stageTone}`}>
                {controlState.stageLabel}
              </span>
              <p className="mt-2 text-xs font-bold leading-5 text-stone-500">
                {controlState.stageDetail}
                {controlState.candidate.eligible && <span className="mt-2 block">至少累積 3 個完整自然觀察月後可進入人工評估；觀察不會自動開啟切換功能。</span>}
              </p>
            </div>

            <div className="rounded-2xl border border-stone-100 bg-[#FFFDF9] p-4">
              <p className="text-xs font-bold text-stone-400">下一個自然驗證</p>
              <p className="mt-2 text-lg font-extrabold text-stone-800">
                {controlState.nextCheckpoint?.date
                  ? controlState.nextCheckpoint.date.slice(5).replace("-", "/")
                  : controlState.candidate.eligible
                    ? "等待下一階段"
                    : "目前沒有"}
              </p>
              <p className="mt-1 text-xs font-bold leading-5 text-stone-500">
                {controlState.nextCheckpoint?.detail
                  || (controlState.candidate.eligible
                    ? "完成目前觀察後，系統會依月底正式結果進行下一步評估。"
                    : "目前品牌維持既有正式模式。")}
              </p>
            </div>
          </div>

          {controlState.candidate.eligible && (
            <div className="rounded-2xl border border-stone-100 bg-stone-50/55 p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="text-sm font-extrabold text-stone-700">智慧學習進度</p>
                  <p className="mt-0.5 text-xs font-bold text-stone-400">
                    {controlState.candidate.historicalMonthCount === null ? "歷史月份尚未讀取" : `已讀取範圍有 ${controlState.candidate.historicalMonthCount} 個完整歷史月份`}；本月自然驗證 {controlState.candidate.completedCheckpointCount}/{controlState.candidate.expectedCheckpointCount}。
                  </p>
                </div>
                <span className="rounded-full border border-stone-100 bg-white px-2.5 py-1 text-[11px] font-extrabold text-stone-500">
                  正式推估不受影響
                </span>
              </div>
              <div className="mt-3 grid grid-cols-2 gap-2 md:grid-cols-3 xl:grid-cols-6">
                {controlState.learningSteps.map((step) => (
                  <div
                    key={step.key}
                    className="flex items-center gap-2 rounded-xl border border-stone-100 bg-white px-3 py-2.5"
                  >
                    {stepIcon(step.status)}
                    <span className={`text-[11px] font-extrabold ${
                      step.status === "locked" ? "text-stone-400" : "text-stone-600"
                    }`}>
                      {step.label}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {controlState.candidate.eligible && (
            <div className="rounded-2xl border border-stone-100 bg-white p-4">
              <div className="flex items-center gap-2">
                <Clock3 size={17} className="text-stone-500" />
                <p className="text-sm font-extrabold text-stone-700">本月重要時間點</p>
              </div>
              <div className="mt-3 grid grid-cols-2 gap-2 md:grid-cols-3 xl:grid-cols-6">
                {controlState.timeline.map((row) => (
                  <div key={row.checkpointKey} className={`rounded-xl border px-3 py-2.5 ${timelineTone(row.status)}`}>
                    <p className="text-xs font-extrabold">{row.day} 日</p>
                    <p className="mt-1 text-[10px] font-bold">{row.statusLabel}</p>
                  </div>
                ))}
              </div>
              <p className="mt-3 text-xs font-bold leading-5 text-stone-400">
                不用在當天手動操作；系統會自然保存驗證結果。之後再回來，也能看出哪個時間點已完成、哪個需要確認。
              </p>
            </div>
          )}

          <div className="rounded-2xl border border-stone-100 bg-[#FFFDF9] p-4">
            <div className="flex items-center gap-2">
              <Sparkles size={17} className="text-amber-500" />
              <p className="text-sm font-extrabold text-stone-700">目前可以做</p>
            </div>
            {controlState.candidate.eligible && (
              <div className="mt-3 rounded-xl border border-amber-100 bg-white p-3 text-xs font-bold leading-5 text-stone-600">
                <p>人工評估：至少 3 個完整自然觀察月；自動模式評估：至少 6 個。達標後仍須比較準確度並確認安全，功能不會自動開啟。</p>
                <p className="mt-1 text-stone-400">每月須有 5、7、10、15、20、25 日的新模式紀錄及可比較的月底結果。這是新模式的自然觀察；下方歷史表現可用回測評估現有方式，但不計入新模式觀察月數。</p>
                <button type="button" onClick={checkObservationProgress} disabled={observationState.status === "loading"} className="mt-2 rounded-lg border border-amber-200 px-3 py-2 text-amber-700 disabled:opacity-50">
                  {observationState.status === "loading" ? "正在檢查…" : "檢查最近六個月的觀察進度"}
                </button>
                {observationState.status === "error" && <p className="mt-2 text-rose-600" role="alert">讀取失敗，無法確認進度，請稍後重試。</p>}
                {observationState.status === "ready" && observationState.result?.available && <div className="mt-2" role="status">
                  <p>最近六個已結束月份：六個觀察日均可比較 {observationState.result.completeCount} 個；距人工評估至少還需 {Math.max(0, 3 - observationState.result.completeCount)} 個，距自動模式評估至少還需 {Math.max(0, 6 - observationState.result.completeCount)} 個。</p>
                  <p className="mt-1 text-stone-400">此結果只計算最近六個已結束月份，需持續累積；若觀察日資料無法比較，該月份尚不計入。</p>
                  <div className="mt-4 space-y-3 border-t border-stone-100 pt-4">
                    <div>
                      <p className="text-sm font-extrabold text-stone-700">每月推估表現</p>
                      <p className="mt-1 text-xs font-medium leading-5 text-stone-500">與月底實際業績相比，誤差越小代表越接近。這是過去的表現，僅供參考。</p>
                    </div>
                    {observationState.result.performance.filter((row) => row.available).map((row) => {
                      const detail = observationState.result.months.find((item) => item.yearMonth === row.yearMonth);
                      const [year, month] = row.yearMonth.split("-");
                      return <div key={row.yearMonth} className="rounded-2xl border border-stone-100 bg-[#FFFCF8] p-4">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <p className="text-sm font-extrabold text-stone-700">{year} 年 {Number(month)} 月</p>
                          <span className="rounded-full bg-amber-50 px-3 py-1 text-[11px] font-bold text-amber-700">權責比較 {row.comparison.count} 日</span>
                        </div>
                        <p className="mt-3 text-xs font-bold text-stone-500">權責業績・平均誤差</p>
                        <div className="mt-2 grid grid-cols-2 gap-2">
                          <div className="rounded-xl bg-white px-3 py-3"><p className="font-medium text-stone-500">目前方式</p><p className="mt-1 text-lg font-extrabold text-stone-700">{formatPct(row.comparison.currentMeanErrorPct)}</p></div>
                          <div className="rounded-xl bg-white px-3 py-3"><p className="font-medium text-stone-500">觀察中的新方式</p><p className="mt-1 text-lg font-extrabold text-emerald-700">{formatPct(row.comparison.candidateMeanErrorPct)}</p></div>
                        </div>
                        <p className="mt-3 font-medium leading-5 text-stone-500">以上使用相同日期的資料比較；其中 {row.comparison.completeCount} 日在當時已完整回報。</p>
                        <details className="mt-3 border-t border-stone-100 pt-3">
                          <summary className="cursor-pointer font-bold text-amber-700">查看回報與比較明細</summary>
                          <div className="mt-3 space-y-2 font-medium leading-5 text-stone-600">
                            <p>實際使用：現金 {row.usage.cashCount} 日，平均誤差 {formatPct(row.usage.cashMeanErrorPct)}；權責 {row.usage.accrualCount} 日，平均誤差 {formatPct(row.usage.accrualMeanErrorPct)}。</p>
                            <p>當時完整回報的 {row.comparison.completeCount} 日：目前方式 {formatPct(row.comparison.completeCurrentMeanErrorPct)}；新方式 {formatPct(row.comparison.completeCandidateMeanErrorPct)}。</p>
                            <ul className="space-y-1">{row.days.map((day) => <li key={day.day}>{day.day} 日：{!day.present ? "沒有當時觀察紀錄" : `${day.qualityLabel}；${day.metrics.accrual.valid ? "權責可比較" : "權責無法比較"}；${day.candidateValid ? "新方式可比較" : "新方式無法比較"}`}</li>)}</ul>
                            {detail && <p>觀察進度：{detail.reason}。{detail.historicalDetail ? `既有方式：${detail.historicalDetail}。` : ""}</p>}
                            {detail?.details?.some((item) => !item.complete) && <ul className="space-y-1">{detail.details.filter((item) => !item.complete).map((item) => <li key={item.day}>{item.day} 日：{item.reason}</li>)}</ul>}
                          </div>
                        </details>
                      </div>;
                    })}
                    {!observationState.result.performance.some((row) => row.available) && <p className="rounded-xl bg-stone-50 p-3 font-medium text-stone-500">目前沒有可比較的月份資料。</p>}
                    <details className="border-t border-stone-100 pt-3">
                      <summary className="cursor-pointer font-bold text-stone-500">查看其他月份狀態</summary>
                      <ul className="mt-2 space-y-1 font-medium text-stone-500">{observationState.result.months.filter((row) => !observationState.result.performance.some((item) => item.yearMonth === row.yearMonth && item.available)).map((row) => <li key={row.yearMonth}>{row.yearMonth}：{row.reason}</li>)}</ul>
                    </details>
                    <p className="font-medium text-stone-400">比較不會自動切換推估方式；回報完整度與歷史回測會分開參考。</p>
                  </div>
                </div>}
              </div>
            )}
            <div className="mt-3 grid grid-cols-1 gap-2 md:grid-cols-2">
              <button
                type="button"
                onClick={openModelPerformance}
                disabled={!controlState.capabilities.historyReview}
                className="flex items-center justify-between rounded-xl border border-stone-200 bg-white px-3 py-3 text-left disabled:opacity-45"
              >
                <span>
                  <span className="block text-xs font-extrabold text-stone-700">查看智慧模型表現</span>
                  <span className="mt-0.5 block text-[11px] font-bold text-stone-400">比較歷史月份的推估準確度</span>
                </span>
                <BarChart3 size={16} className="text-stone-400" />
              </button>

              <button
                type="button"
                aria-label="切換推估模式"
                disabled
                className="flex items-center justify-between rounded-xl border border-stone-100 bg-stone-50 px-3 py-3 text-left opacity-70"
              >
                <span>
                  <span className="block text-xs font-extrabold text-stone-600">
                    {controlState.capabilities.manualModeSwitch.label}
                  </span>
                  <span className="mt-0.5 block text-[11px] font-bold leading-4 text-stone-400">
                    {controlState.capabilities.manualModeSwitch.reason}
                  </span>
                </span>
                <LockKeyhole size={16} className="shrink-0 text-stone-300" />
              </button>

              <button
                type="button"
                aria-label="啟用自動智慧推估"
                disabled
                className="flex items-center justify-between rounded-xl border border-stone-100 bg-stone-50 px-3 py-3 text-left opacity-70 md:col-span-2"
              >
                <span>
                  <span className="block text-xs font-extrabold text-stone-600">
                    {controlState.capabilities.automaticSmartForecast.label}
                  </span>
                  <span className="mt-0.5 block text-[11px] font-bold leading-4 text-stone-400">
                    {controlState.capabilities.automaticSmartForecast.reason}
                  </span>
                </span>
                <LockKeyhole size={16} className="shrink-0 text-stone-300" />
              </button>
            </div>
          </div>

          {controlState.attentionCount > 0 && (
            <div className="flex items-start gap-3 rounded-2xl border border-rose-100 bg-rose-50/55 p-4">
              <AlertTriangle size={18} className="mt-0.5 shrink-0 text-rose-500" />
              <div>
                <p className="text-sm font-extrabold text-rose-700">有自然驗證需要確認</p>
                <p className="mt-1 text-xs font-bold leading-5 text-rose-600">
                  已有 {controlState.attentionCount} 個時間點沒有完整留下背景驗證。這不會改動正式推估，但建議先確認資料狀態。
                </p>
              </div>
            </div>
          )}
        </div>
      )}

      <div className="mt-6 border-t border-stone-100 pt-5">
        <div className="flex flex-col gap-3 md:flex-row md:items-start md:justify-between">
          <div>
            <div className="flex items-center gap-2 text-stone-800">
              <BarChart3 size={20} className="text-emerald-500" />
              <h2 className="font-extrabold text-lg">推估準確度</h2>
            </div>
            <p className="mt-1 text-sm leading-6 text-stone-500">
              用已完成月份的正式結果確認推估是否穩定；數字越高，代表越接近月底實際業績。
            </p>
          </div>
          <button
            type="button"
            onClick={() => loadAccuracy({ force: true })}
            disabled={accuracyState.status === "loading"}
            className="inline-flex items-center justify-center gap-2 rounded-xl border border-stone-200 bg-white px-3 py-2 text-sm font-bold text-stone-600 hover:bg-stone-50 disabled:opacity-50"
          >
            <RefreshCw size={16} className={accuracyState.status === "loading" ? "animate-spin" : ""} />
            更新準確度
          </button>
        </div>
      </div>

      {accuracyState.status === "loading" && (
        <div className="mt-4 rounded-2xl border border-stone-100 bg-stone-50/70 px-4 py-5 text-sm font-bold text-stone-400">
          正在讀取 {selectedMonth} 的推估結果...
        </div>
      )}

      {accuracyState.status === "error" && (
        <div className="mt-4 rounded-2xl border border-rose-100 bg-rose-50/60 px-4 py-4 text-sm font-bold text-rose-600">
          目前無法讀取推估準確度，請稍後再試。
        </div>
      )}

      {accuracyState.status === "ready" && data && (
        <div className="mt-4 space-y-4">
          <div className="flex flex-wrap items-center gap-2">
            <span className={`rounded-full border px-3 py-1.5 text-xs font-extrabold ${statusTone}`}>
              {data.statusLabel}
            </span>
            <span className="rounded-full border border-stone-100 bg-stone-50 px-3 py-1.5 text-xs font-bold text-stone-500">
              {selectedMonth}
            </span>
            <span className="text-xs font-bold text-stone-400">
              更新：{accuracyState.loadedAtText || "-"}
            </span>
          </div>

          {data.status === "error" ? (
            <div className="rounded-2xl border border-rose-100 bg-rose-50/40 px-4 py-4 text-sm font-bold leading-6 text-rose-600">
              {data.statusDetail || "這份資料目前無法安全顯示。"}
            </div>
          ) : data.scoringAvailable ? (
            <>
              <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                {renderCurrentMetric("cash", "現金推估")}
                {renderCurrentMetric("accrual", "權責推估")}
              </div>
              <p className="text-xs font-bold leading-5 text-stone-400">
                以上為這個月份完成後的整體準確程度；系統直接使用正式保存結果，不會在畫面重新推算。
              </p>
            </>
          ) : (
            <div className="rounded-2xl border border-amber-100 bg-amber-50/45 p-4">
              <div className="grid grid-cols-2 gap-3">
                <div className="rounded-xl border border-white bg-white/85 p-3">
                  <p className="text-xs font-bold text-stone-400">已累積觀察時間點</p>
                  <p className="mt-1 text-xl font-extrabold text-stone-800">
                    {Number(data.checkpointCount || 0)} / {Number(data.expectedCheckpointCount || 6)}
                  </p>
                </div>
                <div className="rounded-xl border border-white bg-white/85 p-3">
                  <p className="text-xs font-bold text-stone-400">月底結果</p>
                  <p className="mt-1 text-sm font-extrabold text-stone-700">
                    {data.exists ? "等待完整月份" : "尚未開始累積"}
                  </p>
                </div>
              </div>
              <p className="mt-3 text-sm font-bold leading-6 text-amber-800">
                {data.statusDetail || "月底完成後，才會顯示這個月份的正式準確度。"}
              </p>
              {Array.isArray(data.checkpointKeys) && data.checkpointKeys.length > 0 && (
                <div className="mt-3 flex flex-wrap gap-1.5">
                  {data.checkpointKeys.map((key) => (
                    <span
                      key={key}
                      className="rounded-full border border-amber-100 bg-white px-2.5 py-1 text-[11px] font-bold text-amber-700"
                    >
                      {Number(String(key).replace("day", ""))} 日已記錄
                    </span>
                  ))}
                </div>
              )}
            </div>
          )}

          <div className="border-t border-stone-100 pt-4">
            <AsyncActionButton
              type="button"
              onClick={openHistory}
              className="flex w-full items-center justify-between gap-3 rounded-2xl border border-stone-100 bg-stone-50/55 px-4 py-3 text-left"
             loadingText="載入中…">
              <div>
                <p className="text-sm font-extrabold text-stone-700">歷史表現</p>
                <p className="mt-0.5 text-xs font-bold text-stone-400">
                  選擇已結束的月份區間；只有資料完整的月份會納入比較。
                </p>
              </div>
              <div className="flex items-center gap-2">
                <span className="text-xs font-bold text-stone-400">
                  {historyOpen ? "收合" : "查看歷史表現"}
                </span>
                <ChevronDown
                  size={16}
                  className={`text-stone-400 transition-transform ${historyOpen ? "rotate-180" : ""}`}
                />
              </div>
            </AsyncActionButton>

            {historyOpen && (
              <div className="mt-3 space-y-3 rounded-2xl border border-stone-100 bg-[#FFFDF9] p-4">
                {!canUseRollingHistory ? (
                  <div className="rounded-xl border border-stone-100 bg-white px-4 py-3 text-sm font-bold leading-6 text-stone-600">
                    目前品牌使用標準推估，因此暫不提供歷史方式比較。
                  </div>
                ) : (
                  <>
                <div className="grid grid-cols-1 gap-3 lg:grid-cols-[1fr_auto_auto] lg:items-end">
                  <label>
                    <span className="mb-1 block text-xs font-bold text-stone-400">比較期間</span>
                    <select
                      value={historyMode}
                      onChange={(event) => {
                        setHistoryMode(event.target.value);
                        setHistoryDetailsOpen(false);
                      }}
                      className="h-10 w-full rounded-xl border border-stone-200 bg-white px-3 text-sm font-bold text-stone-700 outline-none"
                    >
                      <option value="latest4">最近 4 個已結束月份</option>
                      <option value="custom">自行選擇月份</option>
                    </select>
                  </label>

                  {historyMode === "custom" && (
                    <div className="grid grid-cols-2 gap-2">
                      <SmartMonthPicker
                        value={historyStartMonth}
                        maxMonth={latestCompleteEndMonth}
                        onChange={setHistoryStartMonth}
                        allowClear
                        align="left"
                        buttonClassName="!h-10 !min-w-[140px] !text-xs"
                      />
                      <SmartMonthPicker
                        value={historyEndMonth}
                        maxMonth={latestCompleteEndMonth}
                        onChange={setHistoryEndMonth}
                        allowClear
                        align="right"
                        buttonClassName="!h-10 !min-w-[140px] !text-xs"
                      />
                    </div>
                  )}

                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => applyHistoryRange({ force: false })}
                      disabled={historyState.status === "loading"}
                      className="h-10 rounded-xl border border-stone-200 bg-white px-3 text-xs font-extrabold text-stone-600 disabled:opacity-50"
                    >
                      套用
                    </button>
                    <button
                      type="button"
                      onClick={() => applyHistoryRange({ force: true })}
                      disabled={historyState.status === "loading"}
                      className="inline-flex h-10 items-center gap-1.5 rounded-xl border border-stone-200 bg-white px-3 text-xs font-extrabold text-stone-500 disabled:opacity-50"
                    >
                      <RefreshCw size={14} className={historyState.status === "loading" ? "animate-spin" : ""} />
                      更新
                    </button>
                  </div>
                </div>

                {historyState.status === "error" && historyState.error && (
                  <p className="rounded-xl border border-rose-100 bg-rose-50/50 px-3 py-2 text-xs font-bold text-rose-600">
                    部分歷史資料讀取失敗：{historyState.error}
                  </p>
                )}

                {historyState.status === "ready" && (
                  <p className="text-xs font-bold leading-6 text-stone-500">
                    選擇期間：{(appliedHistoryRange || historyRange).startMonth} ～ {(appliedHistoryRange || historyRange).endMonth}；
                    實際納入 {history.trustedMonthCount} 個月{history.targetMonths.length ? `（${history.targetMonths.join("、")}）` : ""}。
                    資料尚未完整或不符合比較條件的月份不會納入；變更條件後請按「套用」。
                  </p>
                )}

                {historyState.status === "ready" && appliedHistoryRange && (
                  <div className="rounded-xl bg-stone-50 px-3 py-2 text-xs font-bold leading-6 text-stone-600">
                    <p>歷史表現比較既有的三種推估方式；歷史回測可以用來參考，但不等同新模式上線後的自然觀察。</p>
                    {Array.from({ length: Math.min(24, Math.max(0, (Number(appliedHistoryRange.endMonth.slice(0,4))-Number(appliedHistoryRange.startMonth.slice(0,4)))*12 + Number(appliedHistoryRange.endMonth.slice(5))-Number(appliedHistoryRange.startMonth.slice(5))+1)) }, (_, i) => shiftYearMonth(appliedHistoryRange.startMonth, i)).filter((month) => !history.targetMonths.includes(month)).map((month) => <p key={month}>{month} 未納入：{history.historyMonthDetails.find((row) => row.yearMonth === month)?.reason || "沒有可用的歷史比較紀錄"}</p>)}
                  </div>
                )}

                {!history.available ? (
                  <div className="rounded-xl border border-amber-100 bg-amber-50/45 px-4 py-3 text-sm font-bold leading-6 text-amber-800">
                    {history.statusDetail}
                  </div>
                ) : (
                  <>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="inline-flex rounded-xl border border-stone-100 bg-white p-1">
                        {[
                          ["cash", "現金業績"],
                          ["accrual", "權責業績"],
                        ].map(([key, label]) => (
                          <button
                            key={key}
                            type="button"
                            onClick={() => {
                              setHistoryMetric(key);
                              setHistoryDetailsOpen(false);
                            }}
                            className={`rounded-lg px-3 py-2 text-xs font-extrabold ${
                              metricKey === key
                                ? "bg-stone-700 text-white"
                                : "text-stone-500"
                            }`}
                          >
                            {label}
                          </button>
                        ))}
                      </div>
                      <p className="text-xs font-bold text-stone-400">{history.monthRangeLabel}</p>
                    </div>

                    <div>
                      <p className="text-xs font-extrabold text-stone-700">{metricLabel}｜整體比較</p>
                      <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-3">
                        {["effective", "shadowV1", "currentPace"].map((methodKey) => {
                          const score = historyOverall.methods?.[methodKey] || {};
                          const isBest = historyOverall.bestMethods?.includes(methodKey);
                          return (
                            <div
                              key={`${metricKey}_${methodKey}`}
                              className={`rounded-2xl border p-3 ${
                                isBest
                                  ? "border-emerald-100 bg-emerald-50/65"
                                  : "border-stone-100 bg-white"
                              }`}
                            >
                              <div className="flex items-center justify-between gap-2">
                                <p className="text-xs font-bold text-stone-500">
                                  {PROJECTION_HISTORICAL_METHOD_LABELS[methodKey] || methodKey}
                                </p>
                                {isBest && (
                                  <span className="rounded-full border border-emerald-100 bg-white px-2 py-0.5 text-[10px] font-extrabold text-emerald-700">
                                    最接近實際
                                  </span>
                                )}
                              </div>
                              <p className={`mt-1 text-xl font-extrabold ${isBest ? "text-emerald-700" : "text-stone-800"}`}>
                                {formatPct(score.accuracyPct)}
                              </p>
                            </div>
                          );
                        })}
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() => setHistoryDetailsOpen((current) => !current)}
                      className="flex w-full items-center justify-between gap-3 rounded-xl border border-stone-100 bg-white px-3 py-3 text-left"
                    >
                      <div>
                        <p className="text-xs font-extrabold text-stone-700">各日期比較</p>
                        <p className="mt-0.5 text-[11px] font-bold text-stone-400">
                          需要時再展開每個觀察日期的差異。
                        </p>
                      </div>
                      <ChevronDown
                        size={15}
                        className={`text-stone-400 transition-transform ${historyDetailsOpen ? "rotate-180" : ""}`}
                      />
                    </button>

                    {historyDetailsOpen && (
                      <div className="overflow-x-auto rounded-xl border border-stone-100 bg-white">
                        <div className="min-w-[430px]">
                          <div className="grid grid-cols-[64px_repeat(3,minmax(105px,1fr))] gap-1 border-b border-stone-100 bg-stone-50/70 px-3 py-2 text-[10px] font-extrabold text-stone-400">
                            <span>日期</span>
                            <span>智慧校正</span>
                            <span>原本方式</span>
                            <span>依目前進度</span>
                          </div>
                          {(historyMetricData.checkpoints || []).map((row) => (
                            <div
                              key={`${metricKey}_${row.checkpointKey}`}
                              className="grid grid-cols-[64px_repeat(3,minmax(105px,1fr))] gap-1 border-b border-stone-100 px-3 py-2 text-[11px] font-bold last:border-b-0"
                            >
                              <span className="font-extrabold text-stone-600">{row.label}</span>
                              {["effective", "shadowV1", "currentPace"].map((methodKey) => {
                                const score = row.methods?.[methodKey] || {};
                                const isBest = row.bestMethods?.includes(methodKey);
                                return (
                                  <span
                                    key={`${row.checkpointKey}_${methodKey}`}
                                    className={isBest ? "font-extrabold text-emerald-700" : "text-stone-500"}
                                  >
                                    {formatPct(score.accuracyPct)}{isBest ? " ✓" : ""}
                                  </span>
                                );
                              })}
                            </div>
                          ))}
                        </div>
                      </div>
                    )}

                    <p className="text-[11px] font-bold leading-5 text-stone-400">
                      歷史回看資料與正式累積資料會分開保存，只合併做畫面比較；不會補寫成過去的單月追蹤紀錄，也不會修改推估公式。
                    </p>
                  </>
                )}
                  </>
                )}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};

export default SmartForecastAccuracyPanel;
