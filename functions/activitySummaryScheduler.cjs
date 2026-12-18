'use strict';
const {SCHEMA,markerId}=require('./activitySummaryLifecycle.cjs');
const {createActivitySummaryRepository}=require('./activitySummaryRepository.cjs');
function validPath(path,brandId,planId){
 if(brandId==='cyj')return path===`artifacts/default-app-id/public/data/activity_sales/v1/plans/${planId}`;
 return ['anniu','yibo'].includes(brandId)&&path===`brands/${brandId}/activity_sales/v1/plans/${planId}`;
}
async function rebuildDueActivitySummaries({db,now=new Date(),limit=50,logger=console}) {
 const due=await db.collectionGroup('summary_state').where('dirty','==',true).where('nextAttemptAtText','<=',now.toISOString()).orderBy('nextAttemptAtText').limit(limit).get();
 const result={examined:0,rebuilt:0,deferred:0};
 for(const doc of due.docs){
  result.examined++;const data=doc.data()||{},planRef=doc.ref.parent.parent;
  try {
   const key={kind:data.kind,storeId:data.storeId,month:data.month};
   if(data.schemaVersion!==SCHEMA||!planRef||!validPath(planRef.path,data.brandId,data.planId)||doc.id!==markerId(key)||data.dirty!==true)throw Error('summary_marker_invalid');
   const repo=createActivitySummaryRepository({db,planRef,brandId:data.brandId,planId:data.planId});
   const outcome=await repo.rebuild(key);if(outcome.rebuilt){result.rebuilt++;continue;}
   if(outcome.reason==='source_changed')continue;
   throw Error(outcome.reason||'summary_rebuild_failed');
  } catch(error){
   logger.warn('activity_summary_rebuild_deferred',{code:String(error?.message||'failed').slice(0,100)});
   await db.runTransaction(async tx=>{const latest=await tx.get(doc.ref);if(latest.exists&&latest.data()?.dirty===true&&latest.data()?.token===data.token)tx.set(doc.ref,{nextAttemptAtText:new Date(now.getTime()+600000).toISOString()},{merge:true})});
   result.deferred++;
  }
 }
 return result;
}
module.exports={rebuildDueActivitySummaries,validPath};
