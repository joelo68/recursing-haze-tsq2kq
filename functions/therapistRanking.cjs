'use strict';

// Rank inside the authenticated brand before applying the viewer's scope.
// This helper must only receive server-side data; it does not authenticate.
function buildRanking({ rows, startMonth, endMonth, roleId, accountId, allowedTherapistIds }) {
  if (!Array.isArray(rows) || !Number.isInteger(startMonth) || !Number.isInteger(endMonth) || startMonth < 1 || endMonth > 12 || startMonth > endMonth) throw Error('invalid_period');
  if (!accountId || !['director','trainer','manager','store','therapist'].includes(roleId)) throw Error('identity_invalid');
  if (['manager','store'].includes(roleId) && !(allowedTherapistIds instanceof Set)) throw Error('scope_unavailable');
  const ids = new Set();
  const ranked = [];
  for (const row of rows) {
    const id = String(row.therapistId || '').trim();
    if (!id || ids.has(id) || !Array.isArray(row.months)) throw Error('invalid_ranking_data');
    ids.add(id);
    const months = row.months.filter(m => m.month >= startMonth && m.month <= endMonth);
    if (months.some(m => !Number.isFinite(m.revenue) || !Number.isSafeInteger(m.reportCount) || m.reportCount < 0)) throw Error('invalid_ranking_data');
    if (!months.some(m => m.reportCount > 0)) continue;
    const revenue = months.reduce((sum, m) => sum + m.revenue, 0);
    if (!Number.isFinite(revenue)) throw Error('invalid_ranking_data');
    ranked.push({ therapistId:id, therapistName:String(row.therapistName || ''), revenue });
  }
  ranked.sort((a,b) => b.revenue - a.revenue || a.therapistId.localeCompare(b.therapistId));
  ranked.forEach((row,i) => { row.rank = i && row.revenue === ranked[i-1].revenue ? ranked[i-1].rank : i+1; });
  const count = ranked.length;
  if (roleId === 'therapist') {
    const own = ranked.find(r => r.therapistId === String(accountId));
    return { count, ownRank:own?.rank ?? null };
  }
  return { count, entries:ranked.filter(row => allowedTherapistIds === null || allowedTherapistIds.has(row.therapistId)) };
}

module.exports = { buildRanking };
