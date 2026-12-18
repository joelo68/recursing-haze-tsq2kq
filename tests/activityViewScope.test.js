import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
const { resolveActivityViewScope } = createRequire(import.meta.url)("../functions/activityViewScope.js");

const permissions = { trainer: ["activity-plans"], manager: ["activity-plans"], store: ["activity-plans"], therapist: ["activity-plans"], activitySalesActionsByRole: Object.fromEntries(["trainer", "manager", "store", "therapist"].map(role => [role, ["view"]])) };
const make = (roleId, credential = {}) => ({
  db: {}, brandId: "cyj", roleId, accountId: "person", permissions,
  verified: { credential },
  brandSetting: () => ({ get: async () => ({ exists: true, data: () => ({ managers: { person: ["台北"], other: ["台中"] } }) }) }),
  brandCollection: () => ({ doc: () => ({ get: async () => ({ exists: true, id: "person", data: () => ({ id: "person", store: "台北" }) }) }) }),
});

test("trainer sees brand scope while other roles resolve assigned stores", async () => {
  assert.equal(await resolveActivityViewScope(make("trainer")), null);
  assert.deepEqual([...await resolveActivityViewScope(make("manager", { userName: "person" }))], ["台北"]);
  assert.deepEqual([...await resolveActivityViewScope(make("store", { stores: ["台北"] }))], ["台北"]);
  assert.deepEqual([...await resolveActivityViewScope(make("therapist"))], ["台北"]);
});

test("missing page permission and missing scope fail closed", async () => {
  await assert.rejects(resolveActivityViewScope({ ...make("trainer"), permissions: {} }), /action_permission_denied/);
  await assert.rejects(resolveActivityViewScope(make("store", { stores: [] })), /store_scope_unavailable/);
  await assert.rejects(resolveActivityViewScope({ ...make("therapist"), brandCollection: () => ({ doc: () => ({ get: async () => ({ exists: false }) }) }) }), /store_scope_unavailable/);
});


test("view permission unchecked denies every non-super role despite page access", async () => {
  for (const role of ["trainer", "manager", "store", "therapist"]) {
    const ctx = make(role, { userName: "person", stores: ["台北"] });
    ctx.permissions = { ...permissions, activitySalesActionsByRole: { ...permissions.activitySalesActionsByRole, [role]: [] } };
    await assert.rejects(resolveActivityViewScope(ctx), /action_permission_denied/);
  }
  const director = { ...make("director", { directorLevel: "viewer" }), permissions: { directorLevels: { viewer: ["activity-plans"] }, activitySalesActionsByRole: { director: [] } } };
  await assert.rejects(resolveActivityViewScope(director), /action_permission_denied/);
  assert.equal(await resolveActivityViewScope({ ...director, verified: { credential: { directorLevel: "super_admin" } } }), null);
});

test('manager may view only active delegated stores in same brand, never widen writes',async()=>{
 const records=[
  {id:'ok',brandId:'cyj',type:'regional_manager',principalRole:'manager',principalId:'other',principalName:'other',delegateRole:'manager',delegateId:'person',delegateName:'person',scopeMode:'selected_stores',storeNames:['台中'],startDate:'2026-01-01',endDate:'2026-12-31',status:'active',permissions:{viewOperations:true}},
  {id:'expired',brandId:'cyj',type:'regional_manager',principalRole:'manager',delegateRole:'manager',delegateId:'person',scopeMode:'selected_stores',storeNames:['高雄'],startDate:'2025-01-01',endDate:'2025-12-31',status:'active',permissions:{viewOperations:true}},
  {id:'ended',brandId:'cyj',type:'regional_manager',principalRole:'manager',delegateRole:'manager',delegateId:'person',scopeMode:'selected_stores',storeNames:['板橋'],startDate:'2026-01-01',endDate:'2026-12-31',status:'active',endedEarly:true,permissions:{viewOperations:true}},
  {id:'foreign',brandId:'anniu',type:'regional_manager',principalRole:'manager',delegateRole:'manager',delegateId:'person',scopeMode:'selected_stores',storeNames:['新竹'],startDate:'2026-01-01',endDate:'2026-12-31',status:'active',permissions:{viewOperations:true}},
  {id:'denied',brandId:'cyj',type:'regional_manager',principalRole:'manager',delegateRole:'manager',delegateId:'person',scopeMode:'selected_stores',storeNames:['桃園'],startDate:'2026-01-01',endDate:'2026-12-31',status:'active',permissions:{viewOperations:false}},
 ];
 const ctx=make('manager',{userName:'person'});ctx.now=()=>new Date('2026-12-18T04:00:00Z');ctx.brandCollection=()=>({where:(field,_op,value)=>({limit:()=>({get:async()=>({docs:records.filter(x=>x[field]===value).map(x=>({id:x.id,data:()=>x}))})})})});
 assert.deepEqual([...await resolveActivityViewScope({...ctx,includeDelegations:true})],['台北','台中']);
 assert.deepEqual([...await resolveActivityViewScope({...ctx,includeDelegations:false})],['台北']);
});
