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
    if (!request || !['read','read_many','read_targets','write_targets'].includes(request.operation) || !request.brandId || !request.planId || (request.operation !== 'read_many' && !request.storeId)) throw new Error('request_invalid');
    if (request.operation === 'read_many' && (!Array.isArray(request.storeIds) || !request.storeIds.length || request.storeIds.length > 100 || new Set(request.storeIds).size !== request.storeIds.length)) throw new Error('request_invalid');
    return repo.transaction(async tx => {
      const identity = await tx.verifyIdentity(auth);
      const permissions = await tx.readPermissions(identity);
      const scope = await tx.readScope(identity);
      const plan = await tx.readPlan(request.brandId,request.planId);
      if (request.operation === 'read_many') {
        if (identity.roleId === 'therapist') throw new Error('action_permission_denied');
        for (const storeId of request.storeIds) authorizePersonalActivity({identity,brandId:request.brandId,plan,storeId,scope,permissions,operation:'read'});
        const employees = await tx.readEmployees(request.brandId, null);
        const results = await Promise.all(request.storeIds.map(async storeId => {
          const [targetData, rows] = await Promise.all([tx.readTargets(request.brandId,request.planId,storeId),tx.readPersonalReports(request.brandId,request.planId,storeId,plan.startDate,plan.endDate)]);
          const targets=Object.fromEntries((targetData?.targets||[]).map(row=>[row.accountId,row.groups]));
          const activeIds=new Set(employees.map(employee=>employee.accountId));
          return {storeId,...(rows.dataSource?{dataSource:rows.dataSource}:{}),ranking:buildPersonalRanking({rows:rows.filter(row=>activeIds.has(row.accountId)),targets,storeId,brandId:request.brandId,planId:request.planId,startDate:plan.startDate,endDate:plan.endDate,viewerId:identity.accountId,includeViewer:false,employees:employees.filter(employee=>employee.storeId===storeId)})};
        }));
        return {ok:true,results};
      }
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
        const eligibleIds=new Set(employees.map(employee=>employee.accountId));
        const retained=(previous?.targets||[]).filter(row=>!eligibleIds.has(row.accountId));
        const next={revision:request.expectedRevision+1,targets:[...retained,...rows]};
        await tx.saveTargetsAndAudit({brandId:request.brandId,planId:request.planId,storeId:request.storeId,actorId:identity.accountId,previous:previous||null,next});
        const byId=new Map(rows.map(row=>[row.accountId,row.groups]));
        return {ok:true,storeId:request.storeId,revision:next.revision,employees:employees.map(e=>({accountId:e.accountId,name:e.name||e.accountId,groups:byId.has(e.accountId)?byId.get(e.accountId):null})),storeTarget:plan.targetGroupsByStoreId?.[request.storeId]??null};
      }
      const [targetData,rows,employees]=await Promise.all([tx.readTargets(request.brandId,request.planId,request.storeId),tx.readPersonalReports(request.brandId,request.planId,request.storeId,plan.startDate,plan.endDate),tx.readEmployees(request.brandId,null)]);
      const targets=Object.fromEntries((targetData?.targets||[]).map(row=>[row.accountId,row.groups]));
      const activeIds=new Set(employees.map(employee=>employee.accountId));
      const currentStoreEmployees=identity.roleId==='therapist'?[]:employees.filter(employee=>employee.storeId===request.storeId);
      return {ok:true,storeId:request.storeId,...(rows.dataSource?{dataSource:rows.dataSource}:{}),period:{startDate:plan.startDate,endDate:plan.endDate},ranking:buildPersonalRanking({rows:rows.filter(row=>activeIds.has(row.accountId)),targets,storeId:request.storeId,brandId:request.brandId,planId:request.planId,startDate:plan.startDate,endDate:plan.endDate,viewerId:identity.accountId,includeViewer:identity.roleId==='therapist' && activeIds.has(identity.accountId),employees:currentStoreEmployees}).map(row=>identity.roleId==='therapist'&&!row.isSelf?{...row,target:null,achievementRate:null}:row)};
    });
  }
  return {execute};
}
module.exports={createPersonalActivityService};
