import { getDefaultDailyAuditDate } from "./dailyAuditPolicy.js";
import { isLifecycleEntryExpectedForDate } from "./storeLifecycle.js";

// Shared with the audit view: callers must provide ready, scoped sources.
export function buildDailyAuditMatrix({ selectedYear, selectedMonth, rawData, activeStoresForCalendar, validTherapistsForMonth, therapistSchedules, therapistReports, isTherapistMatch, brandPrefix, cleanStoreName, getTherapistDisplayName, getTherapistStore, safeGetDateStr, reportingCutoffDate = getDefaultDailyAuditDate() }) {

      const matrix = { stores: {}, therapists: {} };
      const yStr = String(selectedYear), mNum = parseInt(selectedMonth, 10);
      const mStr = String(mNum).padStart(2, '0');
      const days = new Date(parseInt(yStr), mNum, 0).getDate();

      for (let d = 1; d <= days; d++) {
          const dateStr = `${yStr}-${mStr}-${d.toString().padStart(2, '0')}`;
          const dateObj = new Date(dateStr);

          const submittedStoreSet = new Set(
            (rawData || [])
              .filter((row) => safeGetDateStr(row?.date) === dateStr)
              .map((row) => cleanStoreName(row?.storeName || row?.store || ""))
              .filter(Boolean)
          );
          const expectedStores = dateStr <= reportingCutoffDate
            ? activeStoresForCalendar.filter((store) => isLifecycleEntryExpectedForDate(store.lifecycleEntry, dateStr))
            : [];
          matrix.stores[dateStr] = expectedStores
            .filter((store) => !submittedStoreSet.has(cleanStoreName(store.id)))
            .map((store) => `${brandPrefix}${cleanStoreName(store.id)}店`);

          const missingT = [];
          validTherapistsForMonth.forEach(t => {
              const ob = t.onboardDate ? new Date(t.onboardDate) : null;
              const rs = t.resignDate ? new Date(t.resignDate) : null;
              if (ob && dateObj < ob) return;
              if (rs && dateObj > rs) return;

              let isOff = false;
              Object.entries(therapistSchedules || {}).forEach(([k, sched]) => {
                  const matchedTherapist = isTherapistMatch(k, t) || isTherapistMatch(sched?.therapistId, t) || isTherapistMatch(sched?.therapistName, t) || isTherapistMatch(sched?.name, t);
                  if (!matchedTherapist) return;

                  const scheduleYearMonth = String(sched?.yearMonth || sched?.monthKey || "");
                  const sameMonth =
                      scheduleYearMonth === `${yStr}-${mStr}` ||
                      (String(sched?.year) === yStr && String(sched?.month).padStart(2, "0") === mStr) ||
                      (String(k).includes(yStr) && (String(k).includes(`_${mNum}`) || String(k).includes(`_${mStr}`) || String(k).includes(`-${mStr}`)));

                  if (!sameMonth) return;

                  if ((sched?.daysOff || []).some(off => {
                      const offDate = typeof off === "object" && off !== null ? (off.date || off.day || off.value) : off;
                      return String(offDate).includes("-") ? safeGetDateStr(offDate) === dateStr : Number(offDate) === d;
                  })) isOff = true;
              });
              if (isOff) return;

              const hasSub = (therapistReports || []).some(r => {
                  const reportDate = safeGetDateStr(r.date || r.reportDate || r.sourceDate);
                  const reportId = String(r.id || "");
                  if (reportDate !== dateStr && !reportId.includes(dateStr)) return false;

                  return (
                    isTherapistMatch(r.therapistId, t) ||
                    isTherapistMatch(r.therapistName, t) ||
                    isTherapistMatch(r.name, t) ||
                    isTherapistMatch(r.personName, t) ||
                    isTherapistMatch(reportId, t)
                  );
              });

              if (!hasSub) {
                  const displayName = getTherapistDisplayName(t);
                  const storeName = getTherapistStore(t);
                  missingT.push(`${displayName}${storeName ? ` (${storeName}店)` : ""}`);
              }
          });
          matrix.therapists[dateStr] = missingT;
      }
      return matrix;
}
