'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { buildTherapistAnnualAnalysis } = require('../functions/therapistAnnualAnalysis.cjs');
const { buildMonthlyCandidate, annualFromMonthlyCandidate } = require('../functions/therapistAnnualSummary.cjs');

const reports = [
  {date:'2026-01-01',therapistId:'a',therapistName:'甲',storeName:'A',totalRevenue:100},
  {date:'2026-01-02',therapistId:'a',therapistName:'甲',storeName:'B',totalRevenue:200},
  {date:'2026-02-01',therapistId:'a',therapistName:'甲',storeName:'B',totalRevenue:0},
  {date:'2026-01-01',therapistId:'b',therapistName:'乙',storeName:'B',totalRevenue:400},
  {date:'2025-12-01',therapistId:'a',therapistName:'甲',totalRevenue:900},
];
const opts = {year:'2026',roleId:'director',accountId:'d',allowedTherapistIds:null};
const compare = rows => assert.deepEqual(annualFromMonthlyCandidate({...opts,summaries:buildMonthlyCandidate({year:'2026',reports:rows})}), buildTherapistAnnualAnalysis({...opts,reports:rows}));
test('跨店、零業績與空月份維持原有口徑', () => { compare(reports); const a=annualFromMonthlyCandidate({...opts,summaries:buildMonthlyCandidate({year:'2026',reports})})[0]; assert.equal(a.months[0].revenue,300); assert.equal(a.months[1].reportCount,1); assert.equal(a.months[2].reportCount,0); });
test('補報、修改及刪除後重新建立與日報結果相同', () => { compare([...reports,{date:'2026-01-03',therapistId:'a',therapistName:'甲',storeName:'A',totalRevenue:80}]); compare(reports.map((r,i)=>i===0?{...r,totalRevenue:35}:r)); compare(reports.filter((_,i)=>i!==1)); });
test('本人、主管及委派範圍只取得指定人員', () => { const summaries=buildMonthlyCandidate({year:'2026',reports}); for(const [roleId,accountId,allowed,expected] of [['therapist','a',null,['a']],['manager','north',new Set(['a']),['a']],['store','store',new Set(['a']),['a']],['manager','north',new Set(['a','b']),['a','b']],['trainer','tr',null,['a','b']]]) { assert.deepEqual(annualFromMonthlyCandidate({year:'2026',summaries,roleId,accountId,allowedTherapistIds:allowed}).map(p=>p.therapistId),expected); } });
test('重複或不完整彙整不可當作可靠資料', () => { const summaries=buildMonthlyCandidate({year:'2026',reports}); assert.throws(()=>annualFromMonthlyCandidate({...opts,summaries:[summaries[0],summaries[0]]}),/duplicate/); assert.throws(()=>annualFromMonthlyCandidate({...opts,summaries:[{...summaries[0],reportCount:undefined}]}),/invalid/); });
