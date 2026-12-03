'use strict';

// A personal report is separate from the manager-confirmed store total.
function buildPersonalRanking({ rows, targets = {}, storeId, brandId, planId, startDate, endDate, viewerId, includeViewer = true, employees = [] }) {
  if (!Array.isArray(rows) || !storeId || !brandId || !planId || !viewerId) throw new Error('personal_ranking_context_invalid');
  const byPerson = new Map();
  for (const row of rows) {
    if (row.brandId !== brandId || row.planId !== planId || row.storeId !== storeId || row.operationalDate < startDate || row.operationalDate > endDate) continue;
    if (!row.accountId || !Number.isSafeInteger(row.quantity) || row.quantity < 0 || !/^\d{4}-\d{2}-\d{2}$/.test(row.operationalDate)) throw new Error('personal_ranking_record_invalid');
    const existing = byPerson.get(row.accountId) || { accountId: row.accountId, name: String(row.accountName || row.accountId), reportedQuantity: 0 };
    existing.reportedQuantity += row.quantity;
    if (!Number.isSafeInteger(existing.reportedQuantity)) throw new Error('personal_ranking_record_invalid');
    byPerson.set(row.accountId, existing);
  }
  for (const employee of employees) if (employee.accountId && !byPerson.has(employee.accountId)) byPerson.set(employee.accountId, {accountId:employee.accountId,name:String(employee.name || employee.accountId),reportedQuantity:null});
  if (includeViewer && !byPerson.has(viewerId)) byPerson.set(viewerId, { accountId: viewerId, name: '', reportedQuantity: null });
  const result = [...byPerson.values()].map((item) => {
    const target = Object.hasOwn(targets, item.accountId) ? targets[item.accountId] : null;
    if (target !== null && (!Number.isSafeInteger(target) || target < 0)) throw new Error('personal_target_invalid');
    return { ...item, target, achievementRate: target > 0 && item.reportedQuantity !== null ? item.reportedQuantity / target : null, isSelf: item.accountId === viewerId };
  }).sort((a,b) => (b.reportedQuantity ?? -1) - (a.reportedQuantity ?? -1) || a.name.localeCompare(b.name, 'zh-Hant') || a.accountId.localeCompare(b.accountId));
  let prior; let rank = 0;
  result.forEach((item,index) => { if (item.reportedQuantity === null) { item.rank = null; return; } if (item.reportedQuantity !== prior) rank = index + 1; prior = item.reportedQuantity; item.rank = rank; });
  return result;
}
module.exports = { buildPersonalRanking };
