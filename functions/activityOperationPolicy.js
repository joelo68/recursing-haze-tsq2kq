'use strict';

// Activity page access is independently granted; action grants never imply it.
const ACTIONS = new Set(['view','create','edit','publish','changeTarget','changeStores','extend','terminate','close','approveCloseRevision']);
const WHOLE_PLAN_ACTIONS = new Set(['edit','publish','extend','terminate','close','approveCloseRevision']);
const ROLES = new Set(['director','trainer','manager','store','therapist']);

function effectiveActivityActions(permissions = {}, roleId = '', pageAllowed = false) {
  if (!ROLES.has(roleId) || pageAllowed !== true) return [];
  const grants = permissions?.activitySalesActionsByRole?.[roleId];
  return [...new Set((Array.isArray(grants) ? grants : []).filter((action) => ACTIONS.has(action)))];
}

// null means a verified brand-wide scope; a missing or empty scope fails closed.
function canOperateWholePlan(scope, applicableStoreIds) {
  if (!Array.isArray(applicableStoreIds) || applicableStoreIds.length === 0 || applicableStoreIds.some((id) => typeof id !== 'string' || !id.trim())) return false;
  if (scope === null) return true;
  if (!(scope instanceof Set) || scope.size === 0) return false;
  return applicableStoreIds.every((id) => scope.has(id));
}

module.exports = { ACTIONS, WHOLE_PLAN_ACTIONS, effectiveActivityActions, canOperateWholePlan };
