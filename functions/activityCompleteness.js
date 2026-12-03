'use strict';
const {normalizeStoreLifecycleCore,validateLifecycleDraft,getLifecycleEligibleStoreEntries,isLifecycleEntryExpectedForDate}=require('./storeLifecycle');
const {expectedReportKeys,validateParticipation}=require('./activityParticipationPolicy');
const {buildCloseSnapshot}=require('./activityClosePolicy');

// The lifecycle master is server-provided; missing/ambiguous store authority
// fails closed rather than classifying a required report as exempt.
function inspectActivityCompleteness({plan, lifecycle, quantities}) {
 if(!plan || !lifecycle || lifecycle.datasetStatus!=='READY' || !Array.isArray(quantities))throw new Error('completeness_source_unavailable');
 const periods=validateParticipation(plan.participationPeriods);
 const stores=Object.entries(lifecycle.stores||{});
 for(const id of new Set(periods.map(p=>p.storeId))){
  const matches=stores.filter(([key,entry])=>normalizeStoreLifecycleCore(entry?.coreStoreName||entry?.storeKey||key)===id);
  if(matches.length!==1)throw new Error('completeness_store_unavailable');
  const check=validateLifecycleDraft(matches[0][1]||{});
  if(!check.valid||check.entryStatus!=='COMPLETE')throw new Error('completeness_store_unavailable');
 }
 const cache=new Map();
 const expected=expectedReportKeys({periods,startDate:plan.startDate,endDate:plan.endDate,isExpectedForDate:(storeId,date)=>{
  const month=date.slice(0,7);
  if(!cache.has(month))cache.set(month,getLifecycleEligibleStoreEntries(lifecycle,month,{brandId:plan.brandId,requireReady:true}));
  const found=cache.get(month).find(x=>normalizeStoreLifecycleCore(x.storeKey||x.coreStoreName)===storeId);
  return found ? isLifecycleEntryExpectedForDate(found,date) : false;
 }});
 const expectedSet=new Set(expected);const byKey=new Map();
 for(const row of quantities){
  if(!row || row.brandId!==plan.brandId || row.planId!==plan.id || typeof row.storeId!=='string' || typeof row.operationalDate!=='string' || !Number.isSafeInteger(row.quantity)||row.quantity<0||!Number.isInteger(row.revision)||row.revision<1)throw new Error('completeness_record_invalid');
  const key=`${row.storeId}|${row.operationalDate}`;
  if(!expectedSet.has(key)||byKey.has(key))throw new Error('completeness_record_invalid');
  byKey.set(key,{key,quantity:row.quantity,revision:row.revision});
 }
 const missing=expected.filter(key=>!byKey.has(key));
 return {expectedCount:expected.length,reportedCount:byKey.size,missingKeys:missing,complete:expected.length>0&&missing.length===0,snapshot:missing.length||!expected.length?null:buildCloseSnapshot({expectedKeys:expected,records:[...byKey.values()]})};
}
module.exports={inspectActivityCompleteness};
