'use strict';
const crypto = require('node:crypto');
const { createPersonalActivityService } = require('./activityPersonalService.cjs');
const { isCurrentlyActiveTherapist } = require('./therapistAnnualAuthority.cjs');
const { markerId, usableActivitySummary } = require('./activitySummaryLifecycle.cjs');
const { choosePersonalActivitySource } = require('./activitySummaryStrategy.cjs');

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
      let authz, planData;
      const targetCache=new Map();
      const loadTarget=storeId=>{if(!targetCache.has(storeId))targetCache.set(storeId,(async()=>{const snap=await transaction.get(targetFor(storeId));if(!snap.exists)return null;const data=snap.data();if(data.brandId!==request.brandId||data.planId!==request.planId||data.storeId!==storeId)throw new Error('personal_target_invalid');return data})());return targetCache.get(storeId)};
      const checkAuth=async()=>authz || (authz=await readAuthorization({transaction,verified,brandId:request.brandId,operation:request.operation}));
      return fn({
        verifyIdentity:async()=>verified,
        readPermissions:async()=> (await checkAuth()).permissions,
        readScope:async()=> (await checkAuth()).scope,
        readPlan:async()=>{const snap=await transaction.get(planRef);planData=snap.exists?snap.data():null;return planData;},
        readEmployees:async(_brand,storeId)=>{const snap=await transaction.get(employeesQuery);if(snap.docs.length>MAX_EMPLOYEES)throw new Error('employee_query_too_broad');return snap.docs.map(doc=>{const d=doc.data()||{};const store=normalizeStore(d.store||d.storeName||d.primaryStore||(Array.isArray(d.stores)?d.stores[0]:''));return {accountId:doc.id,name:String(d.name||d.displayName||doc.id).slice(0,120),storeId:store,active:isCurrentlyActiveTherapist(d,today)}}).filter(x=>x.active && (!storeId || x.storeId===storeId))},
        readTargets:async(_brand,_plan,storeId)=>loadTarget(storeId),
        readPersonalReports:async(_brand,_plan,storeId)=>{
          const readDetail=async()=>{const snap=await transaction.get(reportsFor(storeId));if(snap.docs.length>MAX_REPORTS)throw new Error('personal_query_too_broad');const rows=snap.docs.map(doc=>doc.data());Object.defineProperty(rows,'dataSource',{value:'detail'});return rows};
          // This opt-in is set only after all writers and history are certified.
          // Existing plans always continue reading canonical detail.
          if(planData?.activitySummaryWriterVersion!==1 || !/^\d{4}-\d{2}-\d{2}$/.test(planData.startDate||'') || !/^\d{4}-\d{2}-\d{2}$/.test(planData.endDate||''))return readDetail();
          const months=[];let [year,month]=planData.startDate.slice(0,7).split('-').map(Number);const end=planData.endDate.slice(0,7);
          while(`${year}-${String(month).padStart(2,'0')}`<=end && months.length<=24){months.push(`${year}-${String(month).padStart(2,'0')}`);month++;if(month===13){year++;month=1}}
          if(!months.length || months.length>24 || months[months.length-1]!==end)return readDetail();
          if(choosePersonalActivitySource({target:await loadTarget(storeId),months:months.length})!=='summary')return readDetail();
          const snapshots=await Promise.all(months.map(async month=>{const key={kind:'personal',storeId,month},id=markerId(key);const [marker,bucket]=await Promise.all([transaction.get(planRef.collection('summary_state').doc(id)),transaction.get(planRef.collection('summary_buckets').doc(id))]);return {key,marker:marker.exists?marker.data():null,bucket:bucket.exists?bucket.data():null}}));
          const output=[],names=new Map();
          for(const item of snapshots){const scope={...item.key,brandId:request.brandId,planId:request.planId};if(!usableActivitySummary(item.marker,item.bucket,scope))return readDetail();const seen=new Set();for(const row of item.bucket.rows){if(!row || row.brandId!==scope.brandId || row.planId!==scope.planId || row.storeId!==storeId || row.month!==item.key.month || !safeId(row.accountId) || seen.has(row.accountId) || !Number.isSafeInteger(row.quantity) || row.quantity<0 || !Number.isSafeInteger(row.reportCount) || row.reportCount<1 || typeof row.accountName!=='string' || !/^\d{4}-\d{2}-\d{2}$/.test(row.minDate||'') || !/^\d{4}-\d{2}-\d{2}$/.test(row.maxDate||'') || row.minDate<planData.startDate || row.maxDate>planData.endDate || row.minDate.slice(0,7)!==item.key.month || row.maxDate.slice(0,7)!==item.key.month || row.minDate>row.maxDate)return readDetail();seen.add(row.accountId);if(names.has(row.accountId) && names.get(row.accountId)!==row.accountName)return readDetail();names.set(row.accountId,row.accountName);output.push({brandId:scope.brandId,planId:scope.planId,storeId,accountId:row.accountId,accountName:row.accountName,operationalDate:row.minDate,quantity:row.quantity});}}
          Object.defineProperty(output,'dataSource',{value:'summary'});return output;
        },
        saveTargetsAndAudit:async({previous,next,actorId})=>{const record={...(previous||{}),...next,brandId:request.brandId,planId:request.planId,storeId:request.storeId,updatedBy:actorId,updatedAt:serverTimestamp()};transaction.set(targetRef,record);transaction.create(auditRef,{brandId:request.brandId,planId:request.planId,storeId:request.storeId,actorId,before:previous,after:{revision:next.revision,targets:next.targets},createdAt:serverTimestamp()})}
      });
    })};
    return createPersonalActivityService({repo}).execute(request,auth);
  };
}
module.exports={createFirestorePersonalActivityHandler};
