const test = require('node:test');
const assert = require('node:assert/strict');
const { buildTherapistAnnualAnalysis } = require('../functions/therapistAnnualAnalysis.cjs');
const reports = [
  { date: '2026-01-02', therapistId: 'a', therapistName: '甲', storeName: 'A', totalRevenue: 100 },
  { date: '2026-01-03', therapistId: 'a', therapistName: '甲', storeName: 'B', totalRevenue: 200 },
  { date: '2026-02-03', therapistId: 'b', therapistName: '乙', storeName: 'B', totalRevenue: 300 },
];
const base = { year: 2026, reports };
test('本人跨店彙整只包含本人', () => {
  const rows = buildTherapistAnnualAnalysis({ ...base, roleId: 'therapist', accountId: 'a' });
  assert.equal(rows.length, 1); assert.equal(rows[0].totalRevenue, 300); assert.equal(rows[0].months[0].reportCount, 2);
});
test('主管查看獲授權人員完整年度業績，調店不拆分，不包含其他人', () => {
  const rows = buildTherapistAnnualAnalysis({ ...base, roleId: 'manager', accountId: 'm', allowedTherapistIds: new Set(['a']) });
  assert.equal(rows.length, 1); assert.equal(rows[0].totalRevenue, 300);
});
test('缺少門市權限時拒絕，非指定年份不計', () => {
  assert.throws(() => buildTherapistAnnualAnalysis({ ...base, roleId: 'store', accountId: 's' }), /scope_unavailable/);
  assert.throws(() => buildTherapistAnnualAnalysis({ ...base, roleId: 'manager', accountId: 'm', allowedTherapistIds: null }), /scope_unavailable/);
  assert.deepEqual(buildTherapistAnnualAnalysis({ ...base, year: 2025, roleId: 'director', accountId: 'd', allowedTherapistIds: null }), []);
});
