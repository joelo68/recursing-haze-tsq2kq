const test = require('node:test');
const assert = require('node:assert/strict');
const { authorizedPeople } = require('../functions/therapistAnnualScope.cjs');
const common = { permissions: { manager: ['annual'], store: ['annual'], therapist: ['annual'], trainer: ['annual'] }, managers: { 北: ['A'] }, storeAccounts: [{id:'s',name:'店長',stores:['A']}], therapists: [{id:'a',store:'A'},{id:'b',store:'B'},{id:'c',store:'C'}], delegations: [], today:'2026-12-15', normalizeStore: s => String(s||''), resolveDelegationStores: d => d.storeNames };
test('管理師只允許本人；頁面未開放拒絕', () => { assert.deepEqual([...authorizedPeople({...common,roleId:'therapist',accountId:'a'})], ['a']); assert.throws(()=>authorizedPeople({...common,permissions:{},roleId:'therapist',accountId:'a'}),/permission_denied/); });
test('區長與店經理只看到授權門市所屬人員', () => { assert.deepEqual([...authorizedPeople({...common,roleId:'manager',accountId:'北'})],['a']); assert.deepEqual([...authorizedPeople({...common,roleId:'store',accountId:'s'})],['a']); });
test('有效且允許查看營運的委派納入，過期或無查看權限不納入', () => { const d={delegateRole:'manager',delegateId:'北',status:'active',startDate:'2026-12-01',endDate:'2026-12-31',permissions:{viewOperations:true},storeNames:['B']}; assert.deepEqual([...authorizedPeople({...common,roleId:'manager',accountId:'北',delegations:[d]})],['a','b']); assert.deepEqual([...authorizedPeople({...common,roleId:'manager',accountId:'北',delegations:[{...d,endDate:'2026-12-14'}]})],['a']); assert.deepEqual([...authorizedPeople({...common,roleId:'manager',accountId:'北',delegations:[{...d,permissions:{viewOperations:false}}]})],['a']); });
test('受限主管沒有年度頁權限不得看，最高主管通過', () => { assert.throws(()=>authorizedPeople({...common,roleId:'director',accountId:'d',directorLevel:'viewer'}),/permission_denied/); assert.equal(authorizedPeople({...common,roleId:'director',accountId:'d',directorLevel:'super_admin'}),null); });
test('教專與各主管職級依年度頁設定讀取', () => {
  assert.equal(authorizedPeople({...common,roleId:'trainer',accountId:'t'}),null);
  assert.throws(()=>authorizedPeople({...common,roleId:'trainer',accountId:'t',permissions:{trainer:[]}}),/permission_denied/);
  for (const level of ['operation_admin','finance_admin','viewer']) {
    assert.equal(authorizedPeople({...common,roleId:'director',accountId:'d',directorLevel:level,permissions:{directorLevels:{[level]:['annual']}}}),null);
    assert.throws(()=>authorizedPeople({...common,roleId:'director',accountId:'d',directorLevel:level,permissions:{directorLevels:{[level]:[]}}}),/permission_denied/);
  }
});
test('店經理有效委派、過期委派及無查看權限', () => {
 const d={delegateRole:'store',delegateId:'s',status:'active',startDate:'2026-12-01',endDate:'2026-12-31',permissions:{viewOperations:true},storeNames:['B']};
 assert.deepEqual([...authorizedPeople({...common,roleId:'store',accountId:'s',delegations:[d]})],['a','b']);
 assert.deepEqual([...authorizedPeople({...common,roleId:'store',accountId:'s',delegations:[{...d,endDate:'2026-12-14'}]})],['a']);
 assert.deepEqual([...authorizedPeople({...common,roleId:'store',accountId:'s',delegations:[{...d,permissions:{viewOperations:false}}]})],['a']);
});
