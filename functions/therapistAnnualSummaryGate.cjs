'use strict';

const { buildMonthlyCandidate, annualFromMonthlyCandidate } = require('./therapistAnnualSummary.cjs');
const { buildTherapistAnnualAnalysis } = require('./therapistAnnualAnalysis.cjs');
const {createHash} = require('node:crypto');

// This gate needs a trustworthy revision changed atomically with EVERY source
// write. The current application does not provide one. Never infer trust merely
// from a recent timestamp, a successful background trigger, or document presence.
function canonical(rows) {
  return rows.map(row => ({
    key: `${row.yearMonth}_${row.therapistId}`,
    revenue: row.totalRevenue,
    count: row.reportCount,
  })).sort((a,b) => a.key.localeCompare(b.key));
}
function digest(rows) { return createHash('sha256').update(JSON.stringify(canonical(rows))).digest('hex'); }

function verifyHistory({ year, reports, summaries }) {
  try {
    const generated = buildMonthlyCandidate({ year, reports });
    // Reuse the reader's strict validation and duplicate checks.
    annualFromMonthlyCandidate({year, summaries, roleId:'director', accountId:'verify', allowedTherapistIds:null});
    const desired = canonical(generated);
    if (summaries.some(row => !new RegExp(`^${year}-(0[1-9]|1[0-2])$`).test(String(row.yearMonth || '')))) throw Error('invalid_scope');
    const actual = canonical(summaries);
    return { complete: JSON.stringify(desired) === JSON.stringify(actual), reportMonths: desired.length, summaryMonths: actual.length, digest:digest(summaries) };
  } catch (_) {
    return { complete:false, reportMonths:null, summaryMonths:null };
  }
}

function readAnnualWithFallback({ year, summaries, manifest, sourceRevision, trackingEnforced = false, loadReports, roleId, accountId, allowedTherapistIds }) {
  const options = {year, roleId, accountId, allowedTherapistIds};
  const trusted = trackingEnforced === true && manifest?.schema === 'annual-monthly-v1' && manifest?.year === String(year)
    && manifest?.verified === true && typeof sourceRevision === 'string' && sourceRevision.length > 0
    && manifest.sourceRevision === sourceRevision && Array.isArray(summaries)
    && manifest.summaryCount === summaries.length && typeof manifest.digest === 'string'
    && manifest.digest === digest(summaries);
  if (trusted) {
    try {
      return {source:'summary', rows:annualFromMonthlyCandidate({...options,summaries})};
    } catch (_) { /* invalid cache always falls back */ }
  }
  return Promise.resolve(loadReports()).then(reports => ({source:'reports',rows:buildTherapistAnnualAnalysis({...options,reports})}));
}

module.exports = {verifyHistory, readAnnualWithFallback, summaryDigest:digest};
