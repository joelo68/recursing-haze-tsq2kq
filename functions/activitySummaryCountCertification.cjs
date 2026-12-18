'use strict';
const {createHash}=require('node:crypto');
const {markerId,usableActivitySummary}=require('./activitySummaryLifecycle.cjs');
// Invoke only after complete historical initialization and writer rollout.
async function certifyPersonalSourceCount({db,planRef,brandId,planId,storeId,months,writerGenerationReady}) {
 if(writerGenerationReady!==true||!Array.isArray(months)||!months.length||months.length>24||new Set(months).size!==months.length)throw Error('summary_certification_invalid');
 const target=planRef.collection('personal_targets').doc(createHash('sha256').update(storeId).digest('hex'));
 return db.runTransaction(async tx=>{
  const [planSnap,targetSnap,...pairs]=await Promise.all([tx.get(planRef),tx.get(target),...months.flatMap(month=>{const id=markerId({kind:'personal',storeId,month});return [tx.get(planRef.collection('summary_state').doc(id)),tx.get(planRef.collection('summary_buckets').doc(id))]})]);
  if(!planSnap.exists)throw Error('summary_plan_missing');const plan=planSnap.data()||{};
  const expected=[];let [year,month]=String(plan.startDate||'').slice(0,7).split('-').map(Number);const end=String(plan.endDate||'').slice(0,7);
  while(Number.isInteger(year)&&month>=1&&month<=12&&`${year}-${String(month).padStart(2,'0')}`<=end&&expected.length<=24){expected.push(`${year}-${String(month).padStart(2,'0')}`);month++;if(month===13){month=1;year++}}
  if(expected.length!==months.length||expected.some((v,i)=>v!==months[i]))throw Error('summary_month_coverage_invalid');
  let count=0;
  for(let i=0;i<months.length;i++){const a=pairs[i*2],b=pairs[i*2+1],scope={kind:'personal',storeId,month:months[i],brandId,planId},marker=a.exists?a.data():null,bucket=b.exists?b.data():null;if(!usableActivitySummary(marker,bucket,scope))throw Error('summary_bucket_unavailable');const seen=new Set();for(const row of bucket.rows){if(row.brandId!==brandId||row.planId!==planId||row.storeId!==storeId||row.month!==months[i]||!row.accountId||seen.has(row.accountId)||!Number.isSafeInteger(row.reportCount)||row.reportCount<1)throw Error('summary_bucket_invalid');seen.add(row.accountId);count+=row.reportCount;if(!Number.isSafeInteger(count))throw Error('summary_count_invalid');}}
  const prev=targetSnap.exists?targetSnap.data():{brandId,planId,storeId,revision:0,targets:[]};
  if(prev.brandId!==brandId||prev.planId!==planId||prev.storeId!==storeId)throw Error('summary_target_invalid');
  tx.set(target,{...prev,summaryCountVersion:1,summarySourceCount:count});return count;
 });
}
module.exports={certifyPersonalSourceCount};
