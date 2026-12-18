'use strict';
if(!/^127\.0\.0\.1:\d+$/.test(process.env.FIRESTORE_EMULATOR_HOST||'')||process.env.GCLOUD_PROJECT!=='demo-activity-summary-store')throw Error('isolated emulator required');
const assert=require('node:assert/strict'),admin=require('../functions/node_modules/firebase-admin');
const {createActivitySummaryRepository}=require('../functions/activitySummaryRepository.cjs');
const {readStoreSummaries}=require('../functions/activityStoreSummaryReader.cjs');
const {buildPerformance}=require('../functions/activityPerformanceAuthority.js');
const {markActivitySummaryDirty}=require('../functions/activitySummaryLifecycle.cjs');
admin.initializeApp({projectId:process.env.GCLOUD_PROJECT});const db=admin.firestore();
(async()=>{
 const brandId='cyj',planId=`plan_${Date.now()}`,planRef=db.collection('summary_store').doc(planId);
 const plan={brandId,status:'published',activitySummaryWriterVersion:1,startDate:'2026-01-01',endDate:'2026-01-31',applicableStoreIds:['A','B'],targetGroupsByStoreId:{A:20,B:20},fixedUnitPrice:100};
 await planRef.set(plan);const planSnapshot=await planRef.get();
 const batch=db.batch();for(const storeId of ['A','B'])for(let d=1;d<=20;d++){const operationalDate=`2026-01-${String(d).padStart(2,'0')}`;batch.set(planRef.collection('quantities').doc(`${storeId}${d}`),{brandId,planId,storeId,operationalDate,quantity:storeId==='A'?1:0,revision:1});}await batch.commit();
 const repo=createActivitySummaryRepository({db,planRef,brandId,planId});for(const storeId of ['A','B']){const key={kind:'store',storeId,month:'2026-01'};await repo.initializeIfMissing(key);assert.equal((await repo.rebuild(key)).rebuilt,true)}
 const args={db,planRef,plan,planUpdateTime:planSnapshot.updateTime,brandId,planId,startDate:'2026-01-01',endDate:'2026-01-31',storeIds:['A','B']};const summary=await readStoreSummaries(args);assert.equal(summary.length,40);
 const original=await planRef.collection('quantities').get(),request={brandId,startDate:args.startDate,endDate:args.endDate};
 assert.deepEqual(buildPerformance({planId,plan,request,quantityDocs:summary}),buildPerformance({planId,plan,request,quantityDocs:original.docs}));
 assert.equal(await readStoreSummaries({...args,plan:{...plan,status:'closed'}}),null);
 await planRef.update({activitySummaryWriterVersion:0});assert.equal(await readStoreSummaries(args),null);await planRef.update({activitySummaryWriterVersion:1});args.planUpdateTime=(await planRef.get()).updateTime;
 await db.runTransaction(async tx=>{tx.update(planRef.collection('quantities').doc('A1'),{quantity:5,revision:2});markActivitySummaryDirty({transaction:tx,planRef,brandId,planId,storeId:'A',operationalDate:'2026-01-01',personal:false})});
 assert.equal(await readStoreSummaries(args),null);assert.equal((await readStoreSummaries({...args,storeIds:['B']})).length,20);
 console.log('isolated store reader: 40 source rows vs 4 marker/bucket docs; rankings and totals match; dirty and closed fall back');await admin.app().delete();
})().catch(async e=>{console.error(e);await admin.app().delete();process.exitCode=1});
