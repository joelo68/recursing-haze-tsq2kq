'use strict';
const {usableActivitySummary}=require('./activitySummaryLifecycle.cjs');
// Called only after authoritative identity and store scope have been resolved.
// The legacy detail path remains the source of truth on any uncertainty.
async function readVerifiedBucketOrDetail({repo,scope,readDetail}) {
 if (!repo || !scope || typeof readDetail!=='function') throw Error('summary_reader_invalid');
 try {
  const {marker,summary}=await repo.readCandidate(scope);
  if(usableActivitySummary(marker,summary,scope) && summary.rows.every(row=>row && row.brandId===scope.brandId && row.planId===scope.planId && row.storeId===scope.storeId && row.month===scope.month && Number.isSafeInteger(row.quantity) && row.quantity>=0 && Number.isSafeInteger(row.reportCount) && row.reportCount>0 && (scope.kind==='store' || (typeof row.accountId==='string' && row.accountId.length>0)))) {
   const keys=new Set(summary.rows.map(row=>scope.kind==='store'?'store':row.accountId));
   if(keys.size===summary.rows.length && (scope.kind!=='store' || summary.rows.length<=1)) return {source:'summary',rows:summary.rows};
  }
 } catch (_) { /* Detail remains authoritative if the candidate is unavailable. */ }
 return {source:'detail',rows:await readDetail()};
}
module.exports={readVerifiedBucketOrDetail};
