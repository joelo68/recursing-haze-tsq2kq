'use strict';
const test=require('node:test');const assert=require('node:assert/strict');
const {readYear}=require('../functions/therapistAnnualDirtyRepair.cjs');
const data=[{date:'2026-01-02',therapistId:'a',totalRevenue:100},{date:'2026/01/03',therapistId:'a',totalRevenue:50},{date:'2025-01-01',therapistId:'a',totalRevenue:900},{date:'2026-01-01',therapistId:'b',totalRevenue:700}];
function fixture(mode='ok'){
 const requests=[];const reports={where(field,op,value){const filters=[[field,op,value]];const q={where(f,o,v){filters.push([f,o,v]);return q},limit(){return q},async get(){requests.push(filters);if(filters.length>1&&mode!=='ok'){const e=Error(mode);e.code=mode==='index'?9:14;throw e}return {docs:data.filter(row=>filters.every(([f,o,v])=>o==='=='?row[f]===v:o==='>='?row[f]>=v:row[f]<=v)).map(row=>({data:()=>row}))}}};return q}};
 const absent=()=>({get:async()=>({exists:false,data:()=>undefined})});
 return {requests,args:{year:'2026',currentMonth:'2026-12',reports,flagRef:absent,summaryRef:absent,roleId:'therapist',accountId:'a',allowedTherapistIds:null}};
}
test('明細僅查詢本人當月標準與斜線日期，排除其他年度與人員',async()=>{const f=fixture();const rows=await readYear(f.args);assert.equal(rows[0].totalRevenue,150);assert.ok(f.requests.every(filters=>filters.some(([f])=>f==='date')&&filters.some(([f,v,x])=>f==='therapistId'&&x==='a')))});
test('缺索引時沿用既有本人資料備援，避免漏算；其他錯誤須顯示失敗',async()=>{const f=fixture('index');assert.equal((await readYear(f.args))[0].totalRevenue,150);assert.equal(f.requests.filter(x=>x.length===1).length,1);await assert.rejects(()=>readYear(fixture('network').args),/network/)});
