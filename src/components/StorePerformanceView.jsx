// src/components/StorePerformanceView.jsx
import React, { useContext, useEffect, useState } from "react";
import { XAxis, YAxis, CartesianGrid, Tooltip as RechartsTooltip, ResponsiveContainer, Line, ComposedChart, Area } from "recharts";
import { AlertTriangle, Trophy, Medal, Star, Activity, Target, DollarSign, CreditCard, ShoppingBag, Users, TrendingUp, Sparkles, CheckSquare, Award, PieChart, Crown, Map as MapIcon, Flame, Info, X, Loader2 } from "lucide-react";
import { AppContext } from "../AppContext";
import { Card } from "./SharedUI";
import {
  buildAnnualRatioBenchmarkMetric,
  getAnnualBenchmarkLabel,
  getAnnualBenchmarkMetric,
  isAnnualBenchmarkMetricDisplayable,
} from "../utils/annualKpiBenchmark.js";
import { resolveKpiPresentationLabel } from "../utils/kpiPresentation.js";

const StorePerformanceView = ({ dashboardStats, myStoreRankings, brandInfo }) => {
  const { fmtMoney, fmtNum, targets, userRole } = useContext(AppContext);
  const [rankingSort, setRankingSort] = useState("achievement");
  const [isProjectionDrawerMounted, setProjectionDrawerMounted] = useState(false);
  const [isProjectionDrawerClosing, setProjectionDrawerClosing] = useState(false);

  const openProjectionDrawer = () => {
    setProjectionDrawerClosing(false);
    setProjectionDrawerMounted(true);
  };

  const closeProjectionDrawer = () => {
    if (!isProjectionDrawerMounted || isProjectionDrawerClosing) return;
    setProjectionDrawerClosing(true);
    window.setTimeout(() => {
      setProjectionDrawerMounted(false);
      setProjectionDrawerClosing(false);
    }, 340);
  };

  useEffect(() => {
    if (!isProjectionDrawerMounted) return;

    const handleEscClose = (event) => {
      if (event.key === "Escape") {
        closeProjectionDrawer();
      }
    };

    window.addEventListener("keydown", handleEscClose);
    return () => window.removeEventListener("keydown", handleEscClose);
  }, [isProjectionDrawerMounted, isProjectionDrawerClosing]);

  if (!dashboardStats) return null;

  const { grandTotal: storeGrandTotal, dailyTotals, totalAchievement, daysPassed, daysInMonth } = dashboardStats;
  const formalConsumerActive = dashboardStats.formalConsumerActive === true;
  const storeSelfViewActive = dashboardStats.storeSelfViewActive === true;
  const strictKpiPresentation = formalConsumerActive || storeSelfViewActive;
  const formalKpiStatus = dashboardStats.formalKpiStatus || {};
  const isFiniteKpi = (value) => typeof value === "number" && Number.isFinite(value);
  const cashAchievementAvailable = isFiniteKpi(totalAchievement);
  const accrualAchievementAvailable = isFiniteKpi(dashboardStats.totalAccrualAchievement);
  const timeProgress = daysInMonth > 0 ? (daysPassed / daysInMonth) * 100 : 0;
  const paceGap = cashAchievementAvailable ? totalAchievement - timeProgress : null;
  const formatKpiMoney = (value, status = "") => (
    strictKpiPresentation && !isFiniteKpi(value)
      ? resolveKpiPresentationLabel({ status, fallback: "尚無資料" })
      : fmtMoney(value)
  );
  const formatKpiPercent = (value, status = "") => (
    isFiniteKpi(value)
      ? `${value.toFixed(0)}%`
      : resolveKpiPresentationLabel({ status, fallback: "不適用" })
  );
  const formatProjectionTargetRate = (projection, target, targetStatus = "") => {
    const targetValue = Number(target);
    if (strictKpiPresentation && (!isFiniteKpi(projection) || !isFiniteKpi(target))) {
      return resolveKpiPresentationLabel({ status: targetStatus, fallback: "尚無資料" });
    }
    if (strictKpiPresentation && targetValue === 0) return "不適用";
    return targetValue > 0 ? `${((Number(projection || 0) / targetValue) * 100).toFixed(0)}%` : "0%";
  };
  const annualKpiBenchmark = dashboardStats.annualKpiBenchmark || {};
  const trafficAnnualBenchmark = getAnnualBenchmarkMetric(annualKpiBenchmark, "traffic");
  const avgTrafficAspAnnualBenchmark = buildAnnualRatioBenchmarkMetric({
    payload: annualKpiBenchmark,
    numeratorMetricId: "operationalAccrual",
    denominatorMetricId: "traffic",
  });
  const newCustomerAnnualBenchmark = getAnnualBenchmarkMetric(annualKpiBenchmark, "newCustomers");
  const newCustomerClosingAnnualBenchmark = getAnnualBenchmarkMetric(annualKpiBenchmark, "newCustomerClosings");
  const avgNewCustomerAspAnnualBenchmark = buildAnnualRatioBenchmarkMetric({
    payload: annualKpiBenchmark,
    numeratorMetricId: "newCustomerSales",
    denominatorMetricId: "newCustomers",
  });
  const newCustomerMixAnnualBenchmark = buildAnnualRatioBenchmarkMetric({
    payload: annualKpiBenchmark,
    numeratorMetricId: "newCustomers",
    denominatorMetricId: "traffic",
    scale: 100,
  });
  const formatAnnualBenchmark = (metric, formatter = fmtNum) => (
    isAnnualBenchmarkMetricDisplayable(metric)
      ? formatter(Math.round(Number(metric.monthlyAverage)))
      : ""
  );
  const buildBenchmarkMeta = (metric, formatter = fmtNum) => {
    const months = Array.isArray(metric?.basedMonths) ? metric.basedMonths.filter(Boolean) : [];
    return {
      text: formatAnnualBenchmark(metric, formatter),
      label: getAnnualBenchmarkLabel(metric),
      months,
      monthCount: Number(metric?.basedMonthCount || months.length || 0),
    };
  };
  const trafficBenchmark = buildBenchmarkMeta(trafficAnnualBenchmark);
  const avgTrafficAspBenchmark = buildBenchmarkMeta(avgTrafficAspAnnualBenchmark, fmtMoney);
  const newCustomerBenchmark = buildBenchmarkMeta(newCustomerAnnualBenchmark);
  const newCustomerClosingBenchmark = buildBenchmarkMeta(newCustomerClosingAnnualBenchmark);
  const avgNewCustomerAspBenchmark = buildBenchmarkMeta(avgNewCustomerAspAnnualBenchmark, fmtMoney);
  const newCustomerMixBenchmark = buildBenchmarkMeta(
    newCustomerMixAnnualBenchmark,
    (value) => `${fmtNum(value)}% / ${fmtNum(Math.max(0, 100 - Number(value || 0)))}%`
  );
  const formatBenchmarkMonth = (yearMonth = "") => {
    const match = String(yearMonth || "").match(/^(\d{4})-(\d{2})$/);
    return match ? `${match[1]}/${match[2]}` : String(yearMonth || "");
  };
  const isDashboardLiveRanking = myStoreRankings.some((store) => store?.rankingSemantics === "dashboard-live-cash-achievement-v1");
  const rankingScopeStoreCount = isDashboardLiveRanking
    ? Math.max(0, Number(myStoreRankings[0]?.scopeStoreCount || myStoreRankings.length || 0))
    : myStoreRankings.length;
  const rankingEligibleRows = isDashboardLiveRanking
    ? myStoreRankings.filter((store) => store?.dashboardLiveRankEligible === true)
    : myStoreRankings.filter((store) => isFiniteKpi(store?.rate));
  const rankingEligibleStoreCount = rankingEligibleRows.length;
  const isSmallStoreRanking = rankingScopeStoreCount > 0 && rankingScopeStoreCount <= 6;
  const displayedRankings = rankingSort === "revenue"
    ? myStoreRankings.map((store) => ({ ...store, rank: store.revenueRank, totalStores: store.revenueRankCount }))
      .sort((a, b) => (a.rank || Infinity) - (b.rank || Infinity))
    : myStoreRankings;
  const displayedEligibleCount = rankingSort === "revenue"
    ? Number(myStoreRankings[0]?.revenueRankCount || 0) : rankingEligibleStoreCount;


  const getProgressStatusMeta = (store = {}) => {
    if (isDashboardLiveRanking && store?.dashboardLiveRankEligible !== true) {
      const reasonMeta = {
        TARGET_ZERO: { label: "目標為 0", key: "target-zero" },
        TARGET_NOT_SET: { label: "目標未設定", key: "missing-target" },
        TARGET_INVALID: { label: "目標資料待確認", key: "target-invalid" },
        ACTUAL_UNAVAILABLE: { label: "業績資料不足", key: "actual-unavailable" },
        ACHIEVEMENT_UNAVAILABLE: { label: "達成率無法計算", key: "achievement-unavailable" },
      };
      const meta = reasonMeta[store?.dashboardLiveRankReason] || { label: "暫不排名", key: "rank-unavailable" };
      return {
        ...meta,
        className: "bg-stone-100 text-stone-500 border-stone-200",
        barClassName: "bg-stone-300",
        textClassName: "text-stone-500",
      };
    }

    const target = Number(store.target || 0);
    const rate = Number(store.rate || 0);
    const expectedRate = Math.min(Math.max(Number(timeProgress || 0), 0), 100);
    const progressGap = rate - expectedRate;

    if (!target || target <= 0) {
      return {
        key: "missing-target",
        label: "目標缺漏",
        className: "bg-stone-100 text-stone-500 border-stone-200",
        barClassName: "bg-stone-300",
        textClassName: "text-stone-500",
      };
    }

    if (rate >= 100) {
      return {
        key: "achieved",
        label: "已達標",
        className: "bg-emerald-50 text-emerald-700 border-emerald-100",
        barClassName: "bg-emerald-400",
        textClassName: "text-emerald-600",
      };
    }

    if (progressGap >= 5) {
      return {
        key: "ahead",
        label: "超前進度",
        className: "bg-emerald-50 text-emerald-700 border-emerald-100",
        barClassName: "bg-emerald-400",
        textClassName: "text-emerald-600",
      };
    }

    if (progressGap >= -5) {
      return {
        key: "on-track",
        label: "符合進度",
        className: "bg-blue-50 text-blue-700 border-blue-100",
        barClassName: "bg-blue-400",
        textClassName: "text-blue-600",
      };
    }

    if (progressGap >= -15) {
      return {
        key: "behind",
        label: "落後進度",
        className: "bg-amber-50 text-amber-700 border-amber-100",
        barClassName: "bg-amber-400",
        textClassName: "text-amber-600",
      };
    }

    return {
      key: "attention",
      label: "需關注",
      className: "bg-rose-50 text-rose-700 border-rose-100",
      barClassName: "bg-rose-500",
      textClassName: "text-rose-600",
    };
  };

  const getRegionalAttentionMeta = (store = {}, progressMeta = getProgressStatusMeta(store)) => {
    const isBottomSegment = Boolean(store.isBottomSegment ?? store.isBottom5);
    const needsRegionalAttention = isBottomSegment && ["behind", "attention"].includes(progressMeta.key);

    return {
      isBottomSegment,
      needsRegionalAttention,
      label: needsRegionalAttention ? "區內待關注" : "",
    };
  };

  const smallRankingSummary = {
    achievedCount: rankingEligibleRows.filter((store) => Number(store.rate || 0) >= 100).length,
    averageRate: rankingEligibleRows.length > 0
      ? rankingEligibleRows.reduce((sum, store) => sum + Number(store.rate || 0), 0) / rankingEligibleRows.length
      : 0,
    totalGap: rankingEligibleRows.reduce((sum, store) => {
      const actual = Number(store.actual || 0);
      const target = Number(store.target || 0);
      return sum + Math.max(0, target - actual);
    }, 0),
  };

  const MiniKpiCard = ({
    title,
    value,
    subText,
    icon: Icon,
    color,
    benchmarkText,
    benchmarkLabel = "年均",
    benchmarkMonths = [],
    benchmarkMonthCount = 0,
  }) => {
    const normalizedMonths = Array.isArray(benchmarkMonths) ? benchmarkMonths.filter(Boolean) : [];
    const monthCount = Number(benchmarkMonthCount || normalizedMonths.length || 0);
    const monthText = normalizedMonths.map(formatBenchmarkMonth).join("、");
    const benchmarkDisplayLabel = String(benchmarkLabel || "")
      .replace(/^近 (\d+) 個完整月平均$/, "近$1月均");
    const benchmarkTitle = normalizedMonths.length > 0
      ? `${benchmarkLabel}｜納入月份：${monthText}（共 ${monthCount} 個完整月）`
      : "";

    return (
      <div className="bg-white p-5 rounded-3xl border border-stone-100 shadow-sm hover:shadow-md transition-all group relative overflow-visible h-full flex flex-col">
        <div className={`absolute top-0 right-0 p-3 opacity-10 group-hover:opacity-20 transition-opacity ${color}`}><Icon size={64} /></div>
        <div className="flex h-full min-w-0 flex-col relative z-10">
          <div>
             <p className="text-stone-400 text-xs font-bold uppercase tracking-wider mb-1">{title}</p>
             <h3 className="text-2xl font-extrabold text-stone-700 font-mono tracking-tight">{value}</h3>
          </div>

          {(subText || benchmarkText) && (
            <div className="mt-auto flex min-w-0 flex-wrap items-end justify-between gap-x-2.5 gap-y-2 border-t border-stone-50 pt-3">
              {subText && (
                <div className="min-w-[9.5rem] flex-1 basis-[9.5rem] text-xs font-medium leading-5 text-stone-500">
                  {subText}
                </div>
              )}

              {benchmarkText && (
                <div className="relative z-30 ml-auto flex-none">
                  <div
                    className="peer flex cursor-help items-baseline gap-1 whitespace-nowrap rounded-xl border border-stone-200/70 bg-stone-50/88 px-2 py-1 text-[9px] font-semibold text-stone-400 shadow-sm backdrop-blur-sm"
                    title={benchmarkTitle}
                  >
                    <span>{benchmarkDisplayLabel}</span>
                    <span className="font-mono text-[11px] font-extrabold tracking-tight text-stone-500">{benchmarkText}</span>
                    {normalizedMonths.length > 0 && <Info size={10} className="ml-0.5 text-stone-300" />}
                  </div>

                  {normalizedMonths.length > 0 && (
                    <div className="pointer-events-none absolute bottom-[calc(100%+8px)] right-0 w-max max-w-[260px] translate-y-1 rounded-xl border border-stone-200 bg-stone-800 px-3 py-2.5 text-left opacity-0 shadow-xl transition-all duration-150 peer-hover:translate-y-0 peer-hover:opacity-100">
                      <p className="text-[10px] font-black tracking-wide text-stone-300">年度平均納入月份</p>
                      <p className="mt-1 whitespace-normal text-xs font-bold leading-5 text-white">{monthText}</p>
                      <p className="mt-1 text-[10px] font-bold text-stone-300">共 {monthCount} 個完整月</p>
                      <span className="absolute -bottom-1.5 right-4 h-3 w-3 rotate-45 bg-stone-800" />
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    );
  };

  const projectionRange = storeGrandTotal.projectionRange || {};
  const projectionPresentationReady = projectionRange.presentationReady !== false;
  const projectionProfile = projectionRange.profile || null;
  const projectionWeightText = !projectionPresentationReady
    ? "推估資料同步中"
    : projectionProfile
    ? `${projectionProfile.label || "標準推估"}｜本月 ${Math.round((projectionProfile.currentWeight || 0) * 100)}% / 歷史節奏 ${Math.round((projectionProfile.historyWeight || 0) * 100)}%`
    : "依本月營運表現與歷史節奏推估";

  const formatProjectionValue = (value) => {
    if (!isFiniteKpi(value)) return "尚無資料";
    return fmtMoney(value);
  };

  const ProjectionScenarioColumn = ({ title, value, desc, active = false, tone = "amber" }) => (
    <div className={`rounded-2xl border px-3.5 py-3 ${active ? (tone === "indigo" ? "border-indigo-100 bg-indigo-50/70" : "border-amber-100 bg-amber-50/70") : "border-stone-100 bg-white/90"}`}>
      <div className="flex items-center justify-between gap-2">
        <p className={`text-[11px] font-black ${active ? (tone === "indigo" ? "text-indigo-600" : "text-amber-700") : "text-stone-400"}`}>{title}</p>
        {active && <span className="rounded-full bg-white/70 px-2 py-0.5 text-[10px] font-black text-stone-400">主畫面</span>}
      </div>
      <p className={`mt-1.5 whitespace-nowrap font-mono text-lg font-black tracking-tight ${active ? (tone === "indigo" ? "text-indigo-600" : "text-amber-700") : "text-stone-600"}`}>{formatProjectionValue(value)}</p>
      <p className="mt-1.5 text-[11px] font-bold leading-4 text-stone-400">{desc}</p>
    </div>
  );

  const ProjectionDrawerGroup = ({ title, type, tone = "amber", icon: Icon }) => {
    const range = projectionRange?.[type];
    const toneClasses = tone === "indigo"
      ? { icon: "bg-indigo-50 text-indigo-600 border-indigo-100", label: "text-indigo-600", dot: "bg-indigo-500" }
      : { icon: "bg-amber-50 text-amber-700 border-amber-100", label: "text-amber-700", dot: "bg-amber-500" };

    return (
      <section className="rounded-[1.45rem] border border-stone-100 bg-white/85 p-3.5 shadow-sm">
        <div className="mb-3 flex items-center gap-2.5">
          <div className={`flex h-9 w-9 items-center justify-center rounded-2xl border ${toneClasses.icon}`}>
            <Icon size={17} />
          </div>
          <div>
            <div className="flex items-center gap-2 text-[10px] font-black tracking-widest text-stone-400">
              <span className={`h-1.5 w-1.5 rounded-full ${toneClasses.dot}`} />
              推估情境
            </div>
            <h4 className="mt-0.5 text-base font-black text-stone-700">{title}</h4>
          </div>
        </div>

        {!projectionPresentationReady ? (
          <div className="flex min-h-[132px] flex-col items-center justify-center rounded-2xl border border-stone-100 bg-stone-50/70 px-4 py-5 text-center">
            <Loader2 className="mb-2 h-5 w-5 animate-spin text-stone-300" />
            <p className="text-xs font-black text-stone-500">推估資料同步中</p>
            <p className="mt-1 text-[11px] font-bold text-stone-400">完成後會自動更新低位、主推估與高位情境。</p>
          </div>
        ) : range ? (
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
            <ProjectionScenarioColumn title="低位推估" value={range.conservative} desc="若後續業績進展低於目前主要推估節奏，月底可能接近此較低落點。" tone={tone} />
            <ProjectionScenarioColumn title="主推估" value={range.standard} desc="依目前已回報業績與歷史營運節奏，推算的主要月底落點。" active tone={tone} />
            <ProjectionScenarioColumn title="高位推估" value={range.aggressive} desc="若後續業績進展高於目前主要推估節奏，月底可能接近此較高落點。" tone={tone} />
          </div>
        ) : (
          <div className="rounded-2xl border border-stone-100 bg-stone-50/70 px-4 py-5 text-center text-xs font-bold text-stone-400">
            目前資料量還不足以拆出更多情境，主畫面會先以主要推估金額作為營運參考。
          </div>
        )}
      </section>
    );
  };

  const ProjectionInfoDrawer = () => {
    if (!isProjectionDrawerMounted) return null;

    return (
      <div
        className={`fixed inset-0 z-[9999] flex justify-end bg-stone-900/20 backdrop-blur-[2px] ${isProjectionDrawerClosing ? "animate-out fade-out duration-300" : "animate-in fade-in duration-300"}`}
      >
        <button
          type="button"
          aria-label="關閉推估說明背景"
          onClick={closeProjectionDrawer}
          className="absolute inset-0 h-full w-full cursor-default"
        />

        <aside
          className={`relative z-10 flex h-full w-full max-w-[660px] flex-col overflow-hidden border-l border-stone-100 bg-[#FFFCF7] shadow-[-22px_0_70px_rgba(80,65,45,0.16)] ${isProjectionDrawerClosing ? "animate-out slide-out-to-right duration-300 ease-in" : "animate-in slide-in-from-right duration-300 ease-out"}`}
        >
          <div className="flex items-start justify-between gap-4 border-b border-stone-100 bg-white/90 px-5 py-4 backdrop-blur">
            <div>
              <div className="mb-2 inline-flex items-center gap-1.5 rounded-full border border-stone-100 bg-stone-50 px-2.5 py-1 text-[10px] font-black text-stone-500">
                <Info size={11} />
                月底推估說明
              </div>
              <h3 className="text-xl font-black text-stone-700">月底推估怎麼看？</h3>
              <p className="mt-1 max-w-xl text-[11px] font-bold leading-5 text-stone-400">
                主畫面保留最需要追蹤的推估數字；這裡補充現金與權責的低位、主要與高位推估，方便主管掌握月底可能落點與變動範圍。
              </p>
            </div>
            <button
              type="button"
              onClick={closeProjectionDrawer}
              className="rounded-2xl border border-stone-100 bg-white p-2 text-stone-400 transition-colors hover:bg-stone-50 hover:text-stone-600"
              aria-label="關閉推估說明"
            >
              <X size={17} />
            </button>
          </div>

          <div className="flex-1 overflow-y-auto px-5 py-4">
            <div className="space-y-3">
              <ProjectionDrawerGroup title="現金推估" type="cash" tone="amber" icon={DollarSign} />
              <ProjectionDrawerGroup title="權責推估" type="accrual" tone="indigo" icon={CreditCard} />
            </div>

            <div className="mt-4 rounded-[1.35rem] border border-stone-100 bg-white/90 px-4 py-3 shadow-sm">
              <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                <p className="text-[11px] font-black text-stone-500">目前推估口徑</p>
                <span className="w-fit rounded-full border border-stone-100 bg-stone-50 px-2.5 py-1 text-[10px] font-black text-stone-500">{projectionWeightText}</span>
              </div>
              <p className="mt-2 text-[11px] font-bold leading-5 text-stone-500">
                系統會依本月已回報業績、目前進度與歷史營運節奏推估月底可能落點。隨著本月資料逐步累積，推估會持續貼近實際表現；最終仍以月底正式結算為準。
              </p>
            </div>
          </div>
        </aside>
      </div>
    );
  };

  return (
    <div className="space-y-8 animate-in fade-in slide-in-from-bottom-4 duration-500 w-full min-w-0">
      <ProjectionInfoDrawer />

      {storeSelfViewActive && (
        <div className="rounded-2xl border border-amber-100 bg-amber-50/60 px-4 py-3 text-xs font-bold leading-relaxed text-amber-800">
          自店檢視｜本店目前不納入公司正式營運統計；此頁仍保留你自己店家的營運資料供日常查看。
        </div>
      )}

      {/* 我的店家戰情卡 (僅店經理顯示) */}
      {userRole === 'store' && myStoreRankings.length > 0 && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          {myStoreRankings.map((storeRank) => {
            const progressMeta = getProgressStatusMeta(storeRank);
            const regionalAttention = getRegionalAttentionMeta(storeRank, progressMeta);

            return (
              <div
                key={storeRank.storeName}
                className={`rounded-3xl p-6 text-white shadow-xl relative overflow-hidden transition-all ${regionalAttention.needsRegionalAttention ? "bg-gradient-to-br from-rose-500 to-red-600 shadow-rose-200" : "bg-gradient-to-br from-amber-400 to-orange-600 shadow-amber-200"}`}
              >
                <div className="absolute top-0 right-0 p-4 opacity-10">
                  {regionalAttention.needsRegionalAttention ? <AlertTriangle size={120} /> : <Trophy size={120} />}
                </div>
                <div className="relative z-10">
                  <div className="flex items-center gap-2 mb-4">
                    <div className="bg-white/20 p-2 rounded-lg backdrop-blur-sm">
                      {regionalAttention.needsRegionalAttention ? <Activity size={20} className="text-white" /> : <Medal size={20} className="text-yellow-100" />}
                    </div>
                    <h3 className="font-bold text-lg tracking-wider opacity-90">{storeRank.storeName}</h3>
                    {storeRank.passedChallenge && (
                      <span className="bg-gradient-to-r from-yellow-300 to-amber-500 text-amber-900 px-2 py-0.5 rounded text-[11px] font-bold flex items-center gap-1 shadow-sm ml-1 animate-pulse">
                        <Star size={12} className="fill-current" /> 突破挑戰
                      </span>
                    )}
                    {regionalAttention.needsRegionalAttention && (
                      <span className="ml-auto bg-white/20 px-2 py-1 rounded text-xs font-bold flex items-center gap-1">
                        區內待關注
                      </span>
                    )}
                  </div>
                  <div className="flex items-end gap-4 mb-2">
                    <div>
                      <p className="text-white/80 text-xs font-bold uppercase mb-1">全區排名</p>
                      <div className="flex items-baseline gap-2">
                        <span className="text-5xl font-extrabold font-mono text-white tracking-tighter">No.{storeRank.rank}</span>
                        <span className="text-white/60 font-bold text-sm">/ {storeRank.totalStores}</span>
                      </div>
                    </div>
                    <div className="flex-1 text-right">
                      <p className="text-white/80 text-xs font-bold uppercase mb-1">預算目標達成率</p>
                      <p className="text-3xl font-mono font-bold text-white">{formatKpiPercent(storeRank.rate)}</p>
                    </div>
                  </div>
                  <div className="mt-4 pt-4 border-t border-white/20 flex flex-col gap-1 text-xs font-medium text-white/90">
                    <div className="flex justify-between">
                      <span>目前業績: {fmtMoney(storeRank.actual)}</span>
                      <span>預算目標: {fmtMoney(storeRank.target)}</span>
                    </div>
                    {storeRank.hasChallenge && (
                      <div className="flex justify-between text-yellow-200 mt-1 pt-1 border-t border-white/10">
                        <span>挑戰目標達成率: {formatKpiPercent(storeRank.challengeRate)}</span>
                        <span>挑戰目標: {fmtMoney(storeRank.challengeTarget)}</span>
                      </div>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* 營運節奏監控 與 全新月底推估 */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="lg:col-span-2 bg-white rounded-3xl p-6 md:p-8 border border-stone-100 shadow-xl shadow-stone-200/50 relative overflow-hidden group flex flex-col h-full">
          <div className="absolute top-0 right-0 w-64 h-64 bg-indigo-50 rounded-full blur-3xl -mr-16 -mt-16 pointer-events-none opacity-60"></div>

          <div className="flex flex-col md:flex-row justify-between items-start md:items-center mb-6 md:mb-8 relative z-10 shrink-0">
            <div>
              <div className="flex items-center gap-2 mb-2">
                <div className="p-1.5 bg-indigo-50 rounded-lg"><Activity size={16} className="text-indigo-500" /></div>
                <span className="text-xs font-bold uppercase tracking-widest text-stone-400">營運節奏監控</span>
              </div>
              <h2 className="text-3xl md:text-4xl font-extrabold font-mono tracking-tight text-stone-700">Day {daysPassed} <span className="text-lg text-stone-300 font-sans">/ {daysInMonth}</span></h2>
            </div>
            <div className={`mt-4 md:mt-0 px-4 py-2 rounded-xl flex items-center gap-2 ${paceGap === null ? "bg-stone-50 text-stone-500 border border-stone-100" : paceGap >= 0 ? "bg-emerald-50 text-emerald-600 border border-emerald-100" : "bg-rose-50 text-rose-600 border border-rose-100"}`}>
              <span className="text-sm font-bold">{paceGap === null ? "目標資料未完整" : paceGap >= 0 ? "超前預算" : "落後預算"}</span>
              <span className="text-xl font-mono font-bold">{paceGap === null ? resolveKpiPresentationLabel({ status: formalKpiStatus.cashTarget || formalKpiStatus.cash || "", fallback: "不適用" }) : `${Math.abs(paceGap).toFixed(0)}%`}</span>
            </div>
          </div>

          <div className="flex-1 flex flex-col relative z-10">
            <div className="flex-1 flex flex-col justify-center gap-8 pb-8">
              <div className="space-y-3">
                <div className="flex justify-between text-sm md:text-base font-bold">
                  <span className="text-stone-500">實際達成率 (預算)</span>
                  <span className={!cashAchievementAvailable ? "text-stone-400" : totalAchievement >= timeProgress ? "text-emerald-500" : "text-rose-500"}>{formatKpiPercent(totalAchievement, formalKpiStatus.cashTarget || formalKpiStatus.cash)}</span>
                </div>
                <div className="w-full bg-stone-100 h-3.5 md:h-4 rounded-full overflow-hidden shadow-inner">
                  <div className={`h-full rounded-full transition-all duration-1000 ${!cashAchievementAvailable ? "bg-stone-300" : totalAchievement >= 100 ? "bg-gradient-to-r from-emerald-400 to-teal-400" : totalAchievement >= timeProgress ? "bg-emerald-400" : "bg-rose-400"}`} style={{ width: `${cashAchievementAvailable ? Math.min(Math.max(totalAchievement, 0), 100) : 0}%` }} />
                </div>
              </div>

              {storeGrandTotal.hasChallengeCash && (
                 <div className="space-y-3">
                   <div className="flex justify-between text-sm md:text-base font-bold">
                     <span className="text-amber-600 flex items-center gap-1"><Star size={14} className="fill-amber-500"/> 挑戰目標達成率 (加碼)</span>
                     <span className={dashboardStats.challengeAchievement >= 100 ? "text-amber-500 drop-shadow-sm" : "text-amber-600/70"}>
                       {formatKpiPercent(dashboardStats.challengeAchievement)}
                     </span>
                   </div>
                   <div className="w-full bg-amber-50 h-3 md:h-3.5 rounded-full overflow-hidden border border-amber-100">
                     <div
                       className={`h-full rounded-full transition-all duration-1000 ${dashboardStats.challengeAchievement >= 100 ? "bg-gradient-to-r from-amber-400 to-yellow-400 shadow-[0_0_10px_rgba(251,191,36,0.8)]" : "bg-amber-300"}`}
                       style={{ width: `${Math.min(dashboardStats.challengeAchievement, 100)}%` }}
                     />
                   </div>
                 </div>
              )}
            </div>

            <div className="space-y-2 pt-4 md:pt-5 border-t border-stone-100 mt-auto shrink-0">
              <div className="flex justify-between text-xs md:text-sm font-medium">
                <span className="text-stone-400">時間進度 (應達)</span>
                <span className="text-stone-400">{timeProgress.toFixed(0)}%</span>
              </div>
              <div className="w-full bg-stone-50 h-2 rounded-full overflow-hidden">
                <div className="h-full bg-stone-300 rounded-full" style={{ width: `${Math.min(timeProgress, 100)}%` }} />
              </div>
            </div>
          </div>
        </div>

        <div className="bg-white rounded-3xl p-6 border border-stone-100 shadow-lg shadow-stone-100 flex flex-col relative overflow-hidden group h-full">
          <div className="relative z-10 flex flex-col h-full">
            <div className="mb-4 flex items-center justify-between gap-3 shrink-0">
              <p className="text-emerald-600/70 text-xs font-bold uppercase tracking-wider flex items-center gap-1">
                <Target size={14} /> 月底推估
              </p>
              <button
                type="button"
                onClick={openProjectionDrawer}
                className="inline-flex items-center gap-1.5 rounded-lg border border-stone-200 bg-white px-2.5 py-1 text-[11px] font-bold text-stone-500 transition-colors hover:bg-stone-50 hover:text-stone-700"
              >
                <Info size={12} />
                推估說明
              </button>
            </div>
            <div className="flex flex-col gap-5 flex-1 justify-center">
              <div className="bg-stone-50/50 rounded-2xl p-4 border border-stone-100">
                <div className="flex items-center justify-between mb-2">
                  <div className="text-stone-500 text-xs font-bold flex items-center gap-1.5">
                    <div className="w-1.5 h-1.5 rounded-full bg-amber-500"></div>現金推估
                  </div>
                </div>
                <h3 className="text-3xl font-extrabold text-stone-700 font-mono tracking-tight mb-3">
                  {projectionPresentationReady ? formatKpiMoney(storeGrandTotal.projection) : "同步中"}
                </h3>
                <div className="flex flex-wrap gap-2 mb-3">
                  <div className="inline-flex items-center gap-1 px-2 py-1 bg-emerald-50 text-emerald-700 rounded-md text-[11px] font-bold border border-emerald-100">
                    <span>{storeGrandTotal.hasChallengeCash ? '預算達成' : '預估達成'}</span>
                    <span>{projectionPresentationReady ? formatProjectionTargetRate(storeGrandTotal.projection, storeGrandTotal.budget) : "—"}</span>
                  </div>
                  {storeGrandTotal.hasChallengeCash && (
                    <div className="inline-flex items-center gap-1 px-2 py-1 bg-amber-50 text-amber-700 rounded-md text-[11px] font-bold border border-amber-100 shadow-sm">
                      <Star size={10} className="fill-amber-500 text-amber-500" />
                      <span>挑戰達成</span>
                      <span>{projectionPresentationReady ? formatProjectionTargetRate(storeGrandTotal.projection, storeGrandTotal.challengeBudget) : "—"}</span>
                    </div>
                  )}
                </div>
                <div className="space-y-1.5 pt-3 border-t border-stone-200/60">
                  <div className="flex justify-between items-center text-[11px]">
                     <span className="text-stone-400">預算目標</span>
                     <span className="font-mono font-bold text-stone-500">{formatKpiMoney(storeGrandTotal.budget, formalKpiStatus.cashTarget)}</span>
                  </div>
                  {storeGrandTotal.hasChallengeCash && (
                     <div className="flex justify-between items-center text-[11px]">
                       <span className="text-amber-600/80">挑戰目標</span>
                       <span className="font-mono font-bold text-amber-600">{fmtMoney(storeGrandTotal.challengeBudget)}</span>
                     </div>
                  )}
                </div>
              </div>

              <div className="bg-stone-50/50 rounded-2xl p-4 border border-stone-100">
                 <div className="flex items-center justify-between mb-2">
                  <div className="text-stone-500 text-xs font-bold flex items-center gap-1.5">
                    <div className="w-1.5 h-1.5 rounded-full bg-indigo-500"></div>權責推估
                  </div>
                </div>
                <h3 className="text-3xl font-extrabold text-stone-700 font-mono tracking-tight mb-3">
                  {projectionPresentationReady ? formatKpiMoney(storeGrandTotal.accrualProjection) : "同步中"}
                </h3>
                <div className="flex flex-wrap gap-2 mb-3">
                  <div className="inline-flex items-center gap-1 px-2 py-1 bg-emerald-50 text-emerald-700 rounded-md text-[11px] font-bold border border-emerald-100">
                    <span>{storeGrandTotal.hasChallengeAccrual ? '預算達成' : '預估達成'}</span>
                    <span>{projectionPresentationReady ? formatProjectionTargetRate(storeGrandTotal.accrualProjection, storeGrandTotal.accrualBudget) : "—"}</span>
                  </div>
                  {storeGrandTotal.hasChallengeAccrual && (
                    <div className="inline-flex items-center gap-1 px-2 py-1 bg-amber-50 text-amber-700 rounded-md text-[11px] font-bold border border-amber-100 shadow-sm">
                      <Star size={10} className="fill-amber-500 text-amber-500" />
                      <span>挑戰達成</span>
                      <span>{projectionPresentationReady ? formatProjectionTargetRate(storeGrandTotal.accrualProjection, storeGrandTotal.challengeAccrualBudget) : "—"}</span>
                    </div>
                  )}
                </div>
                <div className="space-y-1.5 pt-3 border-t border-stone-200/60">
                  <div className="flex justify-between items-center text-[11px]">
                     <span className="text-stone-400">預算目標</span>
                     <span className="font-mono font-bold text-stone-500">{formatKpiMoney(storeGrandTotal.accrualBudget, formalKpiStatus.accrualTarget)}</span>
                  </div>
                  {storeGrandTotal.hasChallengeAccrual && (
                     <div className="flex justify-between items-center text-[11px]">
                       <span className="text-amber-600/80">挑戰目標</span>
                       <span className="font-mono font-bold text-amber-600">{fmtMoney(storeGrandTotal.challengeAccrualBudget)}</span>
                     </div>
                  )}
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* 財務與營運卡片 */}
      <div><h3 className="text-lg font-bold text-stone-700 mb-4 flex items-center gap-2 pl-1"><div className="w-1 h-6 bg-amber-500 rounded-full"></div>財務績效</h3>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <MiniKpiCard title="總現金業績" value={formatKpiMoney(storeGrandTotal.cash, formalKpiStatus.cash)} icon={DollarSign} color="text-amber-500"
            subText={
              <div className="flex flex-col gap-1 w-full">
                <div className="flex items-center justify-between"><span className={`font-bold ${cashAchievementAvailable && totalAchievement >= 100 ? "text-emerald-600" : "text-stone-500"}`}>預算目標達成率</span><span className={`font-bold ${cashAchievementAvailable && totalAchievement >= 100 ? "text-emerald-600" : "text-stone-500"}`}>{formatKpiPercent(totalAchievement, formalKpiStatus.cashTarget || formalKpiStatus.cash)}</span></div>
                {storeGrandTotal.hasChallengeCash && (
                   <div className="flex items-center justify-between border-t border-stone-100 pt-1">
                     <span className={`font-bold text-[11px] ${dashboardStats.challengeAchievement >= 100 ? "text-amber-600" : "text-amber-600/60"}`}><Star size={10} className="inline mb-0.5"/> 挑戰目標達成率</span>
                     <span className={`font-bold text-[11px] ${dashboardStats.challengeAchievement >= 100 ? "text-amber-600" : "text-amber-600/60"}`}>{formatKpiPercent(dashboardStats.challengeAchievement)}</span>
                   </div>
                )}
              </div>
            }
          />
          <MiniKpiCard title="總權責業績" value={formatKpiMoney(storeGrandTotal.accrual, formalKpiStatus.accrual)} icon={CreditCard} color="text-cyan-500"
            subText={
              <div className="flex flex-col gap-1 w-full">
                <div className="flex items-center justify-between"><span className={`font-bold ${accrualAchievementAvailable && dashboardStats.totalAccrualAchievement >= 100 ? "text-emerald-600" : "text-stone-500"}`}>預算目標達成率</span><span className={`font-bold ${accrualAchievementAvailable && dashboardStats.totalAccrualAchievement >= 100 ? "text-emerald-600" : "text-stone-500"}`}>{formatKpiPercent(dashboardStats.totalAccrualAchievement, formalKpiStatus.accrualTarget || formalKpiStatus.accrual)}</span></div>
                {storeGrandTotal.hasChallengeAccrual && (
                   <div className="flex items-center justify-between border-t border-stone-100 pt-1">
                     <span className={`font-bold text-[11px] ${dashboardStats.challengeAccrualAchievement >= 100 ? "text-amber-600" : "text-amber-600/60"}`}><Star size={10} className="inline mb-0.5"/> 挑戰目標達成率</span>
                     <span className={`font-bold text-[11px] ${dashboardStats.challengeAccrualAchievement >= 100 ? "text-amber-600" : "text-amber-600/60"}`}>{formatKpiPercent(dashboardStats.challengeAccrualAchievement)}</span>
                   </div>
                )}
              </div>
            }
          />
          <MiniKpiCard title="總保養品業績" value={fmtMoney(storeGrandTotal.skincareSales)} icon={ShoppingBag} color="text-rose-500"
            subText={
              <div className="flex items-center gap-3 w-full">
                 <span>佔現金 <span className="font-bold text-stone-700 ml-1">{storeGrandTotal.cash > 0 ? ((storeGrandTotal.skincareSales / storeGrandTotal.cash) * 100).toFixed(0) : 0}%</span></span>
                 <span className="w-px h-3 bg-stone-300"></span>
                 <span>佔權責 <span className="font-bold text-stone-700 ml-1">{storeGrandTotal.accrual > 0 ? ((storeGrandTotal.skincareSales / storeGrandTotal.accrual) * 100).toFixed(0) : 0}%</span></span>
              </div>
            }
          />
        </div>
      </div>

      {/* 營運效率與客流 */}
      <div>
         <h3 className="text-lg font-bold text-stone-700 mb-4 flex items-center gap-2 pl-1"><div className="w-1 h-6 bg-cyan-500 rounded-full"></div>營運效率與客流</h3>
         <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 gap-4">
           <MiniKpiCard title="課程操作人數" value={fmtNum(storeGrandTotal.traffic)} icon={Users} color="text-blue-500" subText="本月累計操作人數" benchmarkText={trafficBenchmark.text} benchmarkLabel={trafficBenchmark.label} benchmarkMonths={trafficBenchmark.months} benchmarkMonthCount={trafficBenchmark.monthCount} />
           <MiniKpiCard
             title="平均操作權責"
             value={fmtMoney(dashboardStats.avgTrafficASP)}
             icon={TrendingUp}
             color="text-indigo-500"
             subText={
               <div className="flex min-w-0 flex-wrap items-baseline gap-x-1.5 gap-y-0.5">
                 <span className={`whitespace-nowrap font-bold ${dashboardStats.avgTrafficASP >= targets.trafficASP ? "text-emerald-500" : "text-rose-500"}`}>
                   {dashboardStats.avgTrafficASP >= targets.trafficASP ? "達標" : "未達標"}
                 </span>
                 <span className={`whitespace-nowrap text-[10px] font-bold ${dashboardStats.avgTrafficASP >= targets.trafficASP ? "text-emerald-500/80" : "text-rose-500/80"}`}>
                   目標 {fmtNum(targets.trafficASP)}
                 </span>
               </div>
             }
             benchmarkText={avgTrafficAspBenchmark.text}
             benchmarkLabel={avgTrafficAspBenchmark.label}
             benchmarkMonths={avgTrafficAspBenchmark.months}
             benchmarkMonthCount={avgTrafficAspBenchmark.monthCount}
           />
           <MiniKpiCard title="總新客數" value={fmtNum(storeGrandTotal.newCustomers)} icon={Sparkles} color="text-purple-500" subText="本月新增體驗人數" benchmarkText={newCustomerBenchmark.text} benchmarkLabel={newCustomerBenchmark.label} benchmarkMonths={newCustomerBenchmark.months} benchmarkMonthCount={newCustomerBenchmark.monthCount} />
           <MiniKpiCard title="總新客留單" value={fmtNum(storeGrandTotal.newCustomerClosings)} icon={CheckSquare} color="text-teal-500" subText={<span>留單率 <span className="font-bold">{storeGrandTotal.newCustomers > 0 ? ((storeGrandTotal.newCustomerClosings / storeGrandTotal.newCustomers) * 100).toFixed(0) : 0}%</span></span>} benchmarkText={newCustomerClosingBenchmark.text} benchmarkLabel={newCustomerClosingBenchmark.label} benchmarkMonths={newCustomerClosingBenchmark.months} benchmarkMonthCount={newCustomerClosingBenchmark.monthCount} />
           <MiniKpiCard
             title="新客平均客單"
             value={fmtMoney(dashboardStats.avgNewCustomerASP)}
             icon={Award}
             color="text-fuchsia-500"
             subText={
               <div className="flex min-w-0 flex-col gap-0.5">
                 <div className="flex min-w-0 flex-wrap items-baseline gap-x-1.5 gap-y-0.5">
                   <span className={`whitespace-nowrap font-bold ${dashboardStats.avgNewCustomerASP >= targets.newASP ? "text-emerald-500" : "text-rose-500"}`}>
                     {dashboardStats.avgNewCustomerASP >= targets.newASP ? "達標" : "未達標"}
                   </span>
                   <span className={`whitespace-nowrap text-[10px] font-bold ${dashboardStats.avgNewCustomerASP >= targets.newASP ? "text-emerald-500/80" : "text-rose-500/80"}`}>
                     目標 {fmtNum(targets.newASP)}
                   </span>
                 </div>
                 <div className="flex min-w-0 flex-wrap items-baseline gap-x-1.5 text-[10px] font-mono text-stone-400">
                   <span className="whitespace-nowrap">總業績</span>
                   <span className="whitespace-nowrap font-bold text-stone-500">{fmtMoney(storeGrandTotal.newCustomerSales)}</span>
                 </div>
               </div>
             }
             benchmarkText={avgNewCustomerAspBenchmark.text}
             benchmarkLabel={avgNewCustomerAspBenchmark.label}
             benchmarkMonths={avgNewCustomerAspBenchmark.months}
             benchmarkMonthCount={avgNewCustomerAspBenchmark.monthCount}
           />
           <MiniKpiCard title="新 / 舊客 結構比" value={`${dashboardStats.newCountMix}% / ${dashboardStats.oldCountMix}%`} icon={PieChart} color="text-pink-500" subText={<span className="flex items-center gap-1 text-stone-500">業績比 <span className="font-bold text-stone-700">{dashboardStats.newRevMix}% / {dashboardStats.oldRevMix}%</span></span>} benchmarkText={newCustomerMixBenchmark.text} benchmarkLabel={newCustomerMixBenchmark.label} benchmarkMonths={newCustomerMixBenchmark.months} benchmarkMonthCount={newCustomerMixBenchmark.monthCount} />
         </div>
      </div>

      {/* ============================================================================== */}
      {/* ★ 全區門市實時戰報 (加入「戰鬥挑釁風」小方塊)                                       */}
      {/* ============================================================================== */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 lg:gap-5 mb-2 mt-4">

        {/* 1. 本月全區門市 Top 3 */}
        <div className="bg-white rounded-3xl border border-stone-100 shadow-sm hover:shadow-md transition-all relative overflow-hidden flex flex-col h-full group">
          <div className="absolute top-0 right-0 p-4 opacity-[0.03] group-hover:opacity-10 transition-opacity text-amber-500 pointer-events-none"><Trophy size={80} /></div>
          <div className="p-5 flex flex-col h-full relative z-10">
            <p className="text-stone-400 text-xs font-bold uppercase tracking-wider mb-5 flex items-center gap-1.5">
              <Trophy size={14} className="text-amber-400"/> 本月全區 TOP 3
            </p>
            <div className="flex flex-col gap-4 flex-1 justify-center">
              {dashboardStats.storeMonthlyTop3?.length > 0 ? dashboardStats.storeMonthlyTop3.map((s, i) => (
                <div key={s.name} className="flex justify-between items-center w-full group/item">
                  <div className="flex items-center gap-3">
                    <span className={`w-6 h-6 flex items-center justify-center rounded-full text-[11px] font-bold ${i===0 ? 'bg-amber-50 text-amber-500' : i===1 ? 'bg-stone-50 text-stone-400' : 'bg-orange-50 text-orange-400'}`}>
                      {i+1}
                    </span>
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-bold text-stone-600 group-hover/item:text-stone-800 transition-colors">{s.name}</span>
                      {s.streak && (
                        <span className="text-[9px] font-bold bg-stone-100 text-stone-500 px-1.5 py-0.5 rounded shadow-sm border border-stone-200 tracking-wider">
                          {s.badgeText}
                        </span>
                      )}
                    </div>
                  </div>
                  <span className="font-mono font-bold text-stone-600 tracking-tight">{fmtMoney(s.revenue)}</span>
                </div>
              )) : <div className="text-xs font-medium text-stone-300 text-center py-6">本月尚無紀錄</div>}
            </div>
          </div>
        </div>

        {/* 2. 昨日全區門市 Top 3 */}
        <div className="bg-white rounded-3xl border border-stone-100 shadow-sm hover:shadow-md transition-all relative overflow-hidden flex flex-col h-full group">
          <div className="absolute top-0 right-0 p-4 opacity-[0.03] group-hover:opacity-10 transition-opacity text-orange-500 pointer-events-none"><Crown size={80} /></div>
          <div className="p-5 flex flex-col h-full relative z-10">
            <p className="text-stone-400 text-xs font-bold uppercase tracking-wider mb-5 flex items-center gap-1.5">
              <Crown size={14} className="text-orange-400"/> 昨日全區 TOP 3
            </p>
            <div className="flex flex-col gap-4 flex-1 justify-center">
              {dashboardStats.storeYesterdayTop3?.length > 0 ? dashboardStats.storeYesterdayTop3.map((s, i) => (
                <div key={s.name} className="flex justify-between items-center w-full group/item">
                  <div className="flex items-center gap-3">
                    <span className={`w-6 h-6 flex items-center justify-center rounded-full text-[11px] font-bold ${i===0 ? 'bg-orange-50 text-orange-500' : i===1 ? 'bg-stone-50 text-stone-400' : 'bg-amber-50/60 text-amber-600/70'}`}>
                      {i+1}
                    </span>
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-bold text-stone-600 group-hover/item:text-stone-800 transition-colors">{s.name}</span>
                      {s.streak && (
                        <span className="text-[9px] font-bold bg-stone-100 text-stone-500 px-1.5 py-0.5 rounded shadow-sm border border-stone-200 tracking-wider">
                          {s.badgeText}
                        </span>
                      )}
                    </div>
                  </div>
                  <span className="font-mono font-bold text-stone-600 tracking-tight">{fmtMoney(s.revenue)}</span>
                </div>
              )) : <div className="text-xs font-medium text-stone-300 text-center py-6">昨日尚無紀錄</div>}
            </div>
          </div>
        </div>

        {/* 3. 今日全區門市 Top 3 */}
        <div className="bg-white rounded-3xl border border-stone-100 shadow-sm hover:shadow-md transition-all relative overflow-hidden flex flex-col h-full group">
          <div className="absolute top-0 right-0 p-4 opacity-[0.03] group-hover:opacity-10 transition-opacity text-rose-500 pointer-events-none"><Flame size={80} /></div>
          <div className="p-5 flex flex-col h-full relative z-10">
            <p className="text-stone-400 text-xs font-bold uppercase tracking-wider mb-5 flex items-center gap-1.5">
              <Flame size={14} className="text-rose-400"/> 今日全區 TOP 3
              <span className="relative flex h-1.5 w-1.5 ml-1">
                <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-rose-300 opacity-75"></span>
                <span className="relative inline-flex rounded-full h-1.5 w-1.5 bg-rose-400"></span>
              </span>
            </p>
            <div className="flex flex-col gap-4 flex-1 justify-center">
              {dashboardStats.storeTodayTop3?.length > 0 ? dashboardStats.storeTodayTop3.map((s, i) => (
                <div key={s.name} className="flex justify-between items-center w-full group/item">
                  <div className="flex items-center gap-3">
                    <span className={`w-6 h-6 flex items-center justify-center rounded-full text-[11px] font-bold ${i===0 ? 'bg-rose-50 text-rose-500' : i===1 ? 'bg-stone-50 text-stone-400' : 'bg-rose-50/50 text-rose-400'}`}>
                      {i+1}
                    </span>
                    <span className="text-sm font-bold text-stone-600 group-hover/item:text-stone-800 transition-colors">{s.name}</span>
                  </div>
                  <span className="font-mono font-bold text-stone-600 tracking-tight">{fmtMoney(s.revenue)}</span>
                </div>
              )) : <div className="text-xs font-medium text-stone-300 text-center py-6">今日尚未開單</div>}
            </div>
          </div>
        </div>

      </div>

      {/* 走勢圖 */}
      <Card title={`${brandInfo.name} 日營運走勢`} subtitle="現金業績 vs 課程操作人數趨勢分析"><div className="h-[300px] w-full"><ResponsiveContainer width="100%" height="100%"><ComposedChart data={dailyTotals} margin={{ top: 10, right: 10, left: 0, bottom: 0 }}><CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#f5f5f4" /><XAxis dataKey="date" stroke="#a8a29e" tick={{ fontSize: 12 }} dy={10} /><YAxis yAxisId="left" stroke="#a8a29e" tick={{ fontSize: 12 }} width={60} tickFormatter={(val) => val === 0 ? "0" : `$${(val / 1000).toFixed(0)}k`} /><YAxis yAxisId="right" orientation="right" stroke="#a8a29e" tick={{ fontSize: 12 }} tickFormatter={(val) => fmtNum(val)} /><RechartsTooltip contentStyle={{ borderRadius: "16px", border: "none", padding: "12px", boxShadow: "0 4px 6px -1px rgb(0 0 0 / 0.1)", }} cursor={{ fill: "#fafaf9" }} formatter={(value, name) => { if (name === "現金業績") return [fmtMoney(value), name]; return [fmtNum(value), name]; }} /><Area yAxisId="left" type="monotone" dataKey="cash" name="現金業績" stroke="#f59e0b" fill="#f59e0b" fillOpacity={0.2} strokeWidth={3} /><Line yAxisId="right" type="monotone" dataKey="traffic" name="課程操作人數" stroke="#0ea5e9" strokeWidth={3} /></ComposedChart></ResponsiveContainer></div></Card>

      {/* 戰情排行分析 */}
      {(userRole === 'manager' || userRole === 'director' || userRole === 'store') && myStoreRankings.length > 0 && (
        <div className="bg-white rounded-3xl border border-stone-200 shadow-xl overflow-hidden relative">
          <div className="bg-gradient-to-r from-amber-500 to-orange-600 p-6 flex flex-col gap-4 sm:flex-row sm:justify-between sm:items-center text-white relative overflow-hidden">
            <div className="absolute right-0 top-0 p-4 opacity-10"><MapIcon size={100} /></div>
            <div className="relative z-10 flex items-center gap-3">
              <div className="p-2 bg-white/20 rounded-xl backdrop-blur-md"><Crown size={24} className="text-white" /></div>
              <div>
                <h3 className="text-xl font-bold tracking-wide">{isSmallStoreRanking ? `${brandInfo?.name || "門市"} 達成進度` : "戰情排行分析"}</h3>
                <p className="text-amber-100 text-xs font-medium">{isSmallStoreRanking ? "Progress & Ranking Status" : "Rankings & Performance"}</p>
              </div>
            </div>
            <div className="relative z-10 grid grid-cols-3 gap-3 text-right sm:flex sm:items-center sm:gap-5">
              <div>
                <p className="text-[10px] text-amber-100 font-bold uppercase">目前店家數</p>
                <p className="text-2xl font-mono font-bold text-white">{rankingScopeStoreCount}</p>
                {isDashboardLiveRanking && (
                  <p className="mt-0.5 text-[9px] font-bold text-amber-100">可即時排名 {displayedEligibleCount}</p>
                )}
              </div>
              {isSmallStoreRanking && (
                <>
                  <div>
                    <p className="text-[10px] text-amber-100 font-bold uppercase">本月應達</p>
                    <p className="text-2xl font-mono font-bold text-white">{timeProgress.toFixed(0)}%</p>
                  </div>
                  <div>
                    <p className="text-[10px] text-amber-100 font-bold uppercase">已達標</p>
                    <p className="text-2xl font-mono font-bold text-white">{smallRankingSummary.achievedCount}/{rankingEligibleStoreCount}</p>
                  </div>
                </>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 px-4 pt-4 sm:px-6" role="group" aria-label="排行排序方式">
            <span className="mr-1 text-xs font-bold text-stone-500">排序方式</span>
            {[ ["achievement", "達成率"], ["revenue", "目前業績"] ].map(([value, label]) => (
              <button key={value} type="button" aria-pressed={rankingSort === value} onClick={() => setRankingSort(value)}
                className={`rounded-xl px-4 py-2 text-sm font-bold transition-colors ${rankingSort === value ? "bg-amber-100 text-amber-800" : "bg-stone-100 text-stone-600 hover:bg-amber-50"}`}>
                {label}
              </button>
            ))}
            <span className="text-xs text-stone-400">由高至低</span>
          </div>

          {isSmallStoreRanking ? (
            <div className="p-4 sm:p-6 bg-orange-50/20">
              <div className="mb-4 grid grid-cols-1 gap-3 rounded-2xl border border-amber-100 bg-amber-50/60 px-4 py-3 sm:grid-cols-3">
                <div>
                  <p className="text-[10px] font-black uppercase text-stone-400">平均達成</p>
                  <p className="mt-1 font-mono text-xl font-black text-stone-700">{smallRankingSummary.averageRate.toFixed(0)}%</p>
                </div>
                <div>
                  <p className="text-[10px] font-black uppercase text-stone-400">本月時間進度</p>
                  <p className="mt-1 font-mono text-xl font-black text-stone-700">{timeProgress.toFixed(0)}%</p>
                </div>
                <div>
                  <p className="text-[10px] font-black uppercase text-stone-400">未達標總差距</p>
                  <p className={`mt-1 font-mono text-xl font-black ${smallRankingSummary.totalGap > 0 ? "text-rose-600" : "text-emerald-600"}`}>
                    {smallRankingSummary.totalGap > 0 ? fmtMoney(smallRankingSummary.totalGap) : "全數達標"}
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                {displayedRankings.map((store) => {
                  const progressMeta = getProgressStatusMeta(store);
                  const regionalAttention = getRegionalAttentionMeta(store, progressMeta);
                  const gap = Number(store.actual || 0) - Number(store.target || 0);
                  const isOverTarget = gap >= 0;

                  return (
                    <div key={store.storeName} className="rounded-3xl border border-stone-100 bg-white p-4 shadow-sm transition-all hover:shadow-md">
                      <div className="mb-4 flex items-start justify-between gap-3">
                        <div className="flex min-w-0 items-center gap-3">
                          <span className={`inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-sm font-black ${store.rank === 1 ? "bg-amber-100 text-amber-700" : store.rank === 2 ? "bg-stone-200 text-stone-600" : store.rank === 3 ? "bg-orange-100 text-orange-700" : "bg-stone-50 text-stone-400"}`}>
                            {store.rank == null ? "—" : store.rank}
                          </span>
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-2">
                              <h4 className="truncate text-base font-black text-stone-700">{store.storeName}</h4>
                              <span className={`rounded-full border px-2 py-0.5 text-[10px] font-black ${progressMeta.className}`}>{progressMeta.label}</span>
                              {progressMeta.key === "achieved" && <span aria-hidden="true" className="text-sm">🎉</span>}
                              {store.reportingIncomplete && store.dashboardLiveRankEligible === true && (
                                <span className="rounded-full border border-amber-100 bg-amber-50 px-2 py-0.5 text-[10px] font-black text-amber-700">
                                  回報未完整
                                </span>
                              )}
                              {regionalAttention.needsRegionalAttention && (
                                <span className="rounded-full border border-rose-100 bg-rose-50 px-2 py-0.5 text-[10px] font-black text-rose-600">
                                  區內待關注
                                </span>
                              )}
                              {store.passedChallenge && (
                                <span className="rounded-full bg-gradient-to-r from-amber-400 to-orange-500 px-2 py-0.5 text-[10px] font-black text-white shadow-sm">
                                  突破挑戰
                                </span>
                              )}
                            </div>
                            <p className="mt-1 text-[11px] font-bold text-stone-400">
                              {store.rank == null
                                ? "暫不排名"
                                : `${isDashboardLiveRanking ? "即時排名" : "全區排名"} No.${store.rank} / ${store.totalStores || displayedEligibleCount}`}
                            </p>
                          </div>
                        </div>
                        <div className="text-right">
                          <p className={`font-mono text-2xl font-black ${progressMeta.textClassName}`}>
                            {formatKpiPercent(store.rate)}
                          </p>
                        </div>
                      </div>

                      <div className="mb-4 h-2 w-full overflow-hidden rounded-full bg-stone-100">
                        <div className={`h-full rounded-full ${progressMeta.barClassName}`} style={{ width: `${isFiniteKpi(store.rate) ? Math.min(Math.max(store.rate, 0), 100) : 0}%` }} />
                      </div>

                      <div className="grid grid-cols-2 gap-3 text-sm">
                        <div className="rounded-2xl bg-stone-50 px-3 py-2">
                          <p className="text-[10px] font-black text-stone-400">目前業績</p>
                          <p className="mt-1 font-mono font-black text-stone-700">{formatKpiMoney(store.actual)}</p>
                        </div>
                        <div className="rounded-2xl bg-stone-50 px-3 py-2">
                          <p className="text-[10px] font-black text-stone-400">目標金額</p>
                          <p className="mt-1 font-mono font-black text-stone-500">{formatKpiMoney(store.target)}</p>
                        </div>
                        {store.dashboardLiveRankEligible === false ? (
                          <div className="col-span-2 rounded-2xl bg-stone-50 px-3 py-2">
                            <div className="flex items-center justify-between gap-3">
                              <p className="text-[10px] font-black text-stone-500">達成狀態</p>
                              <p className="text-xs font-black text-stone-500">{store.dashboardLiveRankLabel || "暫不排名"}</p>
                            </div>
                          </div>
                        ) : (
                          <div className={`col-span-2 rounded-2xl px-3 py-2 ${isOverTarget ? "bg-emerald-50" : "bg-rose-50"}`}>
                            <div className="flex items-center justify-between gap-3">
                              <p className={`text-[10px] font-black ${isOverTarget ? "text-emerald-600" : "text-rose-600"}`}>{isOverTarget ? "超標金額" : "尚差金額"}</p>
                              <p className={`font-mono font-black ${isOverTarget ? "text-emerald-700" : "text-rose-700"}`}>{fmtMoney(Math.abs(gap))}</p>
                            </div>
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          ) : (
            <div className="p-0 sm:p-2 overflow-x-auto">
              <table className="w-full text-left border-collapse min-w-[350px]">
                <thead>
                  <tr className="text-xs font-bold text-stone-400 border-b border-stone-100">
                    <th className="p-3 sm:p-4 w-16 sm:w-20 text-center">{isDashboardLiveRanking ? "即時排名" : "全區排名"}</th>
                    <th className="p-3 sm:p-4">門市名稱</th>
                    <th className="p-3 sm:p-4 text-right">目前業績</th>
                    <th className="p-3 sm:p-4 text-right hidden sm:table-cell">目標金額</th>
                    <th className="p-3 sm:p-4 text-right">達成率</th>
                  </tr>
                </thead>
                <tbody>
                  {displayedRankings.map((store) => {
                    const progressMeta = getProgressStatusMeta(store);
                    const regionalAttention = getRegionalAttentionMeta(store, progressMeta);

                    return (
                      <tr key={store.storeName} className={`group transition-colors border-b last:border-0 border-stone-50 ${regionalAttention.needsRegionalAttention ? "bg-rose-50 hover:bg-rose-100" : "hover:bg-stone-50" }`}>
                        <td className="p-3 sm:p-4 text-center">
                          <span className={`inline-flex items-center justify-center w-6 h-6 sm:w-8 sm:h-8 rounded-full text-xs font-bold ${store.rank === 1 ? "bg-amber-100 text-amber-700" : store.rank === 2 ? "bg-stone-200 text-stone-600" : store.rank === 3 ? "bg-orange-100 text-orange-700" : "bg-stone-50 text-stone-400"}`}>{store.rank == null ? "—" : store.rank}</span>
                        </td>
                        <td className="p-3 sm:p-4">
                          <div className="flex flex-col sm:flex-row sm:items-center gap-1 sm:gap-2">
                            <span className={`font-bold text-sm sm:text-base ${regionalAttention.needsRegionalAttention ? "text-rose-700" : "text-stone-700"}`}>{store.storeName}</span>
                            <span className={`w-fit text-[10px] font-bold px-1.5 py-0.5 rounded border flex items-center gap-1 ${progressMeta.className}`}>
                              {progressMeta.key === "attention" && <AlertTriangle size={10} />}
                              <span className="hidden sm:inline">{progressMeta.label}</span>
                            </span>
                            {progressMeta.key === "achieved" && <span aria-hidden="true" className="text-sm">🎉</span>}
                            {store.reportingIncomplete && store.dashboardLiveRankEligible === true && (
                              <span className="w-fit text-[10px] font-bold px-1.5 py-0.5 rounded border border-amber-100 bg-amber-50 text-amber-700">
                                <span className="sm:hidden">缺報</span>
                                <span className="hidden sm:inline">回報未完整</span>
                              </span>
                            )}
                            {regionalAttention.needsRegionalAttention && (
                              <span className="w-fit text-[10px] font-bold px-1.5 py-0.5 bg-rose-100 text-rose-600 rounded border border-rose-100 flex items-center gap-1">
                                <AlertTriangle size={10} /> <span className="hidden sm:inline">區內待關注</span>
                              </span>
                            )}
                            {store.passedChallenge && (
                              <span className="w-fit text-[10px] font-bold px-1.5 py-0.5 bg-gradient-to-r from-amber-400 to-orange-500 text-white rounded flex items-center gap-1 shadow-sm">
                                <Star size={10} className="fill-current" /> <span className="hidden sm:inline">突破挑戰</span>
                              </span>
                            )}
                          </div>
                        </td>
                        <td className="p-3 sm:p-4 text-right font-mono font-medium text-stone-600 text-sm sm:text-base">{formatKpiMoney(store.actual)}</td>
                        <td className="p-3 sm:p-4 text-right font-mono text-stone-400 text-sm hidden sm:table-cell">
                          {formatKpiMoney(store.target)}
                          {store.hasChallenge && (
                            <div className="text-[10px] text-amber-500 mt-0.5 flex items-center justify-end gap-0.5">
                              <Star size={8} className="fill-amber-500"/> {fmtMoney(store.challengeTarget)}
                            </div>
                          )}
                        </td>
                        <td className="p-3 sm:p-4 text-right">
                          <div className="flex flex-col items-end">
                            <span className={`text-base sm:text-lg font-bold font-mono ${progressMeta.textClassName}`}>{formatKpiPercent(store.rate)}</span>
                            <div className="w-16 sm:w-24 h-1 sm:h-1.5 bg-stone-100 rounded-full mt-1 overflow-hidden">
                              <div className={`h-full rounded-full ${progressMeta.barClassName}`} style={{ width: `${isFiniteKpi(store.rate) ? Math.min(Math.max(store.rate, 0), 100) : 0}%` }}></div>
                            </div>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </div>
  );
};

export default StorePerformanceView;
