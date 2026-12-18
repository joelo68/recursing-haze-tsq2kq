'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {SCHEMA,markerId,markActivitySummaryDirty,rebuildActivitySummary,usableActivitySummary}=require('../functions/activitySummaryLifecycle.cjs');
const scope={brandId:'cyj',planId:'plan',storeId:'A',month:'2026-01',kind:'personal'};
const source=[{brandId:'cyj',planId:'plan',storeId:'A',accountId:'p',operationalDate:'2026-01-01',quantity:0}];
test('dirty marker stays in the same transaction and separates scope',()=>{
 let write;const tx={set:(ref,value)=>{write={ref,value}}};const planRef={collection:()=>({doc:id=>id})};
 markActivitySummaryDirty({transaction:tx,planRef,brandId:'cyj',planId:'plan',storeId:'A',operationalDate:'2026-01-02',personal:true});
 assert.equal(write.value.dirty,true);assert.equal(write.value.kind,'personal');assert.equal(write.ref,markerId(scope));assert.notEqual(write.ref,markerId({...scope,kind:'store'}));
});
test('rebuild refuses a concurrent correction and falls back to detail',async()=>{
 let marker={schemaVersion:SCHEMA,...scope,dirty:true,token:'old'}, summary=null;
 const repo={getMarker:async()=>({...marker}),readSource:async()=>{marker={...marker,token:'new'};return source},commitIfToken:async(_key,token,s)=>{if(token!==marker.token)return false;summary=s;marker={...marker,dirty:false};return true}};
 assert.deepEqual(await rebuildActivitySummary({repo,...scope}),{rebuilt:false,reason:'source_changed'});
 assert.equal(usableActivitySummary(marker,summary,scope),false);
 repo.readSource=async()=>source;
 assert.deepEqual(await rebuildActivitySummary({repo,...scope}),{rebuilt:true,count:1});
 assert.equal(usableActivitySummary(marker,summary,scope),true);
 assert.equal(summary.rows[0].quantity,0);assert.equal(summary.rows[0].reportCount,1);
 marker={...marker,dirty:true,token:'third'};assert.equal(usableActivitySummary(marker,summary,scope),false);
});
test('uninitialized or wrong scope cannot be used',async()=>{
 const repo={getMarker:async()=>null,readSource:async()=>{throw Error('unexpected')},commitIfToken:async()=>true};
 assert.equal((await rebuildActivitySummary({repo,...scope})).reason,'marker_missing');
 assert.equal(usableActivitySummary({schemaVersion:SCHEMA,...scope,dirty:false,token:'x'},{schemaVersion:SCHEMA,...scope,brandId:'other',complete:true,sourceToken:'x',rows:[]},scope),false);
});
