const test = require('node:test');
const assert = require('node:assert/strict');
const {normalizeThresholds,resolveThresholds,replaceCurrentYear,createRewardThresholdHandler} = require('../functions/annualRewardThresholds.cjs');

test('僅接受一至三個遞增的正整數金額', () => {
  assert.deepEqual(normalizeThresholds([100]), [100]);
  assert.deepEqual(normalizeThresholds([100,200,300]), [100,200,300]);
  for (const amounts of [[],[1,2,3,4],[0],[1,1],[200,100],[1.5],[Infinity]]) assert.throws(()=>normalizeThresholds(amounts));
});

test('寫入必須為最高主管且逐次核對金鑰，其他體系不可混用',async()=>{
 let stored={versions:[{effectiveYear:2025,amounts:[100]}]};
 const brandSetting=(_db,brand,name)=>({brand,name,get:async()=>({exists:true,data:()=>name==='permissions'?{therapist:['annual']}:stored})});
 const db={runTransaction:async fn=>fn({get:async ref=>({exists:true,data:()=>ref.name==='master_auth'?{password:'test'}:stored}),set:(_ref,data)=>{stored=data;}})};
 const invoke=async(role,level,key,brand='cyj')=>{
  const handler=createRewardThresholdHandler({db,admin:{},requireAuth:async()=>({ok:true,decoded:{brandId:'cyj',roleId:role,accountId:'a',drcyjIdentity:true}}),validateClaims:()=>({ok:true,mode:'application_identity'}),verifyTrusted:async()=>({ok:true,actorRole:role,actorAccountId:'a',credential:{directorLevel:level}}),verifyTherapist:async()=>({ok:true,actorRole:role,actorAccountId:'a'}),brandSetting,annualPageAllowed:()=>true,assertMasterManagementKey:(_data,value)=>{if(value!=='test'){const e=new Error('invalid');e.code='master_management_key_invalid';throw e;}},now:()=>new Date('2026-06-01T00:00:00Z')});
  return handler({method:'POST',body:{brandId:brand,action:'save',amounts:[200],managementKey:key}},{status(code){this.code=code;return this},json(data){return {status:this.code,data}}});
 };
 assert.equal((await invoke('therapist','','test')).status,403);
 assert.equal((await invoke('director','operation_admin','test')).status,403);
 assert.equal((await invoke('director','super_admin','wrong')).status,403);
 assert.equal((await invoke('director','super_admin','test','anniu')).status,403);
 assert.equal((await invoke('director','super_admin','test')).status,200);
 assert.deepEqual(stored.versions,[{effectiveYear:2025,amounts:[100]},{effectiveYear:2026,amounts:[200]}]);
});
test('各品牌獨立，沿用 CYJ 既有預設且其他品牌未設定', () => {
  assert.deepEqual(resolveThresholds({brandId:'cyj',year:2026}),[13000000,18000000,21000000]);
  assert.equal(resolveThresholds({brandId:'anniu',year:2026}),null);
});
test('本年變更保留歷年，未來沿用最新設定', () => {
  const versions = replaceCurrentYear({versions:[{effectiveYear:2025,amounts:[100]}],currentYear:2026,amounts:[200,300]});
  assert.deepEqual(resolveThresholds({brandId:'anniu',year:2025,versions}),[100]);
  assert.deepEqual(resolveThresholds({brandId:'anniu',year:2026,versions}),[200,300]);
  assert.deepEqual(resolveThresholds({brandId:'anniu',year:2027,versions}),[200,300]);
});
