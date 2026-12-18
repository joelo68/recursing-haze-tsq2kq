import assert from 'node:assert/strict';
import {initializeApp,deleteApp} from 'firebase/app';
import {getAuth,connectAuthEmulator,signInWithEmailAndPassword} from 'firebase/auth';
if(process.env.FIREBASE_AUTH_EMULATOR_HOST!=='127.0.0.1:39180'||process.env.FUNCTIONS_EMULATOR_HOST!=='127.0.0.1:35180'||process.env.GOOGLE_CLOUD_PROJECT!=='demo-drcyj-personal-v370'||process.env.GOOGLE_APPLICATION_CREDENTIALS!=='/dev/null')throw Error('isolated emulator required');
const project='demo-drcyj-personal-v370',pass='local-fixture-pass';
for(const role of ['director','trainer','manager','store','therapist']){
 const app=initializeApp({projectId:project,apiKey:'demo-key'},`enabled-${role}`);const auth=getAuth(app);connectAuthEmulator(auth,'http://127.0.0.1:39180',{disableWarnings:true});const user=await signInWithEmailAndPassword(auth,`${role}@example.test`,pass);const token=await user.user.getIdToken(true);
 const actor={roleId:role,accountId:role,deviceId:'testdevice',credentialPassword:pass};
 const body=role==='therapist'?{operation:'read',storeId:'台北'}:{operation:'read_many',storeIds:['台北']};
 const r=await fetch('http://127.0.0.1:35180/demo-drcyj-personal-v370/us-central1/manageActivityPersonal',{method:'POST',headers:{'Content-Type':'application/json',Authorization:`Bearer ${token}`},body:JSON.stringify({...body,brandId:'cyj',planId:'test-plan',actor})});const value=await r.json();assert.equal(r.status,200,`${role}: ${JSON.stringify(value)}`);
 const wrong=await fetch('http://127.0.0.1:35180/demo-drcyj-personal-v370/us-central1/manageActivityPersonal',{method:'POST',headers:{'Content-Type':'application/json',Authorization:`Bearer ${token}`},body:JSON.stringify({...body,brandId:'anniu',planId:'test-plan',actor})});assert.equal(wrong.status,403,`${role} cross brand`);
 const otherBody=role==='therapist'?{operation:'read',storeId:'新店'}:{operation:'read_many',storeIds:['新店']};const other=await fetch('http://127.0.0.1:35180/demo-drcyj-personal-v370/us-central1/manageActivityPersonal',{method:'POST',headers:{'Content-Type':'application/json',Authorization:`Bearer ${token}`},body:JSON.stringify({...otherBody,brandId:'cyj',planId:'test-plan',actor})});assert.equal(other.status,['director','trainer','manager'].includes(role)?200:403,`${role} other store`);
 if(role==='manager'){const target=await fetch('http://127.0.0.1:35180/demo-drcyj-personal-v370/us-central1/manageActivityPersonal',{method:'POST',headers:{'Content-Type':'application/json',Authorization:`Bearer ${token}`},body:JSON.stringify({operation:'read_targets',storeId:'新店',brandId:'cyj',planId:'test-plan',actor})});assert.equal(target.status,403,'delegation must not grant target editing');}
 console.log(`${role}: own scope and other-store rules correct; denied other brand`);await deleteApp(app);
}
