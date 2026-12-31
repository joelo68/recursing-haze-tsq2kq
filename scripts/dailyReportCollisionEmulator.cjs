const assert=require('node:assert/strict');
const admin=require('../functions/node_modules/firebase-admin');
const {createDailyReportWriteAuthorityFunctions}=require('../functions/dailyReportWriteAuthority');
(async()=>{
 if(!process.env.FIRESTORE_EMULATOR_HOST || process.env.GCLOUD_PROJECT!=='demo-drcyj-date-collision') throw Error('emulator required');
 admin.initializeApp({projectId:'demo-drcyj-date-collision'});const db=admin.firestore();
 const oldRef=db.doc('artifacts/default-app-id/public/data/daily_reports/2026-12-26_CYJ測試店');
 const old={date:'2026-12-25',storeName:'CYJ測試店',brandId:'cyj',cash:31415,revision:1};await oldRef.set(old);
 const functions=createDailyReportWriteAuthorityFunctions({admin,db,onRequestImpl:(_o,h)=>h,authImpl:async()=>({ok:true,decoded:{drcyjIdentity:true}}),resolveStoreScope:async r=>({ok:true,brandId:r.brandId,storeId:r.storeId,operationalDate:r.operationalDate,roleId:'store',accountId:'fixture'}),authorizeWriter:async()=>true});
 async function call(body){let res={code:200,status(c){this.code=c;return this},json(b){this.body=b;return b}};await functions.manageStoreDailyReport({method:'POST',body:{brandId:'cyj',storeId:'測試',storeName:'CYJ測試店',operationalDate:'2026-12-26',...body}},res);return res;}
 const prepare=await call({action:'prepare'});assert.equal(prepare.code,200);assert.equal(prepare.body.preflight.exists,false);
 const fields={cash:200,accrual:100,operationalAccrual:100,skincareSales:0,skincareRefund:0,traffic:0,newCustomers:0,newCustomerClosings:0,newCustomerSales:0,refund:0};
 const write=(requestId)=>call({action:'submit',...prepare.body.preflight,fields,reportRequestId:requestId});
 const results=await Promise.all([write('request_00000001'),write('request_00000002')]);assert.deepEqual(results.map(x=>x.code).sort(),[200,409]);
 assert.deepEqual((await oldRef.get()).data(),old);
 const next=await call({action:'prepare'});assert.equal(next.code,200);assert.equal(next.body.preflight.exists,true);assert.equal(next.body.preflight.reportId,prepare.body.preflight.reportId);
 const docs=await db.collection('artifacts/default-app-id/public/data/daily_reports').get();assert.equal(docs.size,2);
 console.log('模擬資料：原日報完整保留，補報成功，並行重複提交只允許一筆。');await admin.app().delete();
})().catch(e=>{console.error(e);process.exitCode=1});
