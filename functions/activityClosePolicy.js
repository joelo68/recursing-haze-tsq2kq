'use strict';

// These functions contain no I/O. Callers must obtain applicable dates, stores,
// and authoritative manager-confirmed quantities from the server, not a client.
function buildCloseSnapshot({ expectedKeys, records }) {
  if (!Array.isArray(expectedKeys) || !expectedKeys.length || !Array.isArray(records)) throw new Error('closure_basis_unavailable');
  const expected = new Set(expectedKeys);
  if (expected.size !== expectedKeys.length || expectedKeys.some((x) => typeof x !== 'string' || !x)) throw new Error('closure_basis_invalid');
  const byKey = new Map();
  for (const row of records) {
    if (!expected.has(row.key) || byKey.has(row.key) || !Number.isSafeInteger(row.quantity) || row.quantity < 0 || !Number.isInteger(row.revision) || row.revision < 1) throw new Error('closure_record_invalid');
    byKey.set(row.key, { key: row.key, quantity: row.quantity, revision: row.revision });
  }
  const missing = expectedKeys.filter((key) => !byKey.has(key));
  if (missing.length) throw new Error('closure_reports_incomplete');
  const rows = expectedKeys.map((key) => byKey.get(key));
  const total = rows.reduce((sum, row) => sum + row.quantity, 0);
  if (!Number.isSafeInteger(total)) throw new Error('closure_total_invalid');
  return { rows, total };
}

// A proposed correction applies only to an existing recorded closing entry;
// approval produces a new snapshot and leaves the prior snapshot untouched.
function applyApprovedCorrection(snapshot, correction) {
  if (!snapshot || !Array.isArray(snapshot.rows) || !correction || typeof correction.reason !== 'string' || !correction.reason.trim() || !Number.isSafeInteger(correction.quantity) || correction.quantity < 0) throw new Error('closure_revision_invalid');
  const index = snapshot.rows.findIndex((row) => row.key === correction.key);
  if (index < 0 || snapshot.rows.filter((row) => row.key === correction.key).length !== 1) throw new Error('closure_revision_unknown_record');
  const rows = snapshot.rows.map((row, i) => i === index ? { ...row, quantity: correction.quantity } : { ...row });
  const total = rows.reduce((sum, row) => sum + row.quantity, 0);
  if (!Number.isSafeInteger(total)) throw new Error('closure_total_invalid');
  return { rows, total };
}
function createRevisionRequest({ snapshot, correction, requester, baseRevision }) {
  if (!requester || typeof requester.accountId !== 'string' || !requester.accountId || !Number.isInteger(baseRevision) || baseRevision < 1) throw new Error('closure_revision_identity_invalid');
  const preview = applyApprovedCorrection(snapshot, correction);
  return { status: 'pending', baseRevision, correction: { key: correction.key, quantity: correction.quantity, reason: correction.reason.trim() }, requestedBy: { accountId: requester.accountId }, previewTotal: preview.total };
}
function approveRevisionRequest({ snapshot, request, currentRevision, approver }) {
  if (!request || request.status !== 'pending' || !Number.isInteger(currentRevision) || request.baseRevision !== currentRevision || !approver || typeof approver.accountId !== 'string' || !approver.accountId) throw new Error('closure_revision_approval_invalid');
  return { snapshot: applyApprovedCorrection(snapshot, request.correction), approval: { status:'approved', baseRevision:currentRevision, revision:currentRevision+1, approvedBy:{accountId:approver.accountId} } };
}
module.exports = { buildCloseSnapshot, applyApprovedCorrection, createRevisionRequest, approveRevisionRequest };
