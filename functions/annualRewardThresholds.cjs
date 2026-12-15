'use strict';

const LEGACY_CYJ = [13000000, 18000000, 21000000];

function normalizeThresholds(values) {
  if (!Array.isArray(values) || values.length < 1 || values.length > 3) throw new Error('invalid_threshold_count');
  const amounts = values.map(value => Number(value));
  if (amounts.some(value => !Number.isSafeInteger(value) || value <= 0)) throw new Error('invalid_threshold_amount');
  if (amounts.some((value, index) => index > 0 && value <= amounts[index - 1])) throw new Error('thresholds_not_increasing');
  return amounts;
}

function resolveThresholds({ brandId, year, versions = [] }) {
  const selectedYear = Number(year);
  if (!Number.isInteger(selectedYear) || selectedYear < 1900 || selectedYear > 9999) throw new Error('invalid_year');
  if (!Array.isArray(versions)) throw new Error('invalid_threshold_history');
  const valid = versions.map(item => {
    if (!Number.isInteger(item?.effectiveYear) || item.effectiveYear < 1900 || item.effectiveYear > 9999) throw new Error('invalid_threshold_history');
    return { effectiveYear: item.effectiveYear, amounts: normalizeThresholds(item.amounts) };
  });
  if (new Set(valid.map(item => item.effectiveYear)).size !== valid.length) throw new Error('invalid_threshold_history');
  const selected = valid.filter(item => item.effectiveYear <= selectedYear).sort((a,b) => b.effectiveYear - a.effectiveYear)[0];
  return selected ? selected.amounts : brandId === 'cyj' ? [...LEGACY_CYJ] : null;
}

function replaceCurrentYear({ versions = [], currentYear, amounts }) {
  if (!Number.isInteger(currentYear) || currentYear < 1900 || currentYear > 9999 || !Array.isArray(versions)) throw new Error('invalid_threshold_history');
  // Validate the full existing history before preserving it.
  resolveThresholds({ brandId: '', year: currentYear, versions });
  return [...versions.filter(item => item.effectiveYear !== currentYear), { effectiveYear: currentYear, amounts: normalizeThresholds(amounts) }].sort((a,b) => a.effectiveYear - b.effectiveYear);
}

function createRewardThresholdHandler({db,admin,requireAuth,validateClaims,verifyTrusted,verifyTherapist,brandSetting,annualPageAllowed,assertMasterManagementKey,now=()=>new Date()}) {
  return async (req,res) => {
    if (req.method !== 'POST') return res.status(405).json({ok:false,code:'method_not_allowed'});
    try {
      const body=req.body || {}, {brandId,action,actor={}}=body;
      if (Object.keys(body).some(k=>!['brandId','action','year','amounts','managementKey','actor'].includes(k)) || !['read','save'].includes(action) || !['cyj','anniu','yibo'].includes(brandId)) throw new Error('invalid_request');
      const auth=await requireAuth(req,admin), identity=auth?.decoded || {}, {roleId,accountId}=identity;
      const claims=validateClaims(auth,{brandId,roleId,accountId});
      if (!auth?.ok || identity.drcyjIdentity!==true || identity.brandId!==brandId || !accountId || !claims?.ok || claims.mode!=='application_identity' || !['director','trainer','manager','store','therapist'].includes(roleId)) throw new Error('identity_invalid');
      const verified=await (roleId==='therapist'?verifyTherapist:verifyTrusted)({db,brandId,actor:{roleId,accountId,deviceId:actor.deviceId,credentialPassword:actor.credentialPassword},allowedRoles:[roleId]});
      if (!verified?.ok || verified.actorRole!==roleId || verified.actorAccountId!==accountId) throw new Error('identity_invalid');
      const permissionSnapshot=await brandSetting(db,brandId,'permissions').get();
      const directorLevel=verified.credential?.isMasterCredential?'super_admin':verified.credential?.directorLevel;
      if (!annualPageAllowed({roleId,directorLevel,permissions:permissionSnapshot.exists?permissionSnapshot.data():{}})) throw new Error('annual_permission_denied');
      const ref=brandSetting(db,brandId,'annual_reward_thresholds');
      if (action==='read') {
        const snap=await ref.get();
        const amounts=resolveThresholds({brandId,year:body.year,versions:snap.exists?snap.data()?.versions:[]});
        return res.status(200).json({ok:true,brandId,year:String(body.year),amounts});
      }
      if (roleId!=='director' || directorLevel!=='super_admin') throw new Error('super_admin_required');
      const currentYear=Number(new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Taipei',year:'numeric'}).format(now()));
      const amounts=normalizeThresholds(body.amounts);
      await db.runTransaction(async tx=>{
        const master=await tx.get(brandSetting(db,brandId,'master_auth'));
        if (!master.exists) throw new Error('master_management_key_missing');
        assertMasterManagementKey(master.data(),body.managementKey);
        const prior=await tx.get(ref);
        const versions=replaceCurrentYear({versions:prior.exists?prior.data()?.versions:[],currentYear,amounts});
        tx.set(ref,{versions},{merge:false});
      });
      return res.status(200).json({ok:true,brandId,year:String(currentYear),amounts});
    } catch(error) {
      const code=String(error?.code || error?.message || 'reward_threshold_failed');
      const denied=['identity_invalid','annual_permission_denied','super_admin_required','master_management_key_invalid','master_management_key_required'].includes(code);
      return res.status(denied?403:400).json({ok:false,code});
    }
  };
}

module.exports = { normalizeThresholds, resolveThresholds, replaceCurrentYear, createRewardThresholdHandler };
