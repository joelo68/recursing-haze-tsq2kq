'use strict';
const test=require('node:test');const assert=require('node:assert/strict');const {spawnSync}=require('node:child_process');
const admin=require('../functions/node_modules/firebase-admin');const project='demo-drcyj-init';
if(process.env.GCLOUD_PROJECT!==project||!/^127\.0\.0\.1:\d+$/.test(process.env.FIRESTORE_EMULATOR_HOST||''))throw Error('dedicated demo required');
admin.initializeApp({projectId:project});const db=admin.firestore(),root=db.doc('artifacts/default-app-id/public/data'),reports=root.collection('therapist_daily_reports'),flags=root.collection('therapist_annual_monthly_flags');
function cli(mode){const r=spawnSync(process.execPath,['scripts/therapist-annual-initialize.cjs','2024','cyj',mode],{cwd:process.cwd(),env:process.env,encoding:'utf8'});assert.equal(r.status,0,r.stderr);return JSON.parse(r.stdout)}
test('初始化計畫唯讀、實際入列可重複且保留既有旗標',async()=>{try{
 await reports.doc('a').set({date:'2024-01-02',therapistId:'a',totalRevenue:100});await reports.doc('b').set({date:'2024/02/03',therapistId:'a',totalRevenue:50});
 await flags.doc('2024-01').set({status:'verified',dirty:false,revision:'existing'});
 const planned=cli('plan');assert.deepEqual(planned.months.map(m=>m.state),['verified','missing']);assert.equal((await flags.doc('2024-02').get()).exists,false);
 const applied=cli('apply');assert.deepEqual(applied.monthsQueued,['2024-02']);assert.equal((await flags.doc('2024-01').get()).data().revision,'existing');
 const repeated=cli('apply');assert.deepEqual(repeated.monthsQueued,[]);
 }finally{for(const c of [reports,flags]){const snap=await c.get();await Promise.all(snap.docs.map(d=>d.ref.delete()))}await admin.app().delete()}});
