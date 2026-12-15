const test=require('node:test');
const assert=require('node:assert/strict');
const admin=require('../functions/node_modules/firebase-admin');
const {createRewardThresholdHandler}=require('../functions/annualRewardThresholds.cjs');
const {assertMasterManagementKey}=require('../functions/accountAuthority');
if(process.env.GCLOUD_PROJECT!=='demo-drcyj-activity-sales'||process.env.FIRESTORE_EMULATOR_HOST!=='127.0.0.1:8080')throw Error('demo emulator required');
if(!admin.apps.length)admin.initializeApp({projectId:process.env.GCLOUD_PROJECT});
const db=admin.firestore();
const setting=(db,brand,name)=>db.doc(`brands/${brand}/settings/${name}`);
test('隔離資料庫：各品牌、歷年、金鑰及職務隔離',async()=>{
 await Promise.all(['cyj','anniu'].flatMap(brand=>[setting(db,brand,'permissions').set({therapist:['annual']}),setting(db,brand,'master_auth').set({password:'fixture-key'})]));
 await setting(db,'cyj','annual_reward_thresholds').set({versions:[{effectiveYear:2025,amounts:[100]}]});
 const call=async({brand='cyj',role='director',level='super_admin',action='read',year='2026',key='fixture-key',amounts=[200]}={})=>{
  const handler=createRewardThresholdHandler({db,admin,requireAuth:async()=>({ok:true,decoded:{brandId:brand,roleId:role,accountId:'test',drcyjIdentity:true}}),validateClaims:()=>({ok:true,mode:'application_identity'}),verifyTrusted:async()=>({ok:true,actorRole:role,actorAccountId:'test',credential:{directorLevel:level}}),verifyTherapist:async()=>({ok:true,actorRole:role,actorAccountId:'test'}),brandSetting:setting,annualPageAllowed:()=>true,assertMasterManagementKey,now:()=>new Date('2026-06-01T00:00:00Z')});
  const body=action==='read'?{brandId:brand,action,year}:{brandId:brand,action,amounts,managementKey:key};
  return handler({method:'POST',body},{status(code){this.code=code;return this},json(data){return {status:this.code,data}}});
 };
 assert.equal((await call({role:'therapist',action:'save'})).status,403);
 assert.equal((await call({action:'save',key:'wrong'})).status,403);
 assert.equal((await call({action:'save'})).status,200);
 assert.deepEqual((await call({year:'2025',role:'therapist'})).data.amounts,[100]);
 assert.deepEqual((await call({year:'2027',role:'therapist'})).data.amounts,[200]);
 assert.equal((await call({brand:'anniu',role:'therapist'})).data.amounts,null);
 assert.equal((await call({brand:'anniu',action:'save',amounts:[50,100]})).status,200);
 assert.deepEqual((await call({brand:'anniu',role:'therapist'})).data.amounts,[50,100]);
 assert.deepEqual((await call({brand:'cyj',role:'therapist'})).data.amounts,[200]);
 await admin.app().delete();
});
