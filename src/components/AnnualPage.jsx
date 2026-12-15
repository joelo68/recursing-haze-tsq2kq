import React, { useContext, useEffect, useState } from 'react';
import { AppContext } from '../AppContext';
import AnnualView from './AnnualView';
import TherapistAnnualPanel from './TherapistAnnualPanel';

export default function AnnualPage() {
  const { userRole, selectedYear, readTherapistAnnual, currentBrand, currentUser, therapists, managers } = useContext(AppContext);
  const [tab, setTab] = useState(userRole === 'therapist' ? 'person' : 'store');
  const [state, setState] = useState({ loading:true, error:'', rows:[] });
  const [retry, setRetry] = useState(0);
  const personView = userRole === 'therapist' || tab === 'person';
  useEffect(() => {
    if (!personView) return undefined;
    let active = true;
    Promise.resolve().then(() => { if(active) setState({loading:true,error:'',rows:[]}); return readTherapistAnnual(selectedYear); }).then(rows => { if(active) setState({loading:false,error:'',rows}); }).catch(() => { if(active) setState({loading:false,error:'failed',rows:[]}); });
    return () => { active = false; };
  }, [personView, selectedYear, readTherapistAnnual, currentUser?.id, currentBrand, retry]);
  return <div className="space-y-4">
    {userRole !== 'therapist' && <div className="inline-flex gap-0.5 p-1 rounded-xl bg-stone-100 w-fit" aria-label="年度分析類型">{[['store','門市分析'],['person','管理師分析']].map(([id,label]) => <button key={id} onClick={() => setTab(id)} aria-pressed={tab === id} className={`rounded-lg px-3 py-1.5 text-sm font-semibold ${tab===id ? 'bg-white text-amber-700 shadow-sm' : 'text-stone-500'}`}>{label}</button>)}</div>}
    {personView ? <TherapistAnnualPanel rows={state.rows} loading={state.loading} error={state.error} roleId={userRole} year={selectedYear} therapists={therapists} managers={managers} onRetry={() => setRetry(v=>v+1)} /> : <AnnualView />}
  </div>;
}
