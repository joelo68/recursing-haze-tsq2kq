import { validBaseTarget, validChallengeTarget } from './kpiContracts.js';

// For a multi-store scope, stores without a challenge retain their base target.
export function annualChallengeTarget(rows, baseKey, challengeKey, expectedBase) {
  if (!Array.isArray(rows) || !rows.length || !Number.isFinite(expectedBase)) return null;
  let baseTotal = 0, challengeTotal = 0, configured = false;
  for (const row of rows) {
    if (!row || row.authorityConflict === true || row.status === 'AUTHORITY_CONFLICT') return null;
    const base = validBaseTarget(row[baseKey]);
    const challenge = validChallengeTarget(row[baseKey], row[challengeKey]);
    if (!base.valid || (challenge.configured && !challenge.valid)) return null;
    baseTotal += base.value;
    challengeTotal += challenge.valid ? challenge.value : base.value;
    configured ||= challenge.valid;
  }
  return configured && Math.abs(baseTotal - expectedBase) < 0.01 ? challengeTotal : null;
}

export function annualChallengeAchievement(actual, target) {
  if (typeof actual !== 'number' || !Number.isFinite(actual) ||
      typeof target !== 'number' || !Number.isFinite(target) || target <= 0) return null;
  return actual / target * 100;
}
