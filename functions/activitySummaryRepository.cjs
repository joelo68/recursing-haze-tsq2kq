'use strict';
const {randomUUID}=require('node:crypto');
const {SCHEMA,markerId,rebuildActivitySummary}=require('./activitySummaryLifecycle.cjs');
const MAX_SOURCE_ROWS=5000;
function createActivitySummaryRepository({db,planRef,brandId,planId}) {
 if(!db || !planRef || !brandId || !planId)throw Error('summary_repository_invalid');
 const markerRef=key=>planRef.collection('summary_state').doc(markerId(key));
 const summaryRef=key=>planRef.collection('summary_buckets').doc(markerId(key));
 return {
  async initializeIfMissing(key) {
   const ref=markerRef(key);
   return db.runTransaction(async tx=>{const snap=await tx.get(ref);if(snap.exists)return false;tx.create(ref,{schemaVersion:SCHEMA,brandId,planId,...key,dirty:true,token:randomUUID(),nextAttemptAtText:new Date().toISOString()});return true;});
  },
  async getMarker(key) {const snap=await markerRef(key).get();return snap.exists?snap.data():null;},
  async readSource(key) {
   const start=`${key.month}-01`;
   const [y,m]=key.month.split('-').map(Number);
   const next=new Date(Date.UTC(y,m,1)).toISOString().slice(0,10);
   const col=key.kind==='personal'?'personal_quantities':'quantities';
   const snap=await planRef.collection(col).where('storeId','==',key.storeId).where('operationalDate','>=',start).where('operationalDate','<',next).limit(MAX_SOURCE_ROWS+1).get();
   if(snap.docs.length>MAX_SOURCE_ROWS)throw Error('summary_source_too_broad');
   return snap.docs.map(doc=>doc.data());
  },
  async commitIfToken(key,token,summary) {
   const marker=markerRef(key),bucket=summaryRef(key);
   return db.runTransaction(async tx=>{const snap=await tx.get(marker);if(!snap.exists||snap.data()?.token!==token)return false;tx.set(bucket,summary);tx.set(marker,{dirty:false},{merge:true});return true;});
  },
  async readCandidate(key) {return db.runTransaction(async tx=>{const [marker,bucket]=await Promise.all([tx.get(markerRef(key)),tx.get(summaryRef(key))]);return {marker:marker.exists?marker.data():null,summary:bucket.exists?bucket.data():null};});},
  async rebuild(key) {return rebuildActivitySummary({repo:this,brandId,planId,...key});}
 };
}
module.exports={createActivitySummaryRepository,MAX_SOURCE_ROWS};
