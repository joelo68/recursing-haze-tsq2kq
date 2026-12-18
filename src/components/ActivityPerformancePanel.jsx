import React, { useEffect, useMemo, useRef, useState } from "react";
import { AlertCircle, Download, RefreshCw } from "lucide-react";
import { Card } from "./SharedUI";
import SmartMonthPicker from "./SmartMonthPicker";
import ActivityDataSource from "./ActivityDataSource";
import { activityPerformanceContextKey, activityPerformanceErrorMessage, buildPerformanceRequest, activityOverlapsMonth, displayAchievementRate, displayReportedAmount, displayReportedQuantity, sortPerformanceByRank } from "../utils/activityPerformanceUI";

const currentMonth = () => new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Taipei", year: "numeric", month: "2-digit" });
const csvCell = (value) => `"${String(value ?? "").replaceAll('"', '""')}"`;

export default function ActivityPerformancePanel({ plans = [], currentBrand, systemMonth = "", canView = false, manageActivityPerformanceAction, controls = null, sharedMonth = "" }) {
  const [planId, setPlanId] = useState(""); const [localMonth, setMonth] = useState(() => systemMonth || currentMonth()); const month = sharedMonth || localMonth;
  useEffect(() => { if (systemMonth) setMonth(systemMonth); }, [systemMonth]);
  const published = useMemo(() => plans.filter((plan) => ["published", "closed"].includes(plan?.status) && String(plan.brandId || "").toLowerCase() === String(currentBrand?.id || "").toLowerCase() && activityOverlapsMonth(plan, month)), [plans, currentBrand?.id, month]);
  useEffect(() => { setPlanId((id) => id && !published.some((plan) => plan.id === id) ? "" : id); }, [published]); const [state, setState] = useState({ status: "idle", performance: null, error: "" });
  const epoch = useRef(0);
  const autoPlan = useRef(false);
  useEffect(() => { autoPlan.current = false; }, [month, currentBrand?.id]);
  useEffect(() => { if (!autoPlan.current && published.length === 1 && !planId) { autoPlan.current = true; setPlanId(published[0].id); } }, [published, planId]);
  const selected = published.find((plan) => plan.id === planId) || null;
  const contextKey = activityPerformanceContextKey({ brandId: currentBrand?.id, planId, planRevision: selected?.revision, month });
  useEffect(() => { epoch.current += 1; setState({ status: "idle", performance: null, error: "" }); }, [contextKey]);
  const load = async () => {
    const request = buildPerformanceRequest({ plan: selected, brandId: currentBrand?.id, month });
    if (!request || !canView) return;
    const requestEpoch = ++epoch.current; const keyAtStart = contextKey;
    setState({ status: "loading", performance: null, error: "" });
    try {
      const result = await manageActivityPerformanceAction(request);
      if (requestEpoch !== epoch.current || keyAtStart !== contextKey || String(result?.performance?.plan?.brandId || "").toLowerCase() !== String(currentBrand?.id || "").toLowerCase()) return;
      setState({ status: "success", performance: result.performance, error: "" });
    } catch (error) {
      if (requestEpoch === epoch.current && keyAtStart === contextKey) setState({ status: "error", performance: null, error: activityPerformanceErrorMessage(error) });
    }
  };
  const exportCsv = () => {
    const performance = state.performance; if (!performance) return;
    const rows = [["活動名稱", performance.plan.name], ["統計期間", `${performance.reportingPeriod.startDate} ～ ${performance.reportingPeriod.endDate}`], [], ["名次", "門市", "目標組數", "活動銷售組數", "達成率", "活動銷售金額（試算）"]];
    sortPerformanceByRank(performance.stores).forEach((row) => rows.push([row.reportedQuantity > 0 && row.rank ? `第 ${row.rank} 名` : "—", row.storeId, row.targetGroups, row.reportedQuantity ?? "尚未回報", displayAchievementRate(row.achievementRate), row.reportedAmount ?? ""]));
    const blob = new Blob([`\uFEFF${rows.map((row) => row.map(csvCell).join(",")).join("\n")}`], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob); const link = document.createElement("a");
    link.href = url; link.download = `${performance.plan.name}-${month}-活動戰績.csv`; link.click(); URL.revokeObjectURL(url);
  };
  if (!canView) return null;
  const totals = state.performance?.totals;
  return <Card title="活動戰績"><div className="space-y-4">{controls}<p className="text-sm font-bold text-[#A69C91]">活動銷售組數與試算金額，不納入正式成交或日報財務業績。</p><div className={`grid grid-cols-1 gap-3 ${sharedMonth ? "md:grid-cols-[1fr_auto]" : "md:grid-cols-[1fr_180px_auto]"}`}><select value={selected ? planId : ""} onChange={(event) => setPlanId(event.target.value)} className="rounded-xl border border-[#E8DDD0] bg-white px-3 py-2 text-sm"><option value="">選擇已發佈或已結案的活動方案</option>{published.map((plan) => <option key={plan.id} value={plan.id}>{plan.name}</option>)}</select>{!sharedMonth && <SmartMonthPicker value={month} onChange={setMonth} align="left" buttonClassName="w-full rounded-xl border border-[#E8DDD0] bg-white px-3 py-2 text-sm" />}<button type="button" disabled={!selected || state.status === "loading"} onClick={load} className="flex items-center justify-center gap-2 rounded-xl border border-[#E8DDD0] bg-white px-4 py-2 text-xs font-black text-[#7C7063] disabled:opacity-50"><RefreshCw size={15} />{state.status === "loading" ? "載入中…" : "查看戰績"}</button></div>{!published.length && <p className="text-sm font-bold text-[#A69C91]">此月份沒有可查看的活動方案。</p>}{state.status === "error" && <div className="flex items-center gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-sm font-bold text-rose-700"><AlertCircle size={16} />{state.error}</div>}{state.status === "success" && <><ActivityDataSource sources={state.performance?.dataSource}/><div className="grid grid-cols-2 gap-3 md:grid-cols-4"><div className="rounded-xl border border-[#EFE7DA] bg-[#FFFCF7] p-3"><p className="text-[11px] font-bold text-[#A69C91]">活動銷售組數</p><p className="mt-1 text-lg font-black text-[#4D4338]">{displayReportedQuantity(totals.reportedQuantity)}</p></div><div className="rounded-xl border border-[#EFE7DA] bg-[#FFFCF7] p-3"><p className="text-[11px] font-bold text-[#A69C91]">活動銷售金額（試算）</p><p className="mt-1 text-lg font-black text-[#4D4338]">{displayReportedAmount(totals.reportedAmount)}</p></div><div className="rounded-xl border border-[#EFE7DA] bg-[#FFFCF7] p-3"><p className="text-[11px] font-bold text-[#A69C91]">整體達成率</p><p className="mt-1 text-lg font-black text-[#4D4338]">{displayAchievementRate(totals.achievementRate)}</p></div><div className="rounded-xl border border-[#EFE7DA] bg-[#FFFCF7] p-3"><p className="text-[11px] font-bold text-[#A69C91]">已回報門市</p><p className="mt-1 text-lg font-black text-[#4D4338]">{totals.storesWithReportedQuantity}/{totals.applicableStoreCount}</p></div></div><div className="flex justify-end"><button type="button" onClick={exportCsv} className="flex items-center gap-2 rounded-xl border border-[#E8C77A] bg-[#FFF7DF] px-4 py-2 text-xs font-black text-[#5A4225]"><Download size={15} />匯出 CSV</button></div><div className="overflow-x-auto rounded-2xl border border-[#EFE7DA]"><table className="w-full min-w-[820px] text-left text-sm"><thead className="bg-[#FFFCF7]"><tr><th className="p-3">名次</th><th className="p-3">門市</th><th className="p-3">目標組數</th><th className="p-3">活動銷售組數</th><th className="p-3">達成率</th><th className="p-3">活動銷售金額（試算）</th></tr></thead><tbody className="divide-y divide-[#EFE7DA]">{sortPerformanceByRank(state.performance.stores).map((row) => <tr key={row.storeId}><td className="p-3 font-black text-[#B7863D]">{row.reportedQuantity > 0 && row.rank ? `第 ${row.rank} 名` : "—"}</td><td className="p-3 font-bold">{row.storeId}</td><td className="p-3">{Number(row.targetGroups).toLocaleString()}</td><td className="p-3">{displayReportedQuantity(row.reportedQuantity)}</td><td className="p-3">{displayAchievementRate(row.achievementRate)}</td><td className="p-3">{displayReportedAmount(row.reportedAmount)}</td></tr>)}</tbody></table></div></>}</div></Card>;
}
