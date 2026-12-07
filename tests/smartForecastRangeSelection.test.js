import test from 'node:test';
import assert from 'node:assert/strict';
import {buildProjectionHistoricalAccuracyComparison} from '../src/utils/projectionObservability.js';

test('requested four calendar months must only count complete comparable months', () => {
  const data = buildProjectionHistoricalAccuracyComparison({brandId:'cyj',startMonth:'2026-08',endMonth:'2026-11',liveHistoryDocuments:[]});
  assert.deepEqual(data.targetMonths,['2026-08','2026-09']);
  assert.equal(data.trustedMonthCount,2);
});
test('a custom range is calculated from that range and never fills missing months', () => {
  const data = buildProjectionHistoricalAccuracyComparison({brandId:'cyj',startMonth:'2026-05',endMonth:'2026-09',liveHistoryDocuments:[]});
  assert.deepEqual(data.targetMonths,['2026-05','2026-06','2026-07','2026-08','2026-09']);
  const missing = buildProjectionHistoricalAccuracyComparison({brandId:'cyj',startMonth:'2026-10',endMonth:'2026-11',liveHistoryDocuments:[]});
  assert.equal(missing.available,false);
  assert.deepEqual(missing.targetMonths,[]);
});
