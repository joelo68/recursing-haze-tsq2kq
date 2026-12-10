import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url);const {createPrivateForecastMasterHandler}=require('../functions/privateForecastMaster.js');
function response(){return {statusCode:0,status(n){this.statusCode=n;return this},set(){},json(value){this.body=value;return this}}}
const claims={drcyjIdentity:true,identityVersion:'application-identity-v1',brandId:'cyj',roleId:'director',accountId:'synthetic'};
function harness({auth={ok:true,decoded:claims},verified={ok:true,isMasterCredential:true,actorAccountId:'synthetic'}}={}){let reads=0;const h=createPrivateForecastMasterHandler({admin:{},db:{},requireAuth:async()=>auth,verifyActor:async({actor})=>{assert.equal(actor.accountId,'synthetic');return verified},brandCollection:()=>({doc:()=>({get:async()=>{reads++;return {exists:true,data:()=>({synthetic:true})}}})})});return {h,getReads:()=>reads}}
const request={method:'POST',body:{brandId:'cyj',year:'2026',actor:{accountId:'attacker',deviceId:'fake',credentialPassword:'fake'}}};
test('master read revalidates credential and uses verified account, without durable claim',async()=>{const x=harness();const res=response();await x.h(request,res);assert.equal(res.statusCode,200);assert.deepEqual(res.body.document,{synthetic:true});assert.equal(x.getReads(),1)});
test('unverified, nonmaster or wrong brand cannot read',async()=>{for(const params of [{auth:{ok:false}},{auth:{ok:true,decoded:{...claims,brandId:'anniu'}}},{verified:{ok:false}},{verified:{ok:true,isMasterCredential:false}},{verified:{ok:true,isMasterCredential:true,actorAccountId:'other'}}]){const x=harness(params),res=response();await x.h(request,res);assert.equal(res.statusCode,403);assert.equal(x.getReads(),0)}});
test('invalid year is rejected',async()=>{const x=harness(),res=response();await x.h({...request,body:{...request.body,year:'2026/01'}},res);assert.equal(res.statusCode,400);assert.equal(x.getReads(),0)});
