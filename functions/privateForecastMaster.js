'use strict';
const {onRequest}=require('firebase-functions/v2/https');
const {requireFirebaseRequestAuth,verifySuperAdminActor,getBrandCollection}=require('./deviceApproval');
function createPrivateForecastMasterHandler({admin,db,requireAuth=requireFirebaseRequestAuth,verifyActor=verifySuperAdminActor,brandCollection=getBrandCollection}) {
  return async (req,res)=>{
    if(req.method!=='POST') return res.status(405).json({ok:false});
    const brandId=String(req.body?.brandId||'');const year=String(req.body?.year||'');
    if(!['cyj','anniu','yibo'].includes(brandId)||!/^\d{4}$/.test(year)) return res.status(400).json({ok:false,message:'資料範圍不正確'});
    try {
      const auth=await requireAuth(req,admin), claims=auth?.decoded || {};
      if(!auth?.ok||claims.drcyjIdentity!==true||claims.identityVersion!=='application-identity-v1'||claims.brandId!==brandId||claims.roleId!=='director'||!claims.accountId) return res.status(403).json({ok:false,message:'沒有讀取權限'});
      const actor={roleId:'director',accountId:claims.accountId,deviceId:req.body?.actor?.deviceId,credentialPassword:req.body?.actor?.credentialPassword};
      const verified=await verifyActor({db,brandId,actor});
      if(!verified?.ok||verified.isMasterCredential!==true||verified.actorAccountId!==claims.accountId) return res.status(403).json({ok:false,message:'管理金鑰驗證失敗，請重新登入'});
      const snap=await brandCollection(db,brandId,'projection_private_backtest').doc(year).get();
      if(typeof res.set==='function')res.set('Cache-Control','private, no-store');
      return res.status(200).json({ok:true,document:snap.exists?snap.data():null});
    }catch(error){return res.status(503).json({ok:false,message:'私人歷史資料暫時無法讀取'});}
  };
}
function createPrivateForecastMasterFunction({admin,db}) { return onRequest({cors:true,timeoutSeconds:20,memory:'256MiB'},createPrivateForecastMasterHandler({admin,db})); }
module.exports={createPrivateForecastMasterHandler,createPrivateForecastMasterFunction};
