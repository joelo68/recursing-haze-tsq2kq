export function activityPlanManagementAction(status, grants) {
  const actions = grants instanceof Set ? grants : new Set(grants || []);
  const has = allowed => allowed.some(action => actions.has(action));
  if (status === 'draft' && has(['edit', 'publish'])) return '修正活動';
  if (status === 'published' && has(['edit', 'changeStores', 'extend', 'terminate', 'close'])) return '修正活動';
  if (status === 'closed' && has(['edit', 'approveCloseRevision'])) return '結案修訂';
  return '';
}
