import { normalizeLifecycleBrandId, normalizeLifecycleMaster, normalizeStoreLifecycleCore, normalizeYearMonth } from './storeLifecycle.js';

// This filter only excludes a store when a trusted same-brand record proves the
// selected period ends before its first managed month. Unknown records remain
// visible so missing lifecycle setup never erases access to historical data.
export function storeExistsInPeriod({ lifecycleState, brandId, storeName, endMonth }) {
  const month = normalizeYearMonth(endMonth);
  const brand = normalizeLifecycleBrandId(brandId);
  if (!month || !lifecycleState?.ready || lifecycleState.error || !lifecycleState.data || normalizeLifecycleBrandId(lifecycleState.brandId) !== brand) return true;
  const master = normalizeLifecycleMaster(lifecycleState.data, brand);
  if (master.datasetStatus !== 'READY') return true;
  const entry = master.stores[normalizeStoreLifecycleCore(storeName)];
  return !entry || entry.entryStatus !== 'COMPLETE' || !entry.firstEligibleMonth || entry.firstEligibleMonth <= month;
}
