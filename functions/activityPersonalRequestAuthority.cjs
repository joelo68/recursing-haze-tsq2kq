'use strict';
const {createFirestorePersonalActivityHandler}=require('./activityPersonalFirestoreRepository.cjs');
// Dependencies are supplied by the existing application authority module.
function createPersonalRequestAuthority({db,admin,requireAuth,validateClaims,verifyTrusted,verifyTherapist,brandSetting,brandCollection,resolveScope,normalizeStore,serverTimestamp}) {
  for (const x of [requireAuth,validateClaims,verifyTrusted,verifyTherapist,brandSetting,brandCollection,resolveScope,normalizeStore,serverTimestamp]) if(typeof x!=='function')throw new Error('authority_dependency_missing');
  const execute=createFirestorePersonalActivityHandler({db,brandCollection,normalizeStore,serverTimestamp,
    verifyActor:async(req,brandId)=>{
      const result=await requireAuth(req,admin);const d=result?.decoded||{};const roleId=String(d.roleId||'').toLowerCase(),accountId=String(d.accountId||'');
      if(!result?.ok||d.drcyjIdentity!==true||d.brandId!==brandId||!accountId||!['director','trainer','manager','store','therapist'].includes(roleId))throw new Error('identity_invalid');
      const claims=validateClaims(result,{brandId,roleId,accountId});if(!claims?.ok||claims.mode!=='application_identity')throw new Error('identity_invalid');
      const actor=req.body?.actor||{};
      const verified=await (roleId==='therapist'?verifyTherapist:verifyTrusted)({db,brandId,actor:{deviceId:actor.deviceId,credentialPassword:actor.credentialPassword,roleId,accountId},allowedRoles:[roleId]});
      if(!verified?.ok||verified.actorAccountId!==accountId||verified.actorRole!==roleId)throw new Error('identity_invalid');
      return {verified:true,brandId,roleId,accountId,credential:verified.credential,actorName:verified.actorName};
    },
    readAuthorization:async({transaction,verified,brandId,operation})=>{
      const snap=await transaction.get(brandSetting(db,brandId,'permissions'));const raw=snap.exists?snap.data()||{}:{};
      const scope=await resolveScope({db,brandId,roleId:verified.roleId,accountId:verified.accountId,verified,permissions:raw,brandSetting,brandCollection,reader:transaction,includeDelegations:['read','read_many'].includes(operation)});
      return {scope,permissions:{pageAllowed:true,changeTarget:Array.isArray(raw.activitySalesActionsByRole?.[verified.roleId])&&raw.activitySalesActionsByRole[verified.roleId].includes('changeTarget')}};
    }
  });
  return async function handle(req,res){
    if(req.method!=='POST')return res.status(405).json({ok:false,code:'method_not_allowed'});
    try{return res.status(200).json(await execute(req.body||{},req));}
    catch(error){const code=String(error?.message||'personal_activity_failed');const denied=['identity_invalid','action_permission_denied','store_scope_denied','store_scope_unavailable'].includes(code);return res.status(denied?403:400).json({ok:false,code:denied?code:'personal_activity_failed'});}
  };
}
module.exports={createPersonalRequestAuthority};
