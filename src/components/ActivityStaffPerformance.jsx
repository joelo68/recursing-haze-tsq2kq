import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Card } from './SharedUI';

export default function ActivityStaffPerformance({ plans = [], manageActivityPersonalAction, controls = null }) {
  const [planId, setPlanId] = useState('');
  const [storeId, setStoreId] = useState('');
  const [results, setResults] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const epoch = useRef(0);
  const eligible = useMemo(() => plans.filter(p => ['published', 'closed'].includes(p.status)), [plans]);
  const autoPlan = useRef(false);
  useEffect(() => { if (!autoPlan.current && eligible.length === 1 && !planId) { autoPlan.current = true; setPlanId(eligible[0].id); } }, [eligible, planId]);
  const selectedPlan = eligible.find(p => p.id === planId);
  const stores = [...new Set([...(selectedPlan?.applicableStoreIds || []), ...(selectedPlan?.participationPeriods || []).map(period => period.storeId).filter(Boolean)])];
  useEffect(() => { epoch.current++; setResults(null); setError(''); setBusy(false); }, [planId, storeId]);
  const load = async () => {
    const current = ++epoch.current;
    setBusy(true); setError(''); setResults(null);
    try {
      const requested = storeId ? [storeId] : stores;
      if (!requested.length) throw Error('empty');
      const result = await manageActivityPersonalAction({ operation: 'read_many', planId, storeIds: requested });
      if (current !== epoch.current) return;
      const responses = result?.results;
      if (!result?.ok || !Array.isArray(responses) || responses.length !== requested.length || responses.some((r, i) => r.storeId !== requested[i] || !Array.isArray(r.ranking))) throw Error('invalid');
      setResults(responses.flatMap((r, i) => r.ranking.map(person => ({ ...person, storeId: requested[i] }))));
    } catch { if (current === epoch.current) setError('無法讀取人員戰績，請確認活動及門市權限後重試。'); }
    finally { if (current === epoch.current) setBusy(false); }
  };
  const rows = useMemo(() => (results || []).slice().sort((a, b) => (b.reportedQuantity ?? -1) - (a.reportedQuantity ?? -1) || a.name.localeCompare(b.name, 'zh-Hant')), [results]);
  let rank = 0, previous;
  return <Card title="活動戰績"><div className="space-y-5">{controls}
    <p className="text-sm leading-relaxed text-stone-500">人員戰績依管理師個人回報統計；門市戰績以主管確認組數為準。</p>
    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto]">
      <select aria-label="人員戰績活動" className="min-w-0 rounded-xl border border-stone-200 bg-white px-4 py-3 text-sm" value={planId} onChange={e => {setPlanId(e.target.value);setStoreId('');}}><option value="">選擇活動</option>{eligible.map(p=><option key={p.id} value={p.id}>{p.name}</option>)}</select>
      <select aria-label="人員戰績門市" className="min-w-0 rounded-xl border border-stone-200 bg-white px-4 py-3 text-sm" value={storeId} onChange={e=>setStoreId(e.target.value)}><option value="">所有授權門市</option>{stores.map(s=><option key={s} value={s}>{s}</option>)}</select>
      <button type="button" className="rounded-xl border border-stone-200 px-4 py-3 text-sm font-bold text-stone-600 disabled:opacity-50 sm:col-span-2 lg:col-span-1" disabled={!planId || !stores.length || busy} onClick={load}>{busy ? '讀取中…' : '查看人員戰績'}</button>
    </div>
    {error && <p role="alert" className="rounded-xl bg-rose-50 p-3 text-sm text-rose-700">{error}</p>}
    {results && <><div><h3 className="font-bold text-stone-700">管理師活動排行</h3><p className="mt-1 text-xs text-stone-400">整場活動的個人回報，依銷售組數排序</p></div>
      {!rows.length && <p className="rounded-xl bg-stone-50 p-4 text-sm text-stone-500">目前沒有可顯示的管理師資料。</p>}
      <div className="space-y-2">{rows.map((row,index)=>{ if (row.reportedQuantity !== null && row.reportedQuantity !== previous) rank = index + 1; previous = row.reportedQuantity; return <div key={`${row.storeId}:${row.accountId}`} className="flex flex-wrap items-center gap-3 rounded-2xl border border-stone-100 bg-stone-50/60 p-3 sm:px-4"><span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-white text-sm font-bold text-stone-600">{row.reportedQuantity == null ? '—' : rank}</span><div className="min-w-0 flex-1"><div className="font-bold text-stone-700">{row.name}</div><div className="text-xs text-stone-400">{row.storeId}</div></div><div className="text-right text-sm"><div className="font-bold text-indigo-600">{row.reportedQuantity == null ? '尚未回報' : `${row.reportedQuantity} 組`}</div><div className="text-xs text-stone-500">目標 {row.target == null ? '未設定' : `${row.target} 組`} · 達成率 {row.achievementRate == null ? '—' : `${(row.achievementRate*100).toFixed(1)}%`}</div></div></div>;})}</div>
    </>}
  </div></Card>;
}
