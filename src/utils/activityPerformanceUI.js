export const activityPerformanceContextKey = ({ brandId = "", planId = "", planRevision = "", month = "" } = {}) => (
  [brandId, planId, planRevision, month].map((value) => String(value ?? "").trim().toLowerCase()).join("|")
);

export const monthRange = (month = "") => {
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) return null;
  const [year, value] = month.split("-").map(Number);
  const end = new Date(Date.UTC(year, value, 0)).getUTCDate();
  return { startDate: `${month}-01`, endDate: `${month}-${String(end).padStart(2, "0")}` };
};

export const activityOverlapsMonth = (plan, month) => {
  const range = monthRange(month);
  const start = String(plan?.startDate || "");
  const end = String(plan?.endDate || "");
  return Boolean(range && /^\d{4}-\d{2}-\d{2}$/.test(start) && /^\d{4}-\d{2}-\d{2}$/.test(end) && start <= end && start <= range.endDate && end >= range.startDate);
};

export const buildPerformanceRequest = ({ plan, brandId, month }) => {
  const range = monthRange(month);
  if (!range || !plan?.id || !["published", "closed"].includes(plan?.status) || String(plan.brandId || "").toLowerCase() !== String(brandId || "").toLowerCase()) return null;
  const startDate = String(plan.startDate || "");
  const endDate = String(plan.endDate || "");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(startDate) || !/^\d{4}-\d{2}-\d{2}$/.test(endDate)) return null;
  const boundedStartDate = startDate > range.startDate ? startDate : range.startDate;
  const boundedEndDate = endDate < range.endDate ? endDate : range.endDate;
  if (boundedStartDate > boundedEndDate) return null;
  return { action: "read_plan_performance", planId: plan.id, startDate: boundedStartDate, endDate: boundedEndDate };
};

export const displayReportedQuantity = (value) => value === null || value === undefined ? "尚未回報" : Number(value).toLocaleString();

export const displayReportedAmount = (value) => value === null || value === undefined ? "—" : `$${Number(value).toLocaleString()}`;

export const displayAchievementRate = (value) => value === null || value === undefined ? "—" : `${(Number(value) * 100).toFixed(1)}%`;

export const activityPerformanceErrorMessage = (error) => {
  const code = String(error?.code || error?.result?.code || "");
  if (["action_permission_denied", "auth_required", "identity_invalid", "trusted_device_required", "store_scope_unavailable"].includes(code)) return "目前帳號未開放活動戰績查看權限。";
  if (["plan_missing", "plan_not_published", "performance_range_ineligible"].includes(code)) return "目前方案無法查看此期間的活動戰績。";
  return "活動戰績讀取失敗，請稍後再試。";
};

// Keep tied ranks together and place unreported stores after ranked results.
export const sortPerformanceByRank = (rows = []) => [...rows].sort((a, b) => {
  const left = a.rank == null ? Infinity : Number(a.rank);
  const right = b.rank == null ? Infinity : Number(b.rank);
  return left - right || 0;
});
