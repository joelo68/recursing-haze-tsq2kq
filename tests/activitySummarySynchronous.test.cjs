'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const {prepareSynchronousSummary}=require('../functions/activitySummarySynchronous.cjs');
const {SCHEMA}=require('../functions/activitySummaryLifecycle.cjs');
const scope={kind:'personal',storeId:'A',month:'2026-01'},brandId='cyj',planId='p';
const marker={schemaVersion:SCHEMA,...scope,brandId,planId,dirty:false,token:'old'};
const prior={brandId,planId,storeId:'A',accountId:'x',accountName:'X',operationalDate:'2026-01-10',quantity:3,revision:1};
const row={brandId,planId,storeId:'A',accountId:'x',accountName:'X',month:'2026-01',minDate:'2026-01-10',maxDate:'2026-01-10',quantity:3,reportCount:1};
const bucket={schemaVersion:SCHEMA,...scope,brandId,planId,sourceToken:'old',complete:true,rows:[row]};
function run(change={}){return prepareSynchronousSummary({marker,bucket,previous:prior,next:{...prior,quantity:5,revision:2},brandId,planId,scope,...change})}
test('overwrite adjusts the existing total and rotates the verified token',()=>{const r=run();assert.equal(r.bucket.rows[0].quantity,5);assert.equal(r.bucket.rows[0].reportCount,1);assert.equal(r.marker.dirty,false);assert.equal(r.marker.token,r.bucket.sourceToken);assert.notEqual(r.marker.token,'old')});
test('new zero report is counted separately from missing',()=>{const r=run({previous:null,next:{...prior,accountId:'y',accountName:'Y',quantity:0}});assert.equal(r.bucket.rows.find(x=>x.accountId==='y').quantity,0);assert.equal(r.bucket.rows.find(x=>x.accountId==='y').reportCount,1)});
test('uncertain data remains fallback rather than trusting an inaccurate aggregate',()=>{for(const change of [{marker:{...marker,dirty:true}},{bucket:{...bucket,sourceToken:'wrong'}},{bucket:{...bucket,rows:[]}},{next:{...prior,accountName:'renamed',quantity:5,revision:2}},{previous:{...prior,quantity:8}},{next:{...prior,quantity:Number.MAX_SAFE_INTEGER+1}}])assert.equal(run(change),null)});
