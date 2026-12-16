'use strict';
const test=require('node:test');const assert=require('node:assert/strict');const {randomUUID}=require('node:crypto');
const admin=require('../functions/node_modules/firebase-admin');
const {queueHistoricalMonths,rebuildMonth,readYear}=require('../functions/therapistAnnualDirtyRepair.cjs');
const {buildTherapistAnnualAnalysis}=require('../functions/therapistAnnualAnalysis.cjs');
if(!/^127\.0\.0\.1:\d+$/.test(process.env.FIRESTORE_EMULATOR_HOST||'')||process.env.GCLOUD_PROJECT!=='demo-drcyj-activity-sales')throw Error('local demo only');
const app=admin.initializeApp({projectId:process.env.GCLOUD_PROJECT},randomUUID()),db=app.firestore();
const root=db.collection('annual_summary_isolated_test').doc(randomUUID());const reports=root.collection('reports'),flags=root.collection('flags'),summaries=root.collection('summaries');
const flagRef=ym=>flags.doc(ym),summaryRef=ym=>summaries.doc(ym),now=Date.parse('2026-12-10T00:00:00Z');
function instrumentQuery(query,stats){return {where:(...a)=>instrumentQuery(query.where(...a),stats),limit:n=>instrumentQuery(query.limit(n),stats),async get(){const snap=await query.get();stats.queries++;stats.reportDocs+=snap.docs.length;return snap}}}
function instrumentDoc(ref,stats){return {async get(){const snap=await ref.get();stats.docGets++;if(snap.exists)stats.existingDocs++;return snap}}}
test('歷史初始化後結果一致，隔離資料集的明細讀取量下降',async()=>{try{
 const batch=db.batch();for(let month=1;month<=10;month++)for(let day=1;day<=20;day++)for(const id of ['a','b']){const date=`2026-${String(month).padStart(2,'0')}-${String(day).padStart(2,'0')}`;batch.set(reports.doc(`${id}-${date}`),{date,therapistId:id,therapistName:id,storeName:day%2?'甲':'乙',totalRevenue:100})}await batch.commit();
 const initial=await queueHistoricalMonths({db,year:'2026',currentMonth:'2026-12',flagRef,reports,now});assert.equal(initial.queued.length,10);
 for(const ym of initial.queued)assert.equal((await rebuildMonth({db,yearMonth:ym,flagRef:flagRef(ym),summaryRef:summaryRef(ym),reports,now:now+60000})).verified,true);
 assert.deepEqual((await queueHistoricalMonths({db,year:'2026',currentMonth:'2026-12',flagRef,reports,now})).queued,[]);
 const raw=await reports.where('therapistId','==','a').get();const base=buildTherapistAnnualAnalysis({year:'2026',reports:raw.docs.map(d=>d.data()),roleId:'therapist',accountId:'a',allowedTherapistIds:null});
 const stats={queries:0,reportDocs:0,docGets:0,existingDocs:0};const result=await readYear({year:'2026',currentMonth:'2026-12',reports:instrumentQuery(reports,stats),flagRef:ym=>instrumentDoc(flagRef(ym),stats),summaryRef:ym=>instrumentDoc(summaryRef(ym),stats),roleId:'therapist',accountId:'a',allowedTherapistIds:null});
 assert.deepEqual(result,base);assert.equal(result.monthStatuses.filter(x=>x.status==='verified').length,10);assert.ok(stats.reportDocs<raw.docs.length);console.log(JSON.stringify({baselineReportDocuments:raw.docs.length,summaryReportDocuments:stats.reportDocs,summaryMetadataGets:stats.docGets,summaryEmptyOrNonemptyQueries:stats.queries}));
 }finally{for(const c of [reports,flags,summaries]){const snap=await c.get();let batch=db.batch();for(const doc of snap.docs)batch.delete(doc.ref);if(!snap.empty)await batch.commit()}await app.delete()}});
