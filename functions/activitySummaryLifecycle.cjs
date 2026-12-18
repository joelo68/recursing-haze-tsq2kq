'use strict';
const {createHash,randomUUID}=require('node:crypto');
const {summarizeActivityRecords}=require('./activitySummaryCore.cjs');
const SCHEMA='activity-summary-bucket-v1';
function markerId({kind,storeId,month}) {
 if(!['store','personal'].includes(kind)||typeof storeId!=='string'||!storeId||!/^\d{4}-(0[1-9]|1[0-2])$/.test(month||''))throw Error('summary_key_invalid');
 return createHash('sha256').update(JSON.stringify([kind,storeId,month])).digest('hex');
}
function markActivitySummaryDirty({transaction,planRef,brandId,planId,storeId,operationalDate,personal}) {
 const month=String(operationalDate||'').slice(0,7),kind=personal?'personal':'store';
 const ref=planRef.collection('summary_state').doc(markerId({kind,storeId,month}));
 transaction.set(ref,{schemaVersion:SCHEMA,brandId,planId,storeId,month,kind,dirty:true,token:randomUUID(),nextAttemptAtText:new Date().toISOString()},{merge:true});
}
// Atomic compare-and-swap protects against reports modified during rebuild.
// Caller has to validate source coverage and permissions before any use.
async function rebuildActivitySummary({repo,brandId,planId,storeId,month,kind}) {
 const key={kind,storeId,month}; markerId(key);
 const before=await repo.getMarker(key);
 if(!before || before.schemaVersion!==SCHEMA || before.brandId!==brandId || before.planId!==planId || before.storeId!==storeId || before.month!==month || before.kind!==kind || typeof before.token!=='string' || !before.token) return {rebuilt:false,reason:'marker_missing'};
 const records=await repo.readSource(key);
 const scoped=records.filter(row=>row.storeId===storeId&&String(row.operationalDate||'').slice(0,7)===month);
 if(scoped.length!==records.length) throw Error('summary_source_scope_invalid');
 const rows=summarizeActivityRecords(scoped,{brandId,planId,personal:kind==='personal'});
 const committed=await repo.commitIfToken(key,before.token,{schemaVersion:SCHEMA,brandId,planId,storeId,month,kind,sourceToken:before.token,rows,complete:true});
 return committed ? {rebuilt:true,count:rows.length} : {rebuilt:false,reason:'source_changed'};
}
function usableActivitySummary(marker,summary,{brandId,planId,storeId,month,kind}) {
 return Boolean(marker && summary && marker.schemaVersion===SCHEMA && summary.schemaVersion===SCHEMA && marker.brandId===brandId && summary.brandId===brandId && marker.planId===planId && summary.planId===planId && marker.storeId===storeId && summary.storeId===storeId && marker.month===month && summary.month===month && marker.kind===kind && summary.kind===kind && marker.dirty===false && typeof marker.token==='string' && marker.token!=='' && summary.sourceToken===marker.token && summary.complete===true && Array.isArray(summary.rows));
}
module.exports={SCHEMA,markerId,markActivitySummaryDirty,rebuildActivitySummary,usableActivitySummary};
