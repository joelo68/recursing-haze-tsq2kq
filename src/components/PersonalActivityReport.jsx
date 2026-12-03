import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AppContext } from "../AppContext";
import { activityQuantityAmount, applyActivityQuantitySave, buildActivityQuantitySaveRequest, makeActivityQuantityContextKey, mergeActivityQuantityContext, normalizeActivityQuantityInput } from "../utils/activityQuantityUI";

export default function PersonalActivityReport({ storeId, operationalDate }) {
  const { currentBrand, isOnline, manageActivityQuantityAction, showToast } = React.useContext(AppContext);
  const brandId = typeof currentBrand === "string" ? currentBrand : currentBrand?.id;
  const context = useMemo(() => ({ brandId, storeId, operationalDate }), [brandId, storeId, operationalDate]);
  const key = makeActivityQuantityContextKey(context);
  const epoch = useRef(0);
  const [data, setData] = useState({ key: "", rows: {} });
  const [state, setState] = useState("idle");
  const [error, setError] = useState("");
  const load = useCallback(async ({ replaceDrafts = false } = {}) => {
    const run = ++epoch.current;
    if (!brandId || !storeId || !operationalDate) { setData({ key, rows: {} }); setState("idle"); return; }
    if (!isOnline) { setState("error"); setError("目前離線，無法讀取個人活動回報。"); return; }
    setState("loading"); setError("");
    try {
      const result = await manageActivityQuantityAction({ action: "read_personal_quantity_context", storeId, operationalDate });
      if (run !== epoch.current) return;
      if (result?.ok !== true || !Array.isArray(result.activities)) throw new Error("invalid_response");
      setData((previous) => ({ key, rows: mergeActivityQuantityContext(result.activities, previous.key === key ? previous.rows : {}, { replaceDrafts }) }));
      setState("ready");
    } catch (cause) { if (run === epoch.current) { setState("error"); setError(cause?.code === "trusted_device_required" ? "裝置或登入驗證未通過，請確認裝置已受信任；必要時重新登入後再重試。" : "無法讀取個人活動回報，請確認門市與權限後重試。"); } }
  }, [brandId, storeId, operationalDate, key, isOnline, manageActivityQuantityAction]);
  useEffect(() => { load(); return () => { epoch.current += 1; }; }, [load]);
  const rows = data.key === key ? data.rows : {};
  const update = (id, value) => { const normalized = normalizeActivityQuantityInput(value); if (normalized === null) return; setData((previous) => previous.key !== key ? previous : ({ ...previous, rows: { ...previous.rows, [id]: { ...previous.rows[id], draft: normalized, dirty: true, saveState: previous.rows[id].saveState === "saving" ? "saving" : "idle", saveError: "" } } })); };
  const saveAll = async () => {
    const targets = Object.values(rows).filter((row) => row.dirty && row.draft !== "" && row.saveState !== "saving");
    let savedCount = 0;
    for (const row of targets) {
      const prepared = buildActivityQuantitySaveRequest({ row, context, personal: true });
      if (!prepared) continue;
      setData((previous) => previous.key !== key ? previous : ({ ...previous, rows: { ...previous.rows, [row.activityPlanId]: { ...previous.rows[row.activityPlanId], saveState: "saving", requestId: prepared.requestId } } }));
      try {
        const result = await manageActivityQuantityAction(prepared.request);
        if (!result?.quantity || result.quantity.planId !== row.activityPlanId || !Number.isInteger(result.quantity.revision)) throw new Error("invalid_response");
        setData((previous) => previous.key !== key ? previous : ({ ...previous, rows: { ...previous.rows, [row.activityPlanId]: applyActivityQuantitySave(previous.rows[row.activityPlanId], result.quantity, row.draft) } }));
        savedCount += 1;
      } catch (cause) { setData((previous) => previous.key !== key ? previous : ({ ...previous, rows: { ...previous.rows, [row.activityPlanId]: { ...previous.rows[row.activityPlanId], saveState: "error", saveError: cause?.code === "revision_conflict" ? "資料已變更，請重新讀取。" : "儲存失敗，請稍後重試。" } } })); }
    }
    showToast(savedCount === targets.length ? "個人活動組數已儲存" : `已儲存 ${savedCount}/${targets.length} 筆，請檢查未完成項目。`, savedCount === targets.length ? "success" : "error");
  };
  return <section className="border-t border-indigo-100 pt-6 space-y-4"><div><h4 className="text-sm font-black text-indigo-700">個人活動銷售回報</h4><p className="text-xs text-stone-500 mt-1">填寫自己銷售的活動組數，供主管核對；門市戰績以主管確認的總組數為準，不會自動加入個人業績。</p></div>
    {!storeId ? <p>尚未確認所屬門市，無法讀取活動。</p> : state === "loading" ? <p>讀取活動中…</p> : state === "error" ? <p role="alert">{error} <button type="button" onClick={() => load()}>重試</button></p> : state === "ready" && !Object.keys(rows).length ? <p>當日沒有適用的活動。</p> : Object.values(rows).map((row) => <div key={row.activityPlanId} className="rounded-xl border border-indigo-100 bg-indigo-50/40 p-4"><p className="font-bold">{row.activityName}</p><label className="text-sm">我的當日銷售組數<input aria-label={`${row.activityName}我的當日銷售組數`} value={row.draft} disabled={row.saveState === "saving"} onChange={(event) => update(row.activityPlanId, event.target.value)} inputMode="numeric" placeholder="留白＝未回報；0＝無銷售" className="mt-1 w-full rounded-lg border p-2" /></label><p className="text-xs">換算金額：{activityQuantityAmount(row.draft, row.fixedPrice) === null ? "—" : `$${activityQuantityAmount(row.draft, row.fixedPrice).toLocaleString()}`}</p>{row.saveState === "saved" && <p>已儲存個人活動回報。</p>}{row.saveState === "error" && <p role="alert">{row.saveError}</p>}</div>)}
    {state === "ready" && Object.keys(rows).length > 0 && <div className="flex gap-2 justify-end"><button type="button" disabled={Object.values(rows).some((row) => row.saveState === "saving")} onClick={() => { if (Object.values(rows).some((row) => row.dirty) && !window.confirm("重新讀取會清除尚未儲存的個人活動組數，確定繼續嗎？")) return; load({ replaceDrafts: true }); }}>重新讀取</button><button type="button" onClick={saveAll} disabled={Object.values(rows).some((row) => row.saveState === "saving") || !Object.values(rows).some((row) => row.dirty && row.draft !== "")} className="rounded-xl bg-indigo-600 px-4 py-2 text-white disabled:opacity-50">儲存個人活動組數</button></div>}
  </section>;
}
