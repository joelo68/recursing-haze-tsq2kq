'use strict';
if(!/^127\.0\.0\.1:\d+$/.test(process.env.FIRESTORE_EMULATOR_HOST||'')||process.env.GCLOUD_PROJECT!=='demo-login-throttle'||process.env.GOOGLE_APPLICATION_CREDENTIALS!=='/dev/null')throw Error('isolated emulator required');
const assert=require('node:assert/strict');
const admin=require('../functions/node_modules/firebase-admin');
const {verifyWithLoginThrottle}=require('../functions/loginAttemptThrottle.cjs');
admin.initializeApp({projectId:process.env.GCLOUD_PROJECT});const db=admin.firestore();
(async()=>{
 let clock=Date.now();const suffix=String(clock);const request=(roleId,accountId,ok=false,brandId='cyj')=>verifyWithLoginThrottle({db,brandId,roleId,accountId:`${accountId}_${suffix}`,now:()=>clock,verify:async()=>ok?{ok:true,accountId}:{ok:false,reason:'wrong_password'}});
 for(const role of ['director','trainer','manager','store','therapist']){
  assert.equal((await request(role,role)).retryAfterSeconds,0);assert.equal((await request(role,role)).retryAfterSeconds,0);assert.equal((await request(role,role)).retryAfterSeconds,60);
  assert.equal((await request(role,role,true)).throttled,true);
  assert.equal((await request(role,`${role}_other`,true)).credential.ok,true);
  assert.equal((await request(role,role,true,'anniu')).credential.ok,true);
 }
 clock+=60_001;
 assert.equal((await request('manager','manager')).retryAfterSeconds,300);
 clock+=300_001;assert.equal((await request('manager','manager')).retryAfterSeconds,900);
 clock+=900_001;assert.equal((await request('manager','manager',true)).credential.ok,true);
 assert.equal((await request('manager','manager')).retryAfterSeconds,0);
 const concurrent=await Promise.all(Array.from({length:5},()=>request('store','concurrent')));
 assert.equal(concurrent.filter(r=>r.credential).length,3);assert.equal(concurrent.filter(r=>r.throttled).length,2);
 console.log('isolated: all roles, account/brand separation, automatic recovery, escalation and concurrent devices passed');await admin.app().delete();
})().catch(async e=>{console.error(e);await admin.app().delete();process.exitCode=1});
