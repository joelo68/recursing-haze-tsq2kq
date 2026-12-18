'use strict';
if(!/^127\.0\.0\.1:\d+$/.test(process.env.FIRESTORE_EMULATOR_HOST||'')||process.env.GCLOUD_PROJECT!=='demo-activity-summary-sync'||process.env.GOOGLE_APPLICATION_CREDENTIALS!=='/dev/null')throw Error('isolated emulator required');
const assert=require('node:assert/strict'),admin=require('../functions/node_modules/firebase-admin');
const {createActivityQuantityAuthorityFunctions}=require('../functions/activityQuantityAuthority.js');
const {createActivitySummaryRepository}=require('../functions/activitySummaryRepository.cjs');
const {usableActivitySummary}=require('../functions/activitySummaryLifecycle.cjs');
admin.initializeApp({projectId:process.env.GCLOUD_PROJECT});const db=admin.firestore();
(async()=>{
 const brandId='cyj',planId=`sync_${Date.now()}`,storeId='A',base='artifacts/default-app-id/public/data',planRef=db.doc(`${base}/activity_sales/v1/plans/${planId}`);
 await db.doc(`${base}/store_lifecycle/master`).set({brandId,datasetStatus:'READY',stores:{A:{storeKey:'A',openDate:'2020-01-01',firstEligibleMonth:'2020-01',exemptMonths:[]}}});
 await planRef.set({brandId,status:'published',revision:1,startDate:'2026-01-01',endDate:'2026-01-31',applicableStoreIds:[storeId],activitySummaryWriterVersion:1});
 const repo=createActivitySummaryRepository({db,planRef,brandId,planId});
 const personalKey={kind:'personal',storeId,month:'2026-01'},storeKey={kind:'store',storeId,month:'2026-01'};
 for(const key of [personalKey,storeKey]){await repo.initializeIfMissing(key);assert.equal((await repo.rebuild(key)).rebuilt,true)}
 const factory=createActivityQuantityAuthorityFunctions({admin,db,onRequest:(_o,h)=>h,requireFirebaseRequestAuth:async()=>({ok:true,decoded:{}}),resolveStoreScope:async({actor,operationalDate})=>({ok:true,brandId,storeId,operationalDate,roleId:actor.roleId,accountId:actor.accountId,actorName:actor.accountId}),now:()=>new Date('2026-02-02T04:00:00Z')});
 async function call({action='record_personal_quantity',accountId='p',quantity=1,date='2026-01-02',requestId='request_000001',revision=0,roleId='therapist'}={}){const res={statusCode:200,status(x){this.statusCode=x;return this},json(x){this.body=x;return x}};await factory.manageActivityQuantity({method:'POST',body:{action,brandId,planId,storeId,operationalDate:date,quantity,reportRequestId:requestId,expectedRevision:revision,actor:{roleId,accountId}}},res);return res}
 const concurrent=await Promise.all(Array.from({length:5},(_,i)=>call({accountId:`p${i}`,quantity:i+1,requestId:`request_00000${i}`})));
 assert.deepEqual(concurrent.map(r=>r.statusCode),[200,200,200,200,200]);
 let state=await repo.readCandidate(personalKey);assert.equal(usableActivitySummary(state.marker,state.summary,{...personalKey,brandId,planId}),true);assert.equal(state.summary.rows.reduce((n,x)=>n+x.quantity,0),15);assert.equal(state.summary.rows.reduce((n,x)=>n+x.reportCount,0),5);
 const dup=await call({accountId:'p0',quantity:1,requestId:'request_000000'});assert.equal(dup.body.idempotent,true);state=await repo.readCandidate(personalKey);assert.equal(state.summary.rows.reduce((n,x)=>n+x.quantity,0),15);
 assert.equal((await call({accountId:'p0',quantity:4,requestId:'request_update_001',revision:1})).statusCode,200);state=await repo.readCandidate(personalKey);assert.equal(state.summary.rows.reduce((n,x)=>n+x.quantity,0),18);assert.equal(state.summary.rows.reduce((n,x)=>n+x.reportCount,0),5);
 assert.equal((await call({action:'record_quantity',roleId:'manager',accountId:'mgr',quantity:3,requestId:'request_store_001'})).statusCode,200);let store=await repo.readCandidate(storeKey);assert.equal(store.summary.rows[0].quantity,3);
 assert.equal((await call({action:'record_quantity',roleId:'manager',accountId:'mgr',quantity:0,requestId:'request_store_002',revision:1})).statusCode,200);store=await repo.readCandidate(storeKey);assert.equal(store.summary.rows[0].quantity,0);assert.equal(store.summary.rows[0].reportCount,1);
 const simultaneousDuplicate=await Promise.all([call({accountId:'p5',quantity:2,requestId:'request_parallel_05'}),call({accountId:'p5',quantity:2,requestId:'request_parallel_05'})]);assert.deepEqual(simultaneousDuplicate.map(r=>r.statusCode),[200,200]);assert.equal(simultaneousDuplicate.filter(r=>r.body.idempotent).length,1);state=await repo.readCandidate(personalKey);assert.equal(state.summary.rows.reduce((n,x)=>n+x.quantity,0),20);
 const invalid=planRef.collection('personal_quantities').doc('invalid-fixture');await invalid.set({brandId,planId,storeId,operationalDate:'2026-01-03',accountId:'invalid',quantity:'invalid'});
 const id=require('../functions/activitySummaryLifecycle.cjs').markerId(personalKey);await planRef.collection('summary_state').doc(id).update({dirty:true});
 assert.equal((await call({accountId:'p0',quantity:7,requestId:'request_update_002',revision:2})).statusCode,200);state=await repo.readCandidate(personalKey);assert.equal(state.marker.dirty,true);assert.equal(usableActivitySummary(state.marker,state.summary,{...personalKey,brandId,planId}),false);
 await invalid.delete();const reports=await planRef.collection('personal_quantities').get();assert.equal(reports.docs.map(x=>x.data()).reduce((n,x)=>n+x.quantity,0),23);
 assert.equal((await call({accountId:'p0',quantity:8,requestId:'request_update_003',revision:3})).statusCode,200);state=await repo.readCandidate(personalKey);assert.equal(usableActivitySummary(state.marker,state.summary,{...personalKey,brandId,planId}),true);assert.equal(state.summary.rows.reduce((n,x)=>n+x.quantity,0),24);
 await planRef.update({status:'closed'});assert.equal((await call({accountId:'p0',quantity:9,requestId:'request_closed_001',revision:4})).body.code,'plan_not_published');
 console.log('isolated sync: 5 concurrent writers, duplicate, historical overwrite, zero, dirty fallback and closed write protection passed');await admin.app().delete();
})().catch(async e=>{console.error(e);await admin.app().delete();process.exitCode=1});
