'use strict';
const {randomUUID}=require('node:crypto');
const {SCHEMA,markerId,usableActivitySummary}=require('./activitySummaryLifecycle.cjs');
const {summarizeActivityRecords}=require('./activitySummaryCore.cjs');

function summaryRefs(planRef,{storeId,operationalDate,personal}) {
 const scope={kind:personal?'personal':'store',storeId,month:String(operationalDate||'').slice(0,7)};
 const id=markerId(scope);
 return {scope,marker:planRef.collection('summary_state').doc(id),bucket:planRef.collection('summary_buckets').doc(id)};
}
// Returns null unless an existing, fully verified bucket can be safely updated.
// A null result must leave the authoritative write intact and mark it dirty.
function prepareSynchronousSummary({marker,bucket,previous,next,brandId,planId,scope}) {
 try {
  if(!usableActivitySummary(marker,bucket,{...scope,brandId,planId}))return null;
  const personal=scope.kind==='personal';
  if(!next || next.brandId!==brandId || next.planId!==planId || next.storeId!==scope.storeId || next.operationalDate?.slice(0,7)!==scope.month)return null;
  if(previous && (previous.brandId!==brandId || previous.planId!==planId || previous.storeId!==scope.storeId || previous.operationalDate!==next.operationalDate || (personal && previous.accountId!==next.accountId) || !Number.isSafeInteger(previous.quantity) || previous.quantity<0))return null;
  summarizeActivityRecords([next],{brandId,planId,personal});
  const rows=bucket.rows.map(row=>({...row})),seen=new Set();
  for(const row of rows){
   const key=personal?row.accountId:'store';
   if(!row || row.brandId!==brandId || row.planId!==planId || row.storeId!==scope.storeId || row.month!==scope.month || !key || seen.has(key) || !Number.isSafeInteger(row.quantity) || row.quantity<0 || !Number.isSafeInteger(row.reportCount) || row.reportCount<1 || typeof row.minDate!=='string' || typeof row.maxDate!=='string' || row.minDate.slice(0,7)!==scope.month || row.maxDate.slice(0,7)!==scope.month || row.minDate>row.maxDate || (personal && typeof row.accountName!=='string') || (!personal && (!Number.isSafeInteger(row.maxRevision)||row.maxRevision<1)))return null;
   seen.add(key);
  }
  if(!personal&&rows.length>1)return null;
  const index=rows.findIndex(row=>!personal||row.accountId===next.accountId);
  if(previous && index<0)return null;
  if(index>=0){
   const row=rows[index];
   if(previous && (previous.quantity>row.quantity || next.operationalDate<row.minDate || next.operationalDate>row.maxDate))return null;
   if(personal && (row.accountName!==String(next.accountName||next.accountId) || (previous && String(previous.accountName||previous.accountId)!==row.accountName)))return null;
   const quantity=row.quantity-(previous?.quantity||0)+next.quantity;
   const count=row.reportCount+(previous?0:1);
   if(!Number.isSafeInteger(quantity)||quantity<0||!Number.isSafeInteger(count))return null;
   rows[index]={...row,quantity,reportCount:count,minDate:row.minDate<next.operationalDate?row.minDate:next.operationalDate,maxDate:row.maxDate>next.operationalDate?row.maxDate:next.operationalDate,...(!personal?{maxRevision:Math.max(row.maxRevision,next.revision)}:{})};
  } else {
   rows.push(summarizeActivityRecords([next],{brandId,planId,personal})[0]);
  }
  rows.sort((a,b)=>JSON.stringify([a.storeId,a.month,a.accountId||'']).localeCompare(JSON.stringify([b.storeId,b.month,b.accountId||''])));
  const token=randomUUID();
  return {marker:{schemaVersion:SCHEMA,brandId,planId,...scope,dirty:false,token},bucket:{...bucket,schemaVersion:SCHEMA,brandId,planId,...scope,sourceToken:token,rows,complete:true}};
 } catch(_){return null;}
}
module.exports={summaryRefs,prepareSynchronousSummary};
