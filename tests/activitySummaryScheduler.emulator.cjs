'use strict';
if(process.env.FIRESTORE_EMULATOR_HOST!=='127.0.0.1:38080'||process.env.GCLOUD_PROJECT!=='demo-activity-summary-scheduler')throw Error('isolated emulator required');
const assert=require('node:assert/strict'),admin=require('../functions/node_modules/firebase-admin');
const {markActivitySummaryDirty}=require('../functions/activitySummaryLifecycle.cjs');
const {createActivitySummaryRepository}=require('../functions/activitySummaryRepository.cjs');
const {rebuildDueActivitySummaries}=require('../functions/activitySummaryScheduler.cjs');
admin.initializeApp({projectId:process.env.GCLOUD_PROJECT});const db=admin.firestore();
(async()=>{
 const brandId='cyj',planId=`fixture_${Date.now()}`,p=db.collection('artifacts/default-app-id/public/data/activity_sales/v1/plans').doc(planId);
 await db.runTransaction(async tx=>{tx.create(p.collection('quantities').doc('row'),{brandId,planId,storeId:'A',operationalDate:'2026-01-05',quantity:3,revision:1});markActivitySummaryDirty({transaction:tx,planRef:p,brandId,planId,storeId:'A',operationalDate:'2026-01-05',personal:false})});
 let result=await rebuildDueActivitySummaries({db,now:new Date(Date.now()+1000)});assert.equal(result.rebuilt,1);
 const repo=createActivitySummaryRepository({db,planRef:p,brandId,planId}),key={kind:'store',storeId:'A',month:'2026-01'};let state=await repo.readCandidate(key);assert.equal(state.marker.dirty,false);assert.equal(state.summary.rows[0].quantity,3);
 await db.runTransaction(async tx=>{tx.update(p.collection('quantities').doc('row'),{quantity:5,revision:2});markActivitySummaryDirty({transaction:tx,planRef:p,brandId,planId,storeId:'A',operationalDate:'2026-01-05',personal:false})});
 state=await repo.readCandidate(key);assert.equal(state.marker.dirty,true);
 result=await rebuildDueActivitySummaries({db,now:new Date(Date.now()+1000)});assert.equal(result.rebuilt,1);state=await repo.readCandidate(key);assert.equal(state.summary.rows[0].quantity,5);
 console.log('isolated scheduled worker: detected dirty marker, rebuilt 3→5; direct worker invocation only');await admin.app().delete();
})().catch(async e=>{console.error(e);await admin.app().delete();process.exitCode=1});
