import test from 'node:test';
import assert from 'node:assert/strict';
import { collectLoginReportReminder } from '../src/utils/loginReportReminder.js';
const now = new Date('2026-12-05T08:00:00Z'); // Taipei 16:00, cutoff is yesterday
const matrix = {stores:{'2026-11-30':['CYJ古亭店'], '2026-12-02':['CYJ古亭店','CYJ板橋店'], '2026-12-04':['CYJ板橋店'], '2026-12-05':['CYJ板橋店']},therapists:{'2026-12-02':['小美 (古亭店)','他人 (板橋店)'],'2026-12-04':['小美 (古亭店)'],'2026-12-05':['小美 (古亭店)']}};
test('區長及店經理僅顯示授權店家、本月與截止日前日期',()=>{ for (const role of ['manager','store']) assert.deepEqual(collectLoginReportReminder({role,matrix,accessibleStores:['古亭','板橋'],now}),[{name:'古亭',dates:['2026-12-02']},{name:'板橋',dates:['2026-12-02','2026-12-04']}]); });
test('管理師只顯示本人已到期日期',()=>assert.deepEqual(collectLoginReportReminder({role:'therapist',matrix,therapistLabel:'小美 (古亭店)',now}),[{name:'小美 (古亭店)',dates:['2026-12-02','2026-12-04']}]));
test('無漏報與其他角色不顯示',()=>{assert.deepEqual(collectLoginReportReminder({role:'store',matrix,accessibleStores:['蘆洲'],now}),[]);assert.deepEqual(collectLoginReportReminder({role:'director',matrix,accessibleStores:['古亭'],now}),[])});
test('月初截止日前不回查上個月',()=>assert.deepEqual(collectLoginReportReminder({role:'store',matrix,accessibleStores:['古亭'],now:new Date('2026-12-01T01:00:00Z')}),[]));

import { buildDailyAuditMatrix } from '../src/utils/dailyAuditMatrix.js';
import { normalizeLifecycleMaster, getLifecycleEligibleStoreEntries, normalizeStoreLifecycleCore } from '../src/utils/storeLifecycle.js';
test('回報檢核共用矩陣排除休假與已回報日', () => {
 const master = normalizeLifecycleMaster({brandId:'cyj',datasetStatus:'READY',stores:{台北:{storeKey:'台北',openDate:'2026-12-01',firstEligibleMonth:'2026-12',exemptMonths:[]}}},'cyj');
 const entry=getLifecycleEligibleStoreEntries(master,'2026-12',{brandId:'cyj'})[0];
 const matrix=buildDailyAuditMatrix({selectedYear:'2026',selectedMonth:'12',rawData:[{date:'2026-12-02',storeName:'台北'}],activeStoresForCalendar:[{id:'台北',lifecycleEntry:entry}],validTherapistsForMonth:[{id:'p1',name:'小美',store:'台北',onboardDate:'2026-12-01'}],therapistSchedules:{'p1_2026_12':{year:'2026',month:'12',therapistId:'p1',daysOff:[3]}},therapistReports:[{date:'2026-12-02',therapistId:'p1'}],isTherapistMatch:(v,t)=>v===t.id||v===t.name,brandPrefix:'CYJ',cleanStoreName:normalizeStoreLifecycleCore,getTherapistDisplayName:t=>t.name,getTherapistStore:t=>t.store,safeGetDateStr:v=>v,reportingCutoffDate:'2026-12-04'});
 assert.deepEqual(matrix.stores['2026-12-02'],[]);assert.deepEqual(matrix.stores['2026-12-04'],['CYJ台北店']);assert.deepEqual(matrix.stores['2026-12-05'],[]);
 assert.deepEqual(matrix.therapists['2026-12-02'],[]);assert.deepEqual(matrix.therapists['2026-12-03'],[]);assert.deepEqual(matrix.therapists['2026-12-04'],['小美 (台北店)']);
});
