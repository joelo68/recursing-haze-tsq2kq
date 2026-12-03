import test from 'node:test';
import assert from 'node:assert/strict';
import {
  taipeiToday, emptyActivityDraft, isActivityDate,
  changeActivityStartDate, normalizeActivityDraftForSubmit,
  activityPlanErrorMessage, activityDisplayStatus,
} from '../src/utils/activityPlanDraftUI.mjs';

const valid = () => ({
  name: '  春季活動 ', startDate: '2026-11-26',
  endDate: '2026-12-26', fixedUnitPrice: '7980',
  applicableStoreIds: ['松江', '文心'],
  targetGroupsByStoreId: { 松江: '0', 文心: '15' },
});

test('Asia/Taipei date parts at UTC date boundary', () => {
  assert.equal(taipeiToday(new Date('2026-11-25T16:30:00Z')), '2026-11-26');
  assert.equal(emptyActivityDraft().startDate, emptyActivityDraft().endDate);
});

test('calendar date parsing and start date does not exceed end', () => {
  assert.equal(isActivityDate('2026-02-29'), false);
  assert.equal(isActivityDate('2028-02-29'), true);
  assert.equal(isActivityDate('2026-11-26'), true);
  assert.deepEqual(changeActivityStartDate(valid(), '2027-01-01').endDate, '2027-01-01');
  assert.deepEqual(changeActivityStartDate(valid(), '2026-12-01').endDate, '2026-12-26');
});

test('valid store targets preserve explicit zero, price and trim', () => {
  const result = normalizeActivityDraftForSubmit(valid(), ['松江', '文心']);
  assert.equal(result.name, '春季活動');
  assert.equal(result.fixedUnitPrice, 7980);
  assert.deepEqual(result.applicableStoreIds, ['文心', '松江']);
  assert.equal(result.targetGroupsByStoreId['松江'], 0);
  assert.equal(result.targetGroupsByStoreId['文心'], 15);
});

test('missing price does not become zero; explicit zero stays valid', () => {
  assert.throws(() => normalizeActivityDraftForSubmit({ ...valid(), fixedUnitPrice: '' }, ['松江', '文心']), /空白/);
  assert.equal(normalizeActivityDraftForSubmit({ ...valid(), fixedUnitPrice: '0' }, ['松江', '文心']).fixedUnitPrice, 0);
});

test('missing store target is rejected instead of silently zero', () => {
  const draft = valid();
  draft.targetGroupsByStoreId['松江'] = '';
  assert.throws(() => normalizeActivityDraftForSubmit(draft, ['松江', '文心']), /松江/);
});

test('invalid store, stale eligibility, invalid integer and dates denied', () => {
  assert.throws(() => normalizeActivityDraftForSubmit(valid(), null), /資格/);
  assert.throws(() => normalizeActivityDraftForSubmit(valid(), ['松江']), /資格/);
  assert.throws(() => normalizeActivityDraftForSubmit({ ...valid(), applicableStoreIds: [] }, ['松江','文心']), /至少/);
  assert.throws(() => normalizeActivityDraftForSubmit({ ...valid(), targetGroupsByStoreId: { 松江: '1.5', 文心: 2 } }, ['松江','文心']), /非負整數/);
  assert.throws(() => normalizeActivityDraftForSubmit({ ...valid(), endDate: '2026-01-01' }, ['松江','文心']), /日期/);
});

test('network errors have actionable explanation without fallback write', () => {
  assert.match(activityPlanErrorMessage(new TypeError('Failed to fetch')), /無法連線活動方案服務/);
  assert.match(activityPlanErrorMessage(new TypeError('Failed to fetch')), /檢查網路連線後重試/);
});


test('activity progress follows Taipei calendar days and keeps lifecycle status', () => {
  const plan = { status: 'published', startDate: '2026-12-01', endDate: '2026-12-03' };
  assert.equal(activityDisplayStatus(plan, '2026-11-30'), '尚未開始');
  assert.equal(activityDisplayStatus(plan, '2026-12-01'), '進行中');
  assert.equal(activityDisplayStatus(plan, '2026-12-03'), '進行中');
  assert.equal(activityDisplayStatus(plan, '2026-12-04'), '已結束');
  assert.equal(activityDisplayStatus({ ...plan, status: 'draft' }, '2026-12-04'), '草稿');
  assert.equal(activityDisplayStatus({ ...plan, status: 'archived' }, '2026-12-02'), '已封存');
  assert.equal(activityDisplayStatus({ ...plan, endDate: '2026-02-29' }, '2026-12-02'), '日期待確認');
  assert.equal(activityDisplayStatus({ ...plan, status: 'unknown' }, '2026-12-02'), '狀態待確認');
  assert.equal(activityDisplayStatus({ ...plan, startDate: '2026-12-01', endDate: '2026-12-01' }, taipeiToday(new Date('2026-11-30T15:59:59Z'))), '尚未開始');
  assert.equal(activityDisplayStatus({ ...plan, startDate: '2026-12-01', endDate: '2026-12-01' }, taipeiToday(new Date('2026-11-30T16:00:00Z'))), '進行中');
});
