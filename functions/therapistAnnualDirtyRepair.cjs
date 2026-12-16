'use strict';

// Candidate store-style repair. Firestore onWrite is asynchronous, so the
// interval between a legacy write and its dirty flag can still serve stale data.
const {randomUUID}=require('node:crypto');
const {buildMonthlyCandidate,annualFromMonthlyCandidate}=require('./therapistAnnualSummary.cjs');
const {verifyHistory,summaryDigest}=require('./therapistAnnualSummaryGate.cjs');
const {makeDirtyState,repairIsDue}=require('./therapistAnnualRepairPolicy.cjs');

function ymOf(report){const date=String(report?.date||'').replace(/\//g,'-');return /^\d{4}-(0[1-9]|1[0-2])-\d{2}$/.test(date)?date.slice(0,7):null}
function range(ym){const y=Number(ym.slice(0,4)),m=Number(ym.slice(5));return [ym+'-01',`${ym}-${String(new Date(Date.UTC(y,m,0)).getUTCDate()).padStart(2,'0')}`]}
async function markChange({before,after,currentMonth,flagRef,now=Date.now()}){
 const months=[...new Set([ymOf(before),ymOf(after)].filter(ym=>ym&&ym<currentMonth))];
 await Promise.all(months.map(ym=>flagRef(ym).set({...makeDirtyState(now),revision:randomUUID(),yearMonth:ym},{merge:true})));
 return months;
}
async function findHistoricalMonths({year,currentMonth,reports}){
 if(!/^\d{4}$/.test(String(year))||!/^\d{4}-(0[1-9]|1[0-2])$/.test(String(currentMonth)))throw Error('invalid_period');
 // Initial scan considers only months with actual reports; it does not create
 // documents for empty months or overwrite existing dirty/verified state.
 const candidates=Array.from({length:12},(_,i)=>`${year}-${String(i+1).padStart(2,'0')}`).filter(ym=>ym<currentMonth);
 // Existence checks do not need to download a whole year of daily reports.
 // Query each supported format independently; an empty month needs no flag.
 const present=await Promise.all(candidates.map(async ym=>{const [start,end]=range(ym);const [standard,slash]=await Promise.all([reports.where('date','>=',start).where('date','<=',end).limit(1).get(),reports.where('date','>=',start.replace(/-/g,'/')).where('date','<=',end.replace(/-/g,'/')).limit(1).get()]);return standard.docs.length||slash.docs.length?ym:null}));
 return present.filter(Boolean);
}
async function queueHistoricalMonths({db,year,currentMonth,flagRef,reports,now=Date.now()}){
 const months=await findHistoricalMonths({year,currentMonth,reports});
 const result=await Promise.all(months.map(ym=>db.runTransaction(async tx=>{const ref=flagRef(ym),existing=await tx.get(ref);if(existing.exists)return {ym,queued:false};tx.create(ref,{...makeDirtyState(now),revision:randomUUID(),yearMonth:ym});return {ym,queued:true}})));
 return {months,queued:result.filter(x=>x.queued).map(x=>x.ym)};
}
async function rebuildMonth({db,yearMonth,flagRef,summaryRef,reports,now=Date.now()}){
 const flag=await flagRef.get();if(!flag.exists||!repairIsDue(flag.data(),now))return {skipped:true};
 const token=flag.data().revision;const [start,end]=range(yearMonth);
 const [raw,legacy]=await Promise.all([reports.where('date','>=',start).where('date','<=',end).limit(20001).get(),reports.where('date','>=',start.replace(/-/g,'/')).where('date','<=',end.replace(/-/g,'/')).limit(20001).get()]);
 if(raw.docs.length+legacy.docs.length>20000)throw Error('month_data_too_large');
 // Both supervisor and person views must include the same historical reports.
 const input=[...raw.docs,...legacy.docs].map(d=>d.data());const summaries=buildMonthlyCandidate({year:yearMonth.slice(0,4),reports:input});
 const personalInput=input;const personalSummaries=summaries;const personalChecked=verifyHistory({year:yearMonth.slice(0,4),reports:personalInput,summaries:personalSummaries});
 const checked=verifyHistory({year:yearMonth.slice(0,4),reports:input,summaries});
 if(summaries.some(r=>r.yearMonth!==yearMonth)||!checked.complete||!personalChecked.complete)throw Error('summary_mismatch');
 return db.runTransaction(async tx=>{const latest=await tx.get(flagRef);if(!latest.exists||latest.data().revision!==token)return {skipped:true,reason:'changed_during_rebuild'};tx.set(summaryRef,{yearMonth,summaries,summaryCount:summaries.length,digest:checked.digest,personalSummaries,personalSummaryCount:personalSummaries.length,personalDigest:personalChecked.digest,sourceRevision:token});tx.set(flagRef,{status:'verified',dirty:false,lastMismatchCount:0},{merge:true});return {verified:true,count:summaries.length}});
}
async function readYear({year,currentMonth,flagRef,summaryRef,reports,roleId,accountId,allowedTherapistIds}){
 let personalRaw;
 const monthStatuses=Array(12);
 const all=await Promise.all(Array.from({length:12},async(_,i)=>{
  const ym=`${year}-${String(i+1).padStart(2,'0')}`;
  let summary=null;let status=ym===currentMonth?'current':ym>currentMonth?'future':'detail';
  if(ym<currentMonth){try{const [f,s]=await Promise.all([flagRef(ym).get(),summaryRef(ym).get()]);const flag=f.data(),data=s.data();if(flag?.dirty===true||['dirty','rebuilding','pending'].includes(String(flag?.status||'')))status='pending';const rows=roleId==='therapist'?data?.personalSummaries:data?.summaries;const count=roleId==='therapist'?data?.personalSummaryCount:data?.summaryCount;const digest=roleId==='therapist'?data?.personalDigest:data?.digest;if(f.exists&&s.exists&&flag?.status==='verified'&&flag.dirty===false&&flag.revision===data?.sourceRevision&&data.yearMonth===ym&&Array.isArray(rows)&&count===rows.length&&digest===summaryDigest(rows)){annualFromMonthlyCandidate({year,summaries:rows,roleId:'director',accountId:'verify',allowedTherapistIds:null});if(rows.every(row=>row.yearMonth===ym))summary=rows}}catch(_){summary=null}}
  if(summary!==null){monthStatuses[i]={month:i+1,status:'verified'};return summary;}
  monthStatuses[i]={month:i+1,status};
  if(roleId==='therapist'){
   const [start,end]=range(ym);
   try {
    const fetchRange=(a,b)=>reports.where('therapistId','==',accountId).where('date','>=',a).where('date','<=',b).limit(20001).get();
    const [standard,slash]=await Promise.all([fetchRange(start,end),fetchRange(start.replace(/-/g,'/'),end.replace(/-/g,'/'))]);
    if(standard.docs.length+slash.docs.length>20000)throw Error('annual_data_too_large');
    return buildMonthlyCandidate({year,reports:[...standard.docs,...slash.docs].map(d=>d.data())});
   } catch(error) {
    // Prior installations may not yet have the composite index. Preserve the
    // existing single-field lookup until the index is available; other failures
    // must propagate rather than masquerade as empty data.
    if(error?.code!==9 && error?.code!=='failed-precondition')throw error;
    if(!personalRaw)personalRaw=reports.where('therapistId','==',accountId).limit(20001).get().then(raw=>{if(raw.docs.length>20000)throw Error('annual_data_too_large');return raw.docs.map(d=>d.data())});
    const input=(await personalRaw).filter(row=>ymOf(row)===ym);return buildMonthlyCandidate({year,reports:input});
   }
  }
  const [start,end]=range(ym);const [raw,slash]=await Promise.all([reports.where('date','>=',start).where('date','<=',end).limit(20001).get(),reports.where('date','>=',start.replace(/-/g,'/')).where('date','<=',end.replace(/-/g,'/')).limit(20001).get()]);if(raw.docs.length+slash.docs.length>20000)throw Error('month_data_too_large');return buildMonthlyCandidate({year,reports:[...raw.docs,...slash.docs].map(d=>d.data())});
 }));
 const rows=annualFromMonthlyCandidate({year,summaries:all.flat(),roleId,accountId,allowedTherapistIds});
 Object.defineProperty(rows,'monthStatuses',{value:monthStatuses,enumerable:false});
 return rows;
}
module.exports={markChange,findHistoricalMonths,queueHistoricalMonths,rebuildMonth,readYear};
