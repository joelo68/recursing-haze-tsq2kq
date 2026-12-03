const canonical = value => String(value ?? '').replace(/^(CYJ|安妞|伊啵)/, '').replace(/店$/, '').trim();

export function activityTargetRegions(storeIds = [], managers = {}, managerOrder = []) {
  const stores = [...new Set(storeIds)];
  const byName = new Map(stores.map(store => [canonical(store), store]));
  const names = [...new Set([...managerOrder, ...Object.keys(managers)])];
  const regions = names.map(region => ({
    region,
    stores: [...new Set((managers[region] || []).map(store => byName.get(canonical(store))).filter(Boolean))],
  })).filter(group => group.stores.length);
  const assigned = new Set(regions.flatMap(group => group.stores));
  const unassigned = stores.filter(store => !assigned.has(store)).sort();
  if (unassigned.length) regions.push({region: '未分配門市', stores: unassigned});
  return regions;
}

export function defaultActivityTargetRegion(regions, role, userName) {
  if (!Array.isArray(regions)) return '';
  if (role === 'manager' && typeof userName === 'string' && userName.trim()) {
    const matches = regions.filter(item => item.region === userName.trim());
    if (matches.length === 1) return matches[0].region;
  }
  return regions.length === 1 ? regions[0].region : '';
}
