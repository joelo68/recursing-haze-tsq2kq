import test from 'node:test';import assert from 'node:assert/strict';import {createRequire} from 'node:module';
import {initializeApp,deleteApp} from 'firebase/app';import {getAuth,connectAuthEmulator,signInWithCustomToken,signInAnonymously} from 'firebase/auth';
import {getFirestore,connectFirestoreEmulator,doc,getDoc,setDoc,terminate} from 'firebase/firestore';
const require=createRequire(import.meta.url),admin=require('../functions/node_modules/firebase-admin'),project=process.env.GCLOUD_PROJECT||'demo-drcyj-ci';
if(!['demo-drcyj-ci','demo-drcyj-annual-rules'].includes(project)||!/^127\.0\.0\.1:\d+$/.test(process.env.FIRESTORE_EMULATOR_HOST||'')||!/^127\.0\.0\.1:\d+$/.test(process.env.FIREBASE_AUTH_EMULATOR_HOST||''))throw Error('dedicated demo required');
admin.initializeApp({projectId:project});const adb=admin.firestore(),app=initializeApp({projectId:project,apiKey:'demo'}),auth=getAuth(app);connectAuthEmulator(auth,`http://${process.env.FIREBASE_AUTH_EMULATOR_HOST}`,{disableWarnings:true});const db=getFirestore(app);connectFirestoreEmulator(db,'127.0.0.1',Number(process.env.FIRESTORE_EMULATOR_HOST.split(':')[1]));
test('月彙整與標記不得由瀏覽器直接讀寫，各角色皆由後端授權',async()=>{try{
 const paths=['artifacts/default-app-id/public/data/therapist_annual_monthly_summaries/2026-01','artifacts/default-app-id/public/data/therapist_annual_monthly_flags/2026-01','brands/anniu/therapist_annual_monthly_summaries/2026-01','brands/anniu/therapist_annual_monthly_flags/2026-01'];
 await Promise.all(paths.map(p=>adb.doc(p).set({fixture:true})));
 for(const role of ['director','trainer','manager','store','therapist'])for(const brandId of ['cyj','anniu']){
  const token=await admin.auth().createCustomToken(`${role}-${brandId}`,{drcyjIdentity:true,identityVersion:'application-identity-v1',brandId,roleId:role,accountId:'fixture'});await signInWithCustomToken(auth,token);
  for(const path of paths){await assert.rejects(getDoc(doc(db,path)),e=>e.code==='permission-denied');await assert.rejects(setDoc(doc(db,path),{fixture:false}),e=>e.code==='permission-denied')}
 }
 await signInAnonymously(auth);for(const path of paths)await assert.rejects(getDoc(doc(db,path)),e=>e.code==='permission-denied');
 }finally{await Promise.all(['artifacts/default-app-id/public/data/therapist_annual_monthly_summaries/2026-01','artifacts/default-app-id/public/data/therapist_annual_monthly_flags/2026-01','brands/anniu/therapist_annual_monthly_summaries/2026-01','brands/anniu/therapist_annual_monthly_flags/2026-01'].map(p=>adb.doc(p).delete()));await terminate(db);await deleteApp(app);await admin.app().delete()}});
