'use strict';

// Personal results follow the person across stores. The caller must resolve
// authorized people on the server from the page and store/delegation permissions.
function buildTherapistAnnualAnalysis({ year, reports, roleId, accountId, allowedTherapistIds }) {
  if (!/^\d{4}$/.test(String(year)) || !Array.isArray(reports)) throw new Error('invalid_input');
  if (!accountId || !['director', 'trainer', 'manager', 'store', 'therapist'].includes(roleId)) throw new Error('identity_invalid');
  if (roleId !== 'therapist' && allowedTherapistIds !== null && !(allowedTherapistIds instanceof Set)) throw new Error('scope_unavailable');
  if (['manager', 'store'].includes(roleId) && !(allowedTherapistIds instanceof Set)) throw new Error('scope_unavailable');
  const result = new Map();
  for (const row of reports) {
    const date = String(row.date || '').replace(/\//g, '-');
    if (!new RegExp(`^${year}-(0[1-9]|1[0-2])-([0-2][0-9]|3[01])$`).test(date)) continue;
    const person = String(row.therapistId || '').trim();
    if (!person) continue;
    if (roleId === 'therapist' ? person !== String(accountId) : allowedTherapistIds !== null && !allowedTherapistIds.has(person)) continue;
    const amount = Number(row.totalRevenue);
    if (!Number.isFinite(amount)) throw new Error('invalid_report_amount');
    if (!result.has(person)) result.set(person, { therapistId: person, therapistName: String(row.therapistName || ''), months: Array.from({ length: 12 }, (_, index) => ({ month: index + 1, revenue: 0, reportCount: 0 })) });
    const month = result.get(person).months[Number(date.slice(5, 7)) - 1];
    month.revenue += amount;
    month.reportCount += 1;
  }
  return [...result.values()].map((person) => ({ ...person, totalRevenue: person.months.reduce((sum, month) => sum + month.revenue, 0) }));
}

module.exports = { buildTherapistAnnualAnalysis };
