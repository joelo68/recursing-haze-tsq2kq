'use strict';
// This entry point intentionally refuses every non-demo environment. It does
// not enable any production read gate or modify plan configuration.
if(process.env.FIRESTORE_EMULATOR_HOST!=='127.0.0.1:38080'||process.env.GCLOUD_PROJECT!=='demo-activity-summary-init')throw Error('isolated emulator required');
const admin=require('../functions/node_modules/firebase-admin');
const {createActivitySummaryRepository}=require('../functions/activitySummaryRepository.cjs');
const {inventoryActivityBuckets,initializeActivityBuckets}=require('../functions/activitySummaryInitialize.cjs');
const {certifyPersonalSourceCount}=require('../functions/activitySummaryCountCertification.cjs');
const [brandId,planId]=process.argv.slice(2);
if(!['cyj','anniu','yibo'].includes(brandId)||!/^[A-Za-z0-9_-]{1,120}$/.test(planId||''))throw Error('usage: brand planId');
admin.initializeApp({projectId:process.env.GCLOUD_PROJECT});const db=admin.firestore();
(async()=>{
 const plans=brandId==='cyj'?db.collection('artifacts/default-app-id/public/data/activity_sales/v1/plans'):db.collection('brands').doc(brandId).collection('activity_sales').doc('v1').collection('plans');
 const planRef=plans.doc(planId),snap=await planRef.get();if(!snap.exists)throw Error('plan_missing');const plan=snap.data();
 const [stores,people]=await Promise.all([planRef.collection('quantities').limit(5001).get(),planRef.collection('personal_quantities').limit(5001).get()]);
 if(stores.size>5000||people.size>5000)throw Error('inventory_too_broad');
 const storeRecords=stores.docs.map(d=>d.data()),personalRecords=people.docs.map(d=>d.data());
 if([...storeRecords,...personalRecords].some(x=>x.planId!==planId))throw Error('plan_identity_mismatch');
 const scopes=inventoryActivityBuckets({plan,brandId,storeRecords,personalRecords});
 const repo=createActivitySummaryRepository({db,planRef,brandId,planId});const results=await initializeActivityBuckets({repo,scopes});
 if(results.every(x=>x.rebuilt)){for(const storeId of [...new Set(scopes.map(x=>x.storeId))]){const months=scopes.filter(x=>x.storeId===storeId && x.kind==='personal').map(x=>x.month).sort();await certifyPersonalSourceCount({db,planRef,brandId,planId,storeId,months,writerGenerationReady:true});}}
 console.log(JSON.stringify({scopes:scopes.length,rebuilt:results.filter(x=>x.rebuilt).length,failed:results.filter(x=>!x.rebuilt).length}));
 await admin.app().delete();if(results.some(x=>!x.rebuilt))process.exitCode=1;
})().catch(async e=>{console.error(e.message);await admin.app().delete();process.exitCode=1});
