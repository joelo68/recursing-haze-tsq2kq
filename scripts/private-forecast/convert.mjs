// Offline conversion only: no Firebase SDK, network or production writes.
export function prepareBacktestDocuments(primary, supplemental) {
  if (!primary || !supplemental) throw Error('missing evidence');
  const result = [];
  for (const brandId of new Set([...Object.keys(primary.brands || {}), ...Object.keys(supplemental.brands || {})])) {
    const one=primary.brands?.[brandId] || null, two=supplemental.brands?.[brandId] || null;
    const years=new Set([...Object.keys(one?.months || {}), ...Object.keys(two?.months || {})].map(m=>m.slice(0,4)));
    for(const year of years) {
      if (!/^\d{4}$/.test(year)) throw Error('invalid year');
      const select=o=>Object.fromEntries(Object.entries(o || {}).filter(([key,v])=>key.startsWith(`${year}-`) && v?.brandId===brandId && v?.yearMonth===key));
      const primaryMonths=select(one?.months), supplementalMonths=select(two?.months);
      if (Object.keys(primaryMonths).length+Object.keys(supplementalMonths).length !== [...Object.keys(one?.months || {}),...Object.keys(two?.months || {})].filter(x=>x.startsWith(`${year}-`)).length) throw Error('brand or month mismatch');
      // Keep original evidence metadata and brand metadata for audit; keep each
      // brand isolated. Metadata can contain operational statistics: PRIVATE ONLY.
      const meta=e=>Object.fromEntries(Object.entries(e).filter(([k])=>!['brands','driftAttribution','auditCost','brandIds'].includes(k)));
      const brandMeta=b=>Object.fromEntries(Object.entries(b || {}).filter(([k])=>k!=='months'));
      result.push({schemaVersion:'private-forecast-backtest-v1',brandId,year,primaryMonths,supplementalMonths,primaryMetadata:meta(primary),supplementalMetadata:meta(supplemental),primaryBrandMetadata:brandMeta(one),supplementalBrandMetadata:brandMeta(two)});
    }
  }
  return { documents: result, restrictedAuditMetadata: { primary: { auditCost: primary.auditCost, brandIds: primary.brandIds }, supplemental: { auditCost: supplemental.auditCost, brandIds: supplemental.brandIds, driftAttribution: supplemental.driftAttribution } } };
}
