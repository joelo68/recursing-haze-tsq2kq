'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { buildRanking } = require('../functions/therapistRanking.cjs');
const row = (id,a,b=0,reported=1) => ({therapistId:id,therapistName:id,months:[{month:1,revenue:a,reportCount:reported},{month:2,revenue:b,reportCount:reported}]});
const rows = [row('a',100,0),row('b',80,40),row('c',80,40),row('d',0,0,0)];
test('calculates period first, ties share a rank, and unreported people are excluded',()=>{
 const result=buildRanking({rows,startMonth:1,endMonth:2,roleId:'director',accountId:'boss',allowedTherapistIds:null});
 assert.equal(result.count,3); assert.deepEqual(result.entries.map(r=>[r.therapistId,r.rank]),[['b',1],['c',1],['a',3]]);
});
test('scope filters after whole-brand ranking',()=>{
 const result=buildRanking({rows,startMonth:1,endMonth:2,roleId:'store',accountId:'boss',allowedTherapistIds:new Set(['a'])});
 assert.equal(result.count,3); assert.deepEqual(result.entries.map(r=>[r.therapistId,r.rank]),[['a',3]]);
});
test('all supervisory roles receive only their authorized entries',()=>{
 for(const roleId of ['store','manager','director','trainer']) {
  const allowedTherapistIds=['store','manager'].includes(roleId)?new Set(['a']):null;
  const result=buildRanking({rows,startMonth:1,endMonth:2,roleId,accountId:'viewer',allowedTherapistIds});
  assert.deepEqual(result.entries.map(r=>r.therapistId),allowedTherapistIds?['a']:['b','c','a']);
 }
});
test('therapist receives only own rank and total, never another person',()=>{
 const result=buildRanking({rows,startMonth:1,endMonth:2,roleId:'therapist',accountId:'a'});
 assert.deepEqual(result,{count:3,ownRank:3});
});
test('fails closed for invalid periods and missing manager scope',()=>{
 assert.throws(()=>buildRanking({rows,startMonth:0,endMonth:12,roleId:'therapist',accountId:'a'}));
 assert.throws(()=>buildRanking({rows,startMonth:1,endMonth:12,roleId:'manager',accountId:'m'}));
});
