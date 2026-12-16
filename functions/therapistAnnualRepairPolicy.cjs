'use strict';

// Isolated policy prototype aligned with the existing store repair workflow.
// No trigger / scheduler / production reader is installed by this module.
const QUIET_PERIOD_MS = 60_000;
const REPAIR_INTERVAL_MS = 5 * 60_000;

function decideAnnualMonthRead({yearMonth,currentYearMonth,flag,summaryAvailable,trackingSafe=false}) {
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(String(yearMonth || ''))) throw Error('invalid_month');
  if (yearMonth >= currentYearMonth) return {source:'reports',reason:'current_or_future'};
  // The existing store trigger is asynchronous. Until direct-write coverage
  // is guaranteed, a quiet / verified flag cannot prove source freshness.
  if (!trackingSafe) return {source:'reports',reason:'tracking_not_proven'};
  if (!flag || !['completed','verified'].includes(String(flag.status||'').toLowerCase()) || flag.dirty === true || Number(flag.lastMismatchCount??flag.mismatchCount??0)!==0) return {source:'reports',reason:'repair_pending'};
  if (!summaryAvailable) return {source:'reports',reason:'summary_missing'};
  return {source:'summary',reason:'verified'};
}

function makeDirtyState(nowMs) {
  if (!Number.isFinite(nowMs)) throw Error('invalid_time');
  return {status:'dirty',dirty:true,rebuildAfterAtText:new Date(nowMs+QUIET_PERIOD_MS).toISOString()};
}
function repairIsDue(flag,nowMs) {
  const due=Date.parse(flag?.rebuildAfterAtText || '');
  return flag?.dirty === true && Number.isFinite(due) && nowMs>=due;
}
module.exports={QUIET_PERIOD_MS,REPAIR_INTERVAL_MS,decideAnnualMonthRead,makeDirtyState,repairIsDue};
