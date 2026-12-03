'use strict';
// Caller passes only server-verified identity, page grants, store assignments
// and an authoritative activity. null scope means brand-wide authorization.
function authorizePersonalActivity({ identity, brandId, plan, storeId, scope, permissions, operation }) {
  if (!identity || identity.verified !== true || !identity.accountId || identity.brandId !== brandId || !['director','trainer','manager','store','therapist'].includes(identity.roleId)) throw new Error('identity_invalid');
  if (!plan || plan.brandId !== brandId || !['published','closed'].includes(plan.status)) throw new Error('plan_missing');
  const historicalStore = operation === 'read' && Array.isArray(plan.participationPeriods) && plan.participationPeriods.some(period => period?.storeId === storeId);
  if (!storeId || !Array.isArray(plan.applicableStoreIds) || (!plan.applicableStoreIds.includes(storeId) && !historicalStore)) throw new Error('store_scope_denied');
  if (scope !== null && (!(scope instanceof Set) || !scope.has(storeId))) throw new Error('store_scope_denied');
  if (scope === null && !['director','trainer'].includes(identity.roleId)) throw new Error('store_scope_denied');
  if (permissions?.pageAllowed !== true) throw new Error('action_permission_denied');
  if (operation === 'read') return true;
  if (operation === 'read_targets') { if (identity.roleId === 'therapist' || permissions?.changeTarget !== true) throw new Error('action_permission_denied'); return true; }
  if (operation !== 'write_targets' || identity.roleId === 'therapist' || permissions?.changeTarget !== true) throw new Error('action_permission_denied');
  if (plan.status !== 'published') throw new Error('plan_not_editable');
  const historical = Array.isArray(plan.participationPeriods) ? plan.participationPeriods.map((p)=>p.storeId) : [];
  if (identity.roleId !== 'store' && scope !== null && [...plan.applicableStoreIds,...historical].some((id)=>!scope.has(id))) throw new Error('store_scope_denied');
  return true;
}
module.exports={authorizePersonalActivity};
