'use strict';
const {test} = require('node:test');
const assert = require('node:assert/strict');
const {summarizeActivityRecords} = require('../functions/activitySummaryCore.cjs');
const context = {brandId:'cyj', planId:'plan', personal:true};
const row = (storeId, accountId, operationalDate, quantity) => ({...context,storeId,accountId,operationalDate,quantity});
test('monthly totals separate cross-store reports and distinguish zero from absence',()=>{
 const result=summarizeActivityRecords([row('A','person','2026-01-01',0),row('A','person','2026-01-02',2),row('B','person','2026-01-02',5),row('A','person','2026-02-01',0)],context);
 assert.deepEqual(result.map(x=>[x.storeId,x.month,x.quantity,x.reportCount]),[['A','2026-01',2,2],['A','2026-02',0,1],['B','2026-01',5,1]]);
});
test('a corrected historical source is rebuilt from the latest values without double counting',()=>{
 const old=[row('A','p','2026-01-01',5),row('A','p','2026-01-02',2)];
 assert.equal(summarizeActivityRecords(old,context)[0].quantity,7);
 old[0].quantity=1;
 assert.equal(summarizeActivityRecords(old,context)[0].quantity,3);
});
test('fails closed on duplicate identity, foreign plan or invalid dates',()=>{
 const a=row('A','p','2026-01-01',0);
 assert.throws(()=>summarizeActivityRecords([a,a],context),/duplicate/);
 assert.throws(()=>summarizeActivityRecords([{...a,planId:'other'}],context),/invalid/);
 assert.throws(()=>summarizeActivityRecords([{...a,operationalDate:'2026/01/01'}],context),/invalid/);
});
test('personal monthly totals match existing full-activity ranking and targets',()=>{
 const {buildPersonalRanking}=require('../functions/activityPersonalRanking.cjs');
 const source=[row('A','p','2026-01-01',5),row('A','p','2026-02-01',2),row('A','q','2026-01-05',0),row('B','p','2026-02-02',8)];
 const rank=buildPersonalRanking({rows:source,targets:{p:10,q:10},storeId:'A',brandId:'cyj',planId:'plan',startDate:'2026-01-01',endDate:'2026-02-28',viewerId:'viewer',includeViewer:false});
 const sums=summarizeActivityRecords(source,context).filter(x=>x.storeId==='A');
 const values=new Map();for(const x of sums) values.set(x.accountId,(values.get(x.accountId)||0)+x.quantity);
 assert.deepEqual(rank.map(x=>[x.accountId,x.reportedQuantity]),[['p',7],['q',0]]);
 assert.deepEqual([...values.entries()].sort(),[['p',7],['q',0]]);
 assert.equal(rank[0].achievementRate,.7);
});
test('store monthly totals match existing published plan calculations',()=>{
 const {buildPerformance}=require('../functions/activityPerformanceAuthority.js');
 const source=[{brandId:'cyj',planId:'plan',storeId:'A',operationalDate:'2026-01-01',quantity:2,revision:1},{brandId:'cyj',planId:'plan',storeId:'A',operationalDate:'2026-01-02',quantity:0,revision:1},{brandId:'cyj',planId:'plan',storeId:'B',operationalDate:'2026-01-02',quantity:4,revision:1}];
 const report=buildPerformance({planId:'plan',plan:{applicableStoreIds:['A','B'],targetGroupsByStoreId:{A:4,B:4},fixedUnitPrice:100},request:{brandId:'cyj',startDate:'2026-01-01',endDate:'2026-01-31'},quantityDocs:source.map(x=>({data:()=>x}))});
 const summary=summarizeActivityRecords(source,{brandId:'cyj',planId:'plan'});
 assert.deepEqual(summary.map(x=>[x.storeId,x.quantity]),report.stores.map(x=>[x.storeId,x.reportedQuantity]));
 assert.equal(report.stores.find(x=>x.storeId==='B').rank,1);
 assert.equal(report.totals.reportedAmount,600);
});
test('summary freshness gate rejects dirty, incomplete, old generation and partial periods',()=>{
 const {mayUseActivitySummary}=require('../functions/activitySummaryCore.cjs');
 const summary={schemaVersion:'activity-summary-v1',brandId:'cyj',planId:'plan',storeId:'A',month:'2026-02',sourceGeneration:'g1',complete:true,quantity:0,reportCount:1};
 const q={summary,brandId:'cyj',planId:'plan',storeId:'A',month:'2026-02',startDate:'2026-02-01',endDate:'2026-02-28',sourceGeneration:'g1',dirty:false};
 assert.equal(mayUseActivitySummary(q),true);
 for (const change of [{dirty:true},{dirty:undefined},{sourceGeneration:'g2'},{startDate:'2026-02-02'},{endDate:'2026-02-27'},{brandId:'anniu'},{summary:{...summary,complete:false}}]) assert.equal(mayUseActivitySummary({...q,...change}),false);
});
