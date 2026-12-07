import test from 'node:test';
import assert from 'node:assert/strict';
import {buildProjectionHistoricalAccuracyComparison as compare} from '../src/utils/projectionObservability.js';
import {syntheticHistory} from './fixtures/forecastSyntheticHistory.js';
const documents=[syntheticHistory(['2026-08','2026-09'])];
test('four-month range counts only saved comparable months',()=>{const data=compare({brandId:'cyj',startMonth:'2026-08',endMonth:'2026-11',liveHistoryDocuments:documents});assert.deepEqual(data.targetMonths,['2026-08','2026-09']);assert.equal(data.trustedMonthCount,2)});
test('custom range never fills missing months',()=>{const data=compare({brandId:'cyj',startMonth:'2026-10',endMonth:'2026-11',liveHistoryDocuments:documents});assert.equal(data.available,false);assert.deepEqual(data.targetMonths,[])});
test('no saved data never exposes embedded history',()=>{const data=compare({brandId:'cyj',startMonth:'2026-08',endMonth:'2026-11',liveHistoryDocuments:[]});assert.equal(data.available,false);assert.deepEqual(data.targetMonths,[])});
