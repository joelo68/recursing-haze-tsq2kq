'use strict';
const crypto = require('node:crypto');
const { createPersonalActivityService } = require('./activityPersonalService.cjs');
const { isCurrentlyActiveTherapist } = require('./therapistAnnualAuthority.cjs');

const MAX_EMPLOYEES = 500;
const MAX_REPORTS = 5000;
const safeId = value => typeof value === 'string' && value.length > 0 && value.length <= 160 && !value.includes('/');
const hash = value => crypto.createHash('sha256').update(value).digest('hex');

// verifyActor authenticates the Firebase session and trusted actor before this
// adapter starts. It must return a verified server identity, never client data.
// readAuthorization rechecks permission and store assignment inside transaction.
function createFirestorePersonalActivityHandler({db,verifyActor,readAuthorization,brandCollection,normalizeStore,serverTimestamp}) {
  if (!db || typeof verifyActor !== 'function' || typeof readAuthorization !== 'function' || typeof brandCollection !== 'function' || typeof normalizeStore !== 'function' || typeof serverTimestamp !== 'function') throw new Error('repository_invalid');
  return async function execute(request, auth) {
    if (!request || !['cyj','anniu','yibo'].includes(request.brandId) || !safeId(request.planId)) throw new Error('request_invalid');
    const storeIds = request.operation === 'read_many' ? request.storeIds : [request.storeId];
    if (!Array.isArray(storeIds) || !storeIds.length || storeIds.length > 100 || new Set(storeIds).size !== storeIds.length || storeIds.some(id=>!safeId(id)||normalizeStore(id)!==id)) throw new Error('request_invalid');
    const verified = await verifyActor(auth,request.brandId);
    if (!verified || verified.verified !== true || verified.brandId !== request.brandId || !safeId(verified.accountId)) throw new Error('identity_invalid');
    const plans = request.brandId === 'cyj' ? db.collection('artifacts/default-app-id/public/data/activity_sales/v1/plans') : db.collection('brands').doc(request.brandId).collection('activity_sales').doc('v1').collection('plans');
    const planRef=plans.doc(request.planId);
    const targetFor=storeId=>planRef.collection('personal_targets').doc(hash(storeId));
    const targetRef=request.storeId ? targetFor(request.storeId) : null;
    const auditRef=targetRef?.collection('audit').doc();
    const employeesQuery=brandCollection(db,request.brandId,'therapists').limit(MAX_EMPLOYEES+1);
    const reportsFor=storeId=>planRef.collection('personal_quantities').where('storeId','==',storeId).limit(MAX_REPORTS+1);
    const today = new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Taipei',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
    const repo={transaction:fn=>db.runTransaction(async transaction=>{
      let authz;
      const checkAuth=async()=>authz || (authz=await readAuthorization({transaction,verified,brandId:request.brandId}));
      return fn({
        verifyIdentity:async()=>verified,
        readPermissions:async()=> (await checkAuth()).permissions,
        readScope:async()=> (await checkAuth()).scope,
        readPlan:async()=>{const snap=await transaction.get(planRef); return snap.exists?snap.data():null},
        readEmployees:async(_brand,storeId)=>{const snap=await transaction.get(employeesQuery);if(snap.docs.length>MAX_EMPLOYEES)throw new Error('employee_query_too_broad');return snap.docs.map(doc=>{const d=doc.data()||{};const store=normalizeStore(d.store||d.storeName||d.primaryStore||(Array.isArray(d.stores)?d.stores[0]:''));return {accountId:doc.id,name:String(d.name||d.displayName||doc.id).slice(0,120),storeId:store,active:isCurrentlyActiveTherapist(d,today)}}).filter(x=>x.active && (!storeId || x.storeId===storeId))},
        readTargets:async(_brand,_plan,storeId)=>{const snap=await transaction.get(targetFor(storeId));if(!snap.exists)return null;const data=snap.data();if(data.brandId!==request.brandId||data.planId!==request.planId||data.storeId!==storeId)throw new Error('personal_target_invalid');return data},
        readPersonalReports:async(_brand,_plan,storeId)=>{const snap=await transaction.get(reportsFor(storeId));if(snap.docs.length>MAX_REPORTS)throw new Error('personal_query_too_broad');return snap.docs.map(doc=>doc.data())},
        saveTargetsAndAudit:async({previous,next,actorId})=>{const record={...next,brandId:request.brandId,planId:request.planId,storeId:request.storeId,updatedBy:actorId,updatedAt:serverTimestamp()};transaction.set(targetRef,record);transaction.create(auditRef,{brandId:request.brandId,planId:request.planId,storeId:request.storeId,actorId,before:previous,after:{revision:next.revision,targets:next.targets},createdAt:serverTimestamp()})}
      });
    })};
    return createPersonalActivityService({repo}).execute(request,auth);
  };
}
module.exports={createFirestorePersonalActivityHandler};
