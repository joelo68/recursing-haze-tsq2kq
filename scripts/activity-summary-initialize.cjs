'use strict';
// Administrative CLI. Planning is read-only. Apply builds derived records but
// never enables the application summary gate. See docs for rollout prerequisites.
const crypto=require('node:crypto');
const {inventoryActivityBuckets,initializeActivityBuckets}=require('../functions/activitySummaryInitialize.cjs');
const {createActivitySummaryRepository}=require('../functions/activitySummaryRepository.cjs');
const {certifyPersonalSourceCount}=require('../functions/activitySummaryCountCertification.cjs');
const {summarizeActivityRecords}=require('../functions/activitySummaryCore.cjs');
const {usableActivitySummary}=require('../functions/activitySummaryLifecycle.cjs');
const PAGE_SIZE=500, MAX_RECORDS=100000;
function parseArgs(args,env=process.env){
 const opts={mode:'plan'}; const valueFlags=new Set(['--project','--brand','--plan','--confirm']);
 for(let i=0;i<args.length;i++){const flag=args[i];if(flag==='--apply'){if(opts.mode==='apply')throw Error('duplicate_option');opts.mode='apply';continue}if(flag==='--writer-ready'){if(opts.writerReady)throw Error('duplicate_option');opts.writerReady=true;continue}if(!valueFlags.has(flag)||!args[i+1]||args[i+1].startsWith('--'))throw Error('invalid_arguments');const key=flag.slice(2);if(opts[key]!==undefined)throw Error('duplicate_option');opts[key]=args[++i]}
 if(!/^[a-z][a-z0-9-]{2,62}$/.test(opts.project||'')||!['cyj','anniu','yibo'].includes(opts.brand)||!/^[A-Za-z0-9_-]{1,120}$/.test(opts.plan||''))throw Error('usage: --project PROJECT --brand BRAND --plan PLAN [--apply --writer-ready --confirm PROJECT/BRAND/PLAN]');
 if(env.FIRESTORE_EMULATOR_HOST&&!/^127\.0\.0\.1:\d+$/.test(env.FIRESTORE_EMULATOR_HOST))throw Error('emulator_must_be_local');
 if(env.FIRESTORE_EMULATOR_HOST&&!opts.project.startsWith('demo-'))throw Error('emulator_project_must_be_demo');
 if(!env.FIRESTORE_EMULATOR_HOST&&opts.project.startsWith('demo-'))throw Error('demo_project_requires_emulator');
 if(opts.mode==='apply'&&(!opts.writerReady||opts.confirm!==`${opts.project}/${opts.brand}/${opts.plan}`))throw Error('apply_requires_writer_readiness_and_exact_confirmation');
 return opts;
}
async function readAll(collection,FieldPath){
 const rows=[];let last;
 while(true){let q=collection.orderBy(FieldPath.documentId()).limit(PAGE_SIZE);if(last)q=q.startAfter(last);const snap=await q.get();rows.push(...snap.docs.map(d=>d.data()));if(rows.length>MAX_RECORDS)throw Error('inventory_too_broad');if(snap.docs.length<PAGE_SIZE)break;last=snap.docs[snap.docs.length-1]}
 return rows;
}
function digest(value){return crypto.createHash('sha256').update(JSON.stringify(value)).digest('hex')}
function keyOf(row,kind){return JSON.stringify([kind,row.storeId,row.month])}
function expectedBuckets({brandId,planId,storeRecords,personalRecords}){
 const all=[...summarizeActivityRecords(storeRecords,{brandId,planId}),...summarizeActivityRecords(personalRecords,{brandId,planId,personal:true})];const groups=new Map();
 for(const row of all){const key=keyOf(row,row.accountId?'personal':'store');if(!groups.has(key))groups.set(key,[]);groups.get(key).push(row)}
 return groups;
}
async function run({db,FieldPath,opts,hooks}){
 const {project,brand:brandId,plan:planId,mode}=opts;
 const plans=brandId==='cyj'?db.collection('artifacts/default-app-id/public/data/activity_sales/v1/plans'):db.collection('brands').doc(brandId).collection('activity_sales').doc('v1').collection('plans');
 const planRef=plans.doc(planId),initial=await planRef.get();if(!initial.exists)throw Error('plan_missing');const plan=initial.data()||{};if(mode==='apply' && plan.activitySummaryWriterVersion===1)throw Error('existing_summary_gate_must_be_disabled');
 const [storeRecords,personalRecords]=await Promise.all([readAll(planRef.collection('quantities'),FieldPath),readAll(planRef.collection('personal_quantities'),FieldPath)]);
 if([...storeRecords,...personalRecords].some(row=>row.planId!==planId))throw Error('plan_identity_mismatch');
 const scopes=inventoryActivityBuckets({plan,brandId,storeRecords,personalRecords});const expected=expectedBuckets({brandId,planId,storeRecords,personalRecords});
 const result={projectId:project,brandId,planId,mode,sourceCounts:{store:storeRecords.length,personal:personalRecords.length},bucketCount:scopes.length,storeCount:new Set(scopes.map(x=>x.storeId)).size,firstMonth:plan.startDate.slice(0,7),lastMonth:plan.endDate.slice(0,7),sourceDigest:digest([storeRecords,personalRecords]),writesPerformed:false,gateChanged:false};
 if(mode==='plan')return result;
 if(hooks?.afterInventory)await hooks.afterInventory();
 const repo=createActivitySummaryRepository({db,planRef,brandId,planId});const built=await initializeActivityBuckets({repo,scopes});result.writesPerformed=true;
 if(built.some(x=>!x.rebuilt))throw Error('bucket_rebuild_incomplete');
 for(const key of scopes){const state=await repo.readCandidate(key),scope={...key,brandId,planId};if(!usableActivitySummary(state.marker,state.summary,scope)||digest(state.summary.rows)!==digest(expected.get(keyOf(key,key.kind))||[]))throw Error('source_reconciliation_failed')}
 const finalPlan=await planRef.get();if(!finalPlan.exists||!initial.updateTime||!finalPlan.updateTime||!initial.updateTime.isEqual(finalPlan.updateTime))throw Error('plan_changed_during_initialization');
 for(const storeId of [...new Set(scopes.map(x=>x.storeId))]){const months=scopes.filter(x=>x.storeId===storeId&&x.kind==='personal').map(x=>x.month).sort();await certifyPersonalSourceCount({db,planRef,brandId,planId,storeId,months,writerGenerationReady:true})}
 result.reconciledBuckets=scopes.length;result.certifiedStores=new Set(scopes.map(x=>x.storeId)).size;return result;
}
if(require.main===module){
 try{const opts=parseArgs(process.argv.slice(2));const admin=require('../functions/node_modules/firebase-admin');const {createRequire}=require('node:module');const {FieldPath}=createRequire(require.resolve('../functions/package.json'))('firebase-admin/firestore');admin.initializeApp({projectId:opts.project});run({db:admin.firestore(),FieldPath,opts}).then(result=>console.log(JSON.stringify(result))).catch(error=>{console.error(error.message);process.exitCode=1}).finally(()=>admin.app().delete());}catch(error){console.error(error.message);process.exitCode=1}
}
module.exports={parseArgs,readAll,expectedBuckets,run,PAGE_SIZE,MAX_RECORDS};
