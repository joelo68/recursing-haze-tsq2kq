import React, { useEffect, useRef, useState } from 'react';
import { ArrowRight, Sparkles } from 'lucide-react';
import { doc, getDocFromServer, getDocsFromServer, query, where } from 'firebase/firestore';
import { getDailyAuditPolicy } from '../utils/dailyAuditPolicy.js';
import { getLifecycleEligibleStoreEntries, normalizeLifecycleMaster, normalizeStoreLifecycleCore } from '../utils/storeLifecycle.js';
import { buildDailyAuditMatrix } from '../utils/dailyAuditMatrix.js';
import { collectLoginReportReminder } from '../utils/loginReportReminder.js';

const normalize = value => String(value || '').toLowerCase().replace(/[　\s\-_/()（）.]/g, '').trim();
const chinese = value => (String(value || '').match(/[\u4e00-\u9fa5]+/g) || []).join('');
const match = (value, therapist) => {
  if (!value || !therapist) return false;
  const source = normalize(value), candidates = [therapist.id, therapist.uid, therapist.therapistId, therapist.employeeId, therapist.name, therapist.therapistName, therapist.displayName].map(normalize).filter(Boolean);
  if (candidates.some(c => source === c || source.includes(c) || (c.length >= 2 && c.includes(source)))) return true;
  const text = chinese(value);
  return text.length >= 2 && [therapist.name, therapist.therapistName, therapist.displayName].map(chinese).filter(x => x.length >= 2).some(x => text === x || text.includes(x) || x.includes(text));
};
const dateString = value => {
  if (!value) return '';
  if (typeof value?.toDate === 'function') return dateString(value.toDate());
  if (value instanceof Date) return `${value.getFullYear()}-${String(value.getMonth()+1).padStart(2,'0')}-${String(value.getDate()).padStart(2,'0')}`;
  const m = String(value).match(/(\d{4})[-/](\d{1,2})[-/](\d{1,2})/);
  return m ? `${m[1]}-${m[2].padStart(2,'0')}-${m[3].padStart(2,'0')}` : String(value);
};
const storeOf = t => normalizeStoreLifecycleCore(t.storeName || t.store || t.homeStore || t.branch || t.branchName || t.primaryStore || t.currentStore || '');
const display = t => t.name || t.therapistName || t.displayName || String(t.id || '未命名');
const fmt = date => `${Number(date.slice(5,7))}/${Number(date.slice(8,10))}`;

export default function LoginReportReminder({ enabled, role, user, brandId, getCollectionPath, accessibleStores, exclusionsReady, exclusions, therapists, activeView, onPersonalStatusChange, onGo }) {
  const [rows, setRows] = useState([]);
  const [error, setError] = useState(false);
  const dismissedKey = useRef('');
  const storesKey = JSON.stringify(accessibleStores || []);
  const exclusionKey = JSON.stringify(exclusions || []);
  const therapist = role === 'therapist' ? (therapists || []).find(t => String(t.id || t.therapistId) === String(user?.id || user?.accountId)) : null;
  const therapistKey = JSON.stringify(therapist || null);
  const sessionKey = `${brandId}:${role}:${user?.id || user?.accountId || ''}`;
  useEffect(() => {
    let cancelled = false;
    setRows([]); setError(false);
    if (!enabled) dismissedKey.current = '';
    if (role === 'therapist' && activeView !== 'dashboard') return () => { cancelled = true; };
    if (!enabled || !['manager','store','therapist'].includes(role) || !user || !brandId || !exclusionsReady) return () => { cancelled = true; };
    const stores = JSON.parse(storesKey), excluded = JSON.parse(exclusionKey), person = JSON.parse(therapistKey);
    if (role === 'therapist' && !person) return () => { cancelled = true; };
    if (role !== 'therapist' && stores.length === 0) return () => { cancelled = true; };
    const load = async () => {
      const policy = getDailyAuditPolicy(), ym = policy.todayYearMonth, year = ym.slice(0,4), month = ym.slice(5,7);
      if (role === 'therapist') onPersonalStatusChange?.({ sessionKey, yearMonth: ym, status: 'loading' });
      if (policy.reportingDate < `${ym}-01`) { if (!cancelled && role === 'therapist') onPersonalStatusChange?.({ sessionKey, yearMonth: ym, status: 'complete' }); return; }
      const lifecyclePromise = getDocFromServer(doc(getCollectionPath('store_lifecycle'), 'master'));
      const reportsName = role === 'therapist' ? 'therapist_daily_reports' : 'daily_reports';
      const reportsPromise = getDocsFromServer(query(getCollectionPath(reportsName), where('date','>=',`${ym}-01`), where('date','<=',`${ym}-31`)));
      const schedulePromise = role === 'therapist' ? getDocsFromServer(query(getCollectionPath('therapist_schedules'), where('year','==',year))) : Promise.resolve(null);
      const [lifecycleSnap, reportsSnap, scheduleSnap] = await Promise.all([lifecyclePromise,reportsPromise,schedulePromise]);
      if (!lifecycleSnap.exists()) throw Error('lifecycle unavailable');
      const master = normalizeLifecycleMaster(lifecycleSnap.data(), brandId);
      if (master.datasetStatus !== 'READY' || master.brandId !== brandId) throw Error('lifecycle not ready');
      const entries = getLifecycleEligibleStoreEntries(master, ym, {brandId,requireReady:true});
      const allowed = new Set(stores.map(normalizeStoreLifecycleCore));
      const excludedSet = new Set(excluded.map(normalizeStoreLifecycleCore));
      const activeStoresForCalendar = entries.filter(e => {
        const core = normalizeStoreLifecycleCore(e.storeKey || e.coreStoreName || e.canonicalStoreName);
        return core && !excludedSet.has(core) && (role === 'therapist' || allowed.has(core));
      }).map(e => ({id:normalizeStoreLifecycleCore(e.storeKey || e.coreStoreName || e.canonicalStoreName),lifecycleEntry:e}));
      const prefix = brandId === 'anniu' ? '安妞' : brandId === 'yibo' ? '伊啵' : 'CYJ';
      const reports = reportsSnap.docs.map(d => ({id:d.id,...d.data()}));
      const schedules = {}; scheduleSnap?.docs.forEach(d => {schedules[d.id] = d.data();});
      const start = new Date(Number(year), Number(month) - 1, 1), end = new Date(Number(year), Number(month), 0, 23, 59, 59);
      const validPerson = person && (!person.onboardDate || new Date(person.onboardDate) <= end) && (!person.resignDate || new Date(person.resignDate) >= start) && (person.resignDate || (person.status !== 'resigned' && person.isActive !== false)) && (!storeOf(person) || activeStoresForCalendar.length === 0 || activeStoresForCalendar.some(s => s.id === storeOf(person)));
      const matrix = buildDailyAuditMatrix({selectedYear:year,selectedMonth:month,rawData:role === 'therapist' ? [] : reports,activeStoresForCalendar,validTherapistsForMonth:validPerson ? [person] : [],therapistSchedules:schedules,therapistReports:role === 'therapist' ? reports : [],isTherapistMatch:match,brandPrefix:prefix,cleanStoreName:normalizeStoreLifecycleCore,getTherapistDisplayName:display,getTherapistStore:storeOf,safeGetDateStr:dateString,reportingCutoffDate:policy.reportingDate});
      const label = person ? `${display(person)}${storeOf(person) ? ` (${storeOf(person)}店)` : ''}` : '';
      if (!cancelled) {
        const nextRows = collectLoginReportReminder({role,matrix,accessibleStores:stores,therapistLabel:label});
        if (role === 'therapist') onPersonalStatusChange?.({ sessionKey, yearMonth: ym, status: nextRows.length ? 'incomplete' : 'complete' });
        if (dismissedKey.current !== sessionKey) setRows(nextRows);
      }
    };
    load().catch(e => {console.error('登入提醒讀取失敗',e);if (!cancelled) { setError(true); if (role === 'therapist') onPersonalStatusChange?.({ sessionKey, yearMonth: getDailyAuditPolicy().todayYearMonth, status: 'error' }); }});
    return () => {cancelled = true;};
  }, [enabled,role,sessionKey,brandId,getCollectionPath,storesKey,exclusionKey,therapistKey,exclusionsReady,activeView,onPersonalStatusChange]);
  if (!rows.length || error) return null;
  return (
    <div className="fixed inset-0 z-[1200] flex items-center justify-center bg-stone-900/35 px-5 py-6 backdrop-blur-[2px]" role="dialog" aria-modal="true" aria-labelledby="unreported-reminder-title">
      <div className="w-full max-w-sm overflow-hidden rounded-[1.5rem] border border-[#eee5d9] bg-[#fffdfa] shadow-[0_18px_60px_rgba(77,57,37,0.18)]">
        <div className="px-6 pb-6 pt-6 sm:px-7 sm:pb-7 sm:pt-7">
          <div className="flex items-start gap-3.5">
            <span aria-hidden="true" className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-[#fbf1df] text-[#bd8a49]"><Sparkles size={19} strokeWidth={1.7} /></span>
            <div className="min-w-0 pt-0.5">
              <h2 id="unreported-reminder-title" className="text-base font-bold tracking-wide text-stone-800">業績回報提醒</h2>
              <p className="mt-1 text-xs leading-5 text-stone-500">還有幾天的業績待您回報</p>
            </div>
          </div>
          <div className="mt-5 max-h-[48vh] space-y-2.5 overflow-y-auto pr-0.5">
            {rows.map(row => (
              <div key={row.name} className="rounded-2xl border border-[#f1e8da] bg-[#fcf8f1] px-4 py-3">
                <p className="text-xs font-semibold text-stone-500">{role === 'therapist' ? '您的待回報日期' : `${row.name}店 · 待回報日期`}</p>
                <p className="mt-1.5 text-sm font-semibold leading-6 text-stone-700">{row.dates.map(fmt).join('、')}</p>
              </div>
            ))}
          </div>
          <p className="mt-4 text-xs leading-5 text-stone-500">完成回報後，資料就會更新。感謝您的用心。</p>
          <button type="button" className="mt-5 flex w-full items-center justify-center gap-2 rounded-xl bg-[#c49355] px-4 py-3 text-sm font-bold text-white shadow-sm transition-colors hover:bg-[#ac7c43] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#a87638]" onClick={() => {dismissedKey.current = sessionKey;setRows([]);onGo();}}>報業績 GO <ArrowRight aria-hidden="true" size={16} strokeWidth={2} /></button>
        </div>
      </div>
    </div>
  );
}
