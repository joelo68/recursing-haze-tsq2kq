'use strict';
// Explicit administrative entry point. Default is read-only planning; this
// script is not invoked by the application or any deployment hook.
const admin=require('../functions/node_modules/firebase-admin');
const {findHistoricalMonths,queueHistoricalMonths}=require('../functions/therapistAnnualDirtyRepair.cjs');
const [year,brandId,mode='plan']=process.argv.slice(2);
const projectId=String(process.env.GCLOUD_PROJECT||'');
if(!/^\d{4}$/.test(String(year))||!['cyj','anniu','yibo'].includes(brandId)||!['plan','apply'].includes(mode)||!projectId)throw Error('usage: GCLOUD_PROJECT=PROJECT node scripts/therapist-annual-initialize.cjs YEAR BRAND [plan|apply]');
if(mode==='apply' && projectId==='cyjsituation-analysis' && process.env.DRCYJ_ALLOW_HISTORY_INITIALIZATION!=='1')throw Error('production_initialization_not_enabled');
if(process.env.FIRESTORE_EMULATOR_HOST && !/^127\.0\.0\.1:\d+$/.test(process.env.FIRESTORE_EMULATOR_HOST))throw Error('emulator_must_be_local');
admin.initializeApp({projectId});const db=admin.firestore();
const root=brandId==='cyj'?db.doc('artifacts/default-app-id/public/data'):db.collection('brands').doc(brandId);
const currentMonth=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Taipei',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date()).slice(0,7);
const reports=root.collection('therapist_daily_reports'),flagRef=ym=>root.collection('therapist_annual_monthly_flags').doc(ym);
(async()=>{const months=await findHistoricalMonths({year,currentMonth,reports});const existing=await Promise.all(months.map(async ym=>{const snap=await flagRef(ym).get();return {month:ym,state:snap.exists?String(snap.data()?.status||'unknown'):'missing'}}));
 if(mode==='plan'){console.log(JSON.stringify({projectId,brandId,year,mode,months:existing}));}
 else {const result=await queueHistoricalMonths({db,year,currentMonth,reports,flagRef});console.log(JSON.stringify({projectId,brandId,year,mode,monthsFound:result.months.length,monthsQueued:result.queued}));}
 await admin.app().delete();
})().catch(async e=>{console.error(e.message);await admin.app().delete();process.exitCode=1});
