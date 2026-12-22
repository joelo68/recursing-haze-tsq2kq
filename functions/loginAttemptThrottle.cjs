'use strict';
const crypto = require('node:crypto');
const WINDOW_MS = 10 * 60 * 1000;
const DELAYS_MS = [60_000, 300_000, 900_000];
function throttleDocumentId(brandId, roleId, accountId) {
  return crypto.createHash('sha256').update(JSON.stringify([brandId, roleId, accountId])).digest('hex');
}
async function verifyWithLoginThrottle({ db, brandId, roleId, accountId, verify, now = () => Date.now() }) {
  const key = throttleDocumentId(brandId, roleId, accountId);
  const root = brandId === 'cyj' ? db.collection('artifacts/default-app-id/public/data/login_attempt_throttles') : db.collection('brands').doc(brandId).collection('login_attempt_throttles');
  const ref = root.doc(key);
  return db.runTransaction(async tx => {
    const snap = await tx.get(ref);
    const state = snap.exists ? snap.data() || {} : {};
    const current = now();
    const until = Number(state.waitUntilMs || 0);
    if (Number.isFinite(until) && until > current) return { throttled: true, retryAfterSeconds: Math.max(1, Math.ceil((until - current) / 1000)) };
    const result = await verify();
    if (result.ok) {
      tx.set(ref, { failures: 0, lastFailureMs: 0, waitUntilMs: 0 }, { merge: true });
      return { credential: result };
    }
    if (!['wrong_password', 'wrong_password_or_missing', 'account_inactive_or_missing', 'missing_credential'].includes(String(result.reason || ''))) return { credential: result };
    const last = Number(state.lastFailureMs || 0);
    const failures = last > 0 && current - last <= WINDOW_MS ? Math.max(0, Number(state.failures || 0)) + 1 : 1;
    const delay = failures >= 3 ? DELAYS_MS[Math.min(failures - 3, DELAYS_MS.length - 1)] : 0;
    tx.set(ref, { failures, lastFailureMs: current, waitUntilMs: current + delay }, { merge: true });
    return { credential: result, retryAfterSeconds: Math.ceil(delay / 1000) };
  });
}
module.exports = { verifyWithLoginThrottle, throttleDocumentId };
