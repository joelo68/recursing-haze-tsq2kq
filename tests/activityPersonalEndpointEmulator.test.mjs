import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { initializeApp, deleteApp } from 'firebase/app';
import { getAuth, connectAuthEmulator, signInWithEmailAndPassword } from 'firebase/auth';
const require=createRequire(import.meta.url);
const admin=require('../functions/node_modules/firebase-admin');
const project='demo-drcyj-personal-v370';
for(const k of ['FIRESTORE_EMULATOR_HOST','FIREBASE_AUTH_EMULATOR_HOST','FUNCTIONS_EMULATOR_HOST']) if(!/^127\.0\.0\.1:\d+$/.test(process.env[k]||'')) throw Error('localhost emulators required');
if(process.env.GOOGLE_CLOUD_PROJECT!==project || process.env.GOOGLE_APPLICATION_CREDENTIALS!=='/dev/null') throw Error('demo project required');
const server=admin.initializeApp({projectId:project},'personal-v370');
const db=server.firestore();
const base='artifacts/default-app-id/public/data';
const setting=id=>db.doc(`${base}/global_settings/${id}`);
const col=id=>db.collection(`${base}/${id}`);
const plan=db.doc(`${base}/activity_sales/v1/plans/test-plan`);
const pass='local-fixture-pass';
const roles=['director','trainer','manager','store','therapist'];
test('personal endpoint verifies all roles, store and brand boundaries',async t=>{
 t.after(()=>server.delete());
 await Promise.all([
  setting('permissions').set({trainer:['activity-plans'],manager:['activity-plans'],store:['activity-plans'],therapist:['activity-plans'],activitySalesActionsByRole:Object.fromEntries(roles.map(r=>[r,['view','changeTarget','edit','close','approveCloseRevision']]))}),
  setting('director_auth').set({accounts:{director:{id:'director',name:'director',password:pass,level:'super_admin',isActive:true}}}),
  setting('trainer_auth').set({accounts:{trainer:{id:'trainer',name:'trainer',password:pass,isActive:true}}}),
  setting('manager_auth').set({manager:{name:'manager',password:pass}}),
  setting('store_account_data').set({accounts:[{id:'store',name:'store',password:pass,stores:['台北']}]}),
  setting('org_structure').set({managers:{manager:['台北'],other:['新店']}}),
  col('therapists').doc('therapist').set({id:'therapist',name:'tester',store:'台北',isActive:true,credentialStorageMode:'separated_v1'}),
  col('therapists').doc('archived').set({name:'封存測試',store:'台北',isResigned:true}),
  col('therapists').doc('future').set({name:'未上線測試',store:'台北',onboardDate:'2099/1/1'}),
  ...['archived','future','deleted'].map(accountId=>plan.collection('personal_quantities').doc(accountId).set({brandId:'cyj',planId:'test-plan',storeId:'台北',accountId,accountName:accountId,operationalDate:'2026-06-01',quantity:99})),
  col('therapist_credentials').doc('therapist').set({schemaVersion:'therapist-credential-v1',brandId:'cyj',therapistId:'therapist',password:pass}),
  col('store_lifecycle').doc('master').set({brandId:'cyj',datasetStatus:'READY',stores:{台北:{storeKey:'台北',coreStoreName:'台北',firstEligibleMonth:'2019-01',openDate:'2019-01-01',exemptMonths:[]}}}),
  db.doc(`${base}/activity_sales/v1/plans/close-test`).set({brandId:'cyj',name:'close demo',status:'published',fixedUnitPrice:1000,startDate:'2020-01-01',endDate:'2020-01-01',applicableStoreIds:['台北'],targetGroupsByStoreId:{台北:4},participationPeriods:[{storeId:'台北',startDate:'2020-01-01',endDate:null}],revision:1}),
  plan.set({brandId:'cyj',name:'demo',status:'published',startDate:'2026-01-01',endDate:'2026-12-31',applicableStoreIds:['台北','新店'],targetGroupsByStoreId:{台北:4,新店:5},revision:1}),
  ...roles.map(role=>col('account_devices').doc(`cyj_${role}_${role}`).set({devices:{testdevice:{trusted:true,status:'trusted'}}}))
 ]);
 const clients=[];
 t.after(async()=>{for(const app of clients) await deleteApp(app)});
 for(const role of roles){
  const email=`${role}@example.test`;const u=await server.auth().createUser({email,password:pass});
  await server.auth().setCustomUserClaims(u.uid,{drcyjIdentity:true,identityVersion:'application-identity-v1',brandId:'cyj',roleId:role,accountId:role});
  const app=initializeApp({projectId:project,apiKey:'demo-key'},`client-${role}`);clients.push(app);const auth=getAuth(app);connectAuthEmulator(auth,`http://${process.env.FIREBASE_AUTH_EMULATOR_HOST}`,{disableWarnings:true});const signed=await signInWithEmailAndPassword(auth,email,pass);const token=await signed.user.getIdToken(true);
  const actor={roleId:role,accountId:role,deviceId:'testdevice',credentialPassword:pass};
  async function call(operation,storeId='台北',brandId='cyj',extra={}){const response=await fetch(`http://${process.env.FUNCTIONS_EMULATOR_HOST}/${project}/us-central1/manageActivityPersonal`,{method:'POST',headers:{'Content-Type':'application/json',Authorization:`Bearer ${token}`},body:JSON.stringify({operation,storeId,brandId,planId:'test-plan',actor,...extra})});return {status:response.status,body:await response.json()}}
  const own=await call('read');assert.equal(own.status,200,`${role} own ${JSON.stringify(own.body)}`);assert.ok(own.body.ranking.every(row=>!['archived','future','deleted'].includes(row.accountId)));
  const other=await call('read','新店');assert.equal(other.status,['director','trainer'].includes(role)?200:403,`${role} other ${JSON.stringify(other.body)}`);
  const wrongBrand=await call('read','台北','anniu');assert.equal(wrongBrand.status,403,`${role} wrong brand`);
  const targets=await call('read_targets');assert.equal(targets.status,role==='therapist'?403:200,`${role} targets ${JSON.stringify(targets.body)}`);if(role!=='therapist')assert.deepEqual(targets.body.employees.map(e=>e.accountId),['therapist']);
  if(role==='director') {
   const closeRef=db.doc(`${base}/activity_sales/v1/plans/close-test`);
   async function planCall(action,extra={}){const response=await fetch(`http://${process.env.FUNCTIONS_EMULATOR_HOST}/${project}/us-central1/manageActivityPlan`,{method:'POST',headers:{'Content-Type':'application/json',Authorization:`Bearer ${token}`},body:JSON.stringify({action,brandId:'cyj',planId:'close-test',actor,...extra})});return {status:response.status,body:await response.json()}}
   const missing=await planCall('close_published',{expectedRevision:1});assert.equal(missing.status,409,JSON.stringify(missing.body));assert.equal(missing.body.code,'closure_reports_incomplete');
   await closeRef.collection('quantities').doc('day').set({brandId:'cyj',planId:'close-test',storeId:'台北',operationalDate:'2020-01-01',quantity:0,revision:1});
   const closed=await planCall('close_published',{expectedRevision:1});assert.equal(closed.status,200,JSON.stringify(closed.body));
   const proposed=await planCall('propose_close_revision',{expectedRevision:2,requestId:'revision_request_123',correction:{key:'台北|2020-01-01',quantity:3,reason:'isolated correction'}});assert.equal(proposed.status,200,JSON.stringify(proposed.body));
   const approved=await planCall('approve_close_revision',{expectedRevision:2,requestId:'revision_request_123'});assert.equal(approved.status,200,JSON.stringify(approved.body));
   const [v1,v2]=await Promise.all([closeRef.collection('closures').doc('v1').get(),closeRef.collection('closures').doc('v2').get()]);assert.equal(v1.data().snapshot.total,0);assert.equal(v2.data().snapshot.total,3);
  }
  if(role==='store') { const saved=await call('write_targets','台北','cyj',{expectedRevision:0,targets:[{accountId:'therapist',groups:3}]}); assert.equal(saved.status,200,`${role} save ${JSON.stringify(saved.body)}`); assert.equal(saved.body.revision,1); const loaded=await call('read_targets'); assert.equal(loaded.body.employees.find(e=>e.accountId==='therapist').groups,3); }
  if(role==='therapist') assert.equal((await call('write_targets','台北','cyj',{expectedRevision:0,targets:[]})).status,403);
  if(role==='manager') assert.equal((await call('write_targets','台北','cyj',{expectedRevision:0,targets:[]})).status,403);
 }
 for(const brand of ['anniu','yibo']) {
  const root=`brands/${brand}`;const colB=n=>db.collection(`${root}/${n}`);const settings=n=>db.doc(`${root}/settings/${n}`);const planB=db.doc(`${root}/activity_sales/v1/plans/test-plan`);
  await Promise.all([
   settings('permissions').set({store:['activity-plans'],therapist:['activity-plans'],activitySalesActionsByRole:{store:['view','changeTarget'],therapist:['view']}}),
   settings('store_account_data').set({accounts:[{id:'store',name:'store',password:pass,stores:['太平']}]}),
   settings('manager_auth').set({manager:{name:'manager',password:pass}}),
   colB('therapists').doc('therapist').set({id:'therapist',name:'tester',store:'太平',isActive:true,credentialStorageMode:'separated_v1'}),
   colB('therapist_credentials').doc('therapist').set({schemaVersion:'therapist-credential-v1',brandId:brand,therapistId:'therapist',password:pass}),
   ...['store','therapist'].map(role=>colB('account_devices').doc(`${brand}_${role}_${role}`).set({devices:{testdevice:{trusted:true,status:'trusted'}}})),
   planB.set({brandId:brand,name:'demo',status:'published',startDate:'2026-01-01',endDate:'2026-12-31',applicableStoreIds:['太平'],targetGroupsByStoreId:{太平:4},revision:1}),
   planB.collection('personal_quantities').doc('fixture').set({brandId:brand,planId:'test-plan',storeId:'太平',accountId:'therapist',accountName:'tester',operationalDate:'2026-06-01',quantity:2,revision:1})
  ]);
  for(const role of ['store','therapist']) {
   const email=`${brand}-${role}@example.test`;const u=await server.auth().createUser({email,password:pass});await server.auth().setCustomUserClaims(u.uid,{drcyjIdentity:true,identityVersion:'application-identity-v1',brandId:brand,roleId:role,accountId:role});
   const app=initializeApp({projectId:project,apiKey:'demo-key'},`${brand}-${role}`);clients.push(app);const auth=getAuth(app);connectAuthEmulator(auth,`http://${process.env.FIREBASE_AUTH_EMULATOR_HOST}`,{disableWarnings:true});const signed=await signInWithEmailAndPassword(auth,email,pass);const token=await signed.user.getIdToken(true);
   const actor={roleId:role,accountId:role,deviceId:'testdevice',credentialPassword:pass};
   async function call(operation,extra={}) {const response=await fetch(`http://${process.env.FUNCTIONS_EMULATOR_HOST}/${project}/us-central1/manageActivityPersonal`,{method:'POST',headers:{'Content-Type':'application/json',Authorization:`Bearer ${token}`},body:JSON.stringify({operation,brandId:brand,planId:'test-plan',storeId:'太平',actor,...extra})});return {status:response.status,body:await response.json()}}
   if(role==='store') {const saved=await call('write_targets',{expectedRevision:0,targets:[{accountId:'therapist',groups:4}]});assert.equal(saved.status,200,`${brand} target ${JSON.stringify(saved.body)}`)}
   const ranking=await call('read');assert.equal(ranking.status,200,`${brand} ${role} ${JSON.stringify(ranking.body)}`);const row=ranking.body.ranking.find(r=>r.accountId==='therapist');assert.equal(row.reportedQuantity,2);assert.equal(row.target,4);assert.equal(row.achievementRate,0.5);
  }
 }
 async function waitCount(expected){for(let i=0;i<60;i++){const stats=await db.doc('public_info/stats').get();if(stats.exists && stats.data().totalUsers===expected)return;await new Promise(resolve=>setTimeout(resolve,250));}assert.fail(`user count did not become ${expected}`)}
 await Promise.all(['archived','future'].map(id=>col('therapists').doc(id).delete()));
 await waitCount(7);
 await Promise.all([db.doc('brands/anniu/therapists/therapist').delete(),db.doc('brands/anniu/settings/store_account_data').delete(),db.doc('brands/anniu/settings/manager_auth').delete()]);
 await waitCount(4);

});
