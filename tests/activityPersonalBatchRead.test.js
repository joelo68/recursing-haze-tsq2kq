import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const {createPersonalActivityService}=require('../functions/activityPersonalService.cjs');
function fixture({roleId='manager',scope=new Set(['A','B']),brandId='cyj'}={}) {
 const counts={employees:0,targets:0,reports:0};
 const identity={verified:true,brandId,roleId,accountId:'viewer'};
 const plan={brandId:'cyj',status:'published',startDate:'2026-11-01',endDate:'2026-12-31',applicableStoreIds:['A','B']};
 const employees=[{accountId:'a',name:'A staff',storeId:'A',active:true},{accountId:'b',name:'B staff',storeId:'B',active:true}];
 const rows={A:[{brandId:'cyj',planId:'p',storeId:'A',accountId:'a',operationalDate:'2026-11-30',quantity:2},{brandId:'cyj',planId:'p',storeId:'A',accountId:'a',operationalDate:'2026-12-01',quantity:3}],B:[]};
 const tx={verifyIdentity:async()=>identity,readPermissions:async()=>({pageAllowed:true,changeTarget:true}),readScope:async()=>scope,readPlan:async()=>plan,readEmployees:async(_b,store)=>{counts.employees++;return store?employees.filter(e=>e.storeId===store):employees},readTargets:async(_b,_p,store)=>{counts.targets++;return {targets:store==='A'?[{accountId:'a',groups:10}]:[]}},readPersonalReports:async(_b,_p,store)=>{counts.reports++;return rows[store]||[]},saveTargetsAndAudit:async()=>{}};
 const service=createPersonalActivityService({repo:{transaction:async fn=>fn(tx)}});
 return {counts,employees,execute:req=>service.execute({brandId:'cyj',planId:'p',...req},{})};
}
test('batch matches separate stores and reads employee directory once for whole-activity ranking',async()=>{
 const f=fixture();const result=await f.execute({operation:'read_many',storeIds:['A','B']});
 assert.equal(f.counts.employees,1);assert.equal(f.counts.reports,2);assert.equal(result.results[0].ranking[0].reportedQuantity,5);assert.equal(result.results[0].ranking[0].achievementRate,.5);assert.equal(result.results[1].ranking[0].reportedQuantity,null);
 const separate=fixture();const a=await separate.execute({operation:'read',storeId:'A'});const b=await separate.execute({operation:'read',storeId:'B'});assert.deepEqual(result.results,[{storeId:'A',ranking:a.ranking},{storeId:'B',ranking:b.ranking}]);assert.equal(separate.counts.employees,2);
});
test('batch checks every store before reading roster or reports',async()=>{
 const f=fixture({scope:new Set(['A'])});await assert.rejects(f.execute({operation:'read_many',storeIds:['A','B']}),/store_scope_denied/);assert.deepEqual(f.counts,{employees:0,targets:0,reports:0});
});
test('batch preserves brand and role protections and rejects malformed stores',async()=>{
 await assert.rejects(fixture({roleId:'therapist'}).execute({operation:'read_many',storeIds:['A']}),/action_permission_denied/);
 await assert.rejects(fixture({brandId:'anniu'}).execute({operation:'read_many',storeIds:['A']}),/identity_invalid/);
 await assert.rejects(fixture().execute({operation:'read_many',storeIds:['A','A']}),/request_invalid/);
});
test('target reads and writes still use current scoped staff',async()=>{
 const f=fixture();const result=await f.execute({operation:'read_targets',storeId:'A'});assert.deepEqual(result.employees.map(x=>[x.accountId,x.groups]),[['a',10]]);assert.equal(f.counts.employees,1);
});
test('save returns freshly validated roster and detects staff moves',async()=>{
 const f=fixture();await f.execute({operation:'read_targets',storeId:'A'});
 f.employees.push({accountId:'c',name:'New staff',storeId:'A',active:true});
 const saved=await f.execute({operation:'write_targets',storeId:'A',expectedRevision:0,targets:[{accountId:'a',groups:12}]});
 assert.equal(f.counts.employees,2);assert.deepEqual(saved.employees.map(e=>[e.accountId,e.groups]),[['a',12],['c',null]]);assert.equal(saved.revision,1);
 f.employees[0].storeId='B';
 await assert.rejects(f.execute({operation:'write_targets',storeId:'A',expectedRevision:0,targets:[{accountId:'a',groups:12}]}),/personal_target_invalid/);
});
