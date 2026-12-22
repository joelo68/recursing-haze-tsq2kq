import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {initializeApp,deleteApp} from 'firebase/app';
import {getAuth,connectAuthEmulator,signInAnonymously} from 'firebase/auth';
const require=createRequire(import.meta.url),admin=require('../functions/node_modules/firebase-admin');
const {throttleDocumentId}=require('../functions/loginAttemptThrottle.cjs');
if(!/^127\.0\.0\.1:\d+$/.test(process.env.FIRESTORE_EMULATOR_HOST||'')||!/^127\.0\.0\.1:\d+$/.test(process.env.FIREBASE_AUTH_EMULATOR_HOST||'')||process.env.GCLOUD_PROJECT!=='demo-login-throttle'||process.env.GOOGLE_APPLICATION_CREDENTIALS!=='/dev/null')throw Error('isolated only');
if(!/^127\.0\.0\.1:\d+$/.test(process.env.FUNCTIONS_EMULATOR_HOST||'127.0.0.1:5001'))throw Error('isolated functions required');
admin.initializeApp({projectId:'demo-login-throttle'});const db=admin.firestore(),base='artifacts/default-app-id/public/data',set=id=>db.doc(`${base}/global_settings/${id}`);
const app=initializeApp({projectId:'demo-login-throttle',apiKey:'demo-key'},'client');const auth=getAuth(app);connectAuthEmulator(auth,`http://${process.env.FIREBASE_AUTH_EMULATOR_HOST}`,{disableWarnings:true});
try {
 await Promise.all([set('director_auth').set({accounts:{d:{id:'d',name:'Director',password:'1234',isActive:true}}}),set('trainer_auth').set({accounts:{t:{id:'t',name:'Trainer',password:'1234',isActive:true}}}),set('manager_auth').set({m:{name:'Manager',password:'1234'},other:{name:'Other',password:'1234'}}),set('store_account_data').set({accounts:[{id:'s',name:'Store',password:'1234',stores:['Test Store']}]}),set('security_config').set({deviceApprovalMode:'off',deviceApprovalRoles:['director','trainer','manager','store','therapist']}),db.doc(`${base}/therapists/p`).set({id:'p',name:'Person',store:'Test Store',isActive:true,credentialStorageMode:'separated_v1'}),db.doc(`${base}/therapist_credentials/p`).set({schemaVersion:'therapist-credential-v1',brandId:'cyj',therapistId:'p',password:'1234'})]);
 await signInAnonymously(auth);const token=await auth.currentUser.getIdToken();
 async function login(roleId,accountId,password,deviceId='device-a'){const r=await fetch(`http://${process.env.FUNCTIONS_EMULATOR_HOST || '127.0.0.1:5001'}/demo-login-throttle/us-central1/checkDeviceAccess`,{method:'POST',headers:{'Content-Type':'application/json',Authorization:`Bearer ${token}`},body:JSON.stringify({brandId:'cyj',roleId,accountId,password,deviceInfo:{deviceId},loginLocation:{source:'unknown'}})});return {status:r.status,body:await r.json()}}
 for(const [role,id,alias] of [['director','d','d'],['trainer','t','t'],['manager','m','m'],['store','s','Store'],['therapist','p','p']]) {
  assert.equal((await login(role,id,'wrong')).status,401,role);assert.equal((await login(role,id,'wrong','device-b')).status,401,role);assert.equal((await login(role,alias,'wrong')).status,429,role);
  assert.equal((await login(role,id,'1234','device-b')).status,429,role);assert.equal((await login('manager','other','1234','shared-network')).status,200,role);
  await db.doc(`${base}/login_attempt_throttles/${throttleDocumentId('cyj',role,id)}`).update({waitUntilMs:0});
  const result=await login(role,id,'1234','device-b');assert.equal(result.status,200,`${role} ${JSON.stringify(result.body)}`);assert.equal(result.body.allowed,true,role);
 }
 console.log('isolated endpoints: roles, aliases, multiple devices, shared network, recovery, therapist exemption passed');
}finally{await deleteApp(app);await admin.app().delete()}
