'use strict';
// Validate a replacement for one authorized store; callers must resolve the
// principal, plan and employee directory from trusted server-owned sources.
function validateStoreTargets({ storeId, authorizedStores, participatingStores, employees, targets }) {
  if (typeof storeId !== 'string' || !storeId || !Array.isArray(authorizedStores) || !authorizedStores.includes(storeId) || !Array.isArray(participatingStores) || !participatingStores.includes(storeId)) throw new Error('store_scope_denied');
  if (!Array.isArray(employees) || !Array.isArray(targets) || targets.length > 500) throw new Error('personal_target_invalid');
  const eligible = new Set();
  for (const employee of employees) {
    if (!employee || typeof employee.accountId !== 'string' || !employee.accountId || employee.storeId !== storeId || employee.active !== true || eligible.has(employee.accountId)) throw new Error('employee_directory_invalid');
    eligible.add(employee.accountId);
  }
  const result = new Map();
  for (const target of targets) {
    if (!target || typeof target.accountId !== 'string' || !eligible.has(target.accountId) || result.has(target.accountId) || !Number.isSafeInteger(target.groups) || target.groups < 0) throw new Error('personal_target_invalid');
    result.set(target.accountId, target.groups);
  }
  return [...result].map(([accountId, groups]) => ({ accountId, groups }));
}
module.exports = { validateStoreTargets };
