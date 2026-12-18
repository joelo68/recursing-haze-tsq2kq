'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const {choosePersonalActivitySource}=require('../functions/activitySummaryStrategy.cjs');
test('sparse annual activity chooses detail without extra metadata read',()=>{assert.equal(choosePersonalActivitySource({target:{summaryCountVersion:1,summarySourceCount:3},months:12}),'detail')});
test('dense activity uses summary only when estimated source reads exceed marker and bucket reads',()=>{assert.equal(choosePersonalActivitySource({target:{summaryCountVersion:1,summarySourceCount:25},months:12}),'summary');assert.equal(choosePersonalActivitySource({target:{summaryCountVersion:1,summarySourceCount:24},months:12}),'detail')});
test('uncertified, corrupt and invalid counts always use detail',()=>{for(const target of [null,{summarySourceCount:500},{summaryCountVersion:1,summarySourceCount:-1},{summaryCountVersion:1,summarySourceCount:1.5}])assert.equal(choosePersonalActivitySource({target,months:12}),'detail')});
