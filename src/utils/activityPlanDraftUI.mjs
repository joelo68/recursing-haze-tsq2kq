// Client-side UX validation only. The brand-scoped Activity Plan Authority
// remains the sole eligibility, identity, permission and write authority.
export const taipeiToday = (now = new Date()) => {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "Asia/Taipei", year: "numeric", month: "2-digit", day: "2-digit",
  }).formatToParts(now);
  const values = Object.fromEntries(parts.map(({ type, value }) => [type, value]));
  return `${values.year}-${values.month}-${values.day}`;
};

export const formatActivityUpdatedAt = (value) => {
  if (typeof value !== "string" || !/(?:Z|[+-]\d{2}:\d{2})$/i.test(value)) return "—";
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return "—";
  const parts = new Intl.DateTimeFormat("zh-TW", {
    timeZone: "Asia/Taipei", year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", hourCycle: "h23",
  }).formatToParts(date);
  const item = Object.fromEntries(parts.map(({ type, value: part }) => [type, part]));
  return `${item.year}年${item.month}月${item.day}日 ${item.hour}:${item.minute}`;
};

export const activityPlanActionLabel = (status, actions) => {
  const granted = actions instanceof Set ? actions : new Set(actions || []);
  if (status === "closed" && ["edit", "approveCloseRevision"].some((key) => granted.has(key))) return "結案修訂";
  if (status === "draft" && ["edit", "publish"].some((key) => granted.has(key))) return "修正活動";
  if (status === "published" && ["edit", "changeTarget", "changeStores", "extend", "terminate"].some((key) => granted.has(key))) return "修正活動";
  return "查看活動";
};

export const emptyActivityDraft = () => {
  const date = taipeiToday();
  return {
    name: "", startDate: date, endDate: date,
    fixedUnitPrice: "", applicableStoreIds: [], targetGroupsByStoreId: {},
  };
};

export const isActivityDate = (value) => {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
};

export const activityDisplayStatus = (plan, today = taipeiToday()) => {
  if (plan?.status === "draft") return "草稿";
  if (plan?.status === "archived") return "已封存";
  if (plan?.status === "closed") return "已結案";
  if (plan?.status !== "published") return "狀態待確認";
  if (!isActivityDate(plan.startDate) || !isActivityDate(plan.endDate) || plan.startDate > plan.endDate || !isActivityDate(today)) return "日期待確認";
  if (today < plan.startDate) return "尚未開始";
  if (today > plan.endDate) return "已結束";
  return "進行中";
};

export const changeActivityStartDate = (draft, startDate) => ({
  ...draft,
  startDate,
  endDate: draft.endDate && draft.endDate >= startDate ? draft.endDate : startDate,
});

export const normalizeActivityDraftForSubmit = (draft, eligibleStoreIds) => {
  const fail = (message) => { throw new Error(message); };
  const name = String(draft?.name ?? "").trim();
  const startDate = draft?.startDate;
  const endDate = draft?.endDate;

  if (!name || name.length > 120) fail("請填寫活動名稱（最多 120 字）。");
  if (!isActivityDate(startDate) || !isActivityDate(endDate) || endDate < startDate) {
    fail("活動開始或結束日期無效，請重新選擇。");
  }

  const priceRaw = draft?.fixedUnitPrice;
  if (priceRaw === "" || priceRaw === null || priceRaw === undefined ||
      !Number.isFinite(Number(priceRaw)) || Number(priceRaw) < 0) {
    fail("請設定有效的統一固定售價；0 是有效數值，但空白不可當成 0。");
  }

  if (!Array.isArray(eligibleStoreIds)) fail("適用門市資格尚未由後端確認。");
  const eligible = new Set(eligibleStoreIds);
  const selected = Array.isArray(draft?.applicableStoreIds)
    ? [...new Set(draft.applicableStoreIds)].sort()
    : [];
  if (!selected.length) fail("請至少選擇一間適用門市。");
  if (selected.some((id) => !eligible.has(id))) {
    fail("部分已選門市不符合目前日期的資格，請重新確認適用門市。");
  }

  const rawTargets = draft?.targetGroupsByStoreId || {};
  const targetGroupsByStoreId = {};
  for (const id of selected) {
    const value = rawTargets[id];
    if (value === "" || value === null || value === undefined ||
        !Number.isInteger(Number(value)) || Number(value) < 0) {
      fail(`「${id}」請設定非負整數銷售組數目標（0 有效，空白不可視為 0）。`);
    }
    targetGroupsByStoreId[id] = Number(value);
  }

  return {
    name, startDate, endDate,
    fixedUnitPrice: Number(priceRaw),
    applicableStoreIds: selected,
    targetGroupsByStoreId,
  };
};

export const activityPlanErrorMessage = (error) => {
  const code = String(error?.code || error?.result?.code || "");
  if (code === "revision_conflict") return "活動已被其他管理者更新，請重新載入後再編輯。";
  if (["action_permission_denied", "identity_invalid", "trusted_device_required", "auth_required"].includes(code)) {
    return "活動權限、登入身份或信任裝置驗證未通過。";
  }
  if (["store_scope_denied", "store_scope_unavailable", "target_store_invalid"].includes(code)) {
    return error?.result?.message || "無法確認活動的門市範圍，請檢查日期、門市設定及帳號權限。";
  }
  const description = String(error?.message || "");
  if (error instanceof TypeError || /failed to fetch|networkerror|load failed/i.test(description)) {
    return "無法連線活動方案服務，請檢查網路連線後重試。";
  }
  return error?.result?.message || description || "活動操作失敗，請稍後重試。";
};
