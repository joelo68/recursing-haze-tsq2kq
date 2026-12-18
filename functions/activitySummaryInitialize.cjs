'use strict';
const {markerId}=require('./activitySummaryLifecycle.cjs');
// This prepares explicitly supplied scopes. Production enablement requires a
// separate deployment gate proving all authoritative writers mark changes.
async function initializeActivityBuckets({repo,scopes}) {
 if(!repo||!Array.isArray(scopes))throw Error('summary_initialize_invalid');
 const seen=new Set(),result=[];
 for(const key of scopes){const id=markerId(key);if(seen.has(id))continue;seen.add(id);const created=await repo.initializeIfMissing(key);const rebuild=await repo.rebuild(key);result.push({key,created,...rebuild});}
 return result;
}
module.exports={initializeActivityBuckets};

// Inventory explicit plan periods plus source stores; never marks a plan as
// safe to serve summaries. Reconciliation and writer certification are separate.
function inventoryActivityBuckets({plan,brandId,storeRecords=[],personalRecords=[]}) {
 if(!plan || plan.brandId!==brandId || !['published','closed'].includes(plan.status) || !/^\d{4}-\d{2}-\d{2}$/.test(plan.startDate||'') || !/^\d{4}-\d{2}-\d{2}$/.test(plan.endDate||'') || plan.startDate>plan.endDate)throw Error('summary_inventory_invalid');
 const stores=new Set([...(Array.isArray(plan.applicableStoreIds)?plan.applicableStoreIds:[]),...(Array.isArray(plan.participationPeriods)?plan.participationPeriods.map(x=>x.storeId):[])]);
 for(const row of [...storeRecords,...personalRecords]){if(row.brandId!==brandId || !row.storeId || row.operationalDate<plan.startDate || row.operationalDate>plan.endDate || !/^\d{4}-\d{2}-\d{2}$/.test(row.operationalDate||'') || !stores.has(row.storeId))throw Error('summary_inventory_source_invalid');}
 const months=[];let [year,month]=plan.startDate.slice(0,7).split('-').map(Number);const end=plan.endDate.slice(0,7);
 while(`${year}-${String(month).padStart(2,'0')}`<=end && months.length<=24){months.push(`${year}-${String(month).padStart(2,'0')}`);month++;if(month===13){year++;month=1}}
 if(!months.length||months.length>24||months[months.length-1]!==end)throw Error('summary_inventory_period_invalid');
 const result=[];for(const storeId of stores)for(const month of months)for(const kind of ['store','personal']){const key={storeId,month,kind};markerId(key);result.push(key)}return result;
}
module.exports.inventoryActivityBuckets=inventoryActivityBuckets;
