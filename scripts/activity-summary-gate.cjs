'use strict';
// Administrative CLI: preview by default; no application credentials are accepted.
const crypto=require('node:crypto');
const {readAll,expectedBuckets}=require('./activity-summary-initialize.cjs');
const {inventoryActivityBuckets}=require('../functions/activitySummaryInitialize.cjs');
const {markerId,usableActivitySummary}=require('../functions/activitySummaryLifecycle.cjs');
const MAX_BUCKETS=150;
function parseArgs(args,env=process.env){
 const out={apply:false};const flags=new Set(['--project','--brand','--plan','--action','--operator','--reason','--confirm']);
 for(let i=0;i<args.length;i++){const f=args[i];if(f==='--apply'||f==='--writer-ready'){const k=f==='--apply'?'apply':'writerReady';if(out[k])throw Error('duplicate_option');out[k]=true;continue}if(!flags.has(f)||!args[i+1]||args[i+1].startsWith('--'))throw Error('invalid_arguments');const k=f.slice(2);if(out[k]!==undefined)throw Error('duplicate_option');out[k]=args[++i]}
 if(!/^[a-z][a-z0-9-]{2,62}$/.test(out.project||'')||!['cyj','anniu','yibo'].includes(out.brand)||!/^[A-Za-z0-9_-]{1,120}$/.test(out.plan||'')||!['enable','disable'].includes(out.action))throw Error('invalid_scope_or_action');
 if(env.FIRESTORE_EMULATOR_HOST&&!/^127\.0\.0\.1:\d+$/.test(env.FIRESTORE_EMULATOR_HOST))throw Error('emulator_must_be_local');
 if(env.FIRESTORE_EMULATOR_HOST&&!out.project.startsWith('demo-'))throw Error('emulator_project_must_be_demo');
 if(!env.FIRESTORE_EMULATOR_HOST&&out.project.startsWith('demo-'))throw Error('demo_project_requires_emulator');
 if(out.apply&&(!out.operator||out.operator.length>80||!out.reason||out.reason.length>300||out.confirm!==`${out.project}/${out.brand}/${out.plan}:${out.action}`||(out.action==='enable'&&!out.writerReady)))throw Error('apply_requires_operator_reason_confirmation_and_writer_readiness');
 return out;
}
const digest=x=>crypto.createHash('sha256').update(JSON.stringify(x)).digest('hex');
const keyOf=(x,kind)=>JSON.stringify([kind,x.storeId,x.month]);
async function changeGate({db,FieldPath,opts,hooks}){
 const brandId=opts.brand,planId=opts.plan,plans=brandId==='cyj'?db.collection('artifacts/default-app-id/public/data/activity_sales/v1/plans'):db.collection('brands').doc(brandId).collection('activity_sales').doc('v1').collection('plans');
 const planRef=plans.doc(planId),initial=await planRef.get();if(!initial.exists)throw Error('plan_missing');const plan=initial.data()||{};if(plan.brandId!==brandId||!['published','closed'].includes(plan.status))throw Error('plan_invalid');
 let scopes=[],expected=new Map(),counts=new Map();
 if(opts.action==='enable'){
  const [storeRecords,personalRecords]=await Promise.all([readAll(planRef.collection('quantities'),FieldPath),readAll(planRef.collection('personal_quantities'),FieldPath)]);
  if([...storeRecords,...personalRecords].some(row=>row.planId!==planId))throw Error('plan_identity_mismatch');
  scopes=inventoryActivityBuckets({plan,brandId,storeRecords,personalRecords});if(!scopes.length||scopes.length>MAX_BUCKETS)throw Error('gate_scope_limit_exceeded');
  expected=expectedBuckets({brandId,planId,storeRecords,personalRecords});for(const row of personalRecords)counts.set(row.storeId,(counts.get(row.storeId)||0)+1);
 }
 if(hooks?.afterInventory)await hooks.afterInventory();
 const auditRef=planRef.collection('summary_gate_audit').doc();
 return db.runTransaction(async tx=>{
  const current=await tx.get(planRef);if(!current.exists||!initial.updateTime||!current.updateTime||!initial.updateTime.isEqual(current.updateTime))throw Error('plan_changed_during_gate_check');
  const data=current.data()||{},before=data.activitySummaryWriterVersion===1?1:0,after=opts.action==='enable'?1:0;
  if(opts.action==='enable'){
   const refs=scopes.flatMap(key=>{const id=markerId(key);return [planRef.collection('summary_state').doc(id),planRef.collection('summary_buckets').doc(id)]});
   const stores=[...new Set(scopes.map(x=>x.storeId))],targets=stores.map(store=>planRef.collection('personal_targets').doc(crypto.createHash('sha256').update(store).digest('hex')));
   const snaps=await Promise.all([...refs,...targets].map(ref=>tx.get(ref)));
   for(let i=0;i<scopes.length;i++){const key=scopes[i],m=snaps[i*2],b=snaps[i*2+1],marker=m.exists?m.data():null,bucket=b.exists?b.data():null;if(!usableActivitySummary(marker,bucket,{...key,brandId,planId})||digest(bucket.rows)!==digest(expected.get(keyOf(key,key.kind))||[]))throw Error('summary_not_reconciled')}
   for(let i=0;i<stores.length;i++){const snap=snaps[refs.length+i],target=snap.exists?snap.data():null,storeId=stores[i];if(!target||target.brandId!==brandId||target.planId!==planId||target.storeId!==storeId||target.summaryCountVersion!==1||target.summarySourceCount!==(counts.get(storeId)||0))throw Error('summary_count_not_certified')}
  }
  const result={projectId:opts.project,brandId,planId,action:opts.action,before,after,bucketCount:scopes.length,writesPerformed:false};
  if(!opts.apply)return result;
  if(before===after)throw Error('gate_already_in_requested_state');
  tx.update(planRef,{activitySummaryWriterVersion:after});
  tx.create(auditRef,{schemaVersion:'activity-summary-gate-audit-v1',brandId,planId,action:opts.action,before,after,operatorLabel:opts.operator,reason:opts.reason,createdAtText:new Date().toISOString(),bucketCount:scopes.length});
  return {...result,writesPerformed:true,auditId:auditRef.id};
 });
}
if(require.main===module){try{const opts=parseArgs(process.argv.slice(2));const admin=require('../functions/node_modules/firebase-admin');const {createRequire}=require('node:module');const {FieldPath}=createRequire(require.resolve('../functions/package.json'))('firebase-admin/firestore');admin.initializeApp({projectId:opts.project});changeGate({db:admin.firestore(),FieldPath,opts}).then(value=>console.log(JSON.stringify(value))).catch(e=>{console.error(e.message);process.exitCode=1}).finally(()=>admin.app().delete())}catch(e){console.error(e.message);process.exitCode=1}}
module.exports={parseArgs,changeGate,MAX_BUCKETS};
