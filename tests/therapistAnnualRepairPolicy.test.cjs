'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {decideAnnualMonthRead,makeDirtyState,repairIsDue,REPAIR_INTERVAL_MS}=require('../functions/therapistAnnualRepairPolicy.cjs');
const base={yearMonth:'2026-10',currentYearMonth:'2026-12',summaryAvailable:true,trackingSafe:true,flag:{status:'verified',dirty:false}};
test('已核對歷史月用摘要，當月、整理中、缺資料或失敗使用日報',()=>{assert.equal(decideAnnualMonthRead(base).source,'summary');for(const change of [{yearMonth:'2026-12'},{flag:{status:'dirty',dirty:true}},{flag:{status:'verified',lastMismatchCount:1}},{summaryAvailable:false},{flag:null},{trackingSafe:false}])assert.equal(decideAnnualMonthRead({...base,...change}).source,'reports')});
test('異動後等待至少一分鐘，排程週期為五分鐘而非完成保證',()=>{const now=Date.parse('2026-12-01T00:00:00Z'),flag=makeDirtyState(now);assert.equal(repairIsDue(flag,now+59999),false);assert.equal(repairIsDue(flag,now+60000),true);assert.equal(REPAIR_INTERVAL_MS,300000)});
