'use strict';
const {authorizePersonalActivity} = require('./activityPersonalAuthorization.cjs');
const {validateStoreTargets} = require('./activityPersonalTargets.cjs');
const {buildPersonalRanking} = require('./activityPersonalRanking.cjs');

// Repository methods are adapters: authenticate/authorize and every read must
// use authoritative server data. A production adapter must provide an atomic
// transaction with the permission, assignment, plan, directory, target and
// audit reads/writes inside the transaction.
function createPersonalActivityService({repo}) {
  if (!repo || typeof repo.transaction !== 'function') throw new Error('repository_invalid');
  async function execute(request, auth) {
    if (!request || !['read','read_targets','write_targets'].includes(request.operation) || !request.brandId || !request.planId || !request.storeId) throw new Error('request_invalid');
    return repo.transaction(async tx => {
      const identity = await tx.verifyIdentity(auth);
      const permissions = await tx.readPermissions(identity);
      const scope = await tx.readScope(identity);
      const plan = await tx.readPlan(request.brandId,request.planId);
      authorizePersonalActivity({identity,brandId:request.brandId,plan,storeId:request.storeId,scope,permissions,operation:request.operation});
      if (request.operation === 'read_targets') {
        const employees=await tx.readEmployees(request.brandId,request.storeId);
        const saved=await tx.readTargets(request.brandId,request.planId,request.storeId);
        const byId=new Map((saved?.targets||[]).map(row=>[row.accountId,row.groups]));
        return {ok:true,storeId:request.storeId,revision:saved?.revision||0,employees:employees.map(e=>({accountId:e.accountId,name:e.name||e.accountId,groups:byId.has(e.accountId)?byId.get(e.accountId):null})),storeTarget:plan.targetGroupsByStoreId?.[request.storeId]??null};
      }
      if (request.operation === 'write_targets') {
        if (!Number.isSafeInteger(request.expectedRevision) || request.expectedRevision < 0) throw new Error('revision_invalid');
        const employees=await tx.readEmployees(request.brandId,request.storeId);
        const rows=validateStoreTargets({storeId:request.storeId,authorizedStores:scope===null?[request.storeId]:[...scope],participatingStores:plan.applicableStoreIds,employees,targets:request.targets});
        const previous=await tx.readTargets(request.brandId,request.planId,request.storeId);
        if ((previous?.revision || 0)!==request.expectedRevision) throw new Error('revision_conflict');
        const next={revision:request.expectedRevision+1,targets:rows};
        await tx.saveTargetsAndAudit({brandId:request.brandId,planId:request.planId,storeId:request.storeId,actorId:identity.accountId,previous:previous||null,next});
        return {ok:true,revision:next.revision};
      }
      const [targetData,rows,employees]=await Promise.all([tx.readTargets(request.brandId,request.planId,request.storeId),tx.readPersonalReports(request.brandId,request.planId,request.storeId,plan.startDate,plan.endDate),identity.roleId==='therapist'?Promise.resolve([]):tx.readEmployees(request.brandId,request.storeId)]);
      const targets=Object.fromEntries((targetData?.targets||[]).map(row=>[row.accountId,row.groups]));
      return {ok:true,storeId:request.storeId,period:{startDate:plan.startDate,endDate:plan.endDate},ranking:buildPersonalRanking({rows,targets,storeId:request.storeId,brandId:request.brandId,planId:request.planId,startDate:plan.startDate,endDate:plan.endDate,viewerId:identity.accountId,includeViewer:identity.roleId==='therapist',employees}).map(row=>identity.roleId==='therapist'&&!row.isSelf?{...row,target:null,achievementRate:null}:row)};
    });
  }
  return {execute};
}
module.exports={createPersonalActivityService};
