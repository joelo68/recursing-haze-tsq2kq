import { getDailyAuditPolicy } from './dailyAuditPolicy.js';
import { normalizeStoreLifecycleCore } from './storeLifecycle.js';

// Audit data must be ready before this function is called; an empty or failed
// source is never interpreted here as evidence that a report is missing.
export function collectLoginReportReminder({role, matrix, accessibleStores = [], therapistLabel = '', now = new Date()}) {
  if (!['manager', 'store', 'therapist'].includes(role) || !matrix) return [];
  const {todayYearMonth, reportingDate} = getDailyAuditPolicy(now);
  const allowed = new Set(accessibleStores.map(normalizeStoreLifecycleCore).filter(Boolean));
  const source = role === 'therapist' ? matrix.therapists : matrix.stores;
  const found = new Map();
  Object.keys(source || {}).filter(date => date.startsWith(`${todayYearMonth}-`) && date <= reportingDate).sort().forEach(date => {
    (source[date] || []).forEach(label => {
      const store = normalizeStoreLifecycleCore(label);
      const isMatch = role === 'therapist' ? label === therapistLabel && Boolean(therapistLabel) : allowed.has(store);
      if (!isMatch) return;
      const key = role === 'therapist' ? therapistLabel : store;
      if (!found.has(key)) found.set(key, []);
      found.get(key).push(date);
    });
  });
  return Array.from(found, ([name, dates]) => ({ name, dates }));
}
