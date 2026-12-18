'use strict';
const {markerId,usableActivitySummary}=require('./activitySummaryLifecycle.cjs');
function fullMonth(startDate,endDate) {
 if(!/^\d{4}-(0[1-9]|1[0-2])-01$/.test(startDate||''))return false;
 const month=startDate.slice(0,7),[y,m]=month.split('-').map(Number),last=new Date(Date.UTC(y,m,0)).getUTCDate();
 return endDate===`${month}-${String(last).padStart(2,'0')}`;
}
async function readStoreSummaries({db,planRef,plan,planUpdateTime,brandId,planId,startDate,endDate,storeIds}) {
 if(plan?.activitySummaryWriterVersion!==1 || plan.status!=='published' || Array.isArray(plan.participationPeriods) || !fullMonth(startDate,endDate) || !Array.isArray(storeIds) || !storeIds.length)return null;
 const month=startDate.slice(0,7);
 try {
  return await db.runTransaction(async tx=>{
   const latestPlan=await tx.get(planRef);
   if(!latestPlan.exists || !planUpdateTime || !latestPlan.updateTime || !latestPlan.updateTime.isEqual(planUpdateTime) || latestPlan.data()?.activitySummaryWriterVersion!==1)return null;
   const result=[];let count=0;
   for(const storeId of storeIds){
    const key={kind:'store',storeId,month},id=markerId(key),scope={...key,brandId,planId};
    const [marker,bucket]=await Promise.all([tx.get(planRef.collection('summary_state').doc(id)),tx.get(planRef.collection('summary_buckets').doc(id))]);
    const m=marker.exists?marker.data():null,b=bucket.exists?bucket.data():null;
    if(!usableActivitySummary(m,b,scope)||b.rows.length>1)return null;
    if(!b.rows.length)continue;
    const r=b.rows[0];
    if(!r || r.brandId!==brandId || r.planId!==planId || r.storeId!==storeId || r.month!==month || !Number.isSafeInteger(r.quantity) || r.quantity<0 || !Number.isSafeInteger(r.reportCount) || r.reportCount<1 || r.reportCount>31 || !Number.isSafeInteger(r.maxRevision) || r.maxRevision<1 || !/^\d{4}-\d{2}-\d{2}$/.test(r.minDate||'') || !/^\d{4}-\d{2}-\d{2}$/.test(r.maxDate||'') || r.minDate<startDate || r.maxDate>endDate || r.minDate>r.maxDate)return null;
    count+=r.reportCount;if(count>1000)return null;
    for(let i=0;i<r.reportCount;i++) {const value={brandId,planId,storeId,operationalDate:r.minDate,quantity:i===0?r.quantity:0,revision:r.maxRevision};result.push({data:()=>value});}
   }
   return result;
  });
 } catch (_) {return null;}
}
module.exports={readStoreSummaries,fullMonth};
