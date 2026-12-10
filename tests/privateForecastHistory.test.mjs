import test from 'node:test';
import assert from 'node:assert/strict';
import { prepareBacktestDocuments } from '../scripts/private-forecast/convert.mjs';
import { PROJECTION_ACCURACY_HISTORICAL_EVIDENCE as primary } from '../src/data/projectionAccuracyHistoricalEvidence.js';
import { PROJECTION_ACCURACY_HISTORICAL_CURRENT_AUTHORITY_EVIDENCE as supplemental } from '../src/data/projectionAccuracyHistoricalCurrentAuthorityEvidence.js';
import { buildProjectionHistoricalAccuracyComparison as compare } from '../src/utils/projectionObservability.js';
test('offline conversion retains every historical month and comparison, separately by brand',()=>{
 const {documents:docs,restrictedAuditMetadata}=prepareBacktestDocuments(primary,supplemental);
 assert.deepEqual(restrictedAuditMetadata.supplemental.driftAttribution,supplemental.driftAttribution);
 for(const brandId of ['cyj','anniu']) {
  const ds=docs.filter(d=>d.brandId===brandId); const a={},b={};
  for(const d of ds) {Object.assign(a,d.primaryMonths);Object.assign(b,d.supplementalMonths); assert.ok(Buffer.byteLength(JSON.stringify(d))<900000);}
  assert.deepEqual(a,primary.brands[brandId].months);assert.deepEqual(b,supplemental.brands[brandId].months);
  const restoredPrimary={...primary,brands:{[brandId]:{...primary.brands[brandId],months:a}}};
  const restoredSupplemental={...supplemental,brands:{[brandId]:{...supplemental.brands[brandId],months:b}}};
  const args={brandId,startMonth:'2026-05',endMonth:'2026-09'};
  assert.deepEqual(compare({...args,evidence:primary,supplementalEvidence:supplemental}),compare({...args,evidence:restoredPrimary,supplementalEvidence:restoredSupplemental}));
 }
});
test('conversion rejects mismatched month identities',()=>{const bad=structuredClone(primary);bad.brands.cyj.months['2026-05'].brandId='anniu';assert.throws(()=>prepareBacktestDocuments(bad,supplemental));});
