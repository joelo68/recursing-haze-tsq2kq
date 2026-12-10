import {canReadSmartForecast} from '../src/utils/forecastPermission.mjs';
import {saveEmulatorDocuments} from '../scripts/private-forecast/save-emulator.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {initializeApp,deleteApp} from 'firebase/app';
import {getAuth,connectAuthEmulator,signInWithCustomToken,signInAnonymously} from 'firebase/auth';
import {getFirestore,connectFirestoreEmulator,doc,getDoc,setDoc,terminate} from 'firebase/firestore';
const require=createRequire(import.meta.url), admin=require('../functions/node_modules/firebase-admin');
const projectId=process.env.GCLOUD_PROJECT || 'demo-drcyj-private-forecast';
if (!['demo-drcyj-private-forecast','demo-drcyj-ci'].includes(projectId)) throw Error('demo projects only');
if (!process.env.FIRESTORE_EMULATOR_HOST || !process.env.FIREBASE_AUTH_EMULATOR_HOST || !process.env.FIRESTORE_EMULATOR_HOST.startsWith('127.0.0.1:') || !process.env.FIREBASE_AUTH_EMULATOR_HOST.startsWith('127.0.0.1:')) throw Error('local emulators required');
admin.initializeApp({projectId}); const adb=admin.firestore();
const app=initializeApp({projectId,apiKey:'demo-test'});const auth=getAuth(app);connectAuthEmulator(auth,`http://${process.env.FIREBASE_AUTH_EMULATOR_HOST}`,{disableWarnings:true});const db=getFirestore(app);const [host,port]=process.env.FIRESTORE_EMULATOR_HOST.split(':');connectFirestoreEmulator(db,host,Number(port));
async function login(roleId,directorLevel='',brandId='cyj',master=false) {const token=await admin.auth().createCustomToken(`fake-${roleId}-${directorLevel}-${brandId}`,{drcyjIdentity:true,identityVersion:'application-identity-v1',brandId,roleId,accountId:'synthetic',...(directorLevel?{directorLevel}:{}),...(master?{isMasterCredential:true}:{})});await signInWithCustomToken(auth,token);}
async function allowed(path){assert.equal((await getDoc(doc(db,path))).exists(),true)}
async function denied(p){await assert.rejects(p,e=>e.code==='permission-denied')}
test('private backtest enforces configured role, brand and read-only permissions',async()=>{
 const legacy='artifacts/default-app-id/public/data/';const cyj=legacy+'projection_private_backtest/2026', anniu='brands/anniu/projection_private_backtest/2026';
 const fixture={schemaVersion:'private-forecast-backtest-v1',brandId:'cyj',year:'2026',primaryMonths:{'2026-05':{brandId:'cyj',yearMonth:'2026-05',cash:123,accrual:456}},supplementalMonths:{}}; await saveEmulatorDocuments(adb,[fixture],projectId);await saveEmulatorDocuments(adb,[fixture],projectId);await assert.rejects(saveEmulatorDocuments(adb,[{...fixture,year:'2026',primaryMonths:{}}],projectId),/conflict/); await adb.doc(anniu).set({synthetic:true});
 const none={directorLevels:{operation_admin:[],finance_admin:[],viewer:[]},trainer:[],manager:[],store:[],therapist:[]};
 await adb.doc(legacy+'global_settings/permissions').set(none); await adb.doc('brands/anniu/settings/permissions').set(none);
 await signInAnonymously(auth);await denied(getDoc(doc(db,cyj)));
 await login('director','viewer','cyj',true);await denied(getDoc(doc(db,cyj)));await login('director','viewer','cyj',false);await denied(getDoc(doc(db,cyj)));await login('director','super_admin');await allowed(cyj);assert.equal((await getDoc(doc(db,cyj))).data().primaryMonths['2026-05'].cash,123);await denied(getDoc(doc(db,anniu)));await denied(setDoc(doc(db,cyj),{synthetic:false}));
 for (const level of ['operation_admin','finance_admin','viewer']) {await login('director',level);await denied(getDoc(doc(db,cyj))); await adb.doc(legacy+'global_settings/permissions').set({...none,directorLevels:{...none.directorLevels,[level]:['smart-forecast']}});await allowed(cyj);await adb.doc(legacy+'global_settings/permissions').set(none);await denied(getDoc(doc(db,cyj)));}
 for (const role of ['trainer','manager','store','therapist']) {await login(role);await denied(getDoc(doc(db,cyj)));await adb.doc(legacy+'global_settings/permissions').set({...none,[role]:['smart-forecast']});await allowed(cyj);await denied(getDoc(doc(db,anniu)));await adb.doc(legacy+'global_settings/permissions').set(none);await denied(getDoc(doc(db,cyj)));}
 await login('director','super_admin','anniu');await allowed(anniu);await denied(getDoc(doc(db,cyj)));
 // Compare the page policy with the actual Rules engine across missing,
 // malformed, denied and explicitly granted configurations for every role.
 const pref=adb.doc(legacy+'global_settings/permissions');
 const cases=[null,{}, {directorLevels:null}, {directorLevels:'bad'}, {directorLevels:[]},
  {directorLevels:{operation_admin:'smart-forecast',finance_admin:null,viewer:{}}},
  {directorLevels:{operation_admin:['smart-forecast'],finance_admin:['smart-forecast'],viewer:['smart-forecast']},trainer:['smart-forecast'],manager:['smart-forecast'],store:['smart-forecast'],therapist:['smart-forecast']},
  {directorLevels:{operation_admin:[],finance_admin:[],viewer:[]},trainer:'smart-forecast',manager:null,store:{},therapist:[]}];
 const actors=[['director','super_admin',false],['director','operation_admin',false],['director','finance_admin',false],['director','viewer',false],...['trainer','manager','store','therapist'].map(r=>[r,'',false])];
 for(const setting of cases){if(setting===null)await pref.delete();else await pref.set(setting);
  for(const [role,level,master] of actors){await login(role,level,'cyj',master); const uid=auth.currentUser.uid;
   const identity={version:'application-identity-v1',uid,brandId:'cyj',roleId:role,accountId:'synthetic',directorLevel:level,isMasterCredential:false};
   const context={status:'ready',brandId:'cyj',principalKey:`${uid}:cyj:${role}:synthetic`,documentExists:setting!==null};
   const expected=canReadSmartForecast({identity,brandId:'cyj',roleId:role,permissionContext:context,permissions:setting || {}});
   if(expected) await allowed(cyj);else await denied(getDoc(doc(db,cyj)));
  }
 }
 console.log('PASS page and rules agree across 64 role/configuration combinations');

 await terminate(db);await deleteApp(app);await admin.app().delete();
});
