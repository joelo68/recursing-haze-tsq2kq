// This page mirrors the private-backtest Firestore policy. Missing or malformed
// grants never fall back to the broader legacy director defaults.
export function canReadSmartForecast({ identity, brandId, roleId, permissionContext, permissions }) {
  if (!identity?.uid || !identity?.accountId || identity?.version !== 'application-identity-v1'
      || identity.brandId !== brandId || identity.roleId !== roleId) return false;
  const principalKey = [identity.uid, identity.brandId, identity.roleId, identity.accountId].join(':');
  if (permissionContext?.status !== 'ready' || permissionContext.brandId !== brandId
      || permissionContext.principalKey !== principalKey) return false;
  if (roleId === 'director' && (identity.directorLevel === 'super_admin' || identity.isMasterCredential === true)) return true;
  if (permissionContext.documentExists !== true || !permissions || typeof permissions !== 'object' || Array.isArray(permissions)) return false;
  if (roleId === 'director') {
    const level=identity.directorLevel;
    if (!['operation_admin','finance_admin','viewer'].includes(level)) return false;
    const levels=permissions.directorLevels;
    if (!levels || typeof levels !== 'object' || Array.isArray(levels)) return false;
    return Array.isArray(levels[level]) && levels[level].includes('smart-forecast');
  }
  return ['trainer','manager','store','therapist'].includes(roleId)
    && Array.isArray(permissions[roleId]) && permissions[roleId].includes('smart-forecast');
}
