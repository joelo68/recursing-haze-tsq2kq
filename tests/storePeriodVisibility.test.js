import test from 'node:test';
import assert from 'node:assert/strict';
import { storeExistsInPeriod } from '../src/utils/storePeriodVisibility.js';
const lifecycleState = { brandId: 'yibo', ready: true, data: { brandId: 'yibo', datasetStatus: 'READY', stores: { '大巨蛋': { firstEligibleMonth: '2027-01', openDate: '2027-01-15' } } } };
const check = (overrides = {}) => storeExistsInPeriod({ lifecycleState, brandId: 'yibo', storeName: '伊啵大巨蛋店', endMonth: '2026-12', ...overrides });
test('store is excluded before its first managed month, and included for intervals reaching it', () => {
  assert.equal(check(), false);
  assert.equal(check({ endMonth: '2027-01' }), true);
  assert.equal(check({ endMonth: '2027-12' }), true);
});
test('missing, unavailable, or other-brand lifecycle information does not hide historical stores', () => {
  assert.equal(check({ storeName: '伊啵舊店' }), true);
  assert.equal(check({ brandId: 'cyj' }), true);
  assert.equal(check({ lifecycleState: { ...lifecycleState, ready: false } }), true);
  assert.equal(check({ lifecycleState: { ...lifecycleState, data: { ...lifecycleState.data, datasetStatus: 'BUILDING' } } }), true);
});
test('brand-specific matching and 新店 identity remain stable', () => {
  for (const [brandId, storeName] of [['cyj','CYJ新店店'],['anniu','安妞新店店'],['yibo','伊啵新店店']]) {
    const state = { brandId, ready: true, data: { brandId, datasetStatus:'READY', stores: { '新店': { firstEligibleMonth:'2027-02', openDate:'2027-02-01' } } } };
    assert.equal(storeExistsInPeriod({ lifecycleState:state, brandId, storeName, endMonth:'2027-01' }), false);
    assert.equal(storeExistsInPeriod({ lifecycleState:state, brandId, storeName, endMonth:'2027-02' }), true);
  }
});
