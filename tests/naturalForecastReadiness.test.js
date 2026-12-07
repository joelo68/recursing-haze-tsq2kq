import test from 'node:test';
import assert from 'node:assert/strict';
import { evaluateNaturalForecastMonths, SMART_FORECAST_ACCRUAL_CANDIDATE } from '../src/utils/projectionObservability.js';

const keys = ['day05','day07','day10','day15','day20','day25'];
function natural(month, brand = 'cyj') {
  const score = { eligible: true, score: { actual: 1000, absError: 100 } };
  return {
    schemaVersion: 'projection-accuracy-v1', semanticVersion: 'projection-accuracy-checkpoint-v1',
    brandId: brand, yearMonth: month,
    checkpoints: Object.fromEntries(keys.map(key => [key, {
      cutoffDate: `${month}-${key.slice(3)}`,
      effective: { cash: { standard: 900 }, accrual: { standard: 800 } },
      scoreEligibility: { cash: { reasons: [] }, accrual: { reasons: [] } },
      cutoffDayCompleteness: { complete: true, scopeReady: true, expectedCount: 10, missingCount: 0, duplicateCount: 0 },
      accrualResidualShadow: { candidateId: SMART_FORECAST_ACCRUAL_CANDIDATE.candidateId, eligible: true, standard: 1000 },
    }])),
    finalActual: { source: 'verified_dashboard_summary', authority: { brandId: brand, yearMonth: month }, cash: { value: 1000 }, accrual: { value: 1000 } },
    scoreMeta: { semanticVersion: 'projection-accuracy-score-v1' },
    scorecard: { overall: {}, byCheckpoint: Object.fromEntries(keys.map(key => [key, { accrual: { effective: score, accrualResidualShadow: score } }])) },
  };
}
function assess(months, brandId = 'cyj') { return evaluateNaturalForecastMonths({ brandId, currentYearMonth: '2027-05', months }); }
test('counts only complete prospective months with verified matching final results', () => {
  const records = ['2026-10', '2026-11', '2026-12', '2027-01', '2027-02', '2027-03'].map(yearMonth => ({yearMonth, accuracy: natural(yearMonth)}));
  const result = assess(records);
  assert.equal(result.completeCount, 5);
  assert.equal(result.months[0].complete, false); // 10/05 predates candidate activation
  delete records[1].accuracy.checkpoints.day15;
  records[2].accuracy.checkpoints.day20.accrualResidualShadow.eligible = false;
  records[3].accuracy.finalActual.authority.brandId = 'anniu';
  assert.equal(assess(records).completeCount, 2);
});
test('does not count other brands, current month, duplicate months, missing data or unsupported brands', () => {
  const result = assess([{yearMonth:'2026-11',accuracy:natural('2026-11')},{yearMonth:'2026-11',accuracy:natural('2026-11')},{yearMonth:'2027-05',accuracy:natural('2027-05')},{yearMonth:'2026-12',accuracy:null},{yearMonth:'2027-01',accuracy:natural('2027-01','anniu')}]);
  assert.equal(result.completeCount, 1);
  assert.equal(result.months.length, 3);
  assert.equal(assess([], 'yibo').available, false);
});
test('rounds final actual exactly as backend score and explains missing checkpoint', () => {
  const row = natural('2026-11');
  row.finalActual.accrual.value = 1000.4;
  assert.equal(assess([{yearMonth:'2026-11',accuracy:row}]).completeCount, 1);
  delete row.checkpoints.day15;
  const diagnosis = assess([{yearMonth:'2026-11',accuracy:row}]).months[0];
  assert.equal(diagnosis.reason, '可比較 5/6 日');
  assert.equal(diagnosis.details.find(x=>x.day===15).reason, '沒有保存觀察紀錄');
});
test('explains candidate activation day without implying missing daily reports', () => {
  const result = assess([{yearMonth:'2026-10',accuracy:natural('2026-10')}]);
  assert.equal(result.months[0].details.find(x=>x.day===5).reason, '新模式當時尚未開始觀察');
  assert.equal(result.months[0].reason, '可比較 5/6 日');
});

test('saved usage and matched models retain incomplete reporting without silently changing promotion gates', async () => {
  const { evaluateSavedForecastPerformance } = await import('../src/utils/projectionObservability.js');
  const record = natural('2026-11');
  for (const [key, c] of Object.entries(record.checkpoints)) {
    c.effective = { cash: { standard: 900 }, accrual: { standard: 800 } };
    c.scoreEligibility = { cash: { reasons: ['CUTOFF_DAY_INCOMPLETE'] }, accrual: { reasons: ['CUTOFF_DAY_INCOMPLETE'] } };
    c.cutoffDayCompleteness = { complete: false, scopeReady: true, expectedCount: 10, missingCount: 2, duplicateCount: 0 };
    record.scorecard.byCheckpoint[key].accrual.effective = { eligible: false, reason: 'CHECKPOINT_NOT_SCORE_ELIGIBLE' };
  }
  const [res] = evaluateSavedForecastPerformance({brandId:'cyj',currentYearMonth:'2026-12',months:[{yearMonth:'2026-11',accuracy:record}]});
  assert.equal(res.usage.accrualCount, 6);
  assert.equal(res.comparison.count, 6);
  assert.equal(res.comparison.completeCount, 0);
  assert.match(res.days[0].qualityLabel, /2 家未回報/);
  assert.equal(assess([{yearMonth:'2026-11',accuracy:record}]).completeCount, 1);
  assert.match(assess([{yearMonth:'2026-11',accuracy:record}]).months[0].details[0].warning, /2 家尚未回報/);
  record.checkpoints.day05.accrualResidualShadow.candidateId = 'other';
  record.checkpoints.day07.scoreEligibility.accrual.reasons.push('EFFECTIVE_PROJECTION_NOT_VALID');
  const [limited] = evaluateSavedForecastPerformance({brandId:'cyj',currentYearMonth:'2026-12',months:[{yearMonth:'2026-11',accuracy:record}]});
  assert.equal(limited.usage.accrualCount, 5);
  assert.equal(limited.comparison.count, 4);
});

test('progress excludes invalid scope, duplicates, invalid values and unknown eligibility reasons', () => {
  const record = natural('2026-11');
  record.checkpoints.day05.cutoffDayCompleteness.scopeReady = false;
  record.checkpoints.day07.cutoffDayCompleteness.duplicateCount = 1;
  record.checkpoints.day10.effective.accrual.standard = null;
  record.checkpoints.day15.scoreEligibility.accrual.reasons = ['UNKNOWN_REASON'];
  const result = assess([{yearMonth:'2026-11',accuracy:record}]).months[0];
  assert.equal(result.complete, false);
  assert.equal(result.reason, '可比較 2/6 日');
});
