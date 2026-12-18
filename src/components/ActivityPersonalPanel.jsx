import ActivityDataSource from './ActivityDataSource';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Card } from './SharedUI';

const field = 'min-w-0 w-full rounded-xl border border-stone-200 bg-white px-4 py-3 text-sm text-stone-700 outline-none focus:border-indigo-400 focus:ring-2 focus:ring-indigo-100';
const button = 'rounded-xl border border-stone-200 bg-white px-4 py-3 text-sm font-bold text-stone-600 transition hover:bg-stone-50 disabled:cursor-not-allowed disabled:opacity-50';
const metric = 'rounded-2xl border border-stone-100 bg-stone-50/70 px-4 py-4';
const display = (value, unit = '') => value == null ? '尚未回報' : `${value}${unit}`;

export default function ActivityPersonalPanel({ plans = [], userRole, canChangeTarget, manageActivityPersonalAction, embedded = false, controls = null, onDirtyChange }) {
  const epoch = useRef(0);
  const [planId, setPlanId] = useState('');
  const [storeId, setStoreId] = useState('');
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const [saving, setSaving] = useState(false);
  const [bulk, setBulk] = useState('');
  const [dirty, setDirty] = useState(false);
  const eligible = useMemo(() => plans.filter(p => p.status === 'published'), [plans]);
  const plan = eligible.find(p => p.id === planId);
  const stores = plan?.applicableStoreIds || [];
  const therapist = userRole === 'therapist';
  const autoPlan = useRef(false);
  useEffect(() => { if (!autoPlan.current && eligible.length === 1 && !planId) { autoPlan.current = true; setPlanId(eligible[0].id); } }, [eligible, planId]);
  useEffect(() => { epoch.current += 1; setData(null); setError(''); setNotice(''); setBusy(false); setDirty(false); setBulk(''); }, [planId, storeId, userRole]);
  useEffect(() => { if (!stores.includes(storeId)) setStoreId(stores.length === 1 ? stores[0] : ''); }, [planId, storeId, stores.join('|')]);
  useEffect(() => { onDirtyChange?.(dirty); }, [dirty, onDirtyChange]);
  useEffect(() => {
    if (!dirty) return undefined;
    const warn = e => { e.preventDefault(); e.returnValue = ''; };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);
  const confirmDiscard = () => !dirty || window.confirm('目標尚未儲存，切換後會失去這些修改。確定要繼續嗎？');
  const run = async (operation, extra = {}) => {
    const callEpoch = ++epoch.current; setBusy(true); setError(''); setNotice('');
    try {
      const result = await manageActivityPersonalAction({ operation, planId, storeId, ...extra });
      if (callEpoch !== epoch.current) return null;
      if (!result?.ok) throw Error('request_failed');
      if (operation !== 'write_targets') setData(result);
      return result;
    } catch (e) {
      if (callEpoch === epoch.current) setError(e?.code === 'revision_conflict' ? '資料已變更，請重新讀取。' : e?.code === 'store_scope_denied' ? '目前帳號無法修改此活動或門市的目標。' : '無法讀取或儲存，請確認活動、門市與權限。');
      return null;
    } finally { if (callEpoch === epoch.current) setBusy(false); }
  };
  const load = async () => {
    if (busy || saving || !confirmDiscard()) return;
    const result = await run(therapist ? 'read' : 'read_targets');
    if (result) setDirty(false);
  };
  const save = async () => {
    if (busy || saving || !data?.employees) return;
    const targets = [];
    for (const employee of data.employees) {
      if (employee.groups === '' || employee.groups === null) continue;
      const groups = Number(employee.groups);
      if (!Number.isSafeInteger(groups) || groups < 0) { setError('目標請輸入非負整數，未設定請留白。'); return; }
      targets.push({ accountId: employee.accountId, groups });
    }
    setSaving(true);
    try {
      const result = await run('write_targets', { expectedRevision: data.revision, targets });
      if (result) {
        setDirty(false);
        // The save response contains the freshly validated roster. Older
        // servers do not return it, so retain the existing reload fallback.
        const refreshed = Array.isArray(result.employees) ? result : await run('read_targets');
        if (refreshed === result) setData(result);
        if (refreshed) setNotice('管理師目標已儲存。');
        else setError('目標已儲存，但重新讀取失敗，請再讀取確認。');
      }
    } finally { setSaving(false); }
  };
  if (!therapist && !canChangeTarget) return null;
  const employees = data?.employees || [];
  const total = employees.reduce((sum, employee) => sum + (employee.groups === '' || employee.groups === null ? 0 : Number(employee.groups) || 0), 0);
  const self = data?.ranking?.find(row => row.isSelf);
  const rate = self?.achievementRate;
  const progress = rate == null ? 0 : Math.max(0, Math.min(100, rate * 100));
  const changeEmployee = (accountId, value) => {
    if (value !== '' && !/^\d+$/.test(value)) return;
    setDirty(true); setNotice('');
    setData(d => ({ ...d, employees: d.employees.map(e => e.accountId === accountId ? { ...e, groups: value } : e) }));
  };
  const content = <div className="space-y-5">{controls}
      <p className="text-sm leading-relaxed text-stone-500">{therapist ? '統計整場活動的個人回報；門市戰績以主管確認組數為準。' : '選擇活動及門市，設定管理師整場活動的個人目標；未設定請留白。'}</p>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto]">
        <select aria-label="選擇活動" disabled={busy || saving} value={planId} onChange={e => { if (confirmDiscard()) { setPlanId(e.target.value); setStoreId(''); } }} className={field}><option value="">選擇活動</option>{eligible.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}</select>
        <select aria-label="選擇門市" disabled={busy || saving} value={storeId} onChange={e => { if (confirmDiscard()) setStoreId(e.target.value); }} className={field}><option value="">選擇門市</option>{stores.map(s => <option key={s} value={s}>{s}</option>)}</select>
        <button type="button" disabled={!planId || !storeId || busy || saving} onClick={load} className={`${button} sm:col-span-2 lg:col-span-1`}>{busy ? '讀取中…' : therapist ? '查看個人戰績' : '讀取管理師目標'}</button>
      </div>
      {error && <p role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">{error}</p>}
      {notice && <p role="status" className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-700">{notice}</p>}
      {therapist && data?.ranking && <><ActivityDataSource sources={data.dataSource}/>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <div className={metric}><div className="text-xs font-bold text-stone-400">我的銷售組數</div><div className="mt-2 text-2xl font-bold text-indigo-600">{display(self?.reportedQuantity, ' 組')}</div></div>
          <div className={metric}><div className="text-xs font-bold text-stone-400">活動目標</div><div className="mt-2 text-2xl font-bold text-stone-700">{self?.target == null ? '未設定' : `${self.target} 組`}</div></div>
          <div className={metric}><div className="text-xs font-bold text-stone-400">目標達成率</div><div className="mt-2 text-2xl font-bold text-stone-700">{rate == null ? '—' : `${(rate * 100).toFixed(1)}%`}</div></div>
        </div>
        <div className="rounded-2xl border border-indigo-100 bg-indigo-50/50 p-4"><div className="mb-2 flex justify-between gap-3 text-sm font-bold text-indigo-700"><span>我的目標進度</span><span>{rate == null ? '—' : `${(rate * 100).toFixed(1)}%`}</span></div><div className="h-2 overflow-hidden rounded-full bg-indigo-100"><div className="h-full rounded-full bg-indigo-500" style={{ width: `${progress}%` }}/></div>{rate == null && <p className="mt-2 text-xs text-stone-500">{self?.reportedQuantity == null ? '尚未回報，暫無達成率。' : '目標未設定或為 0，暫無達成率。'}</p>}</div>
        <div><h3 className="text-base font-bold text-stone-700">同門市排行</h3><p className="mt-1 text-xs text-stone-400">依個人活動銷售組數排序</p></div>
        <div className="space-y-2">{data.ranking.map(row => <div key={row.accountId} className={`flex items-center gap-3 rounded-2xl border p-3 sm:px-4 ${row.isSelf ? 'border-indigo-100 bg-indigo-50' : 'border-stone-100 bg-stone-50/60'}`}><span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-sm font-bold ${row.reportedQuantity > 0 && row.rank === 1 ? 'bg-amber-100 text-amber-700' : row.reportedQuantity > 0 && row.rank === 2 ? 'bg-stone-200 text-stone-600' : row.reportedQuantity > 0 && row.rank === 3 ? 'bg-orange-100 text-orange-700' : 'bg-white text-stone-500'}`}>{row.reportedQuantity > 0 ? (row.rank ?? '—') : '—'}</span><span className="min-w-0 flex-1 truncate font-bold text-stone-700">{row.isSelf ? '我的戰績' : row.name} {row.isSelf && <span className="ml-1 rounded-full bg-indigo-200 px-2 py-1 text-xs text-indigo-700">我</span>}</span><span className={`shrink-0 text-sm font-bold ${row.isSelf ? 'text-indigo-600' : 'text-stone-600'}`}>{display(row.reportedQuantity, ' 組')}</span></div>)}</div>
      </>}
      {!therapist && data?.employees && <>
        <div className="grid grid-cols-2 gap-3"><div className={metric}><div className="text-xs font-bold text-stone-400">門市目標</div><div className="mt-2 text-xl font-bold text-stone-700">{data.storeTarget == null ? '未設定' : `${data.storeTarget} 組`}</div></div><div className={metric}><div className="text-xs font-bold text-stone-400">個人目標合計</div><div className="mt-2 text-xl font-bold text-indigo-600">{total} 組</div></div></div>
        {data.storeTarget != null && total !== data.storeTarget && <p className="text-sm text-stone-500">{total > data.storeTarget ? `個人目標合計比門市目標多 ${total - data.storeTarget} 組。` : `個人目標合計比門市目標少 ${data.storeTarget - total} 組。`}</p>}
        <div className="rounded-2xl border border-stone-100 bg-stone-50/60 p-4"><div className="mb-3 text-sm font-bold text-stone-700">快速設定相同目標</div><div className="flex flex-wrap gap-2"><input aria-label="全部填入相同目標" disabled={busy || saving} inputMode="numeric" value={bulk} onChange={e => setBulk(e.target.value)} className={`${field} max-w-48`} placeholder="輸入組數"/><button type="button" disabled={busy || saving} onClick={() => { if (!/^\d+$/.test(bulk)) { setError('請輸入非負整數後再全部填入。'); return; } setError(''); setNotice(''); setDirty(true); setData(d => ({ ...d, employees: d.employees.map(e => ({ ...e, groups: bulk })) })); }} className={button}>全部填入</button></div></div>
        <div className="space-y-2">{employees.length === 0 && <p className="text-sm text-stone-500">此門市目前沒有可設定的管理師。</p>}{employees.map(employee => <label key={employee.accountId} className="flex items-center gap-3 rounded-2xl border border-stone-100 bg-white p-3 sm:px-4"><span className="min-w-0 flex-1 font-bold text-stone-700">{employee.name}</span><input aria-label={`${employee.name}活動目標`} disabled={busy || saving} inputMode="numeric" value={employee.groups ?? ''} onChange={e => changeEmployee(employee.accountId, e.target.value)} className="w-24 rounded-xl border border-stone-200 px-3 py-2 text-right outline-none focus:border-indigo-400 sm:w-28" placeholder="未設定"/><span className="text-sm text-stone-400">組</span></label>)}</div>
        <div className="flex flex-wrap items-center justify-end gap-3">{dirty && <span className="text-sm text-amber-700">尚有未儲存的修改</span>}<button type="button" disabled={busy || saving} onClick={save} className="rounded-xl border border-amber-400 bg-amber-50 px-5 py-3 text-sm font-bold text-amber-900 hover:bg-amber-100 disabled:opacity-50">儲存管理師目標</button></div>
      </>}
    </div>;
  return embedded ? content : <Card title={therapist ? '管理師活動戰績' : '設定管理師活動目標'}>{content}</Card>;
}
