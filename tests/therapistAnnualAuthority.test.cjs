const test = require('node:test');
const assert = require('node:assert/strict');
const { createTherapistAnnualHandler } = require('../functions/therapistAnnualAuthority.cjs');
const records = [{date:'2026-01-03',therapistId:'a',therapistName:'甲',totalRevenue:100},{date:'2026-02-03',therapistId:'b',therapistName:'乙',totalRevenue:200},{date:'2025-01-03',therapistId:'a',therapistName:'甲',totalRevenue:900}];
function harness({role='therapist', account='a', page=true, trusted=true, brand='cyj', noReports=false, annualSummaryReader, annualMonthlyReader}={}) {
 const decoded={brandId:brand,roleId:role,accountId:account,drcyjIdentity:true};
 const settings={permissions:{therapist:page?['annual']:[],manager:['annual']},org_structure:{managers:{北:['A']}},store_account_data:{accounts:[]}};
 const collection=(db,brandId,name)=>({
   doc(id){ return {get:async()=>({exists:id==='a_2026',data:()=>({monthlyTargets:{1:'400',2:'0'}})})}; },
   where(field,op,value){ let filters=[[field,op,value]]; const q={where(f,o,v){filters.push([f,o,v]);return q},limit(){return q},async get(){if(name==='therapist_daily_reports' && filters.some(([f])=>f==='therapistId') && filters.some(([f])=>f==='date')) throw Error('missing_composite_index');return {docs:(name==='therapist_daily_reports'&&!noReports?records:[]).filter(r=>filters.every(([f,o,v])=>o==='=='?r[f]===v:o==='>='?r[f]>=v:o==='<='?r[f]<=v:true)).map(r=>({data:()=>r}))}}};return q;},
   async get(){return {docs:name === 'therapists' ? ['a','b'].map(id=>({id,data:()=>({name:id})})) : []}}
 });
 const handler=createTherapistAnnualHandler({db:{},admin:{},requireAuth:async()=>({ok:true,decoded}),validateClaims:()=>({ok:true,mode:'application_identity'}),verifyTrusted:async()=>({ok:trusted,actorRole:role,actorAccountId:account,actorName:account,credential:{directorLevel:'super_admin'}}),verifyTherapist:async()=>({ok:trusted,actorRole:role,actorAccountId:account,actorName:account}),brandSetting:(db,b,id)=>({get:async()=>({exists:!!settings[id],data:()=>settings[id]})}),brandCollection:collection,annualSummaryReader,annualMonthlyReader});
 const call=async body=>{let status;const res={status(x){status=x;return this},json(json){return {status,json}}};return handler({method:'POST',body:{brandId:'cyj',year:'2026',actor:{},...body}},res)};
 return {call};
}
test('已授權管理師不需組合索引，只回傳本人所選年度及個人月目標',async()=>{const r=await harness().call();assert.equal(r.status,200);assert.deepEqual(r.json.rows.map(x=>x.therapistId),['a']);assert.equal(r.json.rows[0].totalRevenue,100);assert.equal(r.json.rows[0].months[0].target,400);assert.equal(r.json.rows[0].months[1].target,0);assert.equal(r.json.rows[0].months[2].target,null);});
test('頁面未開放、裝置未驗證及跨品牌皆拒絕',async()=>{for(const c of [{page:false},{trusted:false},{brand:'anniu'}]) assert.equal((await harness(c).call()).status,403)});
test('拒絕使用者自行指定其他人',async()=>{assert.equal((await harness().call({accountId:'b'})).status,400)});
test('排名端點只回傳管理師本人名次，並拒絕跨體系與額外參數',async()=>{
 const rows=[{therapistId:'a',therapistName:'甲',months:[{month:1,revenue:100,reportCount:1}]},{therapistId:'b',therapistName:'乙',months:[{month:1,revenue:200,reportCount:1}]}];
 const annualMonthlyReader=async args=>{assert.equal(args.brandId,'cyj');assert.equal(args.roleId,'director');return rows};
 const ranking={startMonth:1,endMonth:1};
 const r=await harness({annualMonthlyReader}).call({ranking});
 assert.equal(r.status,200);assert.deepEqual(r.json.ranking,{count:2,ownRank:2});
 assert.equal((await harness({annualMonthlyReader,brand:'anniu'}).call({ranking})).status,403);
 assert.equal((await harness({annualMonthlyReader}).call({ranking:{...ranking,therapistId:'b'}})).status,400);
 assert.equal((await harness({annualMonthlyReader,page:false}).call({ranking})).status,403);
});

function managerHarness({ delegations = [], permission = true, targetOnly = false, annualMonthlyReader, extraProfiles = [] } = {}) {
 const decoded={brandId:'cyj',roleId:'manager',accountId:'北',drcyjIdentity:true};
 const settings={permissions:{manager:permission?['annual']:[]},org_structure:{managers:{北:['A'],南:['B']}},store_account_data:{accounts:[]}};
 const docs={management_delegations:delegations,therapists:[{id:'a',store:'A'},{id:'b',store:'B'},...(targetOnly?[{id:'c',name:'丙',store:'A'},{id:'d',name:'丁',store:'B'}]:[]), ...extraProfiles],therapist_daily_reports:[{date:'2026-01-01',therapistId:'a',storeName:'B',therapistName:'甲',totalRevenue:100},{date:'2026-02-01',therapistId:'b',storeName:'B',therapistName:'乙',totalRevenue:200}]};
 const brandCollection=(db,brand,name)=>{
  const q={where(){return q},limit(){return q},doc(id){return {get:async()=>({exists:targetOnly && ['c_2026','d_2026'].includes(id),data:()=>({monthlyTargets:{1:'500'}})})}},async get(){return {docs:docs[name].map((item,i)=>({id:item.id||String(i),data:()=>item}))}}};return q;
 };
 const handler=createTherapistAnnualHandler({db:{},admin:{},requireAuth:async()=>({ok:true,decoded}),validateClaims:()=>({ok:true,mode:'application_identity'}),verifyTrusted:async()=>({ok:true,actorRole:'manager',actorAccountId:'北',actorName:'北'}),verifyTherapist:async()=>({ok:false}),brandSetting:(db,b,id)=>({get:async()=>({exists:true,data:()=>settings[id]})}),brandCollection,annualMonthlyReader,now:()=>new Date('2026-12-15T05:00:00Z')});
 return async(ranking)=>handler({method:'POST',body:{brandId:'cyj',year:'2026',actor:{},...(ranking ? {ranking} : {})}},{status(x){this.code=x;return this},json(data){return {status:this.code,data}}});
}
test('主管實際讀取僅回傳所屬人員，仍包含其跨店業績',async()=>{const r=await managerHarness()();assert.equal(r.status,200);assert.deepEqual(r.data.rows.map(x=>[x.therapistId,x.totalRevenue]),[['a',100]]);});
test('有效委派開放人員，過期或未授權不得讀取',async()=>{const delegation={id:'d',delegateRole:'manager',delegateId:'北',principalRole:'manager',principalName:'南',scopeMode:'selected_stores',storeNames:['B'],status:'active',startDate:'2026-12-01',endDate:'2026-12-31',permissions:{viewOperations:true}};const yes=await managerHarness({delegations:[delegation]})();assert.deepEqual(yes.data.rows.map(x=>x.therapistId),['a','b']);const no=await managerHarness({delegations:[{...delegation,endDate:'2026-12-14'}]})();assert.deepEqual(no.data.rows.map(x=>x.therapistId),['a']);assert.equal((await managerHarness({permission:false})()).status,403);});
test('有目標但沒有日報的人員仍顯示，範圍外人員不顯示',async()=>{const r=await managerHarness({targetOnly:true})();assert.equal(r.status,200);assert.deepEqual(r.data.rows.map(x=>x.therapistId),['a','c']);const person=r.data.rows[1];assert.equal(person.therapistName,'丙');assert.equal(person.months[0].target,500);assert.equal(person.months[0].reportCount,0);});
test('管理師本人有目標但沒有日報仍顯示',async()=>{const r=await harness({account:'a',noReports:true}).call();assert.equal(r.status,200);assert.equal(r.json.rows[0].months[0].target,400);assert.equal(r.json.rows[0].months[0].reportCount,0);});

test('隔離候選摘要透過原有後端授權及目標組裝，過期或讀取失敗時回退',async()=>{
 const {buildMonthlyCandidate}=require('../functions/therapistAnnualSummary.cjs');
 const {verifyHistory}=require('../functions/therapistAnnualSummaryGate.cjs');
 const summaries=buildMonthlyCandidate({year:'2026',reports:records});
 const verified=verifyHistory({year:'2026',reports:records,summaries});
 const manifest={year:'2026',schema:'annual-monthly-v1',verified:true,sourceRevision:'r1',summaryCount:summaries.length,digest:verified.digest};
 const valid=await harness({annualSummaryReader:async()=>({summaries,manifest,sourceRevision:'r1',trackingEnforced:true})}).call();
 assert.equal(valid.status,200);assert.deepEqual(valid.json.rows.map(r=>r.therapistId),['a']);assert.equal(valid.json.rows[0].totalRevenue,100);assert.equal(valid.json.rows[0].months[0].target,400);
 for(const read of [async()=>({summaries,manifest,sourceRevision:'r2'}),async()=>{throw Error('offline')}]) {const r=await harness({annualSummaryReader:read}).call();assert.equal(r.status,200);assert.equal(r.json.rows[0].totalRevenue,100);assert.equal(r.json.rows[0].months[0].target,400)}
 assert.equal((await harness({page:false,annualSummaryReader:async()=>({summaries,manifest,sourceRevision:'r1'})}).call()).status,403);
});

test('排名先計算全體系，區長只見管理或有效委派人員',async()=>{
 const rows=[{therapistId:'a',therapistName:'甲',months:[{month:1,revenue:100,reportCount:1}]},{therapistId:'b',therapistName:'乙',months:[{month:1,revenue:200,reportCount:1}]}];
 const annualMonthlyReader=async args=>{assert.equal(args.brandId,'cyj');return rows};
 const ranking={startMonth:1,endMonth:1};
 const base=await managerHarness({annualMonthlyReader})(ranking);
 assert.equal(base.status,200);assert.deepEqual(base.data.ranking.entries.map(x=>[x.therapistId,x.rank]),[['a',2]]);assert.equal(base.data.ranking.count,2);
 const delegation={id:'d',delegateRole:'manager',delegateId:'北',principalRole:'manager',principalName:'南',scopeMode:'selected_stores',storeNames:['B'],status:'active',startDate:'2026-12-01',endDate:'2026-12-31',permissions:{viewOperations:true}};
 const delegated=await managerHarness({annualMonthlyReader,delegations:[delegation]})(ranking);
 assert.deepEqual(delegated.data.ranking.entries.map(x=>x.therapistId),['b','a']);
 const expired=await managerHarness({annualMonthlyReader,delegations:[{...delegation,endDate:'2026-12-14'}]})(ranking);
 assert.deepEqual(expired.data.ranking.entries.map(x=>x.therapistId),['a']);
});


test('目前上線規則涵蓋舊資料、上線日及停權封存狀態',()=>{
 const {isCurrentlyActiveTherapist:active}=require('../functions/therapistAnnualAuthority.cjs');
 const today='2026-12-15';
 assert.equal(active({},today),true);
 assert.equal(active({onboardDate:'2026/12/16'},today),false);
 assert.equal(active({onboardDate:'2026-12-15'},today),true);
 assert.equal(active({onboardDate:'2026/2/5'},today),true);
 assert.equal(active({resignDate:'2026/2/5'},today),false);
 assert.equal(active({resignDate:'2026-12-15'},today),false);
 for(const profile of [{isResigned:true},{resigned:true},{status:'RESIGNED'},{isActive:false},{status:'封存'},{isDeleted:true}]) assert.equal(active(profile,today),false);
});
test('排名排除封存、未上線及已刪除人員後再計算名次',async()=>{
 const rows=['a','b','c','d','missing'].map((id,i)=>({therapistId:id,therapistName:id,months:[{month:1,revenue:(i+1)*100,reportCount:1}]}));
 const profiles=[{id:'c',store:'A',isResigned:true},{id:'d',store:'A',onboardDate:'2027-01-01'}];
 const result=await managerHarness({annualMonthlyReader:async()=>rows,extraProfiles:profiles})({startMonth:1,endMonth:1});
 assert.equal(result.status,200); assert.equal(result.data.ranking.count,2);
 assert.deepEqual(result.data.ranking.entries.map(x=>[x.therapistId,x.rank]),[['a',2]]);
});
test('年度名單排除不在主檔或已封存的人員，保留有效跨店業績',async()=>{
 const rows=['a','c','missing'].map(id=>({therapistId:id,therapistName:id,months:[{month:1,revenue:100,reportCount:1}]}));
 const result=await managerHarness({annualMonthlyReader:async()=>rows,extraProfiles:[{id:'c',store:'A',status:'封存'}]})();
 assert.equal(result.status,200); assert.deepEqual(result.data.rows.map(x=>x.therapistId),['a']);
});
