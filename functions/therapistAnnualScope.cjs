'use strict';

// inputs must be read by the server after token and trusted-device validation.
function annualPageAllowed({ roleId, directorLevel, permissions }) {
  if (roleId === 'director' && directorLevel === 'super_admin') return true;
  const list = roleId === 'director' ? permissions?.directorLevels?.[directorLevel] : permissions?.[roleId];
  return Array.isArray(list) && list.includes('annual');
}

function authorizedStores({ roleId, accountId, actorName, managers, storeAccounts, delegations, today, normalizeStore, resolveDelegationStores }) {
  if (!accountId || !['manager', 'store'].includes(roleId) || !managers || !Array.isArray(storeAccounts) || !Array.isArray(delegations) || !/^\d{4}-\d{2}-\d{2}$/.test(today)) throw new Error('scope_unavailable');
  const matches = (a, b) => Boolean(a && b && String(a).trim() === String(b).trim());
  let official = [];
  if (roleId === 'manager') {
    const matching = Object.keys(managers).filter(name => matches(name, accountId) || matches(name, actorName));
    if (matching.length !== 1 || !Array.isArray(managers[matching[0]])) throw new Error('scope_unavailable');
    official = managers[matching[0]];
  } else {
    const matching = storeAccounts.filter(a => matches(a.id, accountId) || matches(a.name, actorName));
    if (matching.length !== 1 || !Array.isArray(matching[0].stores)) throw new Error('scope_unavailable');
    official = matching[0].stores;
  }
  const stores = new Set(official.map(normalizeStore).filter(Boolean));
  for (const d of delegations) {
    if (d.delegateRole !== roleId || !(matches(d.delegateId, accountId) || matches(d.delegateName, actorName))) continue;
    if (!['active','scheduled'].includes(d.status) || d.endedEarly || d.endedAtText || !d.startDate || !d.endDate || d.startDate > today || d.endDate < today || d.permissions?.viewOperations !== true) continue;
    for (const store of resolveDelegationStores(d, managers, storeAccounts)) { const core = normalizeStore(store); if (core) stores.add(core); }
  }
  return stores;
}
function authorizedPeople(context) {
  const { roleId, accountId, directorLevel, permissions, therapists, normalizeStore } = context;
  if (!accountId || !annualPageAllowed({ roleId, directorLevel, permissions })) throw new Error('annual_permission_denied');
  if (roleId === 'therapist') return new Set([accountId]);
  if (roleId === 'director' || roleId === 'trainer') return null;
  if (!Array.isArray(therapists)) throw new Error('scope_unavailable');
  const stores = authorizedStores(context);
  return new Set(therapists.filter(t => [t.store,t.storeName,t.primaryStore,...(Array.isArray(t.stores) ? t.stores : [])].some(s => stores.has(normalizeStore(s)))).map(t => String(t.id || '')).filter(Boolean));
}
module.exports = { annualPageAllowed, authorizedPeople, authorizedStores };
