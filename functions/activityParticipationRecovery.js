'use strict';
const {validDate, updateParticipation, validateParticipation}=require('./activityParticipationPolicy.js');
const {taipeiReportDate}=require('./dailyReportStoreScopeAuthority.js');
const dayAfter = (day) => {const d=new Date(`${day}T00:00:00Z`);d.setUTCDate(d.getUTCDate()+1);return d.toISOString().slice(0,10);};
const taipeiDate=(value)=>{
  if(typeof value!=='string' || !/(?:Z|[+-]\d{2}:\d{2})$/.test(value)) throw new Error('participation_audit_time_missing');
  const date=new Date(value);if(Number.isNaN(date.getTime()))throw new Error('participation_audit_time_missing');
  return taipeiReportDate(date);
};
const sortedStores=(raw)=>{
 if(!Array.isArray(raw) || !raw.length || raw.some(x=>typeof x!=='string'||!x.trim()) || new Set(raw).size!==raw.length)throw new Error('participation_audit_invalid');
 return [...raw].sort();
};
// Only reconstruct fully contiguous audit histories. A store membership change
// needs its actual effective date, not an inferred date from the edit timestamp.
function recoverParticipation({plan,audits,confirmedNonParticipation=[]}) {
 if(!Array.isArray(confirmedNonParticipation) || new Set(confirmedNonParticipation.map(x=>x?.addRevision)).size!==confirmedNonParticipation.length) throw new Error('participation_confirmation_invalid');
 const usedConfirmed=new Set();
 if(!plan || !Number.isInteger(plan.revision) || plan.revision<2 || !Array.isArray(audits) || audits.length!==plan.revision)throw new Error('participation_audit_incomplete');
 const ordered=[...audits].sort((a,b)=>a.revision-b.revision);
 if(ordered.some((a,i)=>a.revision!==i+1))throw new Error('participation_audit_incomplete');
 const publishIndex=ordered.findIndex(x=>x.action==='publish');
 if(publishIndex<0 || ordered.filter(x=>x.action==='publish').length!==1)throw new Error('participation_publish_missing');
 const publish=ordered[publishIndex]; const after=publish.after||{};
 if(!validDate(after.startDate))throw new Error('participation_audit_invalid');
 const publishedDay=taipeiDate(publish.createdAtText);
 const startDate=publishedDay>after.startDate?dayAfter(publishedDay):after.startDate;
 let current=sortedStores(after.applicableStoreIds);
 let periods=current.map(storeId=>({storeId,startDate,endDate:null}));
 for(let i=publishIndex+1;i<ordered.length;i++) {
  const event=ordered[i]; if(!event.before || !event.after)throw new Error('participation_audit_incomplete');
  const before=sortedStores(event.before.applicableStoreIds); const next=sortedStores(event.after.applicableStoreIds);
  if(JSON.stringify(before)!==JSON.stringify(current))throw new Error('participation_audit_incomplete');
  if(JSON.stringify(before)!==JSON.stringify(next)) {
   const added=next.filter(x=>!before.includes(x)); const removed=before.filter(x=>!next.includes(x));
   const confirmation=confirmedNonParticipation.find(x=>x?.addRevision===event.revision);
   if(confirmation) {
    const end=ordered[i+1];
    if(added.length!==1 || removed.length!==0 || added[0]!==confirmation.storeId || !end || end.revision!==confirmation.removeRevision || !end.before || !end.after || !Array.isArray(end.before.applicableStoreIds) || !Array.isArray(end.after.applicableStoreIds) || JSON.stringify(sortedStores(end.before.applicableStoreIds))!==JSON.stringify(next) || JSON.stringify(sortedStores(end.after.applicableStoreIds))!==JSON.stringify(before) || confirmation.noSalesVerified!==true || !confirmation.confirmedBy || !confirmation.confirmedAt) throw new Error('participation_confirmation_invalid');
    usedConfirmed.add(confirmation.addRevision); current=before; i++; continue;
   }
   if(!validDate(event.effectiveDate))throw new Error('participation_effective_date_unavailable');
   periods=updateParticipation(periods,{add:added,remove:removed,effectiveDate:event.effectiveDate});
  }
  current=next;
 }
 if(usedConfirmed.size!==confirmedNonParticipation.length)throw new Error('participation_confirmation_invalid');
 if(JSON.stringify(current)!==JSON.stringify(sortedStores(plan.applicableStoreIds)))throw new Error('participation_audit_incomplete');
 return validateParticipation(periods);
}
module.exports={recoverParticipation};
