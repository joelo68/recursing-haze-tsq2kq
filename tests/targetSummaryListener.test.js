import test from 'node:test';
import assert from 'node:assert/strict';
import { listenToTargetSummary } from '../src/utils/targetSummaryListener.js';
import { buildCurrentDetailFormalAuthority } from '../src/utils/currentDetailFormalConsumer.js';
import { KPI_CONTRACT_VERSION } from '../src/utils/kpiContracts.js';

test('delayed first target snapshot reproduces incomplete status and then restores the existing target', () => {
  const base = { brandId: 'cyj', yearMonth: '2026-08', cutoffDate: '2026-08-01', normalizeStoreKey: x => x,
    lifecycleMaster: { schemaVersion: 'store-lifecycle-v1', brandId: 'cyj', datasetStatus: 'READY', stores: { A: { firstEligibleMonth:'2026-08', openDate:'2026-01-01', lastEligibleMonth:'', closeDate:'', exemptMonths:[] } } }, reports: [] };
  const target = { id:'2026-08', yearMonth:'2026-08', brandId:'cyj', targetCoverageVersion:'target-coverage-v1', kpiContractVersion:KPI_CONTRACT_VERSION, lifecycleReady:true, eligibleStoreCount:1, cashConfiguredStoreCount:1, accrualConfiguredStoreCount:1, cashCoverageComplete:true, accrualCoverageComplete:true, cashMissingStores:[], accrualMissingStores:[], targets:{ A:{ storeName:'A', cashTarget:100, accrualTarget:100 } } };
  assert.equal(buildCurrentDetailFormalAuthority({ ...base, monthlyTargetSummary:null }).stores.A.cashTargetStatus, 'TARGET_NOT_SET');
  let deliver, seen;
  const stop = listenToTargetSummary({ subscribe: next => { deliver=next; return () => {}; }, onSnapshot: snap => { seen=snap.data(); }, onFailure: () => assert.fail('unexpected failure') });
  assert.equal(seen, undefined);
  deliver({ data: () => target });
  assert.equal(buildCurrentDetailFormalAuthority({ ...base, monthlyTargetSummary:seen }).stores.A.cashTarget, 100);
  stop();
});

test('transient listener failure retries, stale scopes are cancelled, and permission failures do not retry', () => {
  const subscriptions=[]; const timers=[]; const states=[];
  const stop=listenToTargetSummary({ subscribe:(next,fail)=>{ subscriptions.push({next,fail}); return ()=>{}; }, onSnapshot:s=>states.push(s), onFailure:(e,retry)=>states.push(retry), schedule:(fn,delay)=>{timers.push({fn,delay});return timers.length;}, cancel:id=>{timers[id-1].cancelled=true;} });
  subscriptions[0].fail({code:'unavailable'}); assert.deepEqual(states,[true]); assert.equal(timers[0].delay,1000);
  timers[0].fn(); assert.equal(subscriptions.length,2);
  subscriptions[1].next('ready'); assert.deepEqual(states,[true,'ready']);
  subscriptions[1].fail({code:'permission-denied'}); assert.deepEqual(states,[true,'ready',false]); assert.equal(timers.length,1);
  stop(); subscriptions[1].next('stale'); assert.deepEqual(states,[true,'ready',false]);
});

test('scheduled retry is cancelled when the user changes scope', () => {
  let fail; let cancelled=false;
  const stop=listenToTargetSummary({subscribe:(_next, onError)=>{fail=onError;return ()=>{}},onSnapshot:()=>{},onFailure:()=>{},schedule:()=>17,cancel:id=>{cancelled=id===17}});
  fail({code:'unavailable'}); stop(); assert.equal(cancelled,true);
});
