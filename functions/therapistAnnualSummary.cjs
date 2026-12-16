'use strict';

// Build a candidate from the exact same annual interpretation as the live reader.
// Candidate documents alone do not certify freshness or historical completeness.
const { buildTherapistAnnualAnalysis } = require('./therapistAnnualAnalysis.cjs');

function buildMonthlyCandidate({ year, reports }) {
  const people = buildTherapistAnnualAnalysis({ year, reports, roleId: 'director', accountId: 'comparison', allowedTherapistIds: null });
  return people.flatMap(person => person.months.filter(month => month.reportCount > 0).map(month => ({
    year: String(year), yearMonth: `${year}-${String(month.month).padStart(2, '0')}`,
    therapistId: person.therapistId, therapistName: person.therapistName,
    totalRevenue: month.revenue, reportCount: month.reportCount,
  })));
}

function annualFromMonthlyCandidate({ year, summaries, roleId, accountId, allowedTherapistIds }) {
  if (!/^\d{4}$/.test(String(year)) || !Array.isArray(summaries)) throw new Error('invalid_input');
  if (!accountId || !['director', 'trainer', 'manager', 'store', 'therapist'].includes(roleId)) throw new Error('identity_invalid');
  if (roleId !== 'therapist' && allowedTherapistIds !== null && !(allowedTherapistIds instanceof Set)) throw new Error('scope_unavailable');
  if (['manager', 'store'].includes(roleId) && !(allowedTherapistIds instanceof Set)) throw new Error('scope_unavailable');
  const people = new Map();
  const keys = new Set();
  for (const row of summaries) {
    const ym = String(row.yearMonth || '');
    if (!new RegExp(`^${year}-(0[1-9]|1[0-2])$`).test(ym)) continue;
    const id = String(row.therapistId || '').trim();
    if (!id || (roleId === 'therapist' ? id !== String(accountId) : allowedTherapistIds !== null && !allowedTherapistIds.has(id))) continue;
    const key = `${ym}_${id}`;
    if (keys.has(key)) throw new Error('duplicate_monthly_summary');
    keys.add(key);
    if (!Number.isFinite(row.totalRevenue) || !Number.isSafeInteger(row.reportCount) || row.reportCount < 1) throw new Error('invalid_monthly_summary');
    if (!people.has(id)) people.set(id, { therapistId: id, therapistName: String(row.therapistName || ''), months: Array.from({length: 12}, (_, i) => ({month: i + 1, revenue: 0, reportCount: 0})) });
    const month = people.get(id).months[Number(ym.slice(5, 7)) - 1];
    month.revenue = row.totalRevenue;
    month.reportCount = row.reportCount;
  }
  return [...people.values()].map(person => ({ ...person, totalRevenue: person.months.reduce((sum, month) => sum + month.revenue, 0) }));
}

module.exports = { buildMonthlyCandidate, annualFromMonthlyCandidate };
