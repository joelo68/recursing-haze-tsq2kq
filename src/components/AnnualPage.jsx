import React, { useContext, useEffect, useState } from 'react';
import { AppContext } from '../AppContext';
import AnnualView from './AnnualView';
import TherapistAnnualPanel from './TherapistAnnualPanel';

export default function AnnualPage() {
  const { userRole, selectedYear, readTherapistAnnual, readTherapistRanking, currentBrand, currentUser, therapists, managers, manageAnnualRewardThresholds, canManageDeviceSecurity, manageApplicationAccountAction } = useContext(AppContext);
  const [tab, setTab] = useState(userRole === 'therapist' ? 'person' : 'store');
  const [state, setState] = useState({ loading:true, error:'', rows:[] });
  const [retry, setRetry] = useState(0);
  const [reward, setReward] = useState({loading:true,error:false,amounts:null});
  const [rewardRefresh, setRewardRefresh] = useState(0);
  const personView = userRole === 'therapist' || tab === 'person';
  useEffect(() => {
    if (!personView) return undefined;
    let active = true;
    Promise.resolve().then(() => { if(active) setState({loading:true,error:'',rows:[]}); return readTherapistAnnual(selectedYear); }).then(result => { if(active) setState({loading:false,error:'',rows:Array.isArray(result)?result:result.rows,monthStatuses:Array.isArray(result)?null:result.monthStatuses}); }).catch(() => { if(active) setState({loading:false,error:'failed',rows:[]}); });
    return () => { active = false; };
  }, [personView, selectedYear, readTherapistAnnual, currentUser?.id, currentBrand, retry]);
  useEffect(() => {
    if (!personView) return undefined;
    let active=true;
    setReward({loading:true,error:false,amounts:null});
    if (typeof manageAnnualRewardThresholds !== 'function') { setReward({loading:false,error:true,amounts:null}); return undefined; }
    manageAnnualRewardThresholds({action:'read',year:selectedYear}).then(result=>{if(active)setReward({loading:false,error:false,amounts:result.amounts});}).catch(()=>{if(active)setReward({loading:false,error:true,amounts:null});});
    return ()=>{active=false;};
  }, [personView,selectedYear,currentBrand,manageAnnualRewardThresholds,rewardRefresh]);
  return <div className="space-y-4">
    {userRole !== 'therapist' && <div className="inline-flex w-fit max-w-full gap-1 rounded-2xl border border-[#f1e0d5] bg-[#fff8f3] p-1 shadow-sm" aria-label="年度分析類型">{[['store','門市分析'],['person','管理師分析']].map(([id,label]) => <button key={id} onClick={() => setTab(id)} aria-pressed={tab === id} className={`rounded-xl px-4 py-2 text-sm font-bold transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-600 ${tab===id ? 'bg-[#f6ddcd] text-[#974b2e] shadow-sm' : 'text-[#8b756b] hover:bg-white/70 hover:text-[#974b2e]'}`}>{label}</button>)}</div>}
    {personView ? <TherapistAnnualPanel rows={state.rows} monthStatuses={state.monthStatuses} loading={state.loading} error={state.error} roleId={userRole} year={selectedYear} brandName={currentBrand?.label} readRanking={readTherapistRanking} therapists={therapists} managers={managers} reward={reward} canManageReward={canManageDeviceSecurity && typeof manageApplicationAccountAction === 'function'} onVerifyRewardKey={async managementKey=>{const verified=await manageApplicationAccountAction({roleId:'director',action:'verify_master_key',managementKey});if(!verified?.verified)return verified;const year=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Taipei',year:'numeric'}).format(new Date());const current=await manageAnnualRewardThresholds({action:'read',year});return {...verified,currentAmounts:current.amounts};}} onSaveReward={async (amounts,managementKey)=>{await manageAnnualRewardThresholds({action:'save',amounts,managementKey});setRewardRefresh(v=>v+1);}} onRetry={() => setRetry(v=>v+1)} /> : <AnnualView />}
  </div>;
}
