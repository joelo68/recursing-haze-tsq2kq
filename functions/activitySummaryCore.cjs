'use strict';

// Pure candidate only. No production reader uses these values until a separate
// initialization and freshness gate proves coverage of every source record.
const safeText = value => typeof value === 'string' && value.length > 0 && value.length <= 180;
function validDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00.000Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}
function summarizeActivityRecords(records, { brandId, planId, personal = false } = {}) {
  if (!Array.isArray(records) || !safeText(brandId) || !safeText(planId)) throw new Error('summary_context_invalid');
  const seen = new Set(), groups = new Map();
  for (const row of records) {
    if (!row || row.brandId !== brandId || row.planId !== planId || !safeText(row.storeId) || !validDate(row.operationalDate) || !Number.isSafeInteger(row.quantity) || row.quantity < 0 || (personal && !safeText(row.accountId)) || (!personal && (!Number.isSafeInteger(row.revision) || row.revision < 1))) throw new Error('summary_source_invalid');
    const key = JSON.stringify([row.storeId, row.operationalDate, personal ? row.accountId : '']);
    if (seen.has(key)) throw new Error('summary_duplicate_source');
    seen.add(key);
    const month = row.operationalDate.slice(0, 7);
    const groupKey = JSON.stringify([row.storeId, month, personal ? row.accountId : '']);
    const group = groups.get(groupKey) || {brandId, planId, storeId: row.storeId, month, ...(personal ? {accountId: row.accountId, accountName: String(row.accountName || row.accountId)} : {}), minDate: row.operationalDate, maxDate: row.operationalDate, quantity: 0, reportCount: 0};
    if (personal && group.accountName !== String(row.accountName || row.accountId)) throw new Error('summary_account_name_changed');
    group.minDate = group.minDate < row.operationalDate ? group.minDate : row.operationalDate;
    group.maxDate = group.maxDate > row.operationalDate ? group.maxDate : row.operationalDate;
    group.quantity += row.quantity;
    group.reportCount++;
    if (!personal) group.maxRevision = Math.max(group.maxRevision || 0, row.revision);
    if (!Number.isSafeInteger(group.quantity)) throw new Error('summary_quantity_overflow');
    groups.set(groupKey, group);
  }
  return [...groups.values()].sort((a,b) => JSON.stringify([a.storeId,a.month,a.accountId || '']).localeCompare(JSON.stringify([b.storeId,b.month,b.accountId || ''])));
}
module.exports = { summarizeActivityRecords };

// A single boolean is never enough to prove freshness: deployments must first
// establish a source generation and mark changes dirty in the same transaction
// as the authoritative write. Partial-month requests always use detail.
function mayUseActivitySummary({ summary, brandId, planId, storeId, month, startDate, endDate, sourceGeneration, dirty } = {}) {
  if (!summary || summary.schemaVersion !== 'activity-summary-v1' || summary.brandId !== brandId || summary.planId !== planId || summary.storeId !== storeId || summary.month !== month || dirty !== false || !safeText(sourceGeneration) || summary.sourceGeneration !== sourceGeneration || summary.complete !== true || !Number.isSafeInteger(summary.quantity) || summary.quantity < 0 || !Number.isSafeInteger(summary.reportCount) || summary.reportCount < 0) return false;
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month || '')) return false;
  const [year, number] = month.split('-').map(Number);
  const last = new Date(Date.UTC(year, number, 0)).getUTCDate();
  return startDate === `${month}-01` && endDate === `${month}-${String(last).padStart(2,'0')}`;
}
module.exports.mayUseActivitySummary = mayUseActivitySummary;
